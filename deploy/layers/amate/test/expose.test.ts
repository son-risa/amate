import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { inheritedEnv } from "./fixture.ts";

const SCRIPT = "deploy/layers/amate/expose.sh";

interface Target {
  port: number;
  accepts: string[];
  close: () => Promise<void>;
}

interface Reply {
  status: number;
  session?: boolean;
}

async function target(reply: (wantsHtml: boolean, path: string) => Reply): Promise<Target> {
  const accepts: string[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    const accept = String(req.headers.accept ?? "");
    const path = String(req.url ?? "/");
    if (path !== "/auth/login") accepts.push(accept);
    const r = reply(accept.includes("text/html"), path);
    res.writeHead(r.status, {
      "content-type": "application/json",
      ...(r.session ? { "set-cookie": "portal_session=abc; Path=/; HttpOnly" } : {}),
    });
    res.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    accepts,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const login = "/auth/login";
const portal = (onLogin: Reply, onHtml: Reply, onApi: Reply) =>
  target((wantsHtml, path) => {
    if (path === login) return onLogin;
    return wantsHtml ? onHtml : onApi;
  });

const signsInProperly = () => portal({ status: 302 }, { status: 302 }, { status: 401 });
const bypassArmed = () => portal({ status: 302, session: true }, { status: 200 }, { status: 200 });
const playground = () => portal({ status: 302 }, { status: 200, session: true }, { status: 401 });
const playgroundBusy = () => portal({ status: 302 }, { status: 429 }, { status: 401 });
const playgroundBehindARedirectingSurface = () =>
  portal({ status: 302 }, { status: 302, session: true }, { status: 401 });
const bypassBehindARedirectingSurface = () => portal({ status: 302, session: true }, { status: 302 }, { status: 401 });
const notAPortal = () => portal({ status: 404 }, { status: 302 }, { status: 401 });

function check(port: number): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      "bash",
      [SCRIPT, "--check", "--port", String(port)],
      { encoding: "utf8", env: inheritedEnv() },
      (err, stdout, stderr) => {
        const code = err && typeof (err as { code?: number }).code === "number" ? (err as { code: number }).code : 0;
        resolve({ code, out: `${stdout}${stderr}` });
      },
    );
  });
}

async function verdict(make: () => Promise<Target>): Promise<{ code: number; out: string; accepts: string[] }> {
  const t = await make();
  try {
    return { ...(await check(t.port)), accepts: t.accepts };
  } finally {
    await t.close();
  }
}

test("a portal that sends a browser to sign in and refuses the API may be exposed", async () => {
  const r = await verdict(signsInProperly);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /safe to expose/);
});

test("a portal whose local-auth bypass is armed answers both probes and is refused", async () => {
  const r = await verdict(bypassArmed);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /browser 200, API 200/);
});

test("a playground portal is refused, and only the browser probe sees it", async () => {
  const r = await verdict(playground);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /browser 200, API 401/);
  assert.match(r.out, /PORTAL_PLAYGROUND/);
});

test("a playground out of seats is refused too — it gives sessions when it has them", async () => {
  const r = await verdict(playgroundBusy);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /browser 429, API 401/);
});

test("both probes are sent, and one of them asks for HTML", async () => {
  const r = await verdict(signsInProperly);
  assert.equal(r.accepts.length, 2, r.out);
  assert.equal(
    r.accepts.filter((a) => a.includes("text/html")).length,
    1,
    "the API probe alone cannot see a playground, so one probe must look like a browser",
  );
  assert.equal(r.accepts.filter((a) => a === "application/json").length, 1);
});

test("a port nothing listens on is refused, because a proxy outlives what it points at", async () => {
  const r = await check(1);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /nothing answers/);
});

test("a playground whose surface redirects the root looks like a sign-in, and is still refused", async () => {
  const r = await verdict(playgroundBehindARedirectingSurface);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /portal_session cookie/);
});

test("a portal that really sends the browser to sign in sets no session cookie, so it passes", async () => {
  const r = await verdict(signsInProperly);
  assert.equal(r.code, 0, r.out);
});

test("a bypassed portal is caught at /auth/login even when its surface disguises the root", async () => {
  const r = await verdict(bypassBehindARedirectingSurface);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /auth\/login handed back a portal_session/);
  assert.match(r.out, /PORTAL_LOCAL_AUTH_BYPASS/);
});

test("something that is not a portal 404s that path and is judged on the root alone", async () => {
  const r = await verdict(notAPortal);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /safe to expose/);
});

test("the success path leaves no temp file behind, because exec never runs an EXIT trap", async () => {
  const t = await signsInProperly();
  const sandbox = mkdtempSync(join(tmpdir(), "expose-"));
  const bin = join(sandbox, "bin");
  const scratch = join(sandbox, "tmp");
  mkdirSync(bin);
  mkdirSync(scratch);
  const stub = join(bin, "tailscale");
  writeFileSync(stub, "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(stub, 0o755);
  try {
    const code = await new Promise<number>((resolve) => {
      execFile(
        "bash",
        [SCRIPT, "--port", String(t.port)],
        { encoding: "utf8", env: { ...inheritedEnv(), PATH: `${bin}:${process.env.PATH ?? ""}`, TMPDIR: scratch } },
        (err) =>
          resolve(err && typeof (err as { code?: number }).code === "number" ? (err as { code: number }).code : 0),
      );
    });
    assert.equal(code, 0);
    assert.deepEqual(readdirSync(scratch), [], "the header dumps must be gone before exec replaces the process");
  } finally {
    await t.close();
  }
});
