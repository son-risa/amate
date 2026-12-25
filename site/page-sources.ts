import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

type Page = Record<string, string>;

const MAP = join(import.meta.dirname, "doc-sources.json");
const RUN = `node ${relative(process.cwd(), import.meta.filename)}`;
const UPSTREAM_COMMIT = /`(?:[0-9a-f]{9}|[0-9a-f]{40})`/g;

function digest(source: string): string {
  const text = readFileSync(join(import.meta.dirname, "..", source), "utf8").replace(UPSTREAM_COMMIT, "");
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

const map = JSON.parse(readFileSync(MAP, "utf8")) as { about: string; pages: Record<string, Page> };
const [command, ...names] = process.argv.slice(2);

if (command === "read" && names.length > 0 && names.every((name) => Object.hasOwn(map.pages, name))) {
  for (const name of names)
    for (const source of Object.keys(map.pages[name]!)) map.pages[name]![source] = digest(source);
  writeFileSync(MAP, `${JSON.stringify(map, null, 2)}\n`);
} else if (command === undefined) {
  for (const [name, sources] of Object.entries(map.pages)) {
    const changed = Object.keys(sources).filter((source) => sources[source] !== digest(source));
    if (changed.length === 0) continue;
    process.exitCode = 1;
    console.error(
      `${name}: changed since the page was last read: ${changed.join(", ")}\n` +
        `  read site/en/${name}.md and site/ja/${name}.md against them, fix what is wrong, then: ${RUN} read ${name}`,
    );
  }
} else {
  console.error(`usage: ${RUN} [read <page>...]   pages: ${Object.keys(map.pages).join(", ")}`);
  process.exitCode = 2;
}
