import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const here = import.meta.dirname;
const write = `const f=require("node:fs"),p=require("node:path");const end=Date.now()+Number(process.argv[2]);let i=0;while(Date.now()<end){try{f.mkdirSync(process.argv[1],{recursive:true});f.writeFileSync(p.join(process.argv[1],String(i++%5000)),"x")}catch{}Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2)}`;
test("the value is one", () => {
  const seconds = Number(readFileSync(join(here, "seconds.txt"), "utf8"));
  spawn(process.execPath, ["-e", write, join(here, "left"), String(seconds * 1000)], { detached: true, stdio: "ignore", cwd: "/" }).unref();
  assert.equal(readFileSync(join(here, "value.txt"), "utf8").trim(), "one");
});
