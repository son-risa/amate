import { Agent, createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { sleep } from "../../../src/util/async.ts";
import { proxyHeaders } from "../../../src/util/http-proxy.ts";
import { errChain } from "../../../plugins/chassis/src/errors.ts";

const busyPage = (holdMs: number) => `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>AMATE</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#fafaf8;color:#333}
  .card{text-align:center;padding:2rem}
  .spinner{width:28px;height:28px;margin:0 auto 1rem;border:3px solid #eee;border-top-color:#f26522;
    border-radius:50%;animation:spin .9s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  h1{font-size:1.1rem;font-weight:600;margin:0 0 .35rem}
  p{margin:0;color:#777}
</style></head>
<body><div class="card"><div class="spinner"></div>
<h1>新しい版に入れ替えています</h1>
<p>開けるようになると、この頁は自動で開き直します。</p>
<p lang="en">A new version is starting. This page reloads when it is ready.</p>
<p id="msg"></p></div>
<script>
  var started = Date.now();
  function retry(){
    if (Date.now() - started > ${holdMs}) {
      document.getElementById("msg").textContent = "まだ応答がありません。時間をおいて開き直してください。 / Still not responding. Please reload later.";
      return;
    }
    fetch(location.href, { method: "HEAD", cache: "no-store" }).then(function(r){
      if (r.status !== 503 && r.status !== 502 && r.status !== 504) location.reload();
      else setTimeout(retry, 2000);
    }).catch(function(){ setTimeout(retry, 2000); });
  }
  setTimeout(retry, 1500);
</script></body></html>`;

function unhealthy(to: number): Promise<string> {
  return new Promise((done) => {
    const probe = request({ host: "127.0.0.1", port: to, path: "/healthz", agent: false }, (answer) => {
      answer.destroy();
      done(answer.statusCode === 200 ? "" : `/healthz ${answer.statusCode}`);
    });
    const deadline = setTimeout(() => probe.destroy(new Error("/healthz did not answer in 2s")), 2_000);
    probe.on("close", () => clearTimeout(deadline));
    probe.on("error", (error) => done(errChain(error)));
    probe.end();
  });
}

function port(text: string): number | undefined {
  const value = Number(text.trim());
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : undefined;
}

export function startFront(options: { listen: number; host?: string; targetFile: string; holdMs: number }) {
  const holdFile = join(dirname(options.targetFile), "hold");
  const { holdMs } = options;
  const page = busyPage(holdMs);
  const agent = new Agent({ keepAlive: true, timeout: 4_000 });
  let current: number | undefined;
  let unreadable = "";
  const target = (): number | undefined => {
    let read: number | undefined;
    let why = "";
    try {
      const text = readFileSync(options.targetFile, "utf8");
      read = port(text);
      if (read === undefined) why = `not a port: ${JSON.stringify(text.slice(0, 40))}`;
    } catch (error) {
      why = errChain(error);
    }
    if (why !== unreadable) {
      if (why)
        process.stderr.write(`[front] cannot read ${options.targetFile}, keeping ${current ?? "no target"}: ${why}\n`);
      unreadable = why;
    }
    if (read !== undefined && read !== current) {
      process.stdout.write(`[front] ${options.listen} -> ${read}\n`);
      current = read;
    }
    return current;
  };

  const forward = (
    req: IncomingMessage,
    res: ServerResponse,
    to: number,
    bodiless: boolean,
    retried: boolean,
  ): void => {
    const headers = proxyHeaders(req.headers);
    if (req.headers["transfer-encoding"] !== undefined) headers["transfer-encoding"] = "chunked";
    if (req.headers["content-length"] !== undefined) headers["content-length"] = req.headers["content-length"];
    const upstream = request(
      { host: "127.0.0.1", port: to, method: req.method, path: req.url, headers, agent },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.statusMessage, proxyHeaders(answer.headers));
        answer.pipe(res);
      },
    );
    upstream.on("error", (error) => {
      process.stderr.write(`[front] ${req.method} ${req.url} -> ${to}: ${errChain(error)}\n`);
      if (bodiless && !retried && upstream.reusedSocket && !res.headersSent && !res.destroyed)
        return forward(req, res, to, true, true);
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end("front: upstream unavailable\n");
      else res.destroy();
    });
    res.on("close", () => {
      if (!res.writableFinished) upstream.destroy();
      req.unpipe(upstream);
      req.resume();
    });
    if (bodiless) upstream.end();
    else req.pipe(upstream);
  };

  const pass = (req: IncomingMessage, res: ServerResponse, to: number | undefined): void => {
    if (to === undefined) {
      res.writeHead(503, { "content-type": "text/plain" }).end("front: no target\n");
      return;
    }
    const bodiless =
      (req.method === "GET" || req.method === "HEAD") &&
      req.headers["content-length"] === undefined &&
      req.headers["transfer-encoding"] === undefined;
    forward(req, res, to, bodiless, false);
  };

  const held = async (res: ServerResponse): Promise<number | undefined | "late"> => {
    const until = Date.now() + holdMs;
    for (;;) {
      const to = target();
      if (!existsSync(holdFile)) return to;
      const why = to === undefined ? "no target" : await unhealthy(to);
      if (!why) return to;
      if (res.closed) return "late";
      if (Date.now() >= until) {
        process.stderr.write(`[front] held ${holdMs}ms, ${to ?? "no target"} still not healthy: ${why}\n`);
        return "late";
      }
      await sleep(250);
    }
  };

  const server = createServer((req, res) => {
    if (!existsSync(holdFile)) {
      pass(req, res, target());
      return;
    }
    void held(res).then((to) => {
      if (res.closed) return;
      if (to === "late")
        res
          .writeHead(503, {
            "content-type": "text/html; charset=utf-8",
            "retry-after": "2",
            "cache-control": "no-store",
          })
          .end(page);
      else pass(req, res, to);
    });
  });
  server.on("close", () => agent.destroy());

  server.listen(options.listen, options.host ?? "127.0.0.1");
  return server;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [listenText, targetFile, holdText] = process.argv.slice(2);
  const listen = port(listenText ?? "");
  const holdSeconds = Number(holdText);
  if (listen === undefined || !targetFile || !Number.isInteger(holdSeconds) || holdSeconds <= 0) {
    process.stderr.write("usage: front.ts <port> <target file> <hold seconds>\n");
    process.exit(2);
  }
  startFront({ listen, targetFile, holdMs: holdSeconds * 1000 });
}
