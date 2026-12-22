import { readFileSync } from "node:fs";
import { after } from "node:test";
import { browserEnv } from "./browser-env.ts";

export async function seededAppPage(app: string, lang: string, answer: unknown = {}): Promise<Document> {
  const files = new URL(`../../../apps-seed/${app}/public/`, import.meta.url);
  const { win, close } = await browserEnv({
    html: readFileSync(new URL("index.html", files), "utf8"),
    dom: { url: `http://localhost/?lang=${lang}` },
    fetch: async () => Response.json(answer),
  });
  after(close);
  Object.assign(globalThis, {
    matchMedia: win.matchMedia,
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
  });
  await import(new URL("app.js", files).href);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return win.document;
}
