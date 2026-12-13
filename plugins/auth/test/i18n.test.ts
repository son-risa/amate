import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlLang, languageFrom, translator, translatorFor } from "../src/i18n.ts";
import { ja } from "../src/i18n-ja.ts";
import { confirmSignInPage, linkSentPage, problemPage, signInPage } from "../src/pages.ts";
import { renderSignInEmail } from "../src/email.ts";

test("Accept-Language picks the highest-weighted language we actually have", () => {
  assert.equal(languageFrom("ja,en;q=0.9"), "ja");
  assert.equal(languageFrom("ja-JP,ja;q=0.9,en-US;q=0.8"), "ja");
  assert.equal(languageFrom("en-US,en;q=0.9"), "en");
  assert.equal(languageFrom("de,fr;q=0.8"), "en");
  assert.equal(languageFrom(undefined), "en");
  assert.equal(languageFrom(""), "en");
});

test("a lower-weighted Japanese still wins over a language we cannot serve", () => {
  assert.equal(languageFrom("de-DE,ja;q=0.3"), "ja");
});

test("a zero-weight language is refused, not preferred", () => {
  assert.equal(languageFrom("ja;q=0,en;q=0.5"), "en");
});

test("an untranslated key falls back to its English source text", () => {
  assert.equal(translator("ja")("Something nobody translated"), "Something nobody translated");
  assert.equal(translator("en")("Sign in"), "Sign in");
});

test("placeholders are filled after translation", () => {
  assert.equal(translator("ja")("Sign in to {brand}", { brand: "サンプル社" }), "サンプル社にログイン");
  assert.equal(translator("en")("Sign in to {brand}", { brand: "qm" }), "Sign in to qm");
});

test("every dictionary entry is actually translated", () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.notEqual(value, key, key);
    assert.ok(/[^\x00-\x7F]/.test(value), key);
  }
});

test("every placeholder in a source key survives into its translation", () => {
  for (const [key, value] of Object.entries(ja)) {
    for (const slot of key.match(/\{[a-z]+\}/g) ?? []) {
      assert.ok(value.includes(slot), `${key} lost ${slot}`);
    }
  }
});

test("a Japanese browser gets Japanese sign-in pages tagged with the right lang", () => {
  const t = translatorFor("ja-JP,ja;q=0.9");
  const lang = htmlLang("ja-JP,ja;q=0.9");
  const form = signInPage({
    t,
    lang,
    brandName: "サンプル社",
    action: "/idp/authorize",
    requestToken: "tok",
    emailLink: true,
    password: false,
  });
  assert.match(form, /<html lang="ja">/);
  assert.ok(form.includes("メールアドレス"), "the email field is labelled in Japanese");
  assert.ok(form.includes("メールでのログインには、管理者が許可したアドレスを使ってください。"));

  const sent = linkSentPage({ t, lang, brandName: "サンプル社", email: "someone@example.com", ttlMinutes: 15 });
  assert.ok(sent.includes("メールをご確認ください"));
  assert.ok(sent.includes("15分で期限切れ"), "the TTL is interpolated into the Japanese sentence");

  const confirm = confirmSignInPage({ t, lang, brandName: "サンプル社", action: "/idp/verify" });
  assert.ok(confirm.includes("ログインを完了"));

  const failed = problemPage({ t, lang, brandName: "サンプル社", heading: t("Sign-in problem"), msg: t("Try again") });
  assert.match(failed, /<html lang="ja">/);

  for (const [name, page] of [
    [
      "linkSentPage",
      linkSentPage({
        t,
        lang,
        brandName: "サンプル社",
        email: "a@b.test",
        ttlMinutes: 15,
        trustedSignInLabel: "rust-idp パスキー",
      }),
    ],
    [
      "confirmSignInPage",
      confirmSignInPage({
        t,
        lang,
        brandName: "サンプル社",
        action: "/idp/verify",
        trustedSignInLabel: "rust-idp パスキー",
      }),
    ],
    [
      "problemPage",
      problemPage({
        t,
        lang,
        brandName: "サンプル社",
        heading: t("Sign-in problem"),
        msg: t("Try again"),
        trustedSignInLabel: "rust-idp パスキー",
      }),
    ],
    [
      "signInPage",
      signInPage({
        t,
        lang,
        brandName: "サンプル社",
        action: "/idp/authorize",
        requestToken: "tok",
        emailLink: true,
        password: false,
        trustedSignInLabel: "rust-idp パスキー",
      }),
    ],
  ] as const) {
    assert.ok(page.includes("rust-idp パスキー でログイン"), `${name} offers the alternative sign-in in Japanese`);
    assert.ok(page.includes(">または<"), `${name} separates it with the Japanese divider`);
    assert.ok(!/>OR</.test(page), `${name} leaves no English divider`);
    assert.ok(!page.includes("Sign in with rust-idp"), `${name} leaves no English alternative label`);
  }
});

test("the password sign-in form and its refusals read in Japanese", () => {
  const t = translatorFor("ja-JP,ja;q=0.9");
  const lang = htmlLang("ja-JP,ja;q=0.9");
  const form = signInPage({
    t,
    lang,
    brandName: "サンプル社",
    action: "/idp/authorize",
    requestToken: "tok",
    emailLink: true,
    password: true,
    passwordProblem: t("That email address or password is incorrect."),
    problem: t("That doesn't look like an email address."),
  });
  for (const shown of [
    "パスワードでログイン",
    "パスワードでログインするか、1回限りのリンクをメールで受け取ってください。",
    "パスワードでのログインは、使い始めのためのものです。サンプル社の準備が済んだら",
    "メールアドレスかパスワードが違います。",
    "メールアドレスの形になっていません。",
    ">パスワード<",
  ]) {
    assert.ok(form.includes(shown), `the password sign-in page lost ${shown}`);
  }
  for (const english of [
    "Sign in with password",
    "Password sign-in is meant",
    "is incorrect",
    "look like an email",
    ">Password<",
    ">OR<",
  ]) {
    assert.ok(!form.includes(english), `the password sign-in page still shows ${english}`);
  }
});

test("an English browser keeps the English pages", () => {
  const t = translatorFor("en-GB,en;q=0.9");
  const lang = htmlLang("en-GB,en;q=0.9");
  const form = signInPage({
    t,
    lang,
    brandName: "qm",
    action: "/idp/authorize",
    requestToken: "tok",
    emailLink: true,
    password: false,
  });
  assert.match(form, /<html lang="en">/);
  assert.ok(form.includes("Email address"));
});

test("the sign-in email follows the language of the browser that asked for it", () => {
  const message = renderSignInEmail({
    t: translatorFor("ja-JP"),
    lang: htmlLang("ja-JP"),
    to: "someone@example.com",
    brandName: "サンプル社",
    link: "https://example.test/idp/verify#token=abc",
    ttlMinutes: 15,
  });
  assert.ok(message.subject.includes("ログイン"));
  assert.ok(message.text.includes("ログインを完了するには次のリンクを開いてください:"));
  assert.ok(message.text.includes("15分で期限切れ"));
  assert.match(message.html, /<html lang="ja">/);
  assert.ok(message.html.includes("または、このアドレスをブラウザに貼り付けてください:"));
});

test("every message the server hands to a problem page has a translation", async () => {
  const server = await import("node:fs").then((fs) =>
    fs.readFileSync(new URL("../src/server.ts", import.meta.url), "utf8"),
  );
  const calls = server.match(/\b(?:problem|problemPage)\([\s\S]{0,600}?\n\s*\);/g) ?? [];
  const quoted = calls.flatMap((call) => call.match(/"[A-Z][^"]{8,200}"/g) ?? []);
  assert.ok(quoted.length >= 6, `expected the problem-page copy to be found, saw ${quoted.length}`);
  for (const literal of quoted) {
    const key = JSON.parse(literal) as string;
    assert.ok(Object.hasOwn(ja, key), `problem page copy has no Japanese translation: ${key}`);
  }
});

test("English first with Japanese as a fallback serves English, not Japanese", () => {
  assert.equal(languageFrom("en-US,en;q=0.9,ja;q=0.8"), "en");
  assert.equal(languageFrom("en-GB,ja;q=0.5"), "en");
  assert.equal(languageFrom("fr-FR,en;q=0.9,ja;q=0.8"), "en");
});

test("Japanese ranked above English serves Japanese", () => {
  assert.equal(languageFrom("ja,en;q=0.9"), "ja");
  assert.equal(languageFrom("ja-JP,ja;q=0.9,en-US;q=0.8"), "ja");
});

test("a language we cannot serve falls through to the next acceptable one", () => {
  assert.equal(languageFrom("de-DE,ja;q=0.7,en;q=0.3"), "ja");
  assert.equal(languageFrom("de,fr;q=0.8"), "en");
});

test("a key that names an Object prototype member is not mistaken for a translation", () => {
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "__proto__"]) {
    assert.equal(
      translator("ja")(name),
      name,
      `translator returned the inherited ${name} instead of the source text — the catalog is a plain ` +
        `object literal, so a bare index reaches Object.prototype and hands a function to the renderer.`,
    );
  }
});

test("a language that names an Object prototype member falls back to the source text", () => {
  for (const code of ["constructor", "toString", "valueOf", "__proto__"]) {
    assert.equal(
      translator(code)("Sign in"),
      "Sign in",
      `translator(${code}) reached Object.prototype for the dictionary instead of falling back`,
    );
  }
});

test("the catalog has no prototype, so a key that names an Object member cannot resolve", () => {
  assert.equal(
    Object.getPrototypeOf(ja),
    null,
    "the catalog grew a prototype — every Object.prototype member would answer as a translation",
  );
  for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    assert.equal(ja[name], undefined, `${name} resolved through the prototype instead of reading as untranslated`);
  }
});
