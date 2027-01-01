import type { DeliveryStore } from "../delivery/delivery-store.ts";
import { samePerson } from "../directory/person.ts";
import { principalDestination } from "../reach/reach.ts";
import { parseScopeId, type Permission, type ScopeId } from "../types.ts";
import { swallow } from "../util/errors.ts";
import { joinSentences, supportedLanguage, translator } from "../util/i18n.ts";
import { appTitle, appUrlOf, type PublishedApp } from "./deploy-store.ts";

export async function notifyAppShared(
  deps: {
    deliveries?: Pick<DeliveryStore, "enqueue">;
    publicWebUrl?: string;
    deployAppsDomain?: string;
    appsSignIn?: boolean;
    isMemberEmail?: (email: string) => Promise<boolean>;
    defaultLanguage?: string;
  },
  publishedApp: PublishedApp | Promise<PublishedApp | null>,
  scope: ScopeId,
  permission: Permission | null,
  by: string,
): Promise<void> {
  try {
    const d = await publishedApp;
    const grantee = parseScopeId(scope);
    if (
      !d ||
      !deps.deliveries ||
      !permission ||
      grantee.kind !== "personal" ||
      !grantee.ref ||
      samePerson(grantee.ref, by) ||
      (grantee.ref.includes("@") && deps.isMemberEmail && !(await deps.isMemberEmail(grantee.ref)))
    )
      return;
    const t = translator(supportedLanguage(deps.defaultLanguage));
    const url = appUrlOf(d, {
      sharedWebUrl: deps.publicWebUrl,
      appsDomain: deps.deployAppsDomain,
      appsSignIn: deps.appsSignIn,
    });
    await deps.deliveries.enqueue({
      destination: principalDestination(grantee.ref, by),
      text: joinSentences(
        permission === "write"
          ? t('{by} gave you access to the app "{name}" (you can also manage it).', {
              by,
              name: appTitle(d, t),
            })
          : t('{by} gave you access to the app "{name}".', { by, name: appTitle(d, t) }),
        url ? t("Open it: {url}", { url }) : "",
      ),
      idempotencyKey: `deploy-shared:${d.id}:${grantee.ref.toLowerCase()}:${permission}:${Math.floor(Date.now() / 86_400_000)}`,
    });
  } catch (error) {
    swallow("deploy: share notice", error);
  }
}
