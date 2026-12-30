import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { test, type TestContext } from "node:test";

const ENTRY = new URL("../src/index.ts", import.meta.url).href;
const START = `
const auth = await import(process.env.ENTRY);
await auth.startServer({ port: Number(process.env.PORT), host: "127.0.0.1" });
`;
const SIGNING_JWK = JSON.stringify(
  generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }),
);

async function listening(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

const closed = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listening(server);
  await closed(server);
  return port;
}

async function settle(check: () => boolean, log: () => string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`condition never held: ${log()}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function startAuth(t: TestContext, env: Record<string, string>) {
  const port = await freePort();
  const child = spawn(process.execPath, ["--input-type=module", "-e", START], {
    env: {
      PATH: process.env.PATH!,
      ENTRY,
      PORT: String(port),
      AUTH_ISSUER: "https://auth.example.test/idp",
      AUTH_REDIRECT_URI: "https://auth.example.test/auth/callback",
      AUTH_CLIENT_ID: "qm-portal",
      AUTH_CLIENT_SECRET: "made-up-client-words".repeat(3),
      AUTH_TOKEN_SECRET: "made-up-token-words".repeat(3),
      AUTH_SIGNING_JWK: SIGNING_JWK,
      AUTH_ALLOWED_EMAILS: "admin@example.com",
      AUTH_EMAIL_FROM: "qm <no-reply@example.com>",
      CORE_SIGNING_SECRET: "made-up-source-words".repeat(3),
      CORE_API_URL: "http://127.0.0.1:9",
      ...env,
    },
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));
  const exited = once(child, "close");
  t.after(async () => {
    child.kill("SIGKILL");
    await exited;
  });
  await settle(
    () => log.includes("sign-in broker on") || child.exitCode !== null,
    () => log,
  );
  return { base: `http://127.0.0.1:${port}`, child, exited, log: () => log };
}

async function fakeSmtp(t: TestContext) {
  const refuse = { recipient: false, credentials: false };
  const lines: string[] = [];
  const messages: string[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    let buffer = "";
    let message: string | null = null;
    socket.setEncoding("utf8");
    socket.on("error", () => undefined);
    socket.write("220 smtp.example.test ESMTP\r\n");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.indexOf("\r\n"); end !== -1; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (message !== null) {
          if (line !== ".") message += `${line.startsWith(".") ? line.slice(1) : line}\n`;
          else {
            messages.push(message);
            message = null;
            socket.write("250 queued\r\n");
          }
          continue;
        }
        lines.push(line);
        const verb = line.split(" ")[0]!.toUpperCase();
        if (verb === "EHLO") socket.write("250-smtp.example.test\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (verb === "AUTH") socket.write(refuse.credentials ? "535 bad credentials\r\n" : "235 accepted\r\n");
        else if (verb === "MAIL") socket.write("250 ok\r\n");
        else if (verb === "RCPT") socket.write(refuse.recipient ? "550 no such user\r\n" : "250 ok\r\n");
        else if (verb === "DATA") {
          message = "";
          socket.write("354 go ahead\r\n");
        } else if (verb === "QUIT") socket.end("221 bye\r\n");
        else socket.write("502 not implemented\r\n");
      }
    });
  });
  const port = await listening(server);
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await closed(server);
  });
  return { port, refuse, lines, messages };
}

async function fakeCore(t: TestContext): Promise<string> {
  const server = createHttpServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(req.url!.startsWith("/v1/auth/broker/claim") ? { claimed: JSON.parse(body).ids[0] } : {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const outcomes = (log: string) => log.match(/^.*(sign-in link sent to|could not be delivered).*$/gm) ?? [];

async function askForLink(auth: Awaited<ReturnType<typeof startAuth>>): Promise<string> {
  const before = outcomes(auth.log()).length;
  const query = new URLSearchParams({
    response_type: "code",
    client_id: "qm-portal",
    redirect_uri: "https://auth.example.test/auth/callback",
    scope: "openid email",
    state: "made-up-state",
    nonce: "made-up-nonce",
    code_challenge: createHash("sha256").update("made-up-verifier".repeat(3)).digest("base64url"),
    code_challenge_method: "S256",
  });
  const form = await (await fetch(`${auth.base}/authorize?${query}`)).text();
  const request = /name="request" value="([^"]+)"/.exec(form)![1]!;
  const sent = await fetch(`${auth.base}/authorize`, {
    method: "POST",
    body: new URLSearchParams({ request, email: "admin@example.com" }),
  });
  assert.equal(sent.status, 200, auth.log());
  await settle(() => outcomes(auth.log()).length > before, auth.log);
  return outcomes(auth.log()).at(-1)!;
}

function decodedPart(raw: string, type: string): string {
  const section = raw.split("\n--").find((part) => part.includes(`Content-Type: ${type}`)) ?? "";
  return Buffer.from(section.slice(section.indexOf("\n\n")), "base64").toString("utf8");
}

test("PRM-450: a sign-in email goes over SMTP with the configured sender, recipient and credentials, and a refusal comes back as an error", async (t) => {
  const smtp = await fakeSmtp(t);
  const env = {
    CORE_API_URL: await fakeCore(t),
    AUTH_EMAIL_TRANSPORT: "smtp",
    AUTH_BRAND_NAME: "qm\r\nBcc: attacker@evil.test",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtp.port),
    SMTP_USERNAME: "made-up-user",
    SMTP_PASSWORD: "made-up-mail-words",
    SMTP_TLS: "none",
  };
  const auth = await startAuth(t, env);
  assert.match(await askForLink(auth), /sign-in link sent to admin@example\.com/);
  const verbs = smtp.lines.map((line) => line.split(" ")[0]);
  assert.deepEqual(verbs.slice(0, 5), ["EHLO", "AUTH", "MAIL", "RCPT", "DATA"]);
  const credentials = Buffer.from(smtp.lines[1]!.slice("AUTH PLAIN ".length), "base64").toString("utf8");
  assert.equal(credentials, "\0made-up-user\0made-up-mail-words");
  assert.equal(smtp.lines[2], "MAIL FROM:<no-reply@example.com>");
  assert.deepEqual(
    smtp.lines.filter((line) => line.startsWith("RCPT")),
    ["RCPT TO:<admin@example.com>"],
  );
  const raw = smtp.messages[0]!;
  const headers = raw.slice(0, raw.indexOf("\n\n"));
  assert.match(headers, /^From: qm <no-reply@example\.com>$/m);
  assert.match(headers, /^To: admin@example\.com$/m);
  assert.match(headers, /^Subject: Sign in to qm/m);
  assert.doesNotMatch(headers, /^Bcc:/im);
  assert.match(headers, /^Auto-Submitted: auto-generated$/m);
  assert.match(headers, /^Content-Type: multipart\/alternative;/m);
  assert.match(decodedPart(raw, "text/plain"), /https:\/\/auth\.example\.test\/idp\/verify#token=/);
  assert.match(decodedPart(raw, "text/html"), /<a href="https:\/\/auth\.example\.test\/idp\/verify#token=/);

  smtp.refuse.recipient = true;
  assert.match(await askForLink(auth), /could not be delivered: .*550 no such user/);
  smtp.refuse.recipient = false;
  smtp.refuse.credentials = true;
  assert.match(await askForLink(auth), /could not be delivered: .*535 bad credentials/);
  assert.equal(smtp.messages.length, 1);
  smtp.refuse.credentials = false;
  assert.match(await askForLink(auth), /sign-in link sent to/);

  const upgrading = await startAuth(t, { ...env, SMTP_TLS: "starttls" });
  smtp.lines.length = 0;
  const outcome = await askForLink(upgrading);
  assert.ok(smtp.lines[0]?.startsWith("EHLO"), outcome);
  assert.deepEqual(
    smtp.lines.filter((line) => line.startsWith("AUTH")),
    [],
  );
  assert.match(outcome, /could not be delivered: .*STARTTLS/);
  assert.equal(smtp.messages.length, 2);
});

test("PRM-1554: NODE_ENV with a space or a newline around production still refuses a plain http issuer or callback", async (t) => {
  const cleartext = [
    ["AUTH_ISSUER", "http://auth.example.test/idp"],
    ["AUTH_REDIRECT_URI", "http://auth.example.test/auth/callback"],
  ] as const;
  for (const NODE_ENV of [" production ", "production\n"]) {
    const secure = await startAuth(t, { NODE_ENV, RESEND_API_KEY: "made-up-mail-words" });
    assert.equal(secure.child.exitCode, null, secure.log());
    assert.equal((await fetch(`${secure.base}/healthz`)).status, 200);
    for (const [name, value] of cleartext) {
      const refused = await startAuth(t, { NODE_ENV, RESEND_API_KEY: "made-up-mail-words", [name]: value });
      const spelled = `${JSON.stringify(NODE_ENV)} ${name}: ${refused.log()}`;
      assert.ok(!refused.log().includes("sign-in broker on"), spelled);
      await refused.exited;
      assert.equal(refused.child.exitCode, 1, spelled);
      assert.ok(refused.log().includes(`${name} must be https in production`), spelled);
    }
  }
});
