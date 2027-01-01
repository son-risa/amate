import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";
import { browserEnv } from "./browser-env.ts";
import type { AppView } from "../src/app-view.ts";

let requests: Array<{ path: string; resolve: (body: unknown, status?: number) => void }> = [];
const { vite, close } = await browserEnv({
  dom: { url: "http://localhost/apps" },
  fetch: (input) => {
    const path = String(input);
    if (path === "/api/contexts") return Promise.resolve(Response.json({ contexts: [] }));
    return new Promise<Response>((resolve) =>
      requests.push({ path, resolve: (body, status = 200) => resolve(Response.json(body, { status })) }),
    );
  },
});
after(close);

let offscreen: Array<() => void> | undefined;
globalThis.IntersectionObserver = class extends IntersectionObserver {
  observe(target: Element): void {
    const scrollIn = () => super.observe(target);
    if (offscreen) offscreen.push(scrollIn);
    else scrollIn();
  }
};

let appState: {
  currentView: string;
  viewRenderSeq: number;
  mainEl: HTMLElement | null;
  me: { user: string; personalScope: string; org: string } | null;
};
let renderApps: () => Promise<void>;
let openAppById: (id: string) => void;
let main: HTMLElement;

beforeEach(async () => {
  requests = [];
  document.body.innerHTML = '<div id="app"></div><main></main>';
  main = document.querySelector("main")!;
  vite.moduleGraph.invalidateAll();
  ({ appState } = await vite.ssrLoadModule("/src/shell.ts"));
  ({ renderApps, openAppById } = await vite.ssrLoadModule("/src/apps-page.ts"));
  appState.currentView = "apps";
  appState.mainEl = main;
  appState.me = { user: "tester", personalScope: "personal:tester", org: "test" };
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const request = (path: string) => {
  const found = requests.find((r) => r.path === path);
  assert.ok(found, `requested ${path}`);
  return found;
};
const listedIds = () =>
  [...main.querySelectorAll(".app-row .list-row-title")].map((row) => row.textContent?.trim() ?? "");
const detail = () => main.querySelector(".app-detail-pane");
const loadingDetail = () => Boolean(detail()?.querySelector(".hint")?.textContent?.includes("Loading"));

test("the initial list refresh redraws the list when no detail was opened", async () => {
  const rendering = renderApps();
  await settle();
  assert.match(main.textContent ?? "", /Loading apps…/);
  request("/api/apps").resolve({ apps: [{ id: "app", ownerScopeId: "personal:tester" }] });
  await rendering;
  assert.deepEqual(listedIds(), ["app"]);
});

test("grid cards frame an app's stored thumbnail in a sandboxed frame and keep the icon for the rest", async () => {
  const rendering = renderApps();
  await settle();
  request("/api/apps").resolve({
    apps: [
      { id: "drawn", ownerScopeId: "personal:tester", thumbnailAt: 5 },
      { id: "plain", ownerScopeId: "personal:tester" },
      { id: "later", ownerScopeId: "personal:tester", thumbnailAt: 6 },
    ],
  });
  await rendering;
  offscreen = [];
  main.querySelector<HTMLButtonElement>('.list-layout-toggle [aria-label="Grid view"]')!.click();
  localStorage.removeItem("qm.apps.layout");
  assert.equal(main.querySelector("iframe"), null);
  for (const scrollIn of offscreen) scrollIn();
  offscreen = undefined;
  const card = (id: string) => [...main.querySelectorAll(".app-card")].find((el) => el.textContent?.includes(id))!;
  const [drawn, plain, later] = [card("drawn"), card("plain"), card("later")];
  const frame = drawn.querySelector("iframe")!;
  const laterFrame = later.querySelector("iframe")!;
  assert.equal(frame.getAttribute("sandbox"), "");
  assert.equal(frame.getAttribute("src"), "/api/apps/drawn/thumbnail?at=5");
  assert.equal(drawn.querySelector(".app-card-fallback"), null);
  assert.equal(plain.querySelector("iframe"), null);
  assert.ok(plain.querySelector(".app-card-fallback svg"));

  const search = main.querySelector<HTMLInputElement>(".list-search input")!;
  const shown = () => [drawn, plain, later].filter((el) => !el.hasAttribute("hidden"));
  search.value = "later";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(shown(), [later]);
  search.value = "";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  assert.deepEqual(shown(), [drawn, plain, later]);
  assert.deepEqual([card("drawn").querySelector("iframe"), card("later").querySelector("iframe")], [frame, laterFrame]);

  requests = [];
  const refreshing = renderApps();
  await settle();
  request("/api/apps").resolve({ message: "core is restarting" }, 503);
  await refreshing;
  assert.equal(main.querySelector(".app-list-notice")?.textContent, "core is restarting");
  assert.equal(card("later").querySelector("iframe"), laterFrame);

  assert.equal(card("later").querySelector("a")!.hasAttribute("href"), false);
  requests = [];
  const starting = renderApps();
  await settle();
  const started = { id: "later", ownerScopeId: "personal:tester", thumbnailAt: 6, status: "running" };
  request("/api/apps").resolve({ apps: [{ ...started, webUrl: "https://later.example/" }] });
  await starting;
  assert.equal(card("later").querySelector("a")!.getAttribute("href"), "https://later.example/");
  assert.equal(card("later").querySelector("iframe"), laterFrame);
});

test("the initial list refresh leaves an opened detail and its loading state untouched", async () => {
  const first = renderApps();
  await settle();
  request("/api/apps").resolve({ apps: [{ id: "opened-app", ownerScopeId: "personal:tester" }] });
  await first;
  requests = [];
  const rendering = renderApps();
  await settle();
  main.querySelector<HTMLButtonElement>(".app-manage")!.click();
  await settle();
  assert.deepEqual(
    requests.map((r) => r.path),
    ["/api/apps", "/api/apps/opened-app"],
  );
  request("/api/apps").resolve({ apps: [] });
  await rendering;
  assert.equal(listedIds().length, 0);
  assert.ok(loadingDetail());
  request("/api/apps/opened-app").resolve({ app: { id: "opened-app", displayName: "Opened" } });
  await settle();
  assert.equal(detail()?.querySelector("h2")?.textContent, "Opened");
  assert.equal(loadingDetail(), false);
});

for (const listed of [false, true]) {
  test(`app deep links load details when the requested app is ${listed ? "in" : "absent from"} the list`, async () => {
    openAppById("linked-app");
    const rendering = renderApps();
    await settle();
    request("/api/apps").resolve({
      apps: listed ? [{ id: "linked-app", displayName: "Linked app" }] : [],
    });
    await settle();
    assert.ok(request("/api/apps/linked-app"));
    assert.ok(loadingDetail());
    request("/api/apps/linked-app").resolve({ app: { id: "linked-app" } });
    await rendering;
    assert.ok(detail());
    assert.equal(loadingDetail(), false);
  });
}

test("an app deep link the viewer cannot reach shows the notice without an access badge or a live version", async () => {
  openAppById("hidden-app");
  const rendering = renderApps();
  await settle();
  request("/api/apps").resolve({ apps: [] });
  await settle();
  request("/api/apps/hidden-app").resolve({ error: "not_found", message: "Not found." }, 404);
  await rendering;
  await settle();
  const pane = detail() as HTMLElement;
  assert.ok(pane.querySelector(".status"), "the notice is shown");
  assert.equal(pane.querySelector(".app-permission"), null);
  assert.equal(pane.querySelector(".app-summary"), null);
  assert.equal(pane.querySelector(".app-access-line"), null);
});

for (const supersede of ["view", "render"] as const) {
  test(`a pending app deep link cannot open after another ${supersede}`, async () => {
    openAppById("linked-app");
    const rendering = renderApps();
    await settle();
    if (supersede === "view") appState.currentView = "skills";
    else appState.viewRenderSeq++;
    request("/api/apps").resolve({ apps: [{ id: "linked-app" }] });
    await rendering;
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/api/apps"],
    );
    assert.equal(detail(), null);
  });
}

async function openDetail(publishedApp: AppView): Promise<HTMLElement> {
  openAppById(publishedApp.id);
  const rendering = renderApps();
  await settle();
  request("/api/apps").resolve({ apps: [] });
  await settle();
  request(`/api/apps/${publishedApp.id}`).resolve({ app: publishedApp });
  await rendering;
  return detail() as HTMLElement;
}

test("the detail page shows the URL core gives the app, not one built from its slug", async () => {
  const pane = await openDetail({
    id: "linked",
    name: "sales",
    status: "running",
    permission: "write",
    webUrl: "https://acme-sales.apps.example.com/",
  });
  assert.equal(pane.querySelector(".app-detail-url")?.textContent, "https://acme-sales.apps.example.com/");
  const urlSetting = [...pane.querySelectorAll(".app-setting-row")].find((row) => row.textContent?.includes("App URL"));
  assert.equal(urlSetting?.querySelector("code")?.textContent, "https://acme-sales.apps.example.com/");
});

test("sharing an app puts its new link on the open page and leaves an edit in progress alone", async () => {
  document.defaultView!.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  const app = {
    id: "shared",
    status: "running",
    ownerScopeId: "personal:tester",
    canShare: true,
    permission: "write" as const,
  };
  const [before, after] = ["https://app.example.com/d/shared/", "https://acme-shared.apps.example.com/"];
  const { pinsState, refreshPins } = await vite.ssrLoadModule("/src/app-pins.ts");
  const pins = (webUrl: string) => ({ limit: 4, pins: [{ id: "pin", appId: "shared", app: { ...app, webUrl } }] });
  const pinning = refreshPins();
  request("/api/app-pins").resolve(pins(before));
  await pinning;
  const pane = await openDetail({ ...app, webUrl: before });
  const link = () => pane.querySelector(".app-detail-heading a")?.getAttribute("href");
  assert.equal(link(), before);
  const press = async (root: ParentNode, label: string) => {
    const button = [...root.querySelectorAll<HTMLElement>("button, summary")].find((b) =>
      b.textContent?.includes(label),
    );
    assert.ok(button, label);
    requests = [];
    button.click();
    await settle();
  };
  const answer = async (path: string, body: unknown) => {
    request(path).resolve(body);
    await settle();
  };
  const offers = { org: true, manage: true, email: true, public: true };
  const sharing = (open: boolean) => ({ public: open, externalSharing: true, offers, grantees: [], contexts: [] });
  await press(pane, "Edit");
  pane.querySelector("input")!.value = "Half a name";
  pane.querySelector("input")!.dispatchEvent(new Event("input", { bubbles: true }));
  await press(pane, "Share");
  await answer("/api/shares/deploy/shared", sharing(false));
  const choose = async (label: string, webUrl: string, meanwhile = async () => {}) => {
    await press(document.querySelector(".general-access-control")!, "");
    await press(document.querySelector(".share-dialog")!, label);
    await answer("/api/shares/deploy/shared", sharing(webUrl === after));
    const reload = requests;
    await meanwhile();
    requests = reload;
    await answer("/api/apps", { apps: [{ ...app, webUrl }] });
    return async () => {
      await answer("/api/apps/shared", { app: { ...app, webUrl } });
      await answer("/api/app-pins", pins(webUrl));
    };
  };
  await (
    await choose("Anyone with the link", after, async () => {
      pane.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle();
      request("/api/apps/shared/display-name").resolve({ message: "That name is taken." }, 409);
      await settle();
    })
  )();
  assert.equal(pane.querySelector(".status")?.textContent, "That name is taken.");
  assert.deepEqual([link(), pinsState.pins[0].app.webUrl], [after, after]);
  await choose("Restricted", before);
  const late = requests;
  await (
    await choose("Anyone with the link", after)
  )();
  requests = late;
  await answer("/api/apps/shared", { app: { ...app, webUrl: before } });
  assert.equal(link(), after);
  await choose("Restricted", before);
  const failing = requests;
  await (
    await choose("Anyone with the link", after, async () => {
      requests = failing;
      request("/api/apps/shared").resolve({ message: "Try again." }, 503);
      await settle();
    })
  )();
  assert.deepEqual([link(), pane.querySelector(".status")], [after, null]);
  assert.equal(pane.querySelector("input")?.value, "Half a name");
  await choose("Restricted", before);
  request("/api/apps/shared").resolve({ error: "not_found", message: "Not found." }, 404);
  await settle();
  assert.equal(link(), undefined);
  assert.ok(pane.querySelector(".status"));
  await (
    await choose("Anyone with the link", after)
  )();
  assert.equal(link(), after);
  await press(document.querySelector(".general-access-control")!, "");
  await press(document.querySelector(".share-dialog")!, "Restricted");
  openAppById("other");
  void renderApps();
  await settle();
  await answer("/api/apps", { apps: [] });
  await answer("/api/shares/deploy/shared", sharing(false));
  await answer("/api/apps/other", { app: { ...app, id: "other", webUrl: "https://other.example.com/" } });
  assert.equal(detail()?.querySelector(".app-detail-heading a")?.getAttribute("href"), "https://other.example.com/");
});

for (const count of [0, 23]) {
  test(`version history reveals ${count} versions in newest-first batches of ten`, async () => {
    const publishedApp = {
      id: "history-app",
      currentVersion: count,
      appliedVersion: 1,
      versions: Array.from({ length: count }, (_, index) => ({ version: index + 1, createdAt: 1000 })),
    };
    const pane = await openDetail(publishedApp);
    const history = () =>
      [...pane.querySelectorAll(".app-detail-section")].find(
        (s) => s.querySelector("h3")?.textContent === "Version history",
      )!;
    const olderButton = () =>
      [...history().querySelectorAll("button")].find((b) => b.textContent?.includes("Show older versions"));
    let shown = 10;
    for (;;) {
      const section = history();
      const numbers = [...section.querySelectorAll(".app-version-row strong")].map((s) =>
        Number(s.textContent!.slice(1)),
      );
      assert.deepEqual(
        numbers,
        Array.from({ length: Math.min(shown, count) }, (_, index) => count - index),
      );
      assert.equal(section.textContent!.includes("No version history available."), count === 0);
      assert.equal(Boolean(section.querySelector(".badge.ok")), count > 0 && shown >= count);
      assert.equal(
        [...section.querySelectorAll(".badge")].some((b) => b.textContent === "Latest"),
        count > 1,
      );
      assert.equal(Boolean(olderButton()), shown < count);
      if (shown >= count) break;
      olderButton()!.click();
      shown += 10;
    }
    assert.deepEqual(
      publishedApp.versions.map((version) => version.version),
      Array.from({ length: count }, (_, index) => index + 1),
    );
  });
}

test("detail redraws reuse the scroll container and retain focus", async () => {
  openAppById("app");
  const rendering = renderApps();
  await settle();
  request("/api/apps").resolve({ apps: [] });
  await settle();
  const host = detail() as HTMLElement;
  const button = host.querySelector<HTMLButtonElement>("button")!;
  host.scrollTop = 450;
  button.focus();
  request("/api/apps/app").resolve({ app: { id: "app", displayName: "App" } });
  await rendering;
  assert.equal(loadingDetail(), false);
  assert.equal(main.firstElementChild, host);
  assert.equal(host.scrollTop, 450);
  assert.equal(document.activeElement, button);
});

test("the list/grid toggle keeps accessible names without hover tooltips", async () => {
  const rendering = renderApps();
  await settle();
  request("/api/apps").resolve({ apps: [{ id: "app", ownerScopeId: "personal:tester" }] });
  await rendering;
  const buttons = [...main.querySelectorAll<HTMLButtonElement>(".list-layout-toggle button")];
  assert.deepEqual(
    buttons.map((b) => b.getAttribute("aria-label")),
    ["List view", "Grid view"],
  );
  for (const button of buttons) {
    button.dispatchEvent(new Event("mouseenter"));
    button.dispatchEvent(new Event("focus"));
  }
  assert.equal(document.querySelector(".qm-tooltip.visible"), null);
});
