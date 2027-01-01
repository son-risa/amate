import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";

const PROMISES: [string, string, RegExp, string][] = [
  [
    "plugins/portal/src/index.ts",
    "入口は自分の住所をアプリにしない",
    /if \(requestHost === hostOf\(PUBLIC_URL\)\) return null;/,
    "with apps beside the portal, the portal's own host would be taken for an app and every screen would go to the app gate",
  ],
  [
    "plugins/portal/src/index.ts",
    "入口は予約した名前をアプリにしない",
    /APPS_RESERVED_NAMES\.has\(label\)/,
    "a name kept for the customer's own use (www, api) would open as an app",
  ],
  [
    "src/config.ts",
    "兄弟の形では AMATE 名を予約する",
    /portalHost\.endsWith\(`\.\$\{appsDomain\}`\)[\s\S]{0,200}names\.push\(label\)/,
    "an app could be published under the portal's own name",
  ],
  [
    "src/deploy/deploy-service.ts",
    "予約した名前はアプリの名前に使わせない",
    /reserved\.includes\(name\.toLowerCase\(\)\)/,
    "an owner could take www or the portal's name for an app",
  ],
  [
    "src/tenants/app-handle.ts",
    "core の門も予約した名前をアプリにしない",
    /return reservedNames\?\.includes\(label\) \? undefined : label;/,
    "core would take the portal's own host for an app, and the screen's /api calls would fail source-auth",
  ],
  [
    "src/api/app-published-apps.ts",
    "アプリが自分の住所を持たなければ利用者でない人への共有を断る",
    /const ownAddress = hasOwnAddress\(publishedApp, deps\.deployAppsDomain, deps\.appsSignIn\);\s*if \(!ownAddress && deps\.publicWebUrl && !member\)\s*throw new Error\(\s*"this person is not a user here yet/,
    "a link only members can open would be mailed to anyone, from the organization's sender",
  ],
  [
    "src/api/app-published-apps.ts",
    "来客には IdP の初回登録のリンクを載せる",
    /deps\.idpAccounts\.invite\(email, signIn\)/,
    "a guest would get a sign-in link with no way to create the passkey it needs",
  ],
  [
    "src/api/app-published-apps.ts",
    "凍結された来客には送らない",
    /if \(account\.frozen\)/,
    "an address frozen at the identity provider would still be invited",
  ],
  [
    "src/api/app-published-apps.ts",
    "来客への招待は 1 日の上限を監査の行で数える",
    /action: "deployment\.invite_guest"[\s\S]{0,200}GUEST_INVITES_PER_DAY/,
    "any owner could make the organization's sender mail any address without limit",
  ],
  [
    "src/api/app-published-apps.ts",
    "来客の上限は持ち主ごとの lock の中で数えて記録する",
    /invitationLock\.withLock\(`guest-invite:\$\{actor\.createdBy\}`[\s\S]{0,400}GUEST_INVITES_PER_DAY/,
    "invitations sent at once to different people would each pass the count before any was recorded",
  ],
  [
    "plugins/portal/src/session.ts",
    "サインインの戻り先に予約した名前と入口の住所を使わせない",
    /reserved\.has\(slug\)[\s\S]{0,200}u\.host === new URL\(publicOrigin\)\.host/,
    "with apps beside the portal, sign-in would send the browser on to www or any reserved host",
  ],
  [
    "src/wiring.ts",
    "利用者の判定は 1 つの関数を共有する",
    /canManageEmail: isMemberEmail/,
    "the share gate and the manage-grant gate would drift apart on who counts as a user",
  ],
];

test("the apps domain promises this layer made are still in the tree", () => {
  const gone = PROMISES.filter(([file, , pattern]) => !pattern.test(readFileSync(join(REPO, file), "utf8"))).map(
    ([file, name, , why]) => `${file}: ${name} — ${why}`,
  );
  assert.deepEqual(
    gone,
    [],
    "a line that keeps an apps-domain promise is gone. Upstream rewrites the portal and the share path often, and a dropped line fails nothing until a customer's portal is served as an app or a stranger is mailed. Carry it onto the new shape, or drop its row here in the same commit and say why",
  );
});
