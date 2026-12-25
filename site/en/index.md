---
template: home.html
hide:
  - footer
title: AMATE, an AI bot colleague for everyone at work
description: AMATE gives each person at a company an AI bot colleague, used from the web, Slack, and iPhone and Mac apps. It is built by RISA Inc. on the open-source QM, with a Japanese interface, passkey sign-in and multi-tenancy. Provided with no warranty.
---

<header class="rh-hero">
  <p class="rh-eyebrow">AMATE <span aria-hidden="true">·</span> built by RISA Inc. <a class="rh-lang" href="ja/" hreflang="ja" lang="ja">日本語</a></p>
  <h1>An AI bot colleague for everyone at work</h1>
  <p class="rh-lead">AMATE's AI bot does not just wait to be asked; it moves work forward on its own. It looks through mail, calendars, documents and company data, and drafts replies and materials. It keeps working on schedules and incoming events while nobody is around. People ask it from the web, Slack, or the iPhone and Mac apps, and it acts only within the permissions of the person who asked.</p>
  <p class="rh-actions">
    <a class="rh-button rh-button--primary" href="#documents">Documents</a>
    <a class="rh-button" href="https://github.com/son-risa/amate">GitHub</a>
    <a class="rh-button" href="mailto:info@sonrisa.co.jp">Contact (info@sonrisa.co.jp)</a>
  </p>
  <ul class="rh-status" aria-label="Project status">
    <li>Modified version of QM (<a href="https://github.com/son-risa/amate/blob/main/CREDITS.md">upstream commit</a>)</li>
    <li>Running in one production deployment</li>
    <li>MIT License</li>
    <li>No warranty</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="uses">
  <h2 id="uses">What it does</h2>
  <ul class="rh-list">
    <li><strong>Mail sorting and reply drafts:</strong> at set times it checks incoming mail, sorts it, and drafts replies in a style learned from mail you have sent. Works with both Gmail and Microsoft 365 (Outlook).</li>
    <li><strong>Calendars:</strong> it reads Google and Microsoft 365 (Outlook) calendars with the person's own permissions.</li>
    <li><strong>A morning summary:</strong> routine work such as a morning summary keeps running while nobody is around.</li>
    <li><strong>Research and materials:</strong> it searches notes, mail, documents, data and the web together, and writes up the results.</li>
    <li><strong>Small internal web apps:</strong> ask, and it builds a web app and publishes it to the people who need it.</li>
    <li><strong>Working as a team:</strong> besides each person's own space, it works as a member of the team in Slack channels and projects.</li>
  </ul>
</section>

<section class="rh-section" aria-labelledby="features">
  <h2 id="features">Features</h2>
  <ul class="rh-list">
    <li><strong>Personal and team spaces:</strong> each person has a private space, and the same AI bot also works in Slack channels and projects.</li>
    <li><strong>Side chats:</strong> select a passage of a conversation and ask a quick question about it in a side chat, apart from the main conversation.</li>
    <li><strong>Tools per person and per room:</strong> memory, files, keys, scheduled work, and a computer for the AI bot to work on, for each person and each room.</li>
    <li><strong>Works while nobody is around:</strong> the AI bot keeps working on schedules and incoming events.</li>
    <li><strong>Acts with the person's own permissions:</strong> the AI bot uses the logins and permissions of the person who asked, and does nothing that person could not do.</li>
    <li><strong>Choose how far an approval reaches:</strong> when the AI bot asks for confirmation to use a tool, you can allow it once, for this conversation, or always (in some cases fewer of these are offered). Tools allowed always are listed under standing approvals in settings, and can be revoked at any time.</li>
    <li><strong>Runs on your own infrastructure:</strong> run it in your own cloud or on your own servers. Admins choose which AI models are available.</li>
    <li><strong>Multi-tenant:</strong> one AMATE can serve several companies. Each company's data is separated in the database, with a rule that returns only the rows of the company that asked.</li>
    <li><strong>Audit records:</strong> when, who and what is recorded, so actions can be traced later.</li>
    <li><strong>Japanese interface:</strong> the user screens, admin screens, sign-in screens and error messages are in Japanese. Pressing Enter to confirm Japanese text input does not send the message by mistake.</li>
    <li><strong>Passkey sign-in:</strong> no passwords; people sign in with a fingerprint or face. <a href="https://docs.amate.ai/idp/">rust-idp</a> handles sign-in, and the web and the iPhone and Mac apps share the same entrance.</li>
    <li><strong>Security fixes:</strong> we found security weaknesses in QM and reported them privately to its maintainers. AMATE includes our fixes.</li>
    <li><strong>Requirements ledger:</strong> the promises AMATE keeps and seven requirement lists (objects × operations × permissions, screens, settings, external systems, external objects × operations, data model, procedures) are held as data, and each promise is checked by tests.</li>
  </ul>
  <p>AMATE is based on <a href="https://labs.ycombinator.com/qm/">QM</a>, an open-source harness that gives each member of a team their own AI. For more about QM, see the <a href="https://labs.ycombinator.com/qm/">QM website</a>.</p>
</section>

<section class="rh-section" aria-labelledby="family">
  <h2 id="family">Related projects</h2>
  <div class="rh-grid rh-grid--2">
    <article class="rh-card">
      <h3>iPhone and Mac apps</h3>
      <p>A way to ask AMATE's AI from iPhone and Mac. On the Mac you can ask without leaving the app you are using.</p>
      <p class="rh-src"><a href="https://docs.amate.ai/apple/">App documents</a></p>
    </article>
    <article class="rh-card">
      <h3>Sign-in (rust-idp)</h3>
      <p>The passkey sign-in service. Sign-in to AMATE and the apps goes through it.</p>
      <p class="rh-src"><a href="https://docs.amate.ai/idp/">rust-idp documents</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="documents">
  <h2 id="documents">Documents</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>AMATE documents</h3>
      <p>Security policy, what the AMATE layer adds to the engine, how to contribute, and credits.</p>
      <p class="rh-src"><a href="amate-docs/">AMATE documents</a></p>
    </article>
    <article class="rh-card">
      <h3>Requirements</h3>
      <p>Seven requirement lists (operations and permissions, screens, settings, external systems, external operations, data model, procedures), generated from the requirement data in the repository. In Japanese.</p>
      <p class="rh-src"><a href="requirements/">Requirement lists</a></p>
    </article>
    <article class="rh-card">
      <h3>Engine documents (from upstream QM)</h3>
      <p>The documents of the engine AMATE is built on, mostly kept as they came from upstream.</p>
      <p class="rh-src"><a href="engine-docs/">Engine documents</a> · <a href="get-started/">Try it</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">Status</h2>
  <p>This repository is a public export without history. It includes our fixes for the security issues we have reported upstream.</p>
  <p>AMATE is developed independently and is not affiliated with or endorsed by the upstream project. QM is the name of the upstream project and is used here only to say where the code comes from.</p>
</section>

<section class="rh-section" aria-labelledby="license">
  <h2 id="license">License and no warranty</h2>
  <p>MIT. AMATE contains the source of QM, copyright QM contributors, with changes copyright RISA Inc. This source is provided as is, with no warranty of any kind as to its operation, security or fitness for a particular purpose. Report security issues through the channel in <a href="https://github.com/son-risa/amate/blob/main/SECURITY.md">SECURITY.md</a>, not in a public issue.</p>
  <p class="rh-actions"><a class="rh-button" href="license/">License and no warranty</a></p>
</section>
