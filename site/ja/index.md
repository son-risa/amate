---
template: home.html
hide:
  - footer
title: AMATE（会社の一人ひとりに付く、AI ボットの同僚）
description: AMATE は、会社の一人ひとりに付く、AI ボットの同僚です。Web の画面・Slack・iPhone と Mac のアプリから頼めます。オープンソースの QM を元に RISA Inc. が作っており、日本語の画面・パスキーでのサインイン・マルチテナント対応を備えます。無保証です。
---

<header class="rh-hero">
  <p class="rh-eyebrow">AMATE <span aria-hidden="true">·</span> RISA Inc. が作っています <a class="rh-lang" href="../" hreflang="en" lang="en">English</a></p>
  <h1>会社の一人ひとりに付く、AI ボットの同僚</h1>
  <p class="rh-lead">AMATE の AI ボットは、話しかけられるのを待つだけでなく、自分から仕事を進めます。メールや予定表、書類、社内のデータを調べ、返信の下書きや資料を作ります。決めた時刻や届いた知らせに合わせて、人がいない間も働きます。頼むのは、Web の画面・Slack・iPhone と Mac のアプリから。AI ボットは、頼んだ人の権限の範囲でだけ動きます。</p>
  <p class="rh-actions">
    <a class="rh-button rh-button--primary" href="#documents">文書</a>
    <a class="rh-button" href="https://github.com/son-risa/amate">GitHub</a>
    <a class="rh-button" href="mailto:info@sonrisa.co.jp">問い合わせ（info@sonrisa.co.jp）</a>
  </p>
  <ul class="rh-status" aria-label="状態">
    <li>QM の改変版（<a href="https://github.com/son-risa/amate/blob/main/CREDITS.md">上流の commit</a>）</li>
    <li>本番の配備 1 つで動いている</li>
    <li>MIT License</li>
    <li>無保証</li>
  </ul>
</header>

<section class="rh-section" aria-labelledby="uses">
  <h2 id="uses">できること</h2>
  <ul class="rh-list">
    <li><strong>メールの仕分けと返信の下書き:</strong> 届いたメールを決めた時刻に見て仕分け、過去に送ったメールから書き方を覚えて、返信の下書きを作ります。Gmail と Microsoft 365（Outlook）のどちらでも使えます。</li>
    <li><strong>予定表:</strong> Google と Microsoft 365（Outlook）の予定表を、本人の権限で読みます。</li>
    <li><strong>毎朝のまとめ:</strong> 朝のまとめのような決まった仕事を、人がいない間も続けます。</li>
    <li><strong>調べものと資料づくり:</strong> 社内のメモ・メール・書類・データ・Web をまとめて調べ、資料を作ります。</li>
    <li><strong>社内向けの小さな Web アプリ:</strong> 頼むと Web アプリを作り、必要な人に公開します。</li>
    <li><strong>チームでも使う:</strong> 一人ひとりの場所のほかに、Slack のチャンネルやプロジェクトで、チームの一員としても働きます。</li>
  </ul>
</section>

<section class="rh-section" aria-labelledby="features">
  <h2 id="features">AMATE の機能</h2>
  <ul class="rh-list">
    <li><strong>一人ひとりの場所とチームの場所:</strong> 一人ひとりに自分だけの場所があり、同じ AI ボットが Slack のチャンネルやプロジェクトでも働きます。</li>
    <li><strong>脇のチャット:</strong> 会話の一節を選び、本筋の会話とは別の脇のチャットで短く聞けます。</li>
    <li><strong>人ごと・部屋ごとの道具:</strong> 記憶・ファイル・鍵・定期の仕事と、AI ボットが作業に使うパソコンを、人ごと・部屋ごとに持ちます。</li>
    <li><strong>人がいない間も働く:</strong> 決めた時刻や外から届いた知らせに合わせて、AI ボットが仕事を続けます。</li>
    <li><strong>本人の権限で動く:</strong> AI ボットは頼んだ人のログインと権限で動き、その人にできないことはしません。</li>
    <li><strong>承認の範囲を選べる:</strong> AI ボットが道具を使う確かめを求めたとき、1 回だけ・この会話の間・常に、から選べます（場合によっては、選べるものが減ります）。常に許可した道具は設定の「常設の承認」に並び、いつでも取り消せます。</li>
    <li><strong>自社で動かせる:</strong> 自分たちのクラウドやサーバで動かせます。使う AI のモデルは、管理者が選べます。</li>
    <li><strong>マルチテナント対応:</strong> 1 つの AMATE で、いくつもの会社を受け持てます。会社ごとのデータはデータベースの段で分け、頼んだ会社の行だけを返す決まりを付けてあります。</li>
    <li><strong>監査の記録:</strong> いつ・誰が・何をしたかを記録し、あとから辿れます。</li>
    <li><strong>日本語の画面:</strong> 利用者の画面・管理の画面・サインインの画面・エラーの文が日本語です。日本語の入力で、変換を決める Enter で誤って送りません。</li>
    <li><strong>パスキーでのサインイン:</strong> パスワードを使わず、指紋や顔で入ります。サインインは <a href="https://docs.amate.ai/idp/">rust-idp</a> が受け持ち、Web と iPhone・Mac のアプリが同じ入口を通ります。</li>
    <li><strong>安全の直し:</strong> 元の QM の安全の弱い所を見つけ、QM の作り手に非公開で報告しました。その直しを入れてあります。</li>
    <li><strong>要件の台帳:</strong> AMATE が守る約束と 7 つの一覧（物×処理×権限・画面・設定項目・外部システム・外部の物×処理・データモデル・手順）をデータとして持ち、約束ごとに試験で確かめています。</li>
  </ul>
  <p>AMATE は、チームの一人ひとりに専用の AI を付けるためのオープンソース <a href="https://labs.ycombinator.com/qm/">QM</a> を元にしています。QM について詳しくは <a href="https://labs.ycombinator.com/qm/">QM の公式サイト</a>を見てください。</p>
</section>

<section class="rh-section" aria-labelledby="family">
  <h2 id="family">AMATE の仲間</h2>
  <div class="rh-grid rh-grid--2">
    <article class="rh-card">
      <h3>iPhone と Mac のアプリ</h3>
      <p>AMATE の AI に、iPhone と Mac から頼むための窓口です。Mac では、いま使っているアプリから離れずに頼めます。</p>
      <p class="rh-src"><a href="https://docs.amate.ai/apple/ja/">アプリの文書</a></p>
    </article>
    <article class="rh-card">
      <h3>サインイン（rust-idp）</h3>
      <p>パスキーでログインするための仕組みです。AMATE とアプリのサインインは、ここを通ります。</p>
      <p class="rh-src"><a href="https://docs.amate.ai/idp/">rust-idp の文書</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="documents">
  <h2 id="documents">文書</h2>
  <div class="rh-grid rh-grid--3">
    <article class="rh-card">
      <h3>AMATE の文書</h3>
      <p>概要と構成、用語、安全の方針、貢献のしかた、謝辞。</p>
      <p class="rh-src"><a href="amate-docs/">AMATE の文書</a></p>
    </article>
    <article class="rh-card">
      <h3>要件</h3>
      <p>AMATE が何をどう扱うかを、7 つの一覧（物×処理×権限・画面・設定項目・外部システム・外部の物×処理・データモデル・手順）と、要件・要件詳細にまとめています。</p>
      <p class="rh-src"><a href="../requirements/">要件 7 覧</a> · <a href="amate/requirements/">要件</a> · <a href="amate/details/">要件詳細</a></p>
    </article>
    <article class="rh-card">
      <h3>エンジンの文書（上流 QM から）</h3>
      <p>AMATE の元にした QM の文書です。ほとんどは上流から来たままにしています（英語）。</p>
      <p class="rh-src"><a href="engine-docs/">エンジンの文書</a> · <a href="get-started/">試し方</a></p>
    </article>
  </div>
</section>

<section class="rh-section" aria-labelledby="status">
  <h2 id="status">状態</h2>
  <p>この repository は、履歴を含まない公開のための書き出しです。私たちが上流に報告した安全の問題の直しを含みます。</p>
  <p>AMATE は上流のプロジェクトとは独立に作っており、上流と提携しておらず、上流の推薦も受けていません。QM は上流のプロジェクトの名前で、ここではコードの出どころを示すためだけに使っています。</p>
</section>

<section class="rh-section" aria-labelledby="license">
  <h2 id="license">ライセンスと無保証</h2>
  <p>MIT。AMATE は QM のソース（著作権は QM の貢献者）を含み、変更の著作権は RISA Inc. にあります。このソースは現状のまま提供し、動作・安全性・特定の目的への適合を一切保証しません。安全の問題を見つけたときは、公開の issue でなく <a href="https://github.com/son-risa/amate/blob/main/SECURITY.md">SECURITY.md</a> の窓口へ知らせてください。</p>
  <p class="rh-actions"><a class="rh-button" href="license/">ライセンスと無保証</a></p>
</section>
