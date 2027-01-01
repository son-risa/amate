import { validEmail } from "../identity/external-members.ts";
import { INVITE_EMAIL_NOT_CONFIGURED, renderInviteEmail } from "../admin/invite-email.ts";
import { appShareScope } from "../deploy/email-access.ts";
import { errMessage, swallow } from "../util/errors.ts";
import { DeployAccessError, type Reach } from "../deploy/deploy-service.ts";
import { ensureSeededApp } from "../deploy/seeded-apps.ts";

import type { Tenant } from "../tenants/context.ts";

const GUEST_INVITES_PER_DAY = 20;
const DAY_MS = 86_400_000;

function appGitUrl(id: string, baseUrl: string): string {
  return new URL(`/v1/apps/${encodeURIComponent(id)}/git`, baseUrl).toString();
}
import type { App, AppDeps, ViewerApp } from "./app-types.ts";
import { appView } from "./app-types.ts";
import type { AppHelpers } from "./app-helpers.ts";
import type { CapabilityClaims } from "../auth/capability-token.ts";
import { appName, appUrlOf, hasOwnAddress, type PublishedApp } from "../deploy/deploy-store.ts";
import { trimTrailingSlashes } from "../util/text.ts";
import { supportedLanguage, translator } from "../util/i18n.ts";
import { personalScope } from "../types.ts";

export function createAppMethods(
  deps: AppDeps,
  h: AppHelpers,
): Pick<
  App,
  | "deploy"
  | "redeploy"
  | "listApps"
  | "getApp"
  | "shareApp"
  | "inviteToApp"
  | "appGrantees"
  | "appUrl"
  | "listAppsForViewer"
  | "effectiveAppPermission"
  | "appGitPermissionFor"
  | "appGitPermissionsFor"
  | "rollbackApp"
  | "canManageApp"
  | "archiveApp"
  | "restoreApp"
  | "renameApp"
  | "setAppDisplayName"
  | "setAppIcon"
  | "setAppAlwaysOn"
  | "setAppEmbedAncestors"
  | "setAppThumbnail"
  | "appThumbnail"
  | "canSetAppPublic"
  | "setAppPublic"
  | "setAppConnectors"
  | "ensureSeededApp"
  | "maintainApps"
  | "publishDueLiveEdits"
  | "appLiveEdit"
  | "reachApp"
  | "appLogsFor"
  | "appGitRepoPath"
  | "runAppGitPush"
  | "runAppGitFetch"
  | "appGitUrlFor"
  | "reapIdleApps"
  | "listEnvironments"
  | "createEnvironment"
  | "resolveEnvironmentByName"
  | "attachScope"
> {
  const { effectiveAppPermission, principalCanReadApp, principalGitPermission, appPermissions } = h;
  async function forCaller(
    d: PublishedApp,
    caller: Pick<CapabilityClaims, "actorId" | "botActor" | "ephemeral">,
    permission: "read" | "write" | null,
  ): Promise<"read" | "write" | null> {
    if (permission === "write" && caller.ephemeral) return "read";
    if (permission !== "write" || caller.botActor !== true) return permission;
    return (await deps.deploy.canManageApp(d.id, caller)) ? "write" : "read";
  }
  async function callerGitPermissions(
    tenant: Tenant,
    publishedApps: readonly PublishedApp[],
    caller: Pick<CapabilityClaims, "actorId" | "botActor" | "ephemeral">,
  ): Promise<Array<"read" | "write" | null>> {
    const permissions = await appPermissions(tenant, publishedApps, caller.actorId);
    return Promise.all(publishedApps.map((d, i) => forCaller(d, caller, permissions[i]!)));
  }
  async function callerGitPermission(
    d: PublishedApp,
    caller: Pick<CapabilityClaims, "actorId" | "botActor" | "ephemeral">,
  ): Promise<"read" | "write" | null> {
    return forCaller(d, caller, await principalGitPermission(d, caller.actorId));
  }
  const invitationLock = deps.advisoryLock;
  return {
    deploy(input) {
      return deps.deploy.deploy(input);
    },
    redeploy(id, input, actor) {
      return deps.deploy.redeploy(id, input, actor);
    },
    listApps() {
      return deps.deploy.listApps();
    },
    getApp(idOrName) {
      return deps.deploy.getApp(idOrName);
    },
    shareApp(idOrName, grantee, permission, actor, opts) {
      return deps.deploy.shareApp(idOrName, grantee, permission, actor, opts);
    },
    async inviteToApp(tenant, idOrName, rawEmail, actor, opts) {
      const email = rawEmail.trim().toLowerCase();
      if (!validEmail(email)) throw new Error("a valid email address is required");
      const grantee = await appShareScope(personalScope(email), "read");
      const publishedApp = await deps.deploy.getApp(idOrName);
      if (!publishedApp) throw new DeployAccessError("not_found", `no such app: ${idOrName}`);
      const member = Boolean(await deps.isMemberEmail?.(email));
      const ownAddress = hasOwnAddress(publishedApp, deps.deployAppsDomain, deps.appsSignIn);
      if (!ownAddress && deps.publicWebUrl && !member)
        throw new Error(
          "this person is not a user here yet, and apps are opened only after signing in; invite them as a user from the admin screen first",
        );
      const appUrl = appUrlOf(publishedApp, {
        sharedWebUrl: deps.publicWebUrl,
        appsDomain: deps.deployAppsDomain,
        appsSignIn: deps.appsSignIn,
      });
      const guest = !member && ownAddress;
      const invite = () =>
        invitationLock.withLock(`deployment-invite:${publishedApp.id}:${email}`, async () => {
          const previous = await deps.deploy.appGrantees(publishedApp.id);
          const alreadyShared = previous.some((g) => g.scope === grantee);
          const grantees = previous.some((g) => g.scope === grantee && g.permission === "read")
            ? previous
            : await deps.deploy.shareApp(publishedApp.id, grantee, "read", actor, opts);
          if (alreadyShared)
            return {
              grantees,
              invitation: { emailSent: false, alreadyShared: true as const, ...(appUrl ? { appUrl } : {}) },
            };
          let emailSent = false;
          let emailProblem: string | undefined;
          let link = appUrl;
          let registration = false;
          if (guest && appUrl && deps.idpAccounts && deps.publicWebUrl) {
            const signIn = `${trimTrailingSlashes(deps.publicWebUrl)}/auth/login?returnTo=${encodeURIComponent(appUrl)}`;
            try {
              const account = await deps.idpAccounts.invite(email, signIn);
              if (account.frozen) {
                link = undefined;
                emailProblem = "this address is frozen at the identity provider; unfreeze it there before sharing";
              } else if (account.registrationUrl) {
                link = account.registrationUrl;
                registration = true;
              }
            } catch (e) {
              link = undefined;
              emailProblem = errMessage(e);
            }
          }
          if (emailProblem) emailSent = false;
          else if (opts?.notify === false) emailProblem = "notify was false";
          else if (!deps.inviteMailer) emailProblem = INVITE_EMAIL_NOT_CONFIGURED;
          else if (!link)
            emailProblem = "app URLs are not configured (set DEPLOY_APPS_DOMAIN); share the app link manually";
          else {
            try {
              await deps.inviteMailer.send({
                to: email,
                ...renderInviteEmail({
                  to: email,
                  brandName:
                    appName(publishedApp, translator(supportedLanguage(deps.defaultLanguage))) ?? "a shared app",
                  invitedBy: actor.createdBy,
                  signInUrl: link,
                  expiresAt: null,
                  magicLink: false,
                  registrationLink: registration,
                  ...(deps.defaultLanguage ? { language: deps.defaultLanguage } : {}),
                }),
              });
              emailSent = true;
            } catch (e) {
              emailProblem = errMessage(e);
            }
          }
          if (guest && emailSent) {
            const row = {
              at: Date.now(),
              principalId: actor.createdBy,
              action: "deployment.invite_guest",
              resource: publishedApp.id,
              scopeLabel: publishedApp.ownerScopeId,
              detail: JSON.stringify({ registration }),
            };
            try {
              if (deps.auditLog?.recordOnce)
                await deps.auditLog.recordOnce(
                  tenant,
                  `deployment.invite_guest|${publishedApp.id}|${email}|${row.at}`,
                  row,
                );
              else h.recordAudit(row);
            } catch (e) {
              swallow("guest invitation audit", e);
            }
          }
          return {
            grantees,
            invitation: { emailSent, ...(emailProblem ? { emailProblem } : {}), ...(appUrl ? { appUrl } : {}) },
          };
        });
      if (!guest) return invite();
      return invitationLock.withLock(`guest-invite:${actor.createdBy}`, async () => {
        const recent =
          (await deps.auditLog?.tail(tenant, {
            principalId: actor.createdBy,
            action: "deployment.invite_guest",
            since: Date.now() - DAY_MS,
            limit: GUEST_INVITES_PER_DAY,
          })) ?? [];
        if (recent.length >= GUEST_INVITES_PER_DAY)
          throw new Error("too many invitations to people outside the organization in the last day; try again later");
        return invite();
      });
    },
    appGrantees(idOrName) {
      return deps.deploy.appGrantees(idOrName);
    },
    appUrl(publishedApp) {
      return deps.deploy.appUrl?.(publishedApp);
    },
    async listAppsForViewer(tenant, viewer, git) {
      const publishedApps = await deps.deploy.listApps();
      const permissions = await callerGitPermissions(tenant, publishedApps, viewer);
      return publishedApps.flatMap((d, i): ViewerApp[] => {
        const permission = permissions[i];
        if (!permission) return [];
        const webUrl = deps.deploy.appUrl?.(d);
        const gitUrl = git ? appGitUrl(d.id, git.baseUrl) : undefined;
        return [{ ...appView(d), permission, ...(webUrl ? { webUrl } : {}), ...(gitUrl ? { gitUrl } : {}) }];
      });
    },
    effectiveAppPermission(d, principalId) {
      return effectiveAppPermission(d, principalId);
    },
    async appGitPermissionFor(idOrName, viewer) {
      const publishedApp = await deps.deploy.getApp(idOrName);
      return publishedApp ? callerGitPermission(publishedApp, viewer) : null;
    },
    appGitPermissionsFor(tenant, publishedApps, viewer) {
      return callerGitPermissions(tenant, publishedApps, viewer);
    },
    rollbackApp(id, version, actor) {
      return deps.deploy.rollbackApp(id, version, actor);
    },
    canManageApp(idOrName, caller, actingScopeId) {
      return deps.deploy.canManageApp(idOrName, caller, actingScopeId);
    },
    archiveApp(id) {
      return deps.deploy.archiveApp(id);
    },
    restoreApp(id, actorId, impersonatedBy) {
      return deps.deploy.restoreApp(id, actorId, impersonatedBy);
    },
    renameApp(id, name, actor) {
      return deps.deploy.renameApp(id, name, actor);
    },
    setAppDisplayName(id, displayName, actor) {
      return deps.deploy.setAppDisplayName(id, displayName, actor);
    },
    setAppIcon(id, icon, actorId) {
      return deps.deploy.setAppIcon(id, icon, actorId);
    },
    setAppAlwaysOn(id, alwaysOn, actor) {
      return deps.deploy.setAppAlwaysOn(id, alwaysOn, actor);
    },
    setAppEmbedAncestors(id, embedAncestors, actor) {
      return deps.deploy.setAppEmbedAncestors(id, embedAncestors, actor);
    },
    setAppThumbnail(id, thumbnail, actor) {
      return deps.deploy.setAppThumbnail(id, thumbnail, actor);
    },
    appThumbnail(id) {
      return deps.deploy.appThumbnail(id);
    },
    canSetAppPublic(idOrName, actor) {
      return deps.deploy.canSetAppPublic(idOrName, actor);
    },
    setAppPublic(idOrName, isPublic, actor) {
      return deps.deploy.setAppPublic(idOrName, isPublic, actor);
    },
    setAppConnectors(idOrName, connectors, actor) {
      return deps.deploy.setAppConnectors(idOrName, connectors, actor);
    },
    ensureSeededApp(person, seed, opts) {
      return ensureSeededApp(
        { deploy: deps.deploy, lock: deps.advisoryLock, publicWebUrl: deps.publicWebUrl },
        person,
        seed,
        opts,
      );
    },
    maintainApps() {
      return deps.deploy.maintainApps();
    },
    publishDueLiveEdits() {
      return deps.deploy.publishDueLiveEdits();
    },
    appLiveEdit(id) {
      return deps.deploy.liveEditOf(id);
    },
    async reachApp(id, principalId, opts): Promise<Reach> {
      if (opts?.bypassAcl) return deps.deploy.reachApp(id, principalId, opts);
      const publishedApp = await deps.deploy.getApp(id);
      if (!publishedApp) return { status: "not_found" };
      if (!(await principalCanReadApp(publishedApp, principalId))) return { status: "denied" };
      return deps.deploy.reachApp(id, principalId, { bypassAcl: true });
    },
    async appLogsFor(
      id,
      principalId,
      opts,
    ): Promise<{ status: "ok"; logs: string | null } | { status: "not_found" | "denied" }> {
      const publishedApp = await deps.deploy.getApp(id);
      if (!publishedApp) return { status: "not_found" };
      if (!(await principalCanReadApp(publishedApp, principalId))) return { status: "denied" };
      return { status: "ok", logs: await deps.deploy.appLogs(id, opts) };
    },
    appGitRepoPath(id) {
      return deps.deploy.gitRepoPath(id);
    },
    runAppGitPush(id, actor, runReceivePack) {
      return deps.deploy.pushGit(id, runReceivePack, actor);
    },
    runAppGitFetch(id, runUploadPack) {
      return deps.deploy.withLock(id, runUploadPack);
    },
    async appGitUrlFor(idOrName, caller, opts) {
      const d = await deps.deploy.getApp(idOrName);
      if (!d) return null;
      const permission = await callerGitPermission(d, caller);
      if (!permission) return null;
      return { url: appGitUrl(d.id, opts.baseUrl), permission };
    },
    reapIdleApps(ttlMs, now) {
      return deps.deploy.reapIdleApps(ttlMs, now);
    },

    async listEnvironments() {
      if (!deps.environments) return [];
      const envs = await deps.environments.list();
      const attachments = await deps.environments.attachmentsOf(envs.map((e) => e.id));
      return envs.map((environment) => ({
        environment,
        attachments: attachments.filter((a) => a.environmentId === environment.id),
      }));
    },
    async createEnvironment(input) {
      if (!deps.environments) throw new Error("environments not wired");
      const env = await deps.environments.create({
        id: input.scopeId,
        name: input.name,
        ownerActorId: input.actorId,
      });
      h.recordAudit({
        at: Date.now(),
        principalId: input.actorId,
        action: "environment_create",
        resource: env.id,
        scopeLabel: input.scopeId,
      });
      return env;
    },
    resolveEnvironmentByName(name) {
      if (!deps.environments) return Promise.resolve(null);
      return deps.environments.list(name).then((envs) => envs[0] ?? null);
    },
    async attachScope(input) {
      if (!deps.environments) throw new Error("environments not wired");
      await deps.environments.attach(input.scopeId, input.environmentId, input.actorId);
      h.recordAudit({
        at: Date.now(),
        principalId: input.actorId,
        action: "environment_attach",
        resource: input.environmentId,
        scopeLabel: input.scopeId,
      });
    },
  };
}
