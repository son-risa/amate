import { test } from "node:test";
import { readConfig } from "../../../../plugins/auth/src/config.ts";
import { assertSettingRows } from "./setting-pairs.ts";

test("with none of the 24 auth plugin settings in the env, readConfig uses its default, and with one set, it uses that value: numbers as given, strings trimmed, the issuer without its trailing slash and its path as the public path, the smtp transport, and the SMTP TLS mode from SMTP_TLS or from port 465", () => {
  assertSettingRows(readConfig, [
    ["AUTH_ACCESS_TTL_S", "accessTtlS", 120, "7001", 7001],
    ["AUTH_BRAND_NAME", "brandName", "qm", " Brand Set ", "Brand Set"],
    ["AUTH_CLIENT_ID", "clientId", "", " client-set ", "client-set"],
    ["AUTH_CLIENT_SECRET", "clientSecret", "", "client-secret-set", "client-secret-set"],
    ["AUTH_CODE_TTL_S", "codeTtlS", 120, "7001", 7001],
    ["AUTH_EMAIL_TRANSPORT", "transport", "resend", " smtp ", "smtp"],
    ["AUTH_FAVICON_SVG", "faviconSvg", undefined, " <svg/> ", "<svg/>"],
    ["AUTH_ISSUER", "issuer", "http://localhost:8099", "https://id.example.test/", "https://id.example.test"],
    ["AUTH_ISSUER", "publicPath", "", "https://id.example.test/auth/", "/auth"],
    ["AUTH_LINK_TTL_S", "linkTtlS", 900, "7001", 7001],
    ["AUTH_PASSWORD_LIMIT_PER_EMAIL", "passwordLimitPerEmail", 10, "7001", 7001],
    ["AUTH_PASSWORD_LIMIT_PER_IP", "passwordLimitPerIp", 30, "7001", 7001],
    ["AUTH_REDIRECT_URI", "redirectUri", "", " https://app.example.test/cb ", "https://app.example.test/cb"],
    ["AUTH_REQUEST_TTL_S", "requestTtlS", 900, "7001", 7001],
    ["AUTH_SESSION_ABSOLUTE_S", "sessionAbsoluteS", 7_776_000, "7001", 7001],
    ["AUTH_SESSION_IDLE_S", "sessionIdleS", 2_592_000, "7001", 7001],
    ["AUTH_SEND_LIMIT_PER_EMAIL", "sendLimitPerEmail", 5, "7001", 7001],
    ["AUTH_SEND_LIMIT_PER_IP", "sendLimitPerIp", 20, "7001", 7001],
    ["AUTH_SEND_WINDOW_S", "sendWindowS", 900, "7001", 7001],
    ["AUTH_TOKEN_SECRET", "tokenSecret", "", "token-secret-set", "token-secret-set"],
    ["SMTP_HOST", "smtp.host", "", " smtp.example.test ", "smtp.example.test"],
    ["SMTP_PASSWORD", "smtp.password", "", "smtp-password-set", "smtp-password-set"],
    ["SMTP_PORT", "smtp.port", 587, "7001", 7001],
    ["SMTP_TLS", "smtp.tls", "starttls", "implicit", "implicit"],
    ["SMTP_PORT", "smtp.tls", "starttls", "465", "implicit"],
    ["SMTP_USERNAME", "smtp.username", "", "smtp-user-set", "smtp-user-set"],
  ]);
});
