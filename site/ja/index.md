---
template: home.html
hide:
  - footer
title: AMATE（チームで使う AI エージェントの土台）
description: AMATE は、チームで使う AI エージェントの土台です。Slack と Web から使い、自分たちのクラウドで、自分たちのモデルと鍵で動かします。上流の QM を元にした改変版で、無保証です。
---

<header class="rh-hero">
  <p class="rh-eyebrow">AMATE <span aria-hidden="true">·</span> チームで使う AI エージェントの土台 <a class="rh-lang" href="../" hreflang="en" lang="en">English</a></p>
  <h1>チームで使う AI エージェントの土台</h1>
  <p class="rh-lead">Slack と Web から使います。自分たちのクラウドで、自分たちのモデルと鍵で動かし、人ごと・部屋ごとに、範囲を区切った記憶・ファイル・鍵束の見え方・権限・定期の仕事・Web アプリ・残る作業場を持たせます。</p>
  <p class="rh-actions">
    <a class="rh-button rh-button--primary" href="get-started/">試し方</a>
    <a class="rh-button" href="../requirements/">要件 7 覧</a>
    <a class="rh-button" href="https://github.com/son-risa/amate">GitHub</a>
  </p>
  <ul class="rh-status" aria-label="状態">
    <li>QM の改変版（上流の commit <code>690a35934</code>）</li>
    <li>本番の配備 1 つで動いている</li>
    <li>MIT License</li>
    <li>無保証</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">状態</h2>
  <p>この repository は、履歴を含まない公開のための書き出しです。私たちが上流に報告した安全の問題の直しを含みます。</p>
  <p>AMATE は上流のプロジェクトとは独立に作っており、上流と提携しておらず、上流の推薦も受けていません。QM は上流のプロジェクトの名前で、ここではコードの出どころを示すためだけに使っています。</p>
</section>

<section class="rh-section" aria-labelledby="documents">
  <h2 id="documents">文書</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>AMATE の文書</h3>
      <p>安全の方針、AMATE の層がエンジンに足すもの、概要と構成、用語、貢献のしかた、謝辞。</p>
      <p class="rh-src"><a href="amate-docs/">AMATE の文書</a></p>
    </article>
    <article class="rh-card">
      <h3>要件</h3>
      <p>repository の要件のデータから作る 7 つの一覧（物×処理×権限・画面・設定項目・外部システム・外部の物×処理・データモデル・手順）と、要件・要件詳細。</p>
      <p class="rh-src"><a href="../requirements/">要件 7 覧</a> · <a href="amate/requirements/">要件</a> · <a href="amate/details/">要件詳細</a></p>
    </article>
    <article class="rh-card">
      <h3>エンジンの文書（上流 QM から）</h3>
      <p>AMATE の元にしたエンジンの文書です。上流から来たままにしています（英語）。</p>
      <p class="rh-src"><a href="engine-docs/">エンジンの文書</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="license">
  <h2 id="license">ライセンスと無保証</h2>
  <p>MIT。AMATE は QM のソース（著作権は QM の貢献者）を含み、変更の著作権はRISA Inc.にあります。このソースは現状のまま提供し、動作・安全性・特定の目的への適合を一切保証しません。安全の問題を見つけたときは、公開の issue でなく <a href="https://github.com/son-risa/amate/blob/main/SECURITY.md">SECURITY.md</a> の窓口へ知らせてください。</p>
  <p class="rh-actions"><a class="rh-button" href="license/">ライセンスと無保証</a></p>
</section>
