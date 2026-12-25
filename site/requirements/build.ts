import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { documents, loadSources } from "../../deploy/layers/amate/docs/build.ts";
import { loadLedger } from "../../deploy/layers/amate/requirements.ts";
import { publicLists } from "../../deploy/layers/amate/site/requirements/export.ts";
import { loadBase, syncSixLists } from "../../deploy/layers/amate/six-lists.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const LAYER = join(HERE, "../../deploy/layers/amate");
const LISTS = join(LAYER, "six-lists");
const DOCS = join(LAYER, "docs");

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
const write = (file: string, text: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const SITE_LINKS: [from: string, to: string][] = [
  [
    "](../../site/requirements/README.md)",
    "](https://github.com/son-risa/amate/blob/main/deploy/layers/amate/site/requirements/README.md)",
  ],
  ["](generated/", "]("],
  ["](../oidc-clients.md)", "](https://github.com/son-risa/amate/blob/main/deploy/layers/amate/oidc-clients.md)"],
  [
    "](../second-machine-bringup.md)",
    "](https://github.com/son-risa/amate/blob/main/deploy/layers/amate/second-machine-bringup.md)",
  ],
];

function relink(text: string): string {
  return SITE_LINKS.reduce((out, [from, to]) => out.split(from).join(to), text);
}

async function writeDocs(dir: string): Promise<void> {
  for (const [name, text] of Object.entries(await documents(loadSources()))) write(join(dir, name), relink(text));
  write(join(dir, "index.md"), relink(readFileSync(join(DOCS, "README.md"), "utf8")));
  write(join(dir, "glossary.md"), readFileSync(join(DOCS, "glossary.md"), "utf8"));
  write(join(dir, "operations.md"), relink(readFileSync(join(DOCS, "operations.md"), "utf8")));
}

async function writePage(dir: string): Promise<void> {
  syncSixLists(await loadBase(), loadLedger());
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(HERE, "index.html"), join(dir, "index.html"));
  const data = publicLists(
    readJson(join(LISTS, "base.json")) as Record<string, unknown>,
    readJson(join(LISTS, "steps.json")) as unknown[],
    readJson(join(LAYER, "site/requirements/config.json")) as Record<string, unknown>,
    { words: [], literals: [] },
  );
  const files = { ...data, nonfunctional: readJson(join(LISTS, "links/nonfunctional.json")) };
  for (const [name, value] of Object.entries(files))
    write(join(dir, "data", `${name}.json`), `${JSON.stringify(value, null, 1)}\n`);
}

const [what, dir] = process.argv.slice(2);
if (what === "docs" && dir !== undefined) await writeDocs(dir);
else if (what === "page" && dir !== undefined) await writePage(dir);
else {
  process.stderr.write("usage: node site/requirements/build.ts (docs | page) <dir>\n");
  process.exit(2);
}
