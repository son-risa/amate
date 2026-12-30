import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { close, listen } from "./http-server.ts";

export async function putDockerOnPath(
  app: (port: number) => RequestListener,
  output: (args: string[]) => string = () => "",
) {
  const containers = new Map<string, Server>();
  const portsTried: number[] = [];
  async function docker(args: string[]): Promise<{ code?: number; stdout?: string; stderr?: string }> {
    const named = containers.get(args.at(-1)!);
    if (args[0] === "inspect") return { stdout: `${!!named?.listening}\n` };
    if (args[0] === "ps") return { stdout: `${args[args.indexOf("--filter") + 1]!.slice("name=".length)}\tnet\n` };
    if (args[0] === "rm" && named?.listening) await close(named);
    if (args[0] === "run") {
      const port = Number(args[args.indexOf("-p") + 1]!.split(":").at(-2));
      portsTried.push(port);
      const container = createServer(app(port));
      try {
        await listen(container, port);
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        return { code: 125, stderr: code === "EADDRINUSE" ? "port is already allocated" : String(error) };
      }
      containers.set(args[args.indexOf("--name") + 1]!, container);
    }
    return { stdout: output(args) };
  }
  const daemon = createServer(async (req, res) => {
    res.end(JSON.stringify(await docker(JSON.parse(Buffer.concat(await req.toArray()).toString()))));
  });
  const bin = mkdtempSync(join(tmpdir(), "docker-command-"));
  writeFileSync(
    join(bin, "docker"),
    `#!${process.execPath}
fetch(${JSON.stringify(await listen(daemon))}, { method: "POST", body: JSON.stringify(process.argv.slice(2)) })
  .then((res) => res.json())
  .then(({ code = 0, stdout = "", stderr = "" }) => {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    process.exitCode = code;
  });
`,
    { mode: 0o755 },
  );
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
  const stopApps = async () => {
    await Promise.all([...containers.values()].filter((server) => server.listening).map(close));
  };
  return {
    portsTried,
    stopApps,
    close: async () => {
      await stopApps();
      await close(daemon);
      rmSync(bin, { recursive: true, force: true });
    },
  };
}
