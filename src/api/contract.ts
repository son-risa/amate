import type { IncomingMessage } from "node:http";

export const CAPABILITY_HEADER = "x-agent-capability";

export const IN_READER_LANGUAGE =
  "Write it in the language of whoever reads it: the language they write in, the language most of the conversation is in when several people read it, or the user's when you have not seen them write (e.g. Japanese when they write Japanese), not English by default.";

export const SANDBOX_MODEL_PREFIX = "/v1/sandbox-model";
export const API_ACTION_TOOL = "api_request";
export const approvedReplays = new WeakMap<IncomingMessage, string>();
