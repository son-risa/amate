import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signedOutCookies } from "../src/session.ts";

test("signing out ends the identity provider's session, not just the portal cookie", () => {
  const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const route = 'if (pathname === "/auth/logout"';
  const logoutStart = source.indexOf(route);
  const nextRoute = source.indexOf("pathname === ", logoutStart + route.length);
  const logout = source.slice(logoutStart, nextRoute === -1 ? undefined : nextRoute);
  assert.match(
    logout,
    /providerLogoutUrl\(logoutHint\(req\)\)/,
    "clearing only the portal cookie leaves the OP session alive — the next visit signs the user straight back in",
  );
  assert.match(source, /url\.searchParams\.set\("post_logout_redirect_uri"/);
  assert.match(
    source,
    /if \(hint\) url\.searchParams\.set\("id_token_hint", hint\);/,
    "without the ID token a provider may show a confirmation page or refuse the logout outright",
  );
  assert.match(
    source,
    /url\.searchParams\.set\("client_id"/,
    "rust-idp rejects an unregistered redirect unless it can resolve the client",
  );
});

test("with no end-session endpoint configured, sign-out still completes locally", () => {
  const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(source, /if \(!endSessionEndpoint\) return null;/);
  assert.match(source, /location: providerLogout \?\? redirectTo/);
  const redirect = /const redirectTo = (.+);/.exec(source)?.[1] ?? "";
  assert.deepEqual(
    [...redirect.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(),
    ["/", "/auth/signed-out"],
    "without an end-session endpoint the browser lands on this portal's own pages, never the provider",
  );
});

test("signing out ends an impersonation instead of leaving it armed for the next session", () => {
  const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const route = 'if (pathname === "/auth/logout"';
  assert.equal(source.split(route).length, 2, "the logout route is found exactly once");
  const start = source.indexOf(route);
  const logout = source.slice(start, source.indexOf("pathname === ", start + route.length));
  assert.match(logout, /\.\.\.signedOutCookies\(/, "the cookie outlives the session and silently revives");
  assert.ok(
    signedOutCookies(true, undefined).some((c) => c.startsWith("portal_impersonate=;") && c.includes("Max-Age=0")),
    "the cookie outlives the session and silently revives",
  );
  assert.match(logout, /coreImpersonate\("stop"/, "core would otherwise never close the audit entry it opened");
});

test("an unauthenticated callback cannot write a row into the operator's audit log", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const callback = src.slice(src.indexOf("async function authCallback("));
  const preamble = callback.slice(0, callback.indexOf("consumeState(tmp.state)"));
  assert.doesNotMatch(
    preamble,
    /reportAuth\(/,
    "/auth/callback is reachable by anyone; a refusal it can trigger at will is a write into the audit log",
  );
  assert.doesNotMatch(
    preamble,
    /searchParams\.get\("error"\) \?\? ""/,
    "the provider's error text is caller-controlled and must not be interpolated into what we store or show",
  );
});

test("an audited denial carries the untranslated reason and whoever we managed to identify", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(
    src,
    /const reason = errMessage\(e, "sign-in failed"\);\s*\n\s*reportAuth\(req, "sign_in_denied", attempted, reason\);/,
    "a translated reason stores one cause under N strings, and an empty principal loses the identity we had",
  );
  assert.match(src, /if \(typeof claims\.sub === "string"\) attempted = claims\.sub;/);
  assert.match(src, /if \(typeof info\.email === "string"\) attempted = info\.email;/);
});

test("the audit post is nonced and its refusal is noticed", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("function reportAuth("), src.indexOf("function providerLogoutUrl("));
  assert.match(
    fn,
    /withSourceAuthNonce\("\/v1\/auth-audit"/,
    "core dedupes on the signature; identical denials collapse",
  );
  assert.match(fn, /if \(!r\.ok\)/, "fetch resolves on 401 and 500, so a bare catch reports nothing");
});

test("the logout hint outlives a renewed session", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(
    src,
    /LOGOUT_HINT_COOKIE, sealed, \{ path: "\/auth", maxAge: SESSION_MAX_TTL_S/,
    "a session renews past SESSION_TTL_S, and a hint that expired first is a sign-out without id_token_hint",
  );
});

test("a non-Slack issuer whose endpoints did not resolve refuses to start", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(src, /\.filter\(\(\[, value\]\) => isSlackIssuer\(value\)\)/);
  assert.match(
    src,
    /left \$\{unresolved\.join\(", "\) \|\| "OIDC_JWKS_URI"\} at the Slack default/,
    "booting with another provider's authorize endpoint sends every user to an invalid_client error",
  );
  assert.match(src, /attempt <= DISCOVERY_ATTEMPTS/, "one 5s attempt at boot turns a network blip into a crash loop");
});
