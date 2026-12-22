import { test } from "node:test";
import assert from "node:assert/strict";
import { maskSecretLiterals, redactSecrets } from "../plugins/chassis/src/redact-secrets.ts";

test("only a whole shell reference stays readable where a secret goes", () => {
  for (const mask of [maskSecretLiterals, redactSecrets]) {
    for (const secret of [
      "$ummer2026!",
      "$2b$12$short.hash",
      "$ummer;2026!",
      "$ummer,2026!",
      "$ummer)2026!",
      '$ummer"2026',
      "$ummer\\x",
    ]) {
      assert.ok(!/ummer|short/.test(mask(`password=${secret}`)), secret);
      assert.equal(mask(`Bearer ${secret}`), "Bearer [redacted]");
      assert.equal(mask(`Basic ${secret}`), "[redacted]");
    }
    assert.ok(!mask("password=${X:-hunter2}").includes("hunter2"));
    for (const reference of ["$TOKEN", "${TOKEN}", "$(pass show x)"])
      for (const rest of [" next", "; next", "&page=2 -X DELETE"])
        assert.equal(
          mask(`password=${reference}${rest}`).includes(reference),
          mask === maskSecretLiterals,
          `${reference}${rest}`,
        );
  }
  const call = JSON.stringify({ command: 'deploy "token=$TOKEN"', next: "x" });
  assert.equal(maskSecretLiterals(call), call);
});
