---
template: home.html
hide:
  - footer
title: AMATE, an agent harness for teams
description: AMATE is a multiplayer agent harness for teams, in Slack and on the web. It runs in your own cloud, with your own models and keys. It is a modified version of QM, provided with no warranty.
---

<header class="rh-hero">
  <p class="rh-eyebrow">AMATE <span aria-hidden="true">·</span> agent harness for teams <a class="rh-lang" href="ja/" hreflang="ja" lang="ja">日本語</a></p>
  <h1>A multiplayer agent harness for teams</h1>
  <p class="rh-lead">Used from Slack and the web. It runs in your own cloud, with your own models and keys, and gives each person and each room its own scoped memory, files, keychain view, permissions, crons, web apps and durable sandbox.</p>
  <p class="rh-actions">
    <a class="rh-button rh-button--primary" href="get-started/">Try it</a>
    <a class="rh-button" href="requirements/">Requirement lists</a>
    <a class="rh-button" href="https://github.com/son-risa/amate">GitHub</a>
  </p>
  <ul class="rh-status" aria-label="Project status">
    <li>Modified version of QM (upstream commit <code>690a35934</code>)</li>
    <li>Running in one production deployment</li>
    <li>MIT License</li>
    <li>No warranty</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">Status</h2>
  <p>This repository is a public export without history. It includes our fixes for the security issues we have reported upstream.</p>
  <p>AMATE is developed independently and is not affiliated with or endorsed by the upstream project. QM is the name of the upstream project and is used here only to say where the code comes from.</p>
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
      <p>The documents of the engine AMATE is built on, kept as they came from upstream.</p>
      <p class="rh-src"><a href="engine-docs/">Engine documents</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="license">
  <h2 id="license">License and no warranty</h2>
  <p>MIT. AMATE contains the source of QM, copyright QM contributors, with changes copyright RISA Inc. This source is provided as is, with no warranty of any kind as to its operation, security or fitness for a particular purpose. Report security issues through the channel in <a href="https://github.com/son-risa/amate/blob/main/SECURITY.md">SECURITY.md</a>, not in a public issue.</p>
  <p class="rh-actions"><a class="rh-button" href="license/">License and no warranty</a></p>
</section>
