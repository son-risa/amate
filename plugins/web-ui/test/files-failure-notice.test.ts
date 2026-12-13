import assert from "node:assert/strict";
import { test } from "node:test";
import { browserEnv } from "./browser-env.ts";

type Upload = (file: FakeFile) => Promise<Response>;
type FakeFile = { name: string; size: number; type: string; arrayBuffer: () => Promise<ArrayBuffer> };

const readable = (name = "a.txt"): FakeFile => ({
  name,
  size: 3,
  type: "text/plain",
  arrayBuffer: async () => new TextEncoder().encode("abc").buffer as ArrayBuffer,
});

async function filesPage(options: { list?: () => Promise<Response>; upload?: Upload; language?: string }) {
  let uploading: FakeFile | null = null;
  const env = await browserEnv({
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.startsWith("/api/contexts")) return Response.json({ contexts: [] });
      if (path.startsWith("/api/files/upload"))
        return options.upload!(uploading ?? (init?.body as unknown as FakeFile));
      if (path.startsWith("/api/files"))
        return options.list ? options.list() : Response.json({ owned: [], shared: [], nextCursor: null });
      return Response.json({});
    },
  });
  if (options.language) globalThis.localStorage.setItem("language", options.language);
  const { refreshLanguage } = await env.vite.ssrLoadModule("/src/i18n.ts");
  refreshLanguage();
  const { appState } = await env.vite.ssrLoadModule("/src/shell-state.ts");
  appState.me = { user: "owner", org: "acme" };
  appState.mainEl = globalThis.document.querySelector("#main");
  appState.currentView = "files";
  const { renderFiles } = await env.vite.ssrLoadModule("/src/files.ts");
  const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
  await renderFiles();
  await settle();
  const status = () => globalThis.document.querySelector("#main .files-notice span")?.textContent?.trim() ?? "";
  const drop = async (file: FakeFile) => {
    uploading = file;
    const event = Object.assign(new globalThis.Event("drop", { bubbles: true, cancelable: true }), {
      dataTransfer: { types: ["Files"], items: [], files: [file] },
    });
    globalThis.document.querySelector("#main .files-page")!.dispatchEvent(event);
    await settle();
  };
  return { env, status, drop };
}

function warnings(t: { mock: { method: (o: object, name: string, impl: (line: unknown) => void) => unknown } }) {
  const lines: string[] = [];
  t.mock.method(console, "warn", (line: unknown) => void lines.push(String(line)));
  return lines;
}

test("an upload the server refuses shows the server's reason", async () => {
  const page = await filesPage({ upload: async () => Response.json({ message: "File too large" }, { status: 413 }) });
  try {
    await page.drop(readable());
    assert.equal(page.status(), 'Couldn\'t add "a.txt": File too large');
  } finally {
    await page.env.close();
  }
});

test("an upload whose request never reaches the server reads in the reader's language and leaves a named warning", async (t) => {
  const warned = warnings(t);
  const page = await filesPage({
    language: "ja",
    upload: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  try {
    await page.drop(readable());
    assert.equal(
      page.status(),
      "「a.txt」を追加できませんでした: QM に届きませんでした。接続を確認してもう一度お試しください。",
    );
    assert.ok(
      warned.some((line) => line.includes("web:file_upload") && line.includes("Failed to fetch")),
      JSON.stringify(warned),
    );
  } finally {
    globalThis.localStorage.removeItem("language");
    await page.env.close();
  }
});

test("a file the browser cannot read keeps the browser's reason instead of a generic failure", async () => {
  const page = await filesPage({ upload: async () => Response.json({}) });
  try {
    await page.drop({
      ...readable(),
      arrayBuffer: async () => {
        throw new globalThis.DOMException("The requested file could not be read", "NotReadableError");
      },
    });
    assert.equal(page.status(), 'Couldn\'t add "a.txt": The requested file could not be read');
  } finally {
    await page.env.close();
  }
});

test("a file list that cannot be fetched shows the generic notice and leaves a named warning", async (t) => {
  const warned = warnings(t);
  const page = await filesPage({
    list: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  try {
    assert.equal(page.status(), "Failed to load files.");
    assert.ok(
      warned.some((line) => line.includes("web:files_load:") && line.includes("Failed to fetch")),
      JSON.stringify(warned),
    );
  } finally {
    await page.env.close();
  }
});
