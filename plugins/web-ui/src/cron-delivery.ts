import { isOrgScope, orgDisplayName } from "../../chassis/src/app-access.ts";
import { html, nothing, type TemplateResult } from "lit";
import { canReconfigureCron } from "../../chassis/src/cron";
import { Plus } from "lucide";
import type { CronView } from "./crons";
import { avatarTpl } from "./ui";
import { icon } from "./icons";
import { scopeChip } from "./contexts";
import { personalScopeOf, scopePersonLabel } from "./scope-labels";
import { sessionsState, sessionTitle } from "./sessions";
import { deepLinkPath, UI_BASE } from "./deep-link";
import { t } from "./i18n.ts";
import { isSharedScopeId } from "./core-bridge";
import { appState } from "./shell-state";

function destinationLabel(c: CronView, mine: boolean): TemplateResult | string {
  const d = c.destination;
  if (!d) return mine ? t("This chat") : t("Its owner's chat");
  if (d.type === "web") {
    const session = sessionsState.list.find((s) => s.threadRef === d.target);
    if (!session) return mine ? t("Your chat") : t("A chat");
    const link = html`<a href=${deepLinkPath(UI_BASE, "chats", session.id)}>${sessionTitle(session)}</a>`;
    return mine ? html`${t("Your chat:")} ${link}` : link;
  }
  if (d.type === "principal") return t("{name}'s DM", { name: personName(d.target) });
  if (d.audienceScopeId) return scopeChip(d.audienceScopeId);
  if (d.type === "slack") return d.target.startsWith("D") ? t("A Slack DM") : t("A Slack channel");
  return d.type === "group" ? t("A group DM") : t("Somewhere else");
}

function deliveryRow(
  who: TemplateResult | string,
  where: TemplateResult | string,
  status?: { label: string; tone: string },
): TemplateResult {
  return html`<div class="cron-delivery-row">
    ${typeof who === "string" ? avatarTpl({ key: who, name: who }) : nothing}
    <span class="cron-delivery-who">${who}</span>
    <span class="cron-delivery-where">${where}</span>
    ${status ? html`<span class="cron-pill ${status.tone}">${status.label}</span>` : nothing}
  </div>`;
}

export const COPY_STATUS = {
  on: {
    get label() {
      return t("On");
    },
    tone: "on",
  },
  paused: {
    get label() {
      return t("Paused");
    },
    tone: "",
  },
  edited: {
    get label() {
      return t("Edited their copy");
    },
    tone: "",
  },
};

function copyDestinationLabel(type: string | undefined): string {
  if (type === "web") return t("Their own chat");
  if (type === "principal") return t("Their DM");
  if (type === "slack" || type === "group") return t("A Slack conversation of theirs");
  return t("Nowhere yet");
}

function personName(ref: string): string {
  const scope = personalScopeOf(ref);
  return scope ? scopePersonLabel(scope) : t("System");
}

function granteeName(scope: string): TemplateResult | string {
  if (scope.startsWith("personal:")) return scopePersonLabel(scope);
  if (isOrgScope(scope)) return orgDisplayName(appState.me?.companyName, t);
  return isSharedScopeId(scope) ? scopeChip(scope) : scope;
}

export function cronDeliveryList(
  c: CronView,
  mine: boolean,
  shares: Array<{ scope: string; permission: "read" | "write" }>,
  onAdd: () => void,
): TemplateResult {
  let ownStatus = { label: t("Paused"), tone: "" };
  if (c.archived) ownStatus = { label: t("Archived"), tone: "" };
  else if (c.enabled) ownStatus = { label: t("On"), tone: "on" };
  return html`<div class="cron-card cron-delivery-list">
    ${deliveryRow(mine ? t("You") : personName(c.owner), destinationLabel(c, mine), ownStatus)}
    ${(c.copies ?? []).map((copy) =>
      deliveryRow(personName(copy.owner), copyDestinationLabel(copy.deliversTo), COPY_STATUS[copy.status]),
    )}
    ${shares.map((g) => deliveryRow(granteeName(g.scope), g.permission === "write" ? t("Can view and edit") : t("Can view")))}
    ${
      mine && canReconfigureCron(c)
        ? html`<button class="cron-delivery-add" type="button" @click=${onAdd}>
            ${icon(Plus, 15)}<span>${t("Add people")}</span>
          </button>`
        : nothing
    }
  </div>`;
}
