import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort } from "../../scripts/dev/lib/proc.ts";
import { portalSigner } from "./browser-session.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const SECRETS = {
  CORE_SIGNING_SECRET: "made-up-source-words".repeat(3),
  CAPABILITY_SECRET: "made-up-agent-words".repeat(3),
  PORTAL_IDENTITY_SECRET: "made-up-person-words".repeat(3),
  CONNECTOR_SECRET_KEY: "made-up-connector-words".repeat(3),
  SKILL_SIGNING_SECRET: "made-up-skill-words".repeat(3),
  PORTAL_SESSION_SECRET: "made-up-session-words".repeat(3),
};
export const signToProgram = portalSigner(SECRETS.CORE_SIGNING_SECRET, SECRETS.PORTAL_IDENTITY_SECRET);

const LISTEN_LOCALLY = `
import net from "node:net";
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (first, ...rest) {
  if (typeof first === "object" && first && "port" in first) return listen.call(this, { ...first, host: "127.0.0.1" }, ...rest);
  if (!Number.isInteger(Number(first))) return listen.call(this, first, ...rest);
  return listen.call(this, Number(first), "127.0.0.1", ...rest.filter((value) => typeof value !== "string"));
};
`;

export async function startProgram(
  home: string,
  env: Record<string, string>,
  { cwd = home, preload = "" }: { cwd?: string; preload?: string } = {},
) {
  const port = await freePort();
  const data = join(home, `private-data-${port}`);
  const preloads = [LISTEN_LOCALLY, preload].flatMap((source) => [
    "--import",
    `data:text/javascript,${encodeURIComponent(source)}`,
  ]);
  const child = spawn(process.execPath, [...preloads, join(ROOT, "src/index.ts")], {
    cwd,
    env: {
      PATH: process.env.PATH!,
      HOME: home,
      NODE_COMPILE_CACHE: join(home, "compiled"),
      PORT: String(port),
      DATA_DIR: data,
      ...SECRETS,
      ...env,
    },
  });
  let output = "";
  const exited = new Promise<number | string | null>((resolve) =>
    child.once("close", (code, signal) => resolve(code ?? signal)),
  );
  const ready = new Promise<null>((resolve) => {
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += chunk;
        if (output.includes("[qm] listening on")) resolve(null);
      });
  });
  const end = (signal: NodeJS.Signals) => {
    child.kill(signal);
    return exited;
  };
  const deadline = setTimeout(() => child.kill("SIGKILL"), 60_000);
  const code = await Promise.race([ready, exited]);
  clearTimeout(deadline);
  return {
    code,
    base: `http://127.0.0.1:${port}`,
    data,
    output: () => output,
    stop: () => end("SIGKILL"),
    terminate: () => end("SIGTERM"),
  };
}
