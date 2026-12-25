import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { connect, createServer as createNetServer } from "node:net";
import { execFile } from "node:child_process";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFront } from "../front.ts";
import { inheritedEnv } from "./fixture.ts";

function listening(server: Server): Promise<number> {
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done((server.address() as { port: number }).port)));
}

function closed(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise((done) => server.close(() => done()));
}

function point(file: string, port: number): void {
  writeFileSync(`${file}.new`, `${port}\n`);
  renameSync(`${file}.new`, file);
}

function fetchVia(
  port: number,
  path: string,
  options: { method?: string; body?: string; headers?: Record<string, string> } = {},
) {
  return new Promise<{ status: number; body: string; cookies: string[]; headers: Record<string, unknown> }>(
    (done, fail) => {
      const req = request(
        { host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers ?? {} },
        (res) => {
          let body = "";
          res.on("data", (chunk) => (body += String(chunk)));
          res.on("end", () =>
            done({
              status: res.statusCode ?? 0,
              body,
              cookies: (res.headers["set-cookie"] as string[] | undefined) ?? [],
              headers: res.headers,
            }),
          );
        },
      );
      req.on("error", fail);
      req.end(options.body);
    },
  );
}

async function slot(name: string) {
  const streams: Array<(text: string) => void> = [];
  const server = createServer((req, res) => {
    if (req.url === "/early") {
      res.end(`${name}-early`);
      return;
    }
    if (req.url === "/big") {
      res.end("y".repeat(4 * 1024 * 1024));
      return;
    }
    if (req.url === "/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${name}-open\n\n`);
      streams.push((text) => res.end(`data: ${text}\n\n`));
      return;
    }
    let body = "";
    req.on("data", (chunk) => (body += String(chunk)));
    req.on("end", () => {
      res.setHeader("set-cookie", [`a=${name}; Path=/`, `b=${name}; Path=/`]);
      res.end(
        JSON.stringify({
          name,
          host: req.headers.host,
          method: req.method,
          body,
          url: req.url,
          length: req.headers["content-length"],
        }),
      );
    });
  });
  return { server, port: await listening(server), finish: (text: string) => streams.forEach((end) => end(text)) };
}

test(
  "the front sends each new request to the current target, keeps a request already running on the side it started, and passes headers and bodies through",
  { timeout: 20_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    const b = await slot("b");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    const port = (front.address() as { port: number }).port;
    try {
      const first = await fetchVia(port, "/x?y=1", { headers: { host: "notes.example.com" } });
      const seen = JSON.parse(first.body) as Record<string, string>;
      assert.equal(seen.name, "a");
      assert.equal(
        seen.host,
        "notes.example.com",
        "the front rewrote Host, so app domains would route to the wrong place",
      );
      assert.equal(seen.url, "/x?y=1");
      assert.deepEqual(first.cookies, ["a=a; Path=/", "b=a; Path=/"], "a second Set-Cookie was lost");

      const streaming = new Promise<string>((done) => {
        request({ host: "127.0.0.1", port, path: "/stream" }, (res) => {
          let text = "";
          res.on("data", (chunk) => (text += String(chunk)));
          res.on("end", () => done(text));
        }).end();
      });
      await new Promise((done) => setTimeout(done, 100));
      point(target, b.port);
      const after = JSON.parse((await fetchVia(port, "/", { method: "POST", body: "hello" })).body) as Record<
        string,
        string
      >;
      assert.equal(after.name, "b", "a request after the switch still went to the old side");
      assert.equal(after.body, "hello");
      a.finish("a-done");
      assert.equal(
        await streaming,
        "data: a-open\n\ndata: a-done\n\n",
        "the switch cut a stream that was already open",
      );

      await closed(b.server);
      assert.equal((await fetchVia(port, "/")).status, 502);
    } finally {
      a.finish("a-done");
      await closed(front);
      await closed(a.server);
      if (b.server.listening) await closed(b.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("the front answers 503 rather than guessing when it has no target", async () => {
  const dir = mkdtempSync(join(tmpdir(), "front-"));
  const front = startFront({ listen: 0, targetFile: join(dir, "missing"), holdMs: 1_000 });
  await new Promise((done) => front.once("listening", done));
  try {
    assert.equal((await fetchVia((front.address() as { port: number }).port, "/")).status, 503);
  } finally {
    await closed(front);
    rmSync(dir, { recursive: true, force: true });
  }
});

function rawExchange(port: number, requests: Array<string | (() => void)>): Promise<string[]> {
  return new Promise((done, fail) => {
    const socket = connect(port, "127.0.0.1");
    const answers: string[] = [];
    let buffer = "";
    let next = 0;
    const send = () => {
      while (next < requests.length && typeof requests[next] === "function") (requests[next++] as () => void)();
      if (next < requests.length) socket.write(requests[next++] as string);
      else socket.end();
    };
    socket.on("connect", send);
    socket.on("data", (chunk) => {
      buffer += String(chunk);
      for (;;) {
        const head = buffer.indexOf("\r\n\r\n");
        if (head === -1) return;
        const length = Number(/content-length: (\d+)/i.exec(buffer.slice(0, head))?.[1] ?? 0);
        if (buffer.length < head + 4 + length) return;
        answers.push(buffer.slice(head + 4, head + 4 + length));
        buffer = buffer.slice(head + 4 + length);
        send();
      }
    });
    socket.on("close", () => done(answers));
    socket.on("error", fail);
  });
}

test(
  "on one kept-alive connection, a request asking for an upgrade does not pin the next request to the old side",
  { timeout: 20_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    const b = await slot("b");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    try {
      const answers = await rawExchange((front.address() as { port: number }).port, [
        "GET /early HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
        () => point(target, b.port),
        "GET /early HTTP/1.1\r\nHost: x\r\n\r\n",
      ]);
      assert.deepEqual(answers, ["a-early", "b-early"]);
    } finally {
      await closed(front);
      await closed(a.server);
      await closed(b.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "a body the upstream answered without reading is drained, so the next request on the connection still gets through",
  { timeout: 20_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    try {
      const body = "x".repeat(2_000_000);
      const answers = await rawExchange((front.address() as { port: number }).port, [
        `POST /early HTTP/1.1\r\nHost: x\r\nContent-Length: ${body.length}\r\n\r\n${body}`,
        "GET /early HTTP/1.1\r\nHost: x\r\n\r\n",
        "GET /echo HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n",
      ]);
      assert.equal(answers.length, 3, `only ${answers.length} answers came back on the kept-alive connection`);
      assert.equal(answers[1], "a-early");
      assert.equal((JSON.parse(answers[2]!) as { body: string }).body, "hello", "a chunked GET body lost its framing");
    } finally {
      await closed(front);
      await closed(a.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "a GET that declares its body length only through Connection still reaches the upstream with that length",
  { timeout: 20_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    try {
      const answers = await rawExchange((front.address() as { port: number }).port, [
        "GET /echo HTTP/1.1\r\nHost: x\r\nConnection: keep-alive, content-length\r\nContent-Length: 5\r\n\r\nhello",
        "GET /early HTTP/1.1\r\nHost: x\r\n\r\n",
      ]);
      const echoed = JSON.parse(answers[0]!) as { body: string; length: string };
      assert.equal(echoed.length, "5");
      assert.equal(echoed.body, "hello");
      assert.equal(answers[1], "a-early");
    } finally {
      await closed(front);
      await closed(a.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "a large answer sent while the request body is still arriving comes back whole, and the next request still gets through",
  { timeout: 60_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    try {
      const port = (front.address() as { port: number }).port;
      const upload = join(dir, "body");
      writeFileSync(upload, Buffer.alloc(16 * 1024 * 1024, 120));
      const received = await new Promise<string>((done) =>
        execFile(
          "curl",
          [
            "-s",
            "-o",
            "/dev/null",
            "-w",
            "%{size_download}",
            "--max-time",
            "40",
            "--limit-rate",
            "4M",
            "--data-binary",
            `@${upload}`,
            `http://127.0.0.1:${port}/big`,
          ],
          { env: inheritedEnv() },
          (error, stdout) => done(error ? `curl rc ${String(error.code)} after ${stdout}` : stdout),
        ),
      );
      assert.equal(received, String(4 * 1024 * 1024), "the answer was cut short");
      assert.equal((await fetchVia(port, "/early")).body, "a-early");
    } finally {
      await closed(front);
      await closed(a.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "kept-alive connections to the side the front left close on their own, so the old side drains",
  { timeout: 20_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "front-"));
    const target = join(dir, "target");
    const a = await slot("a");
    const b = await slot("b");
    point(target, a.port);
    const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
    await new Promise((done) => front.once("listening", done));
    const open = () => new Promise<number>((done) => a.server.getConnections((_error, count) => done(count)));
    try {
      const port = (front.address() as { port: number }).port;
      assert.equal(JSON.parse((await fetchVia(port, "/")).body).name, "a");
      point(target, b.port);
      assert.equal(JSON.parse((await fetchVia(port, "/")).body).name, "b");
      const began = Date.now();
      while ((await open()) > 0 && Date.now() - began < 10_000) await new Promise((done) => setTimeout(done, 200));
      assert.equal(await open(), 0, "a kept-alive connection to the old side never closed");
    } finally {
      await closed(front);
      await closed(a.server);
      await closed(b.server);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("a GET the client already gave up on is not sent to the upstream again", { timeout: 20_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "front-"));
  const target = join(dir, "target");
  let connections = 0;
  const upstream = createNetServer((socket) => {
    connections += 1;
    let seen = "";
    socket.on("data", (chunk) => {
      seen += String(chunk);
      if (seen.split("\r\n\r\n").length === 2)
        socket.write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: keep-alive\r\n\r\nfirst");
    });
    socket.on("error", () => undefined);
  });
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", () => done()));
  point(target, (upstream.address() as { port: number }).port);
  const front = startFront({ listen: 0, targetFile: target, holdMs: 1_000 });
  await new Promise((done) => front.once("listening", done));
  const port = (front.address() as { port: number }).port;
  try {
    assert.equal((await fetchVia(port, "/one")).body, "first");
    await new Promise<void>((done) => {
      const client = connect(port, "127.0.0.1", () => {
        client.write("GET /two HTTP/1.1\r\nHost: x\r\n\r\n");
        setTimeout(() => {
          client.destroy();
          done();
        }, 300);
      });
    });
    await new Promise((done) => setTimeout(done, 500));
    assert.equal(connections, 1, "the front opened a new connection to send a request nobody was waiting for");
  } finally {
    await closed(front);
    await new Promise<void>((done) => upstream.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  }
});

async function heldFront(holdMs: number, to: number) {
  const dir = mkdtempSync(join(tmpdir(), "front-"));
  point(join(dir, "target"), to);
  writeFileSync(join(dir, "hold"), "");
  const front = startFront({ listen: 0, targetFile: join(dir, "target"), holdMs });
  await new Promise((done) => front.once("listening", done));
  const port = (front.address() as { port: number }).port;
  return { dir, port, done: () => closed(front).then(() => rmSync(dir, { recursive: true, force: true })) };
}

async function freePort(): Promise<number> {
  const probe = createServer();
  const port = await listening(probe);
  await closed(probe);
  return port;
}

test(
  "while a swap holds the front, a request waits until the target is healthy, then goes through",
  { timeout: 20_000 },
  async () => {
    const to = await freePort();
    const held = await heldFront(10_000, to);
    let ready = false;
    const late = createServer((req, res) => {
      if (req.url === "/healthz") res.writeHead(ready ? 200 : 503).end();
      else res.end("new-side");
    });
    try {
      const began = Date.now();
      const answer = fetchVia(held.port, "/page");
      await new Promise((done) => setTimeout(done, 500));
      await new Promise<void>((done) => late.listen(to, "127.0.0.1", () => done()));
      await new Promise((done) => setTimeout(done, 700));
      ready = true;
      assert.deepEqual(await answer.then((got) => [got.status, got.body]), [200, "new-side"]);
      assert.ok(Date.now() - began >= 1_100, "the request went through before the new side was healthy");
    } finally {
      await held.done();
      if (late.listening) await closed(late);
    }
  },
);

test(
  "a hold does not slow a healthy target, outlasting it gives a 503 reload page, and without it a dead target is 502 at once",
  { timeout: 20_000 },
  async () => {
    const a = await slot("a");
    const held = await heldFront(600, a.port);
    try {
      assert.equal(JSON.parse((await fetchVia(held.port, "/")).body).name, "a");
      const dead = await freePort();
      point(join(held.dir, "target"), dead);
      const said: string[] = [];
      const write = process.stderr.write.bind(process.stderr);
      process.stderr.write = (chunk: string | Uint8Array) => (said.push(String(chunk)), true);
      const page = await fetchVia(held.port, "/").finally(() => (process.stderr.write = write));
      assert.ok(
        said.some((line) => line.startsWith(`[front] held 600ms, ${dead} still not healthy: `)),
        `the 503 left no reason in the log:\n${said.join("")}`,
      );
      assert.equal(page.status, 503);
      assert.match(String(page.headers["content-type"]), /text\/html/);
      assert.match(page.body, /この頁は自動で開き直します/);
      assert.match(page.body, /This page reloads when it is ready/);
      rmSync(join(held.dir, "hold"));
      const began = Date.now();
      assert.equal((await fetchVia(held.port, "/")).status, 502);
      assert.ok(Date.now() - began < 2_000, "an unheld request to a dead target waited");
    } finally {
      await held.done();
      await closed(a.server);
    }
  },
);
