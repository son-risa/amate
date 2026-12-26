import { readFileSync } from "node:fs";
import { PORTAL_IDENTITY_SECRET } from "../plugins/chassis/src/env.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";

const USAGE = `qm MCP server registry

  node scripts/mcp-servers.ts list
  node scripts/mcp-servers.ts add <id> --url <url> --auth <none|bearer|client-credentials>
       [--name <label>] [--writable] [--disabled] [--no-validate]
       [--bearer-token-file <path|->]
       [--client-id <id> --client-secret-file <path|->]
  node scripts/mcp-servers.ts remove <id> --yes

A server can be marked read-only, which offers all its tools in read-only turns. This command
never sets that mark; --writable takes it off a server that has it.
Reads CORE_SIGNING_SECRET, CORE_API_URL and ADMIN_ACTOR from the environment, and
PORTAL_IDENTITY_SECRET when the core signs portal identities with its own secret.
Secrets are read from files or stdin so they stay out of the shell history and ps.`;

function die(message: string, withUsage = false): never {
  console.error(message);
  if (withUsage) console.error(`\n${USAGE}`);
  process.exit(1);
}

const SECRET = process.env.CORE_SIGNING_SECRET;
const BASE = (process.env.CORE_API_URL ?? "").replace(/\/$/, "");
const ACTOR = process.env.ADMIN_ACTOR;
if (!SECRET) die("CORE_SIGNING_SECRET is required.");
if (!BASE) die("CORE_API_URL is required.");
if (!ACTOR) die("ADMIN_ACTOR is required (the admin principal, e.g. someone@example.com@acme).");
if (ACTOR.split("@").length < 3)
  die("ADMIN_ACTOR must name the principal and the organization, e.g. someone@example.com@acme.");

const argv = process.argv.slice(2);
const command = argv[0];
const positional = argv.slice(1).filter((a) => !a.startsWith("--"));

function flag(name: string): boolean {
  return argv.includes(`--${name}`);
}

function option(name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (value === undefined || value.startsWith("--")) die(`--${name} needs a value.`, true);
  return value;
}

function secretFrom(name: string): string | undefined {
  const path = option(name);
  if (path === undefined) return undefined;
  const raw = path === "-" ? readFileSync(0, "utf8") : readFileSync(path, "utf8");
  const value = raw.trim();
  if (!value) die(`--${name} read an empty value from ${path === "-" ? "stdin" : path}.`);
  return value;
}

async function call(method: string, path: string, bodyObj?: unknown): Promise<{ status: number; json: unknown }> {
  const body = bodyObj === undefined ? "" : JSON.stringify(bodyObj);
  const headers = signedRequestHeaders(SECRET, method, path, body, {
    "content-type": "application/json",
    "x-admin-actor": ACTOR!,
    [PORTAL_IDENTITY_HEADER]: mintPortalIdentity(
      { p: ACTOR!.slice(0, ACTOR!.lastIndexOf("@")), exp: Date.now() + 60_000 },
      PORTAL_IDENTITY_SECRET!,
    ),
  });
  const res = await fetch(BASE + path, { method, headers, ...(body ? { body } : {}) });
  const raw = await res.text();
  return { status: res.status, json: raw ? JSON.parse(raw) : null };
}

function report(status: number, json: unknown): never {
  if (status >= 400) {
    console.error(`HTTP ${status}`);
    console.error(JSON.stringify(json, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(json, null, 2));
  process.exit(0);
}

const AUTH_MODES = ["none", "bearer", "client-credentials"];

async function add(id: string): Promise<never> {
  const url = option("url") ?? die("--url is required.", true);
  const auth = option("auth") ?? die("--auth is required.", true);
  if (!AUTH_MODES.includes(auth)) die(`--auth must be one of ${AUTH_MODES.join(", ")}.`);

  const bearerToken = secretFrom("bearer-token-file");
  const clientId = option("client-id");
  const clientSecret = secretFrom("client-secret-file");

  if (auth === "bearer" && !bearerToken) die("--auth bearer needs --bearer-token-file.");
  if (auth === "client-credentials" && !(clientId && clientSecret))
    die("--auth client-credentials needs --client-id and --client-secret-file.");
  if (auth === "none" && (bearerToken || clientId || clientSecret))
    die("--auth none takes no credentials; drop them or pick another mode.");
  if (auth === "bearer" && (clientId || clientSecret)) die("--auth bearer takes only --bearer-token-file.");
  if (auth === "client-credentials" && bearerToken) die("--auth client-credentials does not take --bearer-token-file.");

  const { status, json } = await call("PUT", `/v1/admin/mcp-servers/${encodeURIComponent(id)}`, {
    url,
    auth,
    ...(option("name") ? { name: option("name") } : {}),
    ...(bearerToken ? { bearerToken } : {}),
    ...(clientId ? { clientId } : {}),
    ...(clientSecret ? { clientSecret } : {}),
    ...(flag("writable") ? { readOnly: false } : {}),
    enabled: !flag("disabled"),
    ...(flag("no-validate") ? { validate: false } : {}),
  });
  return report(status, json);
}

if (command === "list") {
  const { status, json } = await call("GET", "/v1/admin/mcp-servers");
  report(status, json);
} else if (command === "add") {
  await add(positional[0] ?? die("add needs an id.", true));
} else if (command === "remove") {
  const id = positional[0] ?? die("remove needs an id.", true);
  if (!flag("yes")) die(`remove deletes the ${id} registration for every scope. Pass --yes to confirm.`);
  const { status, json } = await call("DELETE", `/v1/admin/mcp-servers/${encodeURIComponent(id)}`);
  report(status, json);
} else {
  die(command ? `unknown command: ${command}` : "a command is required.", true);
}
