import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalJson } from "../src/canonical-json.ts";
import {
  capture,
  deploymentSecretValue,
  flyBin,
  isInvalidSecret,
  readEnvFile,
  runInheritAsync,
  writeEnvValue,
} from "../src/util.ts";

test("capture accepts CLI output larger than Node's one-megabyte default", () => {
  const output = capture(process.execPath, ["-e", 'process.stdout.write("x".repeat(2 * 1024 * 1024))']);
  assert.equal(output.length, 2 * 1024 * 1024);
});

test("managed credential encryption keys require strong material", () => {
  assert.equal(isInvalidSecret("CONNECTOR_SECRET_KEY", "short"), true);
  assert.equal(isInvalidSecret("CONNECTOR_SECRET_KEY", "x".repeat(32)), false);
});

test("a blank value means absent on both sides, whichever side it is on", () => {
  const prior = process.env["QM_TEST_SECRET"];
  try {
    process.env["QM_TEST_SECRET"] = "from-env";
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", "from-file"), "from-file", "a real file value wins");
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", ""), "from-env", "a blank file value falls through");
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", "   "), "from-env", "so does a whitespace file value");
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", undefined), "from-env", "so does an absent one");

    for (const blank of ["", "   "]) {
      process.env["QM_TEST_SECRET"] = blank;
      assert.equal(
        deploymentSecretValue("QM_TEST_SECRET", undefined),
        undefined,
        `${JSON.stringify(blank)} in the environment is absent, not a set-and-empty value`,
      );
      assert.equal(deploymentSecretValue("QM_TEST_SECRET", "from-file"), "from-file", "a real file value still wins");
    }

    delete process.env["QM_TEST_SECRET"];
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", undefined), undefined);
    assert.equal(
      deploymentSecretValue("QM_TEST_SECRET", "from-file"),
      "from-file",
      "an absent environment does not hide a real file value",
    );

    process.env["QM_TEST_SECRET"] = " padded-env ";
    assert.equal(
      deploymentSecretValue("QM_TEST_SECRET", undefined),
      " padded-env ",
      "whitespace decides whether a value is present; it never trims the value itself",
    );
    assert.equal(deploymentSecretValue("QM_TEST_SECRET", " padded-file "), " padded-file ");
  } finally {
    if (prior === undefined) delete process.env["QM_TEST_SECRET"];
    else process.env["QM_TEST_SECRET"] = prior;
  }
});

test("flyBin honors $FLY_BIN verbatim", () => {
  const saved = process.env.FLY_BIN;
  try {
    process.env.FLY_BIN = "/opt/fly/bin/flyctl";
    assert.equal(flyBin(), "/opt/fly/bin/flyctl");
  } finally {
    if (saved === undefined) delete process.env.FLY_BIN;
    else process.env.FLY_BIN = saved;
  }
});

test("flyBin falls back to an auto-detected binary name when $FLY_BIN is unset", () => {
  const saved = process.env.FLY_BIN;
  try {
    delete process.env.FLY_BIN;
    assert.ok(["flyctl", "fly"].includes(flyBin()));
  } finally {
    if (saved !== undefined) process.env.FLY_BIN = saved;
  }
});

test("canonicalJson sorts keys and matches JSON.stringify's undefined semantics", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  assert.equal(canonicalJson({ a: undefined, b: 1 }), JSON.stringify({ a: undefined, b: 1 }));
  assert.equal(canonicalJson([1, undefined, "x"]), JSON.stringify([1, undefined, "x"]));
  assert.equal(canonicalJson({ a: [undefined], b: null }), '{"a":[null],"b":null}');
  for (const value of [null, 0, "s", true, [], {}]) {
    assert.equal(canonicalJson(value), JSON.stringify(value));
  }
  assert.equal(canonicalJson(undefined), "");
  assert.equal(canonicalJson({ b: new Date(0), a: 1 }), '{"a":1,"b":"1970-01-01T00:00:00.000Z"}');
});

test("readEnvFile keeps everything after the first '=' verbatim and skips bad keys", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "x.env");
  writeFileSync(file, "GOOD=a=b=c\n1BAD=x\n# comment\nEMPTY=\n");
  assert.deepEqual(Object.fromEntries(readEnvFile(file)), { GOOD: "a=b=c", EMPTY: "" });
});

test("readEnvFile preserves hashes in unquoted values", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeFileSync(file, "# ignored\nTOKEN=abc#def\nURL=https://host/path#fragment\n");
  assert.deepEqual(
    [...readEnvFile(file)],
    [
      ["TOKEN", "abc#def"],
      ["URL", "https://host/path#fragment"],
    ],
  );
});

test("writeEnvValue appends a new key with 0600 on a fresh file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeEnvValue(file, "NEW_KEY", "value-1");
  assert.equal(readFileSync(file, "utf8"), "NEW_KEY=value-1\n");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  writeEnvValue(file, "SECOND", "two");
  assert.equal(readFileSync(file, "utf8"), "NEW_KEY=value-1\nSECOND=two\n");
});

test("writeEnvValue replaces an existing key in place, preserving order and comments", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeFileSync(file, "# comment\nA=1\nB=old\nC=3\n");
  writeEnvValue(file, "B", "new#value");
  assert.equal(readFileSync(file, "utf8"), "# comment\nA=1\nB=new#value\nC=3\n");
  assert.equal(readEnvFile(file).get("B"), "new#value");
});

test("writeEnvValue collapses duplicate occurrences into the first", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeFileSync(file, "A=1\nB=first\nC=3\nB=second\nB=third\n");
  writeEnvValue(file, "B", "only");
  assert.equal(readFileSync(file, "utf8"), "A=1\nB=only\nC=3\n");
});

test("writeEnvValue preserves the existing file mode", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeFileSync(file, "A=1\n", { mode: 0o640 });
  chmodSync(file, 0o640);
  writeEnvValue(file, "A", "2");
  assert.equal(statSync(file).mode & 0o777, 0o640);
  assert.equal(readFileSync(file, "utf8"), "A=2\n");
});

test("writeEnvValue rejects invalid keys and multi-line values", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  assert.throws(() => writeEnvValue(file, "BAD KEY", "x"));
  assert.throws(() => writeEnvValue(file, "GOOD_KEY", "a\nb"));
});

test("readEnvFile matches Node --env-file for export prefixes and quoted values", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qm-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  writeFileSync(
    file,
    [
      'DQ="wrapped#value"',
      "SQ='single'",
      "BT=`tick`",
      "export EXPORTED=yes",
      'ESCAPED="line1\\nline2"',
      'TRAILING="abc" rest is ignored',
      'UNCLOSED="keeps raw',
      "SPACED=  padded  ",
      "",
    ].join("\n"),
  );
  assert.deepEqual(
    [...readEnvFile(file)],
    [
      ["DQ", "wrapped#value"],
      ["SQ", "single"],
      ["BT", "tick"],
      ["EXPORTED", "yes"],
      ["ESCAPED", "line1\nline2"],
      ["TRAILING", "abc"],
      ["UNCLOSED", '"keeps raw'],
      ["SPACED", "padded"],
    ],
  );
});

async function withFakeStdin<T>(
  fn: (emit: (bytes: Buffer) => void, seen: { out: string[]; raw: boolean[] }) => Promise<T>,
): Promise<T> {
  const { EventEmitter } = await import("node:events");
  const seen = { out: [] as string[], raw: [] as boolean[] };
  let pushedBack: Buffer | undefined;
  let flowing = false;
  const fake = Object.assign(new EventEmitter(), {
    isTTY: true,
    setRawMode(on: boolean): void {
      seen.raw.push(on);
    },
    resume(): void {
      flowing = true;
      const rest = pushedBack;
      pushedBack = undefined;
      if (rest?.length) queueMicrotask(() => void fake.emit("data", rest));
    },
    pause(): void {
      flowing = false;
    },
    unshift(bytes: Buffer): void {
      if (flowing && fake.listenerCount("data") > 0) fake.emit("data", bytes);
      else pushedBack = pushedBack ? Buffer.concat([bytes, pushedBack]) : bytes;
    },
  });
  const sink = Object.assign(new EventEmitter(), {
    write(chunk: string): boolean {
      seen.out.push(chunk);
      return true;
    },
  });
  const stdin = Object.getOwnPropertyDescriptor(process, "stdin")!;
  const stdout = Object.getOwnPropertyDescriptor(process, "stdout")!;
  Object.defineProperty(process, "stdin", { value: fake, configurable: true });
  Object.defineProperty(process, "stdout", { value: sink, configurable: true });
  try {
    return await fn((bytes) => void fake.emit("data", bytes), seen);
  } finally {
    Object.defineProperty(process, "stdout", stdout);
    Object.defineProperty(process, "stdin", stdin);
  }
}

test("promptHidden decodes multi-byte UTF-8 (split across chunks) and backspaces whole characters", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const pending = promptHidden("SECRET");
    const bytes = Buffer.from("pä中x", "utf8");
    emit(bytes.subarray(0, 4));
    emit(bytes.subarray(4));
    emit(Buffer.from([0x7f]));
    emit(Buffer.from([0x7f]));
    emit(Buffer.from("é!\r", "utf8"));
    assert.equal(await pending, "päé!");
  });
});

async function nextAnswer(name: string): Promise<string> {
  const { promptHidden } = await import("../src/util.ts");
  const pending = promptHidden(name).then(
    (value) => `answered:${value}`,
    (error: Error) => `rejected:${error.message}`,
  );
  const idle = new Promise<string>((settle) => setImmediate(() => settle("still waiting")));
  return Promise.race([pending, idle]);
}

test("promptHidden hands the rest of a pasted chunk to the next prompt", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const first = promptHidden("FIRST");
    emit(Buffer.from("alpha\nbeta\n", "utf8"));
    assert.equal(await first, "alpha", "the first line answers the first prompt");
    assert.equal(await nextAnswer("SECOND"), "answered:beta", "the rest is not swallowed with the newline");
  });
});

test("promptHidden keeps CRLF-pasted lines paired with their prompts", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const first = promptHidden("FIRST");
    emit(Buffer.from("alpha\r\nbeta\r\n", "utf8"));
    assert.equal(await first, "alpha");
    assert.equal(await nextAnswer("SECOND"), "answered:beta", "the stray newline is not an answer of its own");
  });
});

test("promptHidden keeps a blank line pasted between two values, whatever the line endings", async () => {
  const { promptHidden } = await import("../src/util.ts");
  const pastes: Array<[string, string]> = [
    ["LF", "alpha\n\ngamma\n"],
    ["CR", "alpha\r\rgamma\r"],
    ["CRLF", "alpha\r\n\r\ngamma\r\n"],
    ["LFCR", "alpha\n\rgamma\n"],
  ];
  for (const [label, pasted] of pastes) {
    await withFakeStdin(async (emit) => {
      const first = promptHidden("FIRST");
      emit(Buffer.from(pasted, "utf8"));
      assert.equal(await first, "alpha", `${label}: the first value`);
      assert.equal(await nextAnswer("SECOND"), "answered:", `${label}: the blank line is an answer of its own`);
      assert.equal(await nextAnswer("THIRD"), "answered:gamma", `${label}: the third prompt gets the third value`);
    });
  }
});

test("promptHidden answers blank on an immediate newline, the way setup tells operators to skip", async () => {
  const { promptHidden } = await import("../src/util.ts");
  for (const key of ["\r", "\n", "\r\n"]) {
    await withFakeStdin(async (emit) => {
      const pending = promptHidden("SECRET");
      emit(Buffer.from(key, "utf8"));
      assert.equal(await pending, "", `${JSON.stringify(key)} answers at once instead of hanging`);
    });
  }
});

test("promptHidden hands the terminal back on both the answered and the cancelled path", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit, seen) => {
    const pending = promptHidden("SECRET");
    assert.deepEqual(seen.out, ["SECRET: "], "the prompt is written before any input");
    emit(Buffer.from("hunter2\r", "utf8"));
    await pending;
    assert.deepEqual(seen.out, ["SECRET: ", "\n"], "the prompt is closed with a newline");
    assert.deepEqual(seen.raw, [true, false], "raw mode is turned on, then off again");
  });
  await withFakeStdin(async (emit, seen) => {
    const pending = promptHidden("SECRET");
    emit(Buffer.from([0x03]));
    await assert.rejects(() => pending, /secret entry cancelled/);
    assert.deepEqual(seen.raw, [true, false], "a cancelled entry restores the terminal too");
  });
});

test("promptHidden costs one blank answer when a CRLF pair straddles two reads", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const first = promptHidden("FIRST");
    emit(Buffer.from("alpha\r", "utf8"));
    assert.equal(await first, "alpha");
    const second = promptHidden("SECOND");
    emit(Buffer.from("\nbeta\r\n", "utf8"));
    assert.equal(await second, "", "the orphaned newline answers on its own — the known cost");
    assert.equal(await nextAnswer("THIRD"), "answered:beta", "and the value lands one prompt later");
  });
});

test("promptHidden treats Ctrl-D mid-chunk as enter and keeps what follows", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const first = promptHidden("FIRST");
    emit(Buffer.concat([Buffer.from("alpha"), Buffer.from([0x04]), Buffer.from("beta\r", "utf8")]));
    assert.equal(await first, "alpha");
    assert.equal(await nextAnswer("SECOND"), "answered:beta");
  });
});

test("promptHidden drops the rest of the chunk when entry is cancelled", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const pending = promptHidden("FIRST");
    emit(Buffer.from("alpha\u0003beta\n", "utf8"));
    await assert.rejects(() => pending, /secret entry cancelled/);
    assert.equal(await nextAnswer("SECOND"), "still waiting", "a cancelled entry leaves nothing behind");
  });
});

test("promptHidden treats Ctrl-D as enter on a non-empty buffer and as cancel on an empty one", async () => {
  const { promptHidden } = await import("../src/util.ts");
  await withFakeStdin(async (emit) => {
    const pending = promptHidden("SECRET");
    emit(Buffer.from("hunter2", "utf8"));
    emit(Buffer.from([0x04]));
    assert.equal(await pending, "hunter2");
  });
  await withFakeStdin(async (emit) => {
    const pending = promptHidden("SECRET");
    emit(Buffer.from([0x04]));
    await assert.rejects(() => pending, /secret entry cancelled/);
  });
});

test("async inherited processes reject spawn errors and signal termination", async () => {
  await assert.rejects(runInheritAsync("/definitely-missing-qm-command", []), /ENOENT/);
  await assert.rejects(runInheritAsync(process.execPath, ["-e", 'process.kill(process.pid, "SIGTERM")']), /SIGTERM/);
});
