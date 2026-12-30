import { validateHeaderValue } from "node:http";
import {
  CUSTOM_PROVIDER_PROTOCOLS,
  customProviderEndpoint,
  isValidCustomModelId,
  isValidCustomModelText,
  type CustomProviderSpec,
  type CustomProviderProtocol,
} from "../../../model/custom-providers.ts";
import { parseProviderBaseUrl } from "../../../model/provider-endpoints.ts";
import { errMessage, httpFailure } from "../../../util/errors.ts";
import { sendJson } from "../../http.ts";
import type { ApiCtx } from "../route.ts";
import { audit, requireOrgAdmin, orgScope } from "../shared.ts";
import { trimTrailingSlashes } from "../../../util/text.ts";
import { publicFetch } from "../../../util/network.ts";
import { createExactSecretValueMasker } from "../../../security/secret-masking.ts";
import { discoverOllamaModels } from "../../../model/ollama.ts";
import { VALIDATION_REQUESTS } from "./model-providers.ts";

function validationRequest(protocol: CustomProviderProtocol) {
  return VALIDATION_REQUESTS[protocol === "anthropic" ? "anthropic" : "openai"];
}

function modelsUrl(protocol: CustomProviderProtocol, baseUrl: string): string {
  return `${customProviderEndpoint({ protocol, baseUrl })}${validationRequest(protocol).path}`;
}

function fetchModels(ctx: ApiCtx, protocol: CustomProviderProtocol, url: string, apiKey: string): Promise<Response> {
  const headers: Record<string, string> =
    protocol === "google" ? { "x-goog-api-key": apiKey } : validationRequest(protocol).headers(apiKey);
  return (ctx.deps.modelCredentialFetch ?? publicFetch)(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
}

type ModelsFailure = { refused: string } | { failed: string };

async function geminiKeyInvalid(response: Response): Promise<boolean> {
  try {
    const body = (await response.json()) as { error?: { details?: Array<{ reason?: unknown }> } } | null;
    return body?.error?.details?.some((detail) => detail?.reason === "API_KEY_INVALID") === true;
  } catch {
    return false;
  }
}

async function modelsFailure(protocol: CustomProviderProtocol, response: Response): Promise<ModelsFailure | null> {
  if (response.ok) return null;
  const failure = await httpFailure(response.clone());
  if (protocol !== "google" || response.status === 401 || response.status === 403) return { refused: failure };
  if (response.status === 400 && (await geminiKeyInvalid(response))) return { refused: failure };
  return { failed: failure };
}

async function validateKey(
  ctx: ApiCtx,
  protocol: CustomProviderProtocol,
  baseUrl: string,
  apiKey: string,
): Promise<ModelsFailure | null> {
  try {
    return await modelsFailure(protocol, await fetchModels(ctx, protocol, modelsUrl(protocol, baseUrl), apiKey));
  } catch (e) {
    if (protocol !== "google") throw e;
    return { failed: errMessage(e) };
  }
}

interface GeminiModelsPage {
  models?: Array<{
    name?: unknown;
    displayName?: unknown;
    inputTokenLimit?: unknown;
    outputTokenLimit?: unknown;
    thinking?: unknown;
    supportedGenerationMethods?: unknown;
  }>;
  nextPageToken?: unknown;
}

const GEMINI_MAX_PAGES = 20;

function positiveInteger(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : undefined;
}

async function listGeminiModels(
  ctx: ApiCtx,
  baseUrl: string,
  apiKey: string,
): Promise<CustomProviderSpec["models"] | "unbounded" | ModelsFailure | { empty: string }> {
  const models: CustomProviderSpec["models"] = [];
  const seen = new Set<string>();
  let generative = 0;
  let pages = 0;
  let pageToken = "";
  do {
    if (pages++ >= GEMINI_MAX_PAGES) return "unbounded";
    const url = new URL(modelsUrl("google", baseUrl));
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    let page: GeminiModelsPage | null;
    try {
      const response = await fetchModels(ctx, "google", url.toString(), apiKey);
      const failure = await modelsFailure("google", response);
      if (failure) return failure;
      page = (await response.json()) as GeminiModelsPage | null;
    } catch (e) {
      return { failed: errMessage(e) };
    }
    if (typeof page !== "object" || page === null) return { failed: "the response is not an object" };
    const listed = Array.isArray(page.models) ? page.models : [];
    for (const model of listed) {
      if (typeof model !== "object" || model === null) continue;
      const methods = Array.isArray(model.supportedGenerationMethods) ? model.supportedGenerationMethods : [];
      if (typeof model.name !== "string" || !methods.includes("generateContent")) continue;
      generative++;
      const modelId = model.name.startsWith("models/") ? model.name.slice("models/".length) : model.name;
      if (!isValidCustomModelId(modelId)) continue;
      if (seen.has(modelId)) continue;
      seen.add(modelId);
      const contextWindow = positiveInteger(model.inputTokenLimit);
      const maxTokens = positiveInteger(model.outputTokenLimit);
      models.push({
        id: modelId,
        ...(typeof model.displayName === "string" && isValidCustomModelText(model.displayName)
          ? { name: model.displayName }
          : {}),
        ...(contextWindow ? { contextWindow } : {}),
        ...(maxTokens ? { maxTokens } : {}),
        ...(typeof model.thinking === "boolean" ? { reasoning: model.thinking } : {}),
      });
    }
    pageToken = typeof page.nextPageToken === "string" ? page.nextPageToken : "";
  } while (pageToken);
  if (models.length > 0) return models;
  if (generative === 0)
    return { empty: "listed no models that support generateContent; enter the model ids to expose" };
  return {
    empty: `listed ${generative} models that support generateContent, but none of their ids is allowed`,
  };
}

export async function getCustomProviders(ctx: ApiCtx): Promise<void> {
  const authorized = await requireOrgAdmin(ctx);
  if (!authorized) return;
  audit(ctx, {
    principalId: authorized.id,
    action: "custom-providers.read",
    resource: "custom-providers",
    scopeLabel: orgScope(ctx.deps),
  });
  return sendJson(ctx.res, 200, { providers: await ctx.deps.customProviders.statuses() });
}

export async function putCustomProvider(ctx: ApiCtx): Promise<void> {
  const authorized = await requireOrgAdmin(ctx);
  if (!authorized) return;
  const id = ctx.params.provider;
  if (!id) return sendJson(ctx.res, 404, { error: "not_found" });
  const body = ctx.body as {
    name?: unknown;
    protocol?: unknown;
    baseUrl?: unknown;
    models?: unknown;
    apiKey?: unknown;
    validate?: unknown;
  };
  if (typeof body.name !== "string" || typeof body.protocol !== "string" || typeof body.baseUrl !== "string") {
    return sendJson(ctx.res, 400, { error: "bad_request", message: "name, protocol, and baseUrl are required" });
  }
  if (!(CUSTOM_PROVIDER_PROTOCOLS as readonly string[]).includes(body.protocol)) {
    return sendJson(ctx.res, 400, {
      error: "bad_request",
      message: `protocol must be one of ${CUSTOM_PROVIDER_PROTOCOLS.join(", ")}`,
    });
  }
  const spec: CustomProviderSpec = {
    id,
    name: body.name,
    protocol: body.protocol as CustomProviderProtocol,
    baseUrl: trimTrailingSlashes(body.baseUrl.trim()),
    models: Array.isArray(body.models) ? (body.models as CustomProviderSpec["models"]) : [],
  };
  const apiKey = typeof body.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim() : undefined;
  const usedKeys = new Set(apiKey ? [apiKey] : []);
  const refuse = (error: string, message: string) => {
    const maskKey = createExactSecretValueMasker(usedKeys);
    return sendJson(ctx.res, 400, { error, message: maskKey(message) });
  };
  try {
    parseProviderBaseUrl(`custom provider ${id} baseUrl`, spec.baseUrl);
    if (apiKey !== undefined) validateHeaderValue("apiKey", apiKey);
  } catch (e) {
    return refuse("bad_request", errMessage(e));
  }
  const listKey =
    spec.protocol === "google" && spec.models.length === 0 && body.validate !== false
      ? (apiKey ?? (await ctx.deps.customProviders.resolveKey(id)) ?? undefined)
      : undefined;
  if (listKey) {
    usedKeys.add(listKey);
    const listed = await listGeminiModels(ctx, spec.baseUrl, listKey);
    if (typeof listed === "object" && "refused" in listed) {
      return refuse(
        "invalid_api_key",
        `${spec.baseUrl} did not list models for this API key (${listed.refused}); enter the model ids to expose`,
      );
    }
    if (typeof listed === "object" && "failed" in listed) {
      return refuse(
        "bad_request",
        `${spec.baseUrl} did not return its model list (${listed.failed}); enter the model ids to expose`,
      );
    }
    if (listed === "unbounded") {
      return refuse(
        "bad_request",
        `${spec.baseUrl} kept paging its model list without an end; enter the model ids to expose`,
      );
    }
    if (typeof listed === "object" && "empty" in listed) {
      return refuse("bad_request", `${spec.baseUrl} ${listed.empty}`);
    }
    spec.models = listed;
  }
  const shouldValidate = body.validate !== false && apiKey !== undefined && !listKey;
  let validation: ModelsFailure | null;
  try {
    validation = shouldValidate ? await validateKey(ctx, spec.protocol, spec.baseUrl, apiKey!) : null;
  } catch (e) {
    return refuse("bad_request", errMessage(e));
  }
  if (validation && "refused" in validation) {
    return refuse(
      "invalid_api_key",
      `${spec.baseUrl} rejected this API key (${validation.refused}); pass "validate": false to skip for endpoints without a models listing`,
    );
  }
  if (validation) {
    return refuse(
      "bad_request",
      `${spec.baseUrl} did not return its model list (${validation.failed}); pass "validate": false to skip for endpoints without a models listing`,
    );
  }
  try {
    if (spec.protocol === "ollama" && spec.models.length === 0) {
      spec.models = await discoverOllamaModels(spec.baseUrl, apiKey, ctx.deps.modelCredentialFetch ?? publicFetch);
      if (spec.models.length === 0) {
        return refuse(
          "no_models",
          `${spec.baseUrl} has no models that support tool calls; pull one with \`ollama pull\` and save again`,
        );
      }
    }
    await ctx.deps.customProviders.upsert(spec, apiKey, authorized.id);
  } catch (e) {
    return refuse("bad_request", errMessage(e));
  }
  await ctx.deps.refreshCustomProviders();
  audit(ctx, {
    principalId: authorized.id,
    action: "custom-providers.update",
    resource: id,
    scopeLabel: orgScope(ctx.deps),
  });
  const status = (await ctx.deps.customProviders.statuses()).find((item) => item.id === id);
  return sendJson(ctx.res, 200, { ok: true, status });
}

export async function deleteCustomProvider(ctx: ApiCtx): Promise<void> {
  const authorized = await requireOrgAdmin(ctx);
  if (!authorized) return;
  const id = ctx.params.provider;
  if (!id) return sendJson(ctx.res, 404, { error: "not_found" });
  const removed = await ctx.deps.customProviders.delete(id, authorized.id);
  if (!removed) return sendJson(ctx.res, 404, { error: "not_found" });
  await ctx.deps.refreshCustomProviders();
  audit(ctx, {
    principalId: authorized.id,
    action: "custom-providers.delete",
    resource: id,
    scopeLabel: orgScope(ctx.deps),
  });
  return sendJson(ctx.res, 200, { ok: true });
}
