import type * as Sentry from "@sentry/node";
import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename } from "node:path";
import { parseSampleRate, scopeTags, SPAN_STATUS_ERROR } from "./timing.ts";
import { swallow } from "./errors.ts";

export const FLUSH_MS = 2_000;
const ERROR_TYPES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "EvalError",
  "AggregateError",
]);
const UNTRACED_PATHS = new Set(["/healthz", "/readyz"]);
const INTERNAL_SERVICE_URLS = ["CORE_API_URL", "AUTH_BROKER_UPSTREAM"];
const KEPT_TRACE_DATA = new Set([
  "sentry.op",
  "sentry.origin",
  "sentry.source",
  "sentry.sample_rate",
  "sentry.trace_lifecycle",
  "sentry.segment.id",
  "sentry.segment.name",
  "sentry.segment.name.source",
  "sentry.sdk.name",
  "sentry.sdk.version",
  "sentry.sdk.integrations",
  "sentry.release",
  "sentry.environment",
  "sentry.status.message",
  "otel.kind",
  "http.request.method",
  "http.method",
  "http.response.status_code",
  "http.status_code",
  "http.route",
  "url.scheme",
  "network.protocol.name",
  "network.protocol.version",
  "db.system",
  "db.name",
  "messaging.system",
  "messaging.destination.name",
  "messaging.message.id",
  "messaging.message.retry.count",
  "messaging.message.receive.latency",
  "qm.surface",
  "qm.origin",
  "qm.tenant",
  "qm.started_by",
  "qm.cancelled",
  "qm.facts",
  "qm.recalled",
  "qm.skills",
  "qm.exec.provider",
  "qm.exec.background",
  "qm.exec.exit_code",
  "qm.exec.timed_out",
  "qm.exec.stdout_bytes",
  "qm.exec.stderr_bytes",
  "service.name",
  "deployment",
  "time_to_model_request",
  "time_to_first_text",
]);
const RUN_TAGS = ["messaging.message.id", "qm.surface", "qm.origin", "qm.tenant"];
const SENT_ROOTS = new Set(["http.server", "queue.process"]);
const POOL_CHECKOUT = "pg-pool.connect";
const IDLE_CHECKOUT_SECONDS = 0.001;
const HTTP_METHODS = new Set("GET HEAD POST PUT PATCH DELETE OPTIONS CONNECT TRACE".split(" "));
type SamplingContext = Parameters<NonNullable<Sentry.NodeOptions["tracesSampler"]>>[0];
export const REQUEST_ID_HEADERS = ["fly-request-id", "render-request-id", "x-amzn-requestid", "x-request-id"];
let client: typeof Sentry | undefined;
let tracing = false;

export function sanitizeErrorEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const frames = (items: Sentry.StackFrame[] | undefined) =>
    items?.map((frame) => ({
      filename: frame.filename ? basename(frame.filename.split("?")[0]!) : undefined,
      function: frame.function?.replace(/[^a-zA-Z0-9_.$<> [\]-]/g, "").slice(0, 160),
      lineno: frame.lineno,
      colno: frame.colno,
      in_app: frame.in_app,
    }));
  const trace = event.contexts?.trace;
  const dynamicSamplingContext = (
    event.sdkProcessingMetadata as { dynamicSamplingContext?: Record<string, unknown> } | undefined
  )?.dynamicSamplingContext;
  return scrubTraceContext({
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: "node",
    level: event.level,
    environment: event.environment,
    release: event.release,
    tags: { service: event.tags?.service, deployment: event.tags?.deployment, error_code: event.tags?.error_code },
    fingerprint: event.tags?.error_code ? ["{{ default }}", String(event.tags.error_code)] : undefined,
    message: event.exception?.values?.length ? undefined : "Backend error; details retained in application logs",
    exception: event.exception
      ? {
          values: event.exception.values?.map((exception) => ({
            type: ERROR_TYPES.has(exception.type ?? "") ? exception.type : "Error",
            value:
              typeof event.tags?.error_code === "string"
                ? event.tags.error_code
                : "Details retained in application logs",
            stacktrace: exception.stacktrace ? { frames: frames(exception.stacktrace.frames) } : undefined,
            mechanism: exception.mechanism
              ? {
                  type: exception.mechanism.type,
                  handled: exception.mechanism.handled,
                }
              : undefined,
          })),
        }
      : undefined,
    ...(trace?.trace_id && trace.span_id
      ? { contexts: { trace: { trace_id: trace.trace_id, span_id: trace.span_id } } }
      : {}),
    ...(dynamicSamplingContext ? { sdkProcessingMetadata: { dynamicSamplingContext } } : {}),
  });
}
interface RequestContext {
  surface: string;
  method: string;
  finished: boolean;
  route?: string;
  requestId?: string;
}

const activeRequest = new AsyncLocalStorage<RequestContext>();

export interface TraceCarrier {
  sentryTrace: string;
}

type TransactionEvent = Parameters<NonNullable<Sentry.NodeOptions["beforeSendTransaction"]>>[0];
type ErrorEvent = Parameters<NonNullable<Sentry.NodeOptions["beforeSend"]>>[0];
type SpanData = Record<string, unknown>;

function scrubData(data: SpanData | undefined): { statement?: unknown } {
  if (!data) return {};
  const statement = data["db.statement"] ?? data["db.query.text"];
  for (const key of Object.keys(data)) if (!KEPT_TRACE_DATA.has(key)) delete data[key];
  return { statement };
}

function firstWord(text: string | undefined, allowed: Set<string>): string | undefined {
  const word = /^[A-Za-z]+/.exec(text ?? "")?.[0]?.toUpperCase();
  return word && allowed.has(word) ? word : undefined;
}

function scrubTraceContext<T extends TransactionEvent | ErrorEvent>(event: T): T {
  const metadata = event.sdkProcessingMetadata as { dynamicSamplingContext?: Record<string, unknown> } | undefined;
  if (!metadata?.dynamicSamplingContext) return event;
  const sentryClient = client?.getClient();
  const options = sentryClient?.getOptions();
  const sampleRate = event.contexts?.trace?.data?.["sentry.sample_rate"];
  metadata.dynamicSamplingContext = Object.fromEntries(
    Object.entries({
      trace_id: event.contexts?.trace?.trace_id,
      public_key: sentryClient?.getDsn()?.publicKey,
      release: options?.release,
      environment: options?.environment,
      ...(event.type === "transaction"
        ? { sampled: "true", sample_rate: typeof sampleRate === "number" ? String(sampleRate) : undefined }
        : {}),
    }).filter(([, value]) => typeof value === "string" && value),
  );
  return event;
}

function scrubTransaction(event: TransactionEvent): TransactionEvent | null {
  const trace = event.contexts?.trace;
  if (!SENT_ROOTS.has(trace?.op ?? "") || trace?.data?.["sentry.parent_span_already_sent"]) return null;
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  scrubData(trace?.data as SpanData | undefined);
  return scrubTraceContext({
    type: event.type,
    event_id: event.event_id,
    transaction: event.transaction,
    transaction_info: event.transaction_info,
    start_timestamp: event.start_timestamp,
    timestamp: event.timestamp,
    platform: event.platform,
    environment: event.environment,
    release: event.release,
    sdk: event.sdk,
    tags: scopeTags(event.tags ?? {}),
    contexts: { trace },
    measurements: event.measurements,
    spans: [],
    sdkProcessingMetadata: event.sdkProcessingMetadata,
  });
}

function untracedRequest(
  url: string,
  request: { method?: string; headers: Record<string, string | string[] | undefined> },
): boolean {
  const path = url.split("?")[0]!;
  if (UNTRACED_PATHS.has(path)) return true;
  if (String(request.headers.accept ?? "").includes("text/event-stream")) return true;
  return request.method === "GET" && path.endsWith("/events");
}

function internalTraceTargets(env: NodeJS.ProcessEnv): RegExp[] {
  const origins = new Set<string>();
  for (const name of INTERNAL_SERVICE_URLS) {
    try {
      if (env[name]) origins.add(new URL(env[name]).origin);
    } catch {
      console.warn(`[tracing] ${name} is not a valid URL; trace context will not be sent to it`);
    }
  }
  return [...origins].map((origin) => new RegExp(`^${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/|$)`));
}

function sampler(rate: number) {
  return ({ attributes, inheritOrSampleWith }: SamplingContext): number => {
    if (!SENT_ROOTS.has(String(attributes?.["sentry.op"]))) return 0;
    return attributes?.["qm.origin"] === "human" ? 1 : inheritOrSampleWith(rate);
  };
}

export function initializeErrorReporting(
  sdk: typeof Sentry,
  service: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!env.SENTRY_DSN || client) return;
  const tracesSampleRate = parseSampleRate(env.SENTRY_TRACES_SAMPLE_RATE);
  const traced = tracesSampleRate > 0;
  const deployment = env.SENTRY_DEPLOYMENT ?? env.ORG_ID ?? env.CORE_ORG_ID;
  sdk.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? "development",
    release: env.SENTRY_RELEASE ?? env.GIT_SHA,
    serverName: "",
    defaultIntegrations: false,
    integrations: [
      sdk.onUncaughtExceptionIntegration(),
      sdk.linkedErrorsIntegration(),
      sdk.extraErrorDataIntegration({ depth: 8 }),
      sdk.anrIntegration({ pollInterval: 1000, anrThreshold: 5000, captureStackTrace: true }),
      ...(traced
        ? [
            sdk.httpIntegration({
              breadcrumbs: false,
              maxIncomingRequestBodySize: "none",
              ignoreIncomingRequests: untracedRequest,
              incomingRequestSpanHook: (span, request) => {
                const name = `${firstWord(request.method, HTTP_METHODS) ?? "HTTP"} /*`;
                sdk.updateSpanName(span, name);
                sdk.getIsolationScope().setTransactionName(name);
              },
            }),
            sdk.nativeNodeFetchIntegration({ breadcrumbs: false, ignoreOutgoingRequests: () => !sdk.getActiveSpan() }),
            sdk.postgresIntegration({ ignoreConnectSpans: true }),
          ]
        : []),
    ],
    skipOpenTelemetrySetup: !traced,
    registerEsmLoaderHooks: false,
    ...(traced ? { tracesSampler: sampler(tracesSampleRate), beforeSendTransaction: scrubTransaction } : {}),
    tracePropagationTargets: traced ? internalTraceTargets(env) : [],
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    attachStacktrace: true,
    sendClientReports: false,
    initialScope: { tags: { service, deployment } },
    beforeSend: sanitizeErrorEvent,
    shutdownTimeout: FLUSH_MS,
  });
  sdk.addEventProcessor(tagActiveRequest);
  client = sdk;
  tracing = traced;
  process.on("unhandledRejection", (reason: unknown) => {
    sdk.captureException(reason, {
      captureContext: { level: "fatal" },
      mechanism: { handled: false, type: "qm.unhandled_rejection" },
    });
    if (process.listenerCount("unhandledRejection") === 1) {
      process.exitCode = 1;
      void flushErrorReporting().finally(() => process.exit(1));
    }
  });
}

const STARTUP_GRACE_MS = 5 * 60_000;
const DB_CONNECT_TIMEOUT = /timeout exceeded when trying to connect|Connection terminated due to connection timeout/;

export function isStartupDbConnectTimeout(error: unknown, uptimeMs = process.uptime() * 1000): boolean {
  if (uptimeMs >= STARTUP_GRACE_MS) return false;
  let current: unknown = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth++) {
    if (DB_CONNECT_TIMEOUT.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}

export function reportBackendError(error: unknown, code?: string, extra?: Record<string, unknown>): string | undefined {
  if (isStartupDbConnectTimeout(error)) return undefined;
  return client?.captureException(error, {
    ...(code && /^[a-zA-Z0-9_.:-]{1,120}$/.test(code)
      ? { tags: { error_code: code }, fingerprint: ["{{ default }}", code] }
      : {}),
    ...(extra ? { extra } : {}),
  });
}

function requestIdOf(req: IncomingMessage): string | undefined {
  for (const name of REQUEST_ID_HEADERS) {
    const value = req.headers[name];
    if (typeof value === "string" && value) return value;
  }
  return undefined;
}

export function withRequestContext<T>(surface: string, req: IncomingMessage, res: ServerResponse, work: () => T): T {
  const requestId = requestIdOf(req);
  const request: RequestContext = {
    surface,
    method: firstWord(req.method, HTTP_METHODS) ?? "HTTP",
    finished: false,
    ...(requestId ? { requestId } : {}),
  };
  res.once("close", () => {
    request.finished = true;
  });
  return activeRequest.run(request, work);
}

export function describeActiveRequest(): string | undefined {
  const request = activeRequest.getStore();
  if (!request) return undefined;
  const route = request.route ? ` ${request.route}` : "";
  const id = request.requestId ? ` (request id ${request.requestId})` : "";
  const target = `${request.surface} ${request.method}${route}${id}`;
  return request.finished ? `after ${target} finished` : `during ${target}`;
}

function tagActiveRequest<T extends { type?: string; tags?: Record<string, unknown> }>(event: T): T {
  const request = activeRequest.getStore();
  if (!request || event.type !== undefined) return event;
  event.tags = {
    ...event.tags,
    "request.surface": request.surface,
    "request.method": request.method,
    "request.finished": request.finished,
    ...(request.route ? { "request.route": request.route } : {}),
    ...(request.requestId ? { "request.id": request.requestId } : {}),
  };
  return event;
}

export function nameRequest(method: string, route: string): void {
  const request = activeRequest.getStore();
  if (request) request.route = route;
  if (!client || !tracing) return;
  try {
    const active = client.getActiveSpan();
    if (!active) return;
    const root = client.getRootSpan(active);
    const name = `${firstWord(method, HTTP_METHODS) ?? "HTTP"} ${route}`;
    client.updateSpanName(root, name);
    client.getIsolationScope().setTransactionName(name);
    root.setAttribute("http.route", route);
  } catch (error) {
    swallow("tracing", error);
  }
}

export function traceCarrier(): TraceCarrier | undefined {
  if (!client || !tracing || !client.getActiveSpan()) return undefined;
  const sentryTrace = client.getTraceData()["sentry-trace"];
  return sentryTrace ? { sentryTrace } : undefined;
}

export function traceQueued<T>(
  carrier: TraceCarrier | undefined,
  name: string,
  attributes: Record<string, string | number | undefined>,
  work: () => Promise<T>,
  cancelled: (result: T) => boolean = () => false,
): Promise<T> {
  if (!client || !tracing) return work();
  const sdk = client;
  const begin = (): Promise<T> =>
    sdk.withScope((scope) => {
      for (const key of RUN_TAGS) if (attributes[key] !== undefined) scope.setTag(key, attributes[key]);
      return sdk.startSpan({ op: "queue.process", name, forceTransaction: true, attributes }, async (span) => {
        const result = await work();
        if (cancelled(result)) span.setAttribute("qm.cancelled", true);
        return result;
      });
    });
  return carrier
    ? sdk.continueTrace({ sentryTrace: carrier.sentryTrace, baggage: undefined }, begin)
    : sdk.startNewTrace(begin);
}

export function setRunAttribute(key: string, value: string | undefined): void {
  if (!client || !tracing || value === undefined) return;
  try {
    const active = client.getActiveSpan();
    if (!active) return;
    client.getRootSpan(active).setAttribute(key, value);
  } catch (error) {
    swallow("tracing", error);
  }
}

export type Phase = Sentry.Span;

export function tracePhase<T>(
  op: string,
  work: () => Promise<T>,
  opts: {
    attributes?: (result: T) => Record<string, string | number | boolean | undefined>;
    name?: string;
    parent?: Phase;
  } = {},
): Promise<T> {
  if (!client || !tracing || !(opts.parent ?? client.getActiveSpan())) return work();
  return client.startSpan(
    { op, name: opts.name ?? op, onlyIfParent: true, ...(opts.parent ? { parentSpan: opts.parent } : {}) },
    async (span) => {
      const result = await work();
      if (opts.attributes) span.setAttributes(opts.attributes(result));
      return result;
    },
  );
}

export function startPhase(op: string): Phase | undefined {
  if (!client || !tracing || !client.getActiveSpan()) return undefined;
  return client.startInactiveSpan({ op, name: op, onlyIfParent: true });
}

export function traceElapsed(op: string, ms: number, opts: { name?: string; failed?: boolean } = {}): void {
  if (!client || !tracing || !client.getActiveSpan()) return;
  try {
    const end = Date.now() / 1000;
    const span = client.startInactiveSpan({
      op,
      name: opts.name ?? op,
      startTime: end - ms / 1000,
      onlyIfParent: true,
    });
    if (opts.failed) span.setStatus({ code: SPAN_STATUS_ERROR, message: "internal_error" });
    span.end(end);
  } catch (error) {
    swallow("tracing", error);
  }
}

export function untraced<T>(work: () => T): T {
  return client && tracing ? client.suppressTracing(work) : work();
}

export async function tracePoolCheckout<T>(checkout: () => Promise<T>): Promise<T> {
  if (!client || !tracing || !client.getActiveSpan()) return checkout();
  const started = performance.now();
  const record = (failed: boolean): void => {
    const ms = performance.now() - started;
    if (failed || ms >= IDLE_CHECKOUT_SECONDS * 1000) traceElapsed("db", ms, { name: POOL_CHECKOUT, failed });
  };
  try {
    const checkedOut = await checkout();
    record(false);
    return checkedOut;
  } catch (error) {
    record(true);
    throw error;
  }
}

export interface DispatchTrace {
  modelRequest(): void;
  firstToken(): void;
  end(): void;
}

const UNTRACED_DISPATCH: DispatchTrace = { modelRequest() {}, firstToken() {}, end() {} };

export function startDispatchTrace(): DispatchTrace {
  if (!client || !tracing) return UNTRACED_DISPATCH;
  const sdk = client;
  try {
    const active = sdk.getActiveSpan();
    if (!active) return UNTRACED_DISPATCH;
    const root = sdk.getRootSpan(active);
    const startedMs = sdk.spanToJSON(root).start_timestamp * 1000;
    const dispatch = sdk.startInactiveSpan({ op: "turn.dispatch", name: "turn.dispatch", onlyIfParent: true });
    let dispatched = false;
    let firstToken = false;
    let ended = false;
    const measure = (name: string): void => {
      try {
        root.setAttribute(name, Math.max(0, Date.now() - startedMs));
      } catch (error) {
        swallow("tracing", error);
      }
    };
    const endDispatch = (): void => {
      if (dispatched) return;
      dispatched = true;
      dispatch.end();
    };
    return {
      modelRequest() {
        if (ended || dispatched) return;
        endDispatch();
        measure("time_to_model_request");
      },
      firstToken() {
        if (ended || firstToken) return;
        firstToken = true;
        endDispatch();
        measure("time_to_first_text");
      },
      end() {
        endDispatch();
        ended = true;
      },
    };
  } catch (error) {
    swallow("tracing", error);
    return UNTRACED_DISPATCH;
  }
}

export async function flushErrorReporting(): Promise<void> {
  await client?.flush(FLUSH_MS).catch((e: unknown) => swallow("error-reporting", e));
}
