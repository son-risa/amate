const SENSITIVE_KEY_SUFFIXES = [
  "token",
  "apikey",
  "secret",
  "accesskey",
  "privatekey",
  "credential",
  "credentials",
  "password",
  "passphrase",
  "authorization",
  "cookie",
];

export function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
  return SENSITIVE_KEY_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function redactStructuredDiagnosticsValue(value: unknown, sensitive = false): unknown {
  if (sensitive) return "[redacted]";
  if (Array.isArray(value)) return value.map((item) => redactStructuredDiagnosticsValue(item));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, redactStructuredDiagnosticsValue(item, isSensitiveKey(key))]),
  );
}

function redactStructuredDiagnostics(value: string): string {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return value;
    return JSON.stringify(redactStructuredDiagnosticsValue(parsed));
  } catch {
    return value;
  }
}

export const GITHUB_TOKEN_PREFIXES = ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_"];
export const GITLAB_TOKEN_PREFIXES = [
  "glpat-",
  "gloas-",
  "gldt-",
  "glrt-",
  "glrtr-",
  "glcbt-",
  "gljsrt-",
  "glptt-",
  "glft-",
  "glimt-",
  "glagent-",
  "glwt-",
  "glsoat-",
  "glffct-",
  "glhcat-",
];
const TOKEN_LITERAL = new RegExp(
  `\\b(?:${[...GITHUB_TOKEN_PREFIXES, ...GITLAB_TOKEN_PREFIXES, "xox[a-z]-", "sk-", "AKIA"].join("|")})[\\w.-]{8,}`,
  "g",
);

const REFERENCE_END = String.raw`["'\x60)}\]\\]*(?:[,;&|]*(?:\s|$)|\\[nrt]|",["{\[])|&[\w.-]+=`;
const SHELL_REFERENCE = String.raw`\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*\}|\([^)]*\))(?=${REFERENCE_END})`;

const unquotedCredentials = (spared: string): [RegExp, string][] => [
  [
    new RegExp(
      String.raw`(["']?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|client[_-]?secret|credential|credentials|password|passphrase|secret|token|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*)(?!["'[])${spared}[^,\r\n}\]]+`,
      "gi",
    ),
    "$1[redacted]",
  ],
  [new RegExp(String.raw`\b(?:Basic|Digest)\s+${spared}\S+`, "gi"), "[redacted]"],
  [new RegExp(String.raw`\bBearer\s+${spared}\S+`, "gi"), "Bearer [redacted]"],
];
const EVERY_CREDENTIAL = unquotedCredentials("");
const CREDENTIALS_EXCEPT_REFERENCES = unquotedCredentials(`(?!${SHELL_REFERENCE})`);

function maskCredentials(value: string, unquoted: [RegExp, string][]): string {
  const masked = redactStructuredDiagnostics(value)
    .replace(
      /(["']?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|client[_-]?secret|credential|credentials|password|passphrase|secret|token|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*)\[[\s\S]*?(?:\]|$)/gi,
      "$1[redacted]",
    )
    .replace(
      /(["']?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|client[_-]?secret|credential|credentials|password|passphrase|secret|token|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*)\{[\s\S]*$/gi,
      "$1{redacted}",
    )
    .replace(
      /(["']?(?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|client[_-]?secret|credential|credentials|password|passphrase|secret|token|authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*)(["'])(?:(?:\\[\s\S])|(?!\2)[\s\S])*(?:\2|$)/gi,
      "$1$2[redacted]$2",
    );
  return unquoted
    .reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), masked)
    .replace(TOKEN_LITERAL, "[redacted]")
    .replace(/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[redacted]");
}

export function maskSecretLiterals(value: string): string {
  return maskCredentials(value, CREDENTIALS_EXCEPT_REFERENCES);
}

export function redactSecrets(value: string): string {
  return maskCredentials(value, EVERY_CREDENTIAL).replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}\b/g, "[redacted]");
}
