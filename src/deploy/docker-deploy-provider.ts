import type { PublishedApp, AppVersion } from "./deploy-store.ts";
import type { DeployEndpoint, DeployProvider } from "./deploy-provider.ts";
import {
  dockerContainerNetworks,
  ensureDockerNetwork,
  spawnDockerExec,
  type DockerExec,
} from "../sandbox/docker-exec.ts";
import { errMessage } from "../util/errors.ts";
import {
  appBoot,
  appGone,
  appLogs,
  appReporter,
  recentAppChecks,
  waitAppReady,
  type AppErrorSink,
  type Exec,
} from "./shared-deploy-provider.ts";

const APP_PORT = 8080;
const APP_READY_WINDOW_SEC = 60;
const RUN_TIMEOUT_MS = 300_000;
const DAEMON_PROBE_TIMEOUT_MS = 10_000;
const PORT_ATTEMPTS = 64;

export interface DockerDeployProviderOptions {
  image?: string;
  docker?: string;
  basePort?: number;
  dockerExec?: DockerExec;
  onError?: AppErrorSink;
}

export interface DockerDaemonProbeOptions {
  docker?: string;
  dockerExec?: DockerExec;
}

export async function dockerDaemonFailure(opts: DockerDaemonProbeOptions = {}): Promise<string | null> {
  const dexec = opts.dockerExec ?? spawnDockerExec(opts.docker ?? "docker");
  try {
    const r = await dexec(["version", "-f", "{{.Server.Version}}"], DAEMON_PROBE_TIMEOUT_MS);
    if (r.code === 0) return null;
    const stderr = r.stderr.trim();
    if (stderr) return stderr;
    return r.code < 0 ? `no response within ${DAEMON_PROBE_TIMEOUT_MS / 1000}s` : `exit ${r.code}`;
  } catch (e) {
    return errMessage(e);
  }
}

export function createDockerDeployProvider(opts: DockerDeployProviderOptions = {}): DeployProvider {
  const docker = opts.docker ?? "docker";
  const image = opts.image ?? "node:24";
  let nextPort = opts.basePort ?? 9200;
  const ports = new Map<string, number>();
  const freed: number[] = [];
  const allocPort = (n: string): number => {
    const existing = ports.get(n);
    if (existing !== undefined) return existing;
    const port = freed.pop() ?? nextPort++;
    ports.set(n, port);
    return port;
  };
  const freePort = (n: string): void => {
    const p = ports.get(n);
    if (p !== undefined) {
      freed.push(p);
      ports.delete(n);
    }
  };

  const dexec = opts.dockerExec ?? spawnDockerExec(docker);

  const name = (d: PublishedApp) => `agent-deploy-${d.id.slice(0, 12)}`;
  const execIn =
    (d: PublishedApp): Exec =>
    (script, timeoutSec) =>
      dexec(["exec", name(d), "sh", "-c", script], timeoutSec * 1000);
  const checked = recentAppChecks();
  const network = (d: PublishedApp) => `${name(d)}-net`;
  const isRunning = async (container: string): Promise<boolean> => {
    const inspected = await dexec(["inspect", "--format", "{{.State.Running}}", container]);
    if (inspected.code !== 0) {
      if (/no such (?:object|container)|not found/i.test(inspected.stderr)) return false;
      throw new Error(`docker inspect ${container} failed: ${inspected.stderr.trim()}`);
    }
    return inspected.stdout.trim() === "true";
  };
  const exists = async (d: PublishedApp): Promise<boolean> => (await dockerContainerNetworks(dexec, name(d))) !== null;

  return {
    profile: { managedScaleToZero: false },

    async apply(d: PublishedApp, version: AppVersion): Promise<DeployEndpoint> {
      const net = await ensureDockerNetwork(dexec, network(d));
      const envArgs = Object.entries(version.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      let failure = "";
      for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
        await dexec(["rm", "-f", name(d)]);
        const hostPort = allocPort(name(d));
        const r = await dexec(
          [
            "run",
            "-d",
            "--restart",
            "unless-stopped",
            "--name",
            name(d),
            "--network",
            net,
            "--memory",
            "512m",
            "--cpus",
            "1",
            "--pids-limit",
            "256",
            "-p",
            `127.0.0.1:${hostPort}:${APP_PORT}`,
            "-v",
            `${version.snapshotDir}:/app:ro`,
            "-w",
            "/app",
            "-e",
            `PORT=${APP_PORT}`,
            ...envArgs,
            image,
            "sh",
            "-c",
            appBoot(`cd /app; ${version.entrypoint}`, APP_PORT),
          ],
          RUN_TIMEOUT_MS,
        );
        if (r.code === 0) {
          try {
            await waitAppReady(execIn(d), {
              appPort: APP_PORT,
              windowSec: APP_READY_WINDOW_SEC,
              report: appReporter(opts.onError, d, version.env),
            });
          } catch (e) {
            await dexec(["rm", "-f", name(d)]);
            await dexec(["network", "rm", net]);
            freePort(name(d));
            throw e;
          }
          return { host: "127.0.0.1", port: hostPort };
        }
        failure = r.stderr.trim();
        if (!/port is already allocated|address already in use/i.test(failure)) break;
        ports.delete(name(d));
      }
      await dexec(["rm", "-f", name(d)]);
      await dexec(["network", "rm", net]);
      freePort(name(d));
      throw new Error(`deploy run failed: ${failure}`);
    },

    async logs(d: PublishedApp, opts: { tailLines: number }): Promise<string | null> {
      if (!(await exists(d))) return null;
      return appLogs(execIn(d), opts.tailLines);
    },

    async destroy(d: PublishedApp): Promise<void> {
      await dexec(["rm", "-f", name(d)]);
      await dexec(["network", "rm", network(d)]);
      freePort(name(d));
    },

    async resolveEndpoint(d, version): Promise<DeployEndpoint | null> {
      if (checked.has(d.id)) return d.endpoint;
      if (!(await exists(d))) return null;
      if (!(await isRunning(name(d)))) return null;
      const report = appReporter(opts.onError, d, version.env);
      if (await appGone(execIn(d), { appPort: APP_PORT, report })) return null;
      checked.set(d.id, true);
      return d.endpoint;
    },
  };
}
