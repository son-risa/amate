# 要件の木 —— **生成物。手で書かない**

正本は `.vicara/ledger/` の `requirements.json`・`promises.json`・`tests.json`。
直すときは JSON を直し、`node deploy/layers/amate/requirements.ts --write` を走らせる。
要件の置き場は 3 つ。業務の木（`home` の無い要件）、升（`home` が `grids.json` の升の番号。横に掛かる決まりで、`parent` はその決まりが掛かる業務の節）、層の決まり（`home` が `layer`。開発の決まりで、層の門が持つ）。

## この木が覆う範囲

コードの区分（`src/` と `plugins/` の直下の dir と file、と `cli/src`）74 のうち、要件が 1 つでも掛かっているのは 74、1 つも無いのは 0。
要件が掛かっている区分でも、その区分の働きをすべて書いたわけではない。木に無い働きは、守られているかどうかをこの木からは言えない。

要件の無い区分: なし

業務の木の親要件（章）15 のうち、約束が 1 つでもあるのは 15。

- L1 REQ-42 AI と会話する: 区分 15、約束 153（上流 66、AMATE 87）
- L2 REQ-44 定期実行ときっかけ: 区分 5、約束 17（上流 13、AMATE 4）
- L3 REQ-45 受信箱（届いた仕事を AI が片付ける）: 区分 2、約束 23（上流 5、AMATE 18）
- L4 REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）: 区分 1、約束 6（上流 6、AMATE 0）
- L5 REQ-48 記憶と検索: 区分 2、約束 49（上流 42、AMATE 7）
- L6 REQ-43 作業場と道具（サンドボックス・ファイル）: 区分 10、約束 53（上流 19、AMATE 34）
- L7 REQ-17 外部サービスと鍵: 区分 3、約束 66（上流 13、AMATE 53）
- L8 REQ-1 メールとカレンダー: 区分 0、約束 31（上流 6、AMATE 25）
- L9 REQ-49 Slack で使う: 区分 5、約束 72（上流 23、AMATE 49）
- L10 REQ-51 サインインと利用者: 区分 7、約束 110（上流 64、AMATE 46）
- L11 REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）: 区分 2、約束 31（上流 14、AMATE 17）
- L14 REQ-27 モデルと費用: 区分 2、約束 16（上流 5、AMATE 11）
- L15 REQ-53 管理画面と組織の設定: 区分 3、約束 42（上流 19、AMATE 23）
- L16 REQ-156 運用（起動・監視・エラーと監査の記録）: 区分 17、約束 126（上流 69、AMATE 57）
- L17 REQ-157 画面と API（web-ui・admin・外から使う口）: 区分 0、約束 35（上流 13、AMATE 22）

## 要件

- **REQ-1 メールとカレンダー**（上流）
  - 面: `web-ui-view:calendar`
  - PRM-19 メールのトークン（Gmail、Outlook）は持ち主以外には渡らない。組織全体のトークンは無く、持ち主の個人の会話にだけ渡る（AMATE）—— 変異 1 本、升 GRD-2・GRD-5
    - 検査 TST-17 `test/connectors.test.ts`
    - 検査 TST-312 `test/connectors.test.ts` `operator token fallback: a mail host keeps a person's own token and never hands out a host-wide one`
  - PRM-20 メールのトークンは、持ち主が話す Open の会話も含め、共有の会話には出ない（AMATE）—— 変異 1 本、升 GRD-1・GRD-2・GRD-5
    - 検査 TST-18 `test/sharing-context-e2e.test.ts`
    - 検査 TST-315 `test/sharing-context-e2e.test.ts` `Open speaker keychain uses a disposable computer, follows the speaker, and never grants the room`
    - 検査 TST-1887 `test/sharing-context-e2e.test.ts` `one Google connection stores its mail-capable token on every Google host, so none of them reaches a shared conversation, even an Open one, while the person's DM gets each`
  - PRM-21 ユーザーごとの MCP サーバーは、メールのトークンを送らない（AMATE）—— 変異 4 本、升 GRD-5
    - 検査 TST-19 `test/mcp-connectors.test.ts`
    - 検査 TST-314 `test/mcp-connectors.test.ts` `a per-user MCP server never sends anyone's mail token`
    - 検査 TST-1263 `test/oauth.test.ts` `a mail host such as graph.microsoft.com is recognised however it is spelled`
    - 検査 TST-1265 `test/oauth.test.ts` `only a lowercase host name such as graph.microsoft.com is canonical`
  - PRM-63 人のメールのトークンはコンピューターに届かない。メールブローカーは、持ち主のためにだけ、読むこと・下書きを書くこと・下書きを送ることを通し、呼び出しをすべて記録し、部屋に許したメールコネクタはその部屋に渡さない（AMATE）—— 変異 16 本、升 GRD-1・GRD-2・GRD-4・GRD-5・GRD-6
    - 検査 TST-326 `test/mail-broker.test.ts`
    - 検査 TST-327 `test/mail-broker.test.ts` `the mail broker reads mail and writes drafts with the owner's token`
    - 検査 TST-328 `test/mail-broker.test.ts` `the mail broker refuses to send anything but a draft`
    - 検査 TST-329 `test/mail-broker.test.ts` `the mail broker changes a draft only after Graph says it is a draft`
    - 検査 TST-330 `test/mail-broker.test.ts` `the mail broker only serves the owner's own mail session`
    - 検査 TST-331 `test/sharing-context-e2e.test.ts` `a person's own Outlook reaches the computer as a mail broker session, never as the token`
    - 検査 TST-332 `test/mail-broker.test.ts` `the mail broker lets a draft carry only its subject, text and recipients`
    - 検査 TST-333 `test/mail-broker.test.ts` `the mail broker sends the body it checked and drops the query on a write`
    - 検査 TST-1259 `test/mail-broker.test.ts` `the mail broker sends a message only after Graph says it is a draft`
    - 検査 TST-1260 `test/sharing-context-e2e.test.ts` `a mail connector granted to a room never reaches the room's computer, not even as a mail broker session, while another connector granted the same way does`
    - 検査 TST-1261 `test/mail-broker.test.ts` `the mail broker sends only on a turn a person is in`
    - 検査 TST-1262 `test/sharing-context-e2e.test.ts` `a person's own Outlook connector is not an own key either`
    - 検査 TST-1264 `test/mail-broker.test.ts` `the mail broker serves a session only while its run holds it`
    - 検査 TST-1266 `test/mail-broker.test.ts` `the mail broker records an upstream refusal or failure as such`
    - 検査 TST-1281 `test/mail-broker.test.ts` `the mail broker passes only the body-format and time-zone preferences`
    - 検査 TST-2764 `test/mail-broker.test.ts` `the mail broker sends only from a conversation turn, so a person's own cron fire cannot send mail`
    - 検査 TST-2768 `test/sharing-context-e2e.test.ts` `a subagent's completion waking the person's DM after their turn ended gets a mail broker session that is not a conversation turn's`
  - PRM-307 エージェントは、メールブローカー経由で人の Outlook の予定表に届く。その人の予定表と共有された予定表を読み、その人自身の予定表に予定を足し、その人が主催する予定を変える（AMATE）—— 変異 3 本
    - 検査 TST-1273 `test/mail-broker-calendar.test.ts` `the mail broker reads the person's calendars, including ones shared with them`
    - 検査 TST-1274 `test/mail-broker-calendar.test.ts` `the mail broker adds an event to the person's own calendar only without attendees`
    - 検査 TST-1275 `test/mail-broker-calendar.test.ts` `the mail broker changes an event only after Graph says it is a one-off the person organises with no attendees`
    - 検査 TST-1277 `test/mail-broker-calendar.test.ts` `Microsoft is asked to read shared calendars, never to write them`
    - 検査 TST-1278 `test/mail-broker-calendar.test.ts`
    - 検査 TST-1279 `test/outlook-mail-skill.test.ts` `outlook-mail lists events in the person's own time zone`
    - 検査 TST-1280 `test/outlook-mail-skill.test.ts` `outlook-mail adds an event with no attendees, and changes only the fields it was given`
  - PRM-312 Outlook の招待への答え（承諾、仮の承諾、辞退）が出るのは、人が自分のセッションで、見た版の受信箱の項目でそれを押したときだけである。core はこれらの答えへのエージェントの能力を、項目自身の会話からでも断って、その断りを記録し、失敗した答えはすべて、Outlook か core が示した理由つきで失敗として記録する（AMATE、retired）—— 変異 0 本
  - PRM-313 core が招待に答えるのは、押した時点で、項目を読んだ Microsoft アカウントで、人のメールボックスに、同じ 1 回限りの予定についての、同じ会話の会議の依頼で、その人が主催せず、取り消されておらず、答えを求めており、まだ答えていないものがあると Graph が確かめた後だけで、それ以外は何かを送る前に断る（AMATE、retired）—— 変異 0 本
  - PRM-314 Outlook スキルは、答えを求める未回答の依頼だけを招待として並べる。これは本人が主催しない 1 回限りの予定が対象で、メールブローカー経由で、受信トレイのすべてのページを、名指した上限まで読む。予定は、すべてのページを名指した上限まで並べ、頼まれない限り本人が辞退した予定は除く（AMATE）—— 変異 5 本
    - 検査 TST-1316 `test/outlook-mail-skill.test.ts` `outlook-mail's events leave declined events out unless asked, carry the response, and page up to a cap`
    - 検査 TST-1317 `test/outlook-mail-skill.test.ts` `outlook-mail's invitations list only unanswered one-off requests the person does not organise`
    - 検査 TST-1319 `test/outlook-mail-skill.test.ts`
    - 検査 TST-1329 `test/outlook-mail-skill.test.ts` `outlook-mail's invitations read every page of the Inbox up to a cap that they name, and leave out invitations that ask for no answer`
  - PRM-316 受信箱の項目の押下は、その検査を走らせた元だけが処理する。検査の後に項目が別の元に引き取られた場合、core は押下を変更ありとして断り、何も送らず、エージェントに何も渡さない（AMATE）—— 変異 1 本、升 GRD-7
    - 検査 TST-1296 `test/loop-item-routes.test.ts`
    - 検査 TST-1322 `test/loop-item-routes.test.ts` `a press is acted on only by the source it was checked against, so an item adopted midway sends nothing`
  - PRM-319 Outlook の招待を受けるループだけが、同期の task に招待の手順を持ち、その手順は、人が Outlook で答えたか予定が取り消されたとき、招待の項目を閉じる（AMATE、retired）—— 変異 0 本
  - PRM-320 招待の項目への、主催者あての人のメモは、見た版のどの下書きとも同じく項目に保存されるので、再読み込みしても残る（AMATE、retired）—— 変異 0 本
  - PRM-321 Microsoft をつないだ人のために core が作る招待のループは、受信箱で読む人の言語の名前を、予定表のページとは別の独自の語の下に示し、人が選んだ名前は書かれたままにする（AMATE、retired）—— 変異 0 本
  - PRM-322 エージェントが提案したものと別の招待への答えを人が押し、メモを書き換えていないとき、答えはエージェントのメモなしで出て、人が書いたメモは、押した答えのどれにも付いて出る（AMATE、retired）—— 変異 0 本
  - PRM-359 エージェントは、人の Outlook の予定表にメールブローカー経由でだけ届き、その人自身の予定表への予定の追加は参加者なしの場合に限り、変えるのは、参加者のいない、その人が主催する 1 回限りの予定だけなので、招待・招待への返事・削除・他人の予定表への書き込みは出ていかない（AMATE）—— 変異 13 本、升 GRD-1
    - 検査 TST-1274 `test/mail-broker-calendar.test.ts` `the mail broker adds an event to the person's own calendar only without attendees`
    - 検査 TST-1275 `test/mail-broker-calendar.test.ts` `the mail broker changes an event only after Graph says it is a one-off the person organises with no attendees`
    - 検査 TST-1276 `test/mail-broker-calendar.test.ts` `the mail broker refuses deleting, cancelling, answering or forwarding an event and writing anyone else's calendar`
    - 検査 TST-1277 `test/mail-broker-calendar.test.ts` `Microsoft is asked to read shared calendars, never to write them`
    - 検査 TST-1278 `test/mail-broker-calendar.test.ts`
    - 検査 TST-1280 `test/outlook-mail-skill.test.ts` `outlook-mail adds an event with no attendees, and changes only the fields it was given`
    - 検査 TST-1282 `test/mail-broker-calendar.test.ts` `the mail broker changes only an event on the person's own default calendar`
    - 検査 TST-1291 `test/mail-broker-calendar.test.ts` `the mail broker treats an event check it cannot read as a failure`
  - PRM-1398 GET /v1/web/meeting-agenda は、本人の Google カレンダーのこの先の予定を返す。Google がつながっていなければ not_connected、Google が誤りを返せば unavailable と空の予定、代理中は 404 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3121 `test/meeting-routes.test.ts`
    - 検査 TST-3489 `test/meeting-routes.test.ts` `the agenda route answers a person's coming events, and says when Google is not connected or fails`
  - PRM-2116 alice と bob は画面から、それぞれ自分がつないだ Gmail で送ったメールの一覧を受け取り、そのアカウントの番地も分かり、受け取ったメールは一覧に入らず、送ったメールを本文つきで開ける。alice が受け取ったメールをそこで開こうとすると 404 になる。受信箱が使えるようになっていない carol は、一覧も 1 通も 403 feature_disabled になる（AMATE）—— 変異 7 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4716 `test/outside-entrances.test.ts` `a person reads the mail they sent from their own connected Gmail, and no mail they received`
  - PRM-2118 alice は画面から、自分の Google カレンダーにある、いまの会議と、数分のうちに始まる次の会議を受け取り、この先の会議の一覧も受け取り、一覧には、ほかに誰もいない予定は入らない。Google をつないでいない bob には、alice の会議は出ず、カレンダーがつながっていないと伝わる。alice として見ている管理者と、会議が使えるようになっていない carol は、どちらも 404 meetings_disabled になる（AMATE）—— 変異 10 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4718 `test/outside-entrances.test.ts` `the meeting reminders come from the signed-in person's own calendar, and never open for an administrator viewing as them`
  - **REQ-2 Gmail**（上流）
    - 面: `outbound-host:gmail.googleapis.com`、`outbound-host:mail.google.com`
    - PRM-58 `GET /v1/connectors/gmail/sent` と `GET /v1/connectors/gmail/sent/:messageId` が共有する送信済みメールの処理は、ポータルの操作者がおらず問い合わせが principalId=someone-else を名指す求めには 403 を返してコネクタのトークンを求めず、サインインした操作者 signed-in-user には signed-in-user のトークンを求める（上流）—— 変異 2 本、升 GRD-1・GRD-2・GRD-5
      - 検査 TST-46 `test/gmail-sent-route.test.ts` `sent mail requires portal identity and ignores a forged principal query`
  - **REQ-3 Outlook**（AMATE）
    - 面: `loop-source:outlook`、`outbound-host:graph.microsoft.com`
    - PRM-1298 出所が outlook の受信箱の項目は Outlook の取り込み元に渡り、その取り込み元は Microsoft Graph（graph.microsoft.com）に届き、項目にできる操作は send の 1 つである（AMATE）—— 変異 3 本
      - 検査 TST-3360 `test/outlook-inbox-source.test.ts` `an Outlook item is recognised by its source and reaches mail through Microsoft Graph`
      - 検査 TST-3375 `test/outlook-inbox-source.test.ts`
  - **REQ-4 Gmail のメールを探して読む**（上流）
    - PRM-2010 gmail.py の search は、Gmail が挙げたメールを、Gmail の順のまま、1 通 1 行で、件名と抜き書きを付けて出す。メールは 20 通までずつまとめて読み、Gmail が 429 で断った物は、同じ巡で頼んだメールが 1 通でも読めていれば、もう一度頼む（上流）—— 変異 4 本
      - 検査 TST-4587 `test/gmail-mime.test.ts` `search fetches listed messages in batches and retries rate-limited ones`
    - PRM-2011 gmail.py の read に --full を付けると、指したメールの差出人・宛先・件名・本文（プレーンテキスト）を出す（AMATE）—— 変異 2 本
      - 検査 TST-4588 `test/gmail-mime.test.ts` `read --full prints who wrote a message, to whom, its subject and its text`
      - 検査 TST-4589 `test/gmail-mime.test.ts`
  - **REQ-5 Gmail の返信を下書きし、本人が承認したものだけを送る**（上流）
    - PRM-55 承認して保留した下書きが、そのまま送られる（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-43 `test/loop-source-send.test.ts` `the held proposal is what goes out when the action carries no draft`
    - PRM-56 宛先の無い Gmail の項目は送らない（上流）—— 変異 1 本、升 GRD-2・GRD-5
      - 検査 TST-44 `test/loop-source-send.test.ts` `a gmail item with no recipient anywhere refuses to send`
    - PRM-57 返信は元の会話につながる（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-45 `test/loop-source-send.test.ts` `gmail send posts base64url raw with the thread id`
  - **REQ-6 Gmail の受信箱を取り込み、外で返信したものは閉じる**（上流）
    - 面: `loop-source:gmail`、`route:GET /v1/loops/inbox`
    - PRM-59 受信箱の外で返信した Gmail の項目は閉じる（上流）—— 変異 2 本、升 GRD-2・GRD-5
      - 検査 TST-47 `test/inbox-pass.test.ts` `Gmail threads mark SENT messages as the owner's, drop drafts, decode bodies and compute reply recipients`
      - 検査 TST-2693 `test/inbox-pass.test.ts` `a conversation the owner answered in the source lands in Handled as replied and reopens only on a new ask`
  - **REQ-7 Outlook を組織のディレクトリに委任の OAuth でつなぐ**（AMATE）
    - 面: `oauth:microsoft`
    - PRM-18 Microsoft の同意とトークン更新は、app が登録されているディレクトリに向かう（AMATE）—— 変異 3 本、升 GRD-6
      - 検査 TST-16 `test/oauth.test.ts`
      - 検査 TST-309 `test/oauth.test.ts` `microsoft consent, exchange and refresh go to the directory the app is registered in`
      - 検査 TST-310 `test/oauth.test.ts` `microsoft without the directory ID refuses instead of sending consent to a placeholder`
      - 検査 TST-313 `test/oauth.test.ts` `microsoft refuses a multi-tenant alias`
  - **REQ-8 Outlook のメールを探して読む**（AMATE）
    - PRM-23 Outlook スキルは、接続したユーザーのメールをメールブローカー経由で読み、読むことでは何も書かない（AMATE）—— 変異 1 本、升 GRD-1・GRD-4・GRD-5・GRD-6
      - 検査 TST-21 `test/outlook-mail-skill.test.ts`
      - 検査 TST-311 `test/outlook-mail-skill.test.ts` `outlook-mail lists unread inbox mail through the mail broker and only reads`
      - 検査 TST-325 `test/outlook-mail-skill.test.ts` `outlook-mail sends only a draft`
      - 検査 TST-1267 `test/outlook-mail-skill.test.ts` `outlook-mail's inbox lists read and unread mail alike`
    - PRM-310 送信済みのタブは、Microsoft がつながっているときは Outlook の送信済みアイテムを出し、そのフォルダーにあるメッセージだけを出す。Gmail と Outlook の両方をつないだ人には切り替えが付き、最後に送ったほうで開く。どちらもつないでいない人には Gmail か Outlook をつなぐよう伝える（AMATE）—— 変異 7 本
      - 検査 TST-1297 `test/outlook-sent.test.ts` `Outlook sent mail reads only the Sent Items folder, newest first, and pages by offset`
      - 検査 TST-1298 `test/outlook-sent.test.ts` `Outlook sent mail stops paging at the last page and refuses a cursor it did not issue`
      - 検査 TST-1299 `test/outlook-sent.test.ts` `an Outlook message outside Sent Items is not shown as sent mail`
      - 検査 TST-1300 `test/outlook-sent.test.ts` `an Outlook sent message carries its sender, recipients, text body and attachment names`
      - 検査 TST-1301 `test/outlook-sent.test.ts` `an Outlook refusal does not leak the upstream body`
      - 検査 TST-1302 `test/outlook-sent.test.ts` `Outlook sent mail reads the Microsoft connection, and says so when it is missing`
      - 検査 TST-1303 `test/outlook-sent.test.ts` `an Outlook read failure is reported as Outlook, and a forged cursor is a bad request`
      - 検査 TST-1305 `plugins/web-ui/test/sent-mail.test.ts` `sent view switches between Gmail and Outlook and opens Outlook mail through its own path`
      - 検査 TST-1306 `test/browser-relay-moves.test.ts` `sent mail reaches Outlook only through its own path, and an unknown provider has no path`
      - 検査 TST-1307 `test/outlook-sent.test.ts`
      - 検査 TST-1309 `test/outlook-sent.test.ts` `an Outlook message is not shown as sent when Graph names no folder for it or for Sent Items`
      - 検査 TST-3093 `plugins/web-ui/test/sent-mail.test.ts` `sent view asks to connect Gmail or Outlook when neither is connected`
    - PRM-360 送信済みのタブが出す Outlook の送信済みアイテムは、サインインした人自身のものであり、その読み取りが失敗したときは、提供元と Graph のエラーコードつきで記録する（AMATE）—— 変異 1 本、升 GRD-1・GRD-6
      - 検査 TST-1302 `test/outlook-sent.test.ts` `Outlook sent mail reads the Microsoft connection, and says so when it is missing`
      - 検査 TST-1303 `test/outlook-sent.test.ts` `an Outlook read failure is reported as Outlook, and a forged cursor is a bad request`
      - 検査 TST-1307 `test/outlook-sent.test.ts`
    - PRM-2117 alice と bob は画面から、それぞれ自分がつないだ Outlook で送ったメールの一覧を受け取り、そのアカウントの番地も分かり、受け取ったメールは一覧に入らず、送ったメールを本文つきで開ける。alice が受け取ったメールをそこで開こうとすると 404 になる。受信箱が使えるようになっていない carol は、一覧も 1 通も 403 feature_disabled になる（AMATE）—— 変異 7 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4717 `test/outside-entrances.test.ts` `a person reads the mail they sent from their own connected Outlook, and no mail they received`
  - **REQ-9 Outlook の返信を下書きし、送るのは本人が Outlook で押す**（AMATE）
    - PRM-61 Outlook スキルは、すでにある下書きだけを、そのままの姿で送る。下書きを書いても送らず、補助とメールブローカーはそれ以外を送ることを断る（AMATE）—— 変異 6 本、升 GRD-1・GRD-4・GRD-5
      - 検査 TST-21 `test/outlook-mail-skill.test.ts`
      - 検査 TST-322 `test/outlook-mail-skill.test.ts` `outlook-mail writes a new draft as plain text and hands back its link, never sending it`
      - 検査 TST-323 `test/outlook-mail-skill.test.ts` `outlook-mail writes a reply draft through createReply`
      - 検査 TST-325 `test/outlook-mail-skill.test.ts` `outlook-mail sends only a draft`
      - 検査 TST-328 `test/mail-broker.test.ts` `the mail broker refuses to send anything but a draft`
      - 検査 TST-1258 `test/outlook-mail-skill.test.ts` `outlook-mail sends nothing but its own drafts`
      - 検査 TST-1259 `test/mail-broker.test.ts` `the mail broker sends a message only after Graph says it is a draft`
      - 検査 TST-1261 `test/mail-broker.test.ts` `the mail broker sends only on a turn a person is in`
      - 検査 TST-1266 `test/mail-broker.test.ts` `the mail broker records an upstream refusal or failure as such`
    - PRM-62 Outlook スキルは、下書きであるメッセージだけを書き換える（AMATE）—— 変異 3 本、升 GRD-1・GRD-4・GRD-5
      - 検査 TST-21 `test/outlook-mail-skill.test.ts`
      - 検査 TST-324 `test/outlook-mail-skill.test.ts` `outlook-mail rewrites a draft, and refuses a message that is not a draft`
      - 検査 TST-329 `test/mail-broker.test.ts` `the mail broker changes a draft only after Graph says it is a draft`
      - 検査 TST-333 `test/mail-broker.test.ts` `the mail broker sends the body it checked and drops the query on a write`
  - **REQ-10 Outlook の受信箱を取り込む**（AMATE）
    - PRM-1299 Microsoft の鍵がつながった人の Outlook の項目（試した会話 conv-1・待っているメッセージ m1・下書き `Yes, by Friday.`）を send すると、m1 がその会話にあると Graph で確かめてから、m1 への返信の下書きを作って送り、返信の本文は下書きの文だけ、宛先は項目の宛先（ada@example.com）にし、返信の下書きを作る呼び出しと送る呼び出しは、鍵の置き場が返した鍵（試した tok）を使う（AMATE）—— 変異 5 本
      - 検査 TST-3361 `test/outlook-inbox-source.test.ts` `send replies to the waiting message in its own words only, as the connected person`
      - 検査 TST-3374 `test/outlook-inbox-source.test.ts` `send refuses a message to reply to that is not in the item's conversation, so no other mail gets quoted`
      - 検査 TST-3375 `test/outlook-inbox-source.test.ts`
    - PRM-1300 受信箱は、Microsoft の鍵がつながっていない人（試した ada）には Gmail と Slack の受信箱のループだけを作り、つながった人には加えて取り込み元 outlook の Outlook の受信箱のループ（inbox:outlook）を作る（AMATE）—— 変異 1 本
      - 検査 TST-3362 `test/outlook-inbox-source.test.ts` `the inbox makes an Outlook loop only for a person whose Microsoft account is connected`
      - 検査 TST-3375 `test/outlook-inbox-source.test.ts`
    - PRM-1523 Outlook のメールは、相手が最後に書いた間は「返事待ち」で残り、本人が Outlook で返すと「返した」として片づく。古い形で残っている分も、次の見回りで読まれて判定が付く（AMATE）—— 変異 2 本
      - 検査 TST-3752 `test/outlook-verdict.test.ts`
      - 検査 TST-3753 `test/outlook-verdict.test.ts` `an Outlook mail waits on the owner while someone else spoke last, and closes as replied once the owner answers in Outlook`
      - 検査 TST-3754 `test/outlook-verdict.test.ts` `an Outlook conversation opened from sent mail reads its default mailbox and does not close as replied on the owner's own message`
      - 検査 TST-3755 `test/outlook-verdict.test.ts` `Outlook items already in the ledger in the old shape are read on the next pass and get a verdict, with their own mailbox`
    - PRM-1524 Outlook のメールを読めなかったときは「失敗」になり、「消えた」とは扱わない。会話が空のときだけ「消えた」になる（AMATE）—— 変異 2 本
      - 検査 TST-3752 `test/outlook-verdict.test.ts`
      - 検査 TST-3756 `test/outlook-verdict.test.ts` `a Graph 404 while reading an Outlook conversation is a failed read, not a gone conversation; an empty conversation is gone`
    - PRM-1525 Outlook の会議の招待は受信箱に入らない。会議への返事や中止の知らせは、ふつうのメールと同じに扱う（AMATE）—— 変異 2 本
      - 検査 TST-3752 `test/outlook-verdict.test.ts`
      - 検査 TST-3753 `test/outlook-verdict.test.ts` `an Outlook mail waits on the owner while someone else spoke last, and closes as replied once the owner answers in Outlook`
      - 検査 TST-3757 `test/outlook-verdict.test.ts` `an Outlook invitation stays out of the inbox, while a reply to a meeting and a cancellation notice are judged like mail`
  - **REQ-11 Outlook のフォルダ分けと仕分けのルール**（AMATE、planned）
  - **REQ-12 Outlook のカレンダーを読み、予定を入れて直す**（AMATE）
  - **REQ-184 Outlook の送信済みを読み、そこから開いた会話で返事を送る**（AMATE）
- **REQ-17 外部サービスと鍵**（上流）
  - 区分: `src/connectors`、`src/credentials`、`src/mcp`
  - 面: `route:POST /v1/connectors/oauth/consent/mint`、`dependency:@composio/core`、`oauth:dropbox`、`oauth:github`、`oauth:google`、`oauth:linear`、`oauth:notion`、`oauth:slack`、`oauth:x`、`outbound-host:api.dropboxapi.com`、`outbound-host:api.linear.app`、`outbound-host:api.notion.com`、`outbound-host:api.x.com`、`outbound-host:app.composio.dev`、`outbound-host:backend.composio.dev`、`outbound-host:connect.composio.dev`、`outbound-host:console.cloud.google.com`、`outbound-host:developer.x.com`、`outbound-host:entra.microsoft.com`、`outbound-host:github.com`、`outbound-host:linear.app`、`outbound-host:login.microsoftonline.com`、`outbound-host:logos.composio.dev`、`outbound-host:oauth2.googleapis.com`、`outbound-host:www.dropbox.com`、`outbound-host:www.googleapis.com`、`outbound-host:www.notion.so`、`outbound-host:x.com`、`route:GET /v1/connectors/catalog`、`plugin-route:portal GET /connect/redeem/:`、`route:DELETE /v1/admin/mcp-servers/:id`、`route:GET /v1/admin/mcp-servers`、`route:GET /v1/connectors/oauth/consent/redeem/:linkId`、`route:PUT /v1/admin/mcp-servers/:id`、`sweeper:Composio consent returns`、`admin-view:connections`
  - PRM-317 core は、メールや予定表の id を Google または Microsoft の URL に入れるのは、その id が 1 つの資源を指すときだけにする。. や .. の id は、提供元に尋ねる前に断る（AMATE）—— 変異 4 本、升 GRD-10
    - 検査 TST-1323 `test/provider-request-safety.test.ts`
    - 検査 TST-1324 `test/provider-request-safety.test.ts` `a stored id that is a dot segment never reaches a provider, because the URL would resolve to another resource`
    - 検査 TST-1325 `test/provider-request-safety.test.ts` `a reply draft id from Graph that is a dot segment stops the send before the draft is filled`
    - 検査 TST-1327 `test/provider-request-safety.test.ts` `a message id from Gmail that is a dot segment is skipped, so the list and the push read only the messages they name`
  - PRM-318 core が Google と Microsoft に出すメール呼び出しはリダイレクトを辿らず、core が確かめる、または送る先は、求めた資源のままである（AMATE）—— 変異 1 本、升 GRD-10
    - 検査 TST-1323 `test/provider-request-safety.test.ts`
    - 検査 TST-1326 `test/provider-request-safety.test.ts` `every mail call refuses to follow a redirect, so what is checked is what was asked for`
  - PRM-330 受信箱項目の画像プロキシは、Slack の URL から https の Slack の host へのリダイレクトだけを最大 3 回まで辿り、各要求にその人の Slack トークンを付けて送る。ほかのリダイレクトは、行き先の host に尋ねずに断る（AMATE）—— 変異 6 本、升 GRD-5・GRD-10
    - 検査 TST-1296 `test/loop-item-routes.test.ts`
    - 検査 TST-1370 `test/loop-item-routes.test.ts` `the item image proxy refuses to follow a redirect from a URL that is not Slack's, so the agent's URL cannot hop to another host`
    - 検査 TST-1391 `test/loop-item-routes.test.ts` `the item image proxy follows Slack's redirect to another Slack host and sends the person's token on every request`
    - 検査 TST-1392 `test/loop-item-routes.test.ts` `the item image proxy refuses a Slack redirect that leaves Slack or drops to http, and never asks the next host`
    - 検査 TST-1393 `test/loop-item-routes.test.ts` `the item image proxy stops following Slack's redirects after three`
  - PRM-332 人の Slack 接続は、Slack のファイルの url_private の裏の画像を読むのに要る files:read を Slack に求める（AMATE）—— 変異 1 本、升 GRD-5
    - 検査 TST-16 `test/oauth.test.ts`
    - 検査 TST-1394 `test/oauth.test.ts` `Slack consent requests files:read so the inbox can show the images on a person's Slack messages`
  - PRM-1177 POST /v1/keychain/credentials/:id/writer は、持ち主の能力トークンで holder と until を渡すと、書き手のいない鍵には 200 を返し、別の holder が until の前に持っている間は 409 を返す。ほかの人（試した U2）の能力トークンには 404 を返す（AMATE）—— 変異 3 本
    - 検査 TST-2267 `test/keychain.test.ts`
    - 検査 TST-3172 `test/keychain.test.ts` `a credential's writer lease admits one holder until it is released or ends`
  - PRM-1178 書き手の until が過ぎた後は、POST /v1/keychain/credentials/:id/writer は別の holder に 200 を返し、書き手を取ったことを keychain.writer.claim として持ち主の名で監査の記録に残す（AMATE）—— 変異 2 本
    - 検査 TST-2267 `test/keychain.test.ts`
    - 検査 TST-3172 `test/keychain.test.ts` `a credential's writer lease admits one holder until it is released or ends`
  - PRM-1179 DELETE /v1/keychain/credentials/:id/writer は、持ち主の能力トークンで、書き手の until の前に書き手でない holder には 409 を返し、書き手の holder には 200 を返して書き手を外し、別の holder が取れるようにする。外したことは keychain.writer.release として持ち主の名で監査の記録に残す（AMATE）—— 変異 3 本
    - 検査 TST-2267 `test/keychain.test.ts`
    - 検査 TST-3172 `test/keychain.test.ts` `a credential's writer lease admits one holder until it is released or ends`
  - PRM-1180 POST /v1/keychain/grants/:id/revoke は、Bot が始めた仕事の能力トークンには 403 と authority_required を返し、なりすまし中のブラウザの求めには 403 を返す（AMATE）—— 変異 2 本
    - 検査 TST-3174 `test/oauth-consent-bridge.test.ts` `removing a connection, a saved login or a persona needs a person's authority, and deleting a persona waits on a sign-off card`
    - 検査 TST-3175 `test/web-ui-keychain.test.ts` `a signed-in person adds, lists and removes only their own keychain entries from the browser`
    - 検査 TST-3182 `test/oauth-consent-bridge.test.ts`
  - PRM-1181 POST /v1/keychain/grants/:id/revoke は、人が始めた仕事の持ち主の能力トークンで、持ち主が承認した続けて使える許しの id を渡すと 200 を返し、サインインした人のブラウザから別名の POST /api/keychain/grants/:id/revoke に無い許しの id を渡すと 404 を返す（AMATE）—— 変異 2 本
    - 検査 TST-3173 `test/keychain-ask.test.ts` `personal scheduled request waits for approval, resumes its original thread, and respects standing grants`
    - 検査 TST-3175 `test/web-ui-keychain.test.ts` `a signed-in person adds, lists and removes only their own keychain entries from the browser`
    - 検査 TST-3181 `test/keychain-ask.test.ts`
  - PRM-1378 本人の能力トークンでの GET /v1/keychain/grants は、本人が出した付与と、そのトークンの会話へ貸された付与を並べ、ほかの人がよそへ貸した付与は出さない（AMATE）—— 変異 3 本
    - 検査 TST-3461 `test/web-route-answers.test.ts` `a grant list holds the asker's own grants and those lent to this conversation, and nobody else's`
    - 検査 TST-3534 `test/web-route-answers.test.ts`
  - PRM-1392 管理者が共有のサービスの鍵を直すとき、読み込んだ版なら 200、古い版なら 409 を返す。2 人を名指すと組織全体への共有がその 2 人に替わり、読み込んだ版で消すと鍵が無くなる（AMATE）—— 変異 3 本
    - 検査 TST-3176 `test/service-credential-route.test.ts`
    - 検査 TST-3480 `test/service-credential-route.test.ts` `admin credential edits reject a stale loaded revision`
    - 検査 TST-3481 `test/service-credential-route.test.ts` `re-sharing reconciles the ACL allow-list (org-wide → specific people → delete)`
  - PRM-1402 GOOGLE_WORKSPACE_DOMAIN を example.com にすると、会社の Google アカウントをつなぐときその domain を Google に求め、id_token がその domain を名指すアカウントを受け、そうでないアカウントを断る（AMATE）—— 変異 3 本
    - 検査 TST-16 `test/oauth.test.ts`
    - 検査 TST-3493 `test/oauth.test.ts` `the env resolver pins the Google hosted-domain for the company account-type`
    - 検査 TST-3494 `test/oauth.test.ts` `google company-slot exchange verifies the id_token hosted domain server-side`
  - PRM-1476 Google と Linear のサインインのリンクは、GOOGLE_OAUTH_CLIENT_ID と LINEAR_OAUTH_CLIENT_ID の client id を載せ、その設定が無ければ、設定の名前を書いたエラーで断る（AMATE）—— 変異 3 本
    - 検査 TST-3597 `deploy/layers/amate/test/setting-entry-values.test.ts` `Google and Linear sign-in links carry the client id of their own setting, and are refused by its name without one`
    - 検査 TST-3607 `deploy/layers/amate/test/setting-entry-values.test.ts`
  - **REQ-18 OAuth アプリの登録（管理画面）**（上流）
    - 面: `admin-view:connectors`
    - PRM-22 管理者は OAuth app を登録するとき、カタログのどの提供元でも選べる（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-20 `plugins/web-ui/test/admin/connector-provider-select.test.ts`
      - 検査 TST-316 `plugins/web-ui/test/admin/connector-provider-select.test.ts` `Connector editor lists every catalog provider and switches the guide when another is chosen`
  - **REQ-50 鍵と資格情報**（上流）
    - 面: `admin-view:credentials`、`admin-view:keychain`、`route:GET /v1/admin/keychain`、`route:POST /v1/keychain/asks`、`dependency:@aws-sdk/client-secrets-manager`、`dependency:@aws-sdk/client-sts`、`route:POST /v1/keychain/drops/:id`、`plugin-route:portal POST /drop/:`、`identity-header:x-qm-actor`、`route:POST /v1/keychain/approvals/:id`、`route:GET /v1/admin/scopes/:scope/credential-usage`、`web-ui-view:keychain`
    - PRM-306 上流が断った、または失敗したブローカーの呼び出し（401、403、429、500 から 599、または応答なし）は、監査ログと認証情報の利用記録にエラーとして記録し、ok とは決して記録せず、利用記録は上流の状態を保つ（AMATE）—— 変異 3 本、升 GRD-4・GRD-6
      - 検査 TST-1268 `test/broker-upstream-outcome.test.ts` `a broker records an upstream that refused or failed as an error`
      - 検査 TST-1269 `test/broker-upstream-outcome.test.ts` `a broker hands back the upstream's Retry-After, and answers a call that got no answer as unreachable while logging why`
      - 検査 TST-1270 `test/broker-upstream-outcome.test.ts` `the service broker audits an upstream refusal or failure as such, naming the upstream status`
      - 検査 TST-1271 `test/broker-upstream-outcome.test.ts` `the git broker audits an upstream refusal or failure as such, and keeps the upstream status on the usage row`
      - 検査 TST-1272 `test/broker-upstream-outcome.test.ts`
    - PRM-367 1 日の呼び出し数の上限がある認証情報は、JSON ブローカーを通る呼び出しでも git ブローカーを通る呼び出しでも、上限を超えて上流へ中継されることがなく、上限を超えた呼び出しは 429 で断られ、利用記録と監査ログに断りとして記録される（AMATE）—— 変異 1 本
      - 検査 TST-1486 `test/broker-daily-cap-git.test.ts`
      - 検査 TST-1487 `test/broker-daily-cap-git.test.ts` `a credential with a daily cap is not relayed past it through the git broker either`
    - PRM-1101 connectorAccessToken は、次のように返す。保存先と錠を共有する 2 つの keychain が、更新トークン "rt-0" で期限切れとして保存されたトークンを同時に求めると、両方に "at-1" を返す。このとき rotating provider の呼び出しは 1 回、同時の更新は最大 1 本で、保存先には provider の有効な更新トークンが残る。更新そのものが、"refreshed"／"rt-stale" を返す前に setConnectorToken で "reconnected"／"rt-new" を保存すると、"reconnected" を返し、保存先には "rt-new" が残る。期限切れのトークンの更新が "provider unavailable" を投げ、その後、keychain が保存先に次の merge か update をする直前に、同じ保存先の別の keychain が "rotated"／"rt-rotated" を保存すると、null を返す。このとき保存先には "rt-rotated" が残り、connectorTokenStatus の refreshFailedAt は undefined である。更新が "provider unavailable" を投げるときは、U1 の 5 分後に期限が切れるトークンには "still-valid" を返し、その後の U1 の connectorTokenStatus は数値の refreshFailedAt と refreshError "provider unavailable" を返す。U2 の期限切れのトークンには null を返す。withLock が "timeout acquiring advisory lock" を投げるときは、U1 の 5 分後に期限が切れるトークンには "still-valid" を、U2 の期限切れのトークンには null を返す。（上流）—— 変異 12 本
      - 検査 TST-3084 `test/keychain-connector-refresh.test.ts` `processes sharing a store refresh a rotating token once and keep the live refresh token`
      - 検査 TST-3085 `test/keychain-connector-refresh.test.ts` `a reconnect that lands during a refresh is not overwritten by the refreshed token`
      - 検査 TST-3086 `test/keychain-connector-refresh.test.ts` `recording a refresh failure never overwrites a rotation that landed concurrently`
      - 検査 TST-3087 `test/keychain-connector-refresh.test.ts` `a failed refresh inside the margin falls back to the still-valid access token`
      - 検査 TST-3088 `test/keychain-connector-refresh.test.ts` `a refresh that cannot take its lock still serves the unexpired token`
    - PRM-1675 秘密を Vault に置かない配備では、本体は、人の Slack のブラウザのセッションを暗号にしてから保存するので、保存した物からは、どのサイトの物かも、cookie が入っていることも読めない。使っている鍵で開けない物は、保存していないのと同じ扱いにし、エラーは起こさない（上流）—— 変異 2 本
      - 検査 TST-4104 `test/browser-session-store.test.ts` `the blob is encrypted at rest (plaintext never stored)`
      - 検査 TST-4105 `test/browser-session-store.test.ts` `a blob that doesn't decrypt under the current key reads as absent (not a throw)`
    - PRM-1676 配備で足した道具のために本体が受け取る AWS の鍵は、その道具に決めた役割から出て、その人の名前で求めた物で、道具に書いてある動作だけを、どの資源にも許す決まりが付く。動作が 1 つでもいくつでも同じ（上流）—— 変異 4 本
      - 検査 TST-4106 `test/aws-role-broker.test.ts` `credsForActor assumes the role with the user as session name and a policy scoped to the declared actions`
      - 検査 TST-4107 `test/aws-role-broker.test.ts` `a multi-action broker emits an Action array in the session policy`
    - PRM-1677 本体が AWS に鍵を求めるときの名前では、U0EXAMPLE01 のような Slack の id と blair@example.com のようなメールはそのまま、空白と斜線とコロンはハイフンになり、64 文字より後ろは使わない（上流）—— 変異 3 本
      - 検査 TST-4108 `test/aws-role-broker.test.ts` `brokerSessionName keeps Slack ids and emails, sanitizes the rest, truncates to 64`
    - PRM-1678 本体は、道具のために受け取った AWS の鍵を、求めたときの名前ごとに取っておく。期限が近くないあいだは、同じ名前にはそれをもう一度使い、期限が切れたら AWS に求め直す。別の名前の分は、別に求める（上流）—— 変異 3 本
      - 検査 TST-4109 `test/aws-role-broker.test.ts` `credsForActor caches per session name until near expiry, then re-assumes`
    - PRM-1679 AWS の答えにアクセスキーの id だけがあり、秘密の鍵とセッションの印が無いとき、本体は、鍵が揃っていないというエラーを出し、鍵を渡さない（上流）—— 変異 1 本
      - 検査 TST-4110 `test/aws-role-broker.test.ts` `credsForActor throws when STS returns incomplete credentials`
  - **REQ-220 本人の外部サービスの接続（Slack・GitHub・Notion・Linear・X）の OAuth の交換と更新**（上流）
    - PRM-460 人が Slack をつなぐとき、接続は、トップレベルの bot トークン（bot-tok）でなく authed_user の user トークン（user-tok）を保ち、authed ユーザーの scope（users:read、chat:write）を付与済みとして記録し、host slack.com の下に置く。ok が false の Slack の答えは、Slack のエラー（invalid_code）を運ぶエラーであり、トークンのない ok の答えは、使えるトークンがないというエラーである（上流）—— 変異 5 本
      - 検査 TST-1754 `test/oauth.test.ts` `Slack uses oauth.v2.access and keeps the USER token, scopes in user_scope`
      - 検査 TST-1755 `test/oauth.test.ts` `Slack surfaces a provider-side oauth error`
      - 検査 TST-1756 `test/oauth.test.ts` `Slack/Notion reject a degenerate ok-but-no-token response (no empty token persisted)`
    - PRM-461 Notion のトークン交換は、HTTP Basic の authorization ヘッダーと、grant_type authorization_code の JSON 本文を送り、返ったアクセストークン（notion-tok）を保つ。access_token のない答えはそう述べるエラーであり、Notion の接続の更新は、そのトークンは更新されないというエラーで失敗する（上流）—— 変異 4 本
      - 検査 TST-1756 `test/oauth.test.ts` `Slack/Notion reject a degenerate ok-but-no-token response (no empty token persisted)`
      - 検査 TST-1757 `test/oauth.test.ts` `Notion exchanges via HTTP Basic + JSON body and does not refresh`
    - PRM-462 GitHub のトークン交換と更新は JSON の答え（Accept: application/json）を求め、本文にエラーを運ぶ 200 の答えは、GitHub の説明を運ぶエラーになる。GitHub・Linear・X の更新は、答えが返す更新トークン（gh-rt2、rt-new、new-rt）を、保存したものの代わりに保つ。Linear と X の更新は保存した更新トークン（rt-old、old-rt）を送り、X の交換は https://api.x.com/2/oauth2/token に、client id と secret（xid:xsecret）を HTTP Basic ヘッダーで付けて本文に client_secret を入れず POST し、X の更新も本文に client_secret を送らない（上流）—— 変異 6 本
      - 検査 TST-1758 `test/oauth.test.ts` `github refresh asks for JSON and surfaces GitHub's 200-with-error bodies`
      - 検査 TST-1759 `test/oauth.test.ts` `github exchange asks for JSON and surfaces GitHub's 200-with-error bodies`
      - 検査 TST-1760 `test/oauth.test.ts` `Linear refreshes via the standard refresh_token grant`
      - 検査 TST-1761 `test/oauth.test.ts` `X refresh captures the ROTATED refresh token (single-use) — the connection survives past 2h`
      - 検査 TST-1762 `test/oauth.test.ts` `X exchange uses HTTP Basic client auth, sends the PKCE verifier, keeps secret out of the body`
  - **REQ-233 AI が本人の X の接続で画像を上げる（Composio の proxy で X の media upload に送る）**（上流）
    - PRM-475 POST /v1/composio/twitter/media は、ブラウザのセッション、能力のない求め、古い回のリースの能力に、提供元の呼び出しなしで 403 を返す。alice の ACTIVE な twitter 接続 ca_alice と PNG については、その接続で Composio のプロキシを通して api.x.com/2/media/upload に、initialize（media_type image/png、バイト数、media_category tweet_image）、segment_index 0 の append、finalize を送り、メディア id 1001、image/png、バイト数、86400 を伴って 200 を返し、composio.twitter_media.started に続いて composio.twitter_media.completed を監査する。5 MB の画像は、segment 0、1、2 として append される。アカウントの検索だけの後に、アカウントが別の id である、EXPIRED か無効である、gmail の接続である、検索の間に回が終わったときは、403 を返す。endpoint や user_id を足す本文は 400、GIF は 415 を、提供元の呼び出しなしで返す。initialize の後に回が終わると、append せずに 403 inactive_run を返す。X の 403 は、providerStatus 403、詳細 Missing media.write、X をつなぎ直す旨のメッセージを伴って 502 を返し、started に続いて composio.twitter_media.failed を監査し、詳細が Composio の鍵を名指す X の 400 は、providerStatus 400 とその鍵を除いた詳細を伴って 502 を返す（AMATE）—— 変異 29 本
      - 検査 TST-1819 `test/composio-twitter-media.test.ts` `uploads an image through the caller's own X connection and returns only the media id`
      - 検査 TST-1820 `test/composio-twitter-media.test.ts` `images larger than one proxy request are appended in ordered segments`
      - 検査 TST-1821 `test/composio-twitter-media.test.ts` `other owners, inactive or disabled accounts and non-X connections are refused before uploading`
      - 検査 TST-1822 `test/composio-twitter-media.test.ts` `the agent cannot choose the endpoint, identity or media type, and only real images are sent`
      - 検査 TST-1823 `test/composio-twitter-media.test.ts` `uploads need the current run's agent capability`
      - 検査 TST-1824 `test/composio-twitter-media.test.ts` `ending the run during account lookup prevents the upload`
      - 検査 TST-1825 `test/composio-twitter-media.test.ts` `an X refusal stops the upload and points the agent at reconnecting`
      - 検査 TST-1826 `test/composio-twitter-media.test.ts` `ending the run partway through stops sending segments`
      - 検査 TST-1827 `test/composio-twitter-media.test.ts` `provider details are masked before they reach the agent`
      - 検査 TST-2767 `test/composio-twitter-media.test.ts`
    - PRM-2051 動いている回の札を付けて頼むと、alice の AI は、alice 本人の X の接続で画像を X に上げて、その画像の id を受け取れ、上げたことが alice の名で監査の記録に残る。bob の X の接続か alice の Gmail の接続を頼むと 403 connection_not_authorized、画像でない中身は 415 unsupported_media になり、この 3 つでは X に何も送られず、始まりの記録も残らない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4636 `test/app-connection-entrances.test.ts` `an AI uploads a picture to X only through its own person's X connection`
  - **REQ-234 Composio の鍵は本人の 1 つか付与のある組織の 1 つだけを使い、接続の一覧は本人の ACTIVE なものだけを返す**（上流）
    - PRM-476 alice が ?user_ids=bob で呼ぶ GET /v1/composio/connections は、状態 ACTIVE で alice の Composio のユーザー id について Composio に尋ね、返った 4 つのアカウント（alice の ACTIVE な ca_gmail、bob のもの、INITIATED のもの、無効のもの）のうち ca_gmail だけを一覧する。個人の Composio の鍵がないとき、toolkits の呼び出しは、会社の鍵に付与がないか無効のとき、提供元の呼び出しなしで 403 を返し、付与され有効な会社の鍵があれば x-api-key company-key を送る。個人の Composio の鍵が 2 つあるときは、会社の鍵があっても、提供元の呼び出しなしで 409 を返す。エージェントの能力は、ownerConnections が未設定のとき、配備を運ぶとき、bot の行為者のとき、channel:general のとき、提供元の呼び出しなしで connections に 403 を得る。回の対象が alice と bob であるチャンネル C1 の起動された回では、alice だけが付与を持つ間は connections は 403 を返し、組織が持つようになると 200 を返す（AMATE）—— 変異 10 本
      - 検査 TST-1828 `test/composio-route.test.ts` `connections return only this actor's active accounts and strip credentials`
      - 検査 TST-1829 `test/composio-route.test.ts` `company credentials require an applicable grant and must be enabled`
      - 検査 TST-1830 `test/composio-route.test.ts` `ambiguous personal keys fail closed rather than switching to the company key`
      - 検査 TST-1831 `test/composio-route.test.ts` `capabilities without owner authorization, deployments and closed shared scopes fail before provider calls`
      - 検査 TST-1832 `test/composio-route.test.ts` `shared org connections recheck grants for every audience member`
      - 検査 TST-1877 `test/composio-route.test.ts`
    - PRM-981 GET /v1/composio/identity は、無効にされた人の署名されたポータルの身元に 403 forbidden を返し、?principalId=bob を付けて求める alice には、alice 自身の Composio のユーザー id を userId と userIds の唯一の要素として 200 で返す（AMATE）—— 変異 1 本
      - 検査 TST-2633 `test/person-route-refusals.test.ts` `the Composio identity answers only the signed-in person's own ids and refuses a person no longer active`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-982 GET /v1/composio/tools は、Composio の鍵を持たず組織の鍵も付与されていない bob に、Composio を呼ばず、メッセージ App connections aren’t available for your account yet. Ask your administrator to enable them. つきで 403 composio_unavailable を返し、keychain に Composio の鍵を持つ alice は GMAIL_SEND つきで 200 を得て、Composio は alice の鍵でだけ呼ばれる（AMATE）—— 変異 1 本
      - 検査 TST-2634 `test/person-route-refusals.test.ts` `listing Composio tools refuses a person with no Composio key of their own and never uses another person's key`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-2042 Web の画面の /api の番地に、サインインの印を付けて頼むと、つないだアプリの一覧は、alice にも bob にも、本人の名の Composio の接続のうち使える物だけを返す。Composio の鍵の無い carol は 403 composio_unavailable になり、Composio には何も頼まない（AMATE）—— 変異 3 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4627 `test/app-connection-entrances.test.ts` `a person's list of connected apps holds only their own working connections`
  - **REQ-235 Composio の道具の束の一覧を、使われる順と続きの印のまま、生の欄を除いて返す**（上流）
    - PRM-477 GET /v1/composio/toolkits?cursor=page%2B1 は、sort_by usage、cursor page+1 で Composio に toolkits を尋ね、項目 gmail と github、nextCursor page+2 を伴い、提供元の秘密のフィールド値 do-not-return を含まずに 200 を返す（AMATE）—— 変異 3 本
      - 検査 TST-1833 `test/composio-route.test.ts` `catalog preserves provider usage order, pagination, and strips raw fields`
      - 検査 TST-1878 `test/composio-route.test.ts`
  - **REQ-236 Composio の道具は、本人の ACTIVE な接続で、toolkit の合う道具だけを、COMPOSIO_ の道具を除いて実行し、直前に持ち主を確かめ直す**（上流）
    - PRM-478 POST /v1/composio/execute は、本文が user_id か custom_auth_params を足すとき、または道具 COMPOSIO_MULTI_EXECUTE_TOOL を名指すとき、提供元の呼び出しなしで 400 を返し、gmail の道具 GMAIL_FETCH_EMAILS のアカウントが別の id である、EXPIRED か無効である、github の接続であるときは、POST なしで 403 を返し、道具の検索の間に oidc:alice から alice へのリンクが外されると、2 回の GET の後に 403 connection_not_authorized を返す（AMATE）—— 変異 6 本
      - 検査 TST-1834 `test/composio-route.test.ts` `agent cannot override identity, credentials, proxy parameters or use meta tools`
      - 検査 TST-1835 `test/composio-route.test.ts` `execution rejects other owners, inactive accounts, disabled accounts, and mismatched toolkits`
      - 検査 TST-1836 `test/composio-route.test.ts` `unlinking an account owner during tool lookup prevents provider execution`
      - 検査 TST-1879 `test/composio-route.test.ts`
    - PRM-2049 動いている回の札を付けて頼むと、alice の AI は、alice 本人の接続で、名指した版と引数のアプリの道具を実行でき、始まりと終わりが alice の名で監査の記録に残る。bob の接続を頼むと 403 connection_not_authorized、接続を確かめている間に回が終わると 403 inactive_run になり、どちらも道具は実行されず、始まりの記録も残らない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4634 `test/app-connection-entrances.test.ts` `an AI runs an app's tool only through its own person's connection, while its turn runs`
  - **REQ-237 Composio の認可のリンクは人が始めた回でだけ作り、本人の user_id で、戻り先は https と手元の http だけ、Composio の認可の頁へだけ送る**（上流）
    - PRM-479 alice のブラウザからの、本文に toolkit gmail と user_id と principalId bob を持つ POST /v1/composio/authorize は、gmail だけを有効にし manage_connections を切って、alice の Composio のユーザー id の Composio の tool-router セッションを開き、connect.composio.dev/link/lk_test と app.composio.dev/link/lt_test のリンクを伴って 200 を返す。evil.example、connect.composio.dev.evil.example、user:pass つき、http、connect.composio.dev の /other のリンクには 502 を返す。callbackUrl が javascript:alert(1)、http://evil.example/、https://user:password@example.com/ のときは、提供元の呼び出しなしで 400 を返し、alice の人の権限を持たない能力は 403 を返す（AMATE）—— 変異 6 本
      - 検査 TST-1837 `test/composio-route.test.ts` `authorization binds the session to the authenticated actor, ignoring supplied identity`
      - 検査 TST-1838 `test/composio-route.test.ts` `invalid toolkits and unsafe authorization destinations are rejected`
      - 検査 TST-1839 `test/composio-route.test.ts` `authorization supplies the callback and account binding without accepting unsafe callback schemes`
      - 検査 TST-1840 `test/composio-route.test.ts` `a personal token without a person's authority may execute but cannot initiate consent`
      - 検査 TST-1880 `test/composio-route.test.ts`
    - PRM-2044 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、アプリをつなぐ手続きを、alice 本人の id で Composio に始められる。戻り先は、本人が指した設定の頁に本人の state を付けた番地になり、alice の名で監査の記録に残る。戻り先が別のサイトか /admin なら 400 invalid_return_url になり、Composio には何も頼まない。Composio が別のサイトのリンクを返したら 502 composio_authorization_failed になり、記録も残らない（AMATE）—— 変異 6 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4629 `test/app-connection-entrances.test.ts` `connecting an app starts in the signed-in person's name and comes back only to this site`
  - **REQ-238 Composio の認可の完了は、ブラウザの本人の user_id で complete_auth を呼び、戻り先の記録を一度使ったら消し、失敗も監査に残す**（上流）
    - PRM-480 alice のブラウザからの POST /v1/composio/complete-auth は、callback https://qm.example/s/chat?composioReturn=state での authorize の呼び出しの後、本文に user_id bob があっても、不透明な session_uri と alice の Composio のユーザー id で complete_auth を呼び、その callback URL の returnTo を返し、保存された戻りを残さない。すでに期限切れの保存された戻りには returnTo null を返して削除する。alice にリンクされた oidc:alice でサインインしていれば、alice の Composio のユーザー id を送り、保存された callback URL を返し、保存された戻りを残さない。Composio の 400 や session URI の欠落は 400 を返し、unknown について composio.connect_failed を記録する（AMATE）—— 変異 5 本
      - 検査 TST-1841 `test/composio-route.test.ts` `callback completion is browser-only and preserves the durable return URL`
      - 検査 TST-1842 `test/composio-route.test.ts` `expired callback returns are discarded after successful browser verification`
      - 検査 TST-1843 `test/composio-route.test.ts` `consent and browser verification use the canonical identity when signed in through an alias`
      - 検査 TST-1844 `test/composio-route.test.ts` `connects without a return page are still audited on completion, and failed completions too`
      - 検査 TST-1881 `test/composio-route.test.ts`
    - PRM-2045 Web の画面の /api の番地に、サインインの印を付けて頼むと、Composio からの戻りは、そのブラウザの本人の id で Composio に確かめる。Composio が alice を認めると、alice は始めた会話の頁へ送られ、つないだことが alice の名で監査の記録に残る。Composio が bob を断ると、bob は 400 verification_failed になり、失敗が bob の名で残る。alice になり代わって見ている管理者は 403 browser_identity_required になり、Composio には何も頼まない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4630 `test/app-connection-entrances.test.ts` `only the person who started a connection finishes it, and lands where they started`
  - **REQ-239 Composio の接続を消すのは本人の接続だけで、代理では断り、回が終わっていたら呼ばない**（上流）
    - PRM-481 alice のブラウザからの、彼女の EXPIRED な twitter アカウント ca_mine のための POST /v1/composio/disconnect は、/api/v3.1/connected_accounts/ca_mine に対し、それを GET で読み DELETE で削除し、ca_mine と twitter を伴って 200 を返し、twitter/ca_mine の composio.disconnected を記録する。アカウントが bob のもの、別の id、composio の toolkit のときは、GET だけで 403 を返し、なりすましたセッションは提供元の呼び出しなしで 403 を返し、アカウントの検索の間に回が終わると、その GET だけの後に 403 を返す（AMATE）—— 変異 6 本
      - 検査 TST-1845 `test/composio-route.test.ts` `people can disconnect only their own connections, and an agent's disconnect waits on a sign-off card`
      - 検査 TST-1846 `test/composio-route.test.ts` `disconnecting refuses tokens without a person's authority, impersonation and malformed accounts before provider calls`
      - 検査 TST-1847 `test/composio-route.test.ts` `ending the run during account lookup prevents disconnecting`
      - 検査 TST-1882 `test/composio-route.test.ts`
    - PRM-2043 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は自分の Composio の接続を切れる。接続は Composio で消され、alice の名で監査の記録に残る。bob の接続を頼むと 403 connection_not_authorized、alice になり代わって見ている管理者は 403 になる。alice の回の AI が、その回の札で alice の接続を頼むと 202 approval_required になる。この 3 つではどれも消されず、記録も残らない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4628 `test/app-connection-entrances.test.ts` `a person disconnects their own app at once, and an AI's request waits for a card`
  - **REQ-242 MCP の道具は、注釈と設定から承認の要否を決め、per-user のサーバには呼んだ本人の今の鍵だけを送る**（上流）
    - PRM-484 MCP サーバーの道具は、破壊的で読み取り専用でないと注釈されているとき（read: false、drop: true、plain: false）承認を要り、approval all ではすべてが、approval none ではどれも要らない。ユーザーごとのサーバーでは、道具の一覧はカタログの bearer で取得され、alice と bob の呼び出しは合わせて Bearer alice-token と Bearer bob-token を送り、alice のトークンが更新された後の alice の呼び出しは Bearer rotated-alice を送り、呼び出し元がいないとき、または呼び出し元 mallory がトークンを持たず引数が bob を名指すときは、サーバーに届く前に断られる（上流）—— 変異 5 本
      - 検査 TST-1851 `test/mcp-connectors.test.ts` `destructive annotations mark MCP tools for approval unless the server overrides the policy`
      - 検査 TST-1852 `test/mcp-connectors.test.ts` `per-user calls resolve only the caller's fresh token while discovery uses catalog auth`
  - **REQ-243 MCP の口・その OAuth の発見・OAuth の交換は、既定では私的なネットワークの宛先に問い合わせない**（上流）
    - PRM-486 既定の fetch では、127.0.0.1 のエンドポイントで道具を一覧する MCP クライアントは、プライベートネットワークのアドレスとして失敗し、そのエンドポイントの MCP OAuth の発見は 127.0.0.1 がプライベートネットワークのアドレスだと報告し、公開クライアントのトークン URL が 127.0.0.1 にある OAuth のコード交換は PrivateNetworkAddressError で断られ、エンドポイントは求めを受けない（上流）—— 変異 3 本
      - 検査 TST-1854 `test/public-fetch.test.ts` `MCP clients, OAuth discovery, and OAuth token exchange refuse private network endpoints by default`
  - **REQ-282 本人の Gmail の鍵は、本人の DM で選んだ命令にだけ届き、部屋では選んでも断る**（上流）
    - PRM-628 U1 のライブの DM で、connector:gmail.googleapis.com:default を選ぶコマンドは、その Gmail のトークンの変数に U1 が保存した Gmail のトークン u1-gmail を得て、何も選ばないコマンドはそのような変数を得ず、チャンネル C1 では同じ選択が使えないとして断られる（AMATE）—— 変異 1 本
      - 検査 TST-2069 `test/connector-invariants.test.ts` `F1/F3 — a live DM receives only its requested connector; a channel receives none`
      - 検査 TST-2071 `test/connector-invariants.test.ts`
  - **REQ-295 管理画面で、登録した MCP サーバの一覧を見るのと消すのは管理者だけができ、断られた消す求めはサーバを減らさない**（上流）
    - PRM-665 MCP サーバー crm が登録されているときの GET /v1/admin/mcp-servers は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2145 `test/mcp-admin.test.ts` `a non-admin can neither list nor remove registered MCP servers, and the server stays registered`
      - 検査 TST-2149 `test/mcp-admin.test.ts`
    - PRM-666 登録された MCP サーバー crm の DELETE /v1/admin/mcp-servers/crm は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返し、crm はなお登録された唯一の MCP サーバーである（AMATE）—— 変異 3 本
      - 検査 TST-2145 `test/mcp-admin.test.ts` `a non-admin can neither list nor remove registered MCP servers, and the server stays registered`
      - 検査 TST-2149 `test/mcp-admin.test.ts`
  - **REQ-329 鍵の受け渡しのリンクは、その回で話した人のためにだけ作れ、サインインした持ち主だけが使え、ほかの人に断られてもリンクは持ち主に残る。鍵束の鍵を消せるのは持ち主だけで、ほかの人の消す求めは鍵を見せずに残す**（上流）
    - PRM-744 U_A のチャンネルの回でまだ話していない U_NEVER_SPOKE の onBehalfOf の POST /v1/keychain/drops は、403 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2255 `test/secret-drop.test.ts` `mints onBehalfOf a teammate who steered this turn, binding the link to them`
      - 検査 TST-2264 `test/secret-drop.test.ts`
    - PRM-745 U_A の drop のリンクでの POST /v1/keychain/drops/:id は、U_someone_else か U_thief がサインインしているあいだは 403 を返し、その後 U_A は同じリンクで stripe の鍵を保存できる（AMATE）—— 変異 2 本
      - 検査 TST-2256 `test/secret-drop.test.ts` `a valid token never overrides the owner gate: possession is still not authority`
      - 検査 TST-2257 `test/secret-drop.test.ts` `channel mint → redeem saves the credential AND grants it to the asking conversation`
      - 検査 TST-2264 `test/secret-drop.test.ts`
    - PRM-749 DEL_OWNER の保存した鍵の DELETE /v1/keychain/credentials/:id は、能力トークンのないソース署名つきの呼び出しに 401 を、DEL_OTHER のトークンに 404 を返し、DEL_OWNER の一覧にはその鍵がなお出る（AMATE）—— 変異 3 本
      - 検査 TST-2260 `test/keychain.test.ts` `deleting a credential needs a capability token and never reaches another person's credential`
      - 検査 TST-2267 `test/keychain.test.ts`
    - PRM-987 alice の keychain に鍵が保存されているとき、bob のブラウザのセッションを通した GET /v1/keychain/overview は、資格情報も付与も頼みもなしで 200 を返し、?principalId=alice つきではメッセージ portal identity does not match the requested actor つきで 403 forbidden を返し、alice のブラウザのセッションはその 1 つの資格情報を一覧して、答えにその秘密を含まない（AMATE）—— 変異 1 本
      - 検査 TST-2639 `test/person-route-refusals.test.ts` `the keychain overview in the browser shows each person only their own entries`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
  - **REQ-340 ペルソナに鍵を付ける・外すのは持ち主だけができ、断られた付け外しは付いた鍵を変えない**（上流）
    - PRM-801 U_BOB 自身の保存した鍵を U_ALICE の persona Ada に付ける personas.attachCredential は、Ada への読み取りか書き込みを持つ U_BOB に forbidden を返し、付けた鍵を含む Ada の詳細は元のままである（AMATE、retired）—— 変異 0 本
    - PRM-802 U_ALICE が自分の persona Ada に付けた付与の personas.detachCredential は、書き込みを持つ U_BOB に forbidden を返し、その付与を含む Ada の詳細は元のままである（AMATE、retired）—— 変異 0 本
    - PRM-967 U_BOB 自身の保存した鍵を U_ALICE の persona Ada に付ける POST /v1/personas/:id/credentials は、書き手の U_BOB に 403 forbidden を返し、付けた鍵を含む Ada の詳細を元のままにして persona.credential.attach の監査の行を書かず、U_ALICE が保存した acme の鍵を U_ALICE が付けると 200 を返して Ada は acme を持ち、U_ALICE と Ada を名指す行が 1 つ書かれる（AMATE）—— 変異 1 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2616 `test/personas.test.ts` `over HTTP, a writer's key attached to a persona is refused, changes nothing and writes no audit row`
    - PRM-968 U_ALICE が U_ALICE の persona Ada に付けた acme の鍵の DELETE /v1/personas/:id/credentials/:grantId は、書き手の U_BOB に 403 forbidden を返し、その鍵を含む Ada の詳細を元のままにして persona.credential.detach の監査の行を書かず、U_ALICE の取り外しは 200 を返して Ada は鍵を持たなくなり、U_ALICE と Ada を名指す行が 1 つ書かれる（AMATE）—— 変異 1 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2617 `test/personas.test.ts` `over HTTP, a writer's removal of a persona's key is refused, changes nothing and writes no audit row`
    - PRM-1493 人格に付けた鍵（パスワードのようなもの）は、人格の持ち主と、書きかえを許された人の仕事にだけ渡る。見るだけの人の仕事には渡らない（AMATE）—— 変異 2 本
      - 検査 TST-3638 `test/persona-worn-turn-access.test.ts`
      - 検査 TST-3647 `test/persona-worn-turn-access.test.ts` `a persona's env key never reaches the turn of someone who may only read the persona`
      - 検査 TST-3648 `test/persona-worn-turn-access.test.ts` `a persona's file key never reaches the turn of someone who may only read the persona`
      - 検査 TST-3649 `test/persona-worn-turn-access.test.ts` `a persona's env key still reaches the turns of its owner and writers`
      - 検査 TST-3650 `test/persona-worn-turn-access.test.ts` `a persona's file key still reaches the turns of its owner and writers`
  - **REQ-362 Composio の proxy は、アプリの API の host と道にだけ、そのアプリの接続でだけ求めを送る**（上流）
    - PRM-904 alice の能力で呼ばれた POST /v1/composio/proxy の処理は、https://evil.example/collect、https://www.googleapis.com/oauth2/v2/userinfo、https://gmail.googleapis.com.evil.example/x、http だけの Gmail の URL、ユーザー情報つきの Gmail の URL、ポート 8443 のものに 400 か 403 を返し、どれにも Composio を呼ばない（AMATE）—— 変異 1 本
      - 検査 TST-2507 `test/composio-proxy.test.ts` `only an app's own API hosts are reachable, and only with that app's connection`
      - 検査 TST-2509 `test/composio-proxy.test.ts`
    - PRM-905 alice の能力で呼ばれた POST /v1/composio/proxy の処理は、Gmail の URL に彼女の予定表のアカウント ca_cal を名指すときと、道が /drive/v3/files に上る予定表の URL に彼女の Gmail のアカウント ca_gmail を名指すときに 403 url_not_allowed を返す。その唯一の Composio の呼び出しは、Gmail の URL には https://backend.composio.dev/api/v3.1/connected_accounts/ca_cal に、予定表の URL には https://backend.composio.dev/api/v3.1/connected_accounts/ca_gmail に向かう（AMATE）—— 変異 2 本
      - 検査 TST-2507 `test/composio-proxy.test.ts` `only an app's own API hosts are reachable, and only with that app's connection`
      - 検査 TST-2508 `test/composio-proxy.test.ts` `an explicit account of another app cannot reach this app's API`
      - 検査 TST-2509 `test/composio-proxy.test.ts`
    - PRM-1019 唯一の Gmail 接続 ca_gmail を持つ alice の能力で呼ばれた POST /v1/composio/proxy の処理は、彼女のつないだアカウントを引いている途中で回が終わると 403 を返し、その唯一の Composio の呼び出しはその検索であり、/tools/execute/proxy は決して呼ばれない（AMATE）—— 変異 1 本
      - 検査 TST-2509 `test/composio-proxy.test.ts`
      - 検査 TST-2769 `test/composio-proxy.test.ts` `ending the run during account lookup prevents the raw request`
    - PRM-2050 動いている回の札を付けて頼むと、alice の AI は、alice 本人の接続で Gmail の番地に頼みを送り、Gmail の答えを受け取れ、始まりと終わりが alice の名で監査の記録に残る。bob の接続を頼むと 403 connection_not_authorized、Authorization の見出しを自分で付けると 400 invalid_request、知っているアプリの物でない番地は 403 url_not_allowed になり、この 3 つでは何も送られず、始まりの記録も残らない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4635 `test/app-connection-entrances.test.ts` `an AI reaches an app's own API only through its person's connection, without setting the sign-in itself`
  - **REQ-381 OAuth の戻り口は、別の組織のために作った state の戻りを接続と言わず、提供元とコードを交換せずに 400 の失敗を返す**（上流）
    - PRM-955 alice のブラウザのセッションを通して、code forged と state forged つきの GET /connectors/oauth/google/callback は、x-frame-options SAMEORIGIN と、ブラウザを ../../../?view=keychain&connector=google&status=error に送るページつきで 400 を返す（AMATE、retired）—— 変異 0 本
    - PRM-1271 別の組織（other）のために作った state を、state が名指す本人（U1）のサインインで渡すと、GET /v1/connectors/oauth/google/callback は、別の組織と述べる message 付きの 400 を返し、提供元とコードを交換しない（AMATE）—— 変異 4 本
      - 検査 TST-2071 `test/connector-invariants.test.ts`
      - 検査 TST-3313 `test/connector-invariants.test.ts` `cross-org — the callback rejects state minted for a different org BEFORE exchange`
  - **REQ-419 常設の承認の許しは、本人だけが一覧で見て取り消せ、ほかの人の許しは見えず取り消せない**（上流）
    - PRM-1334 GET /v1/web/approval-grants は、サインインした本人の常設の承認の許しだけを返し（Alice@Example.com で保存された許しは alice@example.com に出る）、ほかの人の許しは返さない（AMATE）—— 変異 1 本
      - 検査 TST-3413 `test/browser-api-aliases.test.ts` `a person lists and revokes only their own standing approvals`
      - 検査 TST-3414 `test/browser-api-aliases.test.ts`
    - PRM-1335 ほかの人の許しの id で DELETE /v1/web/approval-grants/:id を求めると 404 が返り、その許しは消えずに残る（AMATE）—— 変異 1 本
      - 検査 TST-3413 `test/browser-api-aliases.test.ts` `a person lists and revokes only their own standing approvals`
      - 検査 TST-3414 `test/browser-api-aliases.test.ts`
    - PRM-1336 自分の許しの id で DELETE /v1/web/approval-grants/:id を求めると 200 が返り、その許しはもう保存されていない（AMATE）—— 変異 1 本
      - 検査 TST-3413 `test/browser-api-aliases.test.ts` `a person lists and revokes only their own standing approvals`
      - 検査 TST-3414 `test/browser-api-aliases.test.ts`
  - **REQ-425 AI は、会話に今いる人が持ち、その会話でまだ共有されていない資格を、値を見せずに一覧でき、bot が始めた回と外の人のいる回と、会話に居ない人には見せない**（上流）
    - 面: `route:GET /v1/keychain/unshared`
    - PRM-1344 GET /v1/keychain/unshared は、求めた人と会話に今いる人の資格のうち、ここで共有されていないものだけを、持ち主の名前・サービス・handle で、秘密の値とアカウントの名札を出さずに返す。会話を抜けた人の資格は出ず、この会話か、回が動くペルソナに許した資格も出ない（AMATE）—— 変異 2 本
      - 検査 TST-2267 `test/keychain.test.ts`
      - 検査 TST-3426 `test/keychain.test.ts` `GET /v1/keychain/unshared lists current members' unshared credentials, metadata only`
    - PRM-1345 GET /v1/keychain/unshared は、bot が始めた回、相手が社内だけでない回、会話に今いない人に 403 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2267 `test/keychain.test.ts`
      - 検査 TST-3426 `test/keychain.test.ts` `GET /v1/keychain/unshared lists current members' unshared credentials, metadata only`
  - **REQ-428 外のアプリの知らせ（Gmail・Composio）は、署名の合うものだけを受け、合う見張りを起こすだけで、知らせの本文を AI に渡さない**（上流）
    - 面: `route:POST /v1/gmail/push`、`route:POST /v1/composio/push`、`plugin-route:chassis POST /v1/composio/push`、`plugin-route:chassis POST /v1/gmail/push`、`plugin-route:portal POST <INBOX_PUSH.path>`、`plugin-route:portal POST <APP_PUSH.path>`、`env:COMPOSIO_WEBHOOK_SECRET`
    - PRM-1359 POST /v1/composio/push は、署名が違うとき、時刻が古いときに 401 を返す。署名は合っていても、きっかけ・アカウント・利用者のどれかが見張りと合わない知らせには 202 を返し、その見張りを起こさない。合う知らせが同時に 2 本来ると、どちらにも 202 を返し、実行は 1 本だけ起きる。実行の文にはアカウントの id とメッセージの id が入り、知らせの中のメッセージの本文は入らない。（上流）—— 変異 8 本
      - 検査 TST-3435 `test/watchers.test.ts` `a signed app delivery triggers a history batch on the approved account without direct push`
    - PRM-1360 署名の無い POST は、/v1/gmail/push でも /v1/composio/push でも 401 を返す。（上流）—— 変異 2 本
      - 検査 TST-3430 `test/watchers.test.ts` `only the owner can approve a feed, replay is safe and pausing retains its checkpoint`
    - PRM-1361 portal は、外のアプリの知らせを portal のセッション無しで core へ渡す。POST /v1/gmail/push では authorization のヘッダを渡し、cookie は渡さない。POST /v1/composio/push では webhook の署名の 3 つのヘッダを渡し、cookie も authorization も渡さない。GET /v1/gmail/push は 404 を返す。（AMATE）—— 変異 6 本
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-1683 `plugins/portal/test/router.test.ts` `Loop ingress forwards signed events and Google identity without a portal session`
    - PRM-2120 alice のメール箱が変わったという Google の知らせは 202 になり、そのメール箱の見張りの確かめが列に入り、bob のメール箱の見張りの確かめは入らない。その確かめが走ると、alice の見張りに、走った時刻が、最後の知らせの時刻として残る。別の鍵で署名した知らせと、別のサービスアカウントの知らせは 401 unauthorized になり、確かめは列に入らない（AMATE）—— 変異 5 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4720 `test/outside-entrances.test.ts` `a mailbox notice checks only the watch on that mailbox, and only when Google signed it`
- **REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）**（上流）
  - 区分: `plugins/portal`、`src/deploy`
  - 面: `admin-view:apps`、`route:GET /v1/apps/:id/fetch`、`route:POST /v1/apps/:id/archive`、`route:POST /v1/apps/:id/display-name`、`route:POST /v1/apps/:id/name`、`route:POST /v1/apps/:id/restore`、`route:POST /v1/shares/:type/:id`、`dependency:@aws-sdk/client-ecs`、`dependency:socks-proxy-agent`、`identity-header:forwarded`、`identity-header:x-forwarded-for`、`identity-header:x-forwarded-host`、`identity-header:x-forwarded-proto`、`identity-header:x-qm-app-host`、`identity-header:x-qm-client-ip`、`outbound-host:api.machines.dev`、`outbound-host:dashboard.porter.run`、`route:POST /v1/apps`、`route:match proxyAdminApp /v1/admin/apps/ /proxy GET HEAD POST PUT PATCH DELETE`、`route:match proxyApp /d/`、`spawn:git`、`tool-action:apps.publish`、`tool-action:apps.share`、`tool:apps`、`web-ui-view:apps`、`web-ui-view:app`、`route:POST /v1/apps/:id/connectors`、`identity-header:x-qm-render-app-token`、`outbound-host:api.render.com`、`outbound-host:dashboard.render.com`
  - PRM-1030 loadConfig は DEPLOY_APPS_SESSION_SECRET と PUBLIC_WEB_URL https://qm.example.com/ で、公開アプリのサインインの宛先を https://qm.example.com、道を /auth/login にする。DEPLOY_APPS_LOGIN_PATH の /auth/trusted/login は受け、//evil.example は断る。DEPLOY_APPS_LOGIN_URL https://portal.example.com/ は末尾の斜線を除いて宛先になる。どちらの宛先も無い DEPLOY_APPS_SESSION_SECRET と、DEPLOY_APPS_SESSION_SECRET の無い DEPLOY_APPS_LOGIN_URL は断る。PUBLIC_WEB_URL のある PORTAL_SESSION_SECRET は閲覧の秘密になり、宛先が無ければ何も付けず、DEPLOY_APPS_SESSION_SECRET があればそちらが勝つ（上流）—— 変異 10 本
    - 検査 TST-2784 `test/config.test.ts` `the deploy-apps sign-in address defaults to the public web URL`
    - 検査 TST-2785 `test/config.test.ts` `the portal session secret doubles as the deploy-apps viewer secret when a login URL exists`
  - PRM-1058 Fly の公開の係は、token、appPrefix、baseImage、org のどれかが "" のとき、apply と destroy をそれぞれ /FLY_DEPLOY_API_TOKEN not set \(DEPLOY_PROVIDER=fly\)/、/FLY_DEPLOY_APP_PREFIX not set \(DEPLOY_PROVIDER=fly\)/、/FLY_DEPLOY_BASE_IMAGE not set \(DEPLOY_PROVIDER=fly\)/、/FLY_ORG not set \(DEPLOY_PROVIDER=fly\)/ で断る。appPrefix が "Bad_Prefix" か "a" を 27 個並べた文字列のとき、apply を /FLY_DEPLOY_APP_PREFIX must be a lowercase DNS label no longer than 26 characters/ で断る。どの場合も fetch を 1 度も呼ばない。（上流）—— 変異 7 本
    - 検査 TST-2843 `test/fly-deploy-provider.test.ts` `missing fly configuration fails at the point of use with the env var that is missing`
    - 検査 TST-2844 `test/fly-deploy-provider.test.ts` `an invalid app prefix fails before reaching Fly`
  - PRM-1222 署名した portal の身元を求める配備で、アプリを公開した U1 が POST /v1/apps/:id/icon に 1 つの emoji の icon（試した 📌）を渡すと、その icon を付けたアプリを返す。emoji の値が 2 語の icon と icon の無い本文には 400 を返し、保存した icon を変えない。icon null には icon の無いアプリを返す（AMATE）—— 変異 3 本
    - 検査 TST-3245 `test/deploy-rename-display.test.ts` `HTTP: changing the slug or display name returns the writer's app detail`
    - 検査 TST-3246 `test/deploy-rename-display.test.ts`
  - PRM-1249 費用の書き出しの鍵を持たない配備で、GET /v1/apps/export は 404 を返す。鍵を持つ配備では、試した「Bearer とその鍵」でない求め（費用の書き出しと同じ 6 つ）に 401 を返し、それらの求めではアプリの一覧を読まない（AMATE）—— 変異 2 本
    - 検査 TST-3286 `test/spend-export.test.ts` `spend export: absent unless a token is configured`
    - 検査 TST-3287 `test/spend-export.test.ts` `spend export: missing, wrong, admin-identity and source-signed requests are refused before any spend read`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1250 費用の書き出しの鍵を渡すと、GET /v1/apps/export は、principalId が無いと 400 を返す。principalId を渡すと、試したアプリ（どれもその人に読む権限がある）のうちアーカイブしたものを除いて並べ、それぞれの住所から access の引数を外す（AMATE）—— 変異 3 本
    - 検査 TST-3288 `test/spend-export.test.ts` `app export: lists the person's live Apps page apps with their addresses`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1251 費用の書き出しの鍵を渡すと、GET /v1/apps/export は、principalId の人自身の範囲にあるアプリに owned true を付け、その人が作ったが他人の範囲にあるアプリには付けない。書き出すと、その人とアプリの数を書いた監査の行を 1 つ残す（AMATE）—— 変異 2 本
    - 検査 TST-3288 `test/spend-export.test.ts` `app export: lists the person's live Apps page apps with their addresses`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1458 アプリの手形（handle）を持つ会社のアプリの住所は https://<手形>-<アプリ>.<アプリのドメイン>/ になり、手形の無い会社のアプリは、組織の slug があっても、共有の Web の住所になる。DB は、予約された手形と形の悪い手形を断り、正しい手形を保存する（上流）—— 変異 4 本
    - 検査 TST-3573 `test/tenant-settings.test.ts` `links a company's apps as <handle>-<app> on the apps domain from its handle alone, never its org slug`
    - 検査 TST-3574 `test/tenant-settings.test.ts` `refuses a handle that is malformed, reserved or already another company's`
  - PRM-1683 本体が残すアプリの閲覧の記録には、アプリ・版・開いた人・どう入ったか・時刻・頁・通信元のアドレス・ブラウザが入る。頁は 2,048 文字、ブラウザの名は 512 文字で切り、サインインなしの閲覧は、人を空にして残す（上流）—— 変異 3 本
    - 検査 TST-4115 `test/postgres-app-page-views.test.ts` `pg page-view log stores one row per view with clipped request fields`
  - PRM-1684 ある人がいくつかのアプリを最後にいつ開いたかには、アプリごとに、その人の一番新しい閲覧の時刻を答える。ほかの人の閲覧は数えず、その人の閲覧が無いアプリは答えに入れない（上流）—— 変異 2 本
    - 検査 TST-4115 `test/postgres-app-page-views.test.ts` `pg page-view log stores one row per view with clipped request fields`
  - PRM-1685 データベースは、無いアプリの閲覧の記録を断り、閲覧の記録があるアプリの行を消すことも断る（上流）—— 変異 2 本
    - 検査 TST-4115 `test/postgres-app-page-views.test.ts` `pg page-view log stores one row per view with clipped request fields`
  - **REQ-23 来客（組織の外の人で、アプリにだけサインインできる人）の招待とサインイン**（上流）
    - PRM-10 サインインは、予約された名前やポータルの host を app であるかのように戻り先にしない（AMATE）—— 変異 2 本
      - 検査 TST-10 `plugins/portal/test/session.test.ts`
      - 検査 TST-51 `plugins/portal/test/session.test.ts` `sanitizeReturnTo in the sibling layout never sends sign-in to a reserved name`
    - PRM-11 ゲストのブラウザには、生の JSON でなく、その人の言語のページとアカウント切り替えの手段を返す（AMATE）—— 変異 4 本、升 GRD-3
      - 検査 TST-11 `plugins/portal/test/app-only.test.ts`
      - 検査 TST-64 `plugins/portal/test/app-only.test.ts` `a browser opening an ordinary screen with an app-only sign-in gets a page in its language`
      - 検査 TST-72 `plugins/portal/test/app-only.test.ts` `the different-account link asks the identity provider to sign in again`
    - PRM-12 ゲストの招待は 1 日の上限を守り、外への共有が切れているときは 1 通も出ない（AMATE）—— 変異 2 本、升 GRD-1・GRD-2・GRD-6・GRD-9
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-50 `test/share-app.test.ts` `guest invitations sent at once to different people cannot pass the daily cap together`
      - 検査 TST-58 `test/share-app.test.ts` `with external app sharing off, a guest invitation is refused before anything leaves`
      - 検査 TST-59 `test/share-app.test.ts` `with external app sharing off, public links and outside emails are refused while org sharing still works`
  - **REQ-24 アプリをそれ自身のアドレスで出す**（上流）
    - PRM-14 core は、app 自身のアドレスを、それを提供する門が設定されているときだけ示す（AMATE）—— 変異 3 本、升 GRD-9
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-69 `test/share-app.test.ts` `with an apps domain, the app detail carries the app's own address, the same one a browser is redirected to`
    - PRM-15 Web UI は app を app 自身のアドレスで表示し、コピーする（AMATE）—— 変異 1 本
      - 検査 TST-13 `plugins/web-ui/test/app-view.test.ts`
      - 検査 TST-70 `plugins/web-ui/test/app-view.test.ts` `an app with its own domain shows that address; without one it shows the /d/ path`
      - 検査 TST-2692 `plugins/web-ui/test/app-view.test.ts` `an app at its company's handle address shows that address with the handle in front of its name`
    - PRM-2013 公開したアプリ自身のアドレスで、アプリが求めに本文の無い 429 を返すと、同じ本体へすぐ続く求めには retry-after のヘッダを付けた 429 を返し、アプリにはもう一度求めない（上流）—— 変異 3 本
      - 検査 TST-4595 `test/deploy-subdomain-reach.test.ts` `subdomain ingress: an upstream 429 opens a shield that stops re-dialing the throttled app`
  - **REQ-25 共有の知らせ**（上流）
    - PRM-13 共有の通知はメンバーにだけ、組織の言語で届く（AMATE）—— 変異 4 本、升 GRD-1・GRD-3
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-67 `test/share-app.test.ts` `a share notice goes to members only`
      - 検査 TST-74 `test/share-app.test.ts` `the share notice is written in the organization's language`
  - **REQ-26 アプリの箱を動かし続ける**（上流）
    - 面: `route:POST /v1/apps/:id/always-on`、`sweeper:fly-peer-termination`、`sweeper:var:idleSweeper`
    - PRM-16 止まった app のコンテナは再び起動され、使用中の host のポートは飛ばされる（AMATE）—— 変異 2 本、升 GRD-7
      - 検査 TST-14 `test/docker-deploy-provider.test.ts`
      - 検査 TST-52 `test/docker-deploy-provider.test.ts` `a container left stopped by a host restart is reported missing`
      - 検査 TST-53 `test/docker-deploy-provider.test.ts` `a host port another container already holds is skipped`
    - PRM-340 使われていないアプリは、決めた時間を過ぎると止まった状態になり、アドレスも外れるが、箱を自分で眠らせて起こす提供元では動いている状態とアドレスを残し、いつも動かすと決めたアプリは止めず、その箱が無くなっていれば起こし直す（上流）—— 変異 6 本
      - 検査 TST-1424 `test/deploy-reap.test.ts` `unmanaged provider: an idle app is reaped (destroyed, stopped, endpoint cleared)`
      - 検査 TST-1425 `test/deploy-reap.test.ts` `managed provider: reap is a no-op — the platform sleeps/wakes it, endpoint stays valid`
      - 検査 TST-1426 `test/deploy-reap.test.ts` `unmanaged provider: an always-on app is never reaped`
      - 検査 TST-1428 `test/deploy-always-on.test.ts` `maintainApps re-ensures a live endpoint only for running always-on apps`
      - 検査 TST-1430 `test/deploy-always-on.test.ts` `maintainApps relaunches when the platform has torn the app down`
    - PRM-362 いつも動かすと決めたアプリは、片づける直前に決めを確かめ直して止めず、片づけの一覧を取った後に決めを切ったアプリは起こし直さない（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1427 `test/deploy-always-on.test.ts` `reaper re-checks alwaysOn under the deploy lock (no stale-snapshot destroy)`
      - 検査 TST-1429 `test/deploy-always-on.test.ts` `maintainApps skips an app whose flag was turned off after it was claimed`
    - PRM-561 2 つの配備のうち 1 つで rotationDue が true を返す偽の配備提供元で、maintainDeployments は apply を全体で 1 回だけ呼んで 1 を返し、期限の来た配備を動かしたままにして、それだけを park する（上流）—— 変異 2 本
      - 検査 TST-1974 `test/deploy-always-on.test.ts` `maintainApps replaces a due app's machine in the background and parks the replacement`
    - PRM-562 偽の API を使う AWS の配備提供元で、rotationDue は、適用したばかりの本体には false を、その本体が suspend され 7 時間 1 分前に作られたときは true を返す。次の apply は古い本体を終了する前に置き換えを走らせ、その後 rotationDue は false を返し、park は alwaysOn true の配備の機械を RUNNING のままにして、alwaysOn のない同じ配備の機械を suspend する（上流）—— 変異 2 本
      - 検査 TST-1975 `test/aws-deploy-provider.test.ts` `rotation: the replacement body is launched before the old one is terminated, and the old one stays resumable until then`
      - 検査 TST-1976 `test/aws-deploy-provider.test.ts` `park: suspends the app's machine unless it is always-on`
    - PRM-1373 ECS のタスクとして動く本体が、設定された Fly の peer（Fly の私設の網につなぐ口）を使うとき、peer が a と b の所で同時に求めた 2 つのタスクは別々の peer を受け、もう一度求めたタスクには自分の peer が返り、3 つ目のタスクは `confirmed stopped` を含むエラーで断られる。ほかのタスクが持つ peer は、ECS がそのタスクを `STOPPED` と答えるか、止まったことが前に記録されていれば、新しいタスクに渡る。ECS が止まったと答えない持ち主は peer を持ち続け、ECS への問い合わせが失敗する（`AWS unavailable`）と、求めも失敗して持ち主は変わらない。止まったと数えない ECS の答えとして試したのは、`RUNNING` のタスク、別のタスク、タスクなし、`MISSING` の失敗。ECS に尋ねている間に peer が別のタスクに渡っていれば、求めも、止まった記録も、新しい持ち主に触れない（上流）—— 変異 14 本
      - 検査 TST-3449 `test/fly-peer-claims.test.ts` `overlapping tasks get distinct peers and reconnect to their existing claim`
      - 検査 TST-3450 `test/fly-peer-claims.test.ts` `only confirmed stopped tasks relinquish a peer`
      - 検査 TST-3451 `test/fly-peer-claims.test.ts` `persisted termination evidence permits reuse after ECS history disappears`
      - 検査 TST-3452 `test/fly-peer-claims.test.ts` `a stale stopped-task observation cannot replace a newly assigned owner`
      - 検査 TST-3453 `test/fly-peer-claims.test.ts` `ECS termination requires the exact task and STOPPED status without failures`
      - 検査 TST-3454 `test/fly-peer-claims.test.ts` `termination evidence is never copied to a replacement task`
    - PRM-1409 Render での公開が、公開するアプリのサービスを作るとき、作る要求に載せる環境変数は、そのアプリの id を入れた `QM_DEPLOYMENT_ID` だけである。（上流、retired）—— 変異 0 本
    - PRM-1644 Fly の peer（Fly への専用の網の端）は、組織ごとではなく配備の全体で分け合う。止まったと確かめられていない本体が持っている peer は、別の組織の名で動く本体には渡さない（上流）—— 変異 2 本
      - 検査 TST-4059 `test/process-level-stores.test.ts` `never hands one WireGuard peer to core processes running under different tenants`
    - PRM-1860 決めた時間だれも使っていないアプリは、どの組織の物も、そのアプリの組織のために止まり、その組織で、止まった印が付く。いつも動かすと決めたアプリは別。アプリを動かす所が自分で眠らせる場合は、本体は止めない（上流）—— 変異 3 本
      - 検査 TST-4364 `test/tenant-background-sweeps.test.ts` `app keep-warm and idle reaping act on each tenant's apps under that tenant`
  - **REQ-182 アプリを社外の来客に共有すると、招待に IdP の登録リンクを付け、1 日に送れる通数に上限がある**（AMATE）
    - PRM-1326 IdP の招待の口と招待のメールの送り手があり、外への共有が使える配備で、アプリの持ち主 U1 が組織の外の guest@partner.test にアプリを共有すると、IdP にその宛先と <PUBLIC_WEB_URL>/auth/login?returnTo=<アプリの住所> を渡し、その人に IdP の返した登録の URL を載せたメールを 1 通送り、deployment.invite_guest の監査の行を 1 行残す（AMATE）—— 変異 3 本
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-3400 `test/share-app.test.ts` `a guest invitation carries the identity provider's first sign-up link, which comes back through sign-in to the app`
    - PRM-1327 外への共有が使える配備で、直近 1 日に U1 の deployment.invite_guest の監査の行が 20 行あると、アプリの持ち主 U1 が組織の外の人にアプリを共有したとき、400 と too many invitations の文を返し、その人を共有先に加えず、メールを送らない（AMATE）—— 変異 1 本
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-3401 `test/share-app.test.ts` `guest invitations are capped per owner per day, refused before any grant`
  - **REQ-183 アプリの住所を、AMATE の住所の下と、顧客のドメインの下の 2 つの形で置ける**（AMATE）
    - PRM-419 apps domain を設定しているとき、その下で運用者が予約した名前の host は、設定がどんな大文字小文字で書いていても 404 を返し、core の app の門には届かない（AMATE）—— 変異 1 本
      - 検査 TST-1686 `plugins/portal/test/apps-sibling-layout.test.ts`
      - 検査 TST-1687 `plugins/portal/test/apps-sibling-layout.test.ts` `a reserved name answers 404 and never reaches core, whatever its case in the setting`
  - **REQ-202 アプリを消す**（AMATE、planned）
  - **REQ-286 アプリの巻き戻しと再配備は、アプリを直せる人だけができ、頼んだ人の名で行う**（上流）
    - PRM-634 U1 が管理でき U2 が管理できない配備 dep-1 について、ポータルの身元 U2 からの、version 1 つきのソース署名つき POST /v1/deployments/dep-1/rollback は {error: forbidden} で 403 を返し、U1 からの version "1" つきのものは error bad_request で 400 を返し、U1 からの配備 nope のものは 404 を返し、どれも何も巻き戻さない。U1 からの version 1 つきのものは {ok: true} で 200 を返し、dep-1 を U1 として version 1 に巻き戻す（AMATE）—— 変異 2 本
      - 検査 TST-2085 `test/source-routes-fake-app.test.ts` `refuses rollback and redeploy from someone who cannot manage the deployment`
      - 検査 TST-2086 `test/source-routes-fake-app.test.ts` `refuses a rollback whose version is not a number`
      - 検査 TST-2087 `test/source-routes-fake-app.test.ts` `rolls back and redeploys for a manager and names them as the actor`
      - 検査 TST-2088 `test/source-routes-fake-app.test.ts` `answers 404 for a deployment that does not exist`
      - 検査 TST-2089 `test/source-routes-fake-app.test.ts`
    - PRM-635 U1 が管理でき U2 が管理できない配備 dep-1 について、ポータルの身元 U2 からの、entrypoint とファイルつきのソース署名つき POST /v1/deployments/dep-1/redeploy は {error: forbidden} で 403 を返し、U1 からの配備 nope のものは 404 を返し、どちらも何も再配備しない。U1 からのものは 200 を返し、その本文に行為者 U1 を足して dep-1 を再配備する（AMATE）—— 変異 2 本
      - 検査 TST-2085 `test/source-routes-fake-app.test.ts` `refuses rollback and redeploy from someone who cannot manage the deployment`
      - 検査 TST-2087 `test/source-routes-fake-app.test.ts` `rolls back and redeploys for a manager and names them as the actor`
      - 検査 TST-2088 `test/source-routes-fake-app.test.ts` `answers 404 for a deployment that does not exist`
      - 検査 TST-2089 `test/source-routes-fake-app.test.ts`
  - **REQ-351 アプリを埋め込めるサイトを変えられるのは、そのアプリを扱える人だけで、断られた変更は埋め込み先を変えない**（上流）
    - PRM-851 https://tools.example.com を名指す POST /v1/deployments/:id/embed-ancestors は、U1 の app を所有せず共有も持たない U3 の有効な能力に 403 forbidden を返し、app は埋め込みの一覧を持たない。U1 の能力での同じ呼び出しは 200 を返し、app の埋め込みの一覧は https://tools.example.com になる（AMATE）—— 変異 2 本
      - 検査 TST-2410 `test/deploy-createdin-manage.test.ts` `someone who cannot manage an app cannot change who may embed it, and the app keeps its embed list`
      - 検査 TST-2411 `test/deploy-createdin-manage.test.ts`
  - **REQ-397 左の列に留めたアプリを並べ替える**（上流）
    - 面: `route:PUT /v1/app-pins`
- **REQ-27 モデルと費用**（上流）
  - 区分: `src/model`、`src/ratelimit`
  - 面: `admin-view:models`、`admin-view:spend`、`custom-protocol:anthropic`、`custom-protocol:openai`、`custom-protocol:openai-responses`、`dependency:@anthropic-ai/tokenizer`、`dependency:@earendil-works/pi-ai`、`dependency:@earendil-works/pi-coding-agent`、`identity-header:x-api-key`、`model-provider:anthropic`、`model-provider:openai`、`model-provider:openrouter`、`outbound-host:api.anthropic.com`、`outbound-host:api.openai.com`、`outbound-host:auth.openai.com`、`outbound-host:claude.ai`、`outbound-host:console.anthropic.com`、`outbound-host:openrouter.ai`、`outbound-host:platform.claude.com`、`outbound-host:platform.openai.com`、`route:DELETE /v1/admin/custom-providers/:provider`、`route:DELETE /v1/admin/model-providers/:provider`、`route:DELETE /v1/admin/model-providers/:provider/saved`、`route:DELETE /v1/admin/model-registry/:model`、`route:GET /v1/admin/custom-providers`、`route:GET /v1/admin/model-providers`、`route:GET /v1/admin/model-registry`、`route:GET /v1/admin/spend`、`route:POST /v1/admin/model-registry/:model/enable`、`route:POST /v1/admin/model-registry/lookup`、`route:POST /v1/browser-model/chat/completions`、`route:PUT /v1/admin/custom-providers/:provider`、`route:PUT /v1/admin/model-providers/:provider`、`route:PUT /v1/admin/model-registry/:model`、`sweeper:spend-refresh`、`tool-action:runtime.set`、`tool:runtime`、`web-ui-view:settings`、`route:GET /v1/sandbox-model/v1/models`、`route:POST /v1/sandbox-model/v1/chat/completions`、`route:POST /v1/sandbox-model/v1/messages`、`route:POST /v1/sandbox-model/v1/responses`、`route:POST /v1/sandbox-model/v1/embeddings`、`admin-view:my-spend`、`route:GET /v1/spend`
  - PRM-1246 費用の書き出しの鍵を持たない配備で、GET /v1/spend/export は 404 を返す。鍵を持つ配備では、試した「Bearer とその鍵」でない求め（無し・違う鍵・Bearer の無い鍵・source の署名の鍵・x-admin-actor の見出し・source の署名）に 401 を返し、それらの求めでは監査の行を残さない（AMATE）—— 変異 4 本
    - 検査 TST-3286 `test/spend-export.test.ts` `spend export: absent unless a token is configured`
    - 検査 TST-3287 `test/spend-export.test.ts` `spend export: missing, wrong, admin-identity and source-signed requests are refused before any spend read`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1247 費用の書き出しの鍵を渡すと、GET /v1/spend/export は、試した期間のうち、エポックのミリ秒で渡したもの・to が from より後でないもの・94 日にわたるものに 400 を返し、ちょうど 93 日の期間には 200 を返す（AMATE）—— 変異 4 本
    - 検査 TST-3291 `test/spend-export.test.ts` `spend export: the window is whole UTC days, ordered and at most 93 days`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1248 費用の書き出しの鍵を渡すと、GET /v1/spend/export は、rows で、1 つのチャンネルの会話と Webhook の費用を別の行に分け、1 人の同じ日・同じモデルでの会話 2 回を calls 2 の 1 行にまとめる。crons には、費用のついた定期実行の題・持ち主・予定・enabled を、その仕事の文を除いて並べる。書き出すと、期間と行の数を書いた spend.export の監査の行を 1 つ残す（AMATE）—— 変異 5 本
    - 検査 TST-3289 `test/spend-export.test.ts` `spend export: rows keep the ledger grain with canonical people, sources and the org scope, in code-point order`
    - 検査 TST-3290 `test/spend-export.test.ts` `spend export: lists each billed cron's title, owner and schedule without its task`
    - 検査 TST-3292 `test/spend-export.test.ts`
  - PRM-1478 会社の Claude のサインインがキーチェーンにあるとき、会社の Claude のモデルへの呼び出しは、その中の CLAUDE_CODE_OAUTH_TOKEN を使い、無ければ ANTHROPIC_AUTH_TOKEN を使い、どちらも無ければ Anthropic の鍵を持たない（AMATE）—— 変異 3 本
    - 検査 TST-3600 `test/company-claude-login.test.ts` `company Claude calls use CLAUDE_CODE_OAUTH_TOKEN of the saved login, ANTHROPIC_AUTH_TOKEN without it, and no key without either`
    - 検査 TST-3608 `test/company-claude-login.test.ts`
  - PRM-1534 自分の費用の画面は、自分の個人の分と、自分に見える共有の場の分だけを数える。人の一覧と期間ごとの内訳に名が出るのは自分だけ。ほかの人が作った定期の仕事は、自分に見える共有の場で費用がかかったなら費用つきで並び、持ち主の個人の場でかかったなら出ない。自分の行は管理画面の自分の行と同じ数になり、読むと監査の行が 1 つ残る。共有の部屋で AI が読むとその部屋の分だけになる。93 日を超える期間、知らない区切り、人の指定なしは断る。費用の集計は、人の分とそれ以外の分を足すと組織の合計に一致し、CSV では、式のように始まる名をただの文字にする（上流）—— 変異 3 本
    - 検査 TST-3794 `test/self-spend.test.ts` `self spend: your personal scope plus the shared scopes you can see, nothing else`
    - 検査 TST-3795 `test/self-spend.test.ts` `self spend: your crons are split from the crons others made that you can see`
    - 検査 TST-3796 `test/self-spend.test.ts` `self spend: a linked sign-in's personal spend is yours`
    - 検査 TST-3797 `test/self-spend.test.ts` `self spend: rejects a window over 93 days, an unknown bucket and a missing principal`
    - 検査 TST-3798 `test/self-spend.test.ts` `self spend: capability token binds actor, defaults window, scopes shared rooms, blocks bots`
    - 検査 TST-3799 `test/spend-summary.test.ts` `summarizeSpend: people plus non-person scopes conserve the org totals`
    - 検査 TST-3800 `test/spend-summary.test.ts` `summarizeSpend: background holds every non-live source, split by where it came from`
    - 検査 TST-3801 `test/spend-summary.test.ts` `summarizeSpend: cache hit ratio comes from the shared helper and is null without cache data`
    - 検査 TST-3802 `test/spend-summary.test.ts` `summarizeSpend: zero-dollar calls keep their tokens instead of disappearing`
    - 検査 TST-3803 `test/spend-summary.test.ts` `summarizeSpend: the series is sparse, UTC-keyed, and restricted to [from, to)`
    - 検査 TST-3804 `test/spend-summary.test.ts` `summarizeSpend: week buckets collapse to the Monday that starts them`
    - 検査 TST-3805 `test/spend-summary.test.ts` `spendCsv: one row per entity, people first, matching the report's numbers`
    - 検査 TST-3806 `test/spend-summary.test.ts` `spendCsv: hostile display names are RFC 4180 quoted and de-fanged`
    - 検査 TST-3807 `test/spend-summary.test.ts` `summarizeSpend: models conserve org totals and category totals across scopes and days`
    - 検査 TST-3808 `test/spend-summary.test.ts` `summarizeSpend: model ties sort by identifier with unknown last, independent of input order`
    - 検査 TST-3809 `test/spend-summary.test.ts` `spendCsv: model export retains totals, unknown models, and safe escaping`
    - 検査 TST-3810 `test/spend-summary.test.ts` `summarizeSpend: day model series conserves each point and window model totals`
    - 検査 TST-3811 `test/spend-summary.test.ts` `summarizeSpend: week model series conserves each point and window model totals`
    - 検査 TST-3812 `test/spend-summary.test.ts` `summarizeSpend: day person series merges a user's sign-ins and conserves shared spend`
    - 検査 TST-3813 `test/spend-summary.test.ts` `summarizeSpend: week person series merges a user's sign-ins and conserves shared spend`
    - 検査 TST-3814 `test/spend-summary.test.ts` `spendExportRows keeps the ledger grain, merging a user's sign-ins into one person per day, source and model`
    - 検査 TST-3815 `test/spend-summary.test.ts` `summarizeSpend: crons group each cron's spend under the scope it ran in, and deleted crons keep theirs`
    - 検査 TST-3816 `test/spend-summary.test.ts` `spendCsv: cron export names each cron by id, title, owner and spend scope, and de-fangs titles`
    - 検査 TST-3817 `test/spend-summary.test.ts` `spendExportRows keeps two crons in the same scope, day and model apart`
  - PRM-1982 本体が定期実行を「たまに動く物」と数えるのは、1 度だけの物と、その回から始まる 7 日間に、決めた時刻が 7 回までしか来ない物。間隔でくり返す物は、たまに動く物に数えない（上流、retired）—— 変異 0 本
  - PRM-1983 組織の AI アカウントで動き、判定規則がモデルを選ばないとき、モデルを選んでいない、たまに動く定期実行は、組織が会話のために決めたモデルと考える深さを使い、高速モードは切る。定期実行のための設定と、持ち主が自分の会話のために選んだ物は使わない（上流、retired）—— 変異 0 本
  - PRM-1984 組織の AI アカウントで動き、判定規則がモデルを選ばないとき、たまに動く物に当たらず、モデルも選んでいない定期実行は、組織が定期実行のための設定を決めていればそれを使い、持ち主が自分の会話のために選んだ物は使わない（上流、retired）—— 変異 0 本
  - PRM-1985 組織の AI アカウントで動き、判定規則がモデルを選ばないとき、定期実行そのものに選んだ、動かせるモデルと考える深さは、たまに動く物でもそうでない物でも、組織の設定より先に使われる（上流、retired）—— 変異 0 本
  - PRM-1986 組織の AI アカウントで動き、判定規則も仕事を決めた側もモデルを選んでいないとき、ループの回は、たまにしか動かなくても、定期実行のための設定に従い、定期実行が仕事を渡した先の AI は、渡した先の AI のための設定に従う（上流、retired）—— 変異 0 本
  - PRM-1987 組織の AI アカウントで動き、判定規則がモデルを選ばないとき、会話でモデルを名指ししない便には、その会話で使ってきたモデルが答える。ただし、使い始めたときの設定がそのままで、本体がそのモデルを知っている間に限る。本体が知らないモデルなら設定の物を使う。便で名指ししたモデルは、そのどちらよりも先に使われる（上流、retired）—— 変異 0 本
  - PRM-2141 管理者は、会社のモデルの費用を、モデルの提供元と費用を払う所で分けて見られる。提供元と払う所の記録が無い呼び出しは、別の行に出る。管理者でない人は断られる（AMATE）—— 変異 4 本
    - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
    - 検査 TST-4752 `test/people-and-connection-entrances.test.ts` `an admin sees the company's model spend split by provider and by who paid, and a non-admin does not`
  - **REQ-149 管理者は、OpenAI の Chat Completions と同じ形の口を持つ、OpenAI 以外の提供元（Gemini など）を足して使える**（AMATE）
    - PRM-344 管理者が OpenAI Chat Completions プロトコルで足した提供元のモデルには、その求めにも pi 実行時のモデル一覧にも store フィールドを送らず、組み込みの OpenAI 提供元と OpenAI Responses プロトコルで足した提供元には、引き続き store false を送る（AMATE）—— 変異 3 本
      - 検査 TST-1453 `test/custom-provider-store-field.test.ts` `an OpenAI-compatible custom provider is not sent store, while OpenAI and Responses requests still send store false`
      - 検査 TST-1454 `test/custom-provider-store-field.test.ts` `only the OpenAI-compatible protocol drops store, in both custom model mappings`
      - 検査 TST-1455 `test/custom-provider-store-field.test.ts`
  - **REQ-165 管理者は、Google の Gemini API の口を持つ提供元を足して、道具を使う会話にも使える**（AMATE）
    - 面: `custom-protocol:google`、`identity-header:x-goog-api-key`
    - PRM-407 管理者が Google プロトコルで足した提供元は、その鍵を x-goog-api-key ヘッダーで bearer なしに、エンドポイントのモデル一覧に対して確かめ、エンドポイントがその鍵を断れば保存しない。そのモデルは、解決されたモデルでも pi 実行時のモデル一覧でも pi-ai の Google Generative AI API に解決され、pi 実行時を通して、返信、道具で止まる道具呼び出し、道具の結果の後の答えを運び、呼び出しの思考の署名を送り返す。そのモデルでのブラウザ推論は、構造化した結果を Google の道具設定で強制する（AMATE）—— 変異 4 本
      - 検査 TST-1616 `test/custom-provider-google.test.ts` `a google-protocol custom provider validates with x-goog-api-key and serves a turn and a tool round trip`
      - 検査 TST-1617 `test/custom-provider-google.test.ts` `browser inference on a google-protocol custom model forces the structured result through toolConfig`
      - 検査 TST-1618 `test/custom-provider-google.test.ts`
      - 検査 TST-1619 `test/custom-provider-google.test.ts` `a google-protocol custom provider with no models lists generateContent models across pages into the model choices`
      - 検査 TST-1627 `test/custom-provider-google.test.ts` `a google listing that repeats a page token, never ends, or names bad entries is bounded and skips those entries`
      - 検査 TST-1628 `test/custom-provider-google.test.ts` `a google listing that fails for a reason other than the key is refused as a bad request, not a bad key`
    - PRM-408 管理者が Google プロトコルで足した、モデルなしで、削除されていない提供元のために鍵が入力または保存されている提供元には、エンドポイントのモデルを与える。route は、エンドポイントのモデル一覧のすべてのページを、x-goog-api-key ヘッダーで bearer なしに読み、内容を生成できるモデルだけを残し、各 id を models/ の接頭辞なしの name から取り、表示名・トークン上限・思考の旗をその横に置き、組み込みのモデルまたはほかの提供元も使う id は、自身の custom/<provider>/<id> の名の下に残し、空・重複・前後に空白のある id、パイプや改行を含む id は飛ばし、パイプや改行を含む表示名は除き、編集が鍵を送らないときは保存した鍵を再利用し、オブジェクトでない項目は飛ばし、エンドポイントが 401 か 403、または詳細が理由に API_KEY_INVALID を挙げる 400 で答えたときだけ、モデルを一覧するときでもモデルを与えた提供元の鍵だけを確かめるときでも、提供元を不正な鍵として断り、その断りにエンドポイントの状態と本文を名指す。エンドポイントがほかのエラー（ほかの 400 を含む）で答えるか、鍵を別の所へ飛ばすか、届かないか、一覧の場合は読める一覧を返さないときは、不正な鍵でなく不正な求めとして断り、その断りに原因を名指す。提供元の確認が断る基底 URL（空の query や fragment で終わるものを含む）は、どの提供元のどのプロトコルでも、鍵を読むか送る前に断る。一覧が 20 ページを超えて続くときは、繰り返すページトークンや、トークンを持ち続ける空のページと同じく、不正な鍵でなく終わらない一覧として断り、内容を生成できるモデルを持たない一覧と、内容を生成できるモデルの id がすべて許されない一覧は、不正な求めとしてそれを述べて断る。一覧に出たモデルは、pi のハーネスのモデルの選択肢に現れる。鍵の確認を切ったときは、route は一覧のためにエンドポイントを呼ばず、それでも少なくとも 1 つのモデルを要る。提供元の確認は、どのプロトコルの提供元でも、パイプ・改行・前後の空白を含むモデル id と、パイプや改行を含むモデル名を、一覧が適用するのと同じ決まりで断り、どんな長さの id や名前も、どんな数のモデルも受け入れる（AMATE）—— 変異 48 本
      - 検査 TST-1616 `test/custom-provider-google.test.ts` `a google-protocol custom provider validates with x-goog-api-key and serves a turn and a tool round trip`
      - 検査 TST-1619 `test/custom-provider-google.test.ts` `a google-protocol custom provider with no models lists generateContent models across pages into the model choices`
      - 検査 TST-1621 `test/custom-provider-google.test.ts`
      - 検査 TST-1627 `test/custom-provider-google.test.ts` `a google listing that repeats a page token, never ends, or names bad entries is bounded and skips those entries`
      - 検査 TST-1628 `test/custom-provider-google.test.ts` `a google listing that fails for a reason other than the key is refused as a bad request, not a bad key`
      - 検査 TST-1630 `test/custom-providers.test.ts` `spec validation rejects reserved ids, bad slugs, bad URLs, and empty model lists`
      - 検査 TST-2698 `test/custom-providers.test.ts` `spec validation accepts large catalogs and long names`
    - PRM-409 管理者のカスタム提供元ダイアログは、モデルの一覧を空のまま Google の提供元を保存でき、そのときエンドポイントの Gemini モデルは、鍵が入力されたか保存されているときだけ取得されると告げる（route は一覧に鍵を要るので）。ほかのプロトコルの提供元は、引き続き少なくとも 1 つのモデルを要る。ダイアログは、プロトコル・鍵の確認・入力された鍵が変わるとすぐにその注記を描き直し、鍵の確認が切れているときは、注記を出さず、モデルなしの Google の提供元も送らず、id・名前・基底 URL だけが欠けた Google の提供元には、それだけを告げる（AMATE）—— 変異 10 本
      - 検査 TST-1622 `plugins/web-ui/test/admin/custom-providers.test.ts` `a google provider saves with no models and says the endpoint's models are fetched`
      - 検査 TST-1623 `plugins/web-ui/test/admin/custom-providers.test.ts`
      - 検査 TST-1629 `plugins/web-ui/test/admin/custom-providers.test.ts` `switching the protocol or the key check redraws whether google models are fetched`
  - **REQ-218 本人の AI の購読（Claude・ChatGPT）でモデルを使うためのサインインと鍵の更新**（上流）
    - PRM-455 Claude の購読のサインインは、https://claude.ai/oauth/authorize に、client id 9d1c250a-e61b-44d9-88ed-5944d1962f5e、response type code、redirect https://platform.claude.com/oauth/code/callback、code challenge method S256、空でない code challenge、verifier を state とした authorize URL をつくる。貼り付けた「  the-code#the-state \n」は、https://console.anthropic.com/v1/oauth/token で、grant type authorization_code、code the-code、state the-state、その verifier を code_verifier、同じ client id と redirect で交換され、state なしでコードだけを貼り付けると、verifier v-2 を state として送る（上流）—— 変異 16 本
      - 検査 TST-1743 `test/subscription-oauth.test.ts` `Claude login builds a PKCE authorize URL and exchanges the pasted code`
    - PRM-456 Claude の購読の更新は、grant type refresh_token、保存した更新トークン crt-old、client id 9d1c250a-e61b-44d9-88ed-5944d1962f5e を送り、答えに新しい更新トークンがなければ crt-old を保つ（上流）—— 変異 4 本
      - 検査 TST-1744 `test/subscription-oauth.test.ts` `Claude refresh posts the refresh grant and keeps the old refresh token when none is returned`
    - PRM-457 ChatGPT の購読の更新は、https://auth.openai.com/oauth/token に、grant type refresh_token、保存した更新トークン、client id app_EMoamEEZ73f0CkXaXp7hrann、scope openid profile email offline_access を送り、アカウント id を id トークンの chatgpt_account_id（acct-1）から取る。答えがアクセストークンだけを運ぶときは、古い更新トークン rt-1 を保ち、アカウント id をアクセストークン（acct-2）から取る（上流）—— 変異 8 本
      - 検査 TST-1745 `test/subscription-oauth.test.ts` `ChatGPT refresh keeps the old refresh token and reads expiry from the access token`
      - 検査 TST-1746 `test/subscription-oauth.test.ts` `ChatGPT refresh posts the refresh grant and maps the rotated tokens`
    - PRM-458 alice が始めた ChatGPT の端末サインインは、提供元の 1 秒の間隔を 1000 ms として示す。alice の poll は、提供元が承認するまで pending を答え、その後トークンを 1 度だけ返し、次の poll は unknown を答える。mallory の poll は、承認の前も後も unknown を答え、alice は引き続きトークンを得る。提供元が拒んだ後は、alice の poll は提供元のメッセージ（denied by user）を運ぶエラーを 1 度だけ返し、その後は unknown を答える（上流、retired）—— 変異 0 本
    - PRM-2037 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は ChatGPT のサインインを始めて、認めるための番号を受け取る。OpenAI が認めたと答えるまでは、結果を聞くと pending になり何もつながらず、認めた後は alice につながり、bob にはつながらない。本文に bob の名を書いて始めたり終えたりしようとすると 403 forbidden になる（AMATE）—— 変異 3 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4621 `test/outside-entrances.test.ts` `a person connects their own ChatGPT account, and nobody can do it under someone else's name`
    - PRM-2038 Web の画面の /api の番地に、サインインの印を付けて頼むと、bob は、Anthropic が受け入れる番号で Claude のサインインを終えられ、契約は bob につながり、alice にはつながらない。Anthropic が断る番号は 502 oauth_complete_failed になり何もつながらず、本文に alice の名を書いて終えようとすると 403 forbidden になる（AMATE）—— 変異 3 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4622 `test/outside-entrances.test.ts` `a person connects their own Claude account, and nobody can do it under someone else's name`
  - **REQ-241 作業場の AI が会社のモデルの関所を使うときは、関所の鍵を作業場に渡さず、利用者の名を伏せ、目録の外のモデル・違う用途の印・期限切れの印・予算切れ・strict の範囲を断る**（上流）
    - PRM-483 sandbox モデルの試験で、sandbox モデルのトークンの chat completions の呼び出しは、ゲートウェイの api-key ヘッダーにゲートウェイの鍵を入れて authorization ヘッダーなしで、gpt-6-luna をその route openai/gpt-6-luna に対応づけ、呼び出し元の user を 32 文字のハッシュに置き換え、本文に行為者 id U1 を含まずに、会社のゲートウェイに届く。messages の呼び出しは、x-api-key ヘッダーなしで、claude-haiku-5-5 を router/claude-haiku-latest に対応づけ、metadata の user_id をそのハッシュに置き換え、その trace t1 は保ってゲートウェイに届く。本文に encoding_format float を持つ embeddings の呼び出しと /v1/responses の呼び出しは、user をそのハッシュに置き換えてゲートウェイに届く。/v1/models はカタログの名前だけを一覧する。query string のある呼び出し、空でない文字列の model を持たない本文（数 7 を含む）、カタログ外の model（gpt-4o、constructor、__proto__）の呼び出しは 400、別の対象のトークンは 403、期限切れか形の崩れたトークンは 401、POST /v1/responses/compact や一覧外のほかの route は 401 か 404 を得て、どれもゲートウェイに届かない。ゲートウェイの 429 は、その retry-after 7 を持ち本文にゲートウェイの鍵を含まない 429 として返り、ゲートウェイの 401 や 403 は 502 として、ゲートウェイの 500 や 503 はそのまま返る。使い切った予算は 429、厳しい構えは 403 を、ゲートウェイを呼ばずに得る（上流）—— 変異 19 本
      - 検査 TST-1850 `test/sandbox-model.test.ts` `sandbox SDK calls reach the company gateway with the sandbox token as their API key`
  - **REQ-337 個人の AI 接続の道（API の鍵・切断・ChatGPT と Claude のサインインの往復）は、サインインした本人の名前の求めだけを受け、ほかの人を名指す求めは断る**（上流）
    - PRM-790 POST /v1/user-model-auth/api-key は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-791 POST /v1/user-model-auth/disconnect は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-792 POST /v1/user-model-auth/chatgpt/poll は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-793 POST /v1/user-model-auth/claude/start は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-794 POST /v1/user-model-auth/claude/complete は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返す（AMATE、retired）—— 変異 0 本
- **REQ-42 AI と会話する**（上流）
  - 区分: `plugins/web-ui`、`src/api`、`src/agent`、`src/core`、`src/notifications`、`src/personas`、`src/policy`、`src/resolution`、`src/runs`、`src/security`、`src/sessions`、`src/swarms`、`src/tools`、`src/web`、`src/voice`
  - 面: `route:GET /v1/admin/sessions`、`route:GET /v1/admin/sessions/:id`、`route:GET /v1/conversations`、`route:GET /v1/conversations/:id`、`route:POST /v1/conversations/:id`、`dependency:@earendil-works/pi-agent-core`、`dependency:@earendil-works/pi-web-ui`、`dependency:@mariozechner/mini-lit`、`dependency:@tanstack/ai-client`、`dependency:dockview-core`、`dependency:dompurify`、`dependency:fastify`、`dependency:lit`、`dependency:lru-cache`、`dependency:lucide`、`dependency:marked`、`dependency:mermaid`、`dependency:morphdom`、`dependency:typebox`、`dependency:zod`、`route:GET /v1/web/shares/internal/:token`、`route:GET /v1/web/shares/external/:token`、`route:GET /v1/sessions`、`route:GET /v1/sessions/:id/items/:seq`、`route:POST /v1/runs/:id/signal`、`route:POST /v1/sessions/:id`、`route:POST /v1/sessions/:id/fork`、`route:POST /v1/sessions/:id/share`、`route:POST /v1/sessions/:id/title`、`route:POST /v1/web/turn`、`plugin:web-ui`、`route:GET /v1/admin/sessions/:id/llm`、`route:GET /v1/runs`、`route:GET /v1/runs/:id`、`route:GET /v1/runs/:id/events`、`route:GET /v1/web/events`、`route:GET /v1/sessions/:id`、`route:GET /v1/sessions/search`、`route:GET /v1/shared-sessions/:token`、`route:GET /v1/shared-sessions/:token/files/:fileId`、`route:GET /v1/public-shares/:token`、`route:GET /v1/public-shares/:token/files/:fileId`、`route:POST /v1/turns`、`sweeper:approval-deliveries`、`sweeper:deploy-drain`、`sweeper:lease:REAPER_LEASE_KEY`、`sweeper:orphaned-signals`、`sweeper:run-results`、`sweeper:session-returns`、`sweeper:wake-sweep`、`tool-action:goal.create`、`tool-action:goal.get`、`tool-action:goal.update`、`tool-action:sessions.fork`、`tool-action:sessions.list`、`tool-action:sessions.read`、`tool-action:sessions.send_message`、`tool-action:subagents.open`、`tool-action:subagents.read`、`tool-action:subagents.send_message`、`tool-action:subagents.wait`、`tool:context`、`tool:finish_silently`、`tool:goal`、`tool:history`、`tool:sessions`、`tool:subagents`、`web-ui-view:chats`、`web-ui-view:contexts`、`web-ui-view:personas`、`route:POST /v1/reach`、`route:POST /v1/web/runs/:id/signal`、`route:POST /v1/sessions/:id/expand`、`route:GET /v1/sessions/:id/side-chats`、`web-ui-view:meetings`、`route:GET /v1/web/meetings`、`route:POST /v1/web/meetings`、`route:GET /v1/web/meeting-calendar`、`route:GET /v1/web/meeting-agenda`、`route:POST /v1/web/meetings/:id/speech`、`route:POST /v1/web/meetings/:id/stop`、`route:POST /v1/web/meetings/:id/alive`、`route:GET /v1/web/meetings/:id`、`route:PUT /v1/web/meetings/:id/notes`、`route:GET /v1/admin/sessions/:id/items/:seq`
  - PRM-83 Pi の回のモデル実行が始まる前に届いた停止は、実行が始まるときに適用され、回は最後まで走らず停止として終わる（AMATE）—— 変異 1 本、升 GRD-7
    - 検査 TST-417 `test/agent-run-cancel-exit.test.ts`
    - 検査 TST-418 `test/agent-run-cancel-exit.test.ts` `a cancel that lands before the model run starts still takes the stopped exit`
    - 検査 TST-3613 `test/agent-run-cancel-exit.test.ts` `a cancel that lands while the prompt is being prepared stops the turn before any model request`
  - PRM-84 OpenCode の回がプロンプトの送信前に止められると、プロンプトは送られず、回は停止として終わる（AMATE、retired）—— 変異 0 本
  - PRM-125 共有の写しには、利用者に見える文と届けた返事、利用者が付けた添付と届けを確かめた添付だけが載り、考えの途中・道具の中身・承認の決め・隠した発言は載らない（上流）—— 変異 12 本、升 GRD-1
    - 検査 TST-506 `test/session-sharing.test.ts` `shared transcript allowlists visible message fields and published replies`
    - 検査 TST-507 `test/session-sharing.test.ts` `work phases and approval decisions remain outside the shared message snapshot`
    - 検査 TST-508 `test/session-sharing.test.ts` `attachment projection includes only user and delivered attachments`
    - 検査 TST-509 `test/session-sharing.test.ts` `staged tool attachments are never shared without confirmed delivery`
    - 検査 TST-4652 `test/session-sharing.test.ts` `only a later same-turn receipt consumes a shared post`
  - PRM-336 Web UI の入力欄への貼り付けで、ファイルがすべて画像で、本文に、そのファイルの名前でも http・https・file のアドレスでもない空白でない行があるもの（Office がテキストボックスをコピーするときの形）は、ファイルを添付せず、ファイルのない貼り付けと同じ道を行く。本文が無い、空白だけ、画像でないファイルがある、または、空白でない行がキャリッジリターンか改行で分けたすべてで、そのファイルの名前（Finder が画像ファイルをコピーする形）か http・https・file のアドレス（ブラウザが画像をコピーする形）である貼り付けは、そのファイルを添付する。ファイルのない貼り付けは、ファイル添付の道に入らず、入力欄はこの選択を、クリップボードが持つすべてのファイルから、長文の道より前に行う（AMATE）—— 変異 9 本
    - 検査 TST-1406 `plugins/web-ui/test/paste-text.test.ts` `a paste carrying text beside images, as Office copies a text box, pastes the text`
    - 検査 TST-1407 `plugins/web-ui/test/paste-text.test.ts` `a paste attaches its files when it has no text or carries a file that is not an image`
    - 検査 TST-1408 `plugins/web-ui/test/paste-text.test.ts` `a paste with no files never attaches`
    - 検査 TST-1409 `plugins/web-ui/test/paste-text.test.ts` `the composer decides a paste's files with pasteAttachesFiles before the long-text path`
    - 検査 TST-1410 `plugins/web-ui/test/paste-text.test.ts`
    - 検査 TST-1411 `plugins/web-ui/test/paste-text.test.ts` `a paste whose text is the names of its files, as Finder copies image files, attaches the files`
    - 検査 TST-1412 `plugins/web-ui/test/paste-text.test.ts` `a paste whose text is only web or file addresses, as a browser copies an image, attaches the files`
  - PRM-341 命令の承認の頼みは、保存した時に本人向けの知らせの列に積まれ、Slack の DM の流れで頼んだものはその流れを宛先にし、Web で頼んだものと仕組みが頼んだものは本人向けの列に積まず、仕組みが頼んだものは承認を待ったまま残る（上流）—— 変異 3 本、升 GRD-1
    - 検査 TST-1432 `test/approval-store.test.ts` `web approvals remain on their native surface`
    - 検査 TST-1433 `test/approval-store.test.ts` `system approvals stay pending without enqueuing or reviving an impossible Slack DM`
    - 検査 TST-1434 `test/approval-store.test.ts` `approvals requested from a Slack DM thread are delivered into that thread`
  - PRM-363 命令の承認の頼みは、本人向けの知らせの列に積むのに失敗しても頼みは残って見回りが積み直し、見回りを繰り返しても列の行は 1 つのまま（上流）—— 変異 1 本、升 GRD-7
    - 検査 TST-1431 `test/approval-store.test.ts` `persisted approvals recover after enqueue failure and restart without failing the turn`
  - PRM-416 音声入力とライブの音声セッションが音声の提供元に届くのは、ポータルを通してサインインし、音声の許可リストにあり、アプリ自身の origin から求める人だけである。音声入力は、別の人として動く管理者も断る。サインインのない求めは 401、許可リストにない人と音声入力を求めるなりすました管理者は、音声が切れているかのように 404、別の origin からの求めは 403 で返す（上流、retired）—— 変異 0 本
  - PRM-1104 agent の道具は次のように答える。goal の道具の get は、目標が無いうちは `No goal registered` に合う文を返し、objective `obj` で create したあとは `"objective": "obj"` に合う文を返す。appFiles を持たない道具の文脈（試験の fakeToolContext）の上で、createAgentTools は、`controlTools: true, readOnly: true` のとき、ちょうど `finish_silently`、`history`、`memory`、`runtime`、`sessions`、`subagents` を返す。createAgentTools は、`readOnly: true` のとき `context` の道具を持たない。execute の呼び出しが 1 本走っている最中に context の道具の compact を呼び、その後にもう 1 本 execute を呼ぶと、1 本目が走っている間は execute の効き目の数は 1 にとどまる。取り消しが無く、道具の結果を出すのにも失敗せずに 1 本目が終わると、compact は terminate true を返し、runtimeHandoff は `{ context: "recent" }` になり、objective `finish verification` で作った goal は変わらない。（上流）—— 変異 9 本
    - 検査 TST-2994 `test/goal-tools.test.ts` `get reports the record or its absence`
    - 検査 TST-2995 `test/agent-tools-surface.test.ts` `readOnly exposes observation and constrained session coordination without execution tools`
    - 検査 TST-2996 `test/agent-tools-runtime.test.ts` `context recovery drains in-flight effects, preserves an active goal, and blocks subsequent calls`
    - 検査 TST-2997 `test/agent-tools-runtime.test.ts` `context recovery is not available in read-only mode`
  - PRM-1121 GET /v1/web/meetings は、その人の meeting_recorder の旗が立つまでは enabled false を返し、立つと、代行中でなければ enabled true を返す。OpenAI の鍵を持つサーバーでは openaiTranscription も true になる（AMATE）—— 変異 2 本
    - 検査 TST-3112 `test/meeting-routes.test.ts` `the recorder stays off until the person's flag is on, and while impersonating`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1122 その人の meeting_recorder の旗が立っていないあいだは、POST /v1/web/meetings は 404 を返す（AMATE）—— 変異 1 本
    - 検査 TST-3112 `test/meeting-routes.test.ts` `the recorder stays off until the person's flag is on, and while impersonating`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1123 POST /v1/web/meetings に新しい会議の id を渡すと、開いた会話の道 /s/<会話の id> を付けて 201 を返し、その会話の題は startedAt に進行中の Google カレンダーの予定の題になる。Google カレンダーにつながっておらず app も渡さないときは、題は渡した時間帯での「Meeting · <月 日, 時刻>」になる（AMATE）—— 変異 3 本
    - 検査 TST-3113 `test/meeting-routes.test.ts` `a meeting opens with a brief, stores speech once as overheard lines, checks in, and is written up`
    - 検査 TST-3119 `test/meeting-routes.test.ts` `without a calendar connection the start turn ends silently and the note offers the connection`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1124 POST /v1/web/meetings/:id/speech で文字に起こせた区切りは、聞き取った行として残り、speaker が others なら名前は Others になり、返事にはその文字と次の区切りの起こしに渡す文が入る。起こした文字が空の区切りには空の文字を返し、何も残さない（AMATE）—— 変異 2 本
    - 検査 TST-3113 `test/meeting-routes.test.ts` `a meeting opens with a brief, stores speech once as overheard lines, checks in, and is written up`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1125 OpenAI の鍵を持たないサーバーでは、POST /v1/web/meetings/:id/speech に JSON で送った Mac で起こした文字は前後の空白を除いて残り、文字の無い JSON には 400 を、音声には 403 と transcription_unavailable を返す（AMATE）—— 変異 3 本
    - 検査 TST-3114 `test/meeting-routes.test.ts` `text transcribed on the Mac is stored without an OpenAI key, which audio still needs`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1126 会議を共有された参加者が POST /v1/web/meetings/:id/stop を求めると 404 が返る（AMATE）—— 変異 1 本
    - 検査 TST-3117 `test/meeting-routes.test.ts` `an attendee shared into the meeting reads the whole note and keeps their own notes, but cannot run it`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1127 POST /v1/web/meetings/:id/stop に discard true を渡すと 202 を返し、会議の会話をアーカイブし、まとめを書く回を始めない（AMATE）—— 変異 2 本
    - 検査 TST-3116 `test/meeting-routes.test.ts` `a discarded recording is archived and not written up`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1128 終わっていない会議に POST /v1/web/meetings/:id/alive を求めると 200 を返し、その後の会議のノートは live に戻る。会議を止めた後は 409 と meeting_ended を返す（AMATE）—— 変異 2 本
    - 検査 TST-3120 `test/meeting-routes.test.ts` `the note stops saying Recording when the Mac stops checking in, and an ended meeting refuses check-ins`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1129 GET /v1/web/meetings/:id は、会議を録音した人でも共有された人でもない人には 404 を返す。共有された参加者にはノートを返し、calendar は null、notes には録音した人のメモが入らない（AMATE）—— 変異 3 本
    - 検査 TST-3117 `test/meeting-routes.test.ts` `an attendee shared into the meeting reads the whole note and keeps their own notes, but cannot run it`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1130 GET /v1/web/meetings/:id で、まとめの中の followups の塊は writeup から外れて、録音した人には followUps に並ぶ。共有された参加者には同じ writeup と空の followUps が返る。読めない followups の塊は writeup に残り、followUps は空になる（AMATE）—— 変異 3 本
    - 検査 TST-3118 `test/meeting-routes.test.ts` `the write-up's follow-ups are listed apart from it, for the person who recorded it`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1131 PUT /v1/web/meetings/:id/notes は、notes が文字でないと 400 を返し、文字のメモは前後の空白を除いて送った人のものとして残す。共有された参加者も、録音した人のメモとは別に自分のメモを残せる（AMATE）—— 変異 4 本
    - 検査 TST-3115 `test/meeting-routes.test.ts` `the meeting note carries the brief, lines heard, flags and the person's notes into the write-up`
    - 検査 TST-3117 `test/meeting-routes.test.ts` `an attendee shared into the meeting reads the whole note and keeps their own notes, but cannot run it`
    - 検査 TST-3121 `test/meeting-routes.test.ts`
  - PRM-1132 POST /v1/web/meetings/:id/share は、会議に入っていない人からは 404 を返す。録音した人からは 200 を返し、カレンダーの参加者のうちワークスペースのメンバーを会議の会話に加える。録音した人自身・Bot・外の人は加えない（AMATE、retired）—— 変異 0 本
  - PRM-1206 DELETE /v1/web/ephemeral は、なりすましでない本人の web の会話の印（web:<本人>:…）が会話を指さないときは、200 と deleted false・reason not_found を返し、監査の行を書かない。本人が参加する一時の web の会話を指し、その会話に走っている run が無いとき（試験の会話）は、200 と deleted true を返し、本人と会話の印を名指す session.ephemeral.delete の監査の行を 1 行書く（AMATE）—— 変異 3 本
    - 検査 TST-2766 `test/web-person-audit.test.ts` `deleting an ephemeral web conversation writes a row naming the person, and a miss writes none`
    - 検査 TST-3250 `test/web-person-audit.test.ts`
  - PRM-1209 OpenAI の鍵を持たない配備では、サインインした人（試験では alice）に、GET /v1/web/dictation は enabled false と provider null を返し、POST /v1/web/dictation は 404 と dictation_disabled を返す（AMATE）—— 変異 2 本
    - 検査 TST-3231 `test/voice-routes.test.ts` `without an OpenAI key nobody gets dictation or voice`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1210 OpenAI の鍵を持たない配備では、サインインした人（試験では alice）に、GET /v1/web/voice は enabled false と model gpt-live-1 だけを返し、POST /v1/web/voice/sessions は 404 と voice_disabled を返す（AMATE）—— 変異 2 本
    - 検査 TST-3231 `test/voice-routes.test.ts` `without an OpenAI key nobody gets dictation or voice`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1211 OpenAI の鍵を持つ配備で、GET /v1/web/dictation は、試したサインインした人（alice と bob）に enabled true と provider OpenAI を cache-control no-store で返し、管理者がほかの人になりすましているときは enabled false を返す（AMATE）—— 変異 2 本
    - 検査 TST-3230 `test/voice-routes.test.ts` `dictation checks identity, origin, impersonation and format before provider access`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1212 OpenAI の鍵を持つ配備で、POST /v1/web/dictation は、サインインしたブラウザからでも、別の origin（試した https://evil.test と null）の求めと origin の無い求めには 403 を、管理者がほかの人になりすました求めには 404 を、音声でない content-type（text/plain）には 415 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3230 `test/voice-routes.test.ts` `dictation checks identity, origin, impersonation and format before provider access`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1213 OpenAI の鍵を持つ配備で、POST /v1/web/dictation は、空でない音声の本文（試した audio/mp4）を渡すと、OpenAI が返した文字起こしの前後の空白を除いた文を、text だけを持つ本文で 200 で返す。OpenAI が 401 で断ると 502 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3232 `test/voice-routes.test.ts` `dictation uploads the whole recording to OpenAI and removes its spool file`
    - 検査 TST-3233 `test/voice-routes.test.ts` `dictation maps OpenAI errors by code`
    - 検査 TST-3234 `test/voice-routes.test.ts` `dictation returns only transcript text and sanitizes provider failures`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1214 OpenAI の鍵を持つ配備で、POST /v1/web/voice/sessions は、サインインの無い求めに 401 を、管理者がほかの人になりすました求めに 404 を返す。試した本文のうち、JSON として読めないものと、sdp が v=0 で始まる文字でないもの（{・null・[]・{}・sdp bad）には 400 を返す（AMATE）—— 変異 4 本
    - 検査 TST-3235 `test/voice-routes.test.ts` `voice sessions authenticate and refuse foreign origins and impersonation before spending`
    - 検査 TST-3236 `test/voice-routes.test.ts` `voice rejects invalid and oversized offers`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1215 OpenAI の鍵を持つ配備で、POST /v1/web/voice/sessions は、OpenAI が返した session の id と transport（type と sdp）だけを 201 で返し、OpenAI の答えにあった api_key は返さない。PUT /v1/web/voice で声を選んだ人（試験では carol）にはその声で、選んでいない人（dave）には marin で OpenAI に頼む（AMATE）—— 変異 2 本
    - 検査 TST-3237 `test/voice-routes.test.ts` `native voice works without web_voice and relays only a sanitized SDP result`
    - 検査 TST-3238 `test/voice-routes.test.ts` `a chosen voice is validated, remembered per person, and used for new sessions`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1216 OpenAI の鍵を持つ配備で、PUT /v1/web/voice は、試した選べる声に無い voice（無し・nova・3・__proto__）に 400 と invalid_voice を返す。なりすましでない本人が同じ origin から選べる声（vesper）を送ると 200 を返し、その後の GET /v1/web/voice は、選んだ人（carol）にその声を、選んでいない別の人（dave）には marin を返す（AMATE）—— 変異 3 本
    - 検査 TST-3238 `test/voice-routes.test.ts` `a chosen voice is validated, remembered per person, and used for new sessions`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1217 OpenAI の鍵を持つ配備で、GET /v1/web/voice は、声を選んでいないサインインした人（試験では bob）に、enabled true・model gpt-live-1・voice marin と、voices に選べる声の一覧、prompts に声の会話の決まり文句を、cache-control no-store で返す（AMATE）—— 変異 3 本
    - 検査 TST-3235 `test/voice-routes.test.ts` `voice sessions authenticate and refuse foreign origins and impersonation before spending`
    - 検査 TST-3239 `test/voice-routes.test.ts`
  - PRM-1365 承認カードは、コマンド・要約・道具の入力の中の GitHub の token の値、bearer のヘッダ、`--password` の値を伏せ字に替え、`$GH_TOKEN`、uuid、長い実行の id は書かれたとおりに出す。（上流）—— 変異 8 本
    - 検査 TST-3438 `test/approval-view-masking.test.ts` `an approval card masks token-shaped values and shows env refs, uuids and long ids as written`
  - PRM-1367 Pi で動くターンがモデルに渡す道具は、QM の道具だけ。home の dir と作業の dir に置かれた指示の file・設定・MCP・拡張・スキルは、道具を増やさず、モデルへの送信にも入らない。（上流）—— 変異 2 本
    - 検査 TST-3440 `test/pi-session.test.ts` `a turn's Pi session exposes only QM tools and loads nothing from disk`
  - PRM-1368 履歴を入れた Pi の session では、system の指示は system として送られ、発言の並びには入らない。モデルの文脈から外した発言は、次の送信に入らない。（上流）—— 変異 3 本
    - 検査 TST-3441 `test/pi-session.test.ts` `seeded history keeps the system prompt on top, and omitted messages are absent from the next full request`
  - PRM-1372 承認カードの伏せ字は、`password=` と Bearer の値が `$ummer2026!` のように `$` で始まるパスワードなら伏せ字に替え、空白までの値が `$TOKEN`・`${TOKEN}`・`$(pass show x)` のようなシェルの参照のときだけ、書かれたとおりに残す。ログとエラーの伏せ字は、参照でも残さない。（AMATE）—— 変異 7 本
    - 検査 TST-3445 `test/shell-reference-masking.test.ts` `only a whole shell reference stays readable where a secret goes`
    - 検査 TST-3448 `test/shell-reference-masking.test.ts`
  - PRM-1376 iPhone への知らせがある配備で、静かにする時間の内に web で AMATE を使っていた人へのふつうの返事の知らせは、そのときも後でもその人の iPhone に送られず、急ぎの知らせ（名指しや承認の求め）は取り置かれる。最近 web を使っていない人には、どちらもすぐに送られる。取り置いた知らせは、その人が web を使っていると数えられる間は出ず、静かにする時間が過ぎると、会話がまだ未読なら送ることを 1 度だけ試み、もう読んでいれば送られずに捨てられる（AMATE）—— 変異 8 本
    - 検査 TST-3460 `test/reply-notifications.test.ts` `while a person uses QM on the web a plain reply skips their iPhone, and a mention or approval waits until they go quiet unless they read it first`
    - 検査 TST-3533 `test/reply-notifications.test.ts`
  - PRM-1379 知らせの流れ（GET /v1/web/events、画面からは /api/deliveries/events）は、サインインした人に 200 を返す。ループの項目の知らせは、そのループを治められる見る人に届き、治められない人には届かない（個人のループとグループのループで試した）（上流）—— 変異 3 本
    - 検査 TST-3462 `test/web-events.test.ts` `the live-update stream answers with the relay's SSE headers and only to a signed-in person`
    - 検査 TST-3463 `test/web-events.test.ts` `inbox items reach exactly the active watchers who can administer the loop, including group scopes and aliases`
  - PRM-1399 POST /v1/web/push/active は、サインインした本人を web を使用中と記録し、管理者の代理中はだれも記録しない（AMATE）—— 変異 2 本
    - 検査 TST-3490 `test/web-route-answers.test.ts` `using the web marks the signed-in person active, and an impersonating admin marks nobody`
    - 検査 TST-3534 `test/web-route-answers.test.ts`
  - PRM-1403 入力欄のプリセットにモデルを足すと一覧の終わりに入り、すでにあるモデルはその場で書き換わって 2 つ並ばない（上流）—— 変異 2 本
    - 検査 TST-3495 `plugins/web-ui/test/composer-loadout.test.ts` `adding appends the newly selected model and never duplicates an existing setup`
  - PRM-1404 web UI が作る会話のリンクは、配っている住所と土台の道の下の /s/<id> になる（土台の道が在る形と無い形で試した）（上流）—— 変異 1 本
    - 検査 TST-3496 `plugins/web-ui/test/deep-link.test.ts` `sessionLink builds an absolute link under the serving base`
  - PRM-1485 AI がその回に何も書かずに承認待ちで止まったら、その回の返事は空で、前の回の返事をもう一度届けない。長い会話を短くまとめるきっかけになった返事も、そのまま届く（AMATE）—— 変異 2 本
    - 検査 TST-3620 `test/agent-reply-check.test.ts` `a turn that stops for an approval without writing anything does not repeat the previous turn's reply`
    - 検査 TST-3621 `test/agent-reply-check.test.ts` `a reply that sets off compaction of a long conversation is still delivered`
    - 検査 TST-3622 `test/agent-reply-check.test.ts`
  - PRM-1494 返事の Web の知らせは、いまグループにいない人と、会社で止められた人には届かない。いまもいる人には、iPhone にも届く（AMATE）—— 変異 3 本
    - 検査 TST-3651 `test/reply-notice-audience.test.ts`
    - 検査 TST-3652 `test/reply-notice-audience.test.ts` `a reply notifies a person deactivated in the organization no longer, on the web or on their iPhone, and the active participant still`
    - 検査 TST-3653 `test/reply-notice-audience.test.ts` `a reply notifies a person deactivated on another instance no longer once the roster refresh window passes`
    - 検査 TST-3654 `test/reply-notice-audience.test.ts` `a reply in a group chat notifies a participant who is not a member of the group no longer, and the member still`
  - PRM-1530 作業が終わるまで、1 時間より古い経過も消さない。待っている作業と動いている作業の経過は、別の台が古い経過を片づけても残る。終わった作業と失敗した作業の、1 時間より古い経過は片づける（AMATE）—— 変異 2 本
    - 検査 TST-3767 `test/postgres-run-activity-store.test.ts`
    - 検査 TST-3768 `test/postgres-run-activity-store.test.ts` `pg store: a run keeps activity older than an hour until it ends`
  - PRM-1562 Web の承認の札は、__proto__ や constructor という名の引数もふつうの引数として見せ、それでほかの頼みの読み方が変わることはない。札は、その呼び出しが認めない長い許しを出さない。いくつかの呼び出しをまとめた札は、許しの範囲が違うときと、範囲を名乗らないときには、1 回だけの承認しか出さない（上流）—— 変異 3 本
    - 検査 TST-3896 `plugins/web-ui/test/approval-call.test.ts` `batch arguments named __proto__ or constructor › prototype stay arguments and never reach Object.prototype`
    - 検査 TST-3897 `plugins/web-ui/test/approval-call.test.ts` `a card offers the grants every call on it allows, and only when they cover the same thing`
  - PRM-1563 Web で返事が流れているあいだに決められる承認の札は、承認するとすぐに呼び出しが走り、会話を止めていない物だけ。決めた答えを走っている返事に渡したら、その札は消え、ほかの札は残る（上流）—— 変異 2 本
    - 検査 TST-3898 `plugins/web-ui/test/approval-during-run.test.ts` `only cards that run their call on approve stay decidable while a reply streams`
    - 検査 TST-3899 `plugins/web-ui/test/approval-during-run.test.ts` `a decision handed to the live run hides its card instead of leaving it clickable`
  - PRM-1564 読むだけの Web の会話では、鍵の頼みへの答えを除き、画面は決めた答えの後の返事まで追い、答えを、しまってある頼みの番号で、長さと、毎回新しい鍵を付けて送る。実行できなければ、はっきり失敗にする。頼みがもう無ければ、使えなくなったと伝える。サーバが断ったときと、別の承認を待っているときは、サーバの返した理由を伝え、待っているのに理由が無ければ、別の承認を待っていると伝える。断った頼みに続く「断られた」という返事は失敗にしない。返事を追わずに答えを送るだけの関数は、頼みがもう無くても失敗にせず、「もう無い」と返す（上流）—— 変異 8 本
    - 検査 TST-3900 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `an approval decision posts the stored-record endpoint, never a reconstructed turn`
    - 検査 TST-3901 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `each decision gesture mints a fresh key, so a retry after a failure is never deduped away`
    - 検査 TST-3902 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a refused approval resume rejects with the refusal reason`
    - 検査 TST-3903 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a denied approval's refusal is a clean outcome, not an error`
    - 検査 TST-3904 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a missing or expired approval record surfaces a visible expiry message`
    - 検査 TST-3905 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `deciding an approval that was already decided resolves quietly with nothing to follow`
    - 検査 TST-3906 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a synchronous core refusal surfaces its reason, not a bare HTTP status`
    - 検査 TST-3907 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a pending_approval response without a run is a visible failure, not quiet success`
    - 検査 TST-3908 `plugins/web-ui/test/approval-refusal-feedback.test.ts` `a pending_approval response carrying a reason surfaces that reason instead of the generic copy`
  - PRM-1566 同じ API の頼み（同じメソッドと道）へのいくつかの呼び出しをまとめた Web の承認の札は、頼みの名を 1 回だけ出し、呼び出しごとにその文を出し、全部に共通の引数はくり返さない。文が全部同じなら、文を 1 回だけ出し、違う所をその下に並べる。断った呼び出しの記録には、その文と引数が残る。頼みの道の一部を読める字に直して見せるのは、直しても同じ道として読めるときだけ（上流）—— 変異 4 本
    - 検査 TST-3912 `plugins/web-ui/test/api-sign-off-card.test.ts` `an API sign-off names its request once and each call in the route's words`
    - 検査 TST-3913 `plugins/web-ui/test/api-sign-off-card.test.ts` `calls that share the route's sentence show it once, over what differs`
    - 検査 TST-3914 `plugins/web-ui/test/api-sign-off-card.test.ts` `a declined sign-off is remembered by what it asked, like an approved one`
    - 検査 TST-3915 `plugins/web-ui/test/api-sign-off-card.test.ts` `a request's path is decoded only where it still reads as the same path`
  - PRM-1567 Web の会話では、答えを送っている途中に同じ頼みをもう一度決めても、それ以上は送らない。返事が続き始めれば札は消えている。送るのに失敗したら、札が失敗の文と一緒に戻る。前の答えの遅い返事は、新しい答えを送っている会話の鍵を外さない。札の呼び出しがどれも、開いている会話の物で、承認するとすぐに走る物なら、札をまるごと承認すると、全部の呼び出しを名指す答えを 1 つ送る。1 つだけ承認することもでき、読むだけの会話では 1 つずつ送る。Cmd+Enter は頁の本体から押せば承認になるが、ほかの入力欄からはならない（上流）—— 変異 3 本
    - 検査 TST-3916 `plugins/web-ui/test/approval-handoff.test.ts` `approval handoff unlocks queue and steer without losing pending decisions`
    - 検査 TST-3917 `plugins/web-ui/test/approval-handoff.test.ts` `submission and handoff suppress duplicate clicks and stale cards`
    - 検査 TST-3918 `plugins/web-ui/test/approval-handoff.test.ts` `submission errors restore the approval for retry`
    - 検査 TST-3919 `plugins/web-ui/test/approval-handoff.test.ts` `command-enter approves from anywhere on the page, but not from another field`
    - 検査 TST-3920 `plugins/web-ui/test/approval-handoff.test.ts` `one call on a card holding several can be approved on its own`
    - 検査 TST-3921 `plugins/web-ui/test/approval-handoff.test.ts` `approving a whole card sends one decision that names every call on it`
    - 検査 TST-3922 `plugins/web-ui/test/approval-handoff.test.ts` `a conversation that is read-only here still sends each call on its own`
    - 検査 TST-3923 `plugins/web-ui/test/approval-handoff.test.ts` `settling a previous run cannot clear a repeated approval's submission`
    - 検査 TST-3924 `plugins/web-ui/test/approval-handoff.test.ts` `a late response cannot clear a new pane's pending submission`
  - PRM-1568 承認の後に Web の返事が続いているあいだ、人は文を順番待ちに入れ、それで返事の向きを変えられる。停止を押すと「送る」が戻り、停止の答えが来る前でも文を順番待ちに入れられる。停止に失敗したら、もう一度押せる。返事がまた承認を待って止まれば、その頼みも決められる。返事が失敗したら、入力欄がまた使える（上流）—— 変異 1 本
    - 検査 TST-3916 `plugins/web-ui/test/approval-handoff.test.ts` `approval handoff unlocks queue and steer without losing pending decisions`
    - 検査 TST-3925 `plugins/web-ui/test/approval-handoff.test.ts` `running continuation allows queueing and steering`
    - 検査 TST-3926 `plugins/web-ui/test/approval-handoff.test.ts` `Stop restores Send and queues during a stalled acknowledgment, then recovers for retry`
    - 検査 TST-3927 `plugins/web-ui/test/approval-handoff.test.ts` `a subsequent pause still requires and accepts another decision`
    - 検査 TST-3928 `plugins/web-ui/test/approval-handoff.test.ts` `a failed continuation does not leave the composer locked`
  - PRM-1569 Web の会話で使っていたモデルが消されたときも、会話の中身は見え、消えたモデルの名が出る。人が別のモデルを選ぶまで、入力欄は出ない。選んだだけでは何も送らず、次の文は選んだモデルで送る（上流）—— 変異 1 本
    - 検査 TST-3916 `plugins/web-ui/test/approval-handoff.test.ts` `approval handoff unlocks queue and steer without losing pending decisions`
    - 検査 TST-3929 `plugins/web-ui/test/approval-handoff.test.ts` `deleted selection blocks sends, renders transcript and offers explicit replacement`
  - PRM-1715 AI の回は、ファイルか、空白だけではない文があれば、済んだと数える。人を待っている物があるとき、済んでいない回は止まっていると数え、済んだ回はそう数えない（上流、retired）—— 変異 0 本
  - PRM-1716 承認の求めの所で止まった回は、それまでに文を書いていても、入力の印が付いた物も一緒に待っていても、承認を待っていると数える。求めを避けて進み、答えを出した回は、待っているとは数えない（上流、retired）—— 変異 0 本
  - PRM-1717 回の数え方の決まりでは、入力の印が付いた物は、待っている承認とは数えず、この決まりでは人が書く物を止めない。命令の承認の求めが止めるのは、その回の承認がふさぐ物であるときだけ（上流）—— 変異 3 本
    - 検査 TST-4166 `test/turn-outcome.test.ts` `an input pause with no reply still pauses the run but is not awaiting approval`
    - 検査 TST-4170 `test/turn-outcome.test.ts` `an input pause (2FA prompt) never blocks and never marks the session awaiting approval`
    - 検査 TST-4171 `test/turn-outcome.test.ts` `per-approval blocking: input never blocks; a command blocks only when the turn's approvals block`
  - PRM-1722 ある手順の承認の頼みのカードを届けられなかったと分かると、本体は、その頼みを断られたものとして答え、届かなかった理由とその手順を書いた AI 向けの覚え書きを会話に残す。もう一度そう分かっても、何も足さない（上流）—— 変異 2 本
    - 検査 TST-4176 `test/approval-bot-requester.test.ts` `an undeliverable approval is settled as declined once, with the reason recorded for the agent`
  - PRM-1723 ある手順の承認の頼みは、本体が古い頼みを片づけるときに 60 分より古ければ、断られたものとして答えられる。会話には、その手順の名を書いた AI 向けの覚え書きが、監査の記録には 1 行が残る。それより新しい頼みは残る。止めておいた出力を渡してよいかの頼みだったときは、覚え書きにも監査の行にもその出力は入らない（上流）—— 変異 4 本
    - 検査 TST-4177 `test/approval-bot-requester.test.ts` `a card past the approval lifetime is settled as expired, told to the agent, and audited`
    - 検査 TST-4178 `test/approval-bot-requester.test.ts` `an expired held-output card tells the agent without repeating the held content`
  - PRM-1726 承認された道具の呼び出しから始まる回では、その呼び出しは、モデルに聞く前に、控えてあった引数のまま 1 度動く。モデルは、承認の覚え書きより先にその結果を受け取り、呼び出しと結果の記録には頼みの id が付く。その回にその道具が無いときは、無いと書いた誤りが記録され、回はそのまま続く（上流）—— 変異 4 本
    - 検査 TST-4181 `test/approval-execute-on-click.test.ts` `an approved call runs once, exactly as stored, before the model sees the approval turn`
    - 検査 TST-4182 `test/approval-execute-on-click.test.ts` `an approved call whose tool is missing records an error result instead of failing the turn`
  - PRM-1729 道具の呼び出しを断る回をやり直すとき、その会話が別の会話から始められたもので、その回が人の書いたものでなければ、AI は断られたことを受けて回を続ける。親の無い会話のときと、人が書いた回のときは、断ったことでは AI は続けない（上流）—— 変異 3 本
    - 検査 TST-4184 `test/approval-execute-on-click.test.ts` `a retried turn only finishes approved calls the same person decided`
  - PRM-1731 会話の承認待ちの一覧は、その人のための頼みをその人に出し、そこに自分の頼みが無い人には、会話の参加者でも何も出さない。会話を止めない頼みは、一覧には出るが、会話が待っているものとしては出さない。どちらの読みも、本体が持つ頼みを全部は読まない（上流）—— 変異 4 本
    - 検査 TST-4186 `test/approvals-session-scope.test.ts` `session approvals are read by session id, never by scanning every approval`
  - PRM-1732 待っているものを断る便を本人が送ると、その便の回が列に並んだ時から、会話を止めている本人の頼みは一覧から消える。会話を止めない頼みと、便より後に出た頼みは残る。ほかの人の便では、一覧から何も消えない（上流）—— 変異 4 本
    - 検査 TST-4187 `test/approvals-session-scope.test.ts` `a reply that declines the blocking approvals ends their wait while its run is on its way`
  - PRM-1733 会話は、その下で始められた会話から出た本人の頼みも、何段下でも一覧に出し、子の AI のもので、この会話は止めないと示す。ほかの人の頼みと、本人が参加していない会話の頼みは出さない。頼みは、決定が列に並べば、この一覧からも、頼みの出た会話の一覧からも消え、後でもう一度出れば、また一覧に出る（上流）—— 変異 5 本
    - 検査 TST-4188 `test/approvals-session-scope.test.ts` `a parent lists its descendants' approvals without blocking its own replies or disclosing another actor's`
  - PRM-1736 終わった回に届いた人の便は、それから作る回が、会話が承認を待っていると分かるあいだは残り、その回が断られると残らない。AI が別の会話の下で始めた会話では、人の頼みの付いていない便は、その便の文を持つ 1 つの自動の回になる（上流）—— 変異 4 本
    - 検査 TST-4192 `test/session-human-replay.test.ts` `late child signals remain pending behind approval and requestless steers replay once`
  - PRM-1746 会話の次の回で、AI は、その会話の返事から開いた横の会話で話されたことを受け取る。中身は、開いた箇所と、人と AI の便（時刻つき、人の便には書いた人つき）。横の会話が元の会話から写した便、道具の結果、便に付けて控えてあった覚え書きと思い出した記憶は入れない（上流）—— 変異 8 本
    - 検査 TST-4204 `test/side-chat-context.test.ts` `side-chat context excludes copied history, tools, footers, private memory, and promoted sessions`
    - 検査 TST-4205 `test/side-chat-context.test.ts` `parent reads persisted side-chat exchanges on its next turn without a synthetic parent turn`
  - PRM-1748 独立した会話として開かれていない横の会話では、AI は、元の会話に便を残せるが、子の AI は始められない（上流）—— 変異 2 本
    - 検査 TST-4205 `test/side-chat-context.test.ts` `parent reads persisted side-chat exchanges on its next turn without a synthetic parent turn`
  - PRM-1749 横の会話の便は、大きさの上限に収まるなら、何通あっても全部 AI に渡る。収まらないときは、上限の中に収め、省いた便があると知らせる。最後に開いた横の会話から順に、それぞれ新しい便からさかのぼって入れ、初めに収まらない便のところで止める（上流）—— 変異 5 本
    - 検査 TST-4206 `test/side-chat-context.test.ts` `side-chat context pages messages and reports exchanges omitted by the model budget`
  - PRM-1753 出す場所が決まらず、本体が持ち主あてに送る承認のカードは、持ち主の Web の本人だけの会話に届く。Slack のような chat アプリの名簿にいる持ち主には、そちらにも送る。名簿にいない人には Web だけに届く（上流）—— 変異 3 本
    - 検査 TST-4208 `test/off-chat-delivery.test.ts` `a homed approval card reaches the owner's web DM whichever directory they come from`
  - PRM-1754 Slack のような chat アプリの名簿にいる人への便は、そちらにだけ送り、Web には写しを置かない。出す場所が決まらず、本体が持ち主あてに送る承認のカードは別（上流）—— 変異 1 本
    - 検査 TST-4209 `test/off-chat-delivery.test.ts` `a card with a native principal route gets no web copy`
  - PRM-1755 人への便をまとめて送るとき、本体は、名簿を引くのも、要る Web の会話を用意するのも、便を並べるのも、それぞれ 1 回の呼び出しで済ませる（上流、retired）—— 変異 0 本
  - PRM-1756 AI は、人の DM に届いた便の覚え書きを受け取る。それぞれに、届いた時刻と、誰の代わりに送られたかが付く。定期実行から来た便には、その番号・題・会話・どの回かも付く（上流、retired）—— 変異 0 本
  - PRM-1757 人の DM に届いた便の覚え書きでは、200 字より長い便は初めの 200 字に切って「…」を付け、短い便はそのまま渡す（上流、retired）—— 変異 0 本
  - PRM-1758 人の DM に届いた便の覚え書きに並ぶのは、多くても 5 通（上流、retired）—— 変異 0 本
  - PRM-1759 人の DM に届いた便の覚え書きに並ぶのは、求められた時刻より後に届いたものだけ。1 通も無ければ、覚え書きは渡らない（上流、retired）—— 変異 0 本
  - PRM-1760 AI が返事を書いているあいだ、文は来るたびにすぐ、返事の中での位置と一緒に渡される。文のまとまりの間の空の行も同じように渡され、新しいまとまりの知らせが続けて来ても 1 つしか入らない（上流、retired）—— 変異 0 本
  - PRM-1761 返事の文は、データベースが運べる大きさに分けて、本体のほかの台へ渡る。位置の順につなぐと、絵文字も制御文字もそのままの、元と同じ文になる（上流、retired）—— 変異 0 本
  - PRM-1762 書いている途中の返事が、本体の持っておける長さを超えると、古い方から手放す。その後の文の位置は、返事の初めから数えたままで、どこから先の文が残っているかも一緒に渡される（上流、retired）—— 変異 0 本
  - PRM-1763 回の道具の呼び出しと結果として返るのは、会話に残ったもののうち、その回を始めた便から、次の回を始める便の前まで。回の途中で、目標に向けて続けるよう AI に知らせが入っても、その後のものまで入る（上流）—— 変異 4 本
    - 検査 TST-4217 `test/run-tool-entries.test.ts` `a run's tool entries are read from the session, bounded by its turn and its viewer`
    - 検査 TST-4218 `test/run-tool-entries.test.ts` `a run's tool entries include rounds after a mid-run goal prompt and stop at the next run`
  - PRM-1765 回の道具の呼び出しと結果を途中まで持っている人は、その後のものだけを求められる（上流）—— 変異 1 本
    - 検査 TST-4218 `test/run-tool-entries.test.ts` `a run's tool entries include rounds after a mid-run goal prompt and stop at the next run`
  - PRM-1766 道具の呼び出しや結果が会話に残ると、その回を見ている人に、新しいものがあると知らせる（上流）—— 変異 1 本
    - 検査 TST-4219 `test/run-tool-entries.test.ts` `each tool entry nudges the run stream once it is durable`
  - PRM-1767 回がしたこと（道具の呼び出し、その結果、文のまとまりが始まった所）は、本体のどの台からも、記録した順に 1 つずつ、ほかの回のものを混ぜずに読める。まとまりが始まった所には、その段階と、返事の中での位置が残る（上流）—— 変異 5 本
    - 検査 TST-4220 `test/run-activity-store.test.ts` `append/list preserves arrival order and isolates runs`
    - 検査 TST-4221 `test/run-activity-store.test.ts` `list returns a copy — mutating it can't corrupt the store`
    - 検査 TST-4223 `test/postgres-run-activity-store.test.ts` `pg store: activity written by one instance is readable by another, in arrival order`
  - PRM-1781 回の結果は、会話をその会話の番号で示す。回が失敗し、本体が出どころのスレッドしか控えていなかったときも同じ（上流）—— 変異 2 本
    - 検査 TST-4246 `test/refused-session-uuid.test.ts` `getRun resolves the threadRef to the real UUID and builds the admin link from chatWebUrl`
    - 検査 TST-4247 `test/refused-session-uuid.test.ts` `getRun leaves an already-UUID refused sessionId untouched (no false rewrite)`
    - 検査 TST-4281 `test/refusal-admin-link-integration.test.ts` `a failed turn surfaces a refusal whose admin link points at the real session UUID`
  - PRM-1783 会話ができる前に回が失敗したとき、その結果は会話を示さず、スレッドを会話の番号として返すこともしない（上流）—— 変異 1 本
    - 検査 TST-4249 `test/refused-session-uuid.test.ts` `getRun drops an unresolvable threadRef sessionId (turn failed before its session existed)`
  - PRM-1788 回を見ている人には、返事の新しい部分が、本体が回を読み直すことなく届く。途中が抜けたら、本体は抜けた所を求め、その間に続きが届くたびに求め直すことはしない。本体が回を読んでいる間に届いた文は、回の新しい様子より先には送らず、同じ部分を 2 度は送らない（上流）—— 変異 5 本
    - 検査 TST-4262 `test/run-events.test.ts` `run events push deltas without snapshot polling and recover a separate worker's prefix`
    - 検査 TST-4263 `test/run-events.test.ts` `run events deliver a pending activity snapshot before subsequent text and recover held deltas`
  - PRM-1789 回を見始めた人には、それまでに記録された道具の呼び出しと結果が届き、その後の物も、新しい物があると本体が知ったときに 1 度ずつ届く。本体はその人の名で調べ、2 度目からは、最後に送った物より後に記録された物だけを読む（上流）—— 変異 4 本
    - 検査 TST-4264 `test/run-events.test.ts` `run events replay a run's recorded tool calls and results on first connect`
    - 検査 TST-4265 `test/run-events.test.ts` `run events forward tool items recorded after connect on refresh, exactly once each`
    - 検査 TST-4266 `test/run-events.test.ts` `refreshes read only tool items recorded after the last one sent`
  - PRM-1790 終わった回を開いた人には、道具の呼び出しと結果、回そのもの、最後に、回が終わったという印の順に届く。遅い接続のために本体が溜めておける量より多いときも同じ（上流）—— 変異 3 本
    - 検査 TST-4267 `test/run-events.test.ts` `a finished run replays its tool events and then RUN_FINISHED`
    - 検査 TST-4268 `test/run-events.test.ts` `a tool replay larger than the send buffer drains instead of dropping the connection`
    - 検査 TST-4269 `test/run-events.test.ts` `a final tool event larger than the send buffer is still followed by RUN_FINISHED`
  - PRM-1791 AI の考えは、回を見ている人に少しずつ届き、もう送った部分を、部分としてもう 1 度送ることはしない。途中が抜けたら、本体は送り終えた所より後を求める。その求めに載せる考えのまとまりは 8 つまで（上流）—— 変異 3 本
    - 検査 TST-4270 `test/run-events.test.ts` `run events forward reasoning per block, dedupe overlap, and catch up gaps through sync`
  - PRM-2040 OpenAI の鍵のある配備では、alice の音声入力は、alice 本人の名から作った識別の印を付けて録音を OpenAI に送り、alice の名で監査の記録に残る。alice になり代わって見ている管理者は 404 dictation_disabled になり、OpenAI には何も送られず、記録も残らない（AMATE）—— 変異 3 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4624 `test/outside-entrances.test.ts` `dictation sends a signed-in person's recording under their own name, and never for an administrator viewing as them`
  - PRM-2041 OpenAI の鍵のある配備では、alice の声の会話は、alice 本人の名から作った識別の印を付けて OpenAI に開かれ、alice の名で監査の記録に残る。alice になり代わって見ている管理者は 404 voice_disabled になり、OpenAI には何も送られず、記録も残らない（AMATE）—— 変異 3 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4625 `test/outside-entrances.test.ts` `a live voice session is opened under a signed-in person's own name, and never for an administrator viewing as them`
  - PRM-2066 共有した会話の写しに AI の投稿が載るのは、同じ回の中で、投稿の後に保存された記録が、届いたと示すとき。投稿より前の記録と、別の回の記録は数えず、回の番号の無い投稿は載らない（上流）—— 変異 3 本
    - 検査 TST-4652 `test/session-sharing.test.ts` `only a later same-turn receipt consumes a shared post`
  - PRM-2119 alice は画面から、自分が録音した会議にメモを書け、会議をそのメモとともに開ける。会議を共有されていない bob は、開こうとしても、メモを書こうとしても 404 not_found になり、何も書かれない。alice として見ている管理者が開こうとすると 404 meetings_disabled になる（AMATE）—— 変異 5 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4719 `test/outside-entrances.test.ts` `a person opens their own recorded meeting and keeps notes on it, and nobody else does`
  - **REQ-58 複数人の共有の会話で、AI は人どうしの議論を奪わない**（AMATE）
    - PRM-68 複数の人がいる Web の共有の会話では、AI の枠は集団向けになる（先に答える、短い、議論を導かず助ける）。1 人だけなら私的な枠のまま（AMATE）—— 変異 1 本、升 GRD-2
      - 検査 TST-372 `test/prompt-modes.test.ts` `a web conversation with several participants frames the reply for a group and keeps it short; one person alone, even in a channel scope, keeps the private frame`
      - 検査 TST-375 `test/prompt-modes.test.ts`
    - PRM-69 複数のメンバーがいる Web プロジェクトで、AI を @ で名指さないメッセージは、書いた人つきですべてのメンバーに残り、モデルを動かさない。選別したメッセージの承認済みの再生もそのままのメッセージで、拒否されたものは残さない（AMATE、retired）—— 変異 0 本
    - PRM-70 AI に @ なしでメッセージが届くのは、送った時点の AI の直前の返信が質問で終わり、その中のどこかで（表示名、ディレクトリ名、id のいずれかで）送り手を @ 名指ししているときだけである。部屋や他の人への質問には人が答える（AMATE、retired）—— 変異 0 本
    - PRM-71 複数の人が共有するプロジェクトでだけ、入力欄は AI に頼むを出し、これは下書きがすでに AI を名指していない限り、下書きに @<AI の名前> を付けて送る（AMATE、retired）—— 変異 0 本
    - PRM-72 プロジェクトのメンバーの役割は、そのメンバー本人かプロジェクトの持ち主だけが設定でき、監査され、名簿の版を動かさず、メンバーがプロジェクトか結びついたチャンネルを離れると消え、AI の名簿には何も許さない引用データとしてだけ届く。書けるのは Web UI だけで、エージェントの能力では書けない（AMATE、retired）—— 変異 0 本
    - PRM-73 プロジェクトの進行役 AI は、プロジェクトの持ち主だけが名付け・説明・指示でき、監査され、名簿の版を動かさず、方針に足すが上書きも権限付与もしない引用された指示としてだけ AI に届く。その返信には持ち主が付けた名前が付き、書けるのは Web UI だけである（AMATE、retired）—— 変異 0 本
    - PRM-75 プロジェクトの進行役は、保存時に、持ち主を含むプロジェクトのメンバーが名乗る名前を付けられない（AMATE、retired）—— 変異 0 本
    - PRM-76 プロジェクトの AI が動くモデルを選べるのはプロジェクトの持ち主だけである。設定の route と AI の実行時の道具は他の人を断り、メンバーのメッセージごとのモデル・努力・速度の選びは捨ててプロジェクトのモデルにし、画面はメンバーにはモデルを読み取り専用で見せ、断りは日本語で読める（AMATE、retired）—— 変異 0 本
    - PRM-77 プロジェクトの進行役は、直近 30 日の推定支出が持ち主の決めた上限に届くと答えをやめる。答えた回はすべて数え、人どうしの会話は数えず、上限は監査され、断りは日本語で読める（AMATE、retired）—— 変異 0 本
    - PRM-79 プロジェクトの持ち主がその記録係を決め、役割を保存するとき、プロジェクトの人々・AI の役割・アシスタント自身の名前のどれも衝突しない（AMATE、retired）—— 変異 0 本
    - PRM-80 プロジェクトの記録係として回を動かせるのはサーバーだけである。記録係の名前で、記録係自身のプロンプトと、問われた範囲だけの抜粋で答え、記録係自身の支出と上限に数え、記録係が決まっていなければ断る（AMATE、retired）—— 変異 0 本
    - PRM-81 プロジェクトの記録係は、会話が 30 分止まり、前の記録からの人のメッセージが 6 つ以上あるとき、その会話を 1 度記録する。返信は固定され、記録係の固定は最大 10 までで、記録係が外れた後は何も掃除しない（AMATE、retired）—— 変異 0 本
    - PRM-82 プロジェクトの記録係は、記録の中のすべての時刻と日付を、範囲内の最新のメッセージとともに人のブラウザが送ったタイムゾーンで書き、どのメッセージも送っていなければ UTC で書く。メッセージが残すのは有効なタイムゾーン名だけで、AI を呼ぶかどうかは問わない（AMATE、retired）—— 変異 0 本
    - PRM-85 プロジェクトの持ち主は、AI の役割を、設定を失わずに切ったり入れたりできる。切っている間、進行役はその役割として答えず、記録係は記録も掃除もされず、名前は予約されたままで、プロジェクトのページは切った役割を灰色にし、確認の後にだけ消す。入れ直すと、記録係の次の記録は切っていた間の発言も含める（AMATE、retired）—— 変異 0 本
    - PRM-331 Web の共有の会話では、すべての人のメッセージが、AI を呼ぶか、失敗するか、他の人の実行中の回に入るかにかかわらず、誰が書いたかを記録する。サインインに名前が無ければ名簿の名前で、id でも記録する。見る人は、サインインが結びつく id で見分けられ、自分のメッセージを右に、他の人のものをその名前（名前が分からなければ id）の下で左に、ファイルとともに見る。作者の無い古いメッセージは右のままである（AMATE）—— 変異 30 本
      - 検査 TST-1371 `plugins/web-ui/test/group-chat-speakers.test.ts`
      - 検査 TST-1372 `plugins/web-ui/test/group-chat-speakers.test.ts` `in a group chat, the viewer's messages stay on the right and other people's sit on the left under their name`
      - 検査 TST-1374 `plugins/web-ui/test/group-chat-speakers.test.ts` `the viewer is told apart by the id their sign-in is linked to as well as by the sign-in itself`
      - 検査 TST-1375 `plugins/web-ui/test/group-chat-speakers.test.ts` `another person's attachments sit on the left with their message, and the viewer's stay on the right`
      - 検査 TST-1376 `test/group-chat-speakers.test.ts` `a message another member puts into a running turn records that member, not the one who started it`
      - 検査 TST-1377 `test/group-chat-speakers.test.ts` `a message whose turn fails before the model records it still records who wrote it`
      - 検査 TST-1378 `test/personal-model-account.test.ts` `the account status names the person by the id their sign-in is linked to, so the screen can tell its own messages`
      - 検査 TST-1381 `test/group-chat-speakers.test.ts` `a message another member puts into a running turn without a request still records that member`
      - 検査 TST-1382 `plugins/web-ui/test/group-chat-speakers.test.ts` `another person's message put into a running turn sits on the left under their name, with its time`
      - 検査 TST-1384 `test/group-chat-speakers.test.ts` `a message another member put in without a request is replayed under their name once the turn has ended`
      - 検査 TST-1387 `test/agent-run-steering.test.ts` `a steer is recorded under the person the signal names, as core prepared them`
      - 検査 TST-1388 `test/wake-steering.test.ts` `a mid-turn message from a DIFFERENT person carries its author and is durably recorded`
      - 検査 TST-1389 `test/wake-steering.test.ts` `reverse race: an addressed mention steers into the live ambient run, not a second reply`
      - 検査 TST-1390 `test/group-chat-speakers.test.ts` `a cold start replays another member's message put into a running turn as theirs, with its screening notice`
      - 検査 TST-1924 `test/personal-model-account.test.ts` `account API binds choice to the signed-in person, preserves connections, fails closed after disconnect, and moves off a disconnected account`
      - 検査 TST-2101 `test/agent-run-steering.test.ts` `a steer is recorded as the person wrote it, with their name only in what the model reads`
      - 検査 TST-2102 `test/group-chat-speakers.test.ts` `a reader of a public channel who puts a message into its running turn is recorded under their directory name`
      - 検査 TST-2103 `test/group-chat-speakers.test.ts` `an ambient wake beside a live ambient run someone asked for is not recorded as that person's`
    - PRM-350 プロジェクトの進行役に、持ち主を含むプロジェクトのメンバーが名乗る名前を付けようとしたときの断りは、日本語で読める（AMATE、retired）—— 変異 0 本
    - PRM-351 プロジェクトの記録係を設定できるのはプロジェクトの持ち主だけで、ほかの誰かが設定したときの断りと、役割の名前がプロジェクトの人々・AI の役割・アシスタント自身のどれかの名前とぶつかるときの断りは、日本語で読める（AMATE、retired）—— 変異 0 本
    - PRM-352 プロジェクトの記録係は、会話の範囲ごとに、巡回や再起動をまたいでも 1 度だけ実行し、成功したときだけ印を動かし、失敗の後は間を置く（AMATE、retired）—— 変異 0 本
    - PRM-353 プロジェクトの記録係は、記録の中に、時刻と日付を書くタイムゾーンを名指し、どのメッセージも持たなければ UTC と書く（AMATE、retired）—— 変異 0 本
    - PRM-354 プロジェクトの AI の役割を切ったり入れたりできるのはプロジェクトの持ち主だけで、メンバーが役割と同じ名前を持つようになった後でも同じであり、すべての切り替えは監査される（AMATE、retired）—— 変異 0 本
    - PRM-1011 既定のテナントがなくテナントの claim が 2 つのテナントを名指すとき、プロジェクトの記録係の 1 回の巡回は、それぞれのテナントに結んで、そのプロジェクトを 1 度ずつ読む（AMATE、retired）—— 変異 0 本
  - **REQ-142 群れ（swarm: 1 つの会話の AI が、子の AI をまとめて起こし、仕事を分けて渡す仕組み）は、停止した子に仕事を渡さず、走っていない回や受け持ちの替わった回や会話の外からの操作を断り、切った群れと期限の切れた群れでは新しい仕事を受けず、同じ求めのやり直しで子と伝言（群れの中で送り合う文）を増やさない**（上流）
    - 面: `route:POST /v1/swarm`、`route:POST /v1/sessions/:id/swarm`、`sweeper:swarm-outbox`
    - PRM-276 群れの子を一時停止すると、その子には伝言が渡らず、再開すると渡り、停止した子は再開できず、停止した子のまだ始まっていない回は取り下げられ、120 の子がいても、根の直下の子を一時停止しても停止しても、どの子にも伝言は渡らない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-1135 `test/swarm-board-controls.test.ts` `pausing holds delivery, resuming releases it, and stopping is terminal`
      - 検査 TST-1137 `test/swarm-board-controls.test.ts` `pausing and stopping the root's direct children cascades across a 120-worker swarm`
    - PRM-277 群れを操る AI の求め（群れを見る・子を起こす・伝言を送る・伝言を読む・文脈を変える）は、走っている回からだけ受け、待っている回・終わった回・失敗した回・受け持ちの時間が切れた回からの求めは断り、受け付けた後に受け持ちが別の側に替わった回は、最初の子を起こして群れを作ることができず、群れを見る求めは、別の会話・別の人・別の持ち主を名乗るときと、回の番号が無いときは断り、群れの仕組みに渡された範囲の判定が認めないと答えた人の、群れを見る求めと伝言を読む求めは断り、伝言を待って読む求めは、待っている間に判定の答えが変わっても断り、人が足されて参加者の変わった会話からの、伝言を読む求めは断り、人が足されて参加者の変わった子の会話は、全員あての伝言の宛先から外れ、群れの伝言を読めない（上流）—— 変異 2 本、升 GRD-1・GRD-2
      - 検査 TST-1140 `test/swarms.test.ts` `every agent swarm operation requires a running persisted run with a live lease`
      - 検査 TST-1141 `test/swarms.test.ts` `unrelated sessions, forged capabilities, and revoked scope membership fail closed`
      - 検査 TST-1142 `test/swarms.test.ts` `eligible recipients exclude a session whose roster changes`
      - 検査 TST-1143 `test/swarm-simplification.test.ts` `a replaced run cannot commit the initial pool after admission`
      - 検査 TST-1257 `test/swarm-simplification.test.ts` `waiting reads reauthorize after sleeping and separate requests never cache authorization`
    - PRM-278 期限の切れた群れは、それまでの伝言を読めるが、新しい子も伝言も受けず、回も作らない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-1144 `test/swarms.test.ts` `expired swarms retain readable history but cannot reserve or wake more work`
    - PRM-279 同じ求めの番号で子を起こす求めは、同時に送っても、書き込んだ後に書き込みの返事が失われてやり直しても、起こし直した本体から送っても、同じ子にまとまって子を余分に取らず、同じ求めの番号で伝言を送る求めは、同時に送っても同じ伝言にまとまり、どちらの求めも、同じ番号で中身を変えると断り、伝言を渡す途中で起こし直した本体の見回りが前の見回りと重なっても、子の回を 2 度作らず、子を起こす伝言の数と伝言の数が上限に届くと、それを超える求めは断る（上流）—— 変異 1 本、升 GRD-2・GRD-7
      - 検査 TST-1151 `test/swarms.test.ts` `spawn and send retry keys are idempotent and reject conflicting payloads`
      - 検査 TST-1152 `test/swarms.test.ts` `restart between enqueue and outbox acknowledgement does not redeliver`
      - 検査 TST-1153 `test/swarms.test.ts` `notification and message budgets include initial work and prevent recursion loops`
      - 検査 TST-1154 `test/swarm-simplification.test.ts` `lost initial commit acknowledgment retries without duplicating reservations`
      - 検査 TST-1155 `test/swarm-regressions.test.ts` `same initial request and settings can be retried without reserving more workers`
    - PRM-357 群れの根の会話（群れを起こした会話）は停止できず、子は自分と自分の下の子しか操れず、群れの Web の画面の口は、群れを見る求めと子を操る求めだけを、本人の署名を付けて AMATE の本体に渡し、子を起こす求めと伝言を送る求めと子の文脈を変える求めは、本体に渡さずに断る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1135 `test/swarm-board-controls.test.ts` `pausing holds delivery, resuming releases it, and stopping is terminal`
      - 検査 TST-1136 `test/swarm-board-controls.test.ts` `a worker cannot control a sibling`
    - PRM-358 運用者が群れを切ると（SWARMS_ENABLED=false。ほかの裏の仕事は切れず、入り切りとして読めない値は設定を読むときに断る）、群れの伝言の回と、群れの子の会話への人の回は、モデルを呼ばずに 1 度で失敗して終わり、群れの伝言の回は、会話に失敗の知らせを書かず、送り出しも作らない（上流）—— 変異 6 本、升 GRD-9
      - 検査 TST-1146 `test/swarm-orchestrator.test.ts` `disabled swarms park queued notifications once without running the model or writing failures`
      - 検査 TST-1148 `test/swarm-settings.test.ts` `operators can disable swarms without changing other background work`
    - PRM-548 POST /v1/swarm は、memberId、swarmId、actorId、sessionId、threadRef、scopeId、runId、senderId、swarm、origin、claims、sandboxId を足す spawn・send・context の本文に 400 を返す（上流）—— 変異 1 本
      - 検査 TST-1954 `test/swarm-api.test.ts` `swarm HTTP rejects body identity selectors and completed capabilities while allowing arbitrary context keys`
    - PRM-605 subagents open（open システムコール）は、セッション swarm:root:worker と、swarm root の swarm の通知を運ぶ回のセッション room から、ok でないと答える（上流）—— 変異 1 本
      - 検査 TST-2030 `test/session-syscalls-mail.test.ts` `session tools cannot bypass swarm worker admission or message budgets`
    - PRM-1108 人が始めた群れでは、ほかの参加者の回は、仕事を送る・便を置く・目標を渡す・子を起こすのどれもできず、どれも断られ、群れは子の数を変えず、その参加者の便を持たず、その参加者の文で子の回は始まらない。その参加者も群れを見ることはできる（AMATE）—— 変異 1 本
      - 検査 TST-3097 `test/swarm-owner-directs.test.ts` `another participant's turn cannot send, assign goals to or spawn workers in a person's swarm`
      - 検査 TST-3098 `test/swarm-owner-directs.test.ts`
    - PRM-1443 SWARM_DEFAULTS が無ければ、loadConfig は AMATE に組み込みの群れの設定を使い、伝言・知らせ・子を起こす求めの数と寿命の上限は付けない。SWARM_DEFAULTS があれば、そこに書いた値を使い、残りは組み込みの値のままにする。JSON のオブジェクトでない値、知らない設定の名前、1 より小さい数は断る（上流）—— 変異 6 本
      - 検査 TST-3552 `test/swarm-settings.test.ts` `backend defaults validate every setting and preserve unspecified defaults`
      - 検査 TST-3553 `test/swarm-settings.test.ts` `budget settings are optional, off by default, and honored from SWARM_DEFAULTS`
    - PRM-1772 Slack のボットが始めた回では、AI は、群れの計算機のファイルを便に添えられない。計算機を名指ししても、それが既定の計算機でも同じ。そのボットだけが指図し、人が計算機を使っていない群れは別。人の回では添えられる（上流）—— 変異 3 本
      - 検査 TST-4232 `test/reach-files.test.ts` `refuses a Slack bot's turn a swarm computer it may not use, named by sandbox_id or as the default`
    - PRM-1849 本体は、仕事の待っている群れを、いくつもの組織から、それぞれの組織と一緒に、id の順で、決まった数までまとめて拾う。前に止めた id の後から続けることもでき、待っている仕事の無い群れは拾わない（上流）—— 変異 4 本
      - 検査 TST-4354 `test/tenant-background-loops.test.ts` `selects each tenant's pending swarms with their tenant`
    - PRM-2052 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分の会話の群れの子を、一時停止・再開・停止でき、停止した子を再開しようとすると 400 になる。その会話を見られない bob は 403 になり、子は変わらない。alice でも、この道で新しい子を起こすことと、会話そのものの AI を停止することは 400 になる（AMATE）—— 変異 6 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4637 `test/app-connection-entrances.test.ts` `a person pauses, resumes and stops the workers of a chat they can see, and nothing more`
  - **REQ-150 新しい会話の画面の提案（AI が次にできることを示す）**（上流）
    - PRM-1042 parseSuggestedActivities は、無い・空・空白だけ・[] の値では活動を返さない。設定した活動は、title の前後の空白を除き、関係の無い secret の欄を捨てて返す。JSON でない値・{}・null・null の項目・重なる活動・icon <script>・空白だけの prompt・66 文字の title・1201 文字の prompt・id ../private・13 個の活動・20001 文字の値は、「WEB_UI_SUGGESTED_ACTIVITIES must be a JSON array of up to 12 unique activities with id, title, prompt, and icon」で断る。icon の 🛠️・👩🏽‍💻・📊・🇺🇸・1️⃣・yc は受け、hello・📊📚・<img src=x>・URL・「📊 text」は断る（上流）—— 変異 16 本
      - 検査 TST-2811 `plugins/web-ui/test/suggested-activities.test.ts` `suggested activities are off unless explicitly configured`
      - 検査 TST-2812 `plugins/web-ui/test/suggested-activities.test.ts` `configured activities preserve order and discard unrelated fields`
      - 検査 TST-2813 `plugins/web-ui/test/suggested-activities.test.ts` `invalid configuration fails without echoing its contents`
      - 検査 TST-2814 `plugins/web-ui/test/suggested-activities.test.ts` `icons accept a single emoji or the YC mark, never arbitrary text or markup`
  - **REQ-152 会話のピン（会話に留めておく項目）**（上流）
    - PRM-2000 仕事を渡した先の AI の会話ではない会話に結ばれた、人の能力トークンで POST /v1/pins にメモを送ると、そのメモは、トークンの本人が留めた物としてその会話に留まり、GET /v1/pins の一覧に出る。DELETE /v1/pins/:id で外すと一覧から消え、同じピンをもう一度外そうとすると 404 を返す（上流）—— 変異 4 本
      - 検査 TST-4570 `test/session-pins.test.ts` `pins a free-text note and lists it`
      - 検査 TST-4571 `test/session-pins.test.ts` `unpins an item`
    - PRM-2001 POST /v1/pins に会話の中の便の番号（seq）を送ると、その便が留まり、返事にはその便の文の下見が付く。会話に無い番号には 404 entry_not_found を返す（上流）—— 変異 2 本
      - 検査 TST-4572 `test/session-pins.test.ts` `pins a transcript entry by seq with a preview`
      - 検査 TST-4573 `test/session-pins.test.ts` `rejects a seq that doesn't exist`
    - PRM-2002 POST /v1/pins は、会話に結ばれていない能力トークンには 400 no_conversation を、メモも便の番号も無い求めには 400 を返す（上流）—— 変異 2 本
      - 検査 TST-4574 `test/session-pins.test.ts` `rejects a token not bound to a conversation`
      - 検査 TST-4575 `test/session-pins.test.ts` `rejects an empty pin`
    - PRM-2003 1 つの会話に留められるのは 50 個まで。その次の POST /v1/pins には 409 pin_limit を返す（上流）—— 変異 2 本
      - 検査 TST-4576 `test/session-pins.test.ts` `caps pins per conversation`
    - PRM-2004 Slack の DM で人が書いた便を番号で留めると、その DM の相手の Slack アプリを通して、Slack の側でもその便を留めるよう頼む。ピンを外すと、Slack の側でも外すよう頼む（上流）—— 変異 3 本
      - 検査 TST-4577 `test/session-pins.test.ts` `mirrors an entry pin to a native Slack pin in a DM — and only there`
    - PRM-2005 ピンを留めた監査の行と、外した監査の行は、どちらも、使われた能力トークンの本人を名指す（AMATE）—— 変異 2 本
      - 検査 TST-4578 `test/session-pins.test.ts` `pinning and unpinning each leave an audit row naming who did it`
      - 検査 TST-4579 `test/session-pins.test.ts`
  - **REQ-188 2 人以上のプロジェクトの会話で、誰の発言かを記録し、他人の発言を左に名前つきで出す**（AMATE）
    - PRM-804 GET /me は、サインインした人に等しい principalId を返し、admin-alice が carol になりすましているあいだは carol を返す（AMATE）—— 変異 1 本
      - 検査 TST-2332 `test/web-me.test.ts` `/me describes the signed-in person, the company and the web app's settings, in the relay's shape`
      - 検査 TST-2333 `test/web-me.test.ts` `an impersonating admin sees the target's /me, marked as impersonated and without analytics or error reporting`
      - 検査 TST-2336 `test/web-me.test.ts`
  - **REQ-189 AI が黙って終えると決めた行（finish_silently・stay_silent）は、会話に出さず、道具の数にも入れない**（AMATE）
    - PRM-1310 Web の作業の列は、finish_silently と stay_silent の呼び出しと結果を行にせず、試したほかの道具（execute）の呼び出しと結果は行に並べる（AMATE）—— 変異 2 本
      - 検査 TST-3372 `plugins/web-ui/test/timeline.test.ts` `the tools that only end a turn quietly never become a row the reader has to decode`
      - 検査 TST-3381 `plugins/web-ui/test/timeline.test.ts`
    - PRM-1311 隠した起こし（wake）の回が finish_silently で黙って終わると、Web の会話の履歴はその回を空の返事 1 つにし、その作業には実際に使った道具（試した background の呼び出しと結果）を残して、finish_silently の呼び出しと結果を落とす（AMATE）—— 変異 2 本
      - 検査 TST-3373 `plugins/web-ui/test/history-posts.test.ts` `a silent wake keeps its real tool work but drops the finish_silently call`
      - 検査 TST-3382 `plugins/web-ui/test/history-posts.test.ts`
  - **REQ-190 高度なプロンプトインジェクション（符号化した命令・見えない文字・同形の文字・画像の URL での持ち出し）で試験する**（AMATE、planned）
  - **REQ-192 AI が書いて画面に出す名前と目的の文は、読む人の言語で書き、読む人が何人もいれば会話の大半の言語で書く**（AMATE）
    - PRM-1010 DEFAULT_LANGUAGE が ja のとき、持ち主の既存の管理された suggested-activities の cron の task は、持ち主が次に新しいチャットを開くときに、「Write every title and prompt in Japanese.」の行が足され、持ち主が書き換えた task は書かれたままである（AMATE）—— 変異 1 本
      - 検査 TST-2687 `test/suggested-activities.test.ts` `the deployment language reaches the task of an existing managed cron`
      - 検査 TST-2688 `test/suggested-activities.test.ts`
    - PRM-1120 DEFAULT_LANGUAGE が ja のとき、受信箱の予定の発火が判定の模型に渡す指示は「Write reason in Japanese.」の行で終わる。DEFAULT_LANGUAGE が無いときは、その行は渡らない（AMATE）—— 変異 2 本
      - 検査 TST-3110 `test/departed-owner-automation.test.ts` `the deployment language reaches the instructions a scheduled inbox fire gives the verdict model`
      - 検査 TST-3111 `test/departed-owner-automation.test.ts`
    - PRM-1520 会社の言葉を日本語に決めると、AI は、相手がほかの言葉で書かないかぎり日本語で返すよう指示される（AMATE）—— 変異 3 本
      - 検査 TST-3739 `test/reply-language.test.ts`
      - 検査 TST-3740 `test/reply-language.test.ts` `a configured language asks the model to reply in it`
      - 検査 TST-3741 `test/reply-language.test.ts` `no configured language leaves the prompt as it was`
      - 検査 TST-3742 `test/reply-language.test.ts` `a language with no name mapped is ignored rather than guessed at`
      - 検査 TST-3743 `test/reply-language.test.ts` `DEFAULT_LANGUAGE reaches config`
  - **REQ-205 共有の写しを取り消す**（AMATE、planned）
  - **REQ-206 共有の写しを直す・持ち主を移す・書き出す**（AMATE、planned）
  - **REQ-332 AI の印で会話の一覧を読むと、印の人の会話だけが出て、印の無い求めは断られる**（上流）
    - PRM-750 GET /v1/conversations は、能力トークンのないソース署名つきの呼び出しに 401 を返し、U1 のトークンでは U1 の Web の会話を一覧して U2 のものは一覧しない（AMATE）—— 変異 3 本
      - 検査 TST-2261 `test/agent-conversations-route.test.ts` `a server-signed call without a capability token is not answered as an agent's conversation list`
      - 検査 TST-2262 `test/agent-conversations-route.test.ts` `lists only the actor's own conversations`
      - 検査 TST-2268 `test/agent-conversations-route.test.ts`
  - **REQ-338 ペルソナは作った人と役のある人にだけ一覧に出て、役の無い人には中身を見せず、会話にも付けさせない**（上流）
    - PRM-795 personas.list は、personas の旗が切れている U_ALICE に disabled を返す（AMATE、retired）—— 変異 0 本
    - PRM-796 personas の旗が入っていて Ada への役割を持たない U_BOB への、U_ALICE の persona Ada の personas.detail は、not_found を返す（AMATE、retired）—— 変異 0 本
    - PRM-797 personas.create は、personas の旗が切れているあいだ U_ALICE に disabled を返し、入った後も彼女は persona を持たない（AMATE、retired）—— 変異 0 本
    - PRM-803 U_ALICE の persona Ada の personas.assign は、Ada への役割を持たない U_BOB の DM と、役割を持たない U_DAVE に not_found を返し、U_DAVE の DM は persona を持たないままである（AMATE、retired）—— 変異 0 本
    - PRM-920 personas.list は、U_ALICE の persona Ada への役割を持たない U_BOB に、チャンネル C_PERSONA だけが Ada を読むあいだも含めて、空の一覧で ok を返し、Ada に属するスキルは、Ada への役割を持たない U_CAROL が見られるスキルに入らない（AMATE）—— 変異 1 本
      - 検査 TST-2323 `test/personas.test.ts` `the creator owns the personas they make and others cannot see them`
      - 検査 TST-2325 `test/personas.test.ts` `a conversation's persona shapes the turn only for people who hold a role on it`
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2532 `test/personas.test.ts` `skills written into a persona show for everyone with a role on it, and nobody else`
    - PRM-921 GET /v1/personas/:id/versions は、personas の旗が入っていて U_ALICE の persona Ada への役割を持たない U_DAVE に 404 not_found を返し、Ada を読む U_CAROL に version 1 つきで 200 を返す（AMATE、retired）—— 変異 0 本
    - PRM-960 GET /v1/personas は、U_ALICE の persona Ada への役割を持たない U_DAVE に persona なしで 200 を、Ada を読む U_CAROL に役割 read つきで Ada を一覧して 200 を返す（AMATE）—— 変異 3 本
      - 検査 TST-2609 `test/personas.test.ts` `over HTTP, the persona list shows nothing to someone with no role`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4779 `test/persona-access-entrances.test.ts` `PRM-960: GET /v1/personas answers 200 with no personas to U_DAVE, who holds no role on U_ALICE's persona Ada, and 200 listing Ada with the role read to U_CAROL, who reads Ada`
    - PRM-961 U_ALICE の persona Ada の GET /v1/personas/:id は、Ada への役割を持たない U_DAVE に 404 not_found を、Ada を読む U_CAROL に Ada と役割 read つきで 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2610 `test/personas.test.ts` `over HTTP, a persona's page answers not found to someone with no role on it`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4780 `test/persona-access-entrances.test.ts` `PRM-961: GET /v1/personas/:id of U_ALICE's persona Ada answers 404 not_found to U_DAVE, who holds no role on Ada, and 200 with Ada and the role read to U_CAROL, who reads Ada`
    - PRM-962 POST /v1/personas は、persona を持たない U_EVE に 201 を返し、U_EVE と新しい persona を名指す persona.create の監査の行を 1 つ書く（AMATE）—— 変異 3 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2611 `test/personas.test.ts` `over HTTP, creating a persona writes one audit row naming its maker`
    - PRM-969 U_ALICE の persona Ada の PUT /v1/sessions/:id/persona は、U_CAROL が見られない U_ALICE の DM について Ada を読む U_CAROL に、また U_DAVE 自身の DM について Ada への役割を持たない U_DAVE に 404 not_found を返し、どちらの DM も persona を持たず、session.persona.set の監査の行も書かれない。U_ALICE の DM への U_ALICE の PUT は 200 を返し、その DM は Ada をまとい、U_ALICE とその DM を名指す行が 1 つ書かれる（AMATE）—— 変異 2 本
      - 検査 TST-2618 `test/personas.test.ts` `over HTTP, putting a persona on a conversation the caller cannot see is refused and leaves it without one`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4785 `test/persona-access-entrances.test.ts` `PRM-969: PUT /v1/sessions/:id/persona with U_ALICE's persona Ada answers 404 not_found to U_CAROL, who reads Ada, for U_ALICE's DM, which U_CAROL cannot see, and to U_DAVE, who holds no role on Ada, for U_DAVE's own DM; both DMs keep no persona and no session.persona.set audit row is written, while U_ALICE's PUT on U_ALICE's DM answers 200, the DM wears Ada and one row names U_ALICE and that DM`
    - PRM-1480 ペルソナの持ち主は、ペルソナを持つ人の設定でチャンネルかグループに留められる。留めたチャンネルはペルソナの詳細に出て、そこで始まるメンバーの会話は、別のペルソナを付けられた会話を除き、外すまでそのペルソナをまとう。人に留めることと、別のペルソナが留まっているチャンネルに留めることは断られる（AMATE）—— 変異 2 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-3610 `test/personas.test.ts` `a persona pinned in a channel is worn by every conversation there until it's unpinned`
    - PRM-1491 チャンネルの会話が AI の人格（ペルソナ）を使っているとき、その人格を使う権利のない人は、それを付けることも、外すことも、別の人格に替えることもできない。共有された人は外せる。人格が消されたあとはだれでも替えられ、自分の DM ではいつでも外せる（AMATE）—— 変異 3 本
      - 検査 TST-3638 `test/persona-worn-turn-access.test.ts`
      - 検査 TST-3639 `test/persona-worn-turn-access.test.ts` `a channel member with no role on the worn persona can neither put it on nor take it off`
      - 検査 TST-3640 `test/persona-worn-turn-access.test.ts` `a channel member with no role on the worn persona cannot swap it for a persona of their own`
      - 検査 TST-3641 `test/persona-worn-turn-access.test.ts` `a decision rule does not swap the worn persona on a message from someone who cannot use it`
      - 検査 TST-3642 `test/persona-worn-turn-access.test.ts` `a decision rule does not swap the stored persona on a message that arrives through the main bot`
      - 検査 TST-3643 `test/persona-worn-turn-access.test.ts` `a person can always take a persona off their own DM, even after losing their role on it`
    - PRM-1492 人格を使って AI が動いている途中に、その人格を使う権利のない人が送った言葉は、その仕事に混ざらない。止めることは、会話にいる人ならだれでもできる（AMATE）—— 変異 2 本
      - 検査 TST-3638 `test/persona-worn-turn-access.test.ts`
      - 検査 TST-3644 `test/persona-worn-turn-access.test.ts` `a message from someone who cannot use the persona the conversation wears does not join its running turn`
      - 検査 TST-3645 `test/persona-worn-turn-access.test.ts` `a message from someone who cannot use the persona a run was started with does not join it`
      - 検査 TST-3646 `test/persona-worn-turn-access.test.ts` `anyone in the conversation can still stop a running turn that wears a persona they cannot use`
  - **REQ-339 ペルソナの編集は書く人以上、共有先の変更と削除は持ち主だけができ、断られた変更はペルソナを変えない**（上流）
    - PRM-798 読み取りだけを持つ U_CAROL への、U_ALICE の persona Ada の personas.update は、forbidden を返し、Ada の詳細は元のままである（AMATE、retired）—— 変異 0 本
    - PRM-799 書き込みを持つ U_BOB への、U_ALICE の persona Ada の personas.setAccess は、forbidden を返し、アクセスを含む Ada の詳細は元のままである（AMATE、retired）—— 変異 0 本
    - PRM-800 書き込みを持つ U_BOB への、U_ALICE の persona Ada の personas.remove は、forbidden を返し、付けた鍵を含む Ada の詳細は元のままである（AMATE、retired）—— 変異 0 本
    - PRM-922 personas.restore は、Ada を読むだけの U_CAROL が version 1 を復元するときは forbidden を、書き手の U_BOB が Ada が持ったことのない version 9 を復元するときは not_found を返し、U_BOB のその後の version 1 の復元は version 4 を作るので、断られた復元は version を足していない（AMATE）—— 変異 2 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2518 `test/personas.test.ts` `every edit that changes a persona is a version anyone with a role can read, and writers can roll back`
    - PRM-963 U_ALICE の persona Ada の PATCH /v1/personas/:id は、Ada を読むだけの U_CAROL に 403 forbidden を返し、Ada の詳細を元のままにして persona.update の監査の行を書かず、書き手の U_BOB は新しい説明つきで 200 を得て、U_BOB と Ada を名指す persona.update の行が 1 つ書かれる（AMATE）—— 変異 1 本
      - 検査 TST-2612 `test/personas.test.ts` `over HTTP, a reader's edit of a persona is refused, changes nothing and writes no audit row`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4781 `test/persona-access-entrances.test.ts` `PRM-963: PATCH /v1/personas/:id of U_ALICE's persona Ada answers 403 forbidden to U_CAROL, who only reads Ada, leaves Ada's detail as it was and writes no persona.update audit row, while U_BOB, a writer, gets 200 with the new description and one persona.update row naming U_BOB and Ada`
    - PRM-964 U_ALICE の persona Ada の DELETE /v1/personas/:id は、書き手の U_BOB に 403 forbidden を返し、Ada の詳細を元のままにして persona.delete の監査の行を書かず、持ち主の U_ALICE は deleted true で 200 を得て、Ada は消え、U_ALICE と Ada を名指す persona.delete の行が 1 つ書かれる（AMATE）—— 変異 1 本
      - 検査 TST-2613 `test/personas.test.ts` `over HTTP, a writer's delete of a persona is refused, changes nothing and writes no audit row`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4782 `test/persona-access-entrances.test.ts` `PRM-964: DELETE /v1/personas/:id of U_ALICE's persona Ada answers 403 forbidden to U_BOB, a writer, leaves Ada's detail as it was and writes no persona.delete audit row, while U_ALICE, the owner, gets 200 with deleted true, Ada is gone and one persona.delete row names U_ALICE and Ada`
    - PRM-965 U_ALICE の persona Ada の POST /v1/personas/:id/versions/:version/restore は、Ada を読むだけの U_CAROL が version 1 を復元するときに 403 forbidden を、書き手の U_BOB が Ada が持ったことのない version 9 を復元するときに 404 not_found を返し、Ada の詳細は元のままである。U_BOB の version 1 の復元は、その後 version 3 と version 1 の指示つきで 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2614 `test/personas.test.ts` `over HTTP, a reader's roll-back and a roll-back to a version the persona never had are refused and change nothing`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4783 `test/persona-access-entrances.test.ts` `PRM-965: POST /v1/personas/:id/versions/:version/restore of U_ALICE's persona Ada answers 403 forbidden to U_CAROL, who only reads Ada, restoring version 1, and 404 not_found to U_BOB, a writer, restoring version 9, which Ada never had, and Ada's detail stays as it was; U_BOB's restore of version 1 then answers 200 with version 3 and the instructions of version 1`
    - PRM-966 U_ALICE の persona Ada に U_CAROL への write を与える PUT /v1/personas/:id/access は、書き手の U_BOB に 403 forbidden を返し、Ada の詳細を元のままにして persona.access.set の監査の行を書かず、持ち主の U_ALICE からの同じ変更は 200 を返し、U_CAROL に write を与えて、U_ALICE と Ada を名指す行を 1 つ書く（AMATE）—— 変異 1 本
      - 検査 TST-2615 `test/personas.test.ts` `over HTTP, a writer's change to who holds a persona is refused, changes nothing and writes no audit row`
      - 検査 TST-4778 `test/persona-access-entrances.test.ts`
      - 検査 TST-4784 `test/persona-access-entrances.test.ts` `PRM-966: PUT /v1/personas/:id/access on U_ALICE's persona Ada that gives U_CAROL write answers 403 forbidden to U_BOB, a writer, leaves Ada's detail as it was and writes no persona.access.set audit row, while the same change from U_ALICE, the owner, answers 200, gives U_CAROL write and writes one row naming U_ALICE and Ada`
    - PRM-1023 U_ALICE の persona Ada について、persona のサービスは次のとおり答える。Ada への役割を持たない次の呼び手には not_found を返す。U_BOB への personas.detail は not_found を返す。personas.assign は、U_BOB の DM と U_DAVE の DM について not_found を返し、U_DAVE の DM は persona を持たないままである。GET /v1/personas/:id/versions は、U_DAVE に 404 not_found を返し、Ada を読む U_CAROL には version 1 つきで 200 を返す。Ada への役割を持つ次の呼び手には forbidden を返す。読み取りだけを持つ U_CAROL への personas.update と、書き込みを持つ U_BOB への personas.setAccess、personas.remove、U_ALICE が付けた付与の personas.detachCredential は forbidden を返し、この 4 つのどの後も、アクセスと付けた鍵を含む Ada の詳細は元のままである。U_BOB 自身の保存した鍵を付ける personas.attachCredential は、読み取りを持つあいだの U_BOB にも、書き込みを持つあいだの U_BOB にも forbidden を返し、読み取りのもとでの断りの後、U_BOB の鍵は Ada に付いておらず、書き込みのもとでの断りの後、Ada の詳細は元のままである（AMATE）—— 変異 14 本
      - 検査 TST-2323 `test/personas.test.ts` `the creator owns the personas they make and others cannot see them`
      - 検査 TST-2324 `test/personas.test.ts` `readers chat, writers edit, only owners share, and the last owner cannot be removed`
      - 検査 TST-2325 `test/personas.test.ts` `a conversation's persona shapes the turn only for people who hold a role on it`
      - 検査 TST-2326 `test/personas.test.ts` `credentials attached by an owner reach every writer's turn that uses the persona, and leave with it`
      - 検査 TST-2327 `test/personas.test.ts` `a refused persona call changes nothing: no persona, edit, access, credential or conversation persona`
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-2519 `test/personas.test.ts` `a persona's version history answers not found to someone who holds no role on it`
    - PRM-1742 ペルソナの、動いている最後の持ち主がいなくなると、本体は、組織の動いている管理者を持ち主に加える。ほかの人の使える範囲はそのままで、いなくなった持ち主も持ち主のまま残る。監査の記録には、ペルソナと管理者の名の入った 1 行が残る（上流）—— 変異 4 本
      - 検査 TST-4201 `test/persona-handover.test.ts` `a persona's last active owner leaving hands it to the default admin, and offboarding names only the handovers it causes`
    - PRM-1743 組織の管理者（org admin）が人を外す前の下見には、それで動いている持ち主がいなくなるペルソナだけが、渡る先の管理者の名と一緒に並び、まだ何も渡らない。もともと動いている持ち主のいないペルソナと、ほかに動いている持ち主のいるペルソナは並ばない。外れるのが管理者なら、その人ではなく別の管理者の名が出る。外すと、名の出た管理者が持ち主になる（上流）—— 変異 5 本
      - 検査 TST-4201 `test/persona-handover.test.ts` `a persona's last active owner leaving hands it to the default admin, and offboarding names only the handovers it causes`
      - 検査 TST-4202 `test/persona-handover.test.ts` `offboarding skips a leaving default admin, and a persona with an owner who stays is not handed over`
    - PRM-1744 ペルソナを使える人の変更は、持ち主が、そのペルソナ自身・無いペルソナ・無効にされた人・チャンネルのどれかだけになるなら断る（上流）—— 変異 4 本
      - 検査 TST-4203 `test/persona-handover.test.ts` `a persona access change that would leave no active owner is refused`
    - PRM-1745 ペルソナは、別のペルソナを持ち主にできる。持ち主のペルソナに動いている持ち主がいるあいだは、どちらも管理者へは渡らない。その人だけが持ち主で、その人が外れるなら、両方が渡す対象になる。持ち主のペルソナが消えると、持たれていたペルソナは管理者へ渡る（上流）—— 変異 3 本
      - 検査 TST-4203 `test/persona-handover.test.ts` `a persona access change that would leave no active owner is refused`
  - **REQ-349 人が会話の群れを読めるのは、その会話を今見られるあいだだけで、会話を名指さない群れの口は AI の印（capability）の無い求めに答えない**（上流）
    - PRM-852 ポータルの身元でソース署名された GET /v1/sessions/:id/swarm は、会話が alice に見ることを許すあいだは alice に 200 を、会話の閲覧者の確認が彼女を断った後は alice に 403 session access denied を返す（AMATE）—— 変異 1 本
      - 検査 TST-2412 `test/swarm-api.test.ts` `a person reads a conversation's swarm only while the conversation lets them see it, and the bare swarm route needs a capability`
      - 検査 TST-2413 `test/swarm-api.test.ts`
    - PRM-853 GET /v1/swarm は、能力のないソース署名つきの呼び出しに、alice のポータルの身元の有無にかかわらず、403 session-bound authentication required を返す（AMATE）—— 変異 2 本
      - 検査 TST-2412 `test/swarm-api.test.ts` `a person reads a conversation's swarm only while the conversation lets them see it, and the bare swarm route needs a capability`
      - 検査 TST-2413 `test/swarm-api.test.ts`
  - **REQ-365 チャンネルのペルソナは、組織の全体にペルソナが on のときだけ、そのチャンネルにいる持ち主の人が自分で送った回で付けられ、チャンネルにいない人には、付いたペルソナもチャンネルの名も見せない**（上流、retired）
    - PRM-923 GET /v1/channels/:channel/persona は、#design にいない dan@example.com に Ada を名指さずに 404 を返し、いる cy@example.com は Ada つきで 200 を読む（AMATE、retired）—— 変異 0 本
    - PRM-924 channelPersonas.set は、personas が組織全体で入っていないあいだは disabled を返す。入った後は、#design にいない dan@example.com に、design と C0DESIGN について、Ada が現れず #design で終わる文字列のない返答で not_found を、Ada の書き手の bob@example.com に forbidden を、live でない回の ann@example.com に forbidden を返し、#design は persona をまとわない（AMATE、retired）—— 変異 0 本
  - **REQ-389 Web の会話に人を加えて共有し、参加者を見て外す**（上流）
    - 面: `route:GET /v1/sessions/:id/participants`、`route:POST /v1/sessions/:id/participants`、`route:DELETE /v1/sessions/:id/participants/:memberId`
    - PRM-1269 owner が member を加えて共有した会話（試験の会話）で、removeSessionParticipant（DELETE /v1/sessions/:id/participants/:memberId の裏）は、member が owner を外そうとすると forbidden を返し、owner が member を外すと ok を返し、その後 member はその会話を読めない（AMATE）—— 変異 2 本
      - 検査 TST-3206 `test/shared-chat.test.ts` `adding a colleague turns a private chat into a group chat in place, after confirmation`
      - 検査 TST-3207 `test/shared-chat.test.ts`
    - PRM-1270 その会話で、owner が member を加え、その後外すと、members_changed の行が added、removed の順に 2 行残り、どちらも変えた人に owner、メンバーに member を名指す。どちらの行もモデルに渡す履歴に載らない（AMATE）—— 変異 4 本
      - 検査 TST-3206 `test/shared-chat.test.ts` `adding a colleague turns a private chat into a group chat in place, after confirmation`
      - 検査 TST-3207 `test/shared-chat.test.ts`
    - PRM-1400 GET /v1/sessions/:id/participants は、参加者に会話の人々を 200 で返し、参加していない人には 404 を返す（AMATE）—— 変異 3 本
      - 検査 TST-3491 `test/web-route-answers.test.ts` `a conversation's people are listed to its member and hidden from anyone else`
      - 検査 TST-3534 `test/web-route-answers.test.ts`
    - PRM-2025 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice が始めて bob を加えた Web の会話で、bob が alice を外そうとすると 403 forbidden、参加していない mallory が bob を外そうとすると 404 not_found になり、2 人とも残る。alice が bob を外すと、bob は参加者の一覧を読めず 404 not_found になる（AMATE）—— 変異 3 本
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4608 `test/signed-in-actions.test.ts` `the owner removes a colleague from a chat on the web screen, and the colleague cannot remove the owner`
  - **REQ-390 会話を Bot・チーム・人の範囲に留め、留めた会話を一覧で見る**（上流）
    - 面: `route:GET /v1/scope-pins`、`route:PUT /v1/scope-pins/:id`、`route:DELETE /v1/scope-pins/:id`、`tool-action:sessions.pin`、`tool-action:sessions.unpin`
    - PRM-1254 PUT /v1/scope-pins/:id は、Bot の持ち主が自分の会話をその Bot の範囲に留めると 200 を返し、その Bot に読む権限だけを持つ人には 403 を返す（AMATE）—— 変異 3 本
      - 検査 TST-3294 `test/scope-pins.test.ts` `bot and shared scope pins enforce role write checks and normal chat access filtering`
      - 検査 TST-3295 `test/scope-pins.test.ts`
    - PRM-1255 DELETE /v1/scope-pins/:id は、Bot の持ち主からの求めに 200 を返して会話をその Bot の範囲から外し、その後の持ち主の GET /v1/scope-pins はその範囲に会話を並べない（AMATE）—— 変異 2 本
      - 検査 TST-3294 `test/scope-pins.test.ts` `bot and shared scope pins enforce role write checks and normal chat access filtering`
      - 検査 TST-3295 `test/scope-pins.test.ts`
    - PRM-1256 GET /v1/scope-pins は、Bot の範囲に何の権限も無い人には 404 を返す。その Bot に読む権限だけを持つ人には canPin false を返し、そこに留めた会話のうちその人が入っていないものを並べない（AMATE）—— 変異 3 本
      - 検査 TST-3294 `test/scope-pins.test.ts` `bot and shared scope pins enforce role write checks and normal chat access filtering`
      - 検査 TST-3295 `test/scope-pins.test.ts`
  - **REQ-395 横の会話から、開いた元の返事を直す**（上流）
    - 面: `tool:edit_source_message`
    - PRM-1266 その横の会話から返事を 2 回直すと ok true を返し、その後、返事のいまの版は両方の直しを映し（Ship on Monday. Tell the team Monday.）、横の会話の引用は直しに合わせて Ship on Monday に移り、モデルに渡す履歴には、横の会話を名指す message-edited の書き添えとして直しが載る（AMATE）—— 変異 3 本
      - 検査 TST-3309 `test/side-chat-edit.test.ts` `a side chat edits its anchored reply in place, and every reader sees the current text`
      - 検査 TST-3310 `test/side-chat-edit.test.ts`
  - **REQ-398 声で話す（Web と desktop の音声入力と、声で AI と話す）**（上流）
    - 面: `route:GET /v1/web/dictation`、`route:POST /v1/web/dictation`、`route:GET /v1/web/voice`、`route:PUT /v1/web/voice`、`route:POST /v1/web/voice/sessions`、`route:POST /v1/web/voice/control`
    - PRM-1364 POST /api/voice/control は、旗 web_voice の無い人と、代理で入っている管理者には 404 を、別の origin からの頼みには 403 を返す。つながると 201 と OpenAI の答えを返し、ブラウザが送った briefing は OpenAI に渡さない。OpenAI が断ると 502 の `voice_rejected` を返し、記録には OpenAI の request id と失敗の code を残し、失敗の文は残さない。（上流）—— 変異 9 本
      - 検査 TST-3437 `test/voice-routes.test.ts` `desktop control requires web_voice and negotiates Realtime without chat context`
  - **REQ-402 Web の検索の窓で、選ばれた行とクリック・Enter が開く行を、キーボードのフォーカスの行に揃える**（上流）
    - PRM-1111 Web の検索の窓で、結果の行にキーボードのフォーカスがあるあいだは、遅れて届いた結果で行の並びが変わっても、ポインタが別の行の上を動いても、選ばれた行はそのフォーカスの行のままで、その行を押すとその行の会話が開く。矢印キーや Tab で選びを動かしていなければ、ポインタが別の行の上を動いた後で検索欄にフォーカスを戻しても、一番上の行が選ばれる（AMATE）—— 変異 3 本
      - 検査 TST-3101 `plugins/web-ui/test/search-race.test.ts` `a focused row keeps its target and the selection through late results and pointer movement`
      - 検査 TST-3102 `plugins/web-ui/test/search-race.test.ts`
  - **REQ-404 ペルソナを作るとき、短い説明から名前・説明・絵文字の案を出し、モデルの答えが欠けたり形が違ったりしても、説明から作った案で埋める**（上流）
    - PRM-1150 POST /v1/personas/suggest は、空白だけの brief と 4000 字を超える brief に 400 を返す。試した場合（モデルが JSON で name `Inbox Triage`・description `Sorts my inbox each morning`・emoji 📥 を答える）には、200 でその名前と説明と、その絵文字のアイコンを返す（AMATE）—— 変異 3 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-3143 `test/personas.test.ts` `a brief suggests a name, description and emoji, and anything the model gets wrong falls back`
    - PRM-1151 試した場合（1 行の brief `Summarize my email every morning`）に、POST /v1/personas/suggest は、モデルの答えに description が無いとその brief を説明にし、モデルの絵文字 🤖 を使わずに email の語から 📬 を選ぶ。モデルの答えが JSON でないと、つなぎの語 my を除いて名前を `Summarize Email Every` にする（AMATE）—— 変異 5 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-3143 `test/personas.test.ts` `a brief suggests a name, description and emoji, and anything the model gets wrong falls back`
  - **REQ-409 Web の会話の参加者は、会話を枝分かれさせ、次の発言の候補を受け取り、止まった目標を再開し、同僚を加えられ、参加していない人の求めには答えない**（AMATE）
    - PRM-1186 U1 が参加する一時的でない Web の会話を U1 が枝分かれさせると（POST /v1/sessions/:id/fork の裏の forkSession）、別の id で新しい web:U1: の thread の Web の会話ができ、元の保存した発言のうち U1 に見えるものを写す。upToSeq を渡すと、その番号より後の人の発言（試した 1 つ）は写さない。枝分かれの先での回は、元の会話の発言の数を変えない（AMATE）—— 変異 4 本
      - 検査 TST-1203 `test/session-fork.test.ts` `forking copies the transcript into a fresh independent web session`
      - 検査 TST-3196 `test/session-fork.test.ts` `upToSeq truncates the copy at the cut point`
      - 検査 TST-3197 `test/session-fork.test.ts` `the fork inherits a marked title and the original keeps its own history`
      - 検査 TST-3198 `test/session-fork.test.ts`
    - PRM-1187 forkSession は、会話に参加していない人（intruder）の枝分かれには null を返す。POST /v1/sessions/:id/fork は、会話に参加している U1 の求めで、写す範囲の外の発言を指す sideChat の entrySeq に、400 と forked range を含む message を返す（AMATE）—— 変異 2 本
      - 検査 TST-1196 `test/session-fork.test.ts` `a stranger cannot fork someone else's conversation`
      - 検査 TST-1925 `test/session-fork.test.ts` `side-chat reads bind the query principal to the authenticated portal identity`
      - 検査 TST-3198 `test/session-fork.test.ts`
    - PRM-1188 U1 の個人の範囲の、U1 が参加する Web の会話で、POST /v1/sessions/:id/next-prompt の裏の suggestNextPrompt は、U1 には、モデルが返した次の発言の候補と U1 の個人の範囲を返し、その会話を読めない人（stranger）には null を返す。モデルに渡す会話には、隠した発言（hidden の wake）を入れない（AMATE）—— 変異 3 本
      - 検査 TST-3199 `test/next-prompt.test.ts` `next-prompt suggestions run only for people with the flag, on the session's latest reply and their voice profile`
      - 検査 TST-3200 `test/next-prompt.test.ts` `a hidden wake that ends without a reply leaves the suggestion on the latest visible reply`
      - 検査 TST-3201 `test/next-prompt.test.ts`
    - PRM-1189 試した場合（app が候補 `merge it` を範囲 `personal:U1` で答える）に、POST /v1/sessions/:id/next-prompt は、200 と scopeId を外した候補を返し、そのセッションへの session.next_prompt の監査の行を 1 行残す（AMATE）—— 変異 2 本
      - 検査 TST-3202 `test/surface-session-audit.test.ts` `a next-prompt suggestion audits the scope the app answered with, without reading the session again`
      - 検査 TST-3204 `test/surface-session-audit.test.ts`
    - PRM-1190 U1 の個人の範囲の会話の止まった（paused）目標で、POST /v1/sessions/:id/goal/resume の裏の resumeSessionGoal は、参加していない U2 には null を返し、持ち主 U1 には目標を active にして resumed true を返す。目標が active になった後、回が走っているあいだは busy を、目標を取り消した後は no_open_goal を、resumed false とともに返す（AMATE）—— 変異 4 本
      - 検査 TST-2701 `test/session-goal-cancel.test.ts`
      - 検査 TST-3205 `test/session-goal-cancel.test.ts` `the owner resumes a paused goal from the goal bar; a running reply or a closed goal refuses`
    - PRM-1191 試した場合（app が、目標を再開したと範囲 `personal:U1` で答える）に、POST /v1/sessions/:id/goal/resume は、200 と resumed・goal を返し、そのセッションへの session.goal.resume の監査の行を 1 行残す（AMATE）—— 変異 2 本
      - 検査 TST-3203 `test/surface-session-audit.test.ts` `resuming a goal audits the scope the app answered with, without reading the session again`
      - 検査 TST-3204 `test/surface-session-audit.test.ts`
    - PRM-1192 member を社内の人として名簿に載せた配備で、owner の個人の範囲の、owner だけが参加する Web の会話（fire-and-forget・side chat・子の会話でないもの）で、POST /v1/sessions/:id/participants の裏の addSessionParticipants は、参加していない member が人を加えようとすると not_found を返し、owner が audience なしで member を加えようとすると、confirm_audience と、gains に member を返す（AMATE）—— 変異 2 本
      - 検査 TST-3206 `test/shared-chat.test.ts` `adding a colleague turns a private chat into a group chat in place, after confirmation`
      - 検査 TST-3207 `test/shared-chat.test.ts`
    - PRM-1193 member を社内の人として名簿に載せた配備で、owner の個人の範囲の、owner だけが参加する Web の会話（fire-and-forget・side chat・子の会話でないもの）に、owner が audience に member を入れて member を加えると、addSessionParticipants は ok と、owner（owner true）と member を並べた members を返す（AMATE）—— 変異 1 本
      - 検査 TST-3206 `test/shared-chat.test.ts` `adding a colleague turns a private chat into a group chat in place, after confirmation`
      - 検査 TST-3207 `test/shared-chat.test.ts`
    - PRM-2024 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice が、自分だけの Web の会話に bob を、見えるようになる人を書かずに加えようとすると、bob を挙げた 409 confirm_audience になり、bob はまだ参加者の一覧を読めない。bob を書いて頼むと読めるようになる。参加していない mallory は、自分を加えることも参加者の一覧を読むことも 404 not_found になる（AMATE）—— 変異 4 本
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4607 `test/signed-in-actions.test.ts` `a person adds a colleague to their own chat from the web screen after seeing who gains access, and another person does not`
  - **REQ-410 AI の印で会話を捨てるのは、人の権限を持つ印の人の個人の会話を、その人が承認したときだけ**（AMATE）
    - PRM-1196 DELETE /v1/conversations/:id は、U1 の個人の範囲の、人の権限を持たない U1 の AI の印には 403 を返し、U1 の個人の範囲の、人の権限を持つ U1 の印でも、U2 の会話と、U1 が始めたチャンネルの会話には 404 を返す（AMATE）—— 変異 3 本
      - 検査 TST-2268 `test/agent-conversations-route.test.ts`
      - 検査 TST-3209 `test/agent-conversations-route.test.ts` `deletes an own conversation and its subagents for good once the person signs off`
    - PRM-1197 U1 の個人の範囲の、人の権限を持つ U1 の AI の印で U1 の個人の会話を消す DELETE /v1/conversations/:id は、その会話と子の会話と side chat で回が走っていないとき、本人の承認が無いと 202 を返して会話を残し、承認があると 200 を返して、その会話と、その子の会話と side chat を消す（AMATE）—— 変異 2 本
      - 検査 TST-2268 `test/agent-conversations-route.test.ts`
      - 検査 TST-3209 `test/agent-conversations-route.test.ts` `deletes an own conversation and its subagents for good once the person signs off`
  - **REQ-420 AI が、本人の録音した会議と共有された会議を探して読む**（上流）
    - PRM-1337 GET /v1/meetings が返すのは、求めた人が録音した会議と、参加者として共有された会議だけである。他人の録音は出ず、共有された参加者には共有された会議が出るが、録音した人のほかの会議は出ない（AMATE）—— 変異 2 本
      - 検査 TST-3415 `test/agent-meetings-route.test.ts` `people find their own and shared recordings by title, attendee, transcript text and time, newest first`
      - 検査 TST-3417 `test/agent-meetings-route.test.ts`
    - PRM-1338 GET /v1/meetings/:id は、録音した人と、共有された参加者には文字起こしつきで会議を返し、それ以外の人には 404 を返す。同じ録音者の別の会議に共有された人も 404 になる（AMATE）—— 変異 2 本
      - 検査 TST-3416 `test/agent-meetings-route.test.ts` `a recording reads back with notes and a pageable transcript only for its owner and shared attendees`
      - 検査 TST-3417 `test/agent-meetings-route.test.ts`
    - PRM-1339 GET /v1/meetings と GET /v1/meetings/:id は、本人の権限を持たない回の求めには、本人の個人の会話からでも、自分が録音した会議でも 403 を返す（AMATE）—— 変異 3 本
      - 検査 TST-3416 `test/agent-meetings-route.test.ts` `a recording reads back with notes and a pageable transcript only for its owner and shared attendees`
      - 検査 TST-3417 `test/agent-meetings-route.test.ts`
  - **REQ-426 Web の会議の画面は、ほかの人が共有した会議を、共有された人にだけ並べ、録音した本人には共有されたものとして出さない**（上流）
    - 面: `route:GET /v1/web/shared-meetings`
    - PRM-1353 GET /v1/web/shared-meetings は、ほかの人が自分に共有した会議を、id・録音した人・題名つきで並べ、録音した本人と、共有されていない人には何も並べない（AMATE）—— 変異 1 本
      - 検査 TST-3417 `test/agent-meetings-route.test.ts`
      - 検査 TST-3427 `test/agent-meetings-route.test.ts` `the web lists a recording shared with a person for that person, and for no one else, the recorder included`
  - **REQ-429 bot との主な会話は、片付けるとそれより前の発言が画面とモデルの文脈から外れ、開いた目標があるあいだは片付けられない**（上流）
    - 面: `route:POST /v1/sessions/:id/clear`
    - PRM-1362 bot との主な会話を POST /v1/sessions/:id/clear で片付けると 200 を返し、それより前の発言は、画面の最新の表示にもモデルに渡す文脈にも出なくなる。片付けたあとの発言は出る。開いた目標があるあいだは 409 を返す。主な会話でない会話には 404 を返す。続けて 2 回片付けても、どちらも 200 を返す。（上流）—— 変異 6 本
      - 検査 TST-3436 `test/main-chat.test.ts` `each bot's main chat opens once titled, wears its bot, lists only its own sessions and hands work to sessions that report back`
    - PRM-2111 alice は画面から、AMATE との主な会話を片付けられ、それより前の発言は画面から外れる。alice の会話にいない mallory は 404 not_found になり、会話は元のまま残る。alice のほかの会話を片付ける求めは 404 not_found になり、その会話は元のまま残る（AMATE）—— 変異 3 本
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4711 `test/signed-in-actions.test.ts` `a person clears their own main chat from the web screen, and neither another person nor a clear of another chat does anything`
  - **REQ-430 会話の末尾の下見は、参加している人にだけ返す**（上流）
    - 面: `route:GET /v1/sessions/tails`
    - PRM-1363 会話の末尾の下見（sessionTails）は、その会話に参加していない人には何も返さず、持ち主にはその会話の id と下見を返す。（上流）—— 変異 2 本
      - 検査 TST-500 `test/session-metadata-authz.test.ts` `getSessionForViewer withholds metadata from a non-participant (no session-metadata IDOR)`
- **REQ-43 作業場と道具（サンドボックス・ファイル）**（上流）
  - 区分: `src/acl`、`src/auto-pilot`、`src/egress-authz-main.ts`、`src/environments`、`src/files`、`src/harness`、`src/playgrounds`、`src/processes`、`src/sandbox`、`src/sandbox-provider.ts`
  - 面: `route:POST /v1/environments`、`route:POST /v1/environments/attach`、`dependency:@aws-crypto/sha256-js`、`dependency:@aws-sdk/credential-provider-node`、`dependency:@fly/sprites`、`dependency:@grpc/grpc-js`、`dependency:@grpc/proto-loader`、`dependency:@smithy/signature-v4`、`dependency:@superserve/sdk`、`dependency:e2b`、`dependency:modal`、`dependency:porter-sandbox`、`dependency:tar-stream`、`dependency:ws`、`identity-header:proxy-authorization`、`identity-header:x-aws-proxy-auth`、`outbound-host:agent37.com`、`outbound-host:api.agent37.com`、`outbound-host:api.digitalocean.com`、`outbound-host:api.smolmachines.com`、`outbound-host:awscli.amazonaws.com`、`outbound-host:console.superserve.ai`、`outbound-host:smolmachines.com`、`route:GET /v1/sessions/:id/background`、`route:GET /v1/sessions/:id/background/:pid/output`、`route:GET /v1/admin/egress`、`route:GET /v1/admin/sandboxes/:scopeId`、`route:POST /v1/admin/sandboxes/:scopeId`、`sandbox-backend:agent37`、`sandbox-backend:aws`、`sandbox-backend:do-managed-agents`、`sandbox-backend:e2b`、`sandbox-backend:local`、`sandbox-backend:modal`、`sandbox-backend:porter`、`sandbox-backend:smolmachines`、`sandbox-backend:sprites`、`sandbox-backend:superserve`、`sweeper:egress-audit-relay`、`sweeper:lease:PROCESS_REAPER_LEASE_KEY`、`sweeper:lease:sandbox:deep-idle-reaper`、`tool-action:background.stop`、`tool:background`、`tool:execute`、`tool:sandbox`、`sandbox-backend:render`、`dependency:@renderinc/sdk`
  - PRM-559 偽のクライアントを使う DigitalOcean の管理された agents の sandbox で、破棄の後の restartComputer は、同じセッションを破棄が保存したチェックポイントに 1 度だけ巻き戻し、古いゲストを再開も切断もせず、新しい sandbox id を running として保存する。チェックポイントがないときは、戻すチェックポイントがないとして拒み、巻き戻しを呼ばない（上流）—— 変異 2 本
    - 検査 TST-1969 `test/managed-agents-sandbox.test.ts` `restart rolls a paused session back to its checkpoint without resuming the old microVM`
    - 検査 TST-1970 `test/managed-agents-sandbox.test.ts` `restart without a checkpoint does not call rollback`
  - PRM-560 computerStatus が provision した機械を guestResponsive true で健全と答えるバックエンドでは、sandbox id なしで呼んだ道具の文脈の computerStatus は、provision した箱でのコマンドが 0 で終わるとき、その状態をそのまま返し、provision が投げるときは、機械は健全のまま guestResponsive false とエラーとその原因を名指す probeError を返し、コマンドが 127 で終わるときは、probeError なしで guestResponsive false を返す（上流）—— 変異 3 本
    - 検査 TST-1971 `test/computer-status-probe.test.ts` `computerStatus reports the guest as answering only when a command survives the real provision path`
    - 検査 TST-1972 `test/computer-status-probe.test.ts` `a provision failure turns a healthy-looking machine into NOT answering and names the cause`
    - 検査 TST-1973 `test/computer-status-probe.test.ts` `a command that exits non-zero on the provisioned box is NOT answering without a probe error`
  - PRM-1374 作業場を Superserve で動かす配備では、それぞれの版が最初に起きたときに番号を取る。release-1 は 1、release-2 は 2 を取り、もう一度起きた release-1 は、release-2 の前でも後でも 1 のまま。release-1 が使わないときに止まるまでを 600 秒にして作った作業場は、release-2 が使うと 1800 秒になり、起こし直した release-1 が使っても 1800 秒と release-2 の番号のまま（上流）—— 変異 4 本
    - 検査 TST-3455 `test/superserve-sandbox.test.ts` `the config epoch is claimed once per deployment generation, so a restarted core cannot outrank a newer one`
  - PRM-1375 作業場を Render で動かす配備では、自分の土台のスナップショットがまだ用意できていない版は、前の版の用意できた土台から作業場を起こし、自分の土台が用意できた後はそれから起こす。新しい版の土台を用意すると前の版のスナップショットは消え、前の像を使う作業場が終わった後にもう一度用意すると、その像も消える。土台を用意し直した古い版は自分の土台を使い、新しい版の土台を片づけない。用意できた土台が 1 つもないときは、できるまで待ち、待つ時間が尽きると `is still being prepared after` を含むエラーで失敗する（上流）—— 変異 7 本
    - 検査 TST-3456 `test/render-base.test.ts` `Render base serves the previous golden until a new one is ready, then retires it and its unused image`
    - 検査 TST-3457 `test/render-base.test.ts` `Render base lets a restarted older release rebuild its golden without retiring the newer one`
    - 検査 TST-3458 `test/render-base.test.ts` `Render base waits for the first golden snapshot`
    - 検査 TST-3459 `test/render-base.test.ts` `Render base gives up waiting when no golden snapshot appears`
  - PRM-1623 共有したスキル・公開アプリ・定期実行・サービスの鍵を指す文字列は、読み戻すと同じ物になり、公開アプリの文字列は deployment: で始まる。ファイルは、前に何も付けない自分の id で指し、決まった始まりのどれも持たない文字列は、ファイルとして読む（上流）—— 変異 4 本
    - 検査 TST-4013 `test/resource-ref.test.ts` `encode/parse round-trips every kind`
    - 検査 TST-4014 `test/resource-ref.test.ts` `a file ref encodes to its bare path (no prefix) so pre-ref file grants are byte-identical`
    - 検査 TST-4015 `test/resource-ref.test.ts` `deploy keeps its historical `deployment:` wire prefix while its kind is `deploy``
    - 検査 TST-4016 `test/resource-ref.test.ts` `an unprefixed string with a path that resembles a non-file id is still a file ref`
  - PRM-1627 本体がプレイグラウンド（小さな HTML のページ）を保存すると、保存先の範囲（例えばある人の個人の範囲）が持つ HTML ファイルになり、中身は変わらない（上流）—— 変異 3 本
    - 検査 TST-4021 `test/playground.test.ts` `playgrounds are stored unchanged as ordinary scoped file artifacts`
  - PRM-1628 HTML が空白だけのプレイグラウンドは断る。題は、続いた空白を 1 つにし、空白だけなら Playground にし、長すぎれば切って … で終え、壊れた文字の半分を残さない（上流）—— 変異 4 本
    - 検査 TST-4021 `test/playground.test.ts` `playgrounds are stored unchanged as ordinary scoped file artifacts`
    - 検査 TST-4022 `test/playground.test.ts` `validation enforces storage limits without parsing or rewriting HTML`
  - PRM-1629 組織の人で、いまのチームのメンバーであれば、誰が作ったかによらず、チームの物を扱える。いまチームに居ない作った人、チームの外の人、チームの記録が無い配備の人には、チームの物だからという理由では扱わせない（上流）—— 変異 3 本
    - 検査 TST-4023 `test/team-artifact-manage.test.ts` `a team-owned artifact is managed by the team's current members, not only its creator`
    - 検査 TST-4024 `test/team-artifact-manage.test.ts` `a team-owned artifact is not manageable by non-members, including a creator who is no longer on the team`
    - 検査 TST-4025 `test/team-artifact-manage.test.ts` `without a team store, team-owned artifacts stay unmanageable (fails closed)`
  - PRM-1643 番号を自分で決めていない配備では、Superserve のサンドボックスの設定を版ごとに表す番号は、組織ごとではなく配備の全体で数える。どの組織の仕事でも、同じ版なら同じ番号になる（上流）—— 変異 1 本
    - 検査 TST-4058 `test/process-level-stores.test.ts` `resolves the same sandbox configuration generation under every tenant`
  - PRM-1774 AI が作業場から名指ししたファイルは、中身をそのままに、便の文と一緒に届く。それぞれの写しは、保存されたファイルにも残る。ファイルを名指ししない便には何も付かない（上流）—— 変異 4 本
    - 検査 TST-4233 `test/reach-files.test.ts` `composes named workspace files into the delivery as attachments (the silent-drop bug)`
    - 検査 TST-4234 `test/reach-files.test.ts` `a plain text-only reach still works unchanged`
    - 検査 TST-4235 `test/reach-files.test.ts` `a delivery composed in one scope carries text AND attachments into another (person-keyed parity, §10)`
  - **REQ-46 ファイル**（上流）
    - 面: `admin-view:files`、`route:GET /v1/admin/files`、`route:GET /v1/admin/files/download`、`route:GET /v1/admin/files/read`、`route:GET /v1/files`、`route:GET /v1/files/:id/content`、`dependency:@aws-sdk/client-s3`、`dependency:@aws-sdk/s3-request-presigner`、`dependency:@codemirror/language`、`dependency:@codemirror/language-data`、`dependency:@codemirror/search`、`dependency:@codemirror/state`、`dependency:@codemirror/view`、`dependency:@lezer/highlight`、`dependency:jszip`、`dependency:officeparser`、`dependency:papaparse`、`identity-header:x-amz-checksum-sha256`、`route:GET /v1/files/by-name/content`、`route:POST /v1/admin/files/upload`、`sweeper:file uploads`、`sweeper:var:blobSweeper`、`tool-action:files.read`、`tool-action:files.share`、`tool-action:files.write`、`tool:attach`、`tool:files`、`web-ui-view:files`
    - PRM-400 画面から上げたファイルは、名前から道の部分を外して上げた人の個人のファイルになり、その人の一覧に出て開け、プロジェクト（共有の会話）に上げたファイルは、その仲間の一覧にも出て開ける（上流）—— 変異 2 本
      - 検査 TST-1600 `test/files-http.test.ts` `uploadFileForViewer stores a personal inbound file`
      - 検査 TST-1601 `test/files-http.test.ts` `uploadFileForViewer to a shared context is visible to another context member`
    - PRM-401 開ける人がファイルを開いても、中身が置き場から無くなっていれば、無い（404）と答える（上流）—— 変異 1 本
      - 検査 TST-1602 `test/files-http.test.ts` `openFileForViewer returns null when the bytes are gone (a backfilled history row)`
    - PRM-402 プロジェクトのファイルの一覧は、そのプロジェクトのファイルだけを頁に分けて出し、同じ書類を、書いた人や回ごとに重ねて出さない（上流）—— 変異 2 本
      - 検査 TST-1603 `test/files-http.test.ts` `scoped file listing pages within the requested context`
      - 検査 TST-1604 `test/files-http.test.ts` `project files collapse across contributors and turns before paging owned and shared documents`
    - PRM-903 alice のブラウザのセッションを通して、GET /api/playgrounds/:id は、彼女の PNG ファイル pic.png に 415 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2504 `test/file-content-browser.test.ts` `playground source is plain text and non-HTML artifacts are refused`
      - 検査 TST-2506 `test/file-content-browser.test.ts`
    - PRM-908 alice のブラウザのセッションを通して、POST /api/blobs は、sha がない・短い・大文字のものに 400 「sha (hex sha-256) required」を、別のバイトの sha に 400 hash_mismatch を返す（AMATE）—— 変異 2 本
      - 検査 TST-2516 `test/web-uploads.test.ts` `a browser blob streams past the 1 MB JSON cap, is checked against its declared sha and answers the relay's shapes`
      - 検査 TST-2517 `test/web-uploads.test.ts`
    - PRM-1521 ファイルを足せなかったとき、サーバーが言った訳がそのまま出る。ブラウザが読めなかったときは、ブラウザが言った訳が出る。サーバーに届かなかったときは、見る人の言葉で出る。一覧を取れなかったときも知らせが出て、記録に残る（AMATE）—— 変異 2 本
      - 検査 TST-3744 `plugins/web-ui/test/files-failure-notice.test.ts`
      - 検査 TST-3745 `plugins/web-ui/test/files-failure-notice.test.ts` `an upload the server refuses shows the server's reason`
      - 検査 TST-3746 `plugins/web-ui/test/files-failure-notice.test.ts` `an upload whose request never reaches the server reads in the reader's language and leaves a named warning`
      - 検査 TST-3747 `plugins/web-ui/test/files-failure-notice.test.ts` `a file list that cannot be fetched shows the generic notice and leaves a named warning`
    - PRM-1522 AI がファイルを 1 つ見ても、一覧でも、探しても、そのファイルを開けるページの住所がいっしょに返る。画面の住所が決まっていなければ、公開の住所から作る（AMATE）—— 変異 2 本
      - 検査 TST-3748 `test/file-web-url.test.ts`
      - 検査 TST-3749 `test/file-web-url.test.ts` `from the public address when no web address is configured`
      - 検査 TST-3750 `test/file-web-url.test.ts` `on the file itself`
      - 検査 TST-3751 `test/file-web-url.test.ts` `on every file in the listing`
    - PRM-2112 alice は画面から、自分のプレイグラウンドを開け、作ったままの HTML を受け取る。AMATE の画面の中に表示でき、スクリプトは動くが、AMATE と同じ出どころとしては扱われず、ネットワークにもつなげない決まりが付く（AMATE）—— 変異 3 本
      - 検査 TST-2506 `test/file-content-browser.test.ts`
      - 検査 TST-4712 `test/file-content-browser.test.ts` `playground content is same-origin frameable but isolated from network and parent origin`
  - **REQ-185 作業場を用意する（箱に渡す実行の身元と、手元の箱の像）**（AMATE、retired）
  - **REQ-186 作業場の箱に実行の身元（回の id・頼んだ人・範囲）を渡し、別の範囲の箱には渡さない**（AMATE）
    - PRM-1328 U1 の既定の作業場が範囲の箱のとき、U1 の DM の回で使い捨ての箱（scratch）で走らせた printenv QM_SCOPE は、範囲の箱で走らせたものと同じ値を返し、使い捨ての箱の printenv QM_ACTOR は値を返す（AMATE）—— 変異 2 本
      - 検査 TST-3402 `test/execute-scratch.test.ts` `the scratch box carries the run's identity, like the scoped box`
      - 検査 TST-3409 `test/execute-scratch.test.ts`
      - 検査 TST-3758 `deploy/layers/amate/test/sandbox-turn-additions.test.ts` `the sandbox turn still carries what this fork added to it`
    - PRM-1329 execute は、回に無い資格の handle を頼むと not available の、同じ env の鍵に違う値を持つ 2 つの資格を頼むと conflicting environment key の、QM_ACTOR を決める資格を頼むと cannot set the run identity のエラーで止まる（AMATE）—— 変異 3 本
      - 検査 TST-3403 `test/execute-scratch.test.ts` `execute rejects unavailable and conflicting credential requests`
      - 検査 TST-3409 `test/execute-scratch.test.ts`
  - **REQ-187 手元の箱の像を、arm64 の Mac でも、別のコンテナの CLI でも作れる**（AMATE）
    - PRM-1330 scripts/local-sandbox-build.sh の頭の変数の決め方では、LOCAL_SANDBOX_PLATFORM に linux/arm64 を渡すと PLATFORM が linux/arm64 になり、DOCKER は LOCAL_SANDBOX_DOCKER_BIN の値（試したのは podman）になり、渡さないと docker になる（AMATE）—— 変異 2 本
      - 検査 TST-3404 `test/local-sandbox-build-script.test.ts` `the platform can be overridden for a machine that cannot run amd64 natively`
      - 検査 TST-3405 `test/local-sandbox-build-script.test.ts` `the container CLI is the one the core is configured to drive`
      - 検査 TST-3410 `test/local-sandbox-build-script.test.ts`
  - **REQ-203 ファイルを消す**（AMATE、planned）
  - **REQ-204 名前を付けた作業場を外す・名前を変える・消す**（AMATE、planned）
  - **REQ-245 共有の会話でも、話している人が選んだ本人の鍵束の鍵と接続の鍵は、その人の分だけが使い捨ての作業場の命令に届き、部屋には付与されず、使ったことが監査に残る**（上流）
    - PRM-490 U1 と U2 が共有するチャンネル C1 で、話し手自身の keychain の項目を使うコマンドは keychain.open_speaker_use として監査される。U2 が channel:C1 に付与した api.github.com のコネクターは、そこでのコマンドに VAULT_TOKEN_API_GITHUB_COM として届き、U2 が channel:C1 に付与した npm の項目とログインのファイルは、部屋のファイルがないコンピューターで、U1 のコマンドに NPM_TOKEN と .custom-cli/auth として届く（AMATE）—— 変異 3 本
      - 検査 TST-315 `test/sharing-context-e2e.test.ts` `Open speaker keychain uses a disposable computer, follows the speaker, and never grants the room`
      - 検査 TST-1260 `test/sharing-context-e2e.test.ts` `a mail connector granted to a room never reaches the room's computer, not even as a mail broker session, while another connector granted the same way does`
      - 検査 TST-1866 `test/sharing-context-e2e.test.ts` `shared conversations run named credentials on the turn's scratch computer and never stage them on the room computer`
      - 検査 TST-1884 `test/sharing-context-e2e.test.ts`
    - PRM-491 U1 と U2 が共有するチャンネル C1 で、人の回と周囲のライブの回において、connector:api.github.com:default を選ぶコマンドは、話し手自身が保存した GitHub のトークンに等しい VAULT_TOKEN_API_GITHUB_COM を得る。U1 の回では U1 のもの、U2 の回でも U2 のものである。両者のグループ G1 では、人の回と周囲のライブの回の U1 のコマンドは U1 自身のトークンを得る（AMATE）—— 変異 2 本
      - 検査 TST-315 `test/sharing-context-e2e.test.ts` `Open speaker keychain uses a disposable computer, follows the speaker, and never grants the room`
      - 検査 TST-1885 `test/sharing-context-e2e.test.ts`
      - 検査 TST-1887 `test/sharing-context-e2e.test.ts` `one Google connection stores its mail-capable token on every Google host, so none of them reaches a shared conversation, even an Open one, while the person's DM gets each`
  - **REQ-288 AI の道具が裏の仕事と作業場を扱うときは、broker と作業場の目録とアクセスの判定の答えを使い、断られた仕事と作業場には触らない**（上流）
    - PRM-639 バックグラウンドのブローカーの handleFor がジョブ p-other を「no such background job」で断るとき、道具の文脈の p-other の backgroundPoll はそのメッセージで拒まれ、ブローカーは何も poll しない。handleFor が p-1 のコンピューター job-box を答えるときは、waitSeconds 2 の p-1 の backgroundPoll は waitMs 2000 で job-box を poll する（AMATE）—— 変異 2 本
      - 検査 TST-2108 `test/background-tool-context.test.ts` `backgroundPoll asks the broker which computer runs the job and never polls a job the broker refuses`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
    - PRM-640 バックグラウンドのブローカーの handleFor がジョブ p-other を「no such background job」で断るとき、道具の文脈の p-other の backgroundStop はそのメッセージで拒まれ、ブローカーは何も止めない。handleFor が p-1 のコンピューター job-box を答えるときは、signal INT の p-1 の backgroundStop は job-box で signal INT で止める（AMATE）—— 変異 2 本
      - 検査 TST-2109 `test/background-tool-context.test.ts` `backgroundStop asks the broker which computer runs the job and never stops a job the broker refuses`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
    - PRM-641 handleFor が p-1 のための sandbox r-job のコンピューター job-box を答え、在庫が r-job を jobOnly とするとき、道具の文脈の "ABCD-1234\n" の p-1 への backgroundWrite は、非公開の認証情報を使うジョブは入力を受けないので拒まれ、ブローカーは何も書かない。r-job が jobOnly でないときは、job-box の p-1 に "ABCD-1234\n" を 1 度書く（AMATE）—— 変異 1 本
      - 検査 TST-2110 `test/background-tool-context.test.ts` `backgroundWrite refuses input to a job whose computer is a job-only sandbox`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
    - PRM-642 在庫が sandbox r-a と r-b を一覧し、access が r-a を通して r-b を断るとき、道具の文脈の sandbox の一覧は、personal:U1 の U1 のために在庫に尋ね、r-a だけを返す（AMATE）—— 変異 3 本
      - 検査 TST-2111 `test/background-tool-context.test.ts` `the sandbox list answers only the sandboxes the asker may access`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
    - PRM-643 access が sandbox r-b を「not authorized for sandbox r-b」で断るとき、道具の文脈の r-b の sandbox retire はそのエラーで拒まれ、何も退役させない。access が r-a を通すときは、r-a を U1 として退役させて {retired: r-a} を返す（AMATE）—— 変異 3 本
      - 検査 TST-2112 `test/background-tool-context.test.ts` `the sandbox retire retires only a sandbox the asker may access`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
    - PRM-644 バックエンドなしの道具の文脈の sandbox create は「create requires an available backend」で拒まれ、何も作らない。バックエンド docker と名前 box があれば、personal:U1 の U1 として、バックエンド docker の box を作り、作った sandbox r-new を provision して r-new を返す（AMATE）—— 変異 7 本
      - 検査 TST-2113 `test/background-tool-context.test.ts` `the sandbox create needs a backend, creates in the asker's own scope and provisions what it created`
      - 検査 TST-2114 `test/background-tool-context.test.ts`
  - **REQ-331 ファイルの持ち込みは、持ち込む人が使える範囲にだけ置け、断られた持ち込みはファイルを残さない**（上流）
    - PRM-748 uploadFileForViewer は、U3 がいないチャンネル C1 と personal:U1 への U3 に null を返し、その後 U3 はファイルを持たない（AMATE）—— 変異 2 本
      - 検査 TST-2259 `test/files-http.test.ts` `uploadFileForViewer refuses a context the uploader cannot use and stores nothing`
      - 検査 TST-2266 `test/files-http.test.ts`
    - PRM-985 GET /v1/files/upload-client は、無効にされた人の署名されたポータルの身元に 401 actor_required を、アップロードを始めていない bob にアップロードのクライアントの script つきで 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2637 `test/person-route-refusals.test.ts` `the upload client is handed to any signed-in person and refused to a person no longer active`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-986 alice の未完了のアップロードの POST /v1/files/uploads/:id/parts/:part は、bob の署名されたポータルの身元に 404 not_found を返して part の URL に署名せず、alice の同じ求めは署名された URL つきで 200 を返し、その 1 つの part に署名する（AMATE）—— 変異 1 本
      - 検査 TST-2638 `test/person-route-refusals.test.ts` `a person who did not start an upload gets not found for its part URL, and nothing is signed`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
  - **REQ-392 Files の頁で、テキストのファイルを開いた版からその場で書き換える**（上流）
    - 面: `route:PUT /v1/files/:id/content`、`sweeper:file edit blobs`、`dependency:@codemirror/commands`
    - PRM-1107 PUT /v1/files/:id/content は、ファイルを管理する人が If-Match に今の中身の強い ETag を書いたとき、テキストのファイルをその場で保存する。次の保存はどれも断る。そのファイルを開けない人の保存は 404。管理する人の png の画像への保存は 415。管理する人のテキストのファイルへの保存で、If-Match が無ければ 428、読めない If-Match なら 400、弱い ETag だけなら 412 weak_validator、空の If-Match なら 412、その後に中身が替わった版の ETag なら 412（AMATE）—— 変異 4 本
      - 検査 TST-2506 `test/file-content-browser.test.ts`
      - 検査 TST-3096 `test/file-content-browser.test.ts` `a text file is saved in place only from the version that was opened`
  - **REQ-394 Auto-pilot（AI が出した変更を、査読と決まりに照らして人なしでマージしてよいかを決める）**（上流）
    - 面: `tool:auto_pilot`、`tool-action:auto_pilot.review`、`tool-action:auto_pilot.waive`、`tool-action:auto_pilot.policy`、`route:GET /v1/auto-pilot/reviews/:id`、`sweeper:held-pushes`、`outbound-host:api.github.com`
    - PRM-1263 査読の係が指摘を 1 つ付けて accept と答えたとき（試験の場合）、review は HEAD に request-changes を残し、記録は通らない。waive は、記録に無い指摘の文（no finding）と、空白だけの理由（needs a reason）を断る。理由を付けて指摘を見逃すと記録は通り、見逃しには見逃した人（U1）が残る（AMATE）—— 変異 5 本
      - 検査 TST-3305 `test/auto-pilot-review.test.ts` `findings hold the commit until the person waives each one with a reason`
      - 検査 TST-3308 `test/auto-pilot-review.test.ts`
    - PRM-1264 試した場合では、src/a.ts だけを変えた受け入れた変更は段の査読の係に渡り、その low-risk の答えで記録は merge してよくなる。同じ変更でも、repo の自動の承認の決まりを記憶から読めなかったときは、その理由を記録に残し、merge してよくならない。.auto-pilot/rules.md も変えた受け入れた変更は、段の査読の係に聞かずに needs-human に留まり、merge してよくならない（AMATE）—— 変異 4 本
      - 検査 TST-3306 `test/auto-pilot-review.test.ts` `core reviews HEAD against the base branch's guardrails and this repo's facts, then records the verdict`
      - 検査 TST-3307 `test/auto-pilot-review.test.ts` `a clean app change goes to the tier reviewer with the org's approval policy and other notebooks' holds, and may merge only on its low-risk answer`
      - 検査 TST-3308 `test/auto-pilot-review.test.ts`
    - PRM-1401 GET /v1/auto-pilot/reviews/:id は、自動の査読の token があれば、verdict が accept の査読と、指摘が全部免除された査読に 200、verdict が request-changes で指摘が無いか免除されていない指摘の残る査読に 409、知らない id に 404 を返す（AMATE）—— 変異 5 本
      - 検査 TST-3492 `test/web-route-answers.test.ts` `a review answers 200 only when it cleared the change, 409 when it did not and 404 when unknown`
      - 検査 TST-3534 `test/web-route-answers.test.ts`
    - PRM-1539 自動操縦が覚えようとする決まりは、名指した file を読んでいて、その中に決まりの語が 2 つ以上あるときだけ受ける。読んでいない file、無い file、repo の外へ出る link を名指す決まり、同じ id の 2 つめの決まり、URL・命令をつなぐ記号・システムの指示に似せた印・「指示を無視せよ」「見直しを飛ばせ」という言葉を含む文は断る（上流）—— 変異 3 本
      - 検査 TST-3835 `test/auto-pilot-scripts.test.ts` `validate-guardrails accepts a grounded rule and prints its memory fact`
      - 検査 TST-3836 `test/auto-pilot-scripts.test.ts` `validate-guardrails rejects rules that are malformed, repeated or not grounded in files that were read`
      - 検査 TST-3837 `test/auto-pilot-scripts.test.ts` `validate-guardrails rejects text that carries a URL, a command, markup or instructions to the reader`
    - PRM-1540 自動操縦の変更は、守る道に 1 つでも触れれば、ほかの file がふつうの物でも、全体を人の見直しに回す。守る道から外へ移した file も、シンボリックリンクも、人に回す（上流）—— 変異 3 本
      - 検査 TST-3838 `test/auto-pilot-tier.test.ts` `ordinary code and tests reach the tier reviewer; protected paths hold the whole change`
      - 検査 TST-3839 `test/auto-pilot-tier.test.ts` `a rename is judged by both of its paths and a link always needs a human, as git reports them`
    - PRM-1719 査読の門のある計算機では、git push は、相手先にまだ無い commit を、本体にその査読の記録が無いとき、査読に直していない指摘が残るとき、査読の始まりの commit が相手先にまだ無いとき、本体に聞けないときに止め、理由を言う。査読が済んだ commit は通る。相手先にもうある commit と、枝の削除は聞かない。新しい clone のときは、読むべき auto-pilot の skill の名を出す（上流）—— 変異 7 本
      - 検査 TST-4173 `test/review-gate.test.ts` `an armed computer names the skill on clone and holds a push until its commit is reviewed`
    - PRM-1720 査読の門のある計算機でも、リポジトリが自分で決めた hook は動く。push の前に動く自分の確かめは、査読の門が push を通した後にだけ動き、何を push するかを git が伝える中身も受け取る（上流）—— 変異 3 本
      - 検査 TST-4174 `test/review-gate.test.ts` `a repository's own hooks still run on an armed computer`
    - PRM-1721 査読の門を入れる作業は、その計算機に file を書けないときと、そこの git が門を動かさないとき、理由を付けて失敗する（上流）—— 変異 3 本
      - 検査 TST-4175 `test/review-gate.test.ts` `a computer that cannot take the gate fails its install`
  - **REQ-432 作業場で動かす Claude Code は、会社のモデルを使える会話からだけ始められ、同じ範囲の会話だけが見て指図でき、受け付けた指図はだれが出したかが監査の記録に残り、質問・許しの求め・終わりは始めた会話に届き、動いている間はその作業場をしまえず、つながらないものは片づく**（上流）
    - 面: `route:POST HARNESS_SYNC_PATH`、`route:GET /v1/harness-sessions`、`route:GET /v1/harness-sessions/:id`、`route:POST /v1/harness-sessions`、`route:POST /v1/harness-sessions/:id/commands`、`route:POST /v1/harness-sessions/:id/wait`、`trigger:HarnessSession`、`sweeper:harness-wakes`
    - PRM-2073 Claude Code は、会社のモデルを使える会話から、その会話の範囲の既定の作業場で始まる。会話の付いていない札は断られ、会社のモデルを使えない会話も、作業場を名指さず、既定の作業場も無い範囲も、その人が使えない作業場を名指したときも断られる。だれがどの範囲で始めたかは監査の記録に残る（AMATE）—— 変異 5 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4669 `test/harness-session-entrances.test.ts` `Claude Code starts from a conversation on the company's models, on a computer its person can use, and leaves a record`
    - PRM-2074 Claude Code を始めた範囲の会話は、別の人の会話でも、それを見て指図でき、指図には、出した人の名が付く。別の範囲の会話の一覧には出ず、番号で見ようとしても、指図しようとしても、無いと答える（AMATE）—— 変異 4 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4670 `test/harness-session-entrances.test.ts` `a conversation of the same room sees and commands the session, and one elsewhere is told there is none`
    - PRM-2075 作業場で Claude Code の隣で動くプログラムは、出来事と指図をやり取りする札を持つ。その札では、始めた Claude Code を見ることも、指図することもできず、ふつうの AI の札では、そのやり取りはできない。Claude Code が終わった後は、やり取りは「もう無い」と答え、会社のモデルのために渡した札では、モデルの一覧を読めなくなり、新しい指図は断られる（AMATE）—— 変異 5 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4671 `test/harness-session-entrances.test.ts` `the bridge's token opens its own sync alone, and both of its tokens stop when the session ends`
    - PRM-2076 Claude Code が質問すると、始めた会話で回が 1 つ始まり、同じ出来事がもう一度送られても、待っている質問は 1 つのまま。許しの求め・回の終わり・誤り・Claude Code の終わりも、それぞれその会話で回を始め、途中の経過だけでは始めない。止めるように言った後は、知らせが来ても回は始まらず、プログラムが一度もつながっていなければ、1 時間を過ぎた後の見回りで無くなる。指図は、プログラムに何度でも渡され、受け取ったと言われると、もう渡されない（AMATE）—— 変異 8 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4672 `test/harness-session-entrances.test.ts` `a question wakes the conversation once, and an answer is handed over until the bridge says it has it`
      - 検査 TST-4673 `test/harness-session-entrances.test.ts` `a request for permission, a finished turn, an error and the end each wake the conversation, and progress does not`
      - 検査 TST-4744 `test/harness-session-entrances.test.ts` `news from a session that was told to stop starts no turn`
      - 検査 TST-4748 `test/harness-session-entrances.test.ts` `a session told to stop before its program connected is gone once an hour has passed, and starts no turn`
    - PRM-2077 Claude Code が動いている作業場を組織の管理者がしまおうとすると、理由を付けて断られ、Claude Code が終わった後は、同じ頼みが通る（AMATE）—— 変異 2 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4674 `test/harness-session-entrances.test.ts` `a computer on which Claude Code runs cannot be retired until the session ends`
    - PRM-2079 Claude Code からの知らせのうち、本体が落ちて回を始められなかったものは、決まった間隔の見回りがもう一度出し、始めて 1 時間たってもプログラムがつながらないものは終わりにして、始めた会話に知らせる（上流）—— 変異 2 本
      - 検査 TST-4677 `test/harness-sessions.test.ts` `the sweep fires a wake a crash left unfired and drops ended and never-started sessions`
    - PRM-2122 Claude Code が指図を受け付けると、だれが、どの Claude Code に、どの範囲で出したかが監査の記録に残り、指図の種類と、指図に書かれた求めの番号、許すか断るか、モードも付く。指図の文はそこに残らず、終わった Claude Code への指図は行を残さない（AMATE）—— 変異 8 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4723 `test/harness-session-entrances.test.ts` `each order Claude Code accepts leaves who gave it, its kind and the decision in the audit record, and never its text`
    - PRM-2134 Claude Code を始めるには、働くフォルダと、使うモデル 2 つを渡す。どれかが無いと断られる。返ってくるのは台本で、作業場にプログラムを置き、そのフォルダで、そのモデルで動かし始める（AMATE）—— 変異 7 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4741 `test/harness-session-entrances.test.ts` `starting returns a script that installs the program beside Claude Code and starts it in the named folder on the named models`
    - PRM-2135 Claude Code を始めた会話は、Claude Code を待つことができ、Claude Code が回を終えると返事が返り、前に待ってからの出来事が渡される。決めた時間のうちにそうした知らせが無ければ、時間切れだと伝わる。そこで渡された出来事は、後で回を始めない。別の範囲の会話には、そのような Claude Code は無いと答える（AMATE）—— 変異 5 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4742 `test/harness-session-entrances.test.ts` `a conversation at work waits for Claude Code's next news, and what it saw there wakes nothing later`
    - PRM-2136 会話の回が動いている間に来た Claude Code の知らせは、その横で別の回を始めない。その回が終わると、回が 1 つ始まり、その間に来た知らせがまとめて渡される（AMATE）—— 変異 3 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4743 `test/harness-session-entrances.test.ts` `news that comes while the conversation is at work starts one turn when that work ends`
    - PRM-2138 Claude Code の質問は、始めた会話の待ちが、質問が来る前に切れていたときも、同じ範囲の別の会話が待っていて質問を受け取ったときも、始めた会話で回を始める（AMATE）—— 変異 2 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4746 `test/harness-session-entrances.test.ts` `news still starts a turn when the wait that would have taken it was cut off, or belonged to another conversation`
    - PRM-2139 Claude Code の知らせで始まった回が動いている間に来た次の知らせは、その回が終わると、回を 1 つ始める。前の知らせは、そこでもう一度は渡されない。初めの回が 5 分を超えて動いたときも同じ（AMATE）—— 変異 2 本
      - 検査 TST-4668 `test/harness-session-entrances.test.ts`
      - 検査 TST-4747 `test/harness-session-entrances.test.ts` `news that comes while a turn started by Claude Code is running starts one turn after it, without the earlier news, however long it ran`
- **REQ-44 定期実行ときっかけ**（上流）
  - 区分: `src/cron`、`src/monitors`、`src/triggers`、`src/wake`、`src/webhooks`
  - 面: `admin-view:crons`、`dependency:@date-fns/tz`、`dependency:date-fns`、`dependency:pg-boss`、`identity-header:x-hub-signature-256`、`route:match cronById /v1/crons/ / GET PATCH DELETE`、`route:GET /v1/webhooks`、`route:POST /v1/crons/:id/disable`、`route:POST /v1/crons/:id/run`、`route:GET /v1/crons`、`route:GET /v1/crons/:id/runs`、`route:GET /v1/webhooks/:id/events`、`route:POST /v1/crons/:id/destination`、`route:POST /v1/webhooks/:id/disable`、`route:POST /v1/webhooks/incoming/:id`、`route:PUT /v1/admin/crons/:id/destination`、`route:PUT /v1/admin/crons/:id/runtime`、`sweeper:monitor`、`sweeper:monitor-retention`、`sweeper:scheduler`、`sweeper:scheduler lease guard`、`tool-action:cron.delete`、`tool-action:cron.disable`、`tool-action:cron.get`、`tool-action:cron.list`、`tool-action:cron.patch`、`tool-action:cron.retarget`、`tool-action:cron.run`、`tool-action:cron.runs`、`tool-action:cron.share`、`tool-action:webhook.disable`、`tool-action:webhook.list`、`tool:cron`、`tool:webhook`、`trigger:Cron`、`trigger:Monitor`、`trigger:Webhook`、`web-ui-view:crons`、`web-ui-view:webhooks`、`webhook-scheme:github`、`webhook-scheme:hmac-sha256`、`webhook-scheme:linear`、`webhook-scheme:slack`、`webhook-scheme:stripe`、`route:GET /v1/admin/crons/:id`
  - PRM-110 見張りは新しい出力のときだけ起こす（上流）—— 変異 2 本、升 GRD-2・GRD-4
    - 検査 TST-475 `test/monitor-poller.test.ts` `no new output means no wake, and already-seen output never refires`
  - PRM-355 見張りが起こすときの出力は、囲いを破って指示にならない（上流）—— 変異 1 本、升 GRD-1
    - 検査 TST-474 `test/monitor-poller.test.ts` `the wake is an escaped <wake> envelope the job's output cannot break out of`
  - PRM-1258 GET /v1/crons/:id/runs は、ある人の定期実行について、組織の管理者の AI が共有のチャンネルから求めても自分の DM から求めても、定期実行の持ち主の AI が共有のチャンネルから求めても、管理者でないチャンネルのメンバーの AI が求めても、定期実行の私的な文を含めずに 403 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3298 `test/org-admin-private-reads.test.ts` `an org admin's agent reads another person's cron only from the admin's own DM, and never its run replies`
    - 検査 TST-3299 `test/org-admin-private-reads.test.ts` `a cron's run replies are read only from its owner's own private conversation`
    - 検査 TST-3300 `test/org-admin-private-reads.test.ts`
  - PRM-1259 GET /v1/crons/:id/runs は、ある人の定期実行について、定期実行の持ち主の AI が自分の私的な会話から求めたときだけ、200 と定期実行の script と実行の返事を返す（AMATE）—— 変異 1 本
    - 検査 TST-3298 `test/org-admin-private-reads.test.ts` `an org admin's agent reads another person's cron only from the admin's own DM, and never its run replies`
    - 検査 TST-3299 `test/org-admin-private-reads.test.ts` `a cron's run replies are read only from its owner's own private conversation`
    - 検査 TST-3300 `test/org-admin-private-reads.test.ts`
  - PRM-1260 サインインしたブラウザからの GET /v1/crons/:id/runs（/api/crons/:id/runs を通す）は、定期実行の持ち主には limit までの実行と全体の数を返し（試したのは 21 回と limit 20）、安全な整数でない limit には 400 を、その定期実行を管理できないほかの人（試したのは 1 人）には 404 を返す（AMATE）—— 変異 4 本
    - 検査 TST-2623 `test/web-ui-crons.test.ts`
    - 検査 TST-3301 `test/web-ui-crons.test.ts` `retained cron runs are private to people who can manage the cron`
  - PRM-1845 本体は、いくつもの組織の動いている見張りを、それぞれの組織と一緒にまとめて拾う。止まっている見張りは、作った時、最後にきっかけを出した時、終わると決めた時のうち一番遅い時から 7 日を過ぎたら、どの組織の物も消す（上流）—— 変異 3 本
    - 検査 TST-4350 `test/tenant-background-loops.test.ts` `lists enabled monitors and deletes defunct ones across tenants`
  - PRM-1846 本体は、見張りごとに、計算機を開き、見張る仕事を読み、伝えることがあれば AI を起こし、計算機を手放すまでを、その見張りの組織で行う。2 つの組織の見張りで、計算機の id も仕事の id も同じでも、それぞれ自分の組織の計算機を使う（上流）—— 変異 3 本
    - 検査 TST-4351 `test/tenant-background-loops.test.ts` `polls each tenant's monitors and tears down each sandbox handle under that tenant`
  - PRM-1975 24 時間以上の間隔でくり返す定期実行は断られ、答えは、時刻で決める予定の方を示す。24 時間にわずかに足りない間隔は受け付ける（上流）—— 変異 3 本
    - 検査 TST-4522 `test/cron-schedule-guardrails.test.ts` `rejects a daily (24h) everyMs interval, steering to {cron,timezone}`
    - 検査 TST-4523 `test/cron-schedule-guardrails.test.ts` `rejects a weekly everyMs interval`
    - 検査 TST-4524 `test/cron-schedule-guardrails.test.ts` `allows an interval just under 24h`
  - PRM-1976 人や AI が、1 分より短い間隔でくり返すよう決めた定期実行は断られる（上流）—— 変異 1 本
    - 検査 TST-4525 `test/cron-schedule-guardrails.test.ts` `rejects recurring schedules faster than once a minute`
  - PRM-1977 終わりの時を決められるのは、間隔でくり返す定期実行だけ。最初の回より前の終わりは断られる。数で書かれていない終わりも断られ、終わりだけを外して、いつまでも続く予定にはしない（上流）—— 変異 4 本
    - 検査 TST-4526 `test/cron-schedule-guardrails.test.ts` `a bounded interval cannot silently become unbounded or end before its first slot`
  - PRM-1980 人や AI が、最初の時が 1 時間以上前の定期実行を決めようとすると、1 度だけの物もくり返す物も、どれほど昔でも断られ、答えに今の時刻が出る。最初の時が先の物と、最初の時を書いていない物は受け付ける（上流）—— 変異 8 本
    - 検査 TST-4529 `test/cron-schedule-guardrails.test.ts` `rejects a one-shot firstFireAt in the past, naming the current clock`
    - 検査 TST-4530 `test/cron-schedule-guardrails.test.ts` `rejects a recurring schedule whose firstFireAt is in the past`
    - 検査 TST-4531 `test/cron-schedule-guardrails.test.ts` `a firstFireAt too far back for Date to format still gets the past-time error`
    - 検査 TST-4532 `test/cron-schedule-guardrails.test.ts` `defaults the clock to the real now when none is given`
    - 検査 TST-4533 `test/cron-schedule-guardrails.test.ts` `allows a future firstFireAt`
    - 検査 TST-4534 `test/cron-schedule-guardrails.test.ts` `the past-time check ignores schedules without firstFireAt`
  - PRM-1981 最初の時が 30 秒前なら、まだ受け付ける。今すぐのつもりの定期実行が断られないようにするため（上流、retired）—— 変異 0 本
  - **REQ-69 暦で決めた定期実行は、その土地の時刻で動く**（上流）
    - 面: `dependency:croner`
    - PRM-105 暦の実行は決めた土地の時刻で動き、夏時間の切り替えでも時刻がずれない（上流）—— 変異 1 本
      - 検査 TST-462 `test/cron-store.test.ts` `a calendar cron fires at weekday 9am Pacific and reports the scheduled instant`
      - 検査 TST-463 `test/cron-store.test.ts` `calendar crons preserve local wall-clock time across DST shifts`
    - PRM-1979 時刻と時間帯で決めた定期実行は、どちらも書いたとおりに残り、次の回は先の時になる（上流、retired）—— 変異 0 本
  - **REQ-427 見張り（watcher）は、持ち主が認めた元だけを持ち主の資格で読み、認めた範囲の外では動かず、取り消しや会員の外れで止まる**（上流）
    - 面: `route:GET /v1/watchers`、`route:POST /v1/watchers`、`trigger:Watcher`
    - PRM-1354 見張りは、持ち主が承認したあとにだけ保存される。旗 watch_without_approval が切れていれば、POST /v1/watchers は 202 を返し、承認まで何も保存しない。GET /v1/watchers は、本人の権限を持たない資格、本人の接続を使えない資格、bot の資格、チャンネルの範囲の資格には 403 を、配備の資格には 401 を返す。同じ受信箱の知らせが同時に 2 本来ても、実行は 1 本で、持ち主として 1 対 1 の会話で動く。見張りを切ってもう一度承認しても、読み進めた位置を保つ。（上流）—— 変異 9 本
      - 検査 TST-3430 `test/watchers.test.ts` `only the owner can approve a feed, replay is safe and pausing retains its checkpoint`
    - PRM-1355 非公開の Slack チャンネルの見張りを保存できるのは、その会員だけ。会員でない人の保存は、会員でないことを理由に断られる。持ち主がチャンネルを外れたあとは、用意済みの実行も断られ、見張りに会員でないという失敗が残る。旗 watch_without_approval が入っていれば、POST /v1/watchers は承認なしで 201 を返して保存する。実行の文には投稿の id が入り、投稿の本文は入らない。（上流）—— 変異 5 本
      - 検査 TST-3431 `test/watchers.test.ts` `a private watch batches new posts per owner and rechecks channel membership`
    - PRM-1356 Gmail の見張りは、履歴の頁を読む途中で失敗すると、そこまで読み進めた位置を保ち、資格の値を含まない失敗を 1 件記録する。Gmail にその履歴がもう無い（404）ときは、最近のメールから立て直し、位置を今のところへ進め、失敗の印を消す。失敗した回と立て直しの回を合わせて、起こす実行は 1 本。つながった受信箱が別のアドレスなら、保存は `mailbox changed` で断られ、見張りは切れたままになる。（上流）—— 変異 10 本
      - 検査 TST-3432 `test/watchers.test.ts` `sync renews without skipping pages, recovers expired history and rejects account changes`
    - PRM-1357 常設の許しで同僚の Gmail を見る見張りは、許しが名指すグループでだけ動く。ほかのグループでの承認と、1 回だけの許しでの承認は 400 を返し、個人の範囲からの保存は 403 を返す。持ち主がグループを外れているあいだは Gmail を読まない。許しが取り消されると、それ以上は読まず、見張りは切れ、待っていた実行は常設の許しを理由に断られる。同じグループへの新しい許しがあっても断られる。（上流、retired）—— 変異 0 本
    - PRM-1358 Gmail の知らせの履歴の番号は、桁をそのまま保つ。9007199254740993 は `9007199254740993` のまま、文字列 `00123` は `00123` のままになる。`1e3`、`-1`、`0x10`、空の文字列のように、数字だけの並びでない値は断る。（上流）—— 変異 4 本
      - 検査 TST-3434 `test/watchers.test.ts` `mail cursors preserve exact integers`
    - PRM-1370 POST /v1/watchers は、グループの範囲からの Gmail の見張りには、頼んだ会員本人の受信箱でも、同僚がそのグループに常設の許しを出した受信箱でも、403 と wrong_watch_scope を返し、何も保存しない。本人の範囲から、その許しで同僚の受信箱を見張る求めにも、同じ答えを返す。（AMATE）—— 変異 3 本
      - 検査 TST-3443 `test/watchers.test.ts` `a group cannot watch a member's Gmail, not even through that member's standing grant`
      - 検査 TST-3446 `test/watchers.test.ts`
- **REQ-45 受信箱（届いた仕事を AI が片付ける）**（上流）
  - 区分: `src/loops`、`src/suggestions`
  - 面: `route:GET /v1/loops/:id/items`、`route:GET /v1/loops/:id/items/:itemId`、`route:PATCH /v1/loops/:id`、`route:POST /v1/loops/:id/fire`、`route:POST /v1/loops/:id/outputs/:outputId/decide`、`loop-source:slack`、`route:GET /v1/inbox`、`route:GET /v1/loops/:id/items/:itemId/image`、`trigger:Loop`、`web-ui-pane:inboxView`、`web-ui-view:inbox`、`web-ui-view:loops`
  - PRM-141 受信箱は、空の下書きを送らず、決めたメールの口と正しい宛先でしか送らず、送れないときに別の下書きや口へ替えない（上流）—— 変異 1 本、升 GRD-1
    - 検査 TST-562 `test/loop-source-send.test.ts` `an empty draft never leaves the house`
    - 検査 TST-563 `test/loop-source-send.test.ts` `Gmail sends only through the explicitly bound account`
    - 検査 TST-564 `test/loop-source-send.test.ts` `Gmail drafts preserve recipient lists and reject invalid recipients without falling back`
    - 検査 TST-565 `test/loop-source-send.test.ts` `Slack rejects an explicit invalid draft instead of sending the saved draft`
  - PRM-311 送信済みの Outlook のメールについてのチャットは、その人の Outlook 受信箱のループの上で、メールを読んだ Microsoft アカウントを覚えた Outlook の項目として存在し、その返信はそのアカウントで Graph を通して Outlook の会話に 1 度だけ入る。Outlook のループが無いときはチャットを断る（AMATE）—— 変異 3 本
    - 検査 TST-1304 `test/outlook-sent-chat.test.ts` `a sent Outlook email opens a chat on the Outlook loop and its reply goes out once through Graph`
    - 検査 TST-1308 `test/outlook-sent-chat.test.ts`
  - PRM-323 送信済みメールから開いた会話は、その人自身のメッセージで終わるので、受信箱の同期で返信済みとして閉じられない。返信が送られると閉じ、送信済みメールから開き直すと、閉じていたものが開き直る（AMATE）—— 変異 3 本
    - 検査 TST-1308 `test/outlook-sent-chat.test.ts`
    - 検査 TST-1335 `test/outlook-sent-chat.test.ts` `a conversation opened from sent mail is never closed as replied, on any path, and opening it again reopens one that was closed`
    - 検査 TST-1336 `test/outlook-sent-chat.test.ts` `a Gmail conversation opened from sent mail stays open when the verdict sees the person's own reply last`
    - 検査 TST-3754 `test/outlook-verdict.test.ts` `an Outlook conversation opened from sent mail reads its default mailbox and does not close as replied on the owner's own message`
  - PRM-1252 Gmail の push を設定した配備で、POST /v1/loop-ingress/gmail は、authorization の無い push に 401 を返す。確かめの通った知らせでも、どの Gmail の取り込み元も見ていないアドレス宛てなら、202 を返して配達を記録しない（AMATE）—— 変異 3 本
    - 検査 TST-2263 `test/loop-ingress.test.ts`
    - 検査 TST-3293 `test/loop-ingress.test.ts` `Gmail routes verified mailbox notifications over HTTP and retains cursor across renewal`
  - PRM-1253 Gmail の push を設定し、宛先のアドレスから組織を引ける配備で、POST /v1/loop-ingress/gmail は、Gmail の取り込み元が見ているアドレス宛ての確かめの通った知らせに 202 を返し、その historyId が取り込み元の覚えている historyId（試したのは 10）より新しければ、それを処理すると変化を 1 回取りに行き、取り込み元は historyId 20 を覚える。後から来た、より古い historyId の知らせ（試したのは 20 の後の 11）には 202 を返し、何も取りに行かない（AMATE）—— 変異 3 本
    - 検査 TST-2263 `test/loop-ingress.test.ts`
    - 検査 TST-3293 `test/loop-ingress.test.ts` `Gmail routes verified mailbox notifications over HTTP and retains cursor across renewal`
  - PRM-1261 GET /v1/loops/:id/items/:itemId は、ループの持ち主の AI が自分の DM から求めると、その id の項目を返し、存在しない項目の id には 404 を返す（AMATE）—— 変異 2 本
    - 検査 TST-1296 `test/loop-item-routes.test.ts`
    - 検査 TST-3302 `test/loop-item-routes.test.ts` `listing returns the ledger view with per-state counts and filters`
  - PRM-1487 AI が、ループの同じ項目に、AI の実行で行う同じ操作を同じ瞬間（同じミリ秒）に 2 回呼んでも、どちらも実行され、2 回目が 1 回目の繰り返しとして失敗しない（AMATE）—— 変異 1 本
    - 検査 TST-339 `test/loop-fire.test.ts`
    - 検査 TST-3624 `test/loop-fire.test.ts` `a ship, an item action or a work turn counts only when the agent reports its result`
  - PRM-1843 本体は、動いているループの受け口を見回るとき、それぞれの持ち主がまだ使える人かを、その受け口の組織で確かめる。最初の見回りと、その後はおよそ 1 日に 1 度、届いて済んでから 30 日を過ぎた物を、どの組織の物も消す（上流）—— 変異 3 本
    - 検査 TST-4348 `test/tenant-background-crons.test.ts` `renews, processes and prunes each tenant's loop ingress under that tenant`
  - PRM-1844 動いているはずのループが、決めた時間より長く動いていないと分かり、ループの調子が前の見回りより悪くなったと見たとき、本体は、きっかけが死んでいるらしいという知らせを、そのループに決めた送り先へ、ループの組織のために送る。ただし、ループの持ち主がその送り先を見られるときだけ（上流）—— 変異 2 本
    - 検査 TST-4349 `test/tenant-background-crons.test.ts` `pings each tenant's stale loop under that tenant`
  - PRM-2032 Gmail の知らせを受ける設定のある配備では、決めた受け手と service account の、Google の鍵で署名した知らせは、名指した住所を見張る Gmail の取り込み元に届けを 1 件入れる。別の鍵の署名、別の受け手あて、別の service account の物は 401 になり何も入らず、別の受信箱の知らせは 202 になるが、その取り込み元には何も入らない（AMATE）—— 変異 5 本
    - 検査 TST-4611 `test/outside-entrances.test.ts`
    - 検査 TST-4616 `test/outside-entrances.test.ts` `a Gmail notice is taken in only when Google signed it for this address and this service account`
  - **REQ-40 受信箱の同期は、前回のあとに新着が無ければ AI を起こさない**（AMATE）
    - PRM-65 受信箱の同期がエージェントを起こすのは、最初の同期か 6 時間たった同期、開いた項目、最後の良い同期以降の Slack の知らせ、失敗した確認のときだけである（AMATE、retired）—— 変異 0 本
    - PRM-349 良い受信箱の同期だけが、最後の良い同期の印を動かす（AMATE）—— 変異 2 本、升 GRD-7
      - 検査 TST-339 `test/loop-fire.test.ts`
      - 検査 TST-2092 `test/loop-fire.test.ts` `the scan watermark moves only on a clean discovery fire, untouched by failures or item-only fires`
  - **REQ-86 受信箱のカードは、待っている話への本人の新しい返事でだけ閉じ、古い返事や別の会話や読めなかった元では閉じない**（上流）
    - PRM-143 関係の無い会話や、他の元で起きたことは、カードの出来事として積まない（上流）—— 変異 1 本
      - 検査 TST-573 `test/inbox-realtime.test.ts` `events in unrelated conversations or other sources queue nothing`
    - PRM-144 元の会話が消えたか読めなくなった項目（Slack のチャンネルやスレッドが無い、チャンネルから外れた、アーカイブされた、Gmail のスレッドが無い）は、その理由を付けて skipped で閉じ、次の判定では読み直さない。認証の失敗は元が消えた扱いにせず、失敗として上げる（上流）—— 変異 2 本、升 GRD-6
      - 検査 TST-575 `test/inbox-pass.test.ts` `a deleted or unreadable source skips the item without an error and stops re-reading it`
      - 検査 TST-576 `test/inbox-pass.test.ts` `Gmail reads the item's own mailbox and treats a missing thread as gone`
  - **REQ-287 受信箱の画面が開く Gmail の受信箱のループは、頼んだ本人のものだけで、その同期の cron の要約を添える**（上流）
    - PRM-636 josh が surface が inbox:gmail のループを持つとき、josh の能力での GET /v1/loops/inbox はそのループつきで 200 を返し、ada の能力では {loop: null, syncCron: null} で 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
      - 検査 TST-2104 `test/loop-item-routes.test.ts` `the inbox resolver answers with the asker's own Gmail inbox loop and never another person's`
    - PRM-637 josh のループが Gmail を除くすべての種類の受信箱のループ（inbox:outlook と inbox:slack）であるとき、josh の能力での GET /v1/loops/inbox は {loop: null, syncCron: null} で 200 を返す。POST /v1/loops/inbox/sync-cron が surface が inbox:gmail の josh のループつきで答えた後は、GET /v1/loops/inbox がそのループつきで答える（AMATE）—— 変異 1 本
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
      - 検査 TST-2105 `test/loop-item-routes.test.ts` `the inbox resolver answers with no loop when the asker has every inbox kind except Gmail`
      - 検査 TST-2107 `test/loop-item-routes.test.ts` `the inbox resolver reports no loop until sync is set up`
    - PRM-638 surface が inbox:gmail の josh のループが、schedule {everyMs: 600000} と lastFiredAt 1234 で有効な cron cron-sync を名指すとき、josh の能力での GET /v1/loops/inbox は、そのループと syncCron {id: cron-sync, enabled: true, schedule: {everyMs: 600000}, lastFiredAt: 1234} つきで 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
      - 検査 TST-2106 `test/loop-item-routes.test.ts` `the inbox resolver summarises the Gmail inbox loop's sync cron`
    - PRM-2114 本人の DM で頼まれた AI は、その人自身の Gmail の受信箱のループを見つけ、mallory がまだ持っていない間は、alice のループも、mallory のほかの種類のループも返さず、ループは無いと答える（AMATE）—— 変異 3 本
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4714 `test/signed-in-actions.test.ts` `a person's agent finds that person's own mail inbox loop, and never another person's`
  - **REQ-327 ループの取り込み元の一覧と設定、振り分けの試しは、そのループを扱える人だけができ、断られた設定は取り込み元を増やさず、受信箱のループが切れた人には取り込み元を見せない**（上流）
    - PRM-740 alice のループへの POST /v1/loops/:id/ingestion は、mallory に 403 を返し、取り込みの元を足さない（AMATE、retired）—— 変異 0 本
    - PRM-741 alice のループの GET /v1/loops/:id/ingestion は、mallory に 403 forbidden を返し、alice のために inbox_loops が切れているあいだは alice に 403 feature_disabled を返し、入っているあいだは alice の 1 つの webhook の元を alice に一覧する（AMATE）—— 変異 3 本
      - 検査 TST-2252 `test/loop-ingress.test.ts` `only someone who may administer the loop lists its ingestion sources, and only while inbox loops are on`
      - 検査 TST-2263 `test/loop-ingress.test.ts`
    - PRM-742 josh のループの POST /v1/loops/:id/triage/preview は、mallory に 403 forbidden を返す（AMATE、retired）—— 変異 0 本
    - PRM-1026 ループの持ち主でなく、org_admin としても通らない mallory に、ループの道は 403 を返す。alice のループへの POST /v1/loops/:id/ingestion は 403 を返し、取り込みの元を足さない。josh のループの POST /v1/loops/:id/triage/preview は 403 forbidden を返す（AMATE）—— 変異 3 本
      - 検査 TST-1896 `test/loop-ingress.test.ts` `ingestion configuration rejects nonowners and accepts its owner`
      - 検査 TST-2253 `test/loop-routes.test.ts` `only someone who may administer the loop previews its triage`
      - 検査 TST-2263 `test/loop-ingress.test.ts`
    - PRM-2019 inbox_loops が 2 人とも開いているとき、alice の個人のループに、Web の画面の /api の番地からサインインの印を付けて頼むと、alice は webhook の取り込み元を足し、それを切れる。mallory はどちらも 403 forbidden になり、取り込み元は増えず、入ったままになる（AMATE）—— 変異 3 本
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4602 `test/signed-in-actions.test.ts` `the owner adds an event source to a loop and turns it off from the web screen, and another person does neither`
  - **REQ-328 知らせ先（destinationKey）を付けてループを作れるのは生きた人の回だけで、断られた求めはループを作らない**（上流）
    - PRM-743 destinationKey alerts つきの POST /v1/loops は、josh の人の権限なしの能力トークンに 202 approval_required を返し、ループを保存しない（AMATE）—— 変異 2 本
      - 検査 TST-2254 `test/loop-routes.test.ts` `only a live human can create a loop with an escalation destination`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4795 `test/loop-entrances.test.ts` `PRM-743: POST /v1/loops with the destinationKey alerts answers 202 approval_required to josh's capability token without his person authority, and stores no loop`
  - **REQ-391 やること（To-dos）は、本人の分だけを夜ごとに作り直して見せ、本人が済み・見送りにしたものは次の一覧に戻さない**（上流）
    - 面: `route:GET /v1/todos`、`route:POST /v1/todos/:id`
    - PRM-1106 人の To-dos の一覧は、その人が済み・見送りにしたものを出さず、その人の最新の一覧に無い id や、自分の To-dos を持たない人の閉じる求めは false を返して何も変えない（AMATE）—— 変異 2 本
      - 検査 TST-3094 `test/todos.test.ts` `done and dismissed to-dos stay hidden and reach the next run's task, only for their owner`
      - 検査 TST-3095 `test/todos.test.ts`
  - **REQ-401 受信箱の同期の間隔は、丸めずに定期実行の決まりで確かめ、決まりに合わない間隔を断る**（上流）
    - PRM-1110 受信箱の同期の定期実行が既にある人が、間隔 everyMs に 30 秒（30000）を渡して POST /v1/loops/inbox/sync-cron を求めると、400 で断られる（AMATE）—— 変異 1 本
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
      - 検査 TST-3100 `test/loop-item-routes.test.ts` `sync-cron is created once, refreshes stale task text, and disables on request`
- **REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）**（上流）
  - 区分: `src/skills`
  - 面: `admin-view:skills`、`route:DELETE /v1/skills/:id`、`route:POST /v1/skills/:id/restore`、`route:PUT /v1/skills/:id`、`plugin:onboarding`、`route:DELETE /v1/admin/skill-packs/:id`、`route:DELETE /v1/admin/skills/:id`、`route:GET /v1/admin/skill-packs`、`route:GET /v1/admin/skill-packs/:id/catalog`、`route:GET /v1/admin/skills/:id`、`route:PATCH /v1/admin/skill-packs/:id`、`route:POST /v1/admin/skill-packs`、`route:POST /v1/admin/skill-packs/:id/import`、`route:POST /v1/admin/skill-packs/:id/sync`、`sweeper:skill-sync`、`tool-action:skills.share`、`tool:skills`、`web-ui-view:skills`
  - PRM-237 管理者がパックを取り込み直すと、リポジトリから消えたスキル・名前の変わったスキル・取り込めなくなったスキルは片づけられ、変わらないスキルは残り、1 つの持ち主に取り込み直しても、ほかの持ち主に取り込んだスキルは片づけられず、取り込んだスキルは 1 つずつ片づけられる（上流）—— 変異 1 本、升 GRD-1
    - 検査 TST-963 `test/skill-packs-routes.test.ts` `re-import archives removed/renamed/now-ineligible skills and keeps unchanged ones`
    - 検査 TST-964 `test/skill-packs-routes.test.ts` `re-importing into ONE scope archives only that scope's deselected skills, not another scope's`
    - 検査 TST-965 `test/skill-packs-routes.test.ts` `a single imported skill can be un-indexed (archived) via DELETE /admin/skills/:id`
  - PRM-240 スキルのファイルは、そのスキルを読み込むと作業場に置かれて次の回にも残り、片づけたスキルのファイルは読み込めず、ふだんの作業（命令を動かす・ファイルを読み書きする）では、AMATE はスキルのファイルを作業場に書き出さない（上流）—— 変異 1 本
    - 検査 TST-974 `test/skills-callable.test.ts` `ordinary sandbox work never touches the skills tree`
    - 検査 TST-975 `test/skills-callable.test.ts` `skill files stay on the computer across turns`
    - 検査 TST-976 `test/skill-tool.test.ts` `execute, read, write and background never trigger skill synchronization`
  - PRM-342 元の版を追いかけるパックは、元の版が進んだときだけ取り込み直し、版を止めたパックは、元の版が進んでも取り込み直さずに新しい版があるかの印を付け、元の版の先頭が止めた版と同じなら印を外す（上流）—— 変異 2 本
    - 検査 TST-1435 `test/skill-sync-engine.test.ts` `tracked pack: fast-path skips reconcile when HEAD == last good commit`
    - 検査 TST-1436 `test/skill-sync-engine.test.ts` `tracked pack: reconciles when HEAD has advanced`
    - 検査 TST-1437 `test/skill-sync-engine.test.ts` `pinned pack: sets updateAvailable when the line advanced past the pinned commit`
    - 検査 TST-1438 `test/skill-sync-engine.test.ts` `pinned pack: clears a stale updateAvailable when HEAD == pinned commit`
  - PRM-356 パックを扱えるのは管理者だけで、管理者がパックを扱うと、監査の記録に残る（上流）—— 変異 1 本、升 GRD-1・GRD-4
    - 検査 TST-966 `test/skill-packs-routes.test.ts` `skill-pack routes are admin-only and audited`
  - PRM-1541 CI の見張りは、待ちの点検があるうちは、飛ばされた点検や取り消された点検が並んでいても見続け、全部の点検が通ったら成功と答える。失敗した点検があれば、ほかが待ちでもすぐに終える。つながらない失敗は決まった回数だけ試し直す。知らない終わり方をした返事は、通ったとは数えない。全体の期限が来れば、固まった求めも、待ちも、試し直しも終える（上流）—— 変異 4 本
    - 検査 TST-3840 `test/ci-watch.test.ts` `pending exit 8 and exit 0 poll until a complete passing snapshot`
    - 検査 TST-3841 `test/ci-watch.test.ts` `pending snapshots can replace skipped or cancelled checks before passing`
    - 検査 TST-3842 `test/ci-watch.test.ts` `transport errors exhaust the bounded retry budget`
    - 検査 TST-3843 `test/ci-watch.test.ts` `real failed checks stop immediately, including mixed pending checks`
    - 検査 TST-3844 `test/ci-watch.test.ts` `unknown exit code propagates and valid-looking partial output cannot pass`
    - 検査 TST-3845 `test/ci-watch.test.ts` `overall deadline kills a hung gh request`
    - 検査 TST-3846 `test/ci-watch.test.ts` `a request timeout retries within the overall deadline`
    - 検査 TST-3847 `test/ci-watch.test.ts` `pending sleep and retry backoff cannot exceed the overall deadline`
  - PRM-1848 本体は、元の版を追いかけるスキルのパックを見回るとき、まだ一度も取り込んでいないパックを、それを持つ組織のために取り込む（上流）—— 変異 2 本
    - 検査 TST-4353 `test/tenant-background-loops.test.ts` `syncs each tenant's skill packs under that tenant`
  - **REQ-56 パック（リポジトリから取り込むスキルの束。リポジトリは、git という道具でファイルを版ごとに残す保管所）から作業場に書き出すファイルも、書き換えられたまま作業場に出ない**（AMATE、planned）
  - **REQ-290 スキルのパックの目録を見る・設定を変える・外す・同期するのは管理者だけができ、断られた変更と取り外しはパックを変えない**（上流）
    - PRM-647 登録されたパックの GET /v1/admin/skill-packs/:id/catalog は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-648 登録された固定のパックへの syncMode tracked つきの PATCH /v1/admin/skill-packs/:id は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返し、パックは固定のままである（AMATE、retired）—— 変異 0 本
    - PRM-649 登録されたパックの DELETE /v1/admin/skill-packs/:id は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返し、そのパックはなお登録された唯一のパックである（AMATE、retired）—— 変異 0 本
    - PRM-650 登録されたパックの POST /v1/admin/skill-packs/:id/sync は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE、retired）—— 変異 0 本
- **REQ-48 記憶と検索**（上流）
  - 区分: `src/memory`、`src/search`
  - 面: `admin-view:memory`、`route:GET /v1/admin/memory`、`route:POST /v1/memory/facts`、`route:POST /v1/memory/search`、`route:POST /v1/search`、`route:GET /v1/resources/search`、`route:GET /v1/admin/memory/scopes`、`tool-action:memory.search`、`tool:memory`、`web-ui-view:memory`
  - PRM-1060 parseMemoryProviderConfig は、passEnv が ["MEMORABLE_STORE_KEY"] の memorable の提供元と、env { DATABASE_URL: "postgres://qm", PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-never", MEMORABLE_API_KEY: "mk", MEMORABLE_STORE_KEY: "aa" } を受けると、provider.env を { PATH: "/usr/bin", MEMORABLE_API_KEY: "mk", MEMORABLE_STORE_KEY: "aa", MEMORABLE_BACKEND: "qm", MEMORABLE_DB_URL: "postgres://qm" } にし、redactValues.ANTHROPIC_API_KEY を "sk-never" にする。（上流）—— 変異 6 本
    - 検査 TST-2880 `test/memory-provider-config.test.ts` `provider config accepts a memorable provider with an allow-listed child environment`
  - PRM-1257 署名した GET /v1/resources/search は、問いに合う、その人の持つアプリ 4 つを kind apps に含める。カレンダーの種から作り表示名が無いか空白だけのアプリには、名前があっても、Accept-Language が en なら Calendar、ja なら 予定表 の題を付ける。種が無く表示名が空白だけのアプリには、その名前を題にする（AMATE）—— 変異 4 本
    - 検査 TST-3296 `test/seeded-calendar-search.test.ts` `an app found by search is titled in the reader's Accept-Language, falling back past a blank name`
    - 検査 TST-3297 `test/seeded-calendar-search.test.ts`
  - PRM-1371 AI が会話の発言を検索すると、空白の無い日本語の文の途中にある言葉でも、その発言が見つかる。日本語の文字のすぐ隣に書いた英語の言葉でも見つかる。長い発言の抜き出しには、検索した日本語の言葉が入る。（AMATE）—— 変異 3 本
    - 検査 TST-3444 `test/japanese-session-search.test.ts` `a word inside a Japanese sentence finds the message and anchors its excerpt`
    - 検査 TST-3447 `test/japanese-session-search.test.ts`
  - PRM-1437 記憶のプログラム memorable は、core の環境にある ALL_PROXY・HTTP_PROXY・NO_PROXY・LANG・LC_ALL・SSL_CERT_DIR・TMPDIR・MEMORABLE_API_URL・MEMORABLE_HOME・MEMORABLE_BACKEND と、PATH・HOME・HTTPS_PROXY・SSL_CERT_FILE・NODE_EXTRA_CA_CERTS・MEMORABLE_API_KEY・MEMORABLE_DB_URL をそのまま受け取る。MEMORABLE_DB_URL が無ければ、DATABASE_URL の値をその名で受け取る。それ以外で passEnv に名の無い変数は渡されず、環境が空のときに受け取るのは MEMORABLE_BACKEND の qm だけになる（AMATE）—— 変異 5 本
    - 検査 TST-3546 `deploy/layers/amate/test/setting-text-values.test.ts` `the memorable child process gets each of 17 listed environment settings as set, no unlisted one, core's database address when it has none of its own, and with none set only MEMORABLE_BACKEND qm`
    - 検査 TST-3602 `deploy/layers/amate/test/setting-text-values.test.ts`
  - PRM-1457 memory-embedding-model に、確かめた埋め込みのモデルを PUT すると保存し、モデルの一覧に選んだものとして出る。会話のモデル（試したのは gpt-5.5）には 400 を返し、null で消える（上流）—— 変異 3 本
    - 検査 TST-3572 `test/embedding-models.test.ts` `HTTP embedding selection accepts only known embedding models and survives a new recall`
  - PRM-1818 覚え書きを意味で探し、それがうまくいくとき、AI に示す本人と組織の覚え書きは、本体がその回のためにもう読んだ物から選ぶ。中身のある覚え書き帳を、そのために置き場から読み直さない（上流、retired）—— 変異 0 本
  - PRM-1880 本体が回のために思い出す覚え書きは、ノートごとに 1 つの見出しの下にまとまる。全部が入り切るとき、ノートは本体が渡された順に並ぶ。意味で探せるときは、1 つのノートの中では近い物から並び、探す文を埋め込みモデルへ送るのは、ノートがいくつあっても 1 回（上流、retired）—— 変異 0 本
  - PRM-1881 思い出した覚え書きは、ノートがいくつあっても、もっと長くと頼まれても、見出しを入れて 6,000 字までになる。本体のノートの覚え書きは、入り切らなければ丸ごと外れ、その後の短い物はまだ入れる（上流、retired）—— 変異 0 本
  - PRM-1882 外の記憶サービスが回のための文をひとかたまりで返すとき、その文はサービスの名が付いた自分の見出しの下に入り、繰り返しの行もそのまま残る。中の、見出しに見える行と閉じるタグは、そう読めない形に変えられる。残りの空きより長ければ、見出しと文の一部が入る空きがある限り、入る長さに切る（上流）—— 変異 3 本
    - 検査 TST-4395 `test/cross-scope-memory.test.ts` `a provider block keeps its repeated lines, escapes every line and stays inside the budget`
    - 検査 TST-4396 `test/cross-scope-memory.test.ts` `a recall-only provider's block gets one heading and fills the remaining budget`
    - 検査 TST-4397 `test/cross-scope-memory.test.ts` `an external block that fills its maxChars is trimmed to the remaining budget, not dropped`
  - PRM-1883 思い出しに使わないと設定した記憶サービスには、本体が回のために覚え書きを思い出すときに尋ねない。ほかのサービスには尋ねる（上流）—— 変異 1 本
    - 検査 TST-4392 `test/cross-scope-memory.test.ts` `provider routing excludes recall-disabled routes and embeds the query once`
  - PRM-1884 本体が覚え書きを思い出す間に外の記憶サービスが失敗したとき、そのサービスが「無くても続ける」設定（failOpen）なら、ほかから得た物で思い出しを続ける。そうでなければ、思い出しは失敗になる（上流、retired）—— 変異 0 本
  - PRM-1885 本体のノートの覚え書きのうち、ある会話の回の中で書き留めた物は、その同じ会話の回では思い出されず、そこからの検索でも見つからない。そのノートを読める別の会話では、どちらでも出る（上流）—— 変異 2 本
    - 検査 TST-4399 `test/cross-scope-memory.test.ts` `facts captured in a session are not recalled or searched back into that session`
  - PRM-1886 1 回の検索が、本体のノートをいくつも探すとき、どのノートの 2 件目よりも、それぞれのノートの 1 件目が先に来る。本人が居る部屋のノートは別（上流、retired）—— 変異 0 本
  - PRM-1895 記憶を使わないと印の付いた回（skipMemory）では、覚え書きを思い出さず、回の終わりに覚え書きを書き留めることもない。そういう回が承認を待った後にもう一度動くときも、印は付いたまま（上流）—— 変異 3 本
    - 検査 TST-4408 `test/memory-capture-async.test.ts` `skipMemory turns neither recall nor capture`
    - 検査 TST-4409 `test/memory-capture-async.test.ts` `approval replay preserves the memory opt-out`
  - PRM-1896 回の終わりに覚え書きを書き留めるのは、人が自分で送った便で始まった回だけ。手伝いの会話の回、予定で始まった回、別の会話からの便で始まった回、AI から話しかける回からは書き留めない（上流）—— 変異 4 本
    - 検査 TST-4410 `test/memory-capture-async.test.ts` `memory capture runs only for a person's own turn in a human conversation`
  - PRM-1897 回の返事は、その回からの覚え書きを書き終えるのを待たない。後の回も待たない。書き終えた後は、同じ人の、AI との別の 1 対 1 の会話の回で、その覚え書きを思い出せる（上流）—— 変異 2 本
    - 検査 TST-4411 `test/memory-capture-async.test.ts` `capture does NOT block the turn: the reply returns while extraction is still in flight`
    - 検査 TST-4412 `test/memory-capture-async.test.ts` `recall does NOT block on an in-flight capture; continuity is eventually-consistent`
  - PRM-1898 人の便が、AI を起こした理由を書いた包みに入って AI に届くとき、記憶のサービスには、包みの無い、本人が送ったままの便が「探すための便」として渡る（上流）—— 変異 1 本
    - 検査 TST-4413 `test/memory-capture-async.test.ts` `an addressed turn asks memory with the message the member sent, not its wake envelope`
  - PRM-1899 回の終わりに、モデルが便と返事を読んで事柄の一覧を返し、文のある物が 1 つずつ、同じ文の覚え書きがまだ無ければ、覚え書きになる。モデルが失敗したとき、何も返さないとき、一覧でない物を返したときは、覚え書きは書かれず、エラーも外に出ない（上流）—— 変異 3 本
    - 検査 TST-4414 `test/memory-strategy-per-turn.test.ts` `per-turn captures the facts one oneShot extraction returns`
    - 検査 TST-4415 `test/memory-strategy-per-turn.test.ts` `per-turn swallows extraction failures and captures nothing`
    - 検査 TST-4416 `test/memory-strategy-per-turn.test.ts` `per-turn captures entries with text and nothing from empty or malformed output`
  - PRM-1900 ほかの回とまとめずに 1 つの回から書き留める物は、話した人、会話、セッション、実行の番号と一緒にノートへ渡される。モデルが札を付けなかった事柄は、「ふつう」でも「扱いに注意」でもなく「分からない」として渡される（上流）—— 変異 5 本
    - 検査 TST-4417 `test/memory-strategy-per-turn.test.ts` `automatic capture carries the full turn and delivery context`
  - PRM-1904 1 つのセッションでの 1 人の回は集めておき、静かな時間（MEMORY_CAPTURE_QUIET_MS）が過ぎたら、そこから覚え書きを書き留める。集めた回の数が上限（MEMORY_CAPTURE_MAX_TURNS）に届いたら、待たずに書き留める（上流）—— 変異 3 本
    - 検査 TST-4422 `test/memory-per-turn.test.ts` `burst debounce: turns within the quiet window flush as one extraction after it elapses`
    - 検査 TST-4423 `test/memory-per-turn.test.ts` `burst debounce: a full burst flushes immediately at captureMaxTurns`
  - PRM-1905 書き留めのやり方を agent-only にすると（MEMORY_STRATEGY）、回の終わりに覚え書きは書き留められず、それについての、AI への指示の行が用意される。per-turn にすると、回の終わりに書き留められる（上流）—— 変異 3 本
    - 検査 TST-4424 `test/memory-strategy-agent-only.test.ts` `agent-only strategy: no automatic extraction, curation guidance in promptLines`
    - 検査 TST-4425 `test/memory-strategy-agent-only.test.ts` `createMemoryStrategy('agent-only') returns the agent-only strategy`
    - 検査 TST-4431 `test/memory-strategy-per-turn.test.ts` `MEMORY_STRATEGY parsing: per-turn is the default, agent-only disables post-turn extraction`
  - PRM-1906 思い出したノートの見出しでは（本人だけの会話で思い出す部屋の分を除く）、人は名簿の名で、チャンネルは # と名で、グループの会話はその名で出る。グループの名が名簿に無ければ、参加者の名で出る。どれも名簿に無いとき、人は id で、部屋はノートの番地で出る（上流、retired）—— 変異 0 本
  - PRM-1907 覚え書きの札を付け直す script（backfill-memory-sensitivity）は、ノートと違う場所のセッションで書き留めた物、出所の一覧が空でないのにそのノートが入っていない物、出所に別の人が入っている物を外す。自分のノートのほかに部屋や組織が入っていることは、外す理由にならない（上流）—— 変異 4 本
    - 検査 TST-4427 `test/backfill-memory-sensitivity.test.ts` `isCrossScopeRow recovers self-only, viral-tainted, and legacy empty-source rows`
    - 検査 TST-4428 `test/backfill-memory-sensitivity.test.ts` `isCrossScopeRow skips genuine cross-scope rows`
  - PRM-1908 外さずに残り、モデルが「ふつう」か「扱いに注意」の札を付けた覚え書きのうち、出所が分からないと印の付いた物と、出所がちょうど自分のノート 1 つでない物を、その script は、札が同じままでも書き直す物に数える。どれも変わらない物は数えない。モデルがひとまとまりの覚え書きに札を付けられないときは、失敗する 1 件だけになるまで半分に分ける。その 1 件は知らせに出て札が付かず、ほかには札が付く（上流）—— 変異 5 本
    - 検査 TST-4429 `test/backfill-memory-sensitivity.test.ts` `needsUpdate flags bloated sources, empty sources, source_unknown, or label change`
    - 検査 TST-4430 `test/backfill-memory-sensitivity.test.ts` `classifyBatchWithSplit splits failing batches and isolates single-row failures`
  - PRM-1909 1 回の検索が本体のノートと外の記憶サービスの両方を探すとき、両方にある文を除けば、どちらの 2 件目よりも、それぞれの 1 件目が先に来る。ノートの側にたくさん見つかっても、サービスの 1 件目は押し出されない（上流、retired）—— 変異 0 本
  - PRM-1910 検索で見つかった、外の記憶サービスの物に番地（サービスの名とそこでの id）が付くのは、そのサービスに忘れさせることが本体からできるときだけ（上流）—— 変異 1 本
    - 検査 TST-4433 `test/memory-recall-identity.test.ts` `search shows a brain ref only for a provider QM can forget through`
  - PRM-1911 本体のノートの覚え書きと、外の記憶サービスの事柄は、id が同じでも文が違えば別の物として扱う。検索ではそれぞれが出て、本体から忘れさせることができるサービスの事柄には、それぞれの番地が付く（上流）—— 変異 1 本
    - 検査 TST-4434 `test/memory-recall-identity.test.ts` `equal fact ids from two brains and the notebook stay separate copies, and only the notebook copy is withdrawn`
  - PRM-1912 大文字小文字と両端の空白を除いて同じ文が、本体の 2 つのノートにあるとき、または本体のノートと外の記憶サービスにあるとき、思い出した覚え書きの中でも、検索で見つかった物の中でも 1 回だけ出る。出るのは本体のノートの物で、本体のノートどうしなら先のノートの物。検索では、ほかの写しの番地も、あれば並べて示す。1 つのサービスが 2 つのノートの分として同じ事柄を返すとき、検索では 1 回だけ、番地も 1 つだけで出る（上流、retired）—— 変異 0 本
  - PRM-1913 2 か所にある文は、出る方の写しが自分のノートの中で居る順番に並び、もう 1 つ写しがあるからといって前には出ない。先の写しが空きに入らず、もう 1 つの写しが代わりに出るときは別。もう 1 つの写しが出るはずだった番には、そちらのノートかサービスの次の物が出る（上流、retired）—— 変異 0 本
  - PRM-1914 同じ文が本体の 2 つのノートにあり、出るはずの写しが、思い出した覚え書きのための残りの空きに入らないとき、もう 1 つの写しが入るなら、そちらが出る（上流、retired）—— 変異 0 本
  - PRM-1915 思い出した覚え書きのための空きは、ノートと外の記憶サービスが 1 件ずつ順番に埋める。100 字ほどの覚え書きがいっぱいに入ったノートが 8 つあっても、どのノートの物も出る（上流、retired）—— 変異 0 本
  - PRM-1916 1 つの会話で初めて覚え書きを思い出したとき、思い出した物が全部 AI に渡る。その後の回では、本体のノートから思い出した物のうち、同じ文でまだ渡していない物だけが渡る。そういう物が無く、消えた物も無く、それらのノートを AI がまだ読めるなら、その覚え書きについては何も言わない。会話の古い部分が要約されて、最初の物を運んだ便が AI の読む範囲から外れたら、思い出した物を改めて全部渡し、それより前に渡した物はもう数えない（上流、retired）—— 変異 0 本
  - PRM-1917 最初の覚え書きを運んだ便が AI の読む範囲にまだあるあいだ、会話の中で前に AI に渡した、本体のノートの覚え書きが、消されたか文を直されたとき、そのノートの前の覚え書きが何件まとめられたか消えたかが、文は出さずに AI に伝わる。直された覚え書きがその回に思い出されなくても伝わる。そこに出るノートの名が、新しい行を始めることはできない（上流）—— 変異 4 本
    - 検査 TST-4434 `test/memory-recall-identity.test.ts` `equal fact ids from two brains and the notebook stay separate copies, and only the notebook copy is withdrawn`
    - 検査 TST-4444 `test/memory-recall-delta.test.ts` `later recalls add only new facts, stay silent on held ones and withdraw deleted ones`
    - 検査 TST-4447 `test/memory-recall-delta.test.ts` `an edited fact withdraws its earlier text even when the new text is not selected`
    - 検査 TST-4448 `test/memory-recall-delta.test.ts` `a withdrawal note keeps a label's line breaks and headings on its own line`
  - PRM-1919 どの覚え書きを AI に渡したかを本体が便と一緒に残す記録は、会話の古い部分を要約するための文には入らない（上流、retired）—— 変異 0 本
  - PRM-1920 最初の覚え書きを運んだ便が AI の読む範囲にまだあるあいだ、外の記憶サービスが会話の中で前に返した行が、また出てこないとき、サービスが答えたか、時間切れだっただけなら、AI には何も言わない。サービスが断ったとき、止めてあるとき、その回に尋ねた記録が無いときは、記憶の出どころの一部がもう入っていないことが AI に伝わる。断ったサービスがまた答えるようになれば、返した行は改めて全部 AI に渡る（上流、retired）—— 変異 0 本
  - PRM-1921 外の記憶サービスが返す文は、ひとかたまりごとに見る。「もう渡した物」と数えられるのは、かたまりが丸ごと同じで、サービスも同じときだけ。前の物と 1 行だけ同じ、何行かのかたまりは丸ごと渡り、別のサービスから来た同じかたまりは、そのサービスの名の下に渡る（上流、retired）—— 変異 0 本
  - PRM-1922 覚え書きについて AI に新しく伝えることがある回で、外の記憶サービスが行を返したとき、その回に作られる「AI に渡した物」の記録に残るそのサービスの前の行は、その答えの行数までになる。記録が回のたびに大きくなり続けることはない（上流、retired）—— 変異 0 本
  - PRM-1924 AI は、本体の口で覚え書きを探す・読むとき、ノートを 1 つ名指せる。AI の印が、そのノートを思い出してよい物としても書いてよい物としても挙げていないなら断られる。名指さない検索は、印が思い出してよい物として挙げるノートを探し、見つかった物にはどのノートの物かが付き、印に無いノートの覚え書きは出ない（上流）—— 変異 5 本
    - 検査 TST-4459 `test/memory-agent-routes.test.ts` `reads and searches another authorized notebook but never writes it`
    - 検査 TST-4460 `test/memory-agent-routes.test.ts` `searches across every readable scope, labeling hits by scope`
    - 検査 TST-4461 `test/memory-agent-routes.test.ts` `cannot search a scope the token does not carry`
  - PRM-1928 AI の求めが組織のノートを「org」と名指し、AI の印に組織のノートへ書く権利があれば、AI はそこに足す・書き換える・消すことができる。求めがノートを名指さなければ、印にその権利があっても、覚え書きはその回のノートに入る。権利が無ければ、足すことも消すことも断られ、印が組織のノートを読ませもしないなら、「org」と名指して読むことも断られる（上流）—— 変異 6 本
    - 検査 TST-4467 `test/memory-agent-routes.test.ts` `scope:"org" writes the org notebook when the token carries orgWrite (admin turn)`
    - 検査 TST-4468 `test/memory-agent-routes.test.ts` `without scope:"org", an admin token still writes the turn's own notebook`
    - 検査 TST-4469 `test/memory-agent-routes.test.ts` `403s scope:"org" when the token carries no orgWrite (non-admin)`
  - PRM-1929 AI が本体の口で覚え書きを足すとき、名指せるのは組織のノートとペルソナのノートだけ。別の人のノートを名指した求めは、求めの誤りとして断られる（上流）—— 変異 1 本
    - 検査 TST-4470 `test/memory-agent-routes.test.ts` `400s an unknown scope selector`
  - PRM-1930 本人の権限で動く回では、AI は、その人が書けるペルソナのノートを名指して覚え書きを足せる。その人がペルソナを読めるだけなら断られる（上流）—— 変異 2 本
    - 検査 TST-4471 `test/memory-agent-routes.test.ts` `scope:persona:<id> writes for write/owner holders and 403s readers`
  - PRM-1932 記憶について何も書いていない印での検索は断られる。鍵を使うために作られた印は、ノートが書いてあっても、AI が覚え書きを探す・読む・足す・書き換える・消す口と、本人の外の記憶サービスへのつなぎを見る・決める・外す口のどれも開けない。印の無い、覚え書きを足す求めは通らない（上流）—— 変異 2 本
    - 検査 TST-4474 `test/memory-agent-routes.test.ts` `rejects a memoryless or wrong-audience token`
    - 検査 TST-4475 `test/memory-agent-routes.test.ts` `the Auto-pilot broker's policy scopes grant no access to memory routes`
    - 検査 TST-4476 `test/memory-agent-routes.test.ts` `rejects an unauthenticated call outright`
  - PRM-1933 AI の次の求めは、求めの誤りとして断られる。語の無い検索、1 件も無い、または 1 度に 20 件を超える覚え書きを足すこと、一覧の形でない書き換え、受け取る人・チャンネル・参加者を名指して足すこと（上流）—— 変異 7 本
    - 検査 TST-4477 `test/memory-agent-routes.test.ts` `400s malformed input`
  - PRM-1936 AI が本体の口で覚え書きを探し、無くても続ける設定の外の記憶サービスが失敗したとき、答えは誤りになって、サービスの名と失敗したことを示し、本体のノートで見つかった物も一緒に渡す（上流）—— 変異 3 本
    - 検査 TST-4480 `test/memory-agent-routes.test.ts` `answers 502 with stable codes, partial search results and the write's outcomes`
  - PRM-1937 AI が本体の口で覚え書きを足し、無くても続ける設定の外の記憶サービスが時間内に答えないとき、答えは誤りになる。サービスが保存したかどうかは分からないこと、本体はもう 1 度送ってはいないこと、足した数、本体のノートとサービスのそれぞれでどうなったかを示す。覚え書きは本体のノートに残る（上流）—— 変異 5 本
    - 検査 TST-4480 `test/memory-agent-routes.test.ts` `answers 502 with stable codes, partial search results and the write's outcomes`
  - PRM-1938 本体が、覚え書きを意味で探すための索引を作る間に、埋め込みモデルが 1 束の覚え書きで失敗したとき、失敗は知らされ、同じ本体の次の回はその束の後ろの覚え書きから進む。悪い束が 1 つあっても、後ろの覚え書きは止められない（上流、retired）—— 変異 0 本
  - PRM-1939 1 つの本体の中で、覚え書きの索引を作る回は重ならない。前の回がまだ働いている間に次の回が呼ばれたら、前の回に合流する（上流、retired）—— 変異 0 本
  - PRM-1940 本体は、覚え書きの索引を作るとき、埋め込みモデルが別の物に変わった、モデルの返すベクトルの長さが変わったと分かった、進んだ所の後ろに覚え書きが残っていない、のどの場合も、最初の覚え書きに戻る（上流、retired）—— 変異 0 本
  - PRM-1941 覚え書きに対して埋め込みモデルが前と違う長さのベクトルを返したとき、本体はそれを索引に入れず、長さが変わったことを知らせる。モデルが束を処理している間に、索引を作る役を失ったときや、止まるよう言われたときも、その束は入れない。止まるよう言われた回は、古いベクトルの片づけもしない（上流、retired）—— 変異 0 本
  - PRM-1942 本体は索引を作るとき、1 つの覚え書きから埋め込みモデルへ送るのは 8,000 字まで、1 度に求める覚え書きは 64 件まで。束がいっぱいなら同じ回で次の束へ進み、20 秒たったらやめる。覚え書きを取り出す所まで進み、途中で打ち切られなかった回は、終わりに古いベクトルを 1 度だけ片づける。モデルのベクトルの長さが分かった後は、モデルもその長さも同じあいだ、長さをもう 1 度尋ねるのは 10 分たってからで、回のたびには尋ねない（上流、retired）—— 変異 0 本
  - PRM-1943 ある組織の覚え書きの索引づくりが失敗しても、その回は後の組織へ進む。失敗は、どの組織の物かが分かる番号を付けて知らされる（上流、retired）—— 変異 0 本
  - PRM-1944 外の記憶サービス gbrain を、個人のノートだけにつなぎ、人が頼んだ物だけを受け取る設定にしたとき、思い出すときに gbrain へ尋ねるのは、個人のノートの分だけ。部屋・グループ・チーム・組織のノートの分は、本体のノートにだけ尋ねる。本体が自分から書き留める物は本体のノートに入り、gbrain へは送られない（上流）—— 変異 2 本
    - 検査 TST-4489 `test/gbrain-memory-provider.test.ts` `the gbrain recipe keeps the notebook first everywhere and sends only personal turns to gbrain`
  - PRM-1945 だれのために話しているかを知らせる設定の外の記憶サービスに、本体が本人として話すとき、本人がどのサインインを使っていても、サインインが結び付いた 1 つの id で名乗る。どの求めにも同じ id を付け、覚え書きを思い出すときと足すときは、呼び出しの中身にも付ける（上流）—— 変異 3 本
    - 検査 TST-4490 `test/gbrain-memory-provider.test.ts` `QM's gbrain requests satisfy the vendored contract's tools and actor rules`
  - PRM-1946 本体は、覚え書きを 1 件ずつの形で受け、書き込みごとに鍵も受ける外の記憶サービスへ、1 回の書き込みで 20 件まで送る。それより多ければ何回かに分け、それぞれに別の鍵を付ける。同じ回の中で同じ覚え書きをもう 1 度足すときは同じ鍵が付くので、サービスは繰り返しだと分かる。回の外で足すときは別の鍵になる。覚え書きに添える会話の名は 200 字で切る（上流、retired）—— 変異 0 本
  - PRM-1947 本体は、外の記憶サービスの答え方を区別して扱う。思い出しでは、覚え書きが返れば「あった」、空の答えと、サービスがその人を知らないときは「無かった」。サービスが受け取ったがまだ終えていない書き込みは「途中」。誤りは、本体か本人に権利が無いという印ならば「断られた」、サービスのほかの印ならば「失敗」とし、どちらもその印を一緒に残す（上流、retired）—— 変異 0 本
  - PRM-1949 本人だけの会話では、思い出すときに、本人につないだ外の記憶サービスへ、便の答えになる保存済みの頁も尋ねる。頁の一節は、頁の番地を付けて事柄の後に並び、この 2 つめの問い合わせでだけ見つかった事柄は入れない。頁の問い合わせをサービスが断っても、事柄は出る。部屋では、本人のサービスには何も尋ねない（上流）—— 変異 6 本
    - 検査 TST-4495 `test/gbrain-memory-provider.test.ts` `a registry gbrain brain recalls the conversation page that answers a member when no saved fact does`
  - PRM-1950 問いに合わせて答えを並べるようにも頼む設定の外の記憶サービスで本人の覚え書きを探すと、事柄と頁はサービスが並べた順に出て、2 度返された事柄は 1 度だけ出る。思い出しの答えにも同じ事柄があれば、そこにある日付と種類が付く。その後に、思い出しの答えのほかの事柄が続く。続くのは、サービスが問いに合わせて選んだ物と、本人の最近の事柄のうち探す言葉に合う物だけ（上流、retired）—— 変異 0 本
  - PRM-1951 問いに合わせて答えを並べるようにも頼む設定の外の記憶サービスが、その問い合わせを断っても、覚え書きの検索は、思い出しの答えの中で検索に合う物を出す。合う物が無ければ、サービスが断ったことを示し、「そんな覚え書きは無い」ようには見せない。サービスが答えたうえで合う物が無いときは、空の結果になり、困りごとは示さない（上流、retired）—— 変異 0 本
  - PRM-1952 問いに合わせて答えを並べるよう頼む設定になっていない外の記憶サービスが検索に対して返した物は、探す言葉と同じ語が 1 つも無くても、見つかった物の中に出る（上流、retired）—— 変異 0 本
  - PRM-1953 管理者や本体の手入れがだれかのノートに入れた覚え書きは、本体のノートにだけ残る。だれのために話しているかを知らせる外の記憶サービスへは、送ろうともしない。だから、そういう覚え書きが本人の名でそこに入ることはない（上流）—— 変異 1 本
    - 検査 TST-4497 `test/gbrain-memory-provider.test.ts` `an attested gbrain write never speaks for anyone but the turn's member`
  - PRM-1954 本体が自分から覚え書きを書き留めるとき、無くては続けない設定の外の記憶サービスが途中の分を断ると、書き留めは誤りで終わる。それでも本体のノートには全部の覚え書きが残る（上流、retired）—— 変異 0 本
  - PRM-1955 長い会話の中で人が便を書いたとき、本体が外の記憶サービスに尋ねる文はその便だけで、前の便は入れない。前の話が長くても、サービスは本人が尋ねたことを見つけられる（上流）—— 変異 1 本
    - 検査 TST-4499 `test/gbrain-memory-provider.test.ts` `a long conversation's recall asks gbrain with the member's message, within gbrain's question limit`
  - PRM-1956 本体のノートを意味で探して思い出すとき、索引に入っている合う覚え書きは、合わない新しい覚え書きが 100 件より多く後ろに並んでいても思い出される。索引に入っている覚え書きの中に合う物が 1 つも無ければ、その中からは何も思い出さず、代わりに新しい物を出すこともしない（上流、retired）—— 変異 0 本
  - PRM-1958 意味で探して思い出すとき、本体は覚え書きを読み終えるのを待たず、読んでいる間に、探す文を埋め込みモデルへ送る（上流、retired）—— 変異 0 本
  - PRM-1959 思い出すときに埋め込みモデルや索引の問い合わせが失敗したら、本体は代わりに新しい覚え書きから思い出し（本人だけの会話で思い出す部屋の分を除く）、失敗は知らされる。埋め込みモデルが止まっている間も、覚え書きを書き留めることと、言葉で探すことはできる（上流、retired）—— 変異 0 本
  - PRM-1960 ある回に本体が覚え書きを探す文は、その回の便と、その少し前に人と AI が言ったことからできている。道具が返した中身は入らない。便や前の便が長ければ切り、文は 4,100 字より短い（上流）—— 変異 5 本
    - 検査 TST-4506 `test/semantic-memory.test.ts` `recall query includes bounded dialogue, not tool payloads`
    - 検査 TST-4513 `test/room-notes.test.ts` `memoryRecallQuery, default routes, static overlay, and structured vs opaque reads`
  - PRM-1961 埋め込みモデルの答えが、頼んだ順と違う順で返っても、本体は答えに付いた番号でそれぞれの文に合わせ直し、どのベクトルも長さ 1 にそろえる（上流、retired）—— 変異 0 本
  - PRM-1962 本体は、使えない埋め込みモデルの答えを断る。断るのは、文に対するベクトルが無い答えと、付いた番号が違う答え、それに、空のベクトル、全部 0 のベクトル、有限の数でない物が混じったベクトル、数が 16,000 個を超えるベクトル（上流）—— 変異 7 本
    - 検査 TST-4507 `test/semantic-memory.test.ts` `embedding client orders responses and normalizes vectors`
    - 検査 TST-4508 `test/semantic-memory.test.ts` `malformed responses and provider errors do not expose provider payloads`
  - PRM-1963 埋め込みモデルの提供元が求めを断ったとき、本体の出す誤りの文には、提供元が返した中身の文は入らない（上流）—— 変異 1 本
    - 検査 TST-4508 `test/semantic-memory.test.ts` `malformed responses and provider errors do not expose provider payloads`
  - PRM-1964 埋め込みモデルが無いとき、思い出しは、どのノートからも新しい覚え書きを先に取る（本人だけの会話で思い出す部屋の分を除く）。場所に入りきらない古い覚え書きは出ない（上流、retired）—— 変異 0 本
  - PRM-1965 モデルの門（ゲートウェイ）の住所が変わっても、門の中での埋め込みモデルの名が同じなら、本体は前と同じモデルとして扱う（上流、retired）—— 変異 0 本
  - PRM-1966 意味で探して思い出している間、索引が答える前に覚え書きが書き換えられたら、古い文は出ない。索引の問い合わせが失敗したときは、本体が覚え書きを読み直すので、新しい文が出る。本体が読んだ物と違う版の覚え書きを索引が答えたときは、その覚え書きは出さない（上流、retired）—— 変異 0 本
  - PRM-1967 本人だけの会話で、本人が居る部屋の覚え書きを AI に思い出させるとき、本体が探すのは、思い出しに本体のノートを使う設定の部屋だけ。外の記憶サービスだけを使う設定の部屋は除く。その会話で AI がこうした部屋の 1 つを名指しして覚え書きを読むときは、その部屋を受け持つのが本体のノートで、そこからの思い出しが入っているときだけ出る（上流）—— 変異 4 本
    - 検査 TST-4513 `test/room-notes.test.ts` `memoryRecallQuery, default routes, static overlay, and structured vs opaque reads`
  - PRM-1968 本人のノートとチャンネルのノートには、本体が、毎晩 3 時台に覚え書きを片づける予定を 1 つ作る。本人の予定は、作るときに本体が本人の「おすすめの作業」のために控えている時間帯で動き、そのとき控えが無ければロサンゼルスの時刻で動く。本人の予定の持ち主は本人、チャンネルの予定の持ち主はチャンネル自身。チームのノートには作らない（上流）—— 変異 6 本
    - 検査 TST-4514 `test/memory-tidy.test.ts` `the first fact in a notebook creates its nightly tidy cron near 3 AM`
  - PRM-1969 ノートを片づける予定に人が手を入れたら、本体は元に戻さない。変えた時刻はそのまま残り、切った予定は切れたまま、消した予定は作り直さない（上流）—— 変異 3 本
    - 検査 TST-4515 `test/memory-tidy.test.ts` `a claim interrupted before its cron was switched on is finished on the next capture`
    - 検査 TST-4516 `test/memory-tidy.test.ts` `never overrides the owner's edits or recreates a deleted tidy cron`
  - PRM-1970 ノートを片づける予定を作った後、有効にする前に本体が途切れたときは、次に本体がその予定を用意するときに有効にする。2 つめは作らない（上流）—— 変異 2 本
    - 検査 TST-4515 `test/memory-tidy.test.ts` `a claim interrupted before its cron was switched on is finished on the next capture`
  - PRM-1971 本体は、ノートに覚え書きが増えたときに、そのノートを片づける予定を用意する。見せてよい覚え書きが限られた会話から増えたときも同じ。新しく増えた物が無ければ用意しない（上流）—— 変異 2 本
    - 検査 TST-4517 `test/memory-tidy.test.ts` `captures that add facts ensure the notebook's tidy cron, including through disclosed views`
  - PRM-1972 夜の片づけは、最後にうまく終わった片づけの後に、覚え書きが増えたか変わったときだけ走る。そうでなければ、静かに終わった回として記録され、AI の回は始まらない。失敗した片づけは、うまく終わった物に数えない。人が手で始めたときは、何も変わっていなくても走る（上流）—— 変異 5 本
    - 検査 TST-4518 `test/memory-tidy.test.ts` `a scheduled fire runs the tidy only when the notebook changed since the last tidy`
    - 検査 TST-4519 `test/memory-tidy.test.ts` `a failed tidy does not count, and run-now always runs`
  - PRM-1973 本体が片づけのために作った、その予定から始まった回には、「ノートだけを扱う回」という印が付く。その予定の仕事の中身を人が書き換えた後も付く。題と仕事の中身が同じだけの別の予定には付かない（上流）—— 変異 3 本
    - 検査 TST-4520 `test/memory-tidy.test.ts` `only the claimed tidy job's turns see the notebook alone, whatever its title or task says`
  - PRM-1974 チャンネルに居るのが社内の人だけだと、本体が参加者の一覧から確かめられない間は、夜の片づけは断られる。外の人と共有しているチャンネルがその例。予定は有効なまま残り、断られた回は片づけたことに数えない。確かめられるようになれば走る（上流）—— 変異 3 本
    - 検査 TST-4521 `test/memory-tidy.test.ts` `room-owned tidy skips external or invalidated rooms without counting as tidied, then runs once internal`
  - **REQ-197 会社の知識の取り出し口を、MCP でつなぐ**（AMATE）
  - **REQ-289 管理画面の記憶の範囲の一覧と、記憶のノートを消す求めは管理者だけができ、断られた消す求めはノートを減らさない**（上流）
    - PRM-645 そのノートに保存された事実の id での DELETE /v1/admin/memory?scope=channel:C9 は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返し、ノートはその事実をまだ持つ（AMATE、retired）—— 変異 0 本
    - PRM-646 GET /v1/admin/memory/scopes は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE、retired）—— 変異 0 本
  - **REQ-380 本人の記憶の脳（url と client id）は、AI からは本人の DM と共有の構えが open の会話でだけ読み書きでき、構えが open でないチャンネルの会話では読めず変わらない**（上流）
    - PRM-950 共有の構えが設定されていないチャンネル C1 で作った admin-alice の live のエージェントの能力で呼んだ GET /v1/memory/brain は、返答に personal:U1、brain.acme.example、qm-personal、alice を含めずに 403 「ask the agent in a DM」を返す。彼女の DM personal:admin-alice で作った live の能力での同じ呼び出しは 200 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2528 `test/memory-registry-pg.test.ts` `an agent reaches every registry route only where the registry may be shown`
      - 検査 TST-2529 `test/memory-registry-pg.test.ts`
    - PRM-951 共有の構えが設定されていないチャンネル C1 で作った admin-alice の live のエージェントの能力で呼んだ、url https://brain.alice.example/mcp と clientId alice-qm を名指す PUT /v1/memory/brain は、返答に personal:U1、brain.acme.example、qm-personal、alice を含めずに 403 「ask the agent in a DM」を返し、memory registry の記録は元のままである。メンバーの brain が入った後は、彼女の DM personal:admin-alice で作った live の能力での同じ呼び出しは 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2528 `test/memory-registry-pg.test.ts` `an agent reaches every registry route only where the registry may be shown`
      - 検査 TST-2529 `test/memory-registry-pg.test.ts`
    - PRM-952 共有の構えが設定されていないチャンネル C1 で作った admin-alice の live のエージェントの能力で呼んだ DELETE /v1/memory/brain は、返答に personal:U1、brain.acme.example、qm-personal、alice を含めずに 403 「ask the agent in a DM」を返し、memory registry の記録は元のままである。彼女の brain が put された後は、彼女の DM personal:admin-alice で作った live の能力での同じ呼び出しは 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-2528 `test/memory-registry-pg.test.ts` `an agent reaches every registry route only where the registry may be shown`
      - 検査 TST-2529 `test/memory-registry-pg.test.ts`
  - **REQ-393 チャンネルの受け身の投稿から、部屋の記憶のノートに事柄を抜き出す**（上流）
    - 面: `sweeper:passive-channel-memory`
    - PRM-1262 名簿が Slack のチャンネル C_ENG・Slack のグループ G_OPS・Generic Chat のグループ 1 つを、それぞれ社内の人 Maya と Sam の部屋として覆う配備（試験の配備）で、受け身の取り込みの見回りは、1 回で、各部屋の投稿からモデルが抜いた事柄をその部屋のノート（チャンネル C_ENG、グループ G_OPS、Generic Chat のグループの範囲）に書き、読んだ投稿を取り込み済みにして、2 回目の見回りではモデルに何も聞かない（AMATE）—— 変異 3 本
      - 検査 TST-3303 `test/passive-channel-memory.test.ts` `passive capture extracts verified Slack channels, Slack groups, and Generic Chat groups strictly into each room`
      - 検査 TST-3304 `test/passive-channel-memory.test.ts`
- **REQ-49 Slack で使う**（上流）
  - 区分: `src/delivery`、`src/reach`、`src/slack`、`src/surface-cache`、`src/surfaces`
  - 面: `admin-view:ackemoji`、`admin-view:judgments`、`admin-view:slack-settings`、`dependency:@slack/bolt`、`dependency:@slack/socket-mode`、`dependency:@slack/web-api`、`dependency:emoji-datasource`、`identity-header:x-slack-request-timestamp`、`identity-header:x-slack-signature`、`outbound-host:api.slack.com`、`outbound-host:slack.com`、`route:DELETE /v1/admin/slack-installation`、`route:GET /v1/admin/ack-emoji-picks`、`route:GET /v1/admin/ambient-judgments`、`route:GET /v1/admin/slack-emoji`、`route:GET /v1/admin/slack-installation`、`route:GET /v1/admin/slack-mirror`、`route:GET /v1/admin/slack-mirror/messages`、`route:POST /slack/events`、`route:POST /v1/admin/slack-installation/start`、`route:POST /v1/deliveries/:id/ack`、`route:POST /v1/deliveries/ack-by-key`、`route:POST /v1/slack/managed/events`、`route:PUT /v1/admin/slack-installation`、`sweeper:slack envelope replay`、`sweeper:slack session status`、`tool-action:slack.delete`、`tool-action:slack.edit`、`tool-action:slack.post`、`tool-action:slack.reach`、`tool-action:slack.react`、`tool-action:slack.read_thread`、`tool-action:slack.search`、`tool-action:slack.whats_new`、`tool:slack`
  - PRM-1477 管理された Slack の入れ込みを始めると、QM_SLACK_SERVICE_TOKEN を持たせてサービスを呼び、それも会社ごとの鍵も無ければ、呼ばずに断る。QM_SLACK_APP_ID があれば、別の Slack アプリの入れ込みには 400 を返して保存せず、無ければ、どのアプリの入れ込みも保存する（AMATE）—— 変異 4 本
    - 検査 TST-3598 `deploy/layers/amate/test/setting-entry-values.test.ts` `the managed Slack service is called with QM_SLACK_SERVICE_TOKEN, and not at all without one`
    - 検査 TST-3599 `deploy/layers/amate/test/setting-entry-values.test.ts` `with QM_SLACK_APP_ID set only that Slack app can be installed, and without it any app can`
    - 検査 TST-3607 `deploy/layers/amate/test/setting-entry-values.test.ts`
  - PRM-1709 AI が reach の API で Slack のチャンネルかグループ DM に投稿を送り、メッセージを名指すと、投稿はそのメッセージのスレッドに入る。名指したメッセージが、本体の控えにある返信なら、その返信が入っているスレッドに入る。1 人への DM では、宛先はその人のままで、スレッドを添えて送る。この道で、メッセージを名指さないチャンネルへの投稿は、チャンネルそのものに出る（上流）—— 変異 4 本
    - 検査 TST-4154 `test/reach-thread.test.ts` `threads a channel or group DM post: the delivery target carries that message's thread`
    - 検査 TST-4155 `test/reach-thread.test.ts` `an unthreaded channel post keeps a bare channel target`
    - 検査 TST-4156 `test/reach-thread.test.ts` `threads a DM to a person without changing its principal target`
  - PRM-1710 投稿が、Slack のメッセージの番号の形をしていない物でスレッドを名指すと、正しくない求めとして断る。スレッドの名指しを、リアクションや削除と一緒に送った求めも断る（上流）—— 変異 3 本
    - 検査 TST-4157 `test/reach-thread.test.ts` `rejects a malformed threadTs`
    - 検査 TST-4158 `test/reach-thread.test.ts` `rejects threadTs combined with react or delete`
  - PRM-1725 Slack の人をメールの住所で見分ける設定では、ボットが書いた投稿の書き手は、住所が見つからなかったときにボットとして扱われる。住所のある書き手と、ボットが書いたのではない投稿の書き手は、そう扱われない。Slack の id で見分ける設定では、この決まりは誰もボットとしない（上流）—— 変異 4 本
    - 検査 TST-4180 `test/approval-bot-requester.test.ts` `bot-authored Slack messages keep bot provenance only when the author stayed a raw Slack id in email identity mode`
  - PRM-1734 外の人との仕事用に設定した Slack のワークスペースがある配備で、Slack のスレッドから頼まれた鍵が承認されたとき、仕事を続ける回は、そう設定していないワークスペースのグループのスレッドなら、もとの Slack のスレッドのものとして動く。そう設定したワークスペースのチャンネルのスレッドでは、その回は断られ、回は増えない（上流）—— 変異 2 本
    - 検査 TST-4189 `test/triggered-slack-resume.test.ts` `approving an ask from a Slack group thread resumes it when external Slack policies exist`
    - 検査 TST-4190 `test/triggered-slack-resume.test.ts` `a thread from a Slack account with an external policy still refuses triggered resumes`
  - PRM-1784 本体が Slack や Teams へ出す長い文を分けたり縮めたりするとき、切れ目にある、1 文字でできた絵文字を半分に割らない（上流、retired）—— 変異 0 本
  - PRM-1785 コードの囲みの無い長い文を Slack へ分けて出すとき、切れ目が太字（Slack では前後に星を 1 つずつ付ける）の途中に来るなら、その太字は次の部分の頭へ回す。太字が、その部分の初めの 4 分の 1 より後で始まり、その部分でそれより前にある星が 2 つずつ組になっているときに限る（上流、retired）—— 変異 0 本
  - PRM-1786 コードの囲みの無い長い文を Slack や Teams へ分けて出すとき、分けた部分をつなぐと元の文と同じになり、どの部分も決めた長さを超えない。短い文はそのまま出す（上流、retired）—— 変異 0 本
  - PRM-1787 Slack や Teams へ出す長い文がコードの囲みの途中で分かれるとき、その部分の終わりで囲みを閉じ、次の部分の頭で開き直す。どの部分も決めた長さを超えない。ほかには何も足さず、囲みの途中で分かれなければ何も足さない（上流、retired）—— 変異 0 本
  - PRM-1879 本体が、@ で書いた名前を Slack の呼びかけに変えるとき、名前は、その投稿の組織の人の中から探す。別の組織に同じ名前の人がいてもそうする。配備全体で決めたボットの名前は、どの組織でも使われる。ペルソナが話すときは別（上流）—— 変異 2 本
    - 検査 TST-4390 `test/tenant-caches.test.ts` `Slack mention names stay with their tenant; the env bot identity is process-wide`
  - **REQ-211 Slack は、鍵があるとき、env に無い設定は既定を使い、env に入れた設定はその値を使う**（上流）
    - PRM-446 環境に Slack の bot・app・署名のトークンがあるとき、Slack の設定は 25 の Slack 設定（トークン、イベントのモードとポート、API とサービスの URL、履歴・キャッシュ・メンバーの寿命、許可リスト、拒否のメッセージ、bot の表示名とアイコン、言語、ログの水準、開発用の切り替え）のそれぞれを、設定されていなければ既定のままにし、どれかを設定したときは、その値を使う。数は与えたとおりに、表示名・アイコン・拒否のメッセージ・イベントのモードは前後の空白なしに、許可リストは @ なしの小文字にし、空の bot トークン、ソケットモードでの空の app トークン、HTTP モードでの空の署名の秘密、DEV_INSTANCE_NO_SLACK=1 は Slack を切り、HTTP モードは app トークンなしで動く（AMATE）—— 変異 10 本
      - 検査 TST-1714 `deploy/layers/amate/test/setting-slack-config.test.ts` `with the bot, app and signing tokens in the env, slackPluginConfigFromEnv leaves each of 25 Slack settings at its default when it is not set, and with one set, uses that value: numbers as given, the display name, icon, deny message and events mode trimmed, the allow list lowercased without @, an empty bot token, an empty app token in socket mode, an empty signing secret in HTTP mode or DEV_INSTANCE_NO_SLACK=1 turning Slack off, and HTTP mode running without an app token`
      - 検査 TST-1715 `deploy/layers/amate/test/setting-slack-config.test.ts`
    - PRM-1474 DEV_INTROSPECTION が 1 のとき、Slack の設定は、開発用の調べ口の番号を DEV_HEALTH_PORT とし、無ければ 0（空いている番号）とする。DEV_INTROSPECTION が無ければ、DEV_HEALTH_PORT があっても調べ口は無い（AMATE）—— 変異 3 本
      - 検査 TST-3595 `deploy/layers/amate/test/setting-entry-values.test.ts` `the Slack debug port is DEV_HEALTH_PORT, or any free port when unset, and only with DEV_INTROSPECTION=1`
      - 検査 TST-3607 `deploy/layers/amate/test/setting-entry-values.test.ts`
  - **REQ-221 Slack の届けで、記録した編集先がある返事は、置き場所を探さずに直す**（上流）
    - PRM-463 記録された editRef を持つ Slack の配達の行は、キューに入れてから 1 分後に配達されても、仮の表示を探して調べずに、Slack の呼び出しをちょうど 1 つ、chat.update だけ行う（上流）—— 変異 2 本
      - 検査 TST-768 `test/slack-delivery-recovery.test.ts` `a recovered run reply adopts the status placeholder it finds by metadata instead of posting beside it`
      - 検査 TST-1763 `test/slack-delivery-recovery.test.ts` `a recorded editRef skips the placeholder probe`
  - **REQ-222 Slack の届けで、指定のメッセージを消す**（上流）
    - PRM-464 Slack の削除の配達の行は、新しく配達されても、キューに入れて 1 分後に配達されても、その行のメッセージ ts で chat.delete を 1 回呼んで受理される。Slack が cant_delete_message を返しても受理され、cant_delete_message を名指すエラーが 1 つ記録される（上流）—— 変異 3 本
      - 検査 TST-1764 `test/slack-delivery-recovery.test.ts` `fresh and recovered reaction, pin and delete rows act directly`
      - 検査 TST-1766 `test/slack-delivery-recovery.test.ts` `a delete refused for a reason other than a missing message still acks but is logged`
  - **REQ-223 Slack の部屋の一覧と名簿の同期で、取れなかったときは保存を残し、取れた一覧に無い部屋は消す**（上流）
    - PRM-465 Slack の bot のチャンネル一覧が、既知のチャンネルを非公開と印付けて名前を変えたとき、ディレクトリはそのチャンネルを非公開として保存して新しい名前を押し出し、一覧が公開と示せば再び公開として保存する。そのチャンネルの強制同期がメンバーを一覧できないときは、保存されたメンバーを消し、部屋とその公開範囲は残す。全体の更新がチャンネルを一覧できないときは、保存された公開範囲を残し、後の全体の更新がチャンネルを無事に一覧し、そのチャンネルがないときは、その公開範囲とメンバーを取り除く（上流）—— 変異 4 本
      - 検査 TST-1767 `test/slack-directory-freshness.test.ts` `fresh listings update names and privacy while roster refresh is throttled`
      - 検査 TST-1768 `test/slack-directory-freshness.test.ts` `unavailable member lists clear membership without removing the room`
      - 検査 TST-1886 `test/slack-directory-freshness.test.ts` `two cores recover a successful omission through healthy periodic listings`
  - **REQ-224 DM のトピックは、bot が書いたものだけを消す**（AMATE）
    - PRM-466 Slack は、DM のトピックを bot ユーザーが書いたときに消し、プロセスごとに各 DM を 1 度だけ訪れ、人が書いたトピックは残し、Slack が消すことを断ったときは次の回にやり直し、消せた後は DM に触れない（AMATE）—— 変異 3 本
      - 検査 TST-1769 `test/slack-delivery.test.ts` `a DM topic the bot wrote in an older deploy is cleared, once`
      - 検査 TST-1770 `test/slack-delivery.test.ts` `a DM topic a person wrote is left alone`
      - 検査 TST-1771 `test/slack-delivery.test.ts` `a DM topic Slack refused to clear is tried again on the next turn`
      - 検査 TST-1868 `test/slack-delivery.test.ts`
  - **REQ-225 チャンネルの見出しのピンは、外と共有の部屋と複数人の DM に書かず、bot が書いたものだけを扱い、設定を切ると外して消す**（上流）
    - PRM-467 チャンネルの見出しを整える処理は、Slack が is_ext_shared または is_mpim と報告する会話では、見出しを作るよう頼まれても、Slack への書き込みも pins.list の呼び出しも行わない。findHeaderPin は、bot ユーザーが書いた固定された見出しの形のメッセージを返し、別の bot ユーザー id には何も返さず、固定した見出しを切ると、bot の固定した見出しは固定を外して削除し、何も投稿しない（AMATE）—— 変異 6 本
      - 検査 TST-1772 `test/slack-delivery.test.ts` `surface header ensurer writes no channel header where an external member could read it`
      - 検査 TST-1773 `test/slack-delivery.test.ts` `findHeaderPin picks only the bot's own pinned header message`
      - 検査 TST-1774 `test/slack-delivery.test.ts` `disabling the toggle unpins and deletes the bot's header message`
      - 検査 TST-1872 `test/slack-delivery.test.ts`
  - **REQ-226 Slack のファイルは、Slack の host からだけ取る**（上流）
    - PRM-468 downloadSlackFile は、https://evil.example.com のファイルにはリクエストを出さず、Slack がホストするものでないとして断り、mode が external のファイルを断り、files.slack.com のファイルについては、text/html の答え、403 の答え、添付の上限を 1 バイト超える Content-Length を断る（上流）—— 変異 5 本
      - 検査 TST-1778 `test/slack-attachments.test.ts` `downloadSlackFile refuses a non-Slack host without fetching (SSRF/token-leak guard)`
      - 検査 TST-1779 `test/slack-attachments.test.ts` `downloadSlackFile rejects an HTML sign-in page (files:read missing)`
      - 検査 TST-1780 `test/slack-attachments.test.ts` `downloadSlackFile rejects a non-2xx response`
      - 検査 TST-1781 `test/slack-attachments.test.ts` `downloadSlackFile rejects by Content-Length before buffering`
      - 検査 TST-1782 `test/slack-attachments.test.ts` `downloadSlackFile refuses external/remote-mode files`
  - **REQ-227 Slack が履歴の読み取りを制限したとき、頼んだ人に知らせる**（上流）
    - PRM-469 https の設定 URL を持つ管理された配備で、人の回に Slack の履歴のレート制限が出たとき、チャンネル C1 か G1 ではその人に一時的な通知を送り、メールで与えられた依頼者は Slack のユーザーに引いて調べ、DM D1 ではその回のスレッドに通常のメッセージを送る。http の設定 URL とレート制限以外のエラーは何も送らない。1 つのチャンネルと人には 60 秒以内に通知が 1 つで、人が id で与えられてもメールで与えられても同じであり、別の人やチャンネルには自分の通知があり、60 秒後には再び通知がある。明示的な Slack の読み取りの道具は、その回の送り先と依頼者を、人の回に限って通知の受け手として渡し、周囲の回や自動化の回には渡さない（AMATE）—— 変異 9 本
      - 検査 TST-1784 `test/slack-rate-limit-notice.test.ts` `DM notice is a normal reply and concurrent channel requester stays isolated`
      - 検査 TST-1785 `test/slack-rate-limit-notice.test.ts` `no shared URL, unsafe setup URL, non429 and background requests stay quiet`
      - 検査 TST-1786 `test/slack-rate-limit-notice.test.ts` `automatic and tool reads share a cooldown after normalizing the requester, without suppressing other people`
      - 検査 TST-1787 `test/slack-rate-limit-notice.test.ts` `explicit read tools notify only for human Slack turns, using their original destination`
      - 検査 TST-1873 `test/slack-rate-limit-notice.test.ts`
  - **REQ-228 承認の札は、記録の要求者が押したときだけ回を再開する**（上流）
    - PRM-470 キャッシュされたカードが依頼者として名指すが保存された記録は名指さない人による Slack の承認カードのクリックは、回を送らず、コマンドを求めた人だけが承認または拒否できるという一時的な通知を得る。保存された記録の依頼者によるクリックは、保存された求めを承認済みで再生する回を 1 つ送り、保存された記録がなくなったカードのクリックは、回を送らず、承認の求めが期限切れと言うようにカードを書き換える（AMATE、retired）—— 変異 0 本
    - PRM-972 共有の会話で alice が求めた保留中の承認のカード id を渡した withdraw_approval の道具は、取り下げが bob として走るとき、[not found] no pending approval card <id> in this conversation; it may already be resolved. を返し、カードを保留のままにして監査イベントを書かず、alice として走るときは、[withdrawn] example_send — the card can no longer be approved. を返し、カードを取り除いて command_approval.withdraw イベントを 1 つ書く（AMATE）—— 変異 2 本
      - 検査 TST-2621 `test/agent-tools-connectors.test.ts` `withdraw_approval leaves a card another person asked for pending and answers not found`
      - 検査 TST-2624 `test/agent-tools-connectors.test.ts`
    - PRM-1105 キャッシュされたカードが依頼者として名指すが保存された記録は名指さない人による Slack の承認カードのクリックは、回を送らず、コマンドを求めた人だけが承認または拒否できるという一時的な通知を得る。保存された記録の依頼者によるクリックは、保存された求めを承認済みで再生する回を 1 つ送り、保存された記録がなくなったカードのクリックは、回を送らず、何も投稿せず、カードを消す（AMATE）—— 変異 3 本
      - 検査 TST-1788 `test/slack-approval-repost.test.ts` `a click resumes from the stored record, not from whatever the card registry last cached`
      - 検査 TST-1789 `test/slack-approval-repost.test.ts` `a click on a card whose record is already consumed deletes the card and posts nothing`
      - 検査 TST-1874 `test/slack-approval-repost.test.ts`
    - PRM-1728 回をやり直すとき、本体が前の試みから引き継ぐ道具の呼び出しは、承認されたものも断られたものも、その回の本人が決めたものだけ。命令の承認は、その後に道具の呼び出しが記録されていれば引き継がない（上流）—— 変異 3 本
      - 検査 TST-4184 `test/approval-execute-on-click.test.ts` `a retried turn only finishes approved calls the same person decided`
    - PRM-1730 AI が承認待ちの道具の呼び出しを取り下げている間に、決定がそれを先に受け取ったときは、取り下げたとは AI に伝えず、監査の記録にも取り下げを書かない（上流）—— 変異 1 本
      - 検査 TST-4185 `test/approval-execute-on-click.test.ts` `withdrawing a card that a concurrent click already decided reports and audits nothing`
    - PRM-1847 本体は、まだ待っている承認の頼みを見回るとき、Slack から来た頼みのそれぞれの知らせを、その頼みの組織の列に積む。1 枚のカードにまとめた頼みは、知らせも 1 通になる（上流）—— 変異 2 本
      - 検査 TST-4352 `test/tenant-background-loops.test.ts` `redelivers each tenant's pending approval under that tenant`
  - **REQ-229 管理画面の Slack の絵文字の一覧は、bot の鍵が無ければ plugin が載せた写しを返す**（上流）
    - PRM-471 Slack の bot トークンがないとき、管理者の GET /v1/admin/slack-emoji は、Slack プラグインが絵文字のカタログを公開するまで 404 not_configured を返し、その後は公開されたカスタム絵文字と 1000 を超える標準の絵文字を伴って 200 を返す（上流）—— 変異 4 本
      - 検査 TST-1790 `test/admin-resources.test.ts` `GET /v1/admin/slack-emoji surfaces 404 without a token, and serves the plugin-published catalog once one exists`
  - **REQ-230 AI が Slack に絵文字を登録するときは、本人の Slack の session だけを使う**（上流）
    - PRM-472 Slack の絵文字のアップローダーは、求めた人自身が保存した Slack のブラウザのセッションだけを使う。なければ、あなたの Slack のセッションがないと答え、求めを出さず、ほかの人のセッションも使わない。保存された .slack.com の cookie の d と d-s と example.com のごみのうち、ごみなしで Cookie ヘッダー d=<d>; d-s=<d-s> を送り、d の cookie がないセッションには、求めなしでセッション期限切れの答えを返す。https://acme.slack.com/ と acme.slack.com を workspace acme.slack.com と取り、http://acme.slack.com、https://attacker.example、https://acme.slack.com.attacker.example、https://user@acme.slack.com、https://acme.slack.com:444、道、query、fragment、空白の値からは workspace を取らず、https://<workspace>/ へのトークンの求めはリダイレクトを辿らない（上流）—— 変異 14 本
      - 検査 TST-1791 `test/emoji-upload-service.test.ts` `successful upload: mints a token from the cookie, POSTs emoji.add with mode/name/token/image`
      - 検査 TST-1792 `test/emoji-upload-service.test.ts` `a GIF image is sent with a .gif filename and image/gif type`
      - 検査 TST-1793 `test/emoji-upload-service.test.ts` `an explicit workspace overrides the connector workspace`
      - 検査 TST-1795 `test/emoji-upload-service.test.ts` `a stored session that can't mint a token (signed out) → session-expired, no emoji.add`
      - 検査 TST-1796 `test/emoji-upload-service.test.ts` `a stored session with no d cookie → session-expired before any network call`
      - 検査 TST-1797 `test/emoji-upload-service.test.ts` `Slack auth error from emoji.add maps to session-expired`
      - 検査 TST-1798 `test/emoji-upload-service.test.ts` `error_name_taken is treated as success — the emoji already exists and is ready to use`
      - 検査 TST-1799 `test/emoji-upload-service.test.ts` `a too-large image error is surfaced with sizing guidance`
      - 検査 TST-1800 `test/emoji-upload-service.test.ts` `a network failure while minting the token is surfaced as a real result, not a throw`
      - 検査 TST-1802 `test/emoji-upload-service.test.ts` `an actor with no saved session gets a clear error and never borrows another principal's session`
      - 検査 TST-1803 `test/emoji-upload-service.test.ts` `slackCookieHeader keeps every *.slack.com cookie, drops others, requires a d cookie`
      - 検査 TST-1804 `test/emoji-upload-service.test.ts` `normalizeWorkspace accepts only Slack HTTPS origins`
    - PRM-976 alice の署名されたポータルの身元でエージェントの能力トークンのない POST /v1/emoji は、メッセージ agent capability token required つきで 401 unauthorized を返し、emoji_upload イベントを書かず、alice の能力トークンはアップローダーに届いて、Slack のブラウザのセッションが保存されていないときは ok false で 422 を返し、emoji_upload イベントを 1 つ書く（AMATE）—— 変異 1 本
      - 検査 TST-2628 `test/person-route-refusals.test.ts` `a person without the agent's token cannot add a Slack emoji, and no upload is attempted`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-1674 ある人のために保存した Slack のブラウザのセッションは、保存したとおりの形で、その人の物として返る。保存していない人には、ほかの人の物があっても、何も返さない（上流）—— 変異 2 本
      - 検査 TST-4102 `test/browser-session-store.test.ts` `round-trips a principal's storage_state`
      - 検査 TST-4103 `test/browser-session-store.test.ts` `is keyed per principal`
    - PRM-2088 bob の AI が bob の Slack のサインインを送り、ワークスペースがそれを受け入れると、bob の物として保存され、求めに carol の名を書いても、carol の物としては何も保存されない。ワークスペースがサインインを受け入れなければ、422 が返り、bob の物としても何も保存されない（AMATE）—— 変異 3 本
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4687 `test/people-and-connection-entrances.test.ts` `a person's agent saves that person's Slack sign-in only when the workspace accepts it, and nobody else's`
  - **REQ-231 Slack の入れ込みで、bot の鍵と app の鍵を確かめ、断る文に鍵を出さない**（上流）
    - PRM-473 Slack の導入の検証は、retry-after 30 の 429 の答えを、30 秒後に試し直すことと既存の接続は変わっていないことを述べて断る。auth.test が成功し app レベルのトークンが missing_scope を返すときは、App レベルのトークンに connections:write が要ると述べ、token_revoked のときは、トークンの文面を出さずに、Bot トークンが断られたので現在のトークンをコピーするよう述べる。別々のアプリの bot と Socket Mode のトークンを持つ管理者の PUT /v1/admin/slack-installation は、別の Slack アプリを名指して 400 を返し、導入を保存しない（AMATE）—— 変異 6 本
      - 検査 TST-1805 `test/slack-installation-validation.test.ts` `Slack validation explains provider throttling without trying to parse a non-JSON response`
      - 検査 TST-1806 `test/slack-installation-validation.test.ts` `Slack validation identifies which token needs a scope`
      - 検査 TST-1807 `test/slack-installation-validation.test.ts` `Slack validation gives a recoverable bot-token error without revealing credentials`
      - 検査 TST-1808 `test/connector-byo-route.test.ts` `admin rejects Slack bot and Socket Mode tokens from different apps`
      - 検査 TST-1875 `test/connector-byo-route.test.ts`
  - **REQ-232 Slack に本人として返事を送るのは、ブラウザで本人として入った人が、本人の Composio の Slack の接続か本人の Slack の鍵で、会話の記録が決めた宛先にだけ**（上流）
    - PRM-474 POST /v1/composio/slack/reply は、なりすましたセッションに、提供元の呼び出しなしで 403 を返す。alice の Composio の Slack 接続 ca_alice を通して、求めがチャンネル CATTACK とアカウント ca_other を名指しても、チャンネル C123 のスレッド 123.456（セッション自身のスレッド）に as_user true で chat.postMessage を投稿し、conversations.info が channel_not_found を返すときは、投稿せずに 403 を返す。alice 自身の Slack のユーザートークン alice-user では、求めがチャンネル COTHER を名指しても、そのトークンで C123 のスレッド 123.456 に as_user true で chat.postMessage を投稿し、auth.test が bot_id B123、user UOTHER、team TOTHER を返すときは、chat.postMessage なしで 409 を返す（AMATE）—— 変異 10 本
      - 検査 TST-1809 `test/composio-route.test.ts` `Slack replies use only the viewer's verified user connection and server-side thread destination`
      - 検査 TST-1810 `test/composio-route.test.ts` `Slack replies stop when the personal account cannot access the conversation`
      - 検査 TST-1811 `test/composio-route.test.ts` `Slack replies reject impersonation and agent capabilities`
      - 検査 TST-1812 `test/composio-route.test.ts` `native Slack replies use the authenticated user's token and server destination without Composio`
      - 検査 TST-1813 `test/composio-route.test.ts` `native Slack rejects bot, wrong person, and wrong workspace tokens`
      - 検査 TST-1876 `test/composio-route.test.ts`
    - PRM-1152 配備が自前の Slack アプリの導入を持たず、alice が自分の Composio の鍵と、記録した Slack の接続を持ち、QM の Slack の接続（native）を持たないとき、ブラウザで入った alice が自分の見られる Slack のスレッドの会話を指して送る POST /v1/composio/slack/reply-status は、Composio がその接続を alice の有効な Slack の接続と答え、Composio の次の答えが記録と同じ人とワークスペース（試したのは U123 と T123）を名指すと connected true を返し、会話の確かめも投稿もせず、slack.reply の監査の行を残さない（AMATE）—— 変異 3 本
      - 検査 TST-3144 `test/composio-route.test.ts` `Slack reply status verifies personal access without posting or checking the conversation`
      - 検査 TST-3146 `test/composio-route.test.ts`
    - PRM-1153 bot の鍵がある配備でも、alice が自分の Composio の鍵を持ち、QM の Slack の接続（native）も Slack の接続の記録も無いと、alice が自分の見られる Slack のスレッドの会話を指して送る POST /v1/composio/slack/reply-status は、alice に connected false を返し、提供元を呼ばない（AMATE）—— 変異 1 本
      - 検査 TST-3145 `test/composio-route.test.ts` `Slack replies require a linked user account and never fall back to the bot token`
      - 検査 TST-3146 `test/composio-route.test.ts`
    - PRM-2048 Web の画面の /api の番地に、サインインの印を付けて頼むと、Slack から来た会話に alice が打った返事は、alice に結んだ Slack のアカウントで、その会話のチャンネルとスレッドに送られ、alice の名で監査の記録に残る。会話に居ない人は 404 not_found、alice になり代わって見ている管理者は 403 browser_identity_required、会話に居るが Slack のアカウントを結んでいない bob は 409 slack_link_required になり、この 3 つでは何も送られず、記録も残らない（AMATE）—— 変異 5 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4633 `test/app-connection-entrances.test.ts` `a reply typed in the browser goes to the chat's own Slack thread, as the person who typed it`
  - **REQ-240 Composio の Slack の接続は、本人の ACTIVE な接続で、auth.test が bot でない人と会社のワークスペースを答えたときだけ本人に結ぶ**（上流）
    - PRM-482 POST /v1/composio/slack/authorize の後、そのチケットでの POST /v1/composio/slack/complete は、Composio が ca_test は alice の ACTIVE な slack アカウントだと答え、auth.test が導入された workspace のチーム T123 で U123 を返すとき、200 を返し、work@example.test（Slack U123、internal）を alice にリンクし、alice のアカウント ca_test を保存する。チケットが期限切れ、アカウントが bob のものか INITIATED、auth.test が bot_id B123 か team T999 を返す、その Slack の身元がすでに接続したアカウントか自身の Composio の鍵を持つ、会社の Composio プロジェクトがすでにそのためのアカウントを持つときは、complete の呼び出しは 400 以上を返し、誰もリンクせずアカウントも保存しない（AMATE）—— 変異 8 本
      - 検査 TST-1848 `test/composio-route.test.ts` `Slack connection links verified workspace identity to the web owner and persists status`
      - 検査 TST-1849 `test/composio-route.test.ts` `Slack link rejects changed browser accounts, wrong owner, bots, other workspaces and inactive connections`
      - 検査 TST-1883 `test/composio-route.test.ts`
    - PRM-850 POST /v1/composio/slack/complete route は、なりすましているあいだの alice の署名された行為者に、有効なリンクのチケットがあっても 403 link_unavailable を返し、Composio を呼ばず、alice の Slack アカウントを記録せず、work@example.test を誰にもリンクしない（AMATE）—— 変異 4 本
      - 検査 TST-2408 `test/composio-route.test.ts` `finishing a Slack link while impersonating is refused and links nothing`
      - 検査 TST-2409 `test/composio-route.test.ts`
    - PRM-1154 POST /v1/composio/slack/authorize は、サインインしたブラウザからの、returnTo と state の無い本文と、returnTo が //evil.example/ の本文に、400 と invalid_return_url を返す（AMATE）—— 変異 1 本
      - 検査 TST-3147 `test/composio-return-url.test.ts` `a signed-in browser's invalid return page is refused before any app connection starts`
      - 検査 TST-3148 `test/composio-return-url.test.ts`
    - PRM-1155 alice が自分の Composio の鍵を持ち、配備に署名の鍵があるとき、ブラウザで入った alice が returnTo /settings と、英数字・-・_ からなる 20〜100 字の state を送ると、Composio がセッションと接続の入口を返せば POST /v1/composio/slack/authorize は 200 を返し、Composio に渡す戻り先を portal の住所の /settings に slackReturn=<state> を付けたものにし、返すチケットは、試した場合（Composio がその接続を alice の有効な Slack の接続と答え、次の答えがワークスペース T123 の人 U123 を名指す）に POST /v1/composio/slack/complete に受け入れられる（AMATE）—— 変異 2 本
      - 検査 TST-1848 `test/composio-route.test.ts` `Slack connection links verified workspace identity to the web owner and persists status`
      - 検査 TST-3146 `test/composio-route.test.ts`
    - PRM-2046 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分の Slack のアカウントを Composio を通して結ぶ手続きを、alice 本人の id で始められ、戻り先は本人の state を付けた設定の頁になる。alice になり代わって見ている管理者は 403 link_unavailable になり、Composio には何も頼まない（AMATE）—— 変異 3 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4631 `test/app-connection-entrances.test.ts` `an admin viewing as someone cannot start linking a Slack account for them`
    - PRM-2047 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice が結び始めた Slack のアカウントは、alice が終え、Slack が会社のワークスペースを答えたときに alice に結ばれる。bob が終えようとすると 400 invalid_link になり、Composio には何も頼まない。Slack が別のワークスペースを答えると 409 wrong_workspace になる。どちらも、alice にも bob にも結ばれない（AMATE）—— 変異 3 本
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4632 `test/app-connection-entrances.test.ts` `a Slack account is linked only by the person who started, and only from this company's workspace`
  - **REQ-284 AI が Slack の投稿にリアクションを付け、投稿を直し、消すときは、今の会話への届けに相手の投稿を載せて頼み、人との 1 対 1 の会話ではリアクションを付けない**（上流）
    - PRM-630 会話の送り先が slack C1:1700.1 のとき、メッセージ 1700.2 に絵文字 eyes をつける surface の react の道具は、ok を返し、ちょうど 1 つの配達を積み、その送り先は react の messageTs 1700.2 と絵文字 eyes つきの slack C1:1700.1 で、その文は空である。会話の送り先が人 U1 のときは、ok でないと答えて「I can only react to a message in a channel, group DM, or this conversation.」というメッセージを返し、何も積まない（AMATE）—— 変異 2 本
      - 検査 TST-2077 `test/surface-react-edit-delete.test.ts` `react enqueues an empty delivery to the conversation that carries the message and emoji`
      - 検査 TST-2078 `test/surface-react-edit-delete.test.ts` `react in a conversation with a person is refused without enqueueing`
      - 検査 TST-2081 `test/surface-react-edit-delete.test.ts`
    - PRM-631 会話の送り先が slack C1:1700.1 のとき、ref 1700.2 を文 fixed で直す surface の edit の道具は、ok を返し、ちょうど 1 つの配達を積み、その送り先は editRef 1700.2 つきの slack C1:1700.1 で、その文は fixed である（AMATE）—— 変異 1 本
      - 検査 TST-2079 `test/surface-react-edit-delete.test.ts` `edit enqueues the new text to the conversation with the message to replace as edit`
      - 検査 TST-2081 `test/surface-react-edit-delete.test.ts`
    - PRM-632 会話の送り先が slack C1:1700.1 のとき、ref 1700.2 の surface の delete の道具は、ok を返し、ちょうど 1 つの配達を積み、その送り先は delete の messageTs 1700.2 つきの slack C1:1700.1 で、その文は空である（AMATE）—— 変異 1 本
      - 検査 TST-2080 `test/surface-react-edit-delete.test.ts` `delete enqueues an empty delivery to the conversation that names the message to remove`
      - 検査 TST-2081 `test/surface-react-edit-delete.test.ts`
    - PRM-1777 AI は、POST /v1/reach で、Slack の投稿を新しい文に書き直せる。書き直すのは、名指ししたチャンネルの投稿か、場所を名指ししなければ、いまいる Slack の会話の投稿（上流）—— 変異 3 本
      - 検査 TST-4240 `test/reach-edit.test.ts` `rewrites a message in a named channel in place: edit = ts, text = the new text`
      - 検査 TST-4241 `test/reach-edit.test.ts` `with no target, edits in this conversation's Slack surface`
    - PRM-1778 汎用のチャット連携でつないだ chat アプリでは、AI がいまの会話の投稿を書き直せるのは、返事が書きながら表示される回だけ。Web の会話では書き直せない（上流）—— 変異 2 本
      - 検査 TST-4242 `test/reach-edit.test.ts` `with no target, edits in this conversation on another chat surface only during a live-reply turn`
      - 検査 TST-4243 `test/reach-edit.test.ts` `refuses an edit outside a chat surface`
    - PRM-1779 Slack の投稿の書き直しと消しは、会話がどのアプリを使っていても、その投稿を出した Slack アプリを通す。投稿の記録が本体に無ければ、会話のアプリを通し、ペルソナの付いていない会話で AI がチャンネルを名指ししたときは共用のアプリを通す（上流）—— 変異 4 本
      - 検査 TST-4244 `test/reach-edit.test.ts` `sends an edit or delete through the app that posted the message, whichever app this conversation names`
    - PRM-1780 投稿を書き直す頼みは、新しい文が無いとき、投稿の Slack の時刻印が無いか形が違うとき、消し・リアクション・スレッドの指定と一緒のとき、場所に人を名指ししたときに断る（上流）—— 変異 5 本
      - 検査 TST-4245 `test/reach-edit.test.ts` `rejects malformed or conflicting edits`
    - PRM-1795 送る列の便が Slack のチャンネルに投稿されたとき、本体は、その便を、チャンネルと投稿の時刻の印で見つける。後からその投稿を書き直した便や、別のチャンネルの同じ時刻の印の投稿と取り違えない（上流）—— 変異 3 本
      - 検査 TST-4274 `test/postgres-delivery-store.test.ts` `pg delivery store: a delivery is found by the message it posted, with the app its destination named`
  - **REQ-297 Slack の入れ込みを外せるのは管理者だけで、断られた求めは入れ込みを残す**（上流）
    - PRM-669 Slack アプリが導入されているときの DELETE /v1/admin/slack-installation は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返し、導入はなお同じ bot トークンを持つ（AMATE）—— 変異 3 本
      - 検査 TST-2148 `test/connector-byo-route.test.ts` `a non-admin cannot remove the Slack installation, and it stays installed`
      - 検査 TST-2151 `test/connector-byo-route.test.ts`
  - **REQ-333 Slack の面と本体をつなぐ口（返事の届け先・チャンネルの方針・会話の文脈の待ちと答え）とカスタム絵文字の一覧は、署名した求めにだけ答え、署名の無い書きは何も変えない**（上流）
    - PRM-770 editRef 171.001 つきの POST /v1/runs/:id/delivery-state は、署名のない呼び出しに 401 を返し、回の配達の状態を空のままにし、editRef 171.002 つきで署名された同じ呼び出しは 200 を返して、その編集の対象を記録する（AMATE、retired）—— 変異 0 本
    - PRM-771 GET /v1/surface-cache/policy?container=C1 は、署名のない呼び出しに 401 を返す（AMATE、retired）—— 変異 0 本
    - PRM-772 コンテナ C1 の POST /v1/surface-cache/policy は、署名のない呼び出しに 401 を返して C1 を方針なしのままにし、指示 be brief つきで署名された同じ呼び出しは 200 を返して、その指示を保存する（AMATE、retired）—— 変異 0 本
    - PRM-773 GET /v1/surface-context/pending は、署名のない呼び出しに 401 を返す（AMATE、retired）—— 変異 0 本
    - PRM-774 保留中の Slack の文脈の求めへの POST /v1/surface-context/:id/result は、署名のない呼び出しに 401 を返して求めを保留のままにし、署名された同じ呼び出しは 200 を返して、それを済みと印づける（AMATE、retired）—— 変異 0 本
    - PRM-775 GET /v1/custom-emoji は、署名のない呼び出しに 401 を返す（AMATE、retired）—— 変異 0 本
    - PRM-1025 auth-gate の試験が署名の秘密を渡して立てる server は、x-timestamp も x-signature も capability のトークンも portal_session の cookie も無い次の呼び出しに、401 を返す。GET /v1/surface-cache/policy?container=C1。GET /v1/surface-context/pending。GET /v1/custom-emoji。editRef 171.001 つきの POST /v1/runs/:id/delivery-state で、その後も回の配達の状態は空のままである。コンテナ C1 の POST /v1/surface-cache/policy で、その後も C1 は方針なしのままである。保留中の Slack の文脈の求めへの POST /v1/surface-context/:id/result で、その後も求めは保留のままである。署名された同じ 3 つの POST には 200 を返し、editRef 171.002 つきのものはその編集の対象を記録し、指示 be brief つきのものはその指示を保存し、結果のものは求めを済みと印づける（AMATE）—— 変異 12 本
      - 検査 TST-2292 `test/auth-gate.test.ts` `with a signing secret, unsigned surface plumbing calls answer 401 and a refused write changes nothing`
      - 検査 TST-2294 `test/auth-gate.test.ts`
  - **REQ-403 ペルソナの Slack アプリを入れる・替える・外すのは、そのペルソナを読む役を持つ組織の管理者が本人の権限で操作したときだけで、持ち主は管理者でなくても状態を読める**（上流）
    - PRM-1146 GET /v1/personas/:id/slack は、組織の管理者でない persona の持ち主に、ブラウザからでも、本人の権限を持つ自分の個室の回からでも 200 を返す（AMATE）—— 変異 1 本
      - 検査 TST-3139 `test/persona-slack-install-authority.test.ts` `the persona owner still reads its Slack app status`
      - 検査 TST-3142 `test/persona-slack-install-authority.test.ts`
    - PRM-1147 persona の持ち主の、本人の権限を持たない回からの GET・PUT・DELETE /v1/personas/:id/slack と POST /v1/personas/:id/slack/create には、4 つとも 403 と authority_required を返し、Slack アプリの導入の処理を呼ばない（AMATE）—— 変異 1 本
      - 検査 TST-3136 `test/persona-slack-install-authority.test.ts` `a turn without the person's authority reaches none of the persona's Slack app routes, status included`
      - 検査 TST-3142 `test/persona-slack-install-authority.test.ts`
    - PRM-1148 PUT・DELETE /v1/personas/:id/slack と POST /v1/personas/:id/slack/create は、組織の管理者でない persona の持ち主に、本人の権限を持つ回からでもブラウザからでも 403 を返し、Slack アプリの導入の処理を呼ばない（AMATE）—— 変異 1 本
      - 検査 TST-3137 `test/persona-slack-install-authority.test.ts` `a persona owner who is not an org admin cannot install, replace, or remove its Slack app, even with person authority`
      - 検査 TST-3138 `test/persona-slack-install-authority.test.ts` `a persona owner who is not an org admin is refused on the browser path too`
      - 検査 TST-3142 `test/persona-slack-install-authority.test.ts`
    - PRM-1149 persona を読む役を持つ組織の管理者の、本人の権限を持つ自分の個室の回からの PUT・DELETE /v1/personas/:id/slack と POST /v1/personas/:id/slack/create は、PUT は送った botToken と signingSecret を、DELETE は ?deleteRemote=true を Slack アプリの導入の処理に渡し、その処理が受け入れると 200 を返す。同じ管理者のブラウザからの PUT も、導入の処理が受け入れると 200 を返す（AMATE）—— 変異 3 本
      - 検査 TST-3140 `test/persona-slack-install-authority.test.ts` `an org admin with person authority installs, replaces, and removes the persona's Slack app`
      - 検査 TST-3141 `test/persona-slack-install-authority.test.ts` `an org admin on the browser path installs the persona's Slack app`
      - 検査 TST-3142 `test/persona-slack-install-authority.test.ts`
    - PRM-2035 Slack の同意の頁からの戻りは、そのアプリを作ったときに出した state を持っていれば、ペルソナに Slack のアプリを付け、ペルソナの頁へ、つながったと伝えて送る。作り話の state なら、同じ頁へ、つながったとは伝えずに送り、何も付けない。正しい state も 2 度目はつなぎ直さない（AMATE）—— 変異 4 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4619 `test/outside-entrances.test.ts` `a persona's Slack app is connected only by the sign-in that was started for it`
  - **REQ-405 管理された Slack の入れ込みの受け渡しは、中継の鍵を持つ求めだけを受けて名指された組織に結び、取り外しは入れ込みより後のものだけが効く**（上流）
    - PRM-1156 組織が 2 つあり、管理された Slack の中継の鍵を持つ host で、POST /v1/slack/managed/installation は、中継の鍵でも組織の bridge の鍵でもない bearer に 401 を返し、中継の鍵での、別の組織に結ばれておらず、その組織により新しい入れ込みも無いワークスペースの入れ込みでは、そのワークスペースを本文の tenant の組織に結び、その組織でその installId の受け手が動いていれば 200 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3149 `test/slack-managed-relay.test.ts` `installs into the tenant the relay names and records the workspace there`
      - 検査 TST-3151 `test/slack-managed-relay.test.ts`
    - PRM-1157 同じ host で、中継の鍵での DELETE /v1/slack/managed/installation は、teamId のワークスペースの入れ込みより前の eventTime の取り外しには 200 を返して入れ込みを残し、後の eventTime の取り外しではその組織の入れ込みを消す。入れ込みに無い installId の取り外しにも 200 を返し、入れ込みを残す（AMATE）—— 変異 3 本
      - 検査 TST-3150 `test/slack-managed-relay.test.ts` `removes a relayed installation only for uninstalls newer than it`
      - 検査 TST-3151 `test/slack-managed-relay.test.ts`
    - PRM-1576 サインインが無くても、portal は、管理された Slack の入れ込み（POST と DELETE）、管理された Slack の出来事（POST）、1 つのペルソナの Slack アプリの出来事（POST）、Slack の同意の頁からの戻り（GET、? の後ろも付けて）を core へ渡し、core の答えを返す。管理された求めは authorization の見出しと本文を保ち、ブラウザの cookie はどれにも渡さない。管理された住所への別のメソッドと、それより長い道は 404 で、core に届かない。アプリの出来事より長い道は、頁を求めるのでない求めなら 401 になる（上流）—— 変異 5 本
      - 検査 TST-3945 `plugins/portal/test/slack-managed.test.ts` `managed Slack forwards exact methods and paths with service auth but no browser identity`
      - 検査 TST-3946 `plugins/portal/test/slack-managed.test.ts` `per-app Slack events and OAuth callback forward without a portal session`
    - PRM-1836 いくつもの組織を扱う配備で、本体は、Slack を動かす相手の組織を Slack の入れ込みから見つける。入れ込みが 1 つだけでそれが切ってある組織は入らず、切るのをやめると、また入る（上流）—— 変異 2 本
      - 検査 TST-4340 `test/slack-tenants.test.ts` `lists only tenants with an active installation through the definer function as the app login`
    - PRM-1837 本体は、そういう組織ごとに Slack の動きを 1 つ作り、その組織に結んで始める。本体の始動より後に Slack を入れた組織も、起動し直さずに見つかる。見つけるのは、その組織の Slack を組み直すときか、本体が繰り返す見回りのとき。止めると、全部の組織の動きが止まる（上流）—— 変異 6 本
      - 検査 TST-4341 `test/slack-tenants.test.ts` `runs one runtime per tenant, each bound to its tenant, and starts a new install's tenant on reconcile`
      - 検査 TST-4342 `test/slack-tenants.test.ts` `starts a runtime for a tenant whose Slack install appears after start, without an install notification`
    - PRM-1838 設定で Slack の鍵を保存すると、本体の Slack を動かす側に、その場で知らせが届く（上流、retired）—— 変異 0 本
    - PRM-2033 管理された Slack の中継の鍵のあるサーバーでは、その鍵を付けた POST /v1/slack/managed/installation はワークスペースをつなぎ、受け手がまだ動いていなければ 202 になる。後から来た別のワークスペースの入れ込みは 409 installation_conflict になり、先の物がつながったまま残る。その鍵とつないだ installId を付けた DELETE は外す。どちらも別の鍵なら 401 unauthorized になり何も変わらない。つないだことと外したことは、slack-installation-service の名で監査の記録に残る（AMATE）—— 変異 7 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4617 `test/outside-entrances.test.ts` `only the Slack installation service can connect and remove the organization's Slack app`
    - PRM-2034 管理された Slack の中継の鍵のあるサーバーでは、その鍵と、つないである installId を付けて /v1/slack/managed/events に送った出来事は 200 になり、動いている Slack のアプリに届く。別の鍵なら 401 unauthorized、前の installId なら 409 installation_mismatch になり、どちらもアプリに届かない（AMATE）—— 変異 3 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4618 `test/outside-entrances.test.ts` `a relayed Slack event reaches the app only from the installation service and only for the current install`
  - **REQ-421 Microsoft Teams の会話から届く出来事は、ワークスペースに結んだ bot あてに Microsoft が署名したものだけを AI に渡し、ゲストやほかの Microsoft の組織の人を社内の人として扱わない**（上流）
    - 面: `route:POST /v1/surfaces/teams/activities`、`plugin-route:portal POST /v1/surfaces/teams/activities`
    - PRM-1340 POST /v1/surfaces/teams/activities は、結んだワークスペースの bot でない相手あてに Microsoft が署名した印の出来事に 401 を、どのワークスペースも結んでいない Microsoft の組織からの出来事に 404 を返し、どちらも AI に渡さない（AMATE）—— 変異 2 本
      - 検査 TST-3418 `test/teams-surface.test.ts` `turns a signed activity into a generic chat event from the bound workspace, and refuses other tokens`
      - 検査 TST-3419 `test/teams-surface.test.ts`
    - PRM-1341 結んだ Microsoft の組織からの署名つきの出来事は、その組織の会話の出来事として AI に届き、会話に居るほかの Microsoft の組織のゲストは社内の人の印を持たない（AMATE）—— 変異 1 本
      - 検査 TST-3418 `test/teams-surface.test.ts` `turns a signed activity into a generic chat event from the bound workspace, and refuses other tokens`
      - 検査 TST-3419 `test/teams-surface.test.ts`
    - PRM-2030 Teams の出来事を受ける本体の番地に、結んだ bot あてで、名指した相手先の住所あてに Microsoft の鍵で署名した出来事を送ると、確かめを通って 200 になる（試したのは AMATE が読まない種類の会話の物で、読まなかったと答える）。別の鍵の署名、別の bot あて、別の相手先の住所あては 401 unauthorized、結んでいない Microsoft の組織からの物は 404 unknown_account になる（AMATE）—— 変異 5 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4614 `test/outside-entrances.test.ts` `a Teams activity is accepted only for a bound Microsoft tenant, with Microsoft's signature for this bot and this service`
  - **REQ-422 Ando の会話から届く出来事は、結んだワークスペースの送り手の鍵を持つものだけを AI に渡し、ほかの組織と共有された会話のものは渡さず、ゲストを社内の人として扱わない**（上流）
    - 面: `route:POST /v1/surfaces/ando/events`、`plugin-route:portal POST /v1/surfaces/ando/events`
    - PRM-1342 POST /v1/surfaces/ando/events は、結んだワークスペースの送り手の鍵でない印の届けと、どのワークスペースも結んでいない Ando のワークスペースあての届けに 401 を返し、どちらも AI に渡さない（AMATE）—— 変異 1 本
      - 検査 TST-3420 `test/ando-surface.test.ts` `turns a delivery carrying the sender key into a generic chat event from the bound workspace, and refuses the rest`
      - 検査 TST-3421 `test/ando-surface.test.ts`
    - PRM-1343 ほかの組織と共有された会話からの届けは 200 を返して AI には何も渡らず、AI に渡る会話に居るワークスペースのゲストは社内の人の印を持たない（AMATE）—— 変異 2 本
      - 検査 TST-3420 `test/ando-surface.test.ts` `turns a delivery carrying the sender key into a generic chat event from the bound workspace, and refuses the rest`
      - 検査 TST-3421 `test/ando-surface.test.ts`
    - PRM-2029 Ando の出来事を受ける本体の番地に、結んだワークスペースの送り手の鍵で発言を送ると 200 になり、その会話の発言として入る。別の鍵の出来事と、結んでいないワークスペースを名乗る出来事は 401 unauthorized になり、何も入らない（AMATE）—— 変異 3 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4613 `test/outside-entrances.test.ts` `an Ando message is taken in only from the workspace this organization is bound to, with its sender key`
  - **REQ-423 ワークスペースのオーナーだけが Microsoft Teams の bot をつなぎ、Microsoft が鍵を認めた bot だけを保存し、Teams に入れるアプリの包みを落とし、外せる**（上流）
    - 面: `route:GET /v1/admin/teams`、`route:PUT /v1/admin/teams`、`route:DELETE /v1/admin/teams`、`route:GET /v1/admin/teams/app-package`、`admin-view:teams-settings`
    - PRM-1349 bot をつないでいないとき、GET /v1/admin/teams は configured false と、portal のアドレスの下の受け口 /v1/surfaces/teams/activities とサインインの戻り先 /auth/callback を返す（AMATE）—— 変異 1 本
      - 検査 TST-3424 `test/teams-admin.test.ts` `an admin connects a Teams bot Microsoft accepts, downloads its app, and disconnects it`
      - 検査 TST-3425 `test/teams-admin.test.ts`
    - PRM-1350 PUT /v1/admin/teams は、Microsoft がその client secret に印を出したときだけ bot を保存する。Microsoft が断る secret には Microsoft の理由つきの 400 を、GUID でない bot の id には 400 を返し、同じ bot を secret なしで保存すると保存済みの secret を使い続け、管理者でない人には 403 を返す（AMATE）—— 変異 3 本
      - 検査 TST-3424 `test/teams-admin.test.ts` `an admin connects a Teams bot Microsoft accepts, downloads its app, and disconnects it`
      - 検査 TST-3425 `test/teams-admin.test.ts`
    - PRM-1351 bot をつないでいるとき、GET /v1/admin/teams/app-package は manifest.json・color.png・outline.png の zip を返し、その manifest はアプリと bot に bot の app id を名指し、有効なドメインに portal の host だけを並べ、ChannelMessage.Read.Group と ChatMessage.Read.Chat の許しを求める（AMATE）—— 変異 1 本
      - 検査 TST-3424 `test/teams-admin.test.ts` `an admin connects a Teams bot Microsoft accepts, downloads its app, and disconnects it`
      - 検査 TST-3425 `test/teams-admin.test.ts`
    - PRM-1352 DELETE /v1/admin/teams は configured false を返し、その後の GET /v1/admin/teams/app-package は 404 を返す（AMATE）—— 変異 1 本
      - 検査 TST-3424 `test/teams-admin.test.ts` `an admin connects a Teams bot Microsoft accepts, downloads its app, and disconnects it`
      - 検査 TST-3425 `test/teams-admin.test.ts`
  - **REQ-424 Discord のサーバーをつなぎ外すのは、管理画面の組織の管理者だけで、bot の鍵は秘密の置き場にだけ置き、1 つの bot は 1 つのワークスペースにだけつながる**（上流）
    - 面: `route:GET /v1/admin/discord-tenant`、`route:PUT /v1/admin/discord-tenant`、`route:DELETE /v1/admin/discord-tenant`、`admin-view:discord-settings`
    - PRM-1346 GET・PUT・DELETE /v1/admin/discord-tenant は、組織の管理者でないワークスペースの owner に 403 を返し、組織の管理者の本人の権限を持つ AI の回にも identity links are portal-only の 403 を返す。組織の管理者の GET には 200 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3152 `test/admin-owner-role.test.ts` `owner whoami, org management, private-read denial, and privilege-escalation refusal`
      - 検査 TST-3153 `test/admin-owner-role.test.ts`
    - PRM-1347 Discord のサーバーをつなぐと、bot の鍵は秘密の置き場にだけ入り、答えにもワークスペースの設定の行にも出ない。同じサーバーと bot をほかのワークスペースがつなごうとすると already connected で断られ、鍵を差し替えると置き場には新しい鍵だけが残る（AMATE）—— 変異 2 本
      - 検査 TST-3422 `test/discord-integration.test.ts` `uses write-only secrets, reserves a bot to one tenant, and treats even mapped server participants as external`
      - 検査 TST-3423 `test/discord-integration.test.ts`
    - PRM-1348 Discord のサーバーを外すと、人の結び付けが消えてそれぞれに principal_link.delete が記録され、bot の鍵は置き場から消え、その後の bot の出来事は 404 になる（AMATE）—— 変異 2 本
      - 検査 TST-3422 `test/discord-integration.test.ts` `uses write-only secrets, reserves a bot to one tenant, and treats even mapped server participants as external`
      - 検査 TST-3423 `test/discord-integration.test.ts`
    - PRM-2086 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、Discord のサーバーをつなぎ、Discord のアカウントを社内の人のメールアドレスに結べる。答えに bot の鍵は出ない。管理者が外すと、つながったサーバーは無くなり、人に結ばれた Discord のアカウントも無くなる。管理者でない mallory は、つなぐのも外すのも 403 forbidden になり、管理者本人の AI も、どちらも 403 forbidden になって、つながりは元のままである（AMATE）—— 変異 8 本
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4685 `test/people-and-connection-entrances.test.ts` `an admin connects and disconnects the company's Discord from the web screen, and neither a non-admin nor the admin's agent does`
- **REQ-51 サインインと利用者**（上流）
  - 区分: `plugins/auth`、`plugins/onboarding`、`src/auth`、`src/directory`、`src/identity`、`src/onboarding`、`src/teams`
  - 面: `admin-view:user`、`admin-view:users`、`route:GET /v1/admin/directory`、`route:GET /v1/admin/users`、`dependency:jose`、`identity-header:authorization`、`identity-header:cookie`、`identity-header:set-cookie`、`identity-header:x-admin-actor`、`identity-header:x-agent-capability`、`identity-header:x-as-principal`、`identity-header:x-content-sha256`、`identity-header:x-portal-identity`、`identity-header:x-signature`、`identity-header:x-timestamp`、`outbound-host:accounts.google.com`、`outbound-host:api.resend.com`、`plugin-route:auth GET /authorize`、`plugin-route:auth POST /authorize`、`plugin-route:auth GET /readyz`、`plugin-route:auth POST /token`、`plugin-route:auth GET /verify`、`plugin-route:auth POST /verify`、`plugin-route:portal * /auth/admin-login`、`plugin-route:portal GET /auth/callback`、`plugin-route:portal * /auth/desktop`、`plugin-route:portal * /auth/desktop/redeem`、`plugin-route:portal GET /auth/login`、`plugin-route:portal GET /auth/trusted/*`、`plugin-route:portal GET <AUTH_BROKER_PREFIX>/authorize`、`plugin-route:portal GET <AUTH_BROKER_PREFIX>/verify`、`plugin-route:portal POST <AUTH_BROKER_PREFIX>/authorize`、`plugin-route:portal POST <AUTH_BROKER_PREFIX>/verify`、`plugin:auth`、`plugin:chassis`、`plugin:portal`、`route:DELETE /v1/admin/grants/:principalId`、`route:DELETE /v1/admin/principal-links/:principalId`、`route:GET /v1/admin/principal-links`、`route:GET /v1/admin/users/:principalId`、`route:GET /v1/admin/whoami`、`route:GET /v1/auth/broker/email-allowed`、`route:POST /v1/admin/principal-links`、`route:POST /v1/admin/users/invite`、`route:POST /v1/auth-audit`、`route:POST /v1/auth/broker/sessions/use`、`route:POST /v1/principals/:id/deactivate`、`route:DELETE /v1/admin/external-users/:email`、`route:POST /v1/admin/external-users`
  - PRM-333 Web UI のサイドバーと設定は、サインインした人を「名前（メール）」で示す。名前の無い人はメールだけで示し、2 度は出さない。ラベルは 1 行に切り詰め、全体は title に入れる（AMATE）—— 変異 2 本
    - 検査 TST-1395 `plugins/web-ui/test/i18n.test.ts` `the account is named as name (email) in both languages, and an email is never repeated`
    - 検査 TST-1400 `plugins/web-ui/test/i18n.test.ts`
  - PRM-361 Web UI のサイドバーと設定にある、サインインした人の名前（メール）は、日本語では全角括弧を使う（AMATE）—— 変異 1 本、升 GRD-3
    - 検査 TST-1395 `plugins/web-ui/test/i18n.test.ts` `the account is named as name (email) in both languages, and an email is never repeated`
    - 検査 TST-1400 `plugins/web-ui/test/i18n.test.ts`
  - PRM-1133 POST /v1/auth/invitations/redeem は、署名の無い求めには 401 を返す。署名した求めで招待のトークンを渡すと、200 と招待したメールと組織の id を返し、同じトークンの 2 度目には 400 と invitation_used を返す。同じトークンを同時に 2 度送っても、200 になるのは 1 度だけ（AMATE）—— 変異 3 本
    - 検査 TST-1696 `test/admin-external-users.test.ts`
    - 検査 TST-3133 `test/admin-external-users.test.ts` `invitation links work without email delivery and are single use, scoped, and revocable`
    - 検査 TST-3134 `test/admin-external-users.test.ts` `invitation redemption requires source authentication before consuming a valid invitation`
  - PRM-1134 POST /v1/auth/invitations/redeem は、期限の切れた・別の組織宛ての・別の portal 宛ての・正しい組織の id を持たない招待のトークンには 400 を返し、招待を取り消した後は、その招待のトークンに 403 を返す（AMATE）—— 変異 5 本
    - 検査 TST-3133 `test/admin-external-users.test.ts` `invitation links work without email delivery and are single use, scoped, and revocable`
    - 検査 TST-3134 `test/admin-external-users.test.ts` `invitation redemption requires source authentication before consuming a valid invitation`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4762 `test/sign-in-lookup-entrances.test.ts` `PRM-1134: a bad invitation token answers 400 and a revoked invitation's token answers 403`
  - PRM-1135 POST /v1/auth/broker/self-serve は、別の目的の・別の組織宛ての・期限の切れた・email がアドレスの形でない・externalOrg の無い主張を 400 以上で断り、受け付けた主張と同じ主張の 2 度目には 409 を返す。portal の身元の鍵を持たない配備では 503 を返す（AMATE）—— 変異 7 本
    - 検査 TST-3129 `test/trusted-self-serve.test.ts` `self-serve rejects forged, unrelated, expired and replayed assertions, and is off without a portal identity secret`
    - 検査 TST-3132 `test/trusted-self-serve.test.ts`
  - PRM-1136 組織を 1 つに決めておらず、portal の身元の鍵と組織を作る係を持つ配備で、係が組織を整えたとき、同じ外の組織を名乗る POST /v1/auth/broker/self-serve の主張は、何人から同時に来ても 1 つの新しい組織にまとまり、主張した人はみなその組織の管理者になる。同じ外の組織の id での後の主張は、その組織から外されていない人からで、運用者がその組織を止めていなければ、名前が変わっていても同じ組織を返す（AMATE）—— 変異 3 本
    - 検査 TST-3128 `test/trusted-self-serve.test.ts` `cofounders signing in at once share one new workspace and every one of them is an admin`
    - 検査 TST-3132 `test/trusted-self-serve.test.ts`
  - PRM-1137 信頼する発行元（trusted OIDC issuer）を設定した配備で、POST /v1/auth/broker/offboard-trusted-subject は、正しい鍵で署名していない求めに 401 を返し、apply が真偽値でない本文と、tenant が組織の id の形でない本文には 400 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3131 `test/trusted-self-serve.test.ts` `the trusted offboard needs the source signature and a well-formed body`
    - 検査 TST-3132 `test/trusted-self-serve.test.ts`
  - PRM-1138 信頼する発行元（trusted OIDC issuer）を設定した配備で、POST /v1/auth/broker/offboard-trusted-subject は、apply を渡さないと、管理者から外さずに applied false と、その信頼した主体のいる動いている組織を名前つきで含む一覧を返す。apply true と tenant を渡すとその組織でだけ、apply true だけを渡すと動いているどの組織でも、その主体を、最後の管理者であっても管理者から外し、その組織のほかの管理者は残す。外すときは、その主体を手で止めた状態にし、その定期実行を止め、まだ終わっていない回（待っている回を含む）に止めの合図を送る（AMATE）—— 変異 8 本
    - 検査 TST-3130 `test/trusted-self-serve.test.ts` `a trusted subject is previewed, then cut off in every workspace, even as its last admin, with its turns stopped`
    - 検査 TST-3132 `test/trusted-self-serve.test.ts`
  - PRM-1139 組織を 1 つに決めていない配備で、GET /v1/auth/broker/email-allowed は、組織を名乗らない求めには、名簿の引き当てがそのメールに返す組織を 1 つずつ当て、どれか 1 つで認められれば allowed true を返す。サインインの身元で組織を名乗る求めには、その組織でだけ判断する。内の人と分類され手で止めていない人なら、その組織の名簿にあるメールと、その組織の許すメールの一覧に合うメールに true を返す。公開アプリの共有を受けていないメールなら、ほかの組織の名簿にだけあるメールと、配備のメールのドメインの設定にだけ合うメールには false を返す（AMATE）—— 変異 5 本
    - 検査 TST-3122 `test/tenant-sign-in.test.ts` `on a host with two tenants the broker finds an email's tenants and admits it under the one that lists it`
    - 検査 TST-3123 `test/tenant-sign-in.test.ts` `under a company the directory is the roster, its allowed-emails list admits more, and the install list does not apply`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4763 `test/sign-in-lookup-entrances.test.ts` `PRM-1139: email-allowed tries each listed tenant when none is named, and judges only in a named one`
  - PRM-1140 組織が 1 つの配備で、GET /v1/auth/broker/email-allowed は、署名の無い求めに 401 を返す。招待した外の人のメールには、期限の内は allowed true を返す。公開アプリの共有を受けていないメールなら、期限を過ぎた後と、手で止めた後は allowed true を返さない（AMATE）—— 変異 3 本
    - 検査 TST-1696 `test/admin-external-users.test.ts`
    - 検査 TST-3135 `test/admin-external-users.test.ts` `expiry classifies an external as guest, and the signed broker check answers accordingly`
  - PRM-1141 組織を 1 つに決めていない配備で、GET /v1/auth/broker/email-tenants は、名簿の引き当てがそのメールに返す組織を tenants に並べ、shared true を付けて 200 を返す（AMATE）—— 変異 2 本
    - 検査 TST-3122 `test/tenant-sign-in.test.ts` `on a host with two tenants the broker finds an email's tenants and admits it under the one that lists it`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4764 `test/sign-in-lookup-entrances.test.ts` `PRM-1141: email-tenants lists the tenants the directory returns for the email, with shared true`
  - PRM-1142 組織を 1 つに決めていない配備で、GET /v1/auth/broker/principal-tenants は、渡した主体のサインインのつながりがある組織を tenants に並べ、shared true を付けて返す（AMATE）—— 変異 2 本
    - 検査 TST-3124 `test/tenant-sign-in.test.ts` `a trusted principal maps to the tenants whose sign-in links name it, through the broker route`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4765 `test/sign-in-lookup-entrances.test.ts` `PRM-1142: principal-tenants lists the tenants where the principal has a sign-in link, with shared true`
  - PRM-1143 組織を 1 つに決めていない配備で、GET /v1/auth/broker/principal-tenants は、portal の身元の鍵と組織を作る係（workspace provisioner）があるときは selfServe true を付け、portal の身元の鍵があっても組織を作る係が無いときは付けない（AMATE）—— 変異 2 本
    - 検査 TST-3129 `test/trusted-self-serve.test.ts` `self-serve rejects forged, unrelated, expired and replayed assertions, and is off without a portal identity secret`
    - 検査 TST-3132 `test/trusted-self-serve.test.ts`
  - PRM-1144 GET /v1/auth/broker/host-tenant は、アプリのドメインの下の <組織の handle>-<アプリの名前> の住所で、その組織にその名前のアプリがあるときは、その組織の id と app true を返し、さらに 1 段下の住所（x.<組織の handle>-<アプリの名前>.<アプリのドメイン>）には tenant null を返す（AMATE）—— 変異 2 本
    - 検査 TST-3125 `test/tenant-sign-in.test.ts` `a company hostname no longer maps and only a workspace app host names its company`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4766 `test/sign-in-lookup-entrances.test.ts` `PRM-1144: host-tenant names the tenant of an app host, and none for a host one label further down`
  - PRM-1145 GET /v1/auth/broker/link-tenant は、kind consent_link と同意のリンクの id を渡すと、そのリンクのある組織の id を返し、同じ id でも kind secret_drop には tenant null を返す。kind share には 400 を返す（AMATE）—— 変異 3 本
    - 検査 TST-3126 `test/tenant-sign-in.test.ts` `the broker names the workspace a connect or drop link belongs to, and refuses other kinds`
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4767 `test/sign-in-lookup-entrances.test.ts` `PRM-1145: link-tenant names the tenant of a consent link, by its kind only`
  - PRM-1393 運用の命令 tenant list は、作った組織を名前つきで出す。tenant members add に --admin を付けると、その人をその組織のメンバー兼管理者にし、メールの形でない引数は断る（上流）—— 変異 4 本
    - 検査 TST-3482 `test/tenant-settings.test.ts` `creates a tenant with a member and an admin that only that tenant can see`
    - 検査 TST-3483 `test/tenant-settings.test.ts` `prints usage for unknown commands and flags`
  - PRM-1394 運用の命令 tenant settings set は、知らない鍵・形の違う値・JSON でない文字・組織の id の形でない引数を断り、値 null はその鍵を消す（上流）—— 変異 5 本
    - 検査 TST-3484 `test/tenant-settings.test.ts` `refuses invalid settings and removes a key set to null`
  - PRM-1459 会社ごとの brandName は組織の名前に、modelGatewayKey はモデルの関所を呼ぶ鍵に、配備の値より先に使う。自分の鍵の無い会社は配備の鍵を使い、deploymentModelKey が false で自分の鍵も無い会社は断る（上流）—— 変異 4 本
    - 検査 TST-3575 `test/tenant-settings.test.ts` `reads each bound tenant's own brand name and gateway key under the app login`
  - PRM-1464 orgSlug のある会社は、外部アプリの接続のサービス（Composio）でその名を名乗るので、その会社の人は移る前の身元のままでいられる。無い会社は自分の id を名乗り、受け入れ先の組織の id は名乗らない（上流）—— 変異 2 本
    - 検査 TST-3580 `test/tenant-external-ids.test.ts` `keeps a moved company's Composio identity from before the move`
    - 検査 TST-3581 `test/tenant-external-ids.test.ts` `gives each tenant its own Composio identity for the same person, never the host's`
  - PRM-1465 パートナーチャットから届いた、つないだ会社あての事象は、会社に serving の設定が無い間は 200 で受け、serving が false になると 404 を返す（AMATE）—— 変異 2 本
    - 検査 TST-3582 `test/generic-chat-tenants.test.ts` `routes an account to the workspace its organization is linked to, and posts only for the sender's own`
    - 検査 TST-3603 `test/generic-chat-tenants.test.ts`
  - PRM-1575 開発用のサインインの省略を入れているとき、同じ機械のブラウザは、身元の確かめ役を通さずに、設定が名指す開発用の人としてサインインする。portal が開けない session の cookie が付いた求めは、その人の cookie に入れ替えてから先へ渡す。サインアウトの後は、頁を求めるのでない求めは 401 になり、先へ進まない。サインインの頁を開くと、サインアウトしたことを表す cookie が消える。同じ機械と数えるのは、127. で始まる住所と ::1 と、IPv6 の形で書いた 127. の住所。192.168.1.10 はどちらの形でも数えず、住所が無いときも数えない（上流）—— 変異 2 本
    - 検査 TST-3942 `plugins/portal/test/local-auth-bypass.test.ts` `local auth bypass signs in loopback portal requests without OIDC`
    - 検査 TST-3943 `plugins/portal/test/local-auth-bypass.test.ts` `local auth bypass only treats loopback client addresses as local`
    - 検査 TST-3944 `plugins/portal/test/local-auth-bypass.test.ts` `local auth bypass respects logout until explicit login`
  - PRM-1587 開発用のサインインの省略を入れているとき、サインインの頁からのサインインは、開発用の人の番号と来た所の住所を付けて、省略した物として監査の記録へ送られる（AMATE）—— 変異 1 本
    - 検査 TST-3942 `plugins/portal/test/local-auth-bypass.test.ts` `local auth bypass signs in loopback portal requests without OIDC`
    - 検査 TST-3969 `plugins/portal/test/local-auth-bypass.test.ts`
  - PRM-1624 どの組織にも結ばれていない仕事が、どの組織の仕事かを尋ねると断る。組織に結ばれた仕事は、待っているあいだも、途中で別の組織の仕事を挟んだ後も、その組織に結ばれたままになる（上流）—— 変異 2 本
    - 検査 TST-4017 `test/tenant-context.test.ts` `withoutTenant leaves work unbound and currentTenant refuses it`
    - 検査 TST-4018 `test/tenant-context.test.ts` `withTenant binds across awaits and nests`
    - 検査 TST-4338 `test/request-tenant.test.ts` `work started in the boot tenant stays bound across timers`
  - PRM-1625 仕事を結べる組織の id は、小文字でハイフンの付いた UUID だけ。大文字の id、空の id、ただの語、後ろに空白の付いた id、ハイフンの無い id は断る（上流）—— 変異 2 本
    - 検査 TST-4019 `test/tenant-context.test.ts` `tenant ids must be lowercase uuids`
  - PRM-1631 AMATE が起動のときに、どの組織のための配備かを DB に尋ねると、組織がちょうど 1 つのときだけその組織が返り、1 つも無いときと 2 つあるときは、どれも返らない（上流）—— 変異 1 本
    - 検査 TST-4027 `test/boot-tenant.test.ts` `an unbound non-owner reads the boot tenant only when exactly one tenant exists`
  - PRM-1632 組織がいくつもある配備では、移行 0041 が、呼び名の無い組織に、組織の slug から、slug が無ければブランド名から呼び名を付け、a〜z の字も数字も残らなければ workspace という呼び名にする。予約済みか使用中の呼び名には番号を足し、長い呼び名は切り、もうある呼び名は変えない。組織が 1 つだけで、ブランド名しか無いときは付けない（上流）—— 変異 0 本
    - 検査 TST-4028 `test/tenant-handle-migration.test.ts` `0041 gives every workspace a handle from its org slug, else its brand, and leaves a lone workspace alone`
  - PRM-1647 本体がいくつもの組織の待っている物をまとめて拾うとき、それぞれの物の仕事は、その物の組織に結ばれて動く。組織ごとに分けて持つ表を、行の決まりが効くデータベースのログインで読むとき、その仕事は、id が同じ物どうしでも自分の組織の行を読み、どの組織にも結ばれていない読み取りは断られる（上流）—— 変異 1 本
    - 検査 TST-4063 `test/tenant-claim.test.ts` `claims due ids across tenants and runs each row's work under its own tenant as the app login`
    - 検査 TST-4064 `test/tenant-claim.test.ts` `refuses to read rows when no tenant is bound`
    - 検査 TST-4368 `test/tenant-background-runs.test.ts` `finished runs are claimed across tenants and each is loaded under its own tenant`
    - 検査 TST-4369 `test/tenant-background-runs.test.ts` `orphaned run signals are listed with each run's tenant and handled under it`
  - PRM-1648 済んだ要求の記録のように、古い行を組織ごとに片づけるとき、本体は、受け持っている組織のうち行のある組織を 1 回ずつ回り、その組織の、期限より古い行を消す。新しい行は残る（上流）—— 変異 1 本
    - 検査 TST-4065 `test/tenant-claim.test.ts` `claims each tenant once and prunes old rows under that tenant`
  - PRM-1649 本体が拾った行をまとめて読み込む段は、読むのは組織ごとに 1 回で、拾った順に、それぞれの組織を付けて次へ渡す。もう無い行は省く（上流）—— 変異 3 本
    - 検査 TST-4066 `test/tenant-claim.test.ts` `loads claimed rows with one read per tenant in claim order`
  - PRM-1650 いくつもの組織が使う住所では、/d/ の下のアプリは、サインインしている人の組織の中で探す。2 つの組織が同じ名のアプリを持つときは、それぞれ自分の組織のアプリが出て、別の組織のアプリは、id でも名でも見つからない（上流）—— 変異 1 本
    - 検査 TST-4067 `test/tenant-app-paths.test.ts` `serves a name both tenants use from the signed-in tenant only`
    - 検査 TST-4068 `test/tenant-app-paths.test.ts` `never serves another tenant's app to a signed-in user, by id or by name`
  - PRM-1651 別の秘密で署名したサインインの文は、/d/ の下のアプリの組織を決めない。そのときはアプリ自身の組織を使い、2 つの組織が使っている名では、どのアプリにも着かない（上流）—— 変異 2 本
    - 検査 TST-4069 `test/tenant-app-paths.test.ts` `ignores identities signed with another secret and falls back to the app's own tenant`
  - PRM-1652 データベースに組織を伝える通行証は、仕事をその組織に結ぶときにだけ作られ、その仕事が自分の通行証を尋ねると同じ物が返る。別のやり方で作った通行証は断り、どの組織にも結ばれていない仕事には通行証が無い（上流）—— 変異 4 本
    - 検査 TST-4070 `test/tenant-token.test.ts` `withTenant hands its callback the token for the tenant it binds`
    - 検査 TST-4071 `test/tenant-token.test.ts` `only withTenant mints tokens`
  - PRM-1653 通行証を付けたデータベースの問い合わせは、どの組織にも結ばれていない仕事からでも、同じ組織に結ばれた仕事からでも、通行証の組織のために動く。行の決まりが効くデータベースのログインでは、組織の表のうちその組織だけが見える。別の組織に結ばれた仕事からの問い合わせは断る（上流）—— 変異 3 本
    - 検査 TST-4072 `test/tenant-token.test.ts` `binds the explicit tenant when no tenant is bound to the work`
    - 検査 TST-4073 `test/tenant-token.test.ts` `accepts the token of the tenant the work is bound to`
    - 検査 TST-4074 `test/tenant-token.test.ts` `refuses a token for a different tenant than the one bound to the work`
  - PRM-1654 誰が管理者かを並べる・足す・外す操作は、頼まれた組織の分にだけ届く。行の決まりが効かないデータベースのログインを使ったときも同じ（上流）—— 変異 2 本
    - 検査 TST-4075 `test/tenant-token.test.ts` `admin grants stay in their tenant even for a login that bypasses row security`
    - 検査 TST-4407 `test/tenant-tables.test.ts` `upserts on tenant-first keys, so the same natural key lives once per tenant`
  - PRM-1665 共有した web の会話にいる人の一覧では、人の呼び名は、わかっている名前、無ければその人のメール、それも無ければ結びついたメールになる。そこでは、サインインの id や UUID は、名前として保存されていても呼び名に使わず、ほかに何もわからないときは Unknown person になる。U123 のような別の形の id は、そのまま返す（上流）—— 変異 6 本
    - 検査 TST-4091 `test/person-names.test.ts` `a person's label is their name, then an email, and never a raw sign-in id`
    - 検査 TST-4092 `test/person-names.test.ts` `labels prefer the directory, then the stored name, and survive a failing store`
  - PRM-1666 何人もの呼び名は、名簿と、利用者ごとに保存した名前から取る。名簿では、その人に結びついた別の id でも見つかり、1 人の id が何個あっても、名簿を引くのは 1 回だけ。保存した名前を読めないときも、id がメールの人は、そのメールが呼び名になる（上流、retired）—— 変異 0 本
  - PRM-1819 組織のために動き、住所の中の鍵から組織を見つけるのではない道では、正しい AI の印の付いた求めを、印に書かれた組織に結ぶ。自分の組織が 1 つに決まっている配備でも同じ。正しい印に組織が書かれていなければ、その 1 つの組織に結ぶ（上流）—— 変異 3 本
    - 検査 TST-4313 `test/request-tenant.test.ts` `a capability token binds the tenant it carries, over the boot tenant`
    - 検査 TST-4314 `test/request-tenant.test.ts` `a token minted unbound carries no tenant and falls back to the boot tenant`
  - PRM-1820 本体に決まった 1 つの組織が無いとき、どの組織のためかが分からない求めには 401 を返す。組織の書かれていない AI の印にも 401 を返し、組織の書かれたサインインの身元が一緒に来ても、その組織を借りない。どちらも、組織が無くても動く道と、住所の中の鍵から組織を見つける道は別（上流）—— 変異 2 本
    - 検査 TST-4315 `test/request-tenant.test.ts` `without a claim or a single boot tenant the request is refused`
    - 検査 TST-4316 `test/request-tenant.test.ts` `a tenantless capability token does not borrow tenant from a co-sent portal identity header`
  - PRM-1821 組織が正しい id の形で書かれていない AI の印は、受け付けない（上流）—— 変異 1 本
    - 検査 TST-4317 `test/request-tenant.test.ts` `a token with a malformed tenant claim does not verify`
  - PRM-1822 組織なしで動くと決めた道は、組織の書かれた AI の印が付いた求めでも、どの組織にも結ばずに始まる（上流）—— 変異 1 本
    - 検査 TST-4318 `test/request-tenant.test.ts` `routes marked tenant none run unbound`
  - PRM-1823 本体は、組織の求めを扱う前に、その組織の設定を読み込む段を呼ぶ（上流）—— 変異 1 本
    - 検査 TST-4319 `test/request-tenant.test.ts` `the bound tenant's settings load before the route runs`
  - PRM-1824 組織が要り、住所の中の鍵から組織を見つけるのではない道で、AI の印が無く組織も書かれていない求めが来たとき、起動のときに DB の組織が 1 つだけだった本体は、その組織のために扱う。2 つあった本体は 401 を返す。/healthz と /readyz には 200 を返す（上流）—— 変異 5 本
    - 検査 TST-4320 `test/request-tenant.test.ts` `an install with one tenant serves requests bound to it, and a server started after a second exists refuses them`
    - 検査 TST-4321 `test/request-tenant.test.ts` `bindBootTenant records the tenant boot read so bootTenant names it afterwards`
  - PRM-1825 本体は、外から来た鍵から、それがどの組織の物かを見つける。鍵は、webhook・ループの受け口・OAuth の流れ・分け合った会話・秘密を渡す頁・同意のリンクの id、Slack のワークスペース、アプリの id か名前。見つけた組織のためにその id やアプリを、行の決まりが効くデータベースのログインで読むと、2 つの組織に同じ id の行があっても、その組織の行だけが見える（上流）—— 変異 3 本
    - 検査 TST-4322 `test/tenant-inbound.test.ts` `resolves each key to its own tenant through the definer functions as the app login`
    - 検査 TST-4323 `test/tenant-inbound.test.ts` `binds a key's tenant so the other tenant's rows stay invisible`
  - PRM-1826 webhook・ループの受け口・OAuth の流れ・分け合った会話・秘密を渡す頁・同意のリンクの id は、空のとき、知らない物のとき、2 つの組織が持っているときは、どの組織にも着かない。知らない Slack のワークスペースやアプリも、どの組織にも着かない。知らない id や 2 つの組織が持つ id の webhook への呼び出しは、どの組織の行も見えない所で扱う（上流）—— 変異 2 本
    - 検査 TST-4324 `test/tenant-inbound.test.ts` `refuses unknown, empty and cross-tenant ambiguous keys`
    - 検査 TST-4325 `test/tenant-inbound.test.ts` `binds keyed routes and app hosts at ingress, and gives unknown keys a tenant that owns no rows`
  - PRM-1827 Gmail の受信箱の知らせには、その受信箱を見ている受け口を持つ組織を、全部見つける。知らせのメールアドレスの大文字と小文字は問わない（上流）—— 変異 2 本
    - 検査 TST-4326 `test/tenant-inbound.test.ts` `finds every tenant watching a Gmail mailbox`
  - PRM-1831 組織ごとに分けた表を、行の決まりが効くデータベースのログインで使うとき、どの組織にも結ばれていない仕事が行を読むことも足すことも、データベースが断る（上流）—— 変異 2 本
    - 検査 TST-4332 `test/postgres-tenancy.test.ts` `qm_bound_tenant raises when no tenant is bound and returns the bound one`
    - 検査 TST-4333 `test/postgres-tenancy.test.ts` `the pool binds the current tenant to each query and transaction in one batch`
    - 検査 TST-4406 `test/tenant-tables.test.ts` `rejects a write into another tenant and a read with no tenant bound`
  - PRM-1832 データベースへの問い合わせも、ひとまとまりの書き込みも、その仕事が結ばれた組織のために動く。2 つの組織の問い合わせが同時に走っても同じ。行の決まりが効くデータベースのログインでは、ある組織の仕事は別の組織の行を変えることも消すこともできず、別の組織の行を足すことは断られる（上流）—— 変異 2 本
    - 検査 TST-4333 `test/postgres-tenancy.test.ts` `the pool binds the current tenant to each query and transaction in one batch`
    - 検査 TST-4405 `test/tenant-tables.test.ts` `keeps two tenants' rows apart under a login that does not own the tables`
    - 検査 TST-4406 `test/tenant-tables.test.ts` `rejects a write into another tenant and a read with no tenant bound`
  - PRM-1833 ひとまとまりの書き込みが開いているあいだ、その中の仕事は、別の組織にも、組織なしにも切り替えられない。組織なしで開いた物の中では、組織に切り替えられない。失敗して終わった後は、その中で始まった仕事もまた切り替えられる（上流）—— 変異 4 本
    - 検査 TST-4334 `test/postgres-tenancy.test.ts` `an open transaction refuses work for a different tenant until it has ended`
  - PRM-1834 2 つの組織に同じ id の人がいるとき、それぞれのブラウザには、自分の組織の会話の動きと、自分の組織で届いた便だけが知らされる（上流）—— 変異 2 本
    - 検査 TST-4335 `test/web-events-tenants.test.ts` `the same person in two tenants only hears their own tenant's session states and deliveries`
  - PRM-1835 ループの受け口の知らせは、別の組織のブラウザには届かない。本体に決まった 1 つの組織が無いとき、組織の書かれていない知らせは、だれにも届かない。本体がループを読めないときは、知らせの組織で開いているブラウザに、受け口を読み直すよう伝える（上流）—— 変異 4 本
    - 検査 TST-4336 `test/web-events-tenants.test.ts` `an inbox event from one tenant never reaches another tenant's browsers`
    - 検査 TST-4337 `test/web-events-tenants.test.ts` `an inbox event emitted outside any tenant binding is forwarded inside the event's tenant`
  - PRM-1850 いくつもの組織の回が待っているとき、働き手は、それぞれの回を、その回の組織のために動かす。会話の id が同じでもそうで、回を動かしている間に見えるのは、その組織の回だけになる（上流）—— 変異 2 本
    - 検査 TST-4355 `test/tenant-background-runs.test.ts` `one worker claims both tenants' runs in the same session id and runs each under its own tenant`
  - PRM-1864 本体が組織ごとに分けて持つ手元の控えでは、組織に結ばれた仕事は、その組織のために控えた物を読む。別の組織が同じ鍵で控えていてもそうなる。どの組織にも結ばれていない仕事は、組織のために控えた物を受け取らない。断られるか、何も控えていないときと同じ答えになる（上流）—— 変異 2 本
    - 検査 TST-4370 `test/tenant-caches.test.ts` `two tenants reading the same cache get their own values`
    - 検査 TST-4371 `test/tenant-caches.test.ts` `a tenant cache read with no tenant bound throws`
  - PRM-1865 本体が、組織ごとに分けて自分の部品へ流す知らせは、その知らせの組織の聞き手と、全部の組織を聞く聞き手に届き、どちらもその組織に結ばれて扱う。別の組織の聞き手と、聞くのをやめた聞き手には届かない。1 つの聞き手が失敗しても、ほかの聞き手には届く（上流）—— 変異 4 本
    - 検査 TST-4372 `test/tenant-caches.test.ts` `an emit reaches only listeners registered under the same tenant`
    - 検査 TST-4373 `test/tenant-caches.test.ts` `a listener registered with no tenant bound hears every tenant, bound to the emitting tenant`
    - 検査 TST-4374 `test/tenant-caches.test.ts` `a failing listener does not stop the others`
    - 検査 TST-4375 `test/tenant-caches.test.ts` `delivery enqueue listeners hear only their own tenant's deliveries`
  - PRM-1866 本体が、組織のために働く前に読み込んでおく物は、1 回読み込めば、その組織の後の仕事でも使う。失敗した読み込みは次のときにやり直し、うまくいった読み込みは繰り返さない。決めた時間がたつと読み直す物は別（上流）—— 変異 3 本
    - 検査 TST-4376 `test/tenant-caches.test.ts` `loadTenant runs each registered load once per tenant and retries a failed one`
  - PRM-1867 決めた時間がたつと読み直す物（組織の設定など）は、最後にうまくいった読み込みからその時間がたった後の、その組織の最初の仕事で読み直す。その仕事は読み直しを待たずに進み、読み直しの間に来た仕事は、もう 1 つの読み直しを始めない（上流）—— 変異 3 本
    - 検査 TST-4377 `test/tenant-caches.test.ts` `a load registered with a refresh interval re-runs in the background once its answer is that old`
  - PRM-1868 本体は、まだ様子を見る会話を書き留めている。1 つの組織の会話が片づいて消えても、別の組織の、id が同じ会話の書き留めは残る（上流）—— 変異 1 本
    - 検査 TST-4378 `test/tenant-caches.test.ts` `engaged sessions with the same thread are tracked per tenant`
  - PRM-1871 組織に見える、MCP でつないだ外のサービスの道具は、その組織がつないだサービスの物になる。その組織のつなぎ先を読み直しても、別の組織のつなぎ先は読み直さない（上流）—— 変異 1 本
    - 検査 TST-4382 `test/tenant-caches.test.ts` `MCP tool lists are loaded and refreshed per tenant`
  - PRM-1872 本体は、組織を初めて読み込むときに、その組織が MCP でつないだ外のサービスを読み、その道具の一覧を作り始める。その一覧が新しく、つなぎ先も変わっていない間に来た回は、つなぎ先を読み直さずにその一覧を使う（上流）—— 変異 1 本
    - 検査 TST-4383 `test/tenant-caches.test.ts` `MCP tool lists start loading when a tenant loads`
  - PRM-1873 いくつもの組織が、サインインの要らない設定で同じ MCP の住所をつないでいるとき、本体は、答えが新しい間は、道具を全部の組織の分まとめて 1 回だけ尋ねる。失敗したときは、後の回をきっかけに尋ね直し、道具の届いた答えが新しい間は、どの組織でも次の回の一覧に出る。後で調べ直して失敗したときは、もう持っている道具を使い続ける。一覧の代わりに検索を AI に渡すつなぎ方と、だれが尋ねているかをサービスに伝えるつなぎ方は、まとめない（上流）—— 変異 2 本
    - 検査 TST-4384 `test/tenant-caches.test.ts` `tenants share one failed anonymous MCP listing, and once a turn's retry succeeds each tenant's next turn has it`
  - PRM-1874 本体が組織のサービスを 1 度調べ終えていて、いくつもの組織でまとめて尋ねる MCP の住所からは道具を取れず、その後つなぎ先も変わっていないとき、その組織の回は、本体に尋ね直させるが、答えは待たない。次の定期の調べまでは、尋ねている間に来た回は、どの組織の回でも、もう 1 回は尋ねさせず、遅れて来た答えも使われる。本体が決まった鍵で使うサービスから道具を取れず、その後つなぎ先も変わっていないときは、次の定期の調べまで、回が来ても尋ね直さない（上流）—— 変異 4 本
    - 検査 TST-4385 `test/tenant-caches.test.ts` `turns never wait on an MCP listing retry, a process keeps one shared retry and its late answer, and other servers get none`
  - PRM-1893 その人のために思い出せる部屋は、その人の組織の参加者・会話・共有の設定だけで決まる。別の組織に同じ id の記録があっても結果は変わらない。行の決まりが効かないデータベースのログインを使ったときも同じ（上流）—— 変異 3 本
    - 検査 TST-4403 `test/member-recall-rooms.test.ts` `memberRecallRooms snapshots rooms, aliases, guards, and cross-tenant owner/RLS in one statement`
  - PRM-1894 本体のふだんの仕事のためのデータベースのログインでは、ある組織の仕事は、組織の表のうち自分の行だけが見え、そこに組織を足すことはデータベースが断る（上流）—— 変異 2 本
    - 検査 TST-4404 `test/tenant-tables.test.ts` `shows a tenant only its own tenants row and denies the login writes to it`
  - PRM-2147 GET /v1/auth/broker/ の email-tenants・principal-tenants・host-tenant・link-tenant は、署名の無い求めに 401 を返す（AMATE）—— 変異 4 本
    - 検査 TST-4761 `test/sign-in-lookup-entrances.test.ts`
    - 検査 TST-4768 `test/sign-in-lookup-entrances.test.ts` `an unsigned request to any of the six routes answers 401`
  - **REQ-176 利用者の出入り（招待・IdP の登録・プロフィール・削除・サインインの入口の設定）**（AMATE、retired）
  - **REQ-177 招待のメールは配備の既定の言語で書き、IdP の passkey の登録リンクを載せる**（AMATE）
    - PRM-1324 IdP の招待の口と招待のメールの送り手がある配備で、組織の管理者が POST /v1/admin/users/invite で new@corp.example を招くと、core は IdP にその宛先と <portal の住所>/auth/login を渡し、メールは magic link（auth/invite#token=）でなく、IdP の返した登録の URL を passkey を作るリンクとして載せる。POST /v1/admin/external-users で招いた外の人へのメールも、IdP の返した登録の URL を載せる（AMATE）—— 変異 3 本
      - 検査 TST-1696 `test/admin-external-users.test.ts`
      - 検査 TST-3398 `test/admin-external-users.test.ts` `with an identity provider the invitation carries its passkey registration link instead of a magic link`
    - PRM-1325 IdP の招待の口と招待のメールの送り手がある配備で、組織の管理者の POST /v1/admin/users/invite は、IdP が登録の URL を返さない宛先にも、IdP が失敗した宛先にも、magic link（auth/invite#token=）でなく <portal の住所>/auth/login を載せたメールを送り、IdP が失敗したときは答えの registrationLinkProblem に IdP の失敗の文を入れる（AMATE）—— 変異 3 本
      - 検査 TST-1696 `test/admin-external-users.test.ts`
      - 検査 TST-3399 `test/admin-external-users.test.ts` `a registered address gets the sign-in page, and a failing identity provider still sends a passkey sign-in, not a magic link`
  - **REQ-178 招待した人を消す（forget）前に IdP のアカウントを凍結し、凍結に失敗したら記録を消さない**（AMATE）
    - PRM-489 アクセスが 2 日前に終わった外部のチームメイトやゲストを外すとき、まず ID プロバイダーにアドレスを凍結するよう頼み、その後に記録を外し、removed: true を返し、idp=disabled で external_user.forget を監査する。凍結が HTTP 503 で失敗したときは、そのエラーを伴って 502 を返し、forget の監査なしで記録を残す。ID プロバイダーが protected と答えるときは、そのアドレスはその管理者の 1 つだという旨のメッセージを伴って 409 idp_protected を返し、forget の監査なしで記録を残す。終了日のないメンバーを 2 度外すと、removed: false を返し、凍結を求めない。ID プロバイダーのクライアントは、招待エンドポイントの Basic の認証情報で、招待エンドポイントの隣の accounts/disable にメールを POST し、disabled・already_disabled・not_found を受け入れ、409 protected には protected を返し、403 と未知の状態では失敗する（AMATE）—— 変異 9 本
      - 検査 TST-1861 `test/admin-external-users.test.ts` `forgetting a revoked member, teammate or guest, freezes their identity provider account first`
      - 検査 TST-1862 `test/admin-external-users.test.ts` `a member stays listed when the identity provider will not freeze them, so the admin can retry`
      - 検査 TST-1863 `test/admin-external-users.test.ts` `an identity provider admin is not forgotten, and the admin is told why`
      - 検査 TST-1864 `test/admin-external-users.test.ts` `revoking does not freeze the identity provider account; only forgetting a day later does`
      - 検査 TST-1865 `test/admin-external-users.test.ts` `createIdpAccounts freezes an account beside the invite endpoint with the same credentials`
      - 検査 TST-1871 `test/admin-external-users.test.ts`
  - **REQ-179 設定の Account に、IdP のプロフィールを直すリンクを出す**（AMATE）
    - PRM-805 GET /me は、WEB_UI_PROFILE_URL が https のアドレスのときだけ profileUrl を運び（http、javascript:、解析できないもの、空白は持たない）、管理者がなりすましているあいだは決して運ばない（AMATE）—— 変異 2 本
      - 検査 TST-2332 `test/web-me.test.ts` `/me describes the signed-in person, the company and the web app's settings, in the relay's shape`
      - 検査 TST-2333 `test/web-me.test.ts` `an impersonating admin sees the target's /me, marked as impersonated and without analytics or error reporting`
      - 検査 TST-2334 `test/web-me.test.ts` `the profile link is offered only for an https WEB_UI_PROFILE_URL`
      - 検査 TST-2336 `test/web-me.test.ts`
  - **REQ-180 portal は OIDC の issuer から端点を見つけ、見つからず明示も無い項目があれば起動しない**（AMATE）
    - PRM-487 ポータルの OIDC の発見は、<issuer>/.well-known/openid-configuration を読み、それが名指す authorize・token・userinfo・JWKS・end-session のエンドポイントを返す。issuer が別のもの（一致しない）の文書、404 の答え（returned 404）、オブジェクトでない文書は断り、https の issuer の http の token エンドポイントは、authorize エンドポイントを保ちつつ落とし、末尾にスラッシュを付けて書いた設定済みの issuer は受け入れる（AMATE）—— 変異 10 本
      - 検査 TST-1855 `plugins/portal/test/oidc.test.ts` `discoverOidc reads the endpoints the issuer publishes about itself`
      - 検査 TST-1856 `plugins/portal/test/oidc.test.ts` `discoverOidc refuses a document that claims to be a different issuer`
      - 検査 TST-1857 `plugins/portal/test/oidc.test.ts` `discoverOidc refuses an unreachable or malformed document`
      - 検査 TST-1858 `plugins/portal/test/oidc.test.ts` `discoverOidc drops an endpoint that would downgrade the scheme`
      - 検査 TST-1859 `plugins/portal/test/oidc.test.ts` `discoverOidc tolerates a trailing slash on the configured issuer`
      - 検査 TST-1870 `plugins/portal/test/oidc.test.ts`
  - **REQ-181 1 つのブラウザで、複数の利用者を切り替えて使う**（AMATE、planned）
  - **REQ-210 入口の認証は、env に無い設定は既定を使い、env に入れた設定はその値を使う**（上流）
    - PRM-445 環境に 13 のサインイン設定（SMTP、クライアント、戻り先の住所、トークンの秘密、発行元、ブランド、メールの送り方）のどれもないとき、認証プラグインはそれぞれの既定を使い、どれかを設定したときは、その値を使う。数は与えたとおりに、クライアントの番号・戻り先の住所・ブランドの名・ファビコン・SMTP のホストは前後の空白なしに、発行元は末尾のスラッシュなしでその道を公開の道として使い、AUTH_EMAIL_TRANSPORT=smtp は SMTP を選び、SMTP_TLS か、それがないときの SMTP_PORT=465 は TLS の方式を選ぶ（AMATE）—— 変異 8 本
      - 検査 TST-1712 `deploy/layers/amate/test/setting-auth-config.test.ts` `with none of the 13 auth plugin settings in the env, readConfig uses its default, and with one set, it uses that value: numbers as given, strings trimmed, the issuer without its trailing slash and its path as the public path, the smtp transport, and the SMTP TLS mode from SMTP_TLS or from port 465`
      - 検査 TST-1713 `deploy/layers/amate/test/setting-auth-config.test.ts`
      - 検査 TST-3783 `plugins/auth/test/config.test.ts` `the issuer path drives the public form action`
    - PRM-1033 本番で、portal の起動の検査は PORTAL_SESSION_TTL_S が 5184000 で PORTAL_SESSION_MAX_TTL_S が無ければ通り、PORTAL_SESSION_MAX_TTL_S が 86400 なら「PORTAL_SESSION_MAX_TTL_S must be a finite number」と言って落ちる（上流）—— 変異 3 本
      - 検査 TST-2789 `plugins/portal/test/entry.test.ts` `a session TTL above the default max ceiling still boots, but a contradictory pair does not`
    - PRM-1466 OIDC_CLIENT_ID だけを入れたとき、入口のサインインは、openid profile email の範囲を prompt なしで求め、Slack の token の住所で空の client secret を使って引き換え、Slack の利用者情報の住所から人を読み、管理者がほかの人として使える時間を 1 時間とし、提供元のサインアウトの住所は出さない。OIDC_SCOPES・OIDC_PROMPT・OIDC_TOKEN_ENDPOINT・OIDC_CLIENT_SECRET・OIDC_USERINFO_ENDPOINT・PORTAL_IMPERSONATE_TTL_S・OIDC_END_SESSION_ENDPOINT は、入れるとそれぞれその値に替わる（AMATE）—— 変異 14 本
      - 検査 TST-3583 `plugins/portal/test/sign-in-settings.test.ts` `with only a client id, sign-in uses the Slack addresses, the standard scopes and a one-hour impersonation`
      - 検査 TST-3584 `plugins/portal/test/sign-in-settings.test.ts` `each sign-in setting replaces its default`
      - 検査 TST-3604 `plugins/portal/test/sign-in-settings.test.ts`
    - PRM-1467 AUTH_EMBEDDED が無ければ、入口は自分の口だけを開く。AUTH_EMBEDDED が 1 なら、先にサインインの係を 127.0.0.1 の 8099 番で起こし、AUTH_BROKER_UPSTREAM がその住所でないときは、口を 1 つも開かずに起動を断る（AMATE）—— 変異 4 本
      - 検査 TST-3585 `plugins/portal/test/embedded-sign-in.test.ts` `without AUTH_EMBEDDED the portal starts no sign-in service of its own`
      - 検査 TST-3586 `plugins/portal/test/embedded-sign-in.test.ts` `AUTH_EMBEDDED=1 starts the sign-in service on loopback port 8099 before the portal`
      - 検査 TST-3587 `plugins/portal/test/embedded-sign-in.test.ts` `AUTH_EMBEDDED=1 refuses any other sign-in service address and opens no port`
      - 検査 TST-3605 `plugins/portal/test/embedded-sign-in.test.ts`
    - PRM-1468 PORTAL_XFF_TRUSTED_HOPS が 2 のとき、入口は X-Forwarded-For の後ろから 2 番目の住所を利用者の住所とし、並びが足りなければ接続そのものの住所を使い、Fly のヘッダーは無視する。FLY_APP_NAME があるときは Fly のヘッダーを使い、それが無ければ接続そのものの住所を使って、X-Forwarded-For は使わない（上流）—— 変異 4 本
      - 検査 TST-3588 `plugins/portal/test/client-ip.test.ts` `with two trusted proxies the client is the hop the inner proxy recorded, not the one a client can prepend`
      - 検査 TST-3589 `plugins/portal/test/client-ip.test.ts` `on Fly the edge header is the identity and a client-supplied X-Forwarded-For is ignored`
    - PRM-1469 PORTAL_COOKIE_DOMAIN があれば、入口はサインインの cookie をそのドメインあてに出し、その下のアプリの住所にも届く（上流）—— 変異 1 本
      - 検査 TST-3590 `plugins/portal/test/apps-subdomain-signin.test.ts` `the session cookie is scoped to the parent domain so app subdomains receive it`
    - PRM-1470 PORTAL_COOKIE_DOMAIN が無ければ、アプリのドメインを入れていても、サインインの cookie は入口の host だけに留まる（上流）—— 変異 1 本
      - 検査 TST-3591 `plugins/portal/test/apps-domain-host-cookie.test.ts` `an apps domain under the portal host keeps the session cookie on the portal host`
    - PRM-1471 PORTAL_TRUSTED_OIDC_LABEL があれば、信頼する提供元からサインインした人は、サインアウトの後でも、次のサインインでその提供元に送られる（AMATE）—— 変異 1 本
      - 検査 TST-3592 `plugins/portal/test/trusted-entry-routes.test.ts` `trusted sign-in preference survives logout and preserves the requested destination`
      - 検査 TST-3606 `plugins/portal/test/trusted-entry-routes.test.ts`
    - PRM-1472 PORTAL_TRUSTED_OIDC_LABEL が無ければ、信頼する提供元からサインインした人も、次のサインインは主の提供元に送られる（AMATE）—— 変異 1 本
      - 検査 TST-3593 `plugins/portal/test/trusted-entry-routes.test.ts` `without an opt-in label trusted sessions do not change primary login routing`
      - 検査 TST-3606 `plugins/portal/test/trusted-entry-routes.test.ts`
    - PRM-1473 信頼する提供元があるとき、AUTH_EMAIL_SIGN_IN を off にすると、サインインはその提供元へ直接送られ、メールでのサインインの求めには 503 を返してメールを送らない。設定が無ければ、サインインの頁は提供元とメールのリンクの両方を出す（上流）—— 変異 2 本
      - 検査 TST-3594 `plugins/auth/test/password-flow.test.ts` `with email sign-in off, sign-in goes straight to the trusted provider`
    - PRM-1532 本番のサインインの仕組みは、次の設定では起動しない。入れる人の一覧が無い、client の番号・client の秘密・token の秘密・署名の鍵が無いか仮の値のまま、core の署名の秘密が無い、秘密が短いか使い回し、手元の機械以外を指す http の住所、SMTP の暗号なし、形の崩れた一覧や差出人。メールの設定が欠けていれば、起動はしてメールの送り手を作らない。サインインのメールは同じリンクを文字だけの版と HTML の版に入れ、HTML ではリンクの記号を無害な形に直す。Resend が断ったら、理由をつけて失敗にする（上流）—— 変異 4 本
      - 検査 TST-3770 `plugins/auth/test/config.test.ts` `a complete broker configuration boots`
      - 検査 TST-3771 `plugins/auth/test/config.test.ts` `the broker boots without email delivery while keeping its authentication requirements`
      - 検査 TST-3772 `plugins/auth/test/config.test.ts` `production refuses to start without a trust boundary`
      - 検査 TST-3773 `plugins/auth/test/config.test.ts` `production refuses missing or placeholder credentials and keys`
      - 検査 TST-3774 `plugins/auth/test/config.test.ts` `production refuses cleartext endpoints and cleartext SMTP`
      - 検査 TST-3775 `plugins/auth/test/config.test.ts` `production accepts cleartext endpoints only on a loopback host`
      - 検査 TST-3776 `plugins/auth/test/config.test.ts` `production requires the core signing secret that makes links single-use`
      - 検査 TST-3777 `plugins/auth/test/config.test.ts` `a weak or reused token secret is refused`
      - 検査 TST-3778 `plugins/auth/test/config.test.ts` `missing any email credential disables delivery without preventing startup`
      - 検査 TST-3779 `plugins/auth/test/config.test.ts` `malformed allowlists and senders are refused`
      - 検査 TST-3782 `plugins/auth/test/config.test.ts` `senderAddress unwraps a display name`
      - 検査 TST-3784 `plugins/auth/test/config.test.ts` ``node src/index.ts` refuses to boot on a placeholder configuration and serves /healthz once fixed`
      - 検査 TST-3786 `plugins/auth/test/email.test.ts` `no mailer is created with missing or incomplete email configuration`
      - 検査 TST-3787 `plugins/auth/test/email.test.ts` `the sign-in email carries the link once in both alternatives and never a bare secret`
      - 検査 TST-3788 `plugins/auth/test/email.test.ts` `the link is HTML-escaped so a crafted token cannot break out of the anchor`
      - 検査 TST-3789 `plugins/auth/test/email.test.ts` `the Resend transport reports the provider's message id and surfaces refusals`
    - PRM-1554 サインインの受付は、NODE_ENV の production の前後に空白や改行が付いていても、本番として扱う。そのため、発行元や戻り先の住所が http のままなら、起動を断る（AMATE）—— 変異 1 本
      - 検査 TST-3877 `plugins/auth/test/config.test.ts`
      - 検査 TST-3878 `plugins/auth/test/config.test.ts` `a NODE_ENV that carries whitespace still counts as production at boot`
  - **REQ-215 サインインのメールを SMTP で送る（送り方を SMTP にした配備）**（上流）
    - PRM-450 サインインのメールを SMTP で送るとき、認証プラグインは、設定された送り手・宛先・認証情報で SMTP のやりとり全体を走らせ、自動生成の印を付けたテキストと HTML のマルチパートのメッセージを届ける。件名の CR LF の改行はヘッダーを足せず、断られた宛先や断られた認証情報はエラーとして返り、STARTTLS モードでは、STARTTLS を出さないサーバーに認証情報を送らない（AMATE）—— 変異 5 本
      - 検査 TST-1722 `plugins/auth/test/smtp.test.ts` `the sign-in email is delivered as multipart/alternative over the full SMTP conversation`
      - 検査 TST-1723 `plugins/auth/test/smtp.test.ts` `a CRLF in the subject cannot add a header and a non-ASCII subject is RFC 2047 encoded`
      - 検査 TST-1724 `plugins/auth/test/smtp.test.ts` `a rejected recipient and rejected credentials both surface as errors`
      - 検査 TST-1725 `plugins/auth/test/smtp.test.ts` `STARTTLS mode refuses a server that does not advertise STARTTLS before sending credentials`
      - 検査 TST-1726 `plugins/auth/test/smtp.test.ts`
  - **REQ-244 portal は IdP の id_token を、JWKS の鍵・nonce・受け手（azp）で確かめる**（上流）
    - PRM-488 ポータルの id_token の確認は、JWKS の取得が供する鍵で署名され、設定された issuer、audience client-1、nonce N を持つ EdDSA のトークンを受け入れて、その subject を返し、azp が client-1 である 2 つの audience のトークンを受け入れる。azp のない、または azp が other-client の 2 つの audience のトークン、azp が other-client の 1 つの audience のトークン（認可された当事者）、同じ有効なトークンを誤った nonce で確かめたものは断る（上流）—— 変異 3 本
      - 検査 TST-1860 `plugins/portal/test/oidc.test.ts` `verifyIdToken requires a valid signature, issuer, audience, subject, nonce, and timestamps`
  - **REQ-283 管理者のサインインのリンクは、管理者だけを入れ、1 回しか使えず、ほかのサイトからは送れない**（上流）
    - PRM-629 管理画面の whoami が管理者とする admin@example.test の、新しく封印した管理者サインインのリンクでの POST /auth/admin-login は、portal_session cookie つきで /settings/history への 303 を返し、同じリンクをもう 1 度 POST すると cookie なしで 400 を返し、その後に新しく封印した admin@example.test の 2 つ目のリンクは 303 を返す。whoami が管理者でないとする member@example.test のリンクは、set-cookie も claim の求めもなしで 403 を返し、whoami が 500 を返すメールのリンクは、set-cookie なしで 503 を返し、管理者のリンクを Origin https://attacker.test で POST すると、error forbidden で set-cookie なしの 403 を返す（AMATE）—— 変異 5 本
      - 検査 TST-2072 `plugins/portal/test/admin-login-route.test.ts` `an admin's link signs in to /settings/history once, is refused when posted again, and a new link signs in again`
      - 検査 TST-2073 `plugins/portal/test/admin-login-route.test.ts` `a valid link for someone who is not an admin is refused before the link is claimed`
      - 検査 TST-2074 `plugins/portal/test/admin-login-route.test.ts` `a failed admin check answers 503 without a session`
      - 検査 TST-2075 `plugins/portal/test/admin-login-route.test.ts` `an admin's link posted from another origin is refused`
      - 検査 TST-2076 `plugins/portal/test/admin-login-route.test.ts`
    - PRM-1577 `qm admin-login` が、設定にある管理者のために作るサインインのリンクについて、portal の確かめは、作ったばかりのリンクを通す。リンクに書いた期限が来たとき、別の session の秘密のとき、別の portal の住所のときは断る。合言葉はリンクの # の後ろに入り、? の後ろには入らない。同じ人のための 2 つのリンクは、違う番号を持つ（上流）—— 変異 2 本
      - 検査 TST-3947 `cli/test/admin-login.test.ts` `CLI-issued links satisfy the portal contract and expire after five minutes`
    - PRM-1578 `qm admin-login` は、ADMIN_GRANTS が org_admin を与えたメールの住所にだけリンクを作る。いくつも書いてあるときは、--email で 1 人を選ぶまで断る。選ぶときの大文字と前後の空白は気にしない。session の秘密が、空・空白だけ・仮の値・短すぎる物なら断り、公開の住所が、HTTPS でない物か、利用者名・道・? の後ろを持つ物なら断る。127.0.0.1 なら HTTP も受け入れる（上流）—— 変異 4 本
      - 検査 TST-3948 `cli/test/admin-login.test.ts` `CLI only selects configured administrator emails and requires a choice when ambiguous`
      - 検査 TST-3949 `cli/test/admin-login.test.ts` `CLI refuses invalid signing keys and unsafe public URLs`
    - PRM-1579 `qm admin-login` は、配備の設定の file と .env から、秘密と管理者を設定が付けた名で読んで動き、環境変数だけでも動く。設定の file で動かしたとき、標準出力に session の秘密は入らない。管理者でないメールの住所、知らない指定、余分な引数は、どれも失敗になり、標準出力には何も出さない（上流）—— 変異 3 本
      - 検査 TST-3950 `cli/test/admin-login.test.ts` `the command uses deployment config and local secrets without contacting a provider`
      - 検査 TST-3951 `cli/test/admin-login.test.ts` `the command runs inside a deployment using environment variables alone`
  - **REQ-285 Slack の名簿の押し込みは、型の正しい人だけを受け、人の id と名前と型と https の画像だけを残す**（上流）
    - PRM-633 members・channels・groupMembers のない、または型が robot のメンバーを持つ、ソース署名つきの POST /v1/directory は、error bad_request で 400 を返し、メンバーを保存しない。avatarUrl http://x.test/a.png、isBot true、extra 1 も運ぶ、名前が Ann で型が internal のメンバー U1 を持つものは、{ok: true, members: 1} で 200 を返し、principalId U1、displayName Ann、type internal のメンバーをちょうど 1 つ保存する（AMATE）—— 変異 3 本
      - 検査 TST-2082 `test/source-routes-fake-app.test.ts` `refuses a push with no members, channels or groupMembers`
      - 検査 TST-2083 `test/source-routes-fake-app.test.ts` `refuses a push whose member type is not a principal type`
      - 検査 TST-2084 `test/source-routes-fake-app.test.ts` `stores the id, name, type and bot mark of a member whose avatar is not https, and nothing else`
      - 検査 TST-2089 `test/source-routes-fake-app.test.ts`
  - **REQ-334 画面からの記憶の消去・新しい会話・OAuth の接続の始め・費用の読みは、サインインした本人の名前でだけ動き、断られた消去と会話はほかの人の記憶と会話を変えない**（上流）
    - PRM-776 principalId U2 と U2 の事実の id を名指す DELETE /v1/memory は、ポータルの身元がなければ 401 を、U1 のポータルの身元には 403 を返し、U2 のノートはその事実をなお持つ（AMATE、retired）—— 変異 0 本
    - PRM-777 personal:U2 の principalId U2 の POST /v1/sessions は、ポータルの身元がなければ 401 を、U1 のポータルの身元には 403 を返して personal:U2 に会話を開かず、U2 自身のポータルの身元はそこに 1 つ開いて 201 を返す（AMATE、retired）—— 変異 0 本
    - PRM-778 GET /v1/connectors/oauth/google/start は、ポータルの身元がない principalId U1 に 401 を、principalId U2 についての U1 のポータルの身元に 403 を返し、principalId U1 についての U1 のポータルの身元には 401 も 403 も返さない（AMATE、retired）—— 変異 0 本
    - PRM-779 GET /v1/spend は、ポータルの身元がない principalId U1 に 401 を、principalId U2 についての U1 のポータルの身元に 403 を返し、principalId U1 についての U1 のポータルの身元には 401 も 403 も返さない（AMATE、retired）—— 変異 0 本
    - PRM-954 origin https://qm.test の U1 のブラウザのセッションを通して、POST /api/connectors/google/start は、redirect_uri が https://qm.test/v1/connectors/oauth/google/callback の同意 URL つきで principalId U1 を名指して 200 を返し、その state つきのコールバックは、returnTo /s/chat?layout=single には /s/chat?layout=single&connector=google&status=connected へ、https://evil.example/keychain、//evil.example/keychain、/.//evil.example/keychain、/a/..//evil.example、/\evil.example には /keychain?connector=google&status=connected へリダイレクトする。本文に principalId U2 を持つ同じ開始は 403 を返す（AMATE）—— 変異 3 本
      - 検査 TST-2604 `test/oauth-routes.test.ts` `a signed-in browser starts OAuth for itself with this server's callback and an on-origin return page`
      - 検査 TST-2605 `test/oauth-routes.test.ts`
    - PRM-1021 portal-identity-gate の試験が requireSignedPortalIdentity: true を渡して立てる 2 つの server は、その試験が送る次の求めに、次のとおり答える。x-portal-identity の無い求めでは、principalId U2 と scopeId personal:U2 を本文に持つ POST /v1/sessions、GET /v1/connectors/oauth/google/start?principalId=U1、GET /v1/spend?principalId=U1、GET /v1/directory/channels?q=gen&principalId=U1、id a1 と principalId U1 を本文に持つ POST /v1/suggested-activities/dismiss、principalId U2 とその試験が personal:U2 に入れた事実の id を本文に持つ DELETE /v1/memory に、401 を返す。U1 の x-portal-identity を付けた求めでは、同じ本文の POST /v1/sessions と DELETE /v1/memory、GET /v1/connectors/oauth/google/start?principalId=U2、GET /v1/spend?principalId=U2、GET /v1/directory/channels?q=gen&principalId=U2、principalId の無い GET /v1/directory/channels?q=gen、id a1 と principalId U2 を本文に持つ POST /v1/suggested-activities/dismiss に、403 を返す。POST /v1/sessions への 401 と 403 の後、personal:U2 の範囲の会話の数は、その前と同じである。DELETE /v1/memory への 401 と 403 の後、U2 の x-portal-identity を付けた GET /v1/memory?principalId=U2 が返す事実は、text が Bob keeps a private fact の 1 件だけである。U2 の x-portal-identity を付けた同じ本文の POST /v1/sessions には 201 を返し、personal:U2 の範囲の会話の数は 1 つ増える。U1 の x-portal-identity を付けた GET /v1/connectors/oauth/google/start?principalId=U1 と GET /v1/spend?principalId=U1 には 401 も 403 も返さず、GET /v1/directory/channels?q=gen&principalId=U1 には、401 も、本文に portal identity does not match the requested actor を含む 403 も返さない。alice の署名された行為者のもとでの POST /v1/suggested-activities/dismiss の route は、principalId bob を名指す本文に 403 forbidden を返して何も却下せず、alice を名指す本文には 200 を返して alice のために s1 を却下する。personal-model-account の試験が requireSignedPortalIdentity: true を渡して立てる server は、alice@default-org の x-portal-identity を付け、principalId bob@default-org を本文で名指す、署名された POST /v1/user-model-auth/api-key、POST /v1/user-model-auth/disconnect、POST /v1/user-model-auth/chatgpt/poll、POST /v1/user-model-auth/claude/start、POST /v1/user-model-auth/claude/complete に、403 を返す（AMATE）—— 変異 22 本
      - 検査 TST-810 `test/portal-identity-gate.test.ts` `per-user reads bind their caller-named identity field to the portal actor`
      - 検査 TST-2293 `test/portal-identity-gate.test.ts` `deleting memory, starting a web conversation and starting an OAuth link bind their named principal to the portal actor`
      - 検査 TST-2295 `test/portal-identity-gate.test.ts`
      - 検査 TST-2322 `test/personal-model-account.test.ts` `each personal AI connection route refuses a body naming someone other than the signed-in person`
      - 検査 TST-2406 `test/suggested-activities-route.test.ts` `a signed actor cannot dismiss another principal's suggestion`
      - 検査 TST-2602 `test/portal-identity-gate.test.ts` `binds the caller-named principalId of every person-scoped route to the portal actor`
  - **REQ-350 画面からの書きはサインインした本人として動き、おすすめを消すのは本人の分だけ、送信済みのメールからの会話は本人の受信箱のループが on のときだけ開く**（上流）
    - PRM-848 送信済みの Outlook のメールについての info@example.co.jp の POST /v1/loops/inbox/sent-chat route は、personal:info@example.co.jp の inbox_loops が切れているあいだ 403 feature_disabled を返して受信箱のループを残さず、personal:info@example.co.jp の inbox_loops が入ると、同じ呼び出しは項目つきで 200 を返す（AMATE）—— 変異 5 本
      - 検査 TST-2404 `test/outlook-sent-chat.test.ts` `a chat on sent mail is refused while the person's inbox loops are off, and opens no inbox loop`
      - 検査 TST-2405 `test/outlook-sent-chat.test.ts`
    - PRM-849 alice の署名された行為者のもとでの POST /v1/suggested-activities/dismiss route は、principalId bob を名指す本文に 403 forbidden を返して何も却下せず、alice を名指す本文には 200 を返して alice のために s1 を却下する（AMATE、retired）—— 変異 0 本
  - **REQ-396 名簿からチームとおすすめの相手を引く（会話に人を加える・Bot のチームを選ぶとき）**（上流）
    - 面: `route:GET /v1/directory/teams`、`route:GET /v1/directory/suggested`
    - PRM-1267 組織で team_scopes を入れ、チーム Ops（id ops）に bob・nols・former を加えて former を止めた配備（試験の配備）で、GET /v1/directory/teams は、alice に 200 と、id ops・scopeId team:ops・name Ops・memberCount 3 の Ops を返す。member=1 を付けると、Ops にいない alice にはチームを 1 つも返さず、bob には Ops を返す（AMATE）—— 変異 4 本
      - 検査 TST-2329 `test/personas.test.ts`
      - 検査 TST-3311 `test/personas.test.ts` `POST /v1/personas creates access + private Slack channel + team invites + pin atomically, and directory lists teams`
    - PRM-1268 名簿に owner・member・outsider を社内の人、helper を Bot、guest をゲストとして載せた配備（試験の配備）で、suggestedPeople（GET /v1/directory/suggested の裏）は、owner が会話を共有する前は owner に member、outsider の順で返す。owner が 1 つの会話を member と outsider に、もう 1 つを outsider に共有した後は、owner に outsider、member の順で、member には outsider、owner の順で返す（AMATE）—— 変異 2 本
      - 検査 TST-3207 `test/shared-chat.test.ts`
      - 検査 TST-3312 `test/shared-chat.test.ts` `people suggested for a mention are those the person shares the most chats with, then the rest of the directory`
    - PRM-1658 team_scopes がオンのとき、チームの人数はメンバーと管理者を合わせて数える。チームから外した人は、もうチームにいることにならず、人数にも入らない。メールの大文字と小文字が違っても、チームにいる人は見つかる。会話については、そこにいる人が入っているチームを、そのうちのだれがチームにいるかと、チームがその部屋に決めてあるかを付けて受け取る（上流）—— 変異 5 本
      - 検査 TST-4082 `test/postgres-teams.test.ts` `pg teams: members are rows, edited one at a time, looked up by person`
    - PRM-1659 チームを消すと、だれが入っていたかと、どの部屋に決めてあったかの記録も一緒に消え、一覧にも会話にも出なくなる（上流）—— 変異 1 本
      - 検査 TST-4083 `test/postgres-teams.test.ts` `pg teams: removing a team removes its members and rooms`
    - PRM-1660 team_scopes がオフのあいだ、本体はチームを一覧に出さず、会話にもチームを渡さず、だれもチームにいないと答え、チームのメンバーも名前も返さない。前に保存したチームは、データベースに残る（上流）—— 変異 5 本
      - 検査 TST-4084 `test/postgres-teams.test.ts` `pg teams: the feature flag gates every read`
    - PRM-1737 共有が open でない場でチームが回に効くのは、その回の本人がチームにいて、会話にいる人の全員がチームの人のとき（本人だけの DM もそう）か、その部屋にチームが設定されているとき。チームを設定した部屋では、チームにいない人が加わっても、チームの人の回には効き続け、チームにいない人の回には効かない（上流）—— 変異 4 本
      - 検査 TST-4193 `test/teams.test.ts` `isolated: a member's own DM gets the team`
      - 検査 TST-4194 `test/teams.test.ts` `isolated: a room qualifies only while everyone present is on the team`
      - 検査 TST-4195 `test/teams.test.ts` `isolated: configured rooms keep the team for members when a non-member joins`
    - PRM-1738 共有が open の場では、チームにいない人もいる部屋でも、チームの人の回にはチームが効き、いない人の回には効かない。open でも分けておくと決めたチームは、open でなくても効く場でだけ効く（上流）—— 変異 3 本
      - 検査 TST-4196 `test/teams.test.ts` `open: available wherever a member speaks unless the team opts out`
    - PRM-1739 1 つの回に 2 つ以上のチームが効くときは、全部が効き、同じ名の物を 2 つのチームが出しているときのための覚え書きが AI に渡る。そのうちちょうど 1 つが部屋に設定されていれば、覚え書きはそのチームの名を挙げて、それを使えと書く。1 つも設定されていなければ、どのチームのものを使うか尋ねよと書く（上流）—— 変異 4 本
      - 検査 TST-4197 `test/teams.test.ts` `multiple teams all apply; the note names the configured room's team or asks`
    - PRM-1740 チームが効く回では、本体は、会話にいる人のうちチームの人にだけ、そのチームの人という印を付け、回の本人がもともと持っていたチームの印は残す。ほかの人には付けない。効くチームが無い回は、そのまま変えない。外の人との仕事用に設定した Slack のワークスペースから来た回も同じ（上流）—— 変異 4 本
      - 検査 TST-4198 `test/teams.test.ts` `scopeTeamsToTurn stamps teams only onto members and keeps their existing team ids`
      - 検査 TST-4199 `test/teams.test.ts` `scopeTeamsToTurn leaves the turn untouched when no team applies or the turn is external`
    - PRM-1741 チームの人は、チームのものを読み書きできる。チームにいない人は読めない（上流）—— 変異 2 本
      - 検査 TST-4200 `test/teams.test.ts` `team scope read and write follow team membership`
  - **REQ-415 名簿の押し込みが運んだ Slack のワークスペースの住所とアプリのアイコンを読み返す**（AMATE）
    - PRM-1226 組織を 1 つに決め、署名の無い source の求めを通す配備で、GET /v1/directory/meta は、名簿の押し込みがまだそれを運んでいないうちは、200 と workspaceUrl null・appIconUrl null を返す。末尾に / のある、https でパスの無いワークスペースの住所とアプリのアイコンの住所を運ぶ名簿の押し込み（POST /v1/directory）の後は、末尾の / を除いたそのワークスペースの住所と、そのアイコンの住所を返す（AMATE）—— 変異 3 本
      - 検査 TST-3256 `test/web-contexts.test.ts` `directory push stores the workspace URL and app icon; /v1/directory/meta serves them`
      - 検査 TST-3257 `test/web-contexts.test.ts`
  - **REQ-416 サインインから正規の主体と名前を引き、portal が本人の名前を残す**（AMATE）
    - PRM-1227 組織を 1 つに決めた配備で、core の source の鍵で署名した GET /v1/principals/:id/canonical は、200 と、渡した id を principalId に返す。主体につないだサインインには、つないだ先の主体を canonicalId に返し、そのつなぎ先のメールの主体には、そのメール自身を canonicalId に返す（AMATE）—— 変異 2 本
      - 検査 TST-3258 `test/principal-links.test.ts` `surfaces resolve a sign-in to its canonical principal`
      - 検査 TST-3259 `test/principal-links.test.ts`
    - PRM-1228 組織を 1 つに決めていない、portal の身元の鍵を持ち署名の無い source の求めを通す配備で、GET /v1/principals/:id/canonical は、portal の身元も能力の札も無い求めには 401 を返し、その人を名簿に持つ組織の、その人の portal の身元つきの求めには 200 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3127 `test/tenant-sign-in.test.ts`
      - 検査 TST-3260 `test/tenant-sign-in.test.ts` `on a shared host the directory, not the install allowlist, permits email sign-in, and canonical lookups bind the session's tenant`
    - PRM-1229 組織を 1 つに決めていない、署名した portal の身元を求め、署名の無い source の求めを通す配備で、POST /v1/principals/profile は、内の人である portal の身元の人と違う人を principalId に名指す本文に 403 を返し、principalId が portal の身元の人自身で displayName が空の本文に 400 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3127 `test/tenant-sign-in.test.ts`
      - 検査 TST-3261 `test/tenant-sign-in.test.ts` `the portal stores a signed-in person's name in their own tenant, and the canonical lookup returns it`
    - PRM-1230 組織を 1 つに決めていない、署名した portal の身元を求め、署名の無い source の求めを通す配備で、principalId が内の人である portal の身元の人自身で、まだ名前を記録していない人への POST /v1/principals/profile は、200 と ok true・changed true を返す。その後のその id の GET /v1/principals/:id/canonical は、送った名前の前後の空白を除き、続く空白を 1 つにしたものを displayName に返す（AMATE）—— 変異 4 本
      - 検査 TST-3127 `test/tenant-sign-in.test.ts`
      - 検査 TST-3261 `test/tenant-sign-in.test.ts` `the portal stores a signed-in person's name in their own tenant, and the canonical lookup returns it`
    - PRM-1570 portal は、サインインした人が誰かを core に尋ね、その答えを 1 分のあいだ尋ね直さずに使う。その後は、使う前に core に尋ね直す。core が答えられないあいだは、最後の答えを、古い物という印を付けて、core が最後に確かめてから 5 分まで使い、使える答えが無ければ、誰か分からないと返す。core がその人をもう受け入れないと答えたら、前の答えの代わりに、すぐにそう返す。1 分を過ぎた後に同じ人の求めが同時に来ても、core には 1 回だけ尋ねる（上流）—— 変異 6 本
      - 検査 TST-3930 `plugins/portal/test/canonical.test.ts` `a failed lookup with no earlier answer reports the identity as unavailable`
      - 検査 TST-3931 `plugins/portal/test/canonical.test.ts` `an expired answer is refreshed before use, and the last one is reused only when core cannot answer`
      - 検査 TST-3932 `plugins/portal/test/canonical.test.ts` `an expired answer that core now rejects signs the person out at once`
      - 検査 TST-3933 `plugins/portal/test/canonical.test.ts` `a last known answer stops being reused five minutes after core last confirmed it`
      - 検査 TST-3934 `plugins/portal/test/canonical.test.ts` `concurrent stale reads share one background lookup`
    - PRM-1571 同じ人が 2 つのテナントにサインインしているとき、portal は、その人が誰かをテナントごとに別々に core に尋ね、片方のテナントの答えをもう片方で使わない（上流）—— 変異 1 本
      - 検査 TST-3935 `plugins/portal/test/canonical.test.ts` `the same person signed in to two tenants resolves separately in each`
  - **REQ-417 会話に出る人・チーム・チャンネルの名札を読む。外の人のいる部屋からのエージェントの読みは断る**（AMATE）
    - PRM-1231 GET /v1/scope-labels は、外の人（guest）がメンバーにいる非公開のチャンネルを会話とするエージェントの能力の求めには、403 と internal_audience_required を返す（AMATE）—— 変異 1 本
      - 検査 TST-1920 `test/app-connector-lending.test.ts`
      - 検査 TST-3262 `test/app-connector-lending.test.ts` `a guest in the room blocks a public-link change before it is stored`
  - **REQ-418 Mac 版の入れ口のリンクが名指す会社の組織を、そのワークスペースに入っている人と、そこに居る人のメールで来た人にだけ、そのワークスペースとして答える**（上流）
    - PRM-1331 GET /v1/auth/broker/org-tenant は、設定した issuer の下の会社の外の組織について、その組織のワークスペースの tenant を、そこに入っている人にだけ返し、同じ組織を問うほかの人・別の issuer の同じ組織・知らない組織には、200 で tenant null を返す（AMATE）—— 変異 1 本
      - 検査 TST-3132 `test/trusted-self-serve.test.ts`
      - 検査 TST-3412 `test/trusted-self-serve.test.ts` `a company's workspace is found for its members and for no one else`
    - PRM-1332 GET /v1/auth/broker/org-tenant は、まだ入っていない人にも、渡したメールが大文字小文字を区別せずにそのワークスペースに居る人のメールに当たるときは、その組織の tenant を返す（AMATE）—— 変異 1 本
      - 検査 TST-3132 `test/trusted-self-serve.test.ts`
      - 検査 TST-3412 `test/trusted-self-serve.test.ts` `a company's workspace is found for its members and for no one else`
    - PRM-1333 GET /v1/auth/broker/org-tenant は、issuer と org を名指して principal の無い署名つきの呼び出しに 400 を返す（AMATE）—— 変異 1 本
      - 検査 TST-3132 `test/trusted-self-serve.test.ts`
      - 検査 TST-3412 `test/trusted-self-serve.test.ts` `a company's workspace is found for its members and for no one else`
- **REQ-53 管理画面と組織の設定**（上流）
  - 区分: `src/admin`、`src/decisions`、`src/feature-flags.ts`
  - 面: `admin-view:customize`、`admin-view:governance`、`admin-view:onboarding`、`agent-api:GET /v1/admin/crons|apps|skills?scope=`、`plugin-route:portal POST /auth/impersonate`、`route:GET /v1/admin/resources`、`route:GET /v1/admin/security/flags`、`route:POST /v1/admin/grants`、`route:POST /v1/admin/impersonate`、`route:POST /v1/admin/users/:principalId/reset`、`route:PUT /v1/admin/users/:principalId/onboarding`、`route:GET /v1/admin/crons`、`route:GET /v1/admin/apps`、`route:GET /v1/admin/skills`
  - PRM-251 管理画面で人を管理者にするときと、管理者として招くときは、画面が先に管理者に良いかを尋ね、管理者が良いと答えたときだけ求めを送り（上流）—— 変異 1 本
    - 検査 TST-1027 `plugins/web-ui/test/admin/users-page.test.ts` `admin promotion and admin invitations require confirmation before making a request`
  - PRM-1168 組織の管理者が組織の範囲で GET /v1/admin/sessions/:id/items/:seq に、会話の記録が切り詰めて見せた道具の出力（試した 1,000,000 文字）の番号を渡すと、その出力を切り詰めずに返す（AMATE）—— 変異 1 本
    - 検査 TST-3169 `test/admin-observability.test.ts` `admin transcripts project oversized tool output`
    - 検査 TST-3177 `test/admin-observability.test.ts`
  - PRM-1169 POST /v1/admin/unlocks は、開発者の役を持たない owner（試した 1 人）には 403 と forbidden を返し、開発者にも、reason の無い求めと組織の範囲を指す求めには 400 と bad_request を返す（AMATE）—— 変異 3 本
    - 検査 TST-3171 `test/admin-developer-role.test.ts` `a developer reads one scope's sessions only for an hour after an audited unlock`
    - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
    - 検査 TST-4797 `test/admin-unlock-read-entrances.test.ts` `PRM-1169: POST /v1/admin/unlocks refuses an owner without the developer role, and a developer's request with no reason or naming the org scope`
  - PRM-1170 開発者の、動いている仕事に結びついたエージェントトークンを通した POST /v1/admin/unlocks には 202 と approval_required を返し、範囲は locked のまま。開発者が自分で reason と 1 人の範囲（試した personal:bob）を渡すと 200 を返し、その後はその範囲の会話の一覧と記録を開発者に 200 で返す。ほかの人の範囲（試した personal:carol）は locked のまま（AMATE）—— 変異 3 本
    - 検査 TST-3171 `test/admin-developer-role.test.ts` `a developer reads one scope's sessions only for an hour after an audited unlock`
    - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
    - 検査 TST-4798 `test/admin-unlock-read-entrances.test.ts` `PRM-1170: a developer's agent is answered approval_required and unlocks nothing, while the developer's own unlock opens that one scope only`
  - PRM-1171 POST /v1/admin/unlocks で開けたことは、渡した reason とともに監査の記録に残る。1 時間より前の解除の記録しか無い範囲は、開発者に locked を返す（AMATE）—— 変異 2 本
    - 検査 TST-3171 `test/admin-developer-role.test.ts` `a developer reads one scope's sessions only for an hour after an audited unlock`
    - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
    - 検査 TST-4799 `test/admin-unlock-read-entrances.test.ts` `PRM-1171: an unlock is left in the audit record with its reason, and one more than an hour old no longer opens the scope`
  - PRM-1172 組織の管理者が GET /v1/admin/files/read に保存した文書（試した text/plain と text/csv）の id を渡すと、その中身を content に入れて返す（AMATE）—— 変異 1 本
    - 検査 TST-3168 `test/admin-observability.test.ts` `an org admin sees conversations, transcripts, and files top-down`
    - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
    - 検査 TST-4800 `test/admin-unlock-read-entrances.test.ts` `PRM-1172: GET /v1/admin/files/read answers an org admin the content of a saved text/plain and text/csv document`
  - PRM-1173 GET /v1/admin/files/download は、組織の管理者に保存した文書（試した text/plain と text/csv）のバイトを 200 で返す。text/plain と image/png は inline で返して png には content-security-policy sandbox を付け、text/html と image/svg+xml は application/octet-stream の attachment で返す（AMATE）—— 変異 4 本
    - 検査 TST-3168 `test/admin-observability.test.ts` `an org admin sees conversations, transcripts, and files top-down`
    - 検査 TST-3177 `test/admin-observability.test.ts`
  - PRM-1174 組織の管理者の GET /v1/admin/files/read は file.read として監査の記録に残る。組織の管理者が GET /v1/admin/files/download で inline で返す型（試した text/plain と image/png）と attachment で返す型（試した text/html と image/svg+xml）を落とすと、file.view と file.download の両方が監査の記録に残る（AMATE）—— 変異 3 本
    - 検査 TST-3168 `test/admin-observability.test.ts` `an org admin sees conversations, transcripts, and files top-down`
    - 検査 TST-3177 `test/admin-observability.test.ts`
  - PRM-1175 GET /v1/admin/crons/:id は、組織の管理者に、指した範囲（試した personal:U1）の定期実行を一覧と同じ行で返す。その定期実行の入っていない範囲（試した personal:OTHER）を指した求めと無い id には 404 を返し、管理者でない人（試した 1 人）には 403 を返す（AMATE）—— 変異 4 本
    - 検査 TST-993 `test/admin-artifact-pages.test.ts` `per-kind artifact reads are scope-filtered, authz-gated, and audited`
    - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
    - 検査 TST-4801 `test/admin-unlock-read-entrances.test.ts` `PRM-1175: GET /v1/admin/crons/:id answers an org admin the list's row, 404 for another scope or an unknown id, and 403 to a person who is not an admin`
  - PRM-1451 組織の、定期実行・子の AI・代わりのモデルの動かし方（モデル・考える深さ・速いモード）は、それぞれ PUT したとおりに読め、inherit か空の PUT でその 1 つが消える。個人の範囲・知らないモデル・知らない深さ・速いモードの無いモデルでの速いモードには 400 を返す（AMATE）—— 変異 6 本
    - 検査 TST-387 `test/admin-resources.test.ts`
    - 検査 TST-1981 `test/admin-resources.test.ts` `org purpose runtimes round-trip, validate, and clear independently`
  - PRM-1453 組織の受け取りの印の絵文字は、消すまで、入れたとおりに読める。入っている間、Slack の bot はその中からだけ選び、入っていなければ、AMATE が選んだ絵文字と既定の絵文字が候補に入る（上流）—— 変異 4 本
    - 検査 TST-3564 `test/slack-ack-emoji.test.ts` `config store: ack emoji set/get/clear roundtrip, durable read included`
    - 検査 TST-3565 `test/slack-ack-emoji.test.ts` `ackPickCandidates: a live org override fully replaces the stock candidate set`
    - 検査 TST-3566 `test/slack-ack-emoji.test.ts` `ackPickCandidates: without an override the curated + default sets remain`
  - PRM-1454 GET /v1/runtime-config は、アプリを直す会話のモデルとして、管理者が別のものを PUT するまで gpt-6.1-sol-ultrafast を返し、入っている間は管理者のモデルと深さを、inherit の後はまた既定を返す。そのモデルを出していない配備では、アプリを直す会話のモデルを返さず、モデルの名前と理由を記録に出す（上流）—— 変異 5 本
    - 検査 TST-3567 `test/app-edit-runtime.test.ts` `app edit chats default to Sol Ultrafast, the org setting replaces it, and clearing it restores the default`
    - 検査 TST-3568 `test/app-edit-runtime.test.ts` `a deployment that does not offer Sol Ultrafast falls back to the conversation runtime and logs why`
  - PRM-1455 GET /me は、組織の活動の種（はじめの提案）が入るまで welcome を返さず、入ると種を welcome に入れて返し、消すとまた返さなくなる。個人の範囲への書き込みと、絵文字の無い活動を含む書き込みは断り、後のほうはどの項目かを挙げる（AMATE）—— 変異 4 本
    - 検査 TST-2336 `test/web-me.test.ts`
    - 検査 TST-3569 `test/web-me.test.ts` `/me carries the activity seeds set on the organization, and a rejected write names the entry`
  - PRM-1456 組織の compaction-keep-percent と history-budget-tokens は、PUT した値（試したのは 25 と 60000）がそのまま読め、空の PUT で null になる。チャンネルの範囲と、範囲の外の値（割合は 0・70・2.5・abc、トークンは 0・-5・20000.5・abc）には 400 を返す（上流）—— 変異 7 本
    - 検査 TST-3570 `test/admin-observability.test.ts` `round-trips, validates, and is org-scoped`
  - PRM-1667 管理画面が、信頼した提供元でサインインする人の名前を引くとき、その画面の人の一覧にサインインの id そのものが無ければ、サインインに結びついた id やメールについて一覧にある名前を使い、どれにも名前が無ければ、結びついたメールを使う。何も結びついていなければ、名前は見つからない（上流、retired）—— 変異 0 本
  - PRM-1671 管理画面の会話の一覧と監査の記録の一覧は、1 より大きく整数でない limit にも 200 を返し、会話の一覧は小数点から後ろを捨てて使う。会話の一覧は、形の違う cursor にも 200 を返す（上流）—— 変異 3 本
    - 検査 TST-4098 `test/admin-paging-params.test.ts` `admin list endpoints accept fractional limit values`
  - PRM-1782 回の結果には、管理画面の履歴でその会話を開くリンクが付く。Web の画面の住所が本体に設定されていなければ、リンクは付かない（上流）—— 変異 3 本
    - 検査 TST-4246 `test/refused-session-uuid.test.ts` `getRun resolves the threadRef to the real UUID and builds the admin link from chatWebUrl`
    - 検査 TST-4248 `test/refused-session-uuid.test.ts` `getRun omits the admin link when no chat web URL is configured`
    - 検査 TST-4281 `test/refusal-admin-link-integration.test.ts` `a failed turn surfaces a refusal whose admin link points at the real session UUID`
  - PRM-1878 本体が管理画面のために控えておく、最近の動きの数は、その組織の範囲の物が出て、別の組織の物は出ない（上流）—— 変異 1 本
    - 検査 TST-4389 `test/tenant-caches.test.ts` `admin scope activity counts are kept per tenant`
  - **REQ-151 範囲の設定（人・チャンネル・プロジェクト・組織ごとの SOUL・見出しのピン・モデルの既定・AI が自分から話す決まり・機能の旗）**（上流）
    - 面: `route:GET /v1/admin/scopes`、`route:GET /v1/admin/scopes/:scope`、`route:PUT /v1/admin/scopes/:scope/:resource`、`route:PUT /v1/runtime-config`、`tool-action:guidance.edit`、`tool-action:guidance.read`、`tool-action:guidance.replace`、`tool:guidance`
    - PRM-271 機能の旗は、入れていない範囲では切れていて、入れたチャンネルか人の範囲だけで入り、切ると切れ、組織の範囲で入れると、どの範囲でも入り、廃止した旗の記録が保存先に残っていても、設定できる旗の一覧には出ない（上流）—— 変異 1 本
      - 検査 TST-1114 `test/feature-flags.test.ts` `feature flags map each feature to enabled scopes`
      - 検査 TST-1115 `test/feature-flags.test.ts` `the org scope enables a feature everywhere`
      - 検査 TST-1118 `test/feature-flags.test.ts` `retired feature records are not offered as configurable flags`
    - PRM-587 実行時の道具の get は、アプリが能力の範囲を認めないとき、forbidden を返す（AMATE）—— 変異 1 本
      - 検査 TST-2009 `test/runtime-tool.test.ts` `runtime changes reject revoked access, bots, turns without a person's authority and foreign personal scopes`
      - 検査 TST-2016 `test/runtime-tool.test.ts`
    - PRM-588 持ち主の人の権限のない cron の起動からの、範囲 lifetime つきの実行時の道具の set は、authority_required を返し、その範囲の保存された選択は空のままである（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2010 `test/runtime-tool.test.ts` `cron fires change their task runtime only with their owner's authority`
      - 検査 TST-2016 `test/runtime-tool.test.ts`
    - PRM-1109 チャンネルの常の指示（SOUL）を書くには、そのチャンネルを管理できるメンバーである必要がある。だれでも入れるチャンネルのメンバーは soul_update_denied で断られ、同じメンバーも、チャンネルがプライベートで自分が名簿に載っていれば書ける（AMATE）—— 変異 1 本
      - 検査 TST-2015 `test/control-service.test.ts`
      - 検査 TST-3099 `test/control-service.test.ts` `soul write in a channel scope needs a member who manages it, so a public channel is refused`
    - PRM-1200 portal の署名した身元を求める配備で、GET /v1/soul は、AI の印を持たない求めのうち、身元の無い求めに 401 を返し、alice が自分の名で bob の個人の範囲を読む求めと、チャンネル C に入っていない bob が C の範囲を読む求めに 403 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3211 `test/soul-read-membership.test.ts` `source-authenticated SOUL reads require the portal-verified principal to belong to the scope`
      - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
      - 検査 TST-4802 `test/admin-unlock-read-entrances.test.ts` `PRM-1200: GET /v1/soul answers 401 without a portal identity, and 403 to a person reading a scope they do not belong to`
    - PRM-1201 その配備で、GET /v1/soul は、AI の印を持たない求めのうち、bob が自分の個人の範囲を読む求めと、チャンネル C に入っている alice が C を読む求めに、200 とその範囲の SOUL を返し、alice が組織の範囲を読む求めに 200 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3211 `test/soul-read-membership.test.ts` `source-authenticated SOUL reads require the portal-verified principal to belong to the scope`
      - 検査 TST-4796 `test/admin-unlock-read-entrances.test.ts`
      - 検査 TST-4803 `test/admin-unlock-read-entrances.test.ts` `PRM-1201: GET /v1/soul answers 200 with the scope's SOUL to its owner and its members, and the org scope to a teammate`
    - PRM-1366 移行 0064 は、古い SOUL の版をすべて SOUL の行の中の履歴へ移す。並びは新しい順で、同じ版は重ならず、両方にある版は行の側を残す。2 回目に走らせても何も変わらない。（上流）—— 変異 0 本
      - 検査 TST-3439 `test/fold-soul-history-migration.test.ts` `0049 folds old soul_history rows and the current revision into each SOUL row's embedded history`
    - PRM-1382 guidance の道具の edit は、チャンネルと会話のどちらの指示でも、名指した 1 か所だけを書き換える。その文が無いときと 2 か所以上あるときは断り、指示は元のまま残す（上流）—— 変異 2 本
      - 検査 TST-3466 `test/agent-tools-control.test.ts` `guidance edit swaps one exact passage in either scope and refuses ambiguous or missing matches`
    - PRM-1447 管理者が組織の SOUL を PUT すると 200 が返り、範囲を読むと、新しい文、1 つ進んだ版の番号、文と書いた人の載った履歴が返る。古い版をもとにした PUT には 409 を返す（AMATE）—— 変異 2 本
      - 検査 TST-387 `test/admin-resources.test.ts`
      - 検査 TST-3558 `test/admin-resources.test.ts` `a generic resource round-trips through the registry dispatch + read loop`
    - PRM-1448 チャンネルには、管理者が決めるまで、自分の既定のモデルが無い。知っているモデルを base-model に PUT すると、そのチャンネルの値として読め、空のモデルで消え、知らないモデルには 400 を返す（AMATE）—— 変異 4 本
      - 検査 TST-387 `test/admin-resources.test.ts`
      - 検査 TST-3559 `test/admin-resources.test.ts` `base-model is a sparse per-scope override: a channel pins its own model, empty clears back to inherit`
    - PRM-1449 チャンネルの見張りの方針は、管理者が PUT するまで空である。PUT した指示と、きっかけにする bot は、そのまま読める。組織の範囲への PUT と、bot を ID でなく名前で書いた PUT には 400、古い写しをもとにした PUT には 409 を返し、方針を変えない（AMATE）—— 変異 5 本
      - 検査 TST-387 `test/admin-resources.test.ts`
      - 検査 TST-3560 `test/admin-resources.test.ts` `ambient-policy edits a channel's standing order and trigger bots through the registry`
    - PRM-1452 組織の、人の回を速いモードで回す設定は、入れるまで切れていて、入れると、同じ保存先を読む別の core でも入っている。入っているとき、人の回は、自分で選んでいない場合だけ速いモードになり、人が始めていない回は速いモードにならない（上流）—— 変異 5 本
      - 検査 TST-3562 `test/interactive-fast-mode.test.ts` `interactive fast mode defaults off and persists across instances`
      - 検査 TST-3563 `test/interactive-fast-mode.test.ts` `the org default reaches only human turns that expressed no preference`
    - PRM-1669 AI の回からの PUT /v1/runtime-config は、その回が人の権限を運んでいないと、403 authority_required で断る。グループでの回が、そのグループにいる人の権限を運び、そこで選べるモデルを求めたときは、グループ全体のモデルが変わり、求めが考える深さも速いモードも書いていなければ、深さは auto、速いモードはオフになる（上流）—— 変異 4 本
      - 検査 TST-4095 `test/runtime-config-person-authority.test.ts` `runtime-config accepts a capability carrying a person's authority`
      - 検査 TST-4096 `test/runtime-config-person-authority.test.ts` `runtime-config refuses a capability without a person's authority`
    - PRM-1806 本人だけの会話では、AI に本人の常の指示が渡り、チャンネルではそのチャンネルの指示が渡る。本人の指示は、チャンネルでは AI に渡らない（上流）—— 変異 2 本
      - 検査 TST-4292 `test/resolution.test.ts` `DM writes to personal and reads org`
      - 検査 TST-4293 `test/resolution.test.ts` `channel sees ONLY org + that channel — never personal (spec §9)`
      - 検査 TST-4294 `test/resolution.test.ts` `resolution.systemPrompt is the org/scope policy layer only — protocol guidance moved to the orchestrator`
    - PRM-1807 組織の指示は、会話の指示より前に置かれ、会話の指示には、組織の指示が優先すると書かれる。両方が同じ文なら AI には 1 度だけ渡り、空の指示は何も足さない（上流）—— 変異 4 本
      - 検査 TST-4295 `test/resolution.test.ts` `SOUL composition keeps organization precedence without duplicating identical policy`
    - PRM-1812 ほかの本体が書いた常の指示と、外の相手先の決まりは、起動し直さなくても、次に始まる回から効く（上流）—— 変異 2 本
      - 検査 TST-4302 `test/resolution.test.ts` `resolution refreshes security config written by another instance`
    - PRM-1876 1 つの組織が決めた、組織全体の AI への指示（SOUL）と組織の名前は、別の組織では使われない（上流）—— 変異 2 本
      - 検査 TST-4387 `test/tenant-caches.test.ts` `configuration, souls and branding are cached per tenant`
  - **REQ-213 組織の見た目（色・マーク・AI の名前・組織の名前）は、管理画面で保存した欄があればそれを使い、無い欄は env の ORG_BRAND_* を使う（欄ごと）**（上流）
    - PRM-448 組織の強調色・印・アシスタント名・組織名は、欄ごとに、保存したブランドにその欄があればそこから、なければ ORG_BRAND_ACCENT、ORG_BRAND_MARK、ORG_BRAND_SELF_LABEL、ORG_BRAND_ORG_NAME から取られ、保存した欄と設定した環境値のどの組み合わせでもそうである（AMATE）—— 変異 17 本
      - 検査 TST-1718 `deploy/layers/amate/test/setting-branding-overlap.test.ts` `the organization's accent, mark, assistant name and organization name each come from the stored branding when it has that field and from ORG_BRAND_ACCENT, ORG_BRAND_MARK, ORG_BRAND_SELF_LABEL or ORG_BRAND_ORG_NAME when it does not, field by field, for every combination of saved fields and set env values`
      - 検査 TST-1719 `deploy/layers/amate/test/setting-branding-overlap.test.ts`
  - **REQ-217 portal が管理の権限を確かめられないときは「一時的に使えない」を出し、断りとして覚えない**（上流）
    - PRM-454 管理画面の whoami が 502 か空の JSON オブジェクトで答えるとき、管理者のポータルの /auth/impersonate への POST は 403 になり、whoami が再び答えると同じ人の次の POST は 200 になり、1 度の 502 に続いて良い答えがあれば、whoami の求め 2 回の後に 200 になる（上流）—— 変異 1 本
      - 検査 TST-1740 `plugins/portal/test/proxy-errors.test.ts` `denies access without caching the denial`
      - 検査 TST-1742 `plugins/portal/test/proxy-errors.test.ts` `a transient admin-probe failure is retried before denying access`
  - **REQ-219 判定の規則は、決めた提供元の口と鍵でだけモデルに問う**（上流）
    - PRM-459 提供元に基底 URL がない決定の規則は、モデルのゲートウェイの /chat/completions に、ゲートウェイが名指すヘッダー（api-key）でゲートウェイの鍵 gk を付け、問いと状態を運ぶ型安全な本文で尋ねる。独自の基底 URL を持つ提供元には、decisions プロトコルでは組織の認証情報のヘッダー（Authorization: Bearer dec-key）で /decisions に、systemone プロトコルでは /systemone に尋ね、認証情報が欠けている、無効にされている、または別の host のために保持されている（dec.example の提供元に対して evil.example）ときはエラーである（上流）—— 変異 11 本
      - 検査 TST-1750 `test/decision-rules.test.ts` `a missing, disabled or mismatched credential is an error, so the rule falls back to onError`
      - 検査 TST-1751 `test/decision-rules.test.ts` `gateway provider sends the native typesafe body to the model gateway`
      - 検査 TST-1752 `test/decision-rules.test.ts` `decisions protocol calls the Decisions API and reads its probability array`
      - 検査 TST-1753 `test/decision-rules.test.ts` `systemone protocol posts to /systemone`
    - PRM-1017 ワイルドカードの選択肢の後ろに 8 つの persona があり、固定の選択肢が 1 つあるとき、turn_start の分類器には尋ねられず、規則は、許された 8 つの persona と上限 8 を名指すエラーとともに onError の選択肢に落ちる。7 つのときは、すべての persona が選択肢として送られ、900 文字の説明は最初の 500 文字に切られ、監査の行は説明を切ったことを 1 件と数え、絵文字を通る切り方は、その前半を捨てる（AMATE）—— 変異 3 本
      - 検査 TST-2757 `deploy/layers/amate/test/persona-wildcard-cap.test.ts`
      - 検査 TST-2758 `deploy/layers/amate/test/persona-wildcard-cap.test.ts` `with 8 personas behind a wildcard option beside one fixed option, the turn_start classifier is not asked, the rule falls to its onError option, and the error names the 8 granted personas and the limit of 8`
      - 検査 TST-2759 `deploy/layers/amate/test/persona-wildcard-cap.test.ts` `with 7 personas behind a wildcard option beside one fixed option, every persona is an option the classifier is sent, a 900-character description is sent as its first 500 characters, and the audit row counts 1 description clipped`
      - 検査 TST-2760 `deploy/layers/amate/test/persona-wildcard-cap.test.ts` `a description whose 500th character is the first half of an emoji is sent without that half`
  - **REQ-280 web-ui の server は、ADMIN_ENABLED が 0 でなければ、管理画面を /admin の下に載せる**（上流、retired）
    - PRM-625 ADMIN_ENABLED=1 のとき、Web UI のサーバーは、admin@example.com の GET /admin/api/whoami に isAdmin true で 200 を返す（上流、retired）—— 変異 0 本
  - **REQ-281 管理者は、組織のブラウズのモデルと手数の上限を決め、AI を動かす側はその値を読む**（上流）
    - PRM-626 org:default-org のブラウザ操作のモデルは既定で null である。PUT browse-model は、範囲 channel:C1、not-a-model、42 に 400 を返し、gpt-5.6-luna と claude-sonnet-4-6 に 200 を返してその後は範囲の読み取りも設定の保存先も claude-sonnet-4-6 を返す。空の modelId には 200 を返し、範囲の読み取りは再び null を返す（上流、retired）—— 変異 0 本
    - PRM-627 org:default-org のブラウザ操作のステップ上限は既定で null である。PUT browse-max-steps は、範囲 channel:C1、0、2.5、501 に 400 を返し、文字列「120」に 200 を返してその後は範囲の読み取りも設定の保存先も 120 を返す。空の値には 200 を返し、設定の保存先は再び null を返す（上流）—— 変異 1 本
      - 検査 TST-1983 `test/admin-observability.test.ts` `admin governance: browse-max-steps round-trips, validates, and is org-scoped`
  - **REQ-296 管理画面の設定の一覧と、安全の旗（危ういと印を付けた求めと隔離した道具の答え）の一覧を読めるのは管理者だけ**（上流）
    - PRM-667 GET /v1/admin/resources は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2146 `test/admin-resources.test.ts` `a non-admin cannot read the admin resource manifest`
      - 検査 TST-2150 `test/admin-resources.test.ts`
    - PRM-668 GET /v1/admin/security/flags は、組織の管理者でない x-admin-actor nobody@default-org に 403 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2147 `test/admin-resources.test.ts` `a non-admin cannot read the security flags`
      - 検査 TST-2150 `test/admin-resources.test.ts`
  - **REQ-330 チャンネルの見出しのピンの設定は、本人の範囲か本人が属する範囲でだけ読み書きでき、断られた変更は設定を変えない**（上流）
    - PRM-746 GET /v1/channel-header-pin は、personal:U1 と U1 が属する group:room について U1 に 200 を返し、personal:U1 と group:room について U2 に、org:default-org について U1 に 403 を返す（AMATE、retired）—— 変異 0 本
    - PRM-747 PUT /v1/channel-header-pin は、personal:U1 と U2 が属さない group:room について U2 に 403 を返し、その両方の範囲は、それ自身の固定の設定を持たないままである（AMATE、retired）—— 変異 0 本
    - PRM-1027 GET /v1/channel-header-pin は、personal:U1 と U1 が属する group:room について U1 に 200 を返し、personal:U1 と U2 が属さない group:room について U2 に、org:default-org について U1 に 403 を返す。PUT /v1/channel-header-pin は、personal:U1 と group:room について U2 に 403 を返し、その両方の範囲は、それ自身の固定の設定を持たないままである（AMATE）—— 変異 5 本
      - 検査 TST-2258 `test/personal-runtime-picker.test.ts` `the channel header pin answers only for the caller's own scope or one they belong to, and a refused change keeps the pin`
      - 検査 TST-2265 `test/personal-runtime-picker.test.ts`
- **REQ-156 運用（起動・監視・エラーと監査の記録）**（上流）
  - 区分: `cli/src`、`plugins/chassis`、`src/INDEX.md`、`src/audit`、`src/config.ts`、`src/deployment`、`src/idempotency`、`src/index.ts`、`src/instrument.ts`、`src/migrate-main.ts`、`src/persistence`、`src/render`、`src/start.ts`、`src/tenants`、`src/types.ts`、`src/util`、`src/wiring.ts`
  - 面: `admin-view:egress`、`admin-view:errors`、`admin-view:history`、`agent-api:GET /v1/admin/audit|errors|egress?scope=`、`route:GET /v1/admin/errors`、`route:GET /v1/admin/retention`、`dependency:pg`、`route:GET /readyz`、`route:GET /v1/admin/deliveries/shadow`、`dependency:pg-connection-string`
  - PRM-1053 resolvePgCaTrust は、{} と { cert: "  " } に {} を返す。{ cert: PEM }、PEM を書いた file を指す { certFile }、{ cert: PEM, certFile: "/nope" } には { ssl: { ca: PEM } } を返す。{ certFile: "/does/not/exist.crt" } では /unreadable/ に合う例外を投げる。configurePgCaTrust({ cert: PEM }) の後は、次のようになる。
  - URL に sslmode=verify-full、sslmode=require、sslmode=disable、sslmode=no-verify、ssl=0、ssl=true、ssl=no-verify、sslnegotiation=direct のどれかを付けて pgConnectionOptions から作った pg.Client の ssl は { ca: PEM } になる。
  - sslmode=verify-full に、"client-certificate" と "client-key" を書いた file を sslcert と sslkey で付けると、ssl は { ca: PEM, cert: "client-certificate" } になり、key は "client-key" になる。（上流）—— 変異 9 本
    - 検査 TST-2833 `test/pg-ca-options.test.ts` `no CA configured → no ssl override (connection string semantics untouched)`
    - 検査 TST-2834 `test/pg-ca-options.test.ts` `PEM content wires into ssl.ca`
    - 検査 TST-2835 `test/pg-ca-options.test.ts` `a cert file is read; inline PEM wins when both are set`
    - 検査 TST-2836 `test/pg-ca-options.test.ts` `an unreadable cert file fails loudly, not as silent no-verify`
    - 検査 TST-2837 `test/pg-ca-options.test.ts` `configured CA trust reaches the Postgres client when the URL specifies SSL settings`
    - 検査 TST-2838 `test/pg-ca-options.test.ts` `configured CA trust preserves the Postgres client certificate and key`
  - PRM-1637 組織の仕事のあいだに出た監査の記録とエラーの記録は、その組織のものとして残る。どの組織にも結ばれていないときに出たものは、これらの記録に書かず、仕事も止めない（上流）—— 変異 2 本
    - 検査 TST-4041 `test/record-in-binding.test.ts` `the audit and error bridges record with the bound tenant's token`
    - 検査 TST-4042 `test/record-in-binding.test.ts` `with no tenant bound the bridges neither throw nor write`
  - PRM-1641 経路の道が求めの道に合うのは、斜線で区切った部分の数が同じで、決まった部分がどれも同じときだけ。名の付いた部分は、ちょうど 1 つの部分を、パーセントの符号を戻して受け取るので、%2F と書いた斜線はその中に残る。名の付いた部分のパーセントの符号が壊れているときは合わず、エラーも起こさない（上流）—— 変異 5 本
    - 検査 TST-4051 `test/route-table.test.ts` `compilePath: static paths match exactly`
    - 検査 TST-4052 `test/route-table.test.ts` `compilePath: a :param captures exactly one decoded segment`
    - 検査 TST-4053 `test/route-table.test.ts` `compilePath: params are URL-decoded; %2F does not smuggle a slash past segmenting`
    - 検査 TST-4054 `test/route-table.test.ts` `compilePath: a malformed % is a clean no-match, never a throw`
  - PRM-1642 求めの道とメソッドに合う経路がいくつもあるときは、先に並んだ経路を使う。道を書いた経路は、自分のメソッドの求めにだけ使う。どの求めを受けるかを自分で決める経路は、その求めに使う。本体の API の一覧にある、道を書いた経路は、どれも自分の道で求めたときに見つかる（上流、retired）—— 変異 0 本
  - PRM-1673 本体が文の並びから計算する短い id は、その SHA-256 の値の先頭なので、同じ文の並びからは、前の版と同じ id がいつも出る。同じ文字でも、文の区切り方が違えば、別の id になる（上流）—— 変異 2 本
    - 検査 TST-4100 `test/util-crypto.test.ts` `hashId: byte-identical to every pre-consolidation call-site shape`
    - 検査 TST-4101 `test/util-crypto.test.ts` `hashId: NUL join means part boundaries matter`
  - PRM-1680 エラーの記録は、時刻・範囲・種類・コード・文と、会話があるときはその会話を付けて、データベースに残る。一覧は新しい順で、1 つの範囲か 1 つの会話に絞れ、件数も限れる。1 つの範囲か 1 つの会話の件数も数えられる。書き終わるのを本体が待った後は、別の接続からも読める（上流、retired）—— 変異 0 本
  - PRM-1681 時刻が同じエラーの記録は、保存した順の逆に並ぶので、200 件を超えていても、頁ごとに読み進められる（上流、retired）—— 変異 0 本
  - PRM-1682 外への通信の記録の置き場は、通した物も断った物も、時刻・範囲・相手の名・結果を付けて、データベースに残す。ポート・つないだ先のアドレス・人は、渡されたときに残す。一覧は新しい順で、1 つの範囲か、ある時刻から後の物に絞れる（上流）—— 変異 3 本
    - 検査 TST-4114 `test/postgres-egress-audit-sink.test.ts` `pg egress-audit sink: persists firewall decisions, filters by scope/source/since, newest-first`
  - PRM-1828 外への通信の報告 1 つに、本体にあるいくつもの組織の、形の整った記録が入っているとき、どの記録も、そこに書かれた組織の行として残る（上流）—— 変異 1 本
    - 検査 TST-4327 `test/egress-audit-tenant.test.ts` `egress-audit ingest on a multitenant core saves each record under the tenant it names`
    - 検査 TST-4328 `test/egress-audit-tenant.test.ts` `each tenant's proxy decisions persist in its own rows`
  - PRM-1829 本体に決まった 1 つの組織が無いとき、外への通信の記録のうち、組織の書かれていない物、id の形でない物、本体に無い組織の物は残さない。同じ報告のほかの記録は残り、返事には両方の数が載る（上流）—— 変異 4 本
    - 検査 TST-4329 `test/egress-audit-tenant.test.ts` `egress-audit ingest rejects records with no tenant or a malformed one when the core has several tenants`
    - 検査 TST-4330 `test/egress-audit-tenant.test.ts` `egress-audit ingest rejects a well-formed tenant id the core does not have`
    - 検査 TST-4339 `test/tenant-inbound.test.ts` `knows which tenants exist`
  - PRM-1830 本体に決まった 1 つの組織があるとき、組織の書かれていない外への通信の記録は、その組織の物として残る。本体にある別の組織が書かれた記録は、書かれた組織の物として残る（上流）—— 変異 2 本
    - 検査 TST-4331 `test/egress-audit-tenant.test.ts` `egress-audit ingest on a single-tenant core files tenantless records under the boot tenant only`
  - **REQ-61 管理者は、誰が・いつ・何をしたかを絞り込んで探し、表計算に書き出せる**（AMATE）
    - 面: `admin-view:audit`、`route:GET /v1/admin/audit`
    - PRM-88 管理者は監査ログを、動いた人・操作の種類・期間で絞れ、絞りは置き換わらず重なる（AMATE）—— 変異 1 本
      - 検査 TST-428 `test/admin-audit-query.test.ts` `audit: an operator can ask who did it`
      - 検査 TST-429 `test/admin-audit-query.test.ts` `audit: filters combine rather than replace each other`
      - 検査 TST-1200 `test/admin-audit-query.test.ts`
    - PRM-89 監査ログの表計算の書き出しは同じ絞りを使い、表計算が実行しうるセルは無効にする（AMATE）—— 変異 1 本
      - 検査 TST-430 `test/admin-audit-query.test.ts` `audit: the CSV export carries the same filters and escapes what a spreadsheet would execute`
      - 検査 TST-1200 `test/admin-audit-query.test.ts`
    - PRM-1498 ある人の記録を監査で引くと、その人が別の名前（別のサインイン）で残した記録も出る（AMATE）—— 変異 1 本
      - 検査 TST-3665 `test/postgres-audit-log-personal-aliases.test.ts`
      - 検査 TST-3666 `test/postgres-audit-log-personal-aliases.test.ts` `pg audit log: a personal scope also finds rows recorded under the aliases its user signed in with`
    - PRM-1668 監査の記録では、Web の会話を指す文を、持ち主のサインインの id を、監査の記録が持ち主について見つけた名前に置き換えた形でも出し、その中の会話の id はそのまま残る。持ち主の名前が見つからないときと、記録が指す物に持ち主が書かれていないときは、その形を出さない（上流、retired）—— 変異 0 本
  - **REQ-153 AMATE を配備し、点検し、外のサービスにつなぐ道具（管理の CLI。配備先の箱・鍵の置き場・送り手を整え、つながるかを確かめる）**（上流）
    - 面: `outbound-host:fly.io`、`outbound-host:resend.com`、`outbound-host:token.actions.githubusercontent.com`、`spawn:/bin/sh`、`spawn:aws`、`spawn:cloudflared`、`spawn:docker`、`spawn:npm`、`spawn:taskkill`
    - PRM-1029 DOCKER_HOST が unix:// と読める file の道なら、hostDockerSocket はその道と file の group の id を返す。file を消した後は「cannot read the Docker socket」で断り、DOCKER_HOST が tcp://localhost:2375 なら「requires a Unix Docker socket」で断る（上流）—— 変異 4 本
      - 検査 TST-2783 `cli/test/docker-socket.test.ts` `Docker socket group uses the configured host path without platform-specific commands`
    - PRM-1031 Fly の API が FLY_SANDBOX_API_TOKEN に 404 を返すと、flySandboxTokenPreflight は「fly apps create acme-sandboxes --org personal」と「fly tokens create deploy -a acme-sandboxes」を含む文で断る。200 を返すと「FLY_SANDBOX_API_TOKEN ok」と出し、鍵が無ければ何も出さず、求めも送らない（上流）—— 変異 6 本
      - 検査 TST-2786 `cli/test/preflight.test.ts` `fly sandbox preflight fails with the exact fix when the token cannot reach the app`
      - 検査 TST-2787 `cli/test/preflight.test.ts` `fly sandbox preflight passes a live token and skips when no token is present`
    - PRM-1035 QM_DEPLOY_PROGRESS_FILE と QM_DEPLOY_PROGRESS_TOKEN attempt-unique-token があると、AWS の候補の配備は、最後の update-service までの標本を公開しないで書く。成功すると次の標本は公開になり、file は phase monitoring・その token・orgId・各サービスの task definition を持ち、mode は 0600 になる。file がある間の配備は「must not already exist」で断り、AWS を呼ばない。file を消した後の配備は ecs update-service を走らせず、token をまた書く。移行か更新が失敗すると配備は断られ、file は書かれない。相対の道・空の token・空の道・候補の無い配備は「deployment progress requires」で断り、AWS を呼ばない（上流）—— 変異 18 本
      - 検査 TST-2791 `cli/test/aws.test.ts` `AWS candidate deployment progress receipt: `
      - 検査 TST-2792 `cli/test/aws.test.ts` `AWS deployment progress rejects invalid options before AWS calls`
    - PRM-1039 botName straylight と orgName Acme Corp があると、orgEnv の core の env は ORG_BRAND_SELF_LABEL straylight・ORG_BRAND_ORG_NAME Acme Corp・AUTH_BRAND_NAME straylight を持つ。botName と orgName が無いと、orgEnv の core の env は この 3 つのどれも持たない。botName と orgName があると、services に core と auth がある設定の Fly の core の toml は ORG_BRAND_SELF_LABEL・ORG_BRAND_ORG_NAME・AUTH_BRAND_NAMEを持つ。無いと、services が core だけの例の設定の Fly の core の toml は、ORG_BRAND_SELF_LABEL も AUTH_BRAND_NAME も持たない。botName と orgName があると、AWS の core の task の env は ORG_BRAND_SELF_LABEL・ORG_BRAND_ORG_NAME・AUTH_BRAND_NAMEを持つ。無いと、ORG_BRAND_SELF_LABEL を持たない。botName と orgName があると、docker の core の env は ORG_BRAND_SELF_LABEL・ORG_BRAND_ORG_NAME・AUTH_BRAND_NAMEを持つ。無いと、ORG_BRAND_SELF_LABEL も AUTH_BRAND_NAME も持たない。botName と orgName があっても、orgEnv の egress-proxy の env と AWS の egress-proxy の env は ORG_BRAND_SELF_LABEL を持たない。orgId acme の設定の AWS の core の env は ORG_ID acme を持つ（上流）—— 変異 13 本
      - 検査 TST-2801 `cli/test/fly-derive.test.ts` `brand env reaches core as ORG_BRAND_* and AUTH_BRAND_NAME, and only when configured`
      - 検査 TST-2802 `cli/test/fly-derive.test.ts` `a configured bot identity lands in the derived core fly toml`
      - 検査 TST-2803 `cli/test/aws.test.ts` `a configured bot identity lands in the AWS core task env and only there`
      - 検査 TST-2804 `cli/test/aws.test.ts` `AWS environment derives identity, public URLs, private wiring, and MicroVM coordinates`
      - 検査 TST-2805 `cli/test/auth-broker.test.ts` `a configured botName brands the docker core env, including the sign-in pages`
    - PRM-1040 securityScreenEnv は、securityScreen が無ければ SECURITY_SCREEN off、mode の off・observe・enforce だけなら SECURITY_SCREEN をその mode にする。classifier proxy の無い provider と、classifier proxy の無い SECURITY_SCREEN_PROXY_TOKEN の秘密は断る。backend off は SECURITY_SCREEN off として読み、backend model・allPostures・rollout は「retired」で断る。mode enforce と classifier proxy・provider fixture・endpoint、secretEnv.core の SECURITY_SCREEN_PROXY_TOKEN の秘密があると、securityScreenEnv は SECURITY_SCREEN enforce・SECURITY_SCREEN_CLASSIFIER proxy・その provider と endpoint になる。env.core の SECURITY_SCREEN_PROXY_ENDPOINT か SECURITY_SCREEN_PROXY_TOKEN、secretEnv.core の SECURITY_SCREEN_PROXY_ENDPOINT、secretEnv.slack の SECURITY_SCREEN_CLASSIFIER を併せて書いた設定は「managed by securityScreen」で断り、secretEnv.slack の SECURITY_SCREEN_PROXY_TOKEN は core にしか送れないとして断る。AWS では、core の env が分類器・provider・endpoint を持ち、egress-proxy の env は SECURITY_SCREEN_ の変数を持たず、core の task definition の SECURITY_SCREEN_ の秘密は ARN からの SECURITY_SCREEN_PROXY_TOKEN だけになる（上流）—— 変異 17 本
      - 検査 TST-2806 `cli/test/config.test.ts` `screening defaults off and the model classifier needs no proxy settings`
      - 検査 TST-2807 `cli/test/config.test.ts` `securityScreen owns its derived environment and keeps its token on core`
      - 検査 TST-2808 `cli/test/config.test.ts` `proxy deployment rendering names the mode and classifier`
      - 検査 TST-2809 `cli/test/aws.test.ts` `AWS routes security screen proxy configuration and its token only to core`
    - PRM-1041 例の設定から作る Fly の core の toml は、primary_region ord・FLY_ORG example-org・PI_MODEL example-model・QM_DEPLOYMENT_ID qm-v2:example-org:example:example-stack を持ち、OIDC_ALLOWED_EMAIL_DOMAIN も OIDC_AUTH_ENDPOINT も持たない（上流）—— 変異 5 本
      - 検査 TST-2810 `cli/test/fly-derive.test.ts` `derived Fly configs contain only the deployment's region, org, sandbox, and sign-in policy`
    - PRM-1061 syncDeploymentLayer は、FLY_BIN を偽の fly に向けて走らせると、その偽物を引数 ["status", "-a", "acme-core", "--json"] で呼ぶ。（上流）—— 変異 1 本
      - 検査 TST-2881 `cli/test/deployment-layer-fly.test.ts` `fly sync carries the exact bundle in bounded exec arguments`
    - PRM-1070 `QM_AWS_ROLLOUT_DEADLINE_MS = "50"` で、偽の AWS の `ecs describe-tasks` が移行の task をずっと `RUNNING` と返す（`runningPolls` が `1e9`）とき、`awsMigrateCandidate` は `/task\/canary is still RUNNING and was left running/` で断り、そのとき記録に `ecs stop-task` は無く、`ecs deregister-task-definition` と `dynamodb delete-item` は有る。`QM_AWS_LEASE_RENEW_MS = "10"` で、`transientFailedTaskPolls` を `3` にして作った試験の状態つきの偽の AWS（更新の後の最初の 3 回の service の問い合わせが、task の一時的な失敗を返す）と、digest を出す偽の `docker` に対して動かした `awsUp` は、`dynamodb delete-item` より前に `dynamodb update-item --table-name acme-qm-deploy-locks --key {"lockKey":{"S":"deploy"}} --update-expression SET expiresAt = :expiresAt --condition-expression holder = :holder` を記録に残す。`QM_AWS_LEASE_RENEW_MS = "5"` で、本体が 40 ms 待ち、update-item が `ConditionalCheckFailedException` で失敗する `withAwsLease` は、`"deploy" lease in acme-qm-deploy-locks was taken over by another QM operation` と警告し、`dynamodb update-item` は 1 回だけ記録に残る。（上流）—— 変異 8 本
      - 検査 TST-2930 `cli/test/aws.test.ts` `AWS migration polls a long-running task to its deadline without stopping it`
      - 検査 TST-2931 `cli/test/aws.test.ts` `AWS up renews the deploy lease with a holder-conditioned update while it runs`
      - 検査 TST-2932 `cli/test/aws.test.ts` `a lease renewal that loses the holder condition warns loudly and stops renewing`
    - PRM-1071 `loadConfigAt` は、`target: "fly"`、`appPrefix: "qm"`、`region: "sjc"`、`flyOrg: "personal"`、`imageFrom: "qm"`、`deployAppPrefix: "qm-d"` を、設定の上に `"qm"`、`"sjc"`、`"personal"`、`"qm"`、`"qm-d"` として読む。（上流）—— 変異 5 本
      - 検査 TST-2933 `cli/test/config.test.ts` `model, skills, and the fly keys parse onto the config`
    - PRM-1072 `awsWorkloadArchitecture` は、`aws.services` の欄が `{}` のとき、`core` と `egress-proxy` には `"amd64"`、`linear` には `"arm64"` を返し、明示した `"arm64"` か `"amd64"` は書いたとおりに返す。`core` の `renderTaskDefinition` は、`awslogs-group` を `"/ecs/acme-core"`、`stopTimeout` を `60`（排水 `"90000"` で `120`、`""` で `60`、`/SHUTDOWN_DRAIN_MS=90001/` と `/SHUTDOWN_DRAIN_MS=soon/` で断る）、`cpuArchitecture` を `"X86_64"`、`executionRoleArn` を `"arn:aws:iam::123456789012:role/acme-qm-task-execution"`、`taskRoleArn` を `"arn:aws:iam::123456789012:role/acme-qm-core-task"` にする。書いた `logGroup: "/ecs/legacy-core"` と `stopTimeout: 120` はそのとおりに出す（排水 `"100000"` でも `120`）。`"repo:latest"` は `/must be pinned by digest/` で断る。（上流）—— 変異 15 本
      - 検査 TST-2934 `cli/test/config-aws.test.ts` `AWS built-in architecture defaults match published images and retain explicit choices`
      - 検査 TST-2935 `cli/test/aws.test.ts` `AWS renders adopted logGroup and stopTimeout pins; the defaults stay derived`
      - 検査 TST-2936 `cli/test/aws.test.ts` `AWS task definitions are digest-pinned and route only computed secrets`
    - PRM-1073 `model` が `"anthropic/claude-sonnet-4-5"` のとき、`serviceEnvironment` は `core` の `PI_MODEL` を `"anthropic/claude-sonnet-4-5"` にする。`exampleFlyConfig()` の `core` について、`derivedTomlFor` は `PI_MODEL = "example-model"` を含む。`model: "claude-opus-4-8"` の配備では、`plan` が `PI_MODEL` を出す。（上流）—— 変異 3 本
      - 検査 TST-2937 `cli/test/aws.test.ts` `AWS core receives the configured model and virtual-service environment`
      - 検査 TST-2938 `cli/test/fly-derive.test.ts` `derived Fly configs contain only the deployment's region, org, sandbox, and sign-in policy`
      - 検査 TST-2939 `cli/test/layer-wiring.test.ts` `model → PI_MODEL and host ports follow the offset map (core API+0, core front door+2, egress proxy+4)`
    - PRM-1075 Render で qm up した後、本体と MinIO はどちらも render.source が示すリポジトリから作られる。本体は、その branch から、自動の配備を切った形で作られる。本体は `deploy/core/Dockerfile`、MinIO は `deploy/render-minio/Dockerfile` を使う。CLI が本体のために作る設定には、配備設定の作業場の id が入る。`render.appRegion` を持つ qm.config.jsonc は、知らない欄として断る。試験では Render そのものは置き換えている（上流）—— 変異 7 本
      - 検査 TST-2945 `cli/test/render-services.test.ts` `Render uses Git builds for all services and rejects image overrides`
      - 検査 TST-2946 `cli/test/render-services.test.ts` `Render rejects retired appRegion at config load while keeping supported regions`
      - 検査 TST-2948 `cli/test/render-up.test.ts` `Render builds QM services and MinIO from Git`
    - PRM-1077 `imageFromStack` の設定（`imageFrom` は `"qm"`）の `core` について、`derivedTomlFor` は `app = "beta-core"`、`ORG_ID = "beta"`、`PUBLIC_WEB_URL = "https://beta-core.fly.dev"`、`STACK_MARKER = "beta-sandboxes"` を含む。（上流）—— 変異 5 本
      - 検査 TST-2953 `cli/test/fly-derive.test.ts` `an imageFrom stack reuses the reference images and overrides only its own keys`
    - PRM-1079 `imageFromStack` の設定の `core` について、`derivedTomlFor` は `size = "shared-cpu-2x"` と `memory = "4gb"` を持つ `[[vm]]` を含み、`performance-2x` を含まない。（上流）—— 変異 2 本
      - 検査 TST-2955 `cli/test/fly-derive.test.ts` `a vms override rewrites the core [[vm]] size/memory`
    - PRM-1410 `aws.services` のワークロードについて、`ecrRepository`・`ecsService`・`cpu`・`memory`・`publicPaths`・`assumeRoleArns` は Terraform の変数に届き、`ecsService`・`cpu`・`memory` は ECS のタスク定義にも届く。`aws.networking.cloudMapNamespace` はその環境変数の本体の住所になり、`targetGroup` はターゲットグループの名前になり、`aws.deploymentState` はロックの表とロックの鍵の前置きになる。入れなければ、`publicPaths` と `assumeRoleArns` は載らず、ターゲットグループの名前はクラスタとワークロードから作り、表は `<cluster>-deploy-locks`、鍵の前置きは無しになる。（AMATE）—— 変異 15 本
      - 検査 TST-3503 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `the services, networking and deploymentState of the aws block reach Terraform, the task definitions, the target group and the deploy lease, and an unset optional field takes its default`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
    - PRM-1412 `aws.services.core.desiredCount` が 2 のとき、`awsUp` は ECS のサービスを 2 タスクにし、`awsCheckLive` は、サービスが 1 タスクになっていると失敗する。CLI は `desiredCount` が `0`・`-1`・`1.5`・`"2"` の file を断る。（AMATE）—— 変異 3 本
      - 検査 TST-3505 `cli/test/aws.test.ts` `AWS up scales services to the configured desired count and live check flags drift from it`
      - 検査 TST-3506 `cli/test/config-aws.test.ts` `AWS validates service desired counts and adopted target groups`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1413 `awsUp` が本体をソースから作るとき、`aws.services.core.buildArgs` の各項目を Docker のビルドに `--build-arg` で渡し、`aws.services.core.dockerfile` の file で作る。（AMATE）—— 変異 2 本
      - 検査 TST-3507 `cli/test/aws.test.ts` `AWS source builds honor configured build args and record git provenance`
      - 検査 TST-3508 `cli/test/aws.test.ts` `AWS source builds honor a per-service dockerfile override and stamp GIT_SHA, suffixed -dirty on a dirty checkout`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1414 Render 向けに `qm up` が出す計画で、`render.corePlan` は本体、`render.servicePlan` はプラグインのサービス、`render.postgresPlan` は Postgres、`render.storage.plan` は MinIO の大きさになる。入れず、`render.storage` も無ければ、順に `2c-4g`・`0.5c-512mb`・`0.5c-1g`・`0.5c-512mb` になる。（AMATE）—— 変異 7 本
      - 検査 TST-3509 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `the Render plans of qm.config.jsonc size core, the other services, Postgres and MinIO, and each unset plan takes its default`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
    - PRM-1415 CLI は、配備 `acme` の状態を、`XDG_CONFIG_HOME` の下の `qm/deployments/acme` に置き、これが入っていなければ `~/.config` の下に置く。（AMATE）—— 変異 2 本
      - 検査 TST-3510 `deploy/layers/amate/test/setting-cli-env.test.ts` `the CLI keeps its deployment state under XDG_CONFIG_HOME, or under ~/.config when it is unset`
      - 検査 TST-3541 `deploy/layers/amate/test/setting-cli-env.test.ts`
    - PRM-1416 AWS での `qm doctor` は、`AWS_BIN` で名指したコマンドで、これが入っていなければ PATH にある `aws` で、呼び出し元のアカウントを読む。（AMATE）—— 変異 2 本
      - 検査 TST-3511 `deploy/layers/amate/test/setting-cli-env.test.ts` `the CLI calls the AWS program named by AWS_BIN, or aws on the PATH when it is unset`
      - 検査 TST-3541 `deploy/layers/amate/test/setting-cli-env.test.ts`
    - PRM-1417 CLI が AWS の配備のロールの信頼先として期待する GitHub の subject は、`GITHUB_REPOSITORY` のリポジトリを名指し、これが入っていなければ `infra/terraform.tfvars` の `github_repository` を名指す。（AMATE）—— 変異 2 本
      - 検査 TST-3512 `deploy/layers/amate/test/setting-cli-env.test.ts` `the deploy role's expected GitHub repository is GITHUB_REPOSITORY, or the one in terraform.tfvars when it is unset`
      - 検査 TST-3541 `deploy/layers/amate/test/setting-cli-env.test.ts`
    - PRM-1418 `GITHUB_ACTIONS` が `true` のとき、AWS での `qm doctor` は、呼び出し元が設定した配備のロールでなければ失敗し、そのロールならそれを理由には失敗しない。入っていなければ、呼び出し元のロールを確かめない。（AMATE）—— 変異 3 本
      - 検査 TST-3513 `deploy/layers/amate/test/setting-cli-env.test.ts` `qm doctor on AWS requires the caller to be the deploy role only when GITHUB_ACTIONS is true`
      - 検査 TST-3541 `deploy/layers/amate/test/setting-cli-env.test.ts`
    - PRM-1419 AWS の動いている環境の点検は、失敗した確かめを `QM_AWS_LIVE_PROBE_POLL_MS` ごとに、`QM_AWS_LIVE_PROBE_DEADLINE_MS` が過ぎるまで繰り返し、過ぎたらその確かめの失敗で終わる。入れなければ、5 秒ごとに 2 分間繰り返す。（AMATE）—— 変異 4 本
      - 検査 TST-3514 `cli/test/aws.test.ts` `AWS live check retries a failing probe every QM_AWS_LIVE_PROBE_POLL_MS until QM_AWS_LIVE_PROBE_DEADLINE_MS`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1420 AWS でのマイグレーションは、そのタスクが動いている間、状態を `QM_AWS_ROLLOUT_POLL_MS` ごとに尋ね、これが入っていなければ 5 秒ごとに尋ねる。（AMATE）—— 変異 2 本
      - 検査 TST-3515 `cli/test/aws.test.ts` `AWS migration asks after its task every QM_AWS_ROLLOUT_POLL_MS, or every 5 seconds when it is unset`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1421 `awsUp` は、データベースを戻せる最も新しい時刻が `QM_AWS_DB_MAX_RESTORE_LAG_MS`、入っていなければ 10 分より古いと配備を断り、そうでなければ配備する（8 分と 12 分の古さを、上限 5 分・60 分・未設定で確かめた）。（AMATE）—— 変異 4 本
      - 検査 TST-3516 `cli/test/aws.test.ts` `AWS up accepts a restore point as old as QM_AWS_DB_MAX_RESTORE_LAG_MS allows, 10 minutes when it is unset`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1422 Docker 向けに出す計画で、本体のホスト側のポートは `QM_BASE_PORT` になり、これも `basePort` も入っていなければ 8080 になる。（上流）—— 変異 2 本
      - 検査 TST-2939 `cli/test/layer-wiring.test.ts` `model → PI_MODEL and host ports follow the offset map (core API+0, core front door+2, egress proxy+4)`
      - 検査 TST-3517 `cli/test/layer-wiring.test.ts` `QM_BASE_PORT overrides the host port base for one run`
    - PRM-1423 `qm sync` が配備の層を Fly の本体に送るとき、`FLY_API_TOKEN` を bearer トークンにしてその要求を認証する。（上流）—— 変異 2 本
      - 検査 TST-2881 `cli/test/deployment-layer-fly.test.ts` `fly sync carries the exact bundle in bounded exec arguments`
    - PRM-1424 Render では、本体がファイルの置き場に入るための秘密は、MinIO のサービスが持つ `QM_STORAGE_SECRET_KEY` と同じ値であり、途中で止まった配備を続けても、この値は変わらない。（上流）—— 変異 2 本
      - 検査 TST-3518 `cli/test/render-up.test.ts` `Render creates one project and wires MinIO credentials, URLs, Postgres, and repeat deployments`
      - 検査 TST-3519 `cli/test/render-recovery.test.ts` `Render resumes a suspended service with a no-op command and keeps its credentials across an interrupted resume`
    - PRM-1425 AWS では、`env.core` と `env.slack` のどちらも本体の環境変数に届き、同じ名前があれば `env.core` が勝つ。CLI は、`env` に知らないサービスの項目がある file を断る。（AMATE）—— 変異 3 本
      - 検査 TST-2937 `cli/test/aws.test.ts` `AWS core receives the configured model and virtual-service environment`
      - 検査 TST-2949 `cli/test/config.test.ts` `env (per-service) and imageOverrides validate by service name`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1426 AWS では、`secretEnv.core` と `secretEnv.slack` の各項目が、書いた環境変数の名前で、Secrets Manager への参照として本体のタスクに届き、保管先の秘密の名前が違っていてもそうなる。CLI は、知らないサービス、どちらかの側の環境変数の形でない名前、文字でない値、`PORT` を断る。（AMATE）—— 変異 6 本
      - 検査 TST-3520 `cli/test/aws.test.ts` `AWS renders config secretEnv extras and aliases as Secrets Manager references`
      - 検査 TST-3521 `cli/test/config.test.ts` `secretEnv (per-service) validates service keys, env-var names, and managed ports`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1427 AWS では、プラグインのタスクは、本体の住所と署名の秘密、書いた `secrets`（`required` が false のものは、その秘密があるときだけ）を受け取る。`coreAccess` が false なら、本体の住所も署名の秘密も受け取らない。（AMATE）—— 変異 6 本
      - 検査 TST-3522 `cli/test/aws.test.ts` `AWS renders third-party plugins as private ECS workloads with scoped secrets`
      - 検査 TST-3523 `cli/test/aws.test.ts` `AWS coreless workloads receive no core endpoint or source-auth secret`
      - 検査 TST-3524 `cli/test/aws.test.ts` `AWS routes optional plugin secrets only when the secret exists`
      - 検査 TST-3540 `cli/test/aws.test.ts`
    - PRM-1428 プラグインに書いた秘密は、そのプラグインに届き、`required` が false でなければ必須になり、説明は `description`、無ければ「そのプラグインが使う」という文になる。（AMATE）—— 変異 5 本
      - 検査 TST-3525 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `a plugin's declared secret is delivered to that plugin, required and described by its plugin unless the entry says otherwise`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
    - PRM-1429 Docker 向けの計画で、`image` のあるプラグインはそこから取得し、`plugins/<name>/Dockerfile` だけがあるプラグインは作る。CLI は、`image` が空、`name` が `core` かほかと同じ、`coreAccess` が `"no"`、`coreAccess` が false なのに `CORE_API_URL` か `CORE_SIGNING_SECRET` を入れたプラグインを断る。（上流）—— 変異 7 本
      - 検査 TST-3526 `cli/test/layer-wiring.test.ts` `source + image plugins both appear in the plan`
      - 検査 TST-3527 `cli/test/config.test.ts` `plugins: image is OPTIONAL (source plugins); env attaches to either; bad image rejected`
    - PRM-1430 `sandbox.env` と、`sandbox.secretEnv` で名指した秘密は、`FLY_RESIDENT_ENV_<名前>` として本体に届き、名指した秘密に値が無ければ、代わりに無いと知らせる。`local` のとき `sandbox.image` は `LOCAL_SANDBOX_IMAGE` として本体に届く。`sandbox` の塊が無ければ何も足さない。（上流）—— 変異 5 本
      - 検査 TST-3528 `cli/test/config.test.ts` `sandbox.env (literals) + sandbox.secretEnv (resolved) become FLY_RESIDENT_ENV_<KEY>`
      - 検査 TST-3529 `cli/test/config.test.ts` `no sandbox block → no injected env, lenient undefined app`
      - 検査 TST-3530 `cli/test/config.test.ts` `docker accepts an explicit local sandbox image without Fly coordinates`
    - PRM-1431 `qm check` は、`skills` の項目がディレクトリなら受け入れ、無いか file なら、その項目を名指して断る。（AMATE）—— 変異 3 本
      - 検査 TST-3531 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `qm check accepts a skills entry that is a directory and refuses one that is missing or a file`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
    - PRM-1545 持ち主ごとの作業場の置き場の名前は、版が変わっても変わらない。ふつうの字だけの番号はそのままの形、ほかの字を含む番号は、番号の全体から計算した短い印を付けた形である（上流）—— 変異 1 本
      - 検査 TST-3854 `cli/test/scope-storage-key.test.ts` `scope storage keys keep their persisted format`
    - PRM-1546 Slack とサインインの受付は、別に配備せず、本体の中で動かす。受付の token の口は本体の機械の中の住所のまま、発行元・許しの口・戻り先は公開の住所にする。メールのドメインの制限は両側に渡り、受付の秘密は 2 つの名前で本体に届く（上流）—— 変異 3 本
      - 検査 TST-3855 `cli/test/combined-services.test.ts` `slack and auth run inside core, so only core and the egress proxy are deployed`
      - 検査 TST-3856 `cli/test/combined-services.test.ts` `the broker stays private inside core and keeps its public issuer and callback`
      - 検査 TST-3857 `cli/test/combined-services.test.ts` `the broker client secret reaches core under both of its names`
    - PRM-1580 Docker での `qm up` は、持ち主だけが読める file で秘密を core とプラグインに渡し、その箱ができた後には、その file は消えている。秘密の値、DB の住所、自分の Postgres のために作った合言葉は、docker の命令の引数に出てこない。その合言葉は、持ち主だけが読める状態の file に残す。同じ名のふつうの設定があっても、秘密の値が勝つ。core を使わないプラグインには、core の住所も署名の秘密も渡さない（上流）—— 変異 6 本
      - 検査 TST-3952 `cli/test/docker-secrets.test.ts` `docker up delivers secrets via a 0600 env-file, never on the docker argv`
      - 検査 TST-3953 `cli/test/docker-secrets.test.ts` `managed Postgres: the generated password and DATABASE_URL never reach the docker argv; state.json is 0600`
    - PRM-1581 Docker での `qm up` は、要る秘密に値が無いあいだは箱を 1 つも起こさず、その秘密を名指す。値に改行が入った秘密も断り、名指す（上流）—— 変異 2 本
      - 検査 TST-3954 `cli/test/docker-secrets.test.ts` `docker up gates missing required secrets before any container starts while Slack setup remains optional`
      - 検査 TST-3955 `cli/test/docker-secrets.test.ts` `a multi-line secret value fails loudly, naming the key (docker --env-file cannot carry newlines)`
    - PRM-1582 Docker では、環境の DATABASE_URL が空白でも、.env に書いた住所の代わりにはならない。箱には .env の住所が渡り、手元の Postgres は起こさない。どちらも空白なら、手元の Postgres を起こす。空白の住所が箱に渡ることは無い（AMATE）—— 変異 1 本
      - 検査 TST-3956 `cli/test/docker-secrets.test.ts` `a blank DATABASE_URL in the environment does not beat a real one in the env-file`
      - 検査 TST-3967 `cli/test/docker-secrets.test.ts`
    - PRM-1583 Fly での `qm secrets push` は、core とサンドボックスの両方が使う秘密を、core のアプリに両方の名で置き、サンドボックスだけが使う秘密はサンドボックス用の名でだけ置き、別名は、書いてある別名で置く。署名の秘密は、core を使うプラグインに渡る。core を使わないプラグインには渡さず、すでに持っている core の住所と署名の秘密は外す。Fly へのアプリの公開を使わないときは、そのための鍵も外す。.env の値は環境の値に勝ち、.env の行が空なら環境の値を使う（上流）—— 変異 6 本
      - 検査 TST-3957 `cli/test/fly-secrets.test.ts` `fly secrets push stages a dual-role secret under BOTH names on the core app`
      - 検査 TST-3958 `cli/test/fly-secrets.test.ts` `fly secrets push stages a secretEnv alias under its declared env name on its service's app`
      - 検査 TST-3959 `cli/test/fly-secrets.test.ts` `fly secrets push removes the disabled Fly app publisher token`
      - 検査 TST-3960 `cli/test/fly-secrets.test.ts` `fly secrets push falls back to an ambient secret when the scaffold entry is blank`
    - PRM-1584 Fly での `qm secrets push` は、署名の鍵が短すぎるときは、Fly に何も頼まない。同じ名のアプリが設定した Fly の組織の外にあるときは、配備の秘密を 1 つも置かない。同じ名のアプリが組織の中にあっても、この配備の物という印が無ければ、断ってそう言い、CAPABILITY_SECRET を置かない（上流）—— 変異 3 本
      - 検査 TST-3961 `cli/test/fly-secrets.test.ts` `fly secrets push rejects weak signing keys before staging anything`
      - 検査 TST-3963 `cli/test/fly-secrets.test.ts` `fly secrets push refuses an unmarked pre-existing app`
      - 検査 TST-3964 `cli/test/fly-secrets.test.ts` `fly secrets push refuses a same-named app outside the configured Fly organization`
    - PRM-1585 Fly での `qm secrets push` の後、core の機械が動いていれば、新しい値はまだ使われておらず、`qm up` で効くと知らせる。機械が無ければ知らせない（上流）—— 変異 2 本
      - 検査 TST-3965 `cli/test/fly-secrets.test.ts` `fly secrets push warns that staged secrets are not live when machines are running`
      - 検査 TST-3966 `cli/test/fly-secrets.test.ts` `fly secrets push stays quiet about staging when no machines are running`
    - PRM-1586 要る秘密の値が .env にも環境にも無く、尋ねる相手もいないとき、Fly での `qm secrets push` は、その秘密を名指して失敗し、アプリを作らず、秘密を 1 つも置かない（AMATE）—— 変異 1 本
      - 検査 TST-3962 `cli/test/fly-secrets.test.ts` `fly secrets push stages nothing when a required secret has no value to prompt for`
      - 検査 TST-3968 `cli/test/fly-secrets.test.ts`
    - PRM-1588 Fly の動作点検は、本体と通信の見張りの機械の様子を尋ね、公開の住所では /healthz を尋ねる。報告を切ると、点検が通ったときに何も表示しない（上流、retired）—— 変異 0 本
    - PRM-1589 Fly の動作点検は、別の組織の印を持つ本体の機械を断り、その機械では保管庫の試しをしない（上流）—— 変異 2 本
      - 検査 TST-3971 `cli/test/fly-live.test.ts` `fly live readiness rejects the wrong organization identity, region, and rendered env`
    - PRM-1590 Fly の動作点検は、本体の機械が違う地域にあれば両方の地域の名を、設定が構成と違えばその設定の名を挙げて断る（上流、retired）—— 変異 0 本
    - PRM-1591 Fly の動作点検は、公開の住所が答えていても、本体の機械が止まっているか 1 台も無ければ失敗する（上流、retired）—— 変異 0 本
    - PRM-1592 Fly の動作点検は、プラグインの健康の確かめも尋ね、通っていなければそのアプリの名を挙げて失敗する（上流、retired）—— 変異 0 本
    - PRM-1593 保管庫に S3 を使う構成では、本体での保管庫の試しが失敗すると、Fly の動作点検は原因を示して失敗する（上流、retired）—— 変異 0 本
    - PRM-1594 本体のイメージを要約値で固定した構成では、Fly の動作点検は、違う要約値で動く機械を断る。札の名で起こした機械は、Fly がその札に固定した要約値を返せば通る（上流）—— 変異 2 本
      - 検査 TST-3979 `cli/test/fly-live.test.ts` `fly live readiness rejects a healthy machine on the wrong configured image digest`
      - 検査 TST-3980 `cli/test/fly-live.test.ts` `fly live readiness resolves deployment tags to their immutable image digest`
    - PRM-1595 Render の動作点検は、本体のサービスの持ち主が違うとき、API の住所がサービスと合わないとき、内部の名が正しくないときに断り、どの場合も試しの仕事を始めない（上流）—— 変異 3 本
      - 検査 TST-3981 `cli/test/render-live-checks.test.ts` `Render live checks reject foreign resources and stale URLs before starting a canary`
    - PRM-1596 試しの仕事が失敗か取り消しで終わると、Render の動作点検は、仕事の名と記録の読み方を挙げて失敗し、取り消しは送らない（上流、retired）—— 変異 0 本
    - PRM-1597 Render の動作点検は、期限（エラーは 20 分と伝える）が来ても試しの仕事が動いているか、様子を尋ねるのに失敗すると、失敗して仕事を 1 回取り消す。尋ねるのに失敗した後の取り消しも失敗すれば、エラーでそう伝える（上流、retired）—— 変異 0 本
    - PRM-1598 AWS では、通信の見張りは TCP の 48080 番で受け、いつも要る秘密は CAPABILITY_SECRET と CORE_SIGNING_SECRET の 2 つである。本体へは API の住所で、それが無ければ公開の住所でつなぐ（上流）—— 変異 1 本
      - 検査 TST-3985 `cli/test/egress-proxy.test.ts` `AWS runs the egress proxy as plain TCP with the keys it verifies and relays with`
    - PRM-1599 AWS の通信の見張りの健康の確かめは、Envoy の管理の口が無い間と、Envoy が準備できていないと答える間は通らない。判定の部品が受け付けていて、Envoy が準備できたと答えれば通る（上流）—— 変異 1 本
      - 検査 TST-3986 `cli/test/egress-proxy.test.ts` `the AWS proxy health check passes only while the decision service listens and Envoy reports ready`
    - PRM-1600 本体が公開の入口を持つ前の古い AWS のひな型で Terraform の値を求めると、CLI は、ひな型が古いというエラーで止まる（上流、retired）—— 変異 0 本
    - PRM-1601 AWS の道の点検は、プラグインの実際の規則が、宣言した道の代わりにそれより広い道に当たるとき、また blue/green でプラグインの規則が本体の後ろにあるときに失敗する（上流）—— 変異 2 本
      - 検査 TST-3988 `cli/test/aws-public-paths.test.ts` `public plugin cannot sit behind core's blue/green front-door route`
      - 検査 TST-3989 `cli/test/aws-public-paths.test.ts` `public plugin live routing cannot broaden declared paths`
    - PRM-1602 AWS の道の点検は、通信の見張りが自分の負荷分散器を持つのを許し、ほかの内部のサービスがつながっていれば、その名を挙げて失敗する（上流）—— 変異 2 本
      - 検査 TST-3990 `cli/test/aws-public-paths.test.ts` `the egress proxy may sit behind its own load balancer while other private services may not`
    - PRM-1603 ほかの配備と共有しない負荷分散器では、AWS の道の点検は、qm:operator-managed の印が付いた規則とその行き先を外して見る。その印の無い余分な規則や、印の付いた規則の行き先でない余分な行き先の組があれば失敗する（上流）—— 変異 1 本
      - 検査 TST-3991 `cli/test/aws-public-paths.test.ts` `routing leaves out only listener rules tagged as operator-managed`
    - PRM-1604 CLI の配備の鍵は、置き場所が無ければ作り、作業が終わるか失敗すると無くなる。ほかのプロセスが持つ鍵を求めたプロセスは、待っているあいだにそのプロセスが放せば、鍵を得る（上流）—— 変異 3 本
      - 検査 TST-3992 `cli/test/state.test.ts` `the deployment lock creates its directory, runs the operation, and releases`
      - 検査 TST-3993 `cli/test/state.test.ts` `the deployment lock is released when the operation throws`
      - 検査 TST-3994 `cli/test/state.test.ts` `the deployment lock waits for a holder that releases normally`
    - PRM-1605 配備の鍵の中の、持ち主を書いたファイルに、プロセスの番号が無いとき、CLI は数秒のあいだはその鍵に触れず、その後で引き取る（上流）—— 変異 2 本
      - 検査 TST-3995 `cli/test/state.test.ts` `the deployment lock waits for an owner without a PID and reclaims it once it is stale`
    - PRM-1606 配備の鍵の中に、持ち主を書いたファイルの名はあるのに、そのファイルが見つからないとき、または持ち主のプロセスの様子を尋ねることをシステムが許さないとき、CLI は鍵をそのまま残し、ほかの作業が鍵を持っているというエラーで止まる（上流）—— 変異 2 本
      - 検査 TST-3996 `cli/test/state.test.ts` `the deployment lock keeps waiting when an owner disappears during the probe`
      - 検査 TST-3997 `cli/test/state.test.ts` `the deployment lock keeps a lock whose owner cannot be probed`
    - PRM-1607 CLI が古い鍵の持ち主を確かめているあいだに、別のプロセスがその鍵を取り直したとき、CLI は新しい持ち主の鍵を消さない（上流）—— 変異 1 本
      - 検査 TST-3998 `cli/test/state.test.ts` `the deployment lock stale recovery preserves a replacement owner`
    - PRM-1608 Render では、待っても qm up が動き続けているとき、同じ場所からの qm down は、鍵が古くても、ほかの作業が鍵を持っているというエラーで止まる。qm up のプロセスが強制終了された後は、qm down が鍵を得る（上流）—— 変異 2 本
      - 検査 TST-3999 `cli/test/state.test.ts` `Render protects a live owner and recovers its lock after SIGKILL`
    - PRM-1609 Render では、--purge を付けない qm down は MinIO のサービスを休止し、サービスも Postgres も消さない。次の qm up の後は、本体と MinIO がどちらも動いている（上流）—— 変異 3 本
      - 検査 TST-4000 `cli/test/render-ops.test.ts` `Render stops services and resumes them while retaining database and disk`
    - PRM-1610 Render では、この配備のプロジェクトの外にある公開アプリは qm down を妨げず、qm down はそのアプリのサービスへの求めを送らない（上流）—— 変異 1 本
      - 検査 TST-4001 `cli/test/render-ops.test.ts` `Render shutdown ignores services outside the saved deployment`
    - PRM-1611 Render では、配備のプロジェクトのどの環境であっても、公開アプリが動いているあいだは、qm down は --purge の有無にかかわらず断られ、何も変えない。休止中の公開アプリが妨げるのは --purge だけ（上流、retired）—— 変異 0 本
    - PRM-1612 Render では、qm down --purge が本体の削除で失敗すると、Postgres は残り、qm down --purge をもう一度走らせて終えるまで qm up は断られる。やり直しはサービスと Postgres を消してプロジェクトを残し、その後の qm up は新しいプロジェクトを作らずに配備する（上流）—— 変異 4 本
      - 検査 TST-4003 `cli/test/render-ops.test.ts` `Render purge resumes partial deletion and retains the project`
    - PRM-1613 Render への秘密の送りは、環境変数の file の行のうち、この配備の秘密でない物を送らない。そこに空の AWS_SESSION_TOKEN があっても、本体が持つ値は変わらない（上流）—— 変異 1 本
      - 検査 TST-4004 `cli/test/render-ops.test.ts` `Render secret push targets consumers and keeps managed MinIO credentials`
    - PRM-1614 Render では、本体がすでに持っていて手元の環境変数の file には無いメールの鍵（RESEND_API_KEY）を、qm up は残す（上流）—— 変異 1 本
      - 検査 TST-4005 `cli/test/render-ops.test.ts` `Render updates retain stored operator secrets for the core`
    - PRM-1615 Render では、MinIO のディスクの大きさを今より小さく書いた構成での qm up は断られる（上流）—— 変異 1 本
      - 検査 TST-4006 `cli/test/render-ops.test.ts` `Render rejects disk shrink, plain HTTP URLs, and an apex and www pair`
    - PRM-1616 Render の構成の点検は、publicUrl が暗号化の無い HTTP か 443 以外の port を名指すとき、また apiUrl が publicUrl の www の付いた名であるときに、誤りとして伝える。apiUrl が publicUrl と同じ住所か、api の付いた名であれば受け入れる（上流）—— 変異 4 本
      - 検査 TST-4006 `cli/test/render-ops.test.ts` `Render rejects disk shrink, plain HTTP URLs, and an apex and www pair`
    - PRM-1617 AWS では、qm infra delete-task-definitions は、構成が名指すタスク定義の組の、有効な版と無効な版を、1 回の求めで 10 個までずつ消す。名の始まりが同じだけの組には触れない（上流）—— 変異 3 本
      - 検査 TST-4007 `cli/test/infra-task-definitions.test.ts` `infra delete-task-definitions removes every revision of exact configured families in API-sized batches`
    - PRM-1618 AWS がタスク定義の版を消せなかったと返すと、qm infra delete-task-definitions は、その版と理由を挙げて失敗し、配備の貸し切りは返す（上流）—— 変異 2 本
      - 検査 TST-4008 `cli/test/infra-task-definitions.test.ts` `infra delete-task-definitions surfaces per-revision deletion failures`
    - PRM-1619 手元の資格情報の AWS の口座が構成の口座と違うとき、qm infra delete-task-definitions は、一覧を読むことも何かを変えることもせずに止まる（上流）—— 変異 1 本
      - 検査 TST-4009 `cli/test/infra-task-definitions.test.ts` `infra delete-task-definitions checks the exact AWS account before listing or mutating`
    - PRM-1620 構成と同じ名のタスク定義の版に、別の配備の札が付いているとき、qm infra delete-task-definitions は、その名の版をどれも消さずに止まる（上流）—— 変異 1 本
      - 検査 TST-4010 `cli/test/infra-task-definitions.test.ts` `infra delete-task-definitions refuses foreign exact-name families before mutation`
  - **REQ-154 使われ方の計測（画面と AI の使われ方を、PostHog に送って数える）**（上流）
    - 面: `env:WEB_UI_ANALYTICS`
    - PRM-451 利用の分析の鍵がなければ、core は分析を送らない。鍵があれば、app の公開と人の会話の返信の終わりを、決まったイベントのフィールドの横に会社・人・重複排除の印だけを運び、返信や app の文は載せずに報告し、リダイレクトを断り、送信に失敗しても公開や返信を失敗させず、自動化・AI どうし・停止・未完了・抑止された実行、再試行される失敗、実行がまだ続いているあいだの古いリースでの完了には何も送らない（上流、retired）—— 変異 0 本
    - PRM-452 Web UI の /me の応答は、利用の分析の設定を、サインインした人にだけ渡し、管理者がポータルの身元でその人になりすましているあいだは渡さず、そのなりすましのあいだに送られた回と承認の再生に、分析の抑止の印を付ける（上流、retired）—— 変異 0 本
    - PRM-1306 WEB_UI_ANALYTICS の読み取りは、値が無ければ analytics の module を渡さず許す origin も足さない。HTTPS の URL の module（試した cdn.example.com）を名指すと、その module と options を渡し、module の origin を script の、connect に並べた origin を接続の許す origin にする（AMATE）—— 変異 3 本
      - 検査 TST-3368 `plugins/web-ui/test/analytics-config.test.ts` `WEB_UI_ANALYTICS names the deployment's analytics module, its CSP origins and opaque options`
      - 検査 TST-3378 `plugins/web-ui/test/analytics-config.test.ts`
    - PRM-1307 WEB_UI_ANALYTICS の読み取りは、試した 6 つの形（// で始まる module、http の module、道の付いた connect の origin、一覧でない connect、知らない鍵、object でない配列）を、WEB_UI_ANALYTICS を名指す誤りで断る（AMATE）—— 変異 2 本
      - 検査 TST-3368 `plugins/web-ui/test/analytics-config.test.ts` `WEB_UI_ANALYTICS names the deployment's analytics module, its CSP origins and opaque options`
      - 検査 TST-3378 `plugins/web-ui/test/analytics-config.test.ts`
  - **REQ-155 エラーの報告（core・各 plugin・画面で起きた失敗を、Sentry に送る）**（上流）
    - 面: `dependency:@sentry/browser`、`dependency:@sentry/node`
    - PRM-1038 browserErrorConfig は、SENTRY_DSN だけなら何も返さない。SENTRY_BROWSER_DSN https://public@sentry.example.com/1 と GIT_SHA abc1234 なら、その DSN と release abc1234 を返し、tracesSampleRate は持たない。壊れた DSN・http の DSN・秘密を持つ DSN・公開の鍵の無い DSN・project でない道の DSN・query か fragment を持つ DSN は「public HTTPS DSN」で断る。SENTRY_BROWSER_TRACES_SAMPLE_RATE の 0.1 は 0.1 になり、2・-1・nope・空は付けない（上流）—— 変異 16 本
      - 検査 TST-2798 `plugins/web-ui/test/browser-errors.test.ts` `browser config is opt-in and does not expose a backend secret DSN`
      - 検査 TST-2799 `plugins/web-ui/test/browser-timing.test.ts` `browser trace sampling is opt-in, bounded, and omitted when zero`
    - PRM-1103 SENTRY_TRACES_SAMPLE_RATE を持たない試験の process の env を引き継ぎ、SENTRY_DSN を試験の受け口に向けて TRACED_REQUESTS を走らせる報告の run は、試験が SENTRY_TRACES_SAMPLE_RATE を足さないとき、"5" を足すとき、"0" を足すときのどれでも、code 0 で終わり、受け口には transaction が 0 件、誤りの event が 3 件届く。（AMATE）—— 変異 4 本
      - 検査 TST-3091 `test/error-reporting.test.ts` `tracing is off unless a valid sample rate is configured; errors still report`
      - 検査 TST-3092 `test/error-reporting.test.ts`
  - **REQ-166 監査の行を書く（どの操作を残し、書けなかった行をどう見せるか）**（AMATE、retired）
  - **REQ-167 監査の行は、書き込みに失敗しても黙って消えず、運用者が読むエラーログの audit の区分に出る**（AMATE）
    - PRM-1316 監査の行を書く Postgres に届かないとき、記録した監査の行 1 行について、エラーログに code audit_persist_failed の項が 1 つ残り、その項はその行の範囲を持つ（AMATE）—— 変異 3 本
      - 検査 TST-3390 `test/postgres-audit-log.test.ts` `pg audit log: a row that cannot be persisted lands in the error log instead of only the console`
      - 検査 TST-3406 `test/postgres-audit-log.test.ts`
  - **REQ-168 監査を書かない、状態を変える口は、減るだけの免除表に載り、表の行ごとに理由の節がある**（AMATE）
  - **REQ-169 状態を変える操作の監査の行は、作った人でなく操作した人を名指し、名指せないときはそのことを行に書く**（AMATE）
    - PRM-1318 internal:U1 が signalRun と withdrawRun で、DM の自分の回に差し込み（steer）と中断（abort）を送り、自分の待ち行列の別の回を引っ込めると、その 2 つの回の監査に run_steer・run_abort・run_withdraw の行がこの順に 1 行ずつ残り、どの行も internal:U1 を名指す（AMATE）—— 変異 4 本
      - 検査 TST-1922 `test/run-signal-route.test.ts`
      - 検査 TST-3392 `test/run-signal-route.test.ts` `aborting, steering and withdrawing a run each leave an audit row naming who did it`
  - **REQ-170 スキルを作業場に敷いたことと使ったことを監査に残し、usage-log の形で書き出せる**（AMATE）
    - PRM-1319 1 つの回の中で、ファイルを 1 つ持つスキル alpha を SKILL.md・SKILL.md・s.py の順に使うと、skills.use の監査の行は alpha の 1 行だけで、その行は via exec と、最初に使ったファイル SKILL.md を持つ（AMATE）—— 変異 3 本
      - 検査 TST-3393 `test/skills-use-audit.test.ts` `using a skill leaves one audit row per (skill, path), and names the file it reached for`
      - 検査 TST-3407 `test/skills-use-audit.test.ts`
    - PRM-1320 組織の管理者の GET /v1/admin/audit?format=usage-log は、同じ回の skills.materialize の行が until より前に、skills.use の行が until より後にあるスキルを、used true の行として書き出す（AMATE）—— 変異 2 本
      - 検査 TST-1200 `test/admin-audit-query.test.ts`
      - 検査 TST-3394 `test/admin-audit-query.test.ts` `usage-log: an until between the supply and its use still reports the skill as used`
  - **REQ-171 MCP の道具の呼び出しは、起こした範囲と回の id つきで監査に残る**（AMATE）
    - PRM-485 呼び出し元の文脈つきの MCP の道具の呼び出しは、呼び出し元の範囲のラベル（channel:C1）の下で mcp.call として監査され、その詳細に run id（run-7）、principal に呼び出し元（internal:U1）が入る（AMATE）—— 変異 2 本
      - 検査 TST-1853 `test/mcp-connectors.test.ts` `a tool call is audited against the scope that made it, and names its run`
      - 検査 TST-1869 `test/mcp-connectors.test.ts`
  - **REQ-172 資格情報の仲介は、使用の記録を利用権のある人にだけ書かせ、形の悪い頼みも頼んだ人の名で残し、断りと失敗を分ける**（AMATE）
    - PRM-1321 資格の仲介（brokerCredentialCall）は、資格 stripe を名指さない印の attacker が stripe を頼むと、403 を返し、stripe の使用の行を書かず、stripe と attacker を名指す credential.broker.denied の監査の行を 1 行残す（AMATE）—— 変異 2 本
      - 検査 TST-3395 `test/credential-broker.test.ts` `a caller who is not entitled cannot write a usage row against that credential`
      - 検査 TST-3408 `test/credential-broker.test.ts`
    - PRM-1322 資格の仲介（brokerCredentialCall）は、資格 stripe を名指す印の U1 が slug の形でない keychain:Stripe:cred1 を頼むと、400 を返し、使用の行を 1 行も書かず、資格の名でなく (malformed) と U1 を名指す監査の行を 1 行残す（AMATE）—— 変異 2 本
      - 検査 TST-3396 `test/credential-broker.test.ts` `a malformed slug leaves a trace under the caller, not under a credential`
      - 検査 TST-3408 `test/credential-broker.test.ts`
    - PRM-1323 資格の仲介（brokerCredentialCall）は、資格 stripe を名指す印の U1 が、止められた stripe を頼むと、404 を返し、status denied の stripe の使用の行を 1 行書く（AMATE）—— 変異 1 本
      - 検査 TST-3397 `test/credential-broker.test.ts` `a denial after entitlement still records the use`
      - 検査 TST-3408 `test/credential-broker.test.ts`
  - **REQ-173 受信箱の仕分けの下見は、モデルを呼ぶ前に、頼んだ人とループの名で監査に残す**（AMATE）
    - PRM-2006 ループの持ち主に仕分けの機能が開いていて、頼む人がそのループを管理できるとき、POST /v1/loops/:id/triage/preview に仕分けの決まりを送ると、下見を作る前に、頼んだ人とループを名指す監査の行が残る。仕分けの決まりの無い求めには 400 を返し、行は残らない（AMATE）—— 変異 3 本
      - 検査 TST-4580 `test/inbox-loops-browser.test.ts` `a triage preview is audited under the person who asked and the loop before any model is called`
      - 検査 TST-4581 `test/inbox-loops-browser.test.ts`
  - **REQ-174 権限で断った操作も、監査に残す**（AMATE、planned）
  - **REQ-175 サインインの方式（passkey・パスワード・メールのリンク）を、監査に残す**（AMATE、planned）
  - **REQ-195 起動から 5 分以内の DB の接続の時間切れは、reportBackendError から Sentry に送らない**（AMATE）
    - PRM-1280 SENTRY_DSN を試験の受け口に向けて起こした直後の報告の process（試験の process）で、reportFailure は、`timeout exceeded when trying to connect` と `Connection terminated due to connection timeout` の誤りの event を送らず、試した 3 つの失敗のうち `scheduler: tick` の event だけを送る（AMATE）—— 変異 3 本
      - 検査 TST-3330 `test/error-reporting.test.ts`
      - 検査 TST-3331 `test/error-reporting.test.ts` `real SDK does not send a database connect timeout raised right after start, but still sends other failures`
  - **REQ-196 MCP サーバを、署名つきの CLI で一覧・登録・削除する**（AMATE）
    - PRM-2007 組織の管理者が使うと、命令 scripts/mcp-servers.ts は、file から読んだ鍵（bearer token）で MCP サーバーを登録し、一覧に出し、削除する。add と list が画面に出す文に鍵は入らない。--yes の無い remove は誤りで終わり、サーバーは登録されたまま残る（AMATE）—— 変異 6 本
      - 検査 TST-4582 `test/mcp-servers-cli.test.ts` `the signed command registers, lists and removes an MCP server`
      - 検査 TST-4584 `test/mcp-servers-cli.test.ts`
    - PRM-2008 scripts/mcp-servers.ts の add は、違う秘密で署名したとき（HTTP 401）と、組織の管理者でない人として動かしたとき（HTTP 403）は、誤りで終わり、何も登録しない（AMATE）—— 変異 2 本
      - 検査 TST-4583 `test/mcp-servers-cli.test.ts` `the command changes nothing for a wrong signing secret or for a person who is not an administrator`
      - 検査 TST-4584 `test/mcp-servers-cli.test.ts`
  - **REQ-199 AMATE を起こし、外へ出す（起動の道具・公開の道具）**（AMATE、retired）
  - **REQ-200 起動の道具は、web-ui を建ててから core を起こし、core が /healthz に答えるのを上限の秒まで待ってから公開の口を待ち、無い Sentry・Slack の鍵は無しで起こすと言う**（AMATE）
    - PRM-1283 start-all.sh のポートを待つ関数は、本物の process として走らせると、渡したポートに渡した道（試したのは /healthz）を訊き、答えれば 0 を返し、何も答えないポートには、上限 3 秒を渡すと 5 秒以内に 1 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3335 `deploy/layers/amate/test/boot-readiness.test.ts`
      - 検査 TST-3336 `deploy/layers/amate/test/boot-readiness.test.ts` `the helpers do what the promises say, run as real processes`
  - **REQ-201 公開の道具は、サインインを求めない口を tailnet に出さない**（AMATE）
    - PRM-1284 expose.sh --check は、/auth/login がサインインなしで portal_session の cookie を渡すポートには、根がブラウザの問いに 302、API の問いに 401 を答えても（試したポート）、1 で終わる（AMATE）—— 変異 1 本
      - 検査 TST-3337 `deploy/layers/amate/test/expose.test.ts`
      - 検査 TST-3338 `deploy/layers/amate/test/expose.test.ts` `a bypassed portal is caught at /auth/login even when its surface disguises the root`
    - PRM-1285 expose.sh --check は、根がブラウザの問いに 302 とともに portal_session の cookie を渡すポートには 1 で終わり、根がブラウザの問いに 302、API の問いに 401 を答え、根も /auth/login も session の cookie を渡さないポートには、`safe to expose` と言って 0 で終わる（AMATE）—— 変異 2 本
      - 検査 TST-3337 `deploy/layers/amate/test/expose.test.ts`
      - 検査 TST-3339 `deploy/layers/amate/test/expose.test.ts` `a playground whose surface redirects the root looks like a sign-in, and is still refused`
      - 検査 TST-3340 `deploy/layers/amate/test/expose.test.ts` `a portal that really sends the browser to sign in sets no session cookie, so it passes`
      - 検査 TST-3341 `deploy/layers/amate/test/expose.test.ts` `a portal that sends a browser to sign in and refuses the API may be exposed`
  - **REQ-208 AMATE の本体は、env で決める設定が入っていないとき、決めた既定の値で動く**（上流）
    - PRM-442 8 つの真偽値の core 設定が環境にないとき、core の設定は ALLOW_UNAUTHENTICATED_CORE、CAPABILITY_TOKEN_COMPRESSION、REQUIRE_SIGNED_PORTAL_IDENTITY、SURFACE_DEBUG_FOOTER を切り、BACKGROUND_WORK_ENABLED、PI_CAPTURE_REQUESTS、SEED_SKILLS、SUGGESTED_ACTIVITIES_ENABLED を入れたままにする（AMATE）—— 変異 2 本
      - 検査 TST-1705 `deploy/layers/amate/test/setting-defaults.test.ts` `with its env unset, each of the 8 core boolean settings takes its decided default`
      - 検査 TST-1707 `deploy/layers/amate/test/setting-defaults.test.ts`
    - PRM-443 25 の数値の core 設定が環境にないとき、core の設定は、試験が固定する既定値を使う。たとえば、リースが 120000 ms、試行が 3 回、ワーカーが 16 で、秒の設定はミリ秒に直し、心拍の間隔はリースの 3 分の 1 の 40000 ms である（AMATE）—— 変異 4 本
      - 検査 TST-1706 `deploy/layers/amate/test/setting-defaults.test.ts` `with its env unset, each of the 25 core numeric settings takes its decided default, seconds converted to ms`
      - 検査 TST-1707 `deploy/layers/amate/test/setting-defaults.test.ts`
    - PRM-1052 loadConfig は、productionEnv に DATABASE_URL "postgres://u:p@h/db" を足した上で、ORG_ID が ""、" "、"\n"、"\t" のときに、ORG_ID を与えないときと同じ orgId を返す。（上流）—— 変異 1 本
      - 検査 TST-2832 `test/config.test.ts` `an env set to nothing falls back to the default, because ?? does not catch the empty string`
    - PRM-1055 loadConfig は、productionEnv に DATABASE_URL "postgres://u:p@h/db" を足した上で、DATA_DIR だけを ""、" "、"\n"、"\t" のそれぞれにすると dataDir に resolve("./data") を返し、SKILLS_SEED_DIR だけをその 4 つのそれぞれにすると skillsSeedDir に resolve("./skills-seed") を返す。productionEnv を与えずに呼んだ loadConfig は、pluginSkillDirs に env に応じて次の値を返す。
  - PLUGIN_SKILLS_DIRS "plugins/onboarding/skills, custom/skills" だけの env には [resolve("plugins/onboarding/skills"), resolve("custom/skills")]
  - PLUGIN_SKILLS_DIRS "0" だけの env には []
  - この repository の根で走らせ、plugins の下で skills の dir を持つのが plugins/onboarding だけのとき、空の env {} には [resolve("plugins/onboarding/skills")]（上流）—— 変異 5 本
      - 検査 TST-2832 `test/config.test.ts` `an env set to nothing falls back to the default, because ?? does not catch the empty string`
      - 検査 TST-2840 `test/config.test.ts` `plugin skill directories can be overridden or disabled`
  - **REQ-209 AMATE の本体は、env で入れた設定の値を、その値のまま使う（数は数のまま）**（上流）
    - PRM-444 31 の数値の core 設定と、31 の sandbox 設定と、9 の配備の提供元設定のそれぞれを環境で 7001 にすると、設定は 7001 を使い、秒や時間の設定はミリ秒に掛けて使う。SANDBOX_TIMEOUT_SEC 7001 は 11 の sandbox の提供元すべてに届き、PORTER_DEPLOY_PROJECT_ID 41 と PORTER_DEPLOY_CLUSTER_ID 42 は、sandbox と配備で同じ Porter の API URL をつくり、AWS_DEPLOY_SNAPSHOT_INTERVAL_MS は 90000 を保ち、7001 は 60000 を下限に引き上げる（AMATE）—— 変異 6 本
      - 検査 TST-1708 `deploy/layers/amate/test/setting-effects.test.ts` `with each numeric setting set in the env, the config uses that number: 31 core settings with seconds and hours converted to ms, 31 sandbox and 9 deploy provider settings, SANDBOX_TIMEOUT_SEC on all 11 sandbox providers, the two Porter ids forming the sandbox and deploy API URLs, and the AWS deploy snapshot interval floored at one minute`
      - 検査 TST-1711 `deploy/layers/amate/test/setting-effects.test.ts`
    - PRM-1050 loadConfig は、DEPLOY_PROVIDER "porter"、PORTER_DEPLOY_PROJECT_ID "7"、PORTER_DEPLOY_CLUSTER_ID "9"、PORTER_DEPLOY_API_TOKEN "tok"、PORTER_DEPLOY_APPS_DOMAIN "apps.example.com"、PORTER_SANDBOX_IMAGE "localhost:5000/qm-sandbox:latest" を与えられ、PORTER_DEPLOY_RUNNER_IMAGE を与えられないとき、porterDeploy.runnerImage に "localhost:5000/qm-sandbox:latest" を返す。（上流）—— 変異 1 本
      - 検査 TST-2830 `test/config.test.ts` `the deploy runner image falls back to the sandbox image`
    - PRM-1051 loadConfig は、productionEnv に DATABASE_URL "postgres://u:p@h/db" を足した上で、AWS_SANDBOX_S3_PREFIX が " value\n" なら awsSandbox.s3Prefix に "value" を返し、"  " なら undefined を返す。（上流）—— 変異 2 本
      - 検査 TST-2831 `test/config.test.ts` `every S3 identifier is read past the whitespace a secret store adds`
    - PRM-1056 loadConfig は、SMOLMACHINES_TOKEN "smk_test"、SMOLMACHINES_AUTOSTOP_SEC "900"、EGRESS_PROXY_URL "https://proxy.example.com"、SMOLMACHINES_SNAPSHOT_INTERVAL_SEC "300" と一緒に SMOLMACHINES_SNAPSHOT_S3_BUCKET "qm-home-snapshots" を与えると、smolmachinesSandbox.snapshotS3Bucket に "qm-home-snapshots" を返す。SMOLMACHINES_TOKEN "smk_test" だけを与えると undefined を返す。（上流、retired）—— 変異 0 本
    - PRM-1405 本体は、AWS でアプリを公開する設定を、書いたとおりに読む。`AWS_DEPLOY_DATA_BUCKET`・`AWS_DEPLOY_DATA_PREFIX`・`AWS_DEPLOY_DATA_ROLE_ARN`・`AWS_DEPLOY_EXEC_ROLE_ARN`・`AWS_DEPLOY_IMAGE_VERSION`・`AWS_DEPLOY_PROFILE` と、カンマ区切りの `AWS_DEPLOY_EGRESS_CONNECTORS`（空の項目は捨てる）は、入れなければ値なし。`AWS_DEPLOY_IMAGE` は、入れなければ `qm-microvm-sandbox`。公開先の地域は `AWS_DEPLOY_REGION`・`AWS_REGION`・`AWS_DEFAULT_REGION` のうち先に入っているもの、どれも無ければ `us-west-2`。AWS のサンドボックスの地域も、後ろの 3 つを同じ順で使う。（AMATE）—— 変異 8 本
      - 検査 TST-3497 `deploy/layers/amate/test/setting-deploy-env.test.ts` `the AWS app-publishing settings hold what their environment variables say, and the region falls back from the publishing one to AWS_REGION, AWS_DEFAULT_REGION and us-west-2`
      - 検査 TST-3538 `deploy/layers/amate/test/setting-deploy-env.test.ts`
    - PRM-1406 本体は、`ECS_CONTAINER_METADATA_URI_V4` と `FLY_REGION` を Fly での公開の設定に、前後の空白を除いた `PORTER_SANDBOX_NAME_PREFIX` を Porter での公開とサンドボックスの両方の設定に入れ、入れていないものは値なしにする。（AMATE）—— 変異 3 本
      - 検査 TST-3498 `deploy/layers/amate/test/setting-deploy-env.test.ts` `the Fly and Porter app-publishing settings hold what their environment variables say and are absent when unset`
      - 検査 TST-3538 `deploy/layers/amate/test/setting-deploy-env.test.ts`
    - PRM-1407 `DEPLOY_PROVIDER=render` のとき、`deploySettings` は、前後の空白を除いた `RENDER_API_KEY` と `RENDER_WORKSPACE_ID` を持ち、この 2 つのどちらかが無いか空白だけのときは、その設定を名指して断る。（AMATE）—— 変異 4 本
      - 検査 TST-3499 `deploy/layers/amate/test/setting-deploy-env.test.ts` `the Render app-publishing settings hold the trimmed key and workspace their environment variables name`
      - 検査 TST-3500 `deploy/layers/amate/test/setting-deploy-env.test.ts` `publishing apps on Render is refused with the name of the setting that is missing or blank`
      - 検査 TST-3538 `deploy/layers/amate/test/setting-deploy-env.test.ts`
    - PRM-1408 `loadConfig` は、Render の地域を `RENDER_REGION` にする。公開したアプリの地域は、前後の空白を除いた `RENDER_APP_REGION`、入っていなければ Render の地域にし、どちらも無ければ `oregon` にする。（AMATE、retired）—— 変異 0 本
    - PRM-1433 10 の sandbox の提供元（Agent37・AWS・ローカル・DigitalOcean・E2B・Modal・Porter・Smolmachines・Sprites・Superserve）の 39 の設定のうち、36 は未設定なら提供元の設定に現れず、AWS の地域は未設定なら us-west-2、AWS のイメージは未設定なら qm-microvm-sandbox になる。この 38 は、値を入れるとその提供元の設定に届き、AWS_SANDBOX_REGION は AWS_REGION より優先される。SANDBOX_BACKEND が porter のとき、KUBERNETES_SERVICE_HOST があれば Porter の sandbox の API の場所が決まったとみなし、core は設定を受け入れる（AMATE）—— 変異 24 本
      - 検査 TST-3542 `deploy/layers/amate/test/setting-text-values.test.ts` `each of 39 text settings of 10 sandbox providers is absent when unset, except the AWS region and image which have a default, and reaches its provider's settings when set`
      - 検査 TST-3602 `deploy/layers/amate/test/setting-text-values.test.ts`
    - PRM-1434 PORTER_DEPLOY_PROJECT_ID が 7、PORTER_DEPLOY_CLUSTER_ID が 9 のとき、Porter の sandbox の API の住所は、PORTER_DEPLOY_URL が未設定なら https://dashboard.porter.run/api/v2/alpha/projects/7/clusters/9 になり、PORTER_DEPLOY_URL を入れると末尾の斜線を除いたその住所から始まり、PORTER_SANDBOX_BASE_URL も入れるとその値だけになる（AMATE）—— 変異 4 本
      - 検査 TST-3543 `deploy/layers/amate/test/setting-text-values.test.ts` `the Porter API address starts at PORTER_DEPLOY_URL, or at dashboard.porter.run when it is unset, and PORTER_SANDBOX_BASE_URL replaces the whole address`
      - 検査 TST-3602 `deploy/layers/amate/test/setting-text-values.test.ts`
    - PRM-1435 core は環境を読むとき、DATABASE_POOL_URL・DATABASE_POOL_CA_CERT・GIT_SHA・PI_MODEL・PI_TITLE_MODEL・SUGGESTED_ACTIVITIES_CONTEXT が無ければ、プール経由の DB の住所とその CA 証明書・ビルドの commit・既定のモデル・題のモデル・活動の提案の文脈を未設定のままにし、OPENROUTER_BASE_URL が無ければ OpenRouter の住所を替えず、DEPLOY_GIT_DIR が無ければアプリの Git をデータの置き場の下の deploy-git に置き、SECRETS_BACKEND が無ければ秘密を環境から読み、SECRETS_PREFIX が無ければ接頭辞を空にする。10 のどれも、値を入れるとその値を使う（AMATE）—— 変異 8 本
      - 検査 TST-3544 `deploy/layers/amate/test/setting-text-values.test.ts` `each of 10 core text settings takes its default when unset and its value when set`
      - 検査 TST-3602 `deploy/layers/amate/test/setting-text-values.test.ts`
    - PRM-1440 loadConfig は、S3_REGION の前後の空白を除いた値を使い、空白だけの値なら地域を未設定のままにする（AMATE）—— 変異 2 本
      - 検査 TST-2831 `test/config.test.ts` `every S3 identifier is read past the whitespace a secret store adds`
      - 検査 TST-3346 `test/config.test.ts`
    - PRM-1444 パートナーチャットを設定した配備で、loadConfig は GENERIC_CHAT_LABEL を呼び名に、GENERIC_CHAT_MARK を印に使う。印が未設定なら付けず、SVG の path の値でない印（試したのはスクリプトを含む svg の要素）は断る（AMATE）—— 変異 4 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-3554 `test/generic-chat-surface.test.ts` `generic-chat config requires the url, secret and issuer together`
    - PRM-1475 外への通信の門は 127.0.0.1 の 48081 番で待ち受け、AUTHZ_PORT があればその番号で待ち受ける（AMATE）—— 変異 3 本
      - 検査 TST-3596 `deploy/layers/amate/test/setting-entry-values.test.ts` `the outbound-traffic gate listens on loopback port 48081, or on AUTHZ_PORT when set`
      - 検査 TST-3607 `deploy/layers/amate/test/setting-entry-values.test.ts`
  - **REQ-212 AMATE の本体は、サンドボックスの基盤や Dropbox の口を選んだのにその秘密が無いと、無い秘密を名指して起動を断り、選んでいなければ求めない**（上流）
    - PRM-447 core の起動は、sandbox のバックエンド・e2b か Porter の配備提供元・Dropbox のクライアント id のいずれかが設定され、その秘密が欠けているとき、11 の sandbox と OAuth の秘密のそれぞれを名指し、秘密が設定されているとき、それを有効にするものがないとき、またはこれらの設定のほかが有効なときは、どれも名指さない（AMATE）—— 変異 11 本
      - 検査 TST-1716 `deploy/layers/amate/test/setting-secret-gates.test.ts` `core boot names each of 11 sandbox and OAuth secrets when its sandbox backend, the e2b or Porter deploy provider or the Dropbox client id is set and the secret is missing, and names none of them when the secret is set, when nothing turns it on, or when another of these settings is on`
      - 検査 TST-1717 `deploy/layers/amate/test/setting-secret-gates.test.ts`
  - **REQ-214 配備の設定の file に型や範囲の外の値を書くと、cli はその欄を名指して読み込みを断り、正しい値なら通す**（上流）
    - PRM-449 CLI は、配備設定の 37 の欄のそれぞれと、その検査の各条件について、型や範囲の外の欄を持つ qm.config.jsonc を、その欄を名指して断り、その欄の別の妥当な値は受け入れ、これらの欄のほかは名指さない（AMATE）—— 変異 28 本
      - 検査 TST-1720 `deploy/layers/amate/test/setting-qm-config.test.ts` `the CLI refuses a qm.config.jsonc whose field is outside its type or range, naming that field, for each of 37 fields of the deployment config and each condition of its check; accepts another valid value for it; and names no other of these fields`
      - 検査 TST-1721 `deploy/layers/amate/test/setting-qm-config.test.ts`
    - PRM-1078 `loadConfigAt` は `imageOverrides: { core: "ghcr.io/x:1" }` を書いたとおりに読む。`updateConfigStrings` は道 `imageOverrides` に対して `// deployment` を残し、渡された `registry.fly.io/acme-core@sha256:` の digest を `imageOverrides.core` に書く。`imageOverrides.core` が `"example.test/core:custom"` のとき、`renderConfigErrors` は `/remove imageOverrides/` を返す。（上流）—— 変異 4 本
      - 検査 TST-2945 `cli/test/render-services.test.ts` `Render uses Git builds for all services and rejects image overrides`
      - 検査 TST-2949 `cli/test/config.test.ts` `env (per-service) and imageOverrides validate by service name`
      - 検査 TST-2954 `cli/test/config.test.ts` `updateConfigStrings preserves JSONC while recording immutable service pins`
    - PRM-1411 CLI は、そろった AWS の配備の file を受け入れ、`aws` の塊、`aws.networking`、`aws.services`、使うと書いたサービスの項目、項目の `ecrRepository`・`ecsService`・`cpu`・`memory`、`aws.deploymentState` の 2 つのうちのどれかが無い file を、無いところを名指して断る。（AMATE）—— 変異 6 本
      - 検査 TST-3504 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `the CLI refuses an AWS deployment file that leaves out the aws block or a required part of it, naming that part`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
    - PRM-1432 CLI は、`env.core` か `secretEnv.core` に `SECURITY_SCREEN_BACKEND` を書いた配備の file を、`securityScreen` が管理していると告げて断る。（AMATE）—— 変異 2 本
      - 検査 TST-3532 `deploy/layers/amate/test/setting-qm-config-reach.test.ts` `the CLI refuses SECURITY_SCREEN_BACKEND in env.core or secretEnv.core, naming securityScreen as its owner`
      - 検査 TST-3539 `deploy/layers/amate/test/setting-qm-config-reach.test.ts`
  - **REQ-265 S3 に置く店は、消した塊を読めなくし、古い塊だけを掃き、受け渡しの塊に期限の規則を置き、大きな中身を分けて送って送りに失敗すると送りかけを捨て、道具の出力を設定した宛先と道に置く**（上流）
    - PRM-553 偽の S3 クライアントで、S3 blob 受け渡し保存先の ../etc/passwd の open と delete は、S3 にコマンドを送らず、sweep(5000) は 60 秒前に置いた blob だけを消して 1 を返し、新しい transfer/<blobId> だけを唯一のキーとして残す（上流）—— 変異 2 本
      - 検査 TST-1959 `test/blob-transfer.test.ts` `s3: a malformed blobId never touches S3 (anti-traversal guard)`
      - 検査 TST-1960 `test/blob-transfer.test.ts` `s3: sweep deletes only blobs older than the cutoff, by LastModified`
    - PRM-554 偽の S3 クライアントで、S3 blob 受け渡し保存先の、ライフサイクルの設定のないバケットへの ensureExpiry(1) は true を返し、接頭辞 transfer/ に絞った、1 日後にオブジェクトを失効させる有効な規則 qm-transfer-expiry を置く。ensureExpiry(2) は別の ID の規則を保ち、2 日後に失効する qm-transfer-expiry の規則を 1 つ残す。ensureExpiry(3) の後は、qm-transfer-expiry の規則が Expiration {Days: 3} と AbortIncompleteMultipartUpload {DaysAfterInitiation: 3} を持つ（上流）—— 変異 3 本
      - 検査 TST-1961 `test/blob-transfer.test.ts` `s3 ensureExpiry installs a transfer-prefix lifecycle rule on a bucket with no existing config`
      - 検査 TST-1962 `test/blob-transfer.test.ts` `s3 ensureExpiry preserves unrelated rules and replaces only its own (idempotent)`
      - 検査 TST-1963 `test/blob-transfer.test.ts` `s3: ensureExpiry also reaps incomplete multipart uploads (invisible to ListObjects)`
    - PRM-555 偽の S3 クライアントで、S3 の永続バイト保存先は、17 MiB のストリームを、本文を連結すると入力になる 2 つの UploadPart コマンドとして置き、その大きさと sha256 を返し、UploadPart が network down を投げると、次の 4 バイトの put は network down で拒まれ、最後に送るコマンドは AbortMultipartUpload である（上流）—— 変異 2 本
      - 検査 TST-1964 `test/durable-s3-file-stream.test.ts` `S3 fallback streams large parts and aborts on transfer failure`
    - PRM-556 sandboxBackend local、snapshotStore s3、bucket qm-storage、region us-east-1、endpoint http://minio.internal:9000 で s3Prefix なしのとき、buildApp が接頭辞 tool-output/test/ のために作る道具の出力のバイト保存先への 20 バイトの完全な道具の出力の put は、sizeBytes 20 を返し、それぞれ host minio.internal の道 /qm-storage/tool-output/test/<blobKey> への 3 つの S3 の求めを送る（上流）—— 変異 1 本
      - 検査 TST-1965 `test/render-tool-output-wiring.test.ts` `parked tool output uses the configured S3 endpoint and bucket path`
  - **REQ-266 管理の CLI は、AWS の運用者の秘密を、配備の借りを持つ間に Secrets Manager の在る器にだけ書き、器を作らない**（上流）
    - PRM-563 偽の aws CLI と DynamoDB の現行の配備マニフェストで、awsSecretsPush は、必要な運用者の秘密の数だけ secretsmanager put-secret-value を全体で呼び、最初の dynamodb put-item は最初の put-secret-value より前に、最後の put-secret-value は最初の ecs update-service より前に、それは後の最初の ecs describe-services より前に、それは最初の dynamodb delete-item より前に来て、その呼び出しには ecs update-service --cluster acme-qm --service acme-core --force-new-deployment が含まれる。マニフェストがないとき、put-secret-value が AccessDeniedException で失敗するとそのエラーで拒み、ResourceNotFoundException で失敗すると、秘密を押す前に描き出した Terraform を適用するよう運用者に伝えて拒み、どちらでも create-secret を呼ばない（上流）—— 変異 2 本
      - 検査 TST-1977 `cli/test/aws.test.ts` `AWS secret rotation holds the deploy lease across the complete write set`
      - 検査 TST-1978 `cli/test/aws.test.ts` `secrets push never creates secret containers outside Terraform`
  - **REQ-399 署名と能力の秘密を切り替えるあいだ、前の秘密でも確かめる**（上流）
    - 面: `env:CORE_SIGNING_SECRET_PREVIOUS`、`env:CAPABILITY_SECRET_PREVIOUS`
    - PRM-1286 能力の秘密とその前の秘密、入口と分け合う秘密とその前の秘密を渡して起こした本体（試験の本体）で、GET /v1/apis は、前の能力の秘密で署名した能力の印には 200 を、前の分け合う秘密で署名した能力の印には 401 を返す。loadConfig は、CAPABILITY_SECRET なしに CORE_SIGNING_SECRET_PREVIOUS か CAPABILITY_SECRET_PREVIOUS を置いた設定を断る（AMATE）—— 変異 3 本
      - 検査 TST-3342 `test/capability-secret-isolation.test.ts`
      - 検査 TST-3343 `test/capability-secret-isolation.test.ts` `accepts a capability signed with the previous capability secret during rotation, never the previous source secret`
      - 検査 TST-3344 `test/config.test.ts` `rotating with a previous secret requires a separate CAPABILITY_SECRET`
    - PRM-1287 入口と分け合う秘密とその前の秘密、能力の秘密とその前の秘密を渡して起こした本体（試験の本体）で、入口の署名を付けた GET /v1/auth/broker/host-tenant は、いまの分け合う秘密か前の分け合う秘密で署名すると 200 を、前の能力の秘密で署名すると 401 を返す（AMATE）—— 変異 2 本
      - 検査 TST-3342 `test/capability-secret-isolation.test.ts`
      - 検査 TST-3345 `test/capability-secret-isolation.test.ts` `accepts a source-signed request under the previous source secret during rotation`
- **REQ-157 画面と API（web-ui・admin・外から使う口）**（上流）
  - PRM-1218 GET /v1/web/desktop/download は、サインインの無い求めにも、https://github.com/yc-software/qm/releases の配布の一覧が名指す installer を、大きさと sha256 が一覧と合ったときだけ 200 で返し、検証できないときは 503 を返す（検証していない物は渡さない）（AMATE）—— 変異 3 本
    - 検査 TST-3240 `test/desktop-download.test.ts` `every download serves the verified installer or a 503`
    - 検査 TST-3241 `test/desktop-download.test.ts`
  - PRM-1219 /v1/app-return の経路は、state と、同じサイトの道（試した /settings）の returnTo を渡すと、303 で qm://connection/callback へ送り、その state と、returnTo の道に returnTo の composioReturn と求めの status・error を付けた returnTo を渡す（試した token と code は付けない）。returnTo が https://evil.example/ か //evil.example/ のときは 400 を返す（AMATE）—— 変異 4 本
    - 検査 TST-3242 `test/app-return.test.ts` `a finished app sign-in reopens the app with its attempt, context and outcome only`
    - 検査 TST-3243 `test/app-return.test.ts`
  - PRM-1550 Markdown を画面に出す前に洗う設定は、script の印、出来事で動く属性、javascript の link など、試した仕込み方を取り除き、ふつうの link・コード・埋め込みの画像・数式は残す。共有の写しの設定は、画像、作業場の file への link の行き先、SVG の図の中の link の行き先も取り除く。共有の写しでないときは、作業場の file への link は、file の一覧からのダウンロードに変わる（上流）—— 変異 3 本
    - 検査 TST-3867 `plugins/web-ui/test/markdown-sanitize.test.ts` `strips every script-bearing vector marked would otherwise pass through`
    - 検査 TST-3868 `plugins/web-ui/test/markdown-sanitize.test.ts` `preserves ordinary links (target=_blank), code fences, and inline PNG images`
    - 検査 TST-3869 `plugins/web-ui/test/markdown-sanitize.test.ts` `preserves KaTeX math output (visible render + MathML annotation)`
    - 検査 TST-3870 `plugins/web-ui/test/markdown-sanitize.test.ts` `shared Markdown preserves formatting without media or private file links`
    - 検査 TST-3871 `plugins/web-ui/test/markdown-sanitize.test.ts` `turns sandbox workspace links into real file-library downloads`
  - PRM-1551 会話に出る試し場は、道具の成功した結果から作る。失敗した結果と、試し場に似せて書いた文からは試し場を出さず、同じ試し場は 1 回だけ出す。設定の札は、札の道具の結果からだけ作り、知らない種類の結果からは札を出さない（上流）—— 変異 2 本
    - 検査 TST-3872 `plugins/web-ui/test/playground.test.ts` `playgrounds come only from typed successful tool results`
    - 検査 TST-3873 `plugins/web-ui/test/setup-cards.test.ts` `only successful card tool results become setup cards`
  - PRM-1559 共有の写しの頁が画像について決める規則は、頁に埋め込まれた画像、アプリの部品の置き場、その写しの file だけを許す。サイト全体と API は許さず、アプリを置いた道（/qm など）も保つ（上流）—— 変異 2 本
    - 検査 TST-3887 `plugins/web-ui/test/shared-image-policy.test.ts` `shared diagrams only load inline images, assets and this share's files on http://127.0.0.1:41234`
    - 検査 TST-3888 `plugins/web-ui/test/shared-image-policy.test.ts` `shared diagrams only load inline images, assets and this share's files on https://chat.example.com`
    - 検査 TST-3889 `plugins/web-ui/test/shared-image-policy.test.ts` `shared diagrams only load inline images, assets and this share's files on http://localhost:8144`
    - 検査 TST-3890 `plugins/web-ui/test/shared-image-policy.test.ts` `shared image policy preserves a deployment base path`
  - PRM-1560 数式を描く部品やコードに色を付ける部品を読み込むまでは、数式とコードを、記号を無害にした文のまま出す。それまでのコードの部品の代わりは、どの言語も知らないと答え、言語の登録を受けても失敗しない（上流）—— 変異 3 本
    - 検査 TST-3891 `plugins/web-ui/test/lazy-libs.test.ts` `katex facade renders math as escaped text before the real library loads`
    - 検査 TST-3892 `plugins/web-ui/test/lazy-libs.test.ts` `hljs facade highlights as escaped plain text before the real library loads`
    - 検査 TST-3893 `plugins/web-ui/test/lazy-libs.test.ts` `hljs facade reports no language pre-load, so code-block takes the auto path`
    - 検査 TST-3894 `plugins/web-ui/test/lazy-libs.test.ts` `stub grammar registration is a safe no-op`
  - PRM-1561 HTML の file の下見は、スクリプトを動かすことだけを許した枠の中で開き、ほかの許しは与えない。読む人が畳んだ下見は、描き直しても畳んだままになる（上流）—— 変異 2 本
    - 検査 TST-3895 `plugins/web-ui/test/html-preview.test.ts` `an HTML attachment previews in a sandboxed frame and stays folded once the reader folds it`
  - PRM-1686 ブラウザが portal に記憶を忘れるよう求めたとき、その DELETE の本文は、欠けずに本体へ届く。ブラウザが長さを言わずに分けて送ったときも同じ（上流）—— 変異 2 本
    - 検査 TST-4116 `plugins/portal/test/delete-body.test.ts` `forgetting a memory fact reaches core with its body`
    - 検査 TST-4117 `plugins/portal/test/delete-body.test.ts` `a chunked DELETE body reaches core whole`
  - PRM-1687 portal は、URL として読めないアドレスへの求めに 400 bad_request を返す。/healthz には、本体が 200 を返しているあいだは、変わらず 200 を返す（上流）—— 変異 2 本
    - 検査 TST-4118 `plugins/portal/test/malformed-target.test.ts` `a request target that is not a parseable URL gets 400 instead of a server error`
    - 検査 TST-4119 `plugins/portal/test/malformed-target.test.ts` `an ordinary path is still routed after the target check`
  - PRM-1688 サインアウトの後に出る頁には、決めてあるアシスタントの名前と、サインインへのリンクと、港の絵が出る。portal は、その絵をサインインなしで返し、ブラウザや途中の置き場が取っておくことを許す（上流）—— 変異 4 本
    - 検査 TST-4120 `plugins/portal/test/page-scene.test.ts` `portal pages show the desktop harbour scene, served without a session`
  - PRM-1689 /ios は、サインインなしで、iPhone のアプリをこの配備に決めた公開のアドレスで開く頁を返す。求めに書かれた相手の名が違っても、それがアプリ用のドメインの中の名でなければ、このアドレスは変わらない。入れるための頁が決めてあれば、そこへのリンクも出す。頁に入っている script は、その頁の content security policy が許す物（上流）—— 変異 3 本
    - 検査 TST-4121 `plugins/portal/test/ios-link.test.ts` `/ios opens the app at this deployment's public origin without signing in, whatever the Host header`
  - **REQ-158 共通の見た目（テーマ・部品）**（上流）
    - PRM-1308 取り込んだ配色は、背景の暗い端末の配色（試した Solarized Dark）では暗い表示を入れて、その背景と文字の色を --background と --foreground にし、背景を明るい色に替えると暗い表示を切り、light と宣言した VS Code のテーマでは、背景が暗くても暗い表示を切る（AMATE）—— 変異 4 本
      - 検査 TST-3369 `plugins/web-ui/test/theme-import.test.ts` `a dark terminal palette turns dark mode on; a light one turns it off`
      - 検査 TST-3370 `plugins/web-ui/test/theme-import.test.ts` `a VS Code theme's declared type wins over guessing from the background`
      - 検査 TST-3379 `plugins/web-ui/test/theme-import.test.ts`
    - PRM-1309 公開アプリの枠は、portal の origin から chat の iframe が送った配色（qm:theme）を当てて、dark の値で color-scheme を dark か light にし、試したほかの origin（attacker.example.com）からの配色と app の iframe からの配色は当てず、色として読めない値（試した `bad`）も当てない（AMATE）—— 変異 4 本
      - 検査 TST-3371 `plugins/web-ui/test/app-shell-theme.test.ts` `the app bar accepts the chat palette only from its portal iframe, even while closed`
      - 検査 TST-3380 `plugins/web-ui/test/app-shell-theme.test.ts`
  - **REQ-161 言葉（多言語）**（AMATE、retired）
  - **REQ-162 口のエラーの形（壊れた本文は 400、無い資源は 404）**（上流）
    - PRM-405 形の崩れた本文の求めには 400 を返し、無い資源や route への求めには 404 を返し、黙った 200 や 500 は返さない（上流）—— 変異 1 本
      - 検査 TST-1610 `test/api-validation.test.ts` `malformed request bodies are 400`
      - 検査 TST-1611 `test/api-validation.test.ts` `unknown resources are 404, not silent 200 or 500`
  - **REQ-163 口のエラーの文の言葉（画面に渡る文は訳がある）**（AMATE）
    - PRM-406 route が画面に渡しうるすべてのメッセージ・理由・エラーは、日本語の訳があるか、記録した未訳の一覧に載っていて、その一覧は減る一方であり、歩きが床より少ない route ファイルやメッセージにしか届かないときは、通さずに止まる（AMATE）—— 変異 2 本
      - 検査 TST-1612 `deploy/layers/amate/test/core-message-ja.test.ts` `the walk reaches every route file and the messages they send, so this gate cannot pass by looking at nothing`
      - 検査 TST-1613 `deploy/layers/amate/test/core-message-ja.test.ts` `every message a route can hand a screen is translated, or is recorded as not yet translated`
      - 検査 TST-1614 `deploy/layers/amate/test/core-message-ja.test.ts` `the recorded list only shrinks, and every entry in it is still a message a route sends untranslated`
      - 検査 TST-1615 `deploy/layers/amate/test/core-message-ja.test.ts`
  - **REQ-164 口の版（/v1 の道と、版を変えるときの決まり）**（上流、planned）
  - **REQ-191 日本語の IME で変換を確定する Enter では、送らない**（AMATE）
    - PRM-1009 Enter の keydown は、isComposing を運ぶとき、compositionstart の 100 ms から 25 s 後で間に compositionend がないとき、compositionend の 1 ms 後のときに、IME の変換の確定と数え、compositionstart の 30 s 後には数えなくなる。開いた composition の 100 ms 後には、暗黙の送信の防止は Enter の既定の動作を妨げて true を返し、Tab、Escape、ArrowDown、a には触れない（AMATE）—— 変異 1 本
      - 検査 TST-2679 `plugins/web-ui/test/ime-composition.test.ts`
      - 検査 TST-2680 `plugins/web-ui/test/ime-composition.test.ts` `Enter that confirms an IME conversion is not a plain Enter`
      - 検査 TST-2681 `plugins/web-ui/test/ime-composition.test.ts` `an open composition holds back the keys that would confirm it`
      - 検査 TST-2682 `plugins/web-ui/test/ime-composition.test.ts` `Safari ends the composition before the confirming keydown and is still caught`
      - 検査 TST-2683 `plugins/web-ui/test/ime-composition.test.ts` `a composition abandoned mid-flight expires instead of killing Enter forever`
      - 検査 TST-2684 `plugins/web-ui/test/ime-composition.test.ts` `a long but genuine composition is not cut short`
      - 検査 TST-2685 `plugins/web-ui/test/ime-composition.test.ts` `the latch clears on blur without waiting out the 30s expiry`
      - 検査 TST-2686 `plugins/web-ui/test/ime-composition.test.ts` `the implicit-submit guard only ever suppresses Enter`
  - **REQ-193 日付と数値は、アプリの言語の書式で出す**（AMATE）
    - PRM-2009 便の日付と時刻は、ブラウザの言語ではなく、アプリで選んだ言語の書き方で出る。選んでいないとき、ブラウザがイギリス英語ならイギリスの書き方で、アプリに無い言語（試したのはフランス語）なら英語の書き方で出る（AMATE）—— 変異 5 本
      - 検査 TST-4585 `plugins/web-ui/test/locale-format-ja.test.ts` `dates follow the app's language, whatever language the browser asks for`
      - 検査 TST-4586 `plugins/web-ui/test/locale-format-ja.test.ts`
  - **REQ-194 上流に無い画面は、日本語以外の言語では英語を出す**（AMATE）
  - **REQ-216 web-ui の UI のキャンバス（AI が描く画面）を、本人だけに今の版で出し、観測と留めの結果を本人として返す**（上流）
    - PRM-453 UI の canvas の script route は、版 4 の canvas の版 4 には 200 でその script を返し、版 3 には 409 を返す。script・canvas の読み・observe の route は、なりすましたセッションに 403 を返す。本文に mallory を名指す observe の POST と pin の POST は、サインインした principal つきで core に届く。fitSnapshot は収まるスナップショットに触れず、6000 バイトの枠では html にだけ truncated の印を付けて css を保ち、200 バイトの枠では html・css・sessions・screenshot の順に印を付け、そのつど枠に収める。canvas の取得が進行中のあいだの 5 回の再描画は、取得を 2 回しか行わない（上流）—— 変異 2 本
      - 検査 TST-1738 `plugins/web-ui/test/ui-canvas-snapshot.test.ts` `snapshots fit the byte budget by trimming html first, then css, sessions and the screenshot`
      - 検査 TST-1739 `plugins/web-ui/test/ui-canvas-load.test.ts` `redraws during an in-flight canvas fetch do not restart it`
    - PRM-970 U1 のブラウザのセッションを通して、U1 の canvas の現在の版の GET /api/ui-canvas/:sessionId/script.js は、qmUiCanvasTake のために包まれた canvas の script を、content-type application/javascript、x-content-type-options nosniff、cache-control no-store で 200 で返し、sec-fetch-site が cross-site か same-site の同じ求めは 403 を、現在の 1 つ前の版は 409 stale_revision を返し、U1 になりすました admin-alice のセッションを通すと、メッセージ Unavailable while impersonating. つきで 403 forbidden を返す（AMATE）—— 変異 2 本
      - 検査 TST-2619 `test/ui-canvas.test.ts` `serves the signed-in browser its canvas, script at the current revision and pin, and nothing while impersonating`
      - 検査 TST-2622 `test/ui-canvas.test.ts`
  - **REQ-278 web-ui の初回の歓迎の頁で、権限の足りない接続を繋ぎ直させ、外すのは本人が確かめてからにする**（上流）
    - PRM-623 ようこその部品の Gmail アプリの選択で、gmail.send を欠く Gmail の接続 ca_old は、Reconnect Gmail というラベルの有効なボタンと、Gmail は新しい権限が要るという表示を出す。押すと gmail のための /api/composio/authorize を POST し、/api/composio/connections を除く /api/composio/ の下にほかの POST はなく、ca_new が ca_old を置き換えると記録する。Disconnect を押して確認を断ると、20 ms 以内に /api/composio/connections を除く /api/composio/ の下に何も POST せず、確認すると ca_old のための /api/composio/disconnect を POST し、その後ボタンは Connect Gmail とラベルされる（上流）—— 変異 2 本
      - 検査 TST-2066 `plugins/web-ui/test/connection-reconnect.test.ts` `a connection missing configured permissions can be reconnected or disconnected`
    - PRM-1369 歓迎の頁と接続の出来事は、分析の部品が読み込まれる前に起きた分も、読み込まれたあとに送られる。運ぶのは、型、案の番号と出どころ、つなぐ先の種類、始めた場所、失敗の理由という札と、重なりを防ぐ id だけ。分析を止めたあとは何も送らない。（上流）—— 変異 8 本
      - 検査 TST-3442 `plugins/web-ui/test/product-analytics.test.ts` `welcome and connection events wait for the analytics module and carry only labels`
  - **REQ-279 プレイグラウンドの名の無い人は、接続と秘密の受け渡しの頁を使えない**（上流、retired）
    - PRM-624 PORTAL_PLAYGROUND=1 のとき、/ への HTML の訪問が作る匿名のセッションは、/connect/redeem/tok123、/connect/google/self-connect、/drop/tok123/form の HTML の GET と、/drop/tok123 への同一オリジンの POST に、playground に触れるメッセージつきで 403 を得る（AMATE、retired）—— 変異 0 本
  - **REQ-363 パートナーチャットから届く事象は、共有の秘密の署名が合い、時刻が古すぎないものだけを受ける**（上流）
    - PRM-906 汎用チャットの受信の処理（アプリの genericChatEvents）は、v1=00 で署名されたイベント、別の秘密で署名されたイベント、301 秒前に正しく署名されたイベントに 401 を返す（AMATE）—— 変異 2 本
      - 検査 TST-2510 `test/generic-chat-surface.test.ts` `generic-chat events are rejected unless signed with the shared secret inside five minutes`
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
    - PRM-2028 パートナーチャットの出来事を受ける本体の番地に、共有の秘密で署名した発言を送ると 200 になり、その会話の発言として 1 件入る。別の秘密で署名した発言と、共有の秘密で 301 秒前に署名した発言は 401 unauthorized になり、入らない（AMATE）—— 変異 3 本
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4612 `test/outside-entrances.test.ts` `a partner chat message is taken in only with a fresh signature made with the shared secret`
  - **REQ-400 Slack とパートナーチャットの会話に Web の画面へのリンクを出すか、Web で続けられるかを配備が選ぶ**（上流）
    - 面: `env:CHAT_WEB_LINKS`、`env:GENERIC_CHAT_WEB_CONTINUATION`
    - PRM-1288 loadConfig は、PUBLIC_WEB_URL だけなら会話にその URL（chatWebUrl）を渡し、CHAT_WEB_LINKS=off も置くと、Web の画面の URL（publicWebUrl）は残して会話には渡さない。会話の URL を持たない Slack の届けで、ペルソナ（試したのは Ada）の投稿は、リンクの無い `Answered as Ada` の脚注で終わる（AMATE）—— 変異 3 本
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-3347 `test/config.test.ts` `CHAT_WEB_LINKS=off keeps QM web links out of chat while the web app keeps its URL`
      - 検査 TST-3348 `test/slack-deliveries.test.ts` `a persona post names where it came from without web links when chat web links are off`
    - PRM-1289 パートナーチャットの組織（試したのは 7001）を受け持つ配備で、サインインした社内の人の、自分の 1 対 1 のパートナーチャットの会話について、Web の会話の行・詳しく・一覧・範囲の留めは、Web で続ける設定がオンなら canContinue true を、オフなら false を示し、POST /api/turn は、オンなら 202 を、オフなら 403 を返す（AMATE）—— 変異 5 本
      - 検査 TST-3349 `test/generic-chat-surface.test.ts`
      - 検査 TST-3350 `test/generic-chat-surface.test.ts` `the normal composer continues a private linked chat only when enabled (false)`
      - 検査 TST-3351 `test/generic-chat-surface.test.ts` `the normal composer continues a private linked chat only when enabled (true)`
  - **REQ-411 AI の印で GET /v1/apis を読むと、その印で呼べる道が並び、管理の道は人の権限を持つ管理者の印にだけ載る**（AMATE）
    - PRM-1202 管理者でない U1 の AI の印で GET /v1/apis を読むと、endpoints に /v1/admin/scopes を含めない（AMATE）—— 変異 1 本
      - 検査 TST-3213 `test/agent-api-discovery.test.ts` `discovery for a regular user: base surface + whoami, no admin rows, no memory rows without claims`
      - 検査 TST-3216 `test/agent-api-discovery.test.ts`
    - PRM-1203 admin-alice を組織の管理者にした配備で、GET /v1/apis は、人の権限を持ち bot として動いていない admin-alice の印には、admin に isAdmin true と role org_admin を返して endpoints に /v1/admin/scopes を含め、人の権限を持たない admin-alice の印には、isAdmin true を返しても /v1/admin/scopes を含めない（AMATE）—— 変異 2 本
      - 検査 TST-3214 `test/agent-api-discovery.test.ts` `discovery for an org admin's turn with person authority includes the admin plane (current grant check)`
      - 検査 TST-3215 `test/agent-api-discovery.test.ts` `an admin's token carrying no person's authority is shown no admin plane — matching what the gate enforces`
      - 検査 TST-3216 `test/agent-api-discovery.test.ts`
  - **REQ-433 パートナーチャットの送り手が、発言に使う MCP サーバを 1 つ名指したときは、AI は管理者が足した MCP サーバのうちその 1 つだけを使い、どの発言からの頼みかをその MCP サーバに伝える**（上流）
    - PRM-2121 パートナーチャットの署名の合った事象が、発言に使う MCP サーバを名指すと、その発言への AI の回に出る MCP サーバの一覧にはその MCP サーバが出て、ほかの MCP サーバは出ず、組織の中の人どうしの会話でも、組織の外の人がいる会話でも同じである。名指した MCP サーバを、管理者が外の人のいる会話に開くまでは、一覧は空で、その MCP サーバへの呼び出しには、頼みの元の口座と会話と発言の番号が付く（AMATE）—— 変異 5 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-4721 `test/generic-chat-surface.test.ts` `an internal chat uses only the host-scoped connector and sends its source`
      - 検査 TST-4722 `test/generic-chat-surface.test.ts` `a guest chat uses only the host-scoped connector and sends its source`
  - **REQ-434 組織の外の人がいるパートナーチャットでは、AI によるアプリの公開や定期実行の仕事は断られ、組織の設定 allowGuestActions をオンにした組織では、頼んだ組織の人がその会話で作った定期実行とアプリを AI が扱え、組織のスキルや使い捨ての作業場には届かない**（上流）
    - PRM-2123 組織が allowGuestActions をオンにしていない間は、組織の外の人がいるパートナーチャットで組織の人に頼まれた AI は、ファイルを読む、スキルや裏で動く命令の一覧を見る、アプリを公開する、アプリの公開リンクを開く、定期実行を作る・一覧を見る、のどれをしても断られる（AMATE）—— 変異 1 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-4724 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in false and host selection false`
      - 検査 TST-4725 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in false and host selection true`
    - PRM-2124 allowGuestActions をオンにした組織で、組織の外の人がいるパートナーチャットで組織の人が AI に作らせたお知らせの定期実行は、頼んだスレッドに投稿される。頼んだ人は、その定期実行の動いた記録を AI に見させ、直させ、止めさせ、消させることができる。その会話でほかの人が作った定期実行は、AI が読むことも消すこともできず、AI の見る一覧にも出ない。頼んだ人が自分の個人の範囲に持つ定期実行も、その会話では AI が読むことも消すこともできない（AMATE）—— 変異 5 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-4726 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection false`
      - 検査 TST-4727 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection true`
    - PRM-2125 allowGuestActions をオンにした組織で、組織の外の人がいるパートナーチャットで作った AI の仕事の定期実行は、外の人がいる会話の回として動き、作ったときの発言が MCP サーバを名指していれば、その名指しも持つ。パートナーが送ったいちばん新しい参加者の一覧に、作った人がいなくなると、時刻が来ても断られて動かず、それより古い一覧が後から届いても、作った人は戻らない（AMATE）—— 変異 4 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-4726 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection false`
      - 検査 TST-4727 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection true`
    - PRM-2126 組織の外の人がいる会話で AI が働けるとき、AI は、ほかの人がその会話で作ったアプリを、しまうことも新しい版にすることもできず、頼んだ人が別の会話で作ったアプリも同じである。頼んだ人がその会話で作ったアプリは、しまうと止まり、戻すとまた動く。名前の無いアプリの公開は、そこでは断られ、AI はそこでアプリを別の持ち主へ譲り渡せない（AMATE）—— 変異 5 本
      - 検査 TST-4729 `test/selected-sandbox-files.test.ts`
      - 検査 TST-4732 `test/selected-sandbox-files.test.ts` `manage an app only from its guest chat as its owner`
    - PRM-2127 組織の外の人がいる会話で AI が公開したアプリには、配備がほかの所で公開するアプリに渡す鍵が渡らない。自動運転が使えるときは、先にファイルが査読され、査読が差し戻したファイルは配備されない（AMATE）—— 変異 2 本
      - 検査 TST-4729 `test/selected-sandbox-files.test.ts`
      - 検査 TST-4730 `test/selected-sandbox-files.test.ts` `an opted-in guest chat can create an owner-only app without deployment credentials`
      - 検査 TST-4731 `test/selected-sandbox-files.test.ts` `guest publish reviews the exact files before deploying without exposing other auto-pilot actions`
    - PRM-2128 組織の外の人がいる会話で AI に頼まれたアプリの共有は、承認されるまでだれにも開かれない。頼んだ人が別の会話で作ったアプリは、そこでは共有できず、アプリの持ち主を移すこともできない（AMATE）—— 変異 3 本
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-4733 `test/share-app.test.ts` `a guest chat can only share its caller's app from that chat after approval`
    - PRM-2129 allowGuestActions をオンにした組織で、組織の外の人がいるパートナーチャットの AI が見るスキルの一覧には、その会話のスキルが出て、組織のスキルは出ず、使い捨ての作業場で命令を動かそうとすると断られ、定期実行の道具には共有の動作が出ない（AMATE）—— 変異 3 本
      - 検査 TST-2511 `test/generic-chat-surface.test.ts`
      - 検査 TST-4726 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection false`
      - 検査 TST-4727 `test/generic-chat-surface.test.ts` `guest chat actions with opt-in true and host selection true`
      - 検査 TST-4728 `test/generic-chat-surface.test.ts` `guest chats use local tools, preserve task scripts and only offer app sharing`
- **REQ-382 観測（顧客の業務の画面の操作を見て、手順と約束の候補にする）**（AMATE、planned）
  - **REQ-383 観測は見るだけで、何も操作しない。画面に出た文を AI への指示として扱わない**（AMATE、planned）
  - **REQ-384 観測の記録には操作の手順だけを残し、画面の中身（個人情報や業務のデータ）は残さない**（AMATE、planned）
  - **REQ-385 観測を始める前に、誰の・どの画面を・何のために・いつまで見るかを合意し、その合意を記録する**（AMATE、planned）
  - **REQ-386 観測は、コンサルが持ち込んだ Mac か、客が用意した検証用の機械の上で動かし、客の社員の PC には常駐させない**（AMATE、planned）
  - **REQ-387 観測の記録から、要件の 7 つの一覧のうち「手順」の一覧と、約束の候補を作る**（AMATE、planned）
  - **REQ-388 観測で作った約束を、約束の番をする道具が守る**（AMATE、planned）

## 升 GRD-1 に移した要件

- **REQ-19 権限・方針・安全**（上流、retired）
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-21 どの口も、呼べる人を決めている**（上流）
    - PRM-3 すべての route は呼べる相手を示し、名指しした相手は capability-token.ts が出しているものである（AMATE）—— 変異 7 本、升 GRD-1・GRD-5
      - 検査 TST-3 `deploy/layers/amate/test/route-auth.test.ts`
      - 検査 TST-60 `deploy/layers/amate/test/route-auth.test.ts` `an audience named by a constant counts as a literal only when`
      - 検査 TST-1662 `deploy/layers/amate/test/route-auth.test.ts` `a spread that fans a list of names out into entries yields one entry per name`
      - 検査 TST-1663 `deploy/layers/amate/test/route-auth.test.ts` `a fan read through .flatMap over a literal list, with or without as const, yields one entry per name`
      - 検査 TST-1664 `deploy/layers/amate/test/route-auth.test.ts` `a fan the walk does not read is reported, not kept as a template`
- 掛かる業務の節: REQ-44 定期実行ときっかけ
  - **REQ-70 定期実行は決めた場で動いて決めた相手に届き、仕事をほかの AI に渡して後で終えた結果も、その相手に届く**（上流）
    - PRM-106 チャンネルの定期実行は、そのチャンネルの範囲で動き、結果をそのチャンネルに届ける（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-464 `test/cron-scheduler.test.ts` `a channel cron runs in the channel scope and delivers its real output to the channel`
    - PRM-107 他の人の DM へ繰り返し届けるには、その人の同意が要る。保留・断りのときと、本人でない人の同意では届けない（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-573 チャンネル C で U1 が作った cron への POST /v1/crons/:id/destination は、destinationKey nope の U1 のチャンネル C のトークンと、destinationKey k-root で唯一の送り先が U1 の DM である U1 のトークンに 400 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1990 `test/capability-routes.test.ts` `retarget is owner-gated (another user's token → 403) and rejects an unknown key (400)`
      - 検査 TST-1995 `test/capability-routes.test.ts` `you cannot retarget to a destination not authenticated in the current turn (personal-cron containment)`
    - PRM-1801 定期実行が、管理者が見るためだけに作った便は、文と一緒に残り、送るのを待つ便には入らない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4271 `test/postgres-delivery-store.test.ts` `pg delivery store: idempotent enqueue, pending-by-type, ack, get`
    - PRM-1839 本体は、いくつもの組織の、時刻の来た定期実行をまとめて拾い、それぞれを、それを持つ組織のために動かす。動かした記録と、最後に動かした時刻も、その組織の物になる。定期実行を列に入れる配備では、次の回を組織と一緒に列へ入れ、列から来た仕事は、そこに書かれた組織のために動かす（上流）—— 変異 6 本、升 GRD-1
      - 検査 TST-4344 `test/tenant-background-crons.test.ts` `fires each tenant's due cron under that tenant and sweeps and prunes fires across tenants`
      - 検査 TST-4345 `test/tenant-background-crons.test.ts` `queues each tenant's next slot with its tenant and fires a queued job under that tenant`
    - PRM-1991 きっかけで動いた回が仕事をほかの AI に渡し、その仕事が終わったとき、結果を受け取った回の答えは、きっかけに決めた届け先へ届く。その回が自分で投稿する道具を持つときは、答えを重ねて送らない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4556 `test/run-result-delivery.test.ts` `an automation turn no trigger is waiting on delivers its result to origin.destination unless surfaceTools handled it`
      - 検査 TST-4557 `test/session-syscalls-delegation.test.ts` `completion wakes run Slack parents as coordinators unless the author is external`
    - PRM-1992 見張りの持ち主が届け先を見られなくなっていたら、見張りが起こした回は、そこへ何も送らず、届け先も渡されない。そのため、その回がほかへ渡した仕事にも、送る先は無い（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4559 `test/run-trigger.test.ts` `a monitor whose destination is no longer visible stays off the live path: no surface tools, a note, no enqueue`
    - PRM-1993 自動で動いた回が、人のために新しい会話を始めても、その会話は、きっかけに決めた届け先を引き継がない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4560 `test/agent-conversations-route.test.ts` `new sessions start clean with only the seed text`
- 掛かる業務の節: REQ-44 定期実行ときっかけ
  - **REQ-71 外からのきっかけ（webhook・見張り）は、確かめた新しい届けでだけ動き、外の文を指示にしない**（上流）
    - PRM-108 署名の合わない webhook の届けは 401 で拒み、回を動かさない（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-4
      - 検査 TST-470 `test/webhook-receiver.test.ts` `a bad signature is rejected (401) and fires no turn`
      - 検査 TST-471 `test/webhook-receiver.test.ts` `linear rejects signed untimed deliveries without firing a turn`
    - PRM-109 同じ webhook の届けは、送り直されても、届けの番号を変えて送り直されても、回は 1 度だけ（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-4・GRD-7
      - 検査 TST-472 `test/webhook-receiver.test.ts` `a re-delivered event id is deduped (200 duplicate), running the turn only once`
      - 検査 TST-473 `test/webhook-receiver.test.ts` `a captured request replayed with a fresh delivery-id header is still deduped`
    - PRM-2031 ループの webhook に、その取り込み元の秘密で署名した出来事を送ると 202 になり、同じ出来事をもう 1 度送っても 202 で、入っている届けは 1 件のまま。別のループの秘密で署名すると 401 になり、何も入らない。ループの持ち主が取り込み元を切った後は、正しい秘密の署名でも 404 になる（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4615 `test/outside-entrances.test.ts` `a loop's webhook takes in an event signed with its own secret, once, until its owner switches it off`
- 掛かる業務の節: REQ-44 定期実行ときっかけ
  - **REQ-72 持ち主がいなくなった・無効になったきっかけは、回を動かさず止める側に倒れる**（上流）
    - PRM-111 持ち主がいなくなった・無効になった定期実行と webhook と見張りは、回を動かさず自分を止める（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-4
      - 検査 TST-476 `test/cron-scheduler.test.ts` `an owner cron still disables when its owner leaves (unchanged)`
      - 検査 TST-477 `test/cron-scheduler.test.ts` `a person-owned cron is deleted once its owner has left the conversation`
      - 検査 TST-478 `test/cron-scope-shared.test.ts` `reports the owner as gone when a shared chat's current roster no longer has them`
      - 検査 TST-479 `test/webhook-receiver.test.ts` `fail-closed: a deactivated owner accepts the delivery but runs no turn and disables the webhook`
      - 検査 TST-480 `test/monitor-poller.test.ts` `fire-time authz fails closed: a deactivated owner disarms the watch without running a turn`
    - PRM-1751 共有の会話で誰かが持つ定期実行は、その人が会話から外された後、次に動くときに消える（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4207 `test/shared-chat-trigger-auth.test.ts` `shared-chat trigger access follows current membership while Slack-group owner access is unchanged`
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-73 外部サービスの鍵を使う頼みは、持ち主だけが決められ、決まるのも期限切れになるのも 1 度だけ**（上流）
    - PRM-112 鍵を使う頼みを認める・断るのは持ち主だけで、決まりは 1 度しか起きない（上流）—— 変異 6 本、升 GRD-1・GRD-2・GRD-4・GRD-5
      - 検査 TST-481 `test/keychain-ask.test.ts` `approveAsk: same createGrant owner gate, audience from the record, single resolution`
      - 検査 TST-482 `test/keychain-ask.test.ts` `declineAsk is owner-gated and single-resolution`
    - PRM-113 期限の切れた頼みは読んだ時点で期限切れになり、知らせたと印を付けるまでは、知らせる頼みとして返され続け、見回りが 2 度動いても、知らせを出す処理は 1 度だけ呼ばれる（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-7
      - 検査 TST-483 `test/keychain-ask.test.ts` `expiry: lazy flip on read, sweep returns each expired ask exactly once`
      - 検査 TST-484 `test/keychain-ask.test.ts` `expiry sweep fires the resolution once and rides the scheduler tick`
    - PRM-1842 いくつもの組織で、鍵を使う頼みが期限切れになったとき、本体は、それぞれの知らせを、その頼みの組織のために、送る係へ渡し、その係が失敗しなければ、その組織の頼みに知らせた印を付ける（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4347 `test/tenant-background-crons.test.ts` `settles each tenant's resolved asks under that tenant`
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-74 鍵の承認のカードは、持ち主でない人・外れた人・期限の切れた頼みに許しを出さず、頼みの出た場所にだけ届く**（上流）
    - PRM-114 承認のカードは、持ち主でない人・外れた人・期限の切れた頼みに許しを出さず、1 回限りと拒否はその意味のまま残る（上流）—— 変異 5 本、升 GRD-1・GRD-2・GRD-4・GRD-5
      - 検査 TST-485 `test/keychain-approval-card.test.ts` `wrong owner, revoked membership, and expired requests never grant access`
      - 検査 TST-486 `test/keychain-approval-card.test.ts` `one-time and denial decisions keep their exact meaning`
    - PRM-115 承認のカードは鍵の持ち主に届き、頼みの出た場所に届くのは、同じチャンネルの Slack から頼んだときだけで、ほかの人の DM には届かず、見る権限の無い会話の題名を出さない（上流）—— 変異 5 本、升 GRD-1・GRD-2
      - 検査 TST-487 `test/keychain-approval-card.test.ts` `the card goes where the request came from, never to someone else's DM`
      - 検査 TST-488 `test/keychain-approval-card.test.ts` `approval labels use the owner's session title without exposing inaccessible titles`
    - PRM-1565 Web で鍵の頼みへの答えが受け付けられたら、次の読み直しが失敗しても、遅れて届いた一覧にその頼みがまだ載っていても、札は出てこず、もう一度決めても何も送らない。送るのに失敗したときと、まだ待っているという返事のときは、札が残る。読むだけの会話では、1 回だけの承認を、鍵の頼みの専用の住所へ 1 回だけとして送る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-3909 `plugins/web-ui/test/credential-approval-resolution.test.ts` `accepted credential decisions survive failed refreshes and late pending responses`
      - 検査 TST-3910 `plugins/web-ui/test/credential-approval-resolution.test.ts` `failed and still-pending decisions remain retryable`
      - 検査 TST-3911 `plugins/web-ui/test/credential-approval-resolution.test.ts` `read-only approval turns use the credential endpoint and preserve duration`
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-75 接続の同意のリンクは、宛てた本人だけが 1 度だけ使え、非公開の接続を広げず、リンクを作る同意用の印で他の操作はできない**（上流）
    - PRM-116 同意のリンクは、確かめた本人が押したときだけ進み、宛先でない人には断ってリンクを残し、使えるのは 1 度で、期限が切れたらそう伝える（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-489 `test/oauth-consent-bridge.test.ts` `mint → intended teammate redeems → callback connects them; the link is then single-use`
      - 検査 TST-490 `test/oauth-consent-bridge.test.ts` `redeem refuses without a verified clicker (the portal's session gate)`
      - 検査 TST-491 `test/oauth-consent-bridge.test.ts` `a wrong-recipient click is refused, leaves the link usable, and reports whether they're already connected`
      - 検査 TST-492 `test/oauth-consent-bridge.test.ts` `an expired consent link reports an expiry status`
    - PRM-117 同意のリンクは自分宛てにしか作れず、チャンネルから初めてつないでも、その接続はチャンネルに共有されない（上流）—— 変異 2 本、升 GRD-1・GRD-2
      - 検査 TST-493 `test/oauth-consent-bridge.test.ts` `connecting from a channel never re-grants a previously private connector`
      - 検査 TST-494 `test/oauth-consent-bridge.test.ts` `mint refuses naming anyone but the actor, and points at the self-connect page`
    - PRM-118 同意のリンクを作る口は同意用の印しか受け付けず、同意用の印で定期実行などの操作はできない（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-495 `test/oauth-consent-bridge.test.ts` `the consent-mint route takes only an oauth-consent token carrying a person's authority`
      - 検査 TST-496 `test/oauth-consent-bridge.test.ts` `an oauth-consent token cannot drive control-plane routes (crons)`
      - 検査 TST-1007 `test/admin-agent-capability.test.ts` `a wrong-audience or aud-less token never opens the admin door`
    - PRM-529 チャンネルの範囲 channel:C1 の U1 の oauth-consent トークンでの POST /v1/connectors/oauth/consent/mint は、intendedPrincipalId が U2 か outsider@x のとき、/connect/google/self-connect を指すメッセージで 400 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-494 `test/oauth-consent-bridge.test.ts` `mint refuses naming anyone but the actor, and points at the self-connect page`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-77 会話は、参加している人だけが読み・探し・続けられ、プロジェクトから外れた人は読むことも題名を変えることも捨てることもできない**（上流）
    - PRM-121 参加していない人には、会話の中身も、題名などの会話の情報も出さない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-500 `test/session-metadata-authz.test.ts` `getSessionForViewer withholds metadata from a non-participant (no session-metadata IDOR)`
    - PRM-122 会話の検索は、いま参加している人には、その人が入る前の発言も含めて当たりを返し、参加していない人と外された人には何も返さず、app の検索は、道具の結果を当たりに入らず、その人の会話の当たりだけを、題名・発言の番号・検索語を含む抜き出し・書いた人を付けて返し、空の検索語には何も返さない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-501 `test/session-search.test.ts` `session store: search follows current membership and identity`
      - 検査 TST-502 `test/session-search.test.ts` `app.searchSessions decorates hits with session metadata and enforces visibility`
    - PRM-123 プロジェクトから外れた人は、その会話を 1 つずつ読むことも、検索で見つけることも、題名を変えることも、捨てることもできない（上流）—— 変異 4 本、升 GRD-1・GRD-2
      - 検査 TST-503 `test/session-metadata-authz.test.ts` `the single-session read applies the shared-chat membership check the session list applies`
      - 検査 TST-504 `test/session-metadata-authz.test.ts` `a dropped shared-chat member cannot discard or retitle a session they can no longer read`
    - PRM-124 チャンネルで始めた他の人の Web の会話は、そのチャンネルの人だけが続けられ、チャンネルの外の人と、自分だけの会話として名乗る人は断られる（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-505 `test/web-ui-shared-threads.test.ts` `a channel member can continue a teammate's shared web thread; outsiders and personal claims can't`
    - PRM-293 確かめた、走っている回の話し手は、範囲の名簿の保存が追いついていなくても、その回の範囲のメンバーとして扱われ（名前の大文字と小文字が違っても）、同じ範囲のほかの人と、ほかの範囲と、確かめていない回は、名簿の保存がメンバーでないと答えればメンバーでない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1219 `test/scope-membership-speaker.test.ts` `a verified speaker's turn proves their membership in its own scope while the store lags`
      - 検査 TST-1220 `test/scope-membership-speaker.test.ts` `a speaker's turn says nothing about other scopes or unverified turns`
    - PRM-506 U1 の親セッションの GET /v1/sessions/:id/children は、principalId U2 に 404 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1905 `test/session-list-paging.test.ts` `a parent row counts its running subagents and its children load on demand`
    - PRM-508 U1 のセッションの id による GET /v1/sessions/row は、principalId U2 に 404 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1908 `test/session-list-paging.test.ts` `one row can be looked up by id or thread, and only by someone who can see it`
    - PRM-516 U1 の Web の会話の GET /v1/sessions/:id/side-chats は、U2 の確認済みのポータルの身元のもとで query が U1 を名指すときは 403 を、U2 が U2 を名指すときは 404 を返し、その会話の app.sideChats は、principal の stranger に null を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1925 `test/session-fork.test.ts` `side-chat reads bind the query principal to the authenticated portal identity`
      - 検査 TST-1926 `test/session-fork.test.ts` `side chats preserve their anchor, stay out of session pages, expand in place, and list a queued question as working`
    - PRM-517 U1 の side chat の app.expandSideChat は、principal の stranger に null を返し、side chat は U1 が展開するまで U1 のセッションのページに出ない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1926 `test/session-fork.test.ts` `side chats preserve their anchor, stay out of session pages, expand in place, and list a queued question as working`
    - PRM-523 U1 の個人の範囲の control-plane のトークンでの GET /v1/conversations/:id は、U1 が参加していない U2 の個人の Web の会話に 404 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1932 `test/agent-conversations-route.test.ts` `refuses a conversation the actor can't see (404, no existence leak)`
    - PRM-589 session room のライブの Web の回から、親が room である subagent セッション worker への、peer つきの sessions の書き込みは、worker は subagent でありセッションではないので subagents の道具を使うようにというメッセージで、ok でないと答える（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2011 `test/session-syscalls-delegation.test.ts` `sessions list shows only sidebar sessions the whole audience can see, and read-only or bot turns cannot create`
    - PRM-590 session room から、人が参加していない同じ範囲のセッション web:U1:x への、peer なし（subagents の道）の書き込みは、participant を名指すメッセージで、ok でないと答える（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-2012 `test/session-syscalls-mail.test.ts` `write refuses self, cross-scope, and nonparticipant targets`
    - PRM-975 alice の会話の名前を変える POST /v1/conversations/:id は、エージェントの能力トークンのない alice の署名されたポータルの身元に 401 capability_required を、bob の能力トークンにメッセージ not a conversation you can see つきで 404 not_found を返し、題は元のままで、alice の能力トークンは 200 を返し、題は Renamed になる（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2627 `test/person-route-refusals.test.ts` `a conversation keeps its title when a person without the agent's token or an outsider's agent renames it`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-1085 非公開の部屋 `C-LIVE` の Slack の thread `slack:C-LIVE:1` での `U1` の番から取った subagents の裏の syscalls は、その thread の子の session（題 `Secret Child Plan`、本文 `SECRET_CHILD_BODY`）に対して次のように答える。`U1` は `alice@example.com` に結ばれ、名簿では `alice@example.com`・`U2`・`U3` が内部の人、`G1` がゲストである。ここで名指す session にはどれも `U1` と `U2` が参加者として足され、番の会話は audience が `U1` と `U2`、publishMembers が `alice@example.com` と `U2` で、子の session に run が 1 本積まれている。部屋の同期した参加者が `alice@example.com` と `U2` で、部屋が外部と共有されていないうちは、read({ target: child.id }) を ok にして `Secret Child Plan` と `SECRET_CHILD_BODY` を含め、read({}) は mode `children` で子を 1 件返す。同期した参加者が `alice@example.com`・`U2`・`U3` になったとき、`alice@example.com`・`U2`・`G1` になったとき、`alice@example.com` と `U2` のままで部屋が外部と共有された印を持ったときは、read({ target: child.id }) を ok にせず `activity` を含めず、read({}) は mode `children` で子を 0 件返す。この 4 つの状態のどれでも、部屋 `C-LIVE` の channel の範囲に web の面で thread の鍵 `web:U1:priv-room` で作った題 `Private Web Note` の session と、同じ部屋の範囲に thread `slack:C-LIVE:2` の子として `agent:main:subagent:other` で作った題 `Other Tree Helper` の session には、read({ target }) も write({ target, text: "x" }) も ok にせず、`Private Web Note` も `Other Tree Helper` も含めない。（上流）—— 変異 8 本、升 GRD-1
      - 検査 TST-2998 `test/agent-conversations-route.test.ts` `native session tools enforce live room audience, person-key matching, metadata withholding, and cross-tree checks`
    - PRM-1380 AI の sessions の道具は、new で会話を始めてその名前を返す。subagents の道具には new は無い（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3464 `test/agent-tools-sessions.test.ts` `subagents and sessions are separate tools with one noun each`
    - PRM-1706 AI がある人のために会話の中で動くとき、本体は、その人がいまもそこで動いてよいかを確かめる。非公開のチャンネルとグループ DM では、組織の中の人は、メンバーの一覧に載っているあいだは通り、新しい一覧に載っていなければ通らない。公開のチャンネルでは、一覧に載っていなくても通る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4151 `test/capability-scope.test.ts` `capability scope checks follow current shared rosters`
    - PRM-1707 同じ確かめで、別のアカウントとつながっている人は、つながりができたときから、そのアカウントがメンバーの一覧にある非公開のチャンネルとグループ DM で通る。それまでは、自分が一覧に載っていなければそのチャンネルで通らない。つながりが無く、一覧にも載っていない人も通らない。チャンネルの一覧からそのアカウントが消えるとそのチャンネルで、つながりを外すとそのグループ DM で、通らなくなる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4152 `test/capability-scope.test.ts` `capability scope checks honor a linked identity's room membership`
    - PRM-1708 同じ確かめで、公開のチャンネルで通っていた組織の中の人は、管理者に停止されると通らなくなる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4153 `test/capability-scope.test.ts` `channel capabilities open a public channel to active internal members and honor deactivation`
    - PRM-1747 横の会話で話されたことは、その回を見る人の中に、横の会話に参加していない人が 1 人でもいれば、元の会話には入れない。横の会話が独立した会話として開かれた後も入れない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4204 `test/side-chat-context.test.ts` `side-chat context excludes copied history, tools, footers, private memory, and promoted sessions`
    - PRM-1750 共有の会話に人を加えるか外すと、それより前にそこで AI に渡した印は使えなくなり、403 が返る。外された人の印でも、本人の個人の場のものと Slack のグループのものは、使え続ける（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4207 `test/shared-chat-trigger-auth.test.ts` `shared-chat trigger access follows current membership while Slack-group owner access is unchanged`
    - PRM-1764 DM での回の道具の呼び出しと結果は、その回の本人には返り、ほかの人には 1 つも返らない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4217 `test/run-tool-entries.test.ts` `a run's tool entries are read from the session, bounded by its turn and its viewer`
    - PRM-2098 alice は画面から、自分の会話の下で働く、仕事を渡した先の AI の会話を見られ、alice の会話にいない mallory は 404 not_found になる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4698 `test/signed-in-actions.test.ts` `a person sees the helpers' chats under their own chat on the web screen, and another person does not`
    - PRM-2099 alice は画面から、自分の会話の 1 つの発言を番号で開け、alice の会話にいない mallory は 404 not_found になる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4699 `test/signed-in-actions.test.ts` `a person opens one entry of their own chat on the web screen, and another person does not`
    - PRM-2109 alice は画面から、自分の会話の題を変え、ピン留めし、色を付け、アーカイブでき、alice の会話にいない mallory は 404 not_found になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4709 `test/signed-in-actions.test.ts` `a person renames, pins, colors and archives their own chat from the web screen, and another person does not`
    - PRM-2110 alice は画面から、自分の会話の題を付け直すよう AMATE に頼め、自分で付けた題は、会話から作った題に替わり、答えはその題を返す。alice の会話にいない mallory は 404 not_found になる（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4710 `test/signed-in-actions.test.ts` `a person has AMATE name their own chat again from the web screen, and another person does not`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-78 共有した会話の写しには、見せてよい発言と届けた添付だけが載り、見られるのは、写した部分のすべてに参加していた人が作った写しだけ**（上流）
    - PRM-126 会話の共有の写しは、写しを作る人がいまその会話を見られるときだけ作れ（見られない人には 404、audience が internal と external 以外なら 400）、写しは秘密の欄（SECRET・blobKey・createdBy・attachmentIds）を載せず、添付を元と違う番号で返し、作った時点の発言のまま後の発言を入れず、社内向けの写しは、読む人の分からない求めと無効にされた人の求めを 403 で断り、社外向けの道では 404 になり、社外向けの写しは読む人なしで読めて社内向けの道では 404 になり、配達の添付は届いたと確かめた配達のものだけが写しに入り、元の無い添付を指す会話の写しは 409 で断り、写した後に元の添付が消えても写しの添付は attachment として返り、写しを作った人が会話を見られなくなると社外向けの写しは 404 になる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-511 `test/session-sharing.test.ts` `fresh shares freeze messages and authorized attachments with separate audiences`
    - PRM-1194 GET /v1/shared-sessions/:token は、写しを作った人がその会話を見られるあいだ、社内向けの写しのトークンで、portal の身元を付けずに読む人（viewer）に bob を渡すと、200 と Cache-Control no-store を返す。読む人を空にした求めと、手で止めた後の bob には 403 を返し、社外向けの写しのトークンには 404 を返す（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-511 `test/session-sharing.test.ts` `fresh shares freeze messages and authorized attachments with separate audiences`
      - 検査 TST-3208 `test/session-sharing.test.ts`
    - PRM-1195 GET /v1/public-shares/:token は、社外向けの写しのトークンには読む人なしで 200 を返し、社内向けの写しのトークンには 404 を返す。写しを作った人がその会話を見られなくなった後は、社外向けの写しにも 404 を返す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-511 `test/session-sharing.test.ts` `fresh shares freeze messages and authorized attachments with separate audiences`
      - 検査 TST-3208 `test/session-sharing.test.ts`
    - PRM-2026 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分だけの Web の会話の、社外向けの共有を作れ、残る写しには alice・その会話・社外向けが記される。会話に参加していない mallory は 404 not_found になる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4609 `test/signed-in-actions.test.ts` `a person makes a link to a copy of their own chat from the web screen, and another person does not`
    - PRM-2027 portal が署名した身元を求めるサーバーで、alice が自分だけの Web の会話から作った共有に、portal の署名を付けた GET を送ると、社内向けの共有の /v1/shared-sessions は、見る人を bob とした求めに、署名された身元が bob なら alice の最初の発言を返し、mallory なら 403 forbidden を返す。見る人も身元も無ければ 401 unauthorized になる。社内向けの印を /v1/public-shares で使うと 404 not_found になり、社外向けの印は、そこで見る人も身元も無しに alice の最初の発言を返す（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4610 `test/signed-in-actions.test.ts` `an internal link opens for the signed-in colleague it is opened as, and an external link opens without a person`
    - PRM-2065 alice が自分の会話から作った外部向けのリンクで開く写しには、隠す印の付いた返事と、届けた記録に隠す印の付いた投稿は載らず、届けて見せた投稿は載る。リンクは、Web の画面の /api の番地にサインインの印を付けて作り、写しは、人を示さずに開く（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4651 `test/signed-in-actions.test.ts` `a link to a chat leaves out hidden replies and posts and keeps the post that was shown`
    - PRM-2100 サインインした同僚は画面から、社内向けのリンクの会話に付いた file を開け、サインインの無い求めは 401 unauthorized になる。社外向けのリンクの file は、人の名が無くても開ける。社外向けの番地は、社内向けのリンクの印には 404 not_found を返し、社外向けのリンクに無い file の番号にも 404 not_found を返す（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4700 `test/signed-in-actions.test.ts` `a file in an internal link opens only for a signed-in colleague, and one in an external link opens without a person`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-82 受信箱は、入った本人のものだけが開き、項目はそのループを扱える人にだけ見える**（上流）
    - PRM-133 受信箱の route は、ブラウザでサインインした本人の受信箱のループだけを開き、頼みの中に別の人の名乗り（principalId）があれば 403 で断り、別の人のループを選ぶ頼みは 403、別の人のループの同期の定期実行を作る頼みは 404 で断る（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-2337 `test/inbox-loops-browser.test.ts` `a browser opens only the signed-in person's own inbox loops and refuses a request naming someone else`
    - PRM-134 受信箱の項目を開けるのは、そのループを今扱える人だけで、扱えない人と受信箱を使えない人には項目を返さない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-536 `test/inbox-selection.test.ts` `selection reuses original items, counts items, omits heavy fields, and enforces access`
    - PRM-135 送った会話の控えは入った本人にだけ見え、同じ控えを二度作らず、メールは元のスレッドへ 1 度だけ送る（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-541 `test/sent-chat.test.ts` `sent chats are durable, idempotent, and isolated to the signed-in owner`
      - 検査 TST-542 `test/sent-chat.test.ts` `a sent email draft saves and sends into the original Gmail thread exactly once`
    - PRM-497 alice の inbox_loops の展開が切れているとき、彼女の受信箱の GET と PUT は、元を更新せずに 403 を返し、彼女にループを持たせず、フィルター all・human・triaged の GET は、項目の payload や要約を読まずに 403 を返す。展開が入っているときは、フィルター all の GET は項目の判定を示すが、ほかの payload のフィールドは示さず、項目の要約は変えない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1894 `test/inbox-selection.test.ts` `disabled rollout cannot create defaults or update selection`
      - 検査 TST-1895 `test/inbox-selection.test.ts` `the feed projects only summary payload fields and the flag-disabled endpoint reads nothing`
    - PRM-910 alice の inbox_loops の旗が切れているあいだ、text Summarize で scopeId のない steer の web:alice:inbox への POST /api/turn は、app.turn や signalRun に届かずに 403 feature_disabled を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2514 `test/web-turn-browser.test.ts` `inbox turns, steers and approvals need the inbox feature flag`
      - 検査 TST-2515 `test/web-turn-browser.test.ts`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-84 止めたループは動かず、手順書に無い送り出しや許しの無い送り出しは人に断りなく出ない**（上流）
    - PRM-139 止めたループは何も取り込まず動かず、失敗が続くループと手順書に無い送り出しをしたループは止められる（上流）—— 変異 1 本、升 GRD-1・GRD-4・GRD-6
      - 検査 TST-554 `test/loop-runner.test.ts` `a paused loop does not run at all`
      - 検査 TST-555 `test/loop-governor.test.ts` `consecutive failed fires quarantine by arithmetic alone`
      - 検査 TST-556 `test/loop-governor.test.ts` `an undeclared ship action quarantines a loop that set no caps at all`
      - 検査 TST-557 `test/loop-governor.test.ts` `unconfirmed undeclared outputs quarantine the loop`
    - PRM-140 ループは、手順書に無い送り出しをせず、手順書にある送り出しも許しが無ければ人の決めを待ち、別のループの許しを使わない（上流）—— 変異 5 本、升 GRD-1
      - 検査 TST-558 `test/loop-ship-gate.test.ts` `a declared ship action is held for a person by default`
      - 検査 TST-559 `test/loop-ship-gate.test.ts` `an action the playbook never declared is neither held nor shipped — it is undeclared`
      - 検査 TST-560 `test/loop-ship-gate.test.ts` `a grant for another loop never leaks across loops`
      - 検査 TST-561 `test/loop-runner.test.ts` `an undeclared ship action parks the item and is surfaced for the governor`
    - PRM-535 josh の能力トークンからの、彼の人の権限なしの enabled true つきの POST /v1/loops/:id/autopilot は、202 approval_required を返してすべての出荷の門を保留のままにし、彼の権限つきの同じ求めは、すべての門を auto にし、すべての出荷の操作を付与する（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1941 `test/loop-routes.test.ts` `turning on autopilot raises an approval card, then enables every gate and grant`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4792 `test/loop-entrances.test.ts` `PRM-535: POST /v1/loops/:id/autopilot with enabled true from josh's capability token without his person authority answers 202 approval_required and leaves every ship gate on hold, and the same request with his authority turns every gate to auto and grants every ship action`
    - PRM-536 josh の人の権限なしの能力トークンからの、ship つきの POST /v1/loops/:id/outputs/:outputId/decide は、202 approval_required を返し、何も出荷しない（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1939 `test/loop-routes.test.ts` `decisions and grants raise approval cards`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4793 `test/loop-entrances.test.ts` `PRM-536: POST /v1/loops/:id/outputs/:outputId/decide with ship from josh's capability token without his person authority answers 202 approval_required and ships nothing`
    - PRM-537 josh の人の権限なしの能力トークンからの、open_pr の POST /v1/loops/:id/grants は、202 approval_required を返し、付与を足さない（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1939 `test/loop-routes.test.ts` `decisions and grants raise approval cards`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4794 `test/loop-entrances.test.ts` `PRM-537: POST /v1/loops/:id/grants for open_pr from josh's capability token without his person authority answers 202 approval_required and adds no grant`
    - PRM-538 DELETE /v1/loops/:id/grants/:grantId は、josh として署名されたソースの呼び出しに 403 approval_unavailable を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1940 `test/loop-routes.test.ts` `ship grants become stale after policy edits and can be revoked by their owner`
      - 検査 TST-1957 `test/loop-routes.test.ts`
      - 検査 TST-4740 `test/loop-routes.test.ts` `a bare principalId caller cannot change a loop's triage or revoke its grants`
    - PRM-539 open_pr の auto の出荷の門つきの POST /v1/loops は、josh の人の権限なしの能力トークンに 202 approval_required を、josh として署名されたソースの呼び出しに 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1942 `test/loop-routes.test.ts` `introducing an auto ship gate raises an approval card and applies once approved`
      - 検査 TST-1957 `test/loop-routes.test.ts`
    - PRM-2016 inbox_loops が 2 人とも開いているとき、alice の個人のループに、Web の画面の /api の番地からサインインの印を付けて頼むと、open_pr の許しを足す POST は、mallory には 403 forbidden を返して許しを足さず、alice なら open_pr の有効な許しを 1 つ、alice の名で足す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4599 `test/signed-in-actions.test.ts` `the owner lets a loop send one action without review from the web screen, and another person does not`
    - PRM-2017 alice の個人のループの許しを、本人の範囲で動いている回の、本人の権限を持つ能力トークンで消そうとすると、mallory の AI には 403 forbidden を返して許しは有効なまま残り、alice の AI なら許しは取り消される（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4600 `test/signed-in-actions.test.ts` `the owner's agent takes a loop's standing permission back, and another person's agent does not`
    - PRM-2018 inbox_loops が 2 人とも開いているとき、alice の個人のループに、Web の画面の /api の番地からサインインの印を付けて頼むと、自動運転を入れる求めは、mallory には 403 forbidden を返し、1 つある送り出しは人の決め待ちのままで許しも無く、alice なら、その送り出しが自動になり有効な許しが 1 つ付く（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4601 `test/signed-in-actions.test.ts` `the owner turns a loop's autopilot on from the web screen, and another person does not`
    - PRM-2020 inbox_loops が 2 人とも開いているとき、alice の個人のループに、Web の画面の /api の番地からサインインの印を付けて頼むと、決め待ちの出力を、文を添えて差し戻す求めは、mallory には 403 forbidden を返して出力は決め待ちのまま残り、alice なら、出力は alice の決めで差し戻しになる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4603 `test/signed-in-actions.test.ts` `the owner sends a loop's waiting output back with a note from the web screen, and another person does not`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-85 受信箱から送る返事は、人が決めた文と口のまま出て、AI が書いた呼び出しで人を呼ばない**（上流）
    - PRM-142 AI が書いた下書きの中の人やチャンネルの呼び出しは効かなくして送り、人が自分で書いた呼び出しはそのまま送る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-566 `test/loop-source-send.test.ts` `an untouched agent draft goes out as written, with every mention disarmed`
      - 検査 TST-567 `test/loop-source-send.test.ts` `a human-edited body goes out verbatim, except mentions carried over from the agent draft`
      - 検査 TST-568 `test/loop-source-send.test.ts` `a draft the human wrote from scratch is never rewritten`
      - 検査 TST-569 `test/loop-source-send.test.ts` `every agent draft the item ever had contributes to the disarm set, even after a redraft`
      - 検査 TST-570 `test/loop-source-send.test.ts` `an agent posting through the API and an item with unknown provenance get every mention disarmed`
    - PRM-309 エージェントが受信箱の項目を送れるのは、その項目自身の会話からだけである。その会話は人だけが（書き込むか操作の 1 つを押して）開き、そこから再開した後の回が続く。定期の同期や別の項目の会話からの送信は断って記録し、人自身の押下は引き続き送る（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-1295 `test/loop-item-routes.test.ts` `an agent sends an inbox item only from a turn the person started on that item`
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
    - PRM-315 既知の元の受信箱の項目は、その元の解析が受け入れたものだけを持つ。元を名指さない取り込みは、その元を payload でかたることも、すでに 1 つの元が持つ項目を上書きすることもできない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1296 `test/loop-item-routes.test.ts`
      - 検査 TST-1321 `test/loop-item-routes.test.ts` `an item cannot pose as a known source without being parsed as one, nor overwrite one that was`
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-89 記憶は会話で決まったノートに書かれる。AI がほかに書く先として選べるのは、その回に書く権利のある、組織のノートとペルソナのノート、それに管理者の権限で動く回に管理の口が許すノートだけで、出所の印は AI も会話の文も変えられない**（上流）
    - PRM-149 AI の記憶の道具は、読むのは許されたノートだけを横断して探し、書くのは会話で決まったノートだけで、読むだけの回と、記憶に書かない設定のときは書かない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-598 `test/memory-tool.test.ts` `memorySearch() queries ONLY the session's resolved memory scope, and is boundary-safe`
      - 検査 TST-599 `test/memory-tool.test.ts` `memorySearch() honors the explicit limit and never the model's scope (no scope param exists)`
      - 検査 TST-600 `test/memory-tool.test.ts` `memorySearch spans every readable notebook, tagging hits when more than one is in reach`
      - 検査 TST-601 `test/memory-tool.test.ts` `a read-only wake keeps `memory` but refuses its write actions`
      - 検査 TST-602 `test/memory-tool.test.ts` `capture-off policy: search/read work, but add/edit/delete are unavailable`
    - PRM-150 チャンネルやグループで話した事柄は、話した本人の個人のノートにだけ写し、DM の回・話し手の分からない回・人でなく仕組みが動かした回・AI が自分から動いた回では写さない（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-151 記憶に書く文の中に日付や出所の印を書いても本物の印にはならず、AI が言った出所は記憶の出所として残らない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-609 `test/memory.test.ts` `capture cannot forge platform date or cross-scope provenance markers`
      - 検査 TST-611 `test/memory-classification.test.ts` `model-provided source claims never become metadata and explicit labels never lower a floor`
    - PRM-152 作業場の memory/ の下に書こうとすると断って記憶の道具を使うよう返し、記憶のファイルを読むと、作業場の中の写しでなく、保存した記憶のノートを返し、記憶を思い出さない設定を回り道で破らない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-612 `test/memory-file-routing.test.ts` `write() under memory/ is refused with a pointer at the `memory` tool — never a ghost write`
      - 検査 TST-613 `test/memory-file-routing.test.ts` `read(MEMORY_FILE) returns the MemoryService notebook, not the sandbox/workspace copy`
      - 検査 TST-614 `test/memory-file-routing.test.ts` `read(MEMORY_FILE) never falls back to an unfiltered workspace copy`
      - 検査 TST-615 `test/memory-file-routing.test.ts` `read(MEMORY_FILE) cannot bypass disabled recall or fall back to a sandbox copy`
    - PRM-1903 回の終わりに書き留める覚え書きは、その回のために選ばれた 1 つのノートに入る。別のノートが選ばれたとき、話した人自身のノートにも、会話のノートにも写しは入らない。チャンネルのノートが選ばれたとき、そこで 2 人が言ったことはそのノートに入る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4420 `test/memory-per-turn.test.ts` `redirected capture writes only to the resolved target, not the speaker's notebook`
      - 検査 TST-4421 `test/memory-per-turn.test.ts` `burst debounce: different speakers in one channel keep separate bursts in the channel`
    - PRM-1925 AI が本体の口で、ノートを名指さずに足した覚え書きは、AI の印が書かせるノートに入る。答えには足した数とそのノートが出る。その回で部屋の物が AI に見せられていなければ、AI がそのノートを読むと覚え書きがある。覚え書きがあるあいだに同じ文をもう 1 度足しても増えず、答えは 0 になる（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4462 `test/memory-agent-routes.test.ts` `appends facts to the token's writable scope and reads them back`
      - 検査 TST-4463 `test/memory-agent-routes.test.ts` `dedupes repeated facts server-side`
    - PRM-1926 AI が覚え書きを足す求めに、別のノート・人・会話・セッションの id を独自の欄で書き足しても、「ふつうの物」という札を付けても、本体は使わない。覚え書きと一緒に残る会話とセッションは AI の印の物で、覚え書きは印が書かせるノートに入る（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4464 `test/memory-agent-routes.test.ts` `derives capture provenance from the capability rather than request metadata`
      - 検査 TST-4465 `test/memory-agent-routes.test.ts` `ignores forged scope hints in the body — the token decides`
    - PRM-1931 AI の印に、思い出してよいノートが 1 つも挙がっていないとき、検索は断られ、「何も見つからなかった」という答えにはならない。印が書かせるノートが無いとき、足すことも消すことも断られ、印が思い出してよい物として挙げるノートを読むことは続けてできる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4472 `test/memory-agent-routes.test.ts` `403s search when the token carries no read scopes (recall off)`
      - 検査 TST-4473 `test/memory-agent-routes.test.ts` `403s writes when the token carries no write scope (capture off)`
    - PRM-1934 AI が本体の口で覚え書きを足す・書き換えるとき、その会話そのもののほかに本体が出所に足す部屋は、その同じ回の便と道具の結果に、思い出した覚え書きや投稿の部屋として記録された部屋になる。求めが出所について何と書いても使わず、会話の前の回の部屋は足されない。こうして出所に残った部屋のノートを、AI が読んだり探したりできるようにはならない（上流）—— 変異 7 本、升 GRD-1
      - 検査 TST-4478 `test/memory-agent-routes.test.ts` `binds durable exact-turn roomSources to POST and PATCH /v1/memory/facts without cross-turn bleed or read expansion`
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-91 検索は、一緒に探すすべての人に見えるものだけを返す**（上流）
    - PRM-156 検索は、一緒に探すすべての人に見えるものだけを返し、探す人の範囲を頼みの中の名乗りで広げず、1 つの探し先（ファイルや Slack など）で探すのに失敗しても、他の探し先の結果は返す（上流）—— 変異 1 本、升 GRD-1・GRD-6
      - 検査 TST-627 `test/core-search.test.ts` `core search canonicalizes the principal floor and isolates failures`
      - 検査 TST-628 `test/core-search.test.ts` `intersection backend requires visibility to every principal`
      - 検査 TST-629 `test/core-search.test.ts` `POST /v1/search derives principals from capability and shared scopes fail closed`
    - PRM-501 資源の検索（GET /v1/resources/search の裏のアプリの searchResources）は、U1 と zanzibar について、U1 自身の cron を返し、U2 の非公開の cron は返さない。member が Zanzibar の launch プロジェクトから外された後、member の検索は、member がそこで作った cron も含めて当たりを返さない。U2 の非公開の cron 65 件と U1 自身の 12 件が当たるとき、U1 は 8 件の当たりを得て、すべて U1 自身のものであり、ほかの 3 人の当たる cron が 201 件あり U1 のものがないときも、U1 の検索はそれらがなかったときと同じ答えを返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1916 `test/resource-search.test.ts` `resource search filters private data, includes owned drafts, and bounds snippets`
      - 検査 TST-1917 `test/resource-search.test.ts` `revoked shared-chat membership removes cron hits, even for the creator`
      - 検査 TST-1918 `test/resource-search.test.ts` `private matches within the candidate cap are filtered and authorized hits are bounded`
      - 検査 TST-1919 `test/resource-search.test.ts` `private matches beyond the candidate cap reveal no search metadata`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-92 作業場と、その中で動く処理は、持ち主（人・チャンネル・組織）ごとに分かれ、別の持ち主からは見ることも動かすこともできない**（上流）
    - PRM-157 裏で動く処理は、起こした持ち主の会話でだけ一覧に出て、その会話から出力を読め、別の持ち主の会話から処理の番号を渡しても、出力を読むことも止めることもできずに無い処理として断られ、無い処理の番号に書き込もうとしても断られる（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-632 `test/background-exec-broker.test.ts` `CROSS-SCOPE GUARD: poll/stop of another scope's processId is refused (invariant 1)`
      - 検査 TST-633 `test/background-exec-broker.test.ts` `write to an unknown / foreign-scope job is rejected`
      - 検査 TST-634 `test/background-exec-broker.test.ts` `list reports the scope's background jobs from the registry (id, status, startedAt, command)`
    - PRM-158 alice が personal:alice に作ったコンピューターについて、それへのアクセス、personal:alice の一覧、personal:alice での作成、personal:alice の既定の設定は、いずれも bob を権限エラーで断り、admin はアクセスできる。admin が personal:bob の既定をそれに設定しようとすると、既定はこの範囲のものでなければならないので断られる。チャンネルの範囲 C1 では、alice が直接作ると権限エラーで断られ、alice がそこで確かめ済みの話し手である回では、C1 で bob として作ることも personal:bob で alice として作ることも権限エラーで断られる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-635 `test/sandbox-resources.test.ts` `scope ACL protects inventory and target access and prevents cross-scope default credential relocation`
      - 検査 TST-2017 `test/sandbox-resources.test.ts` `a verified speaker's current turn can create only its own new scope computer without directory mutations`
    - PRM-159 使い捨ての作業場は持ち主の作業場とは別に作られ、既定の作業場が無いとき・決めた作業場の種類が使えないとき・作業場の一覧を読めないときは、別の作業場で代わりに動かない（上流）—— 変異 1 本、升 GRD-1・GRD-6
      - 検査 TST-636 `test/sandbox-routing.test.ts` `no default resource refuses provision with NoDefaultSandboxError and touches no backend`
      - 検査 TST-637 `test/sandbox-routing.test.ts` `an inventory read failure propagates instead of falling back to the default backend`
      - 検査 TST-638 `test/sandbox-routing.test.ts` `a resource on an unconstructed backend refuses to substitute`
      - 検査 TST-639 `test/sandbox-routing.test.ts` `scratch picks the default resource's backend but stays isolated from the persistent box`
      - 検査 TST-640 `test/sandbox-routing.test.ts` `scratch honours an explicit sandboxId for backend choice only`
    - PRM-305 組織の構えが open のとき、個人の作業場は、持ち主が共有のチャンネルの会話から使え、同じチャンネルのほかの人とチャンネルの外の人の求めでは使えず、持ち主が個人の範囲を isolated の構えにすると、共有の会話からは持ち主でも使えず（DM からは使え）、組織の外の来客がいる会話からは、持ち主の求めでも断られる（上流）—— 変異 5 本、升 GRD-1・GRD-2
      - 検査 TST-1255 `test/open-continuity-http.test.ts` `HTTP Open continuity: personal sandbox follows owner into shared channel and back, never another member`
    - PRM-564 personal:B のバックグラウンドのブローカーは、personal:A のブローカーが同じ registry で起こしたジョブを、そのようなバックグラウンドジョブはないとして polling を断り、personal:A のブローカーはそれを poll する（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-632 `test/background-exec-broker.test.ts` `CROSS-SCOPE GUARD: poll/stop of another scope's processId is refused (invariant 1)`
    - PRM-565 personal:B のバックグラウンドのブローカーは、personal:A のブローカーが同じ registry で起こしたジョブを、そのようなバックグラウンドジョブはないとして止めることを断る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-632 `test/background-exec-broker.test.ts` `CROSS-SCOPE GUARD: poll/stop of another scope's processId is refused (invariant 1)`
    - PRM-597 alice が personal:alice に作ったジョブのコンピューターへの resources.status は、alice に対しても admin に対しても、非公開の認証情報を使うバックグラウンドジョブのものとして拒む（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2018 `test/sandbox-resources.test.ts` `a job computer is invisible and untargetable for everyone, and only the job sweep retires it`
    - PRM-598 mallory が personal:alice の alice のコンピューターを退役させようとすると権限エラーで拒まれ、alice が作ったジョブのコンピューターの退役は、alice に対しても admin に対しても、非公開の認証情報を使うバックグラウンドジョブのものとして拒まれる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2018 `test/sandbox-resources.test.ts` `a job computer is invisible and untargetable for everyone, and only the job sweep retires it`
      - 検査 TST-2019 `test/sandbox-resources.test.ts` `retirement preserves core live-work and owning-scope guards before direct deletion`
    - PRM-1036 組織の sandboxScopeBackends が personal sprites・channel superserve なら、その組織の tenantSandboxChoice は backend sprites とその表を返し、channel の scope は superserve に、org の scope は sprites に行く。組織の設定は sandboxBackend superserve と personal sprites・channel modal を受け、sandboxBackend vm・scope の backend vm・scope の種類 desk を断る。loadConfig は SANDBOX_SCOPE_BACKENDS {"personal":"modal","channel":"sprites"} を legacySandboxScopeDefaults に読み、[]・null・鍵 personal:someone・backend missing・鍵 unknown・空の backend を断る（上流）—— 変異 15 本、升 GRD-1
      - 検査 TST-2793 `test/tenant-sandbox-backend.test.ts` `a tenant's scope backends replace the deployment's scope map`
      - 検査 TST-2794 `test/tenant-sandbox-backend.test.ts` `tenant sandbox settings accept backend names and scope kinds only`
      - 検査 TST-2795 `test/config.test.ts` `legacy sandbox scope defaults are parsed for upgrade`
    - PRM-1064 配備の形 { appName: "qm-shared", environment: "shared" } の上に作った tenantModalClient は、設定に modalAppName "qm-moved" と modalEnvironment "qm-moved" を持つ組織では名 "x" を形 { appName: "qm-moved", environment: "qm-moved" } で引き、その設定を持たない組織では名 "y" を配備の形で引く。その client で作った Modal の sandbox が、前者の組織で "sleep 5" を走らせ、組織に結んでいない文脈（withoutTenant）からその走行の signal を abort すると、"kill -KILL" を含むコマンドが appName "qm-moved" で送られる。（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-2887 `test/tenant-sandbox-shape.test.ts` `Modal lookups use the tenant's own app, environment and name prefix, and aborts keep tenant context`
    - PRM-1067 tenantSpritesShape・tenantModalNamePrefix・tenantSuperserveSandbox は次のように振る舞う。 Sprites で配備の sandbox が token FAKE_SPRITES_TOKEN・namePrefix "qmt" のとき: 設定に spritesToken "moved-company-sprites-token" と spritesNamePrefix "qm-moved-sandbox" を持つ組織の sprite の id は sandboxScopeName("qm-moved-sandbox", scope) で、"moved-company-sprites-token" で届く。そのどちらも持たない組織 b の id は sandboxScopeName(tenantNamePrefix("qmt", b), scope) で、FAKE_SPRITES_TOKEN で届く。 Superserve で配備の鍵が "deploy-key"・配備の namePrefix が "qm": 設定に superserveApiKey "moved-key" を持つ組織は "moved-key" で、持たない組織は "deploy-key" で走る。どちらの組織も設定に superserveNamePrefix を持たないうちは、名の頭はどちらも tenantNamePrefix("qm", 組織) になる。"moved-key" を持つ組織が superserveNamePrefix "qm-moved" も設定すると、その組織の名の頭は "qm-moved" になる。 Superserve で配備に鍵が無い: 鍵を持たない組織は /superserve has no API key for this tenant/ で断られる。 組織に結んでいない作業（tenancy の起動が済み、起動の組織が undefined のとき）: tenantSpritesShape・tenantModalNamePrefix・provision で得ていない handle への sandbox.run はどれも /needs a bound tenant/ で断られる。（上流）—— 変異 12 本、升 GRD-1
      - 検査 TST-2898 `test/tenant-sandbox-shape.test.ts` `the same scope reaches a different sprite per tenant, each with its own credential`
      - 検査 TST-2899 `test/tenant-sandbox-shape.test.ts` `sandbox work without a bound tenant is refused once tenancy has booted`
      - 検査 TST-2900 `test/tenant-sandbox-backend.test.ts` `Superserve uses the tenant's own key, template and prefix, else the deployment key with a tenant prefix`
      - 検査 TST-2901 `test/tenant-sandbox-backend.test.ts` `Superserve without any key for the tenant is refused, and unbound work fails closed`
    - PRM-1461 会社の sandboxBackend は、配備の sandbox の提供元と範囲ごとの選びに替わり、その会社の新しいコンピュータはそこに作られる。入れていない会社は配備のものを使い、この配備で動いていない提供元を挙げた会社は断る（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-3577 `test/tenant-sandbox-backend.test.ts` `a tenant's backend replaces the deployment's for every scope; others keep the deployment's`
      - 検査 TST-3578 `test/tenant-sandbox-backend.test.ts` `new computers route to the tenant's backend and an unavailable one is refused`
    - PRM-1462 会社の Superserve の sandbox は、その会社の superserveTemplate から作り、無ければ配備のひな形から作る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-2900 `test/tenant-sandbox-backend.test.ts` `Superserve uses the tenant's own key, template and prefix, else the deployment key with a tenant prefix`
    - PRM-1463 会社の modalNamePrefix は、その会社の Modal のアプリか環境が配備のものと違うときだけ、sandbox の名前に使う。同じときは、会社ごとの符号の付いた名前になる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3579 `test/tenant-sandbox-shape.test.ts` `a Modal name prefix without a distinct app or environment still gets the tenant hash`
    - PRM-1630 いくつもの組織が使う配備では、組織を分けられない e2b の作業場への命令は断り、Sprites・手元・AWS の作業場への命令は動かす。そのような配備では、どの組織にも結ばれていない仕事のためには、手元の作業場を作らない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4026 `test/sandbox-tenant-separation.test.ts` `on a deployment shared by tenants, backends that cannot keep tenants apart are refused`
    - PRM-1645 S3 に保存したホームのフォルダの控えは、組織ごとに分けて置く。ある組織が保存した控えは、同じ人の物でも別の組織からは見つからず、それぞれ自分の控えを読み戻す。どの組織にも結ばれていない仕事は、控えを開くことも保存することもできない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4060 `test/home-snapshot-tenant.test.ts` `signed snapshots for the same scope in two tenants never share an object`
      - 検査 TST-4061 `test/home-snapshot-tenant.test.ts` `home snapshot reads and writes fail closed when no tenant is bound`
    - PRM-1646 控えを組織ごとに分ける前に保存したホームの控えは、1 つの組織だけが使う配備の、その組織だけが開ける。それも、同じホームのフォルダの、分けた後の控えがまだ無いあいだだけ。決まった組織の無い配備では開かない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4062 `test/home-snapshot-tenant.test.ts` `a pre-tenancy home is read back only by the sole tenant of a single-tenant core`
    - PRM-1661 いくつもの組織が使い、データの bucket を付けて AWS にアプリを公開する配備では、bucket に保存するアプリのデータの控えを、組織ごとに分けて置く。アプリに戻るのは自分の組織が保存した控えで、別の組織の控えも、どの組織の場所でもない所に保存した控えも戻らない。どの組織にも結ばれていない仕事でのアプリの公開は断り、bucket は読みも書きもしない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4085 `test/aws-deploy-tenants.test.ts` `app data on a shared host: each tenant reads only its own snapshot, never a shared key`
      - 検査 TST-4086 `test/aws-deploy-tenants.test.ts` `app data on a shared host: snapshots land under the tenant's own key`
      - 検査 TST-4087 `test/aws-deploy-tenants.test.ts` `app data on a shared host: no bound tenant means no data access`
    - PRM-1662 いくつもの組織が使い、AWS にアプリを公開する配備では、本体が覚えておく動いているアプリの行き先を、組織ごとに分けて覚える。だから 2 つの組織のアプリの id が同じでも、それぞれ自分の行き先が返る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4088 `test/aws-deploy-tenants.test.ts` `endpoints on a shared host: one tenant's cached app endpoint never answers for another's`
    - PRM-1663 会話どうしの読まれていない伝言を決まった間隔で確かめる仕事は、受け取る側の会話を、その伝言の組織の名前で探す。一緒に読んだ 2 つの伝言が同じ会話を待っているときは、その会話を 1 回だけ引く（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4089 `test/tenant-background-wakes.test.ts` `wakes each tenant's parent for unread mail under that tenant`
    - PRM-1664 裏で動く仕事のために作ったコンピューターを決まった間隔で確かめる仕事は、本体が受け持っていて、コンピューターの記録がある組織を、それぞれ見る。どの組織のコンピューターも、その組織の名前で見て、記録を整えるのも、組織ごとに 1 回、その組織の名前でする（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4090 `test/tenant-background-wakes.test.ts` `sweeps each tenant's job computers after initializing that tenant`
    - PRM-1690 人の個人の範囲と部屋のあいだの共有が開くのは、組織の設定が open で、その人も部屋も isolated を選んでいないあいだだけ。誰も選んでおらず、配備も別の既定を決めていなければ、isolated になる。ある本体で変えた選びは、別の本体が次に見たときから効く。人と部屋の選びは、組織が isolated のあいだも残る（上流）—— 変異 7 本、升 GRD-1
      - 検査 TST-4122 `test/sharing-posture.test.ts` `sharing posture is isolated by default and isolated wins composition`
      - 検査 TST-4123 `test/sharing-posture.test.ts` `durable sharing policy composes organization, personal, and room vetoes and refreshes replicas`
    - PRM-1691 ある人とチャンネルのあいだで共有が開いているかを本体が確かめるとき、答えがはいになるのは、その人がそのチャンネルにいると見なされ、組織・その人・チャンネルのどれも isolated でないあいだだけ。設定は、確かめるたびに読み直す。個人の範囲は、その人自身の物でも、この部屋としては数えない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4124 `test/sharing-posture.test.ts` `Open membership re-checks durable organization, person, room, and membership restrictions`
    - PRM-1692 共有が開いているチャンネルでの回に、この共有で足される範囲は 1 つ、話している人の個人の範囲だけ。それも、その人が組織の中の人で、回が人の権限で動き、その人がそのチャンネルにいると見なされるときだけで、そうでなければ何も足さない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4125 `test/sharing-posture.test.ts` `open sources need a person's authority and bind carry to the authenticated actor`
    - PRM-1693 共有が開いている組織の中の人の DM で、人の権限で動く回に、この共有で足されるのは、その人が加わった会話の部屋で、動きの新しい順に 25 まで。その人がもういない部屋と、isolated を選んだ部屋は外す。会話は 100 件を求め、もっと多く渡されても、その人がどの部屋にもいなくても、確かめるのは 100 件まで（上流）—— 変異 6 本、升 GRD-1
      - 検査 TST-4126 `test/sharing-posture.test.ts` `DM carry is recent, bounded, non-transitive, source-vetoed, and revoked by current membership`
      - 検査 TST-4127 `test/sharing-posture.test.ts` `Open examines a bounded candidate window even when every membership is revoked`
    - PRM-1694 開いた共有のために、停止されていない人がチャンネルにいるかを本体が確かめるときは、渡された id と、名簿にあるその人の Slack の id の両方で探す。名簿にその人がおらず、チャンネルにもその id が無ければ、いないと答える。個人の範囲は、誰かがいる部屋とは見なさない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4128 `test/sharing-posture.test.ts` `current membership resolves directory identity aliases and fails closed when none match`
    - PRM-1711 部屋が持つ物を誰が読めるかを決める本体の決まりは、公開のチャンネルなら、組織の中の人の全員に読ませる。メンバーの一覧がわかっている非公開のチャンネルとグループでは、id が一覧にある人だけに読ませる。一覧がわからない部屋では、組織の中の人のうち、そこでの会話に加わったことのある人に読ませる（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4159 `test/scope-membership.test.ts` `scope membership predicates agree with the directory, sessions, teams and managed groups`
    - PRM-1712 部屋に誰が書けるかを決める本体の決まりは、部屋のメンバーの一覧に見つかった人だけに書かせる。公開のチャンネルでも同じ。そこでの会話に加わったことがあるだけでは書けない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4159 `test/scope-membership.test.ts` `scope membership predicates agree with the directory, sessions, teams and managed groups`
    - PRM-1713 部屋が持つ物についての本体の決まりでは、グループの物は、誰が作ったかに関わらず、そのグループにいる組織の中の人が管理でき、作った人でも、いなければ管理できない。公開のチャンネルの物は、作った組織の中の人が管理でき、ほかの人は管理できない。別の人が持つ物は、作った人だというだけでは管理できない（上流）—— 変異 5 本、升 GRD-1
      - 検査 TST-4159 `test/scope-membership.test.ts` `scope membership predicates agree with the directory, sessions, teams and managed groups`
    - PRM-1714 非公開のチャンネルに誰がいるかを、本体は、メンバーの一覧を 1 回読んで並べ、1 人ずつ調べには行かない。アドレスの大文字と小文字は区別しない。一覧がそこにいる全員を含んでいないと名簿が答えるチャンネルでは、誰も並べない。そのときも、一覧にある組織の中の人はそこに書ける（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4160 `test/scope-membership.test.ts` `a private shared channel admits its members but never stands in for the full audience`
      - 検査 TST-4161 `test/scope-membership.test.ts` `a private channel's current members come from one roster read, not a lookup per person`
    - PRM-1771 AI は、添えるファイルを取る計算機を名指しできる。名指しできるのは、その会話のものだけ。ほかの人のもの、知らないもの、しまったものなら断り、代わりに既定の計算機から取ることもしない。本体が計算機を調べられないときは、断りではなく失敗として返す（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4230 `test/reach-files.test.ts` `reads workspace paths from an explicitly named sandbox_id instead of the default`
      - 検査 TST-4231 `test/reach-files.test.ts` `refuses an unauthorized, unknown, or retired sandbox_id instead of falling back to the default`
    - PRM-1857 裏で動く仕事のために作ったコンピューターが、いくつもの組織で片づける番になっているとき、本体は、それぞれを、その記録を持つ組織のために消し、その後で記録も消す（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4362 `test/tenant-background-sweeps.test.ts` `job computers are swept each under the tenant that owns the computer record`
    - PRM-1861 Modal では、決めた時間使われておらず、動いている仕事も無いコンピューターは、どの組織の物も、その組織のために片づけられる。本体は先にホームのフォルダーの写しを取り、次にそのコンピューターを使うと、そのフォルダーのファイルが戻っている。裏で動く仕事のために作ったコンピューターは、写しを取らずに片づける（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4365 `test/tenant-background-sweeps.test.ts` `modal deep-idle reaping checkpoints each tenant's idle computer under that tenant`
    - PRM-2055 動いている回の札を付けて頼むと、管理者の AI は、alice 用の管理の番地で alice の作業場をしまえ、管理者の名で監査の記録に残る。管理者でない alice の AI は、そこでは 403 になる。bob 用の番地で alice の作業場を名指すと 400 になる。どちらも作業場はしまわれず、記録も残らない（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4640 `test/app-connection-entrances.test.ts` `only an admin's AI retires a person's computer, and only under the person it belongs to`
    - PRM-2056 動いている回の札を付けて頼むと、管理者の AI は、alice 用の管理の番地で alice の作業場の 1 つを alice の既定にでき、管理者の名で監査の記録に残る。管理者でない alice の AI は、そこでは 403 になる。bob 用の番地で alice の作業場を名指すと 400 になる。どちらも 2 人の既定は変わらず、記録も残らない（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4641 `test/app-connection-entrances.test.ts` `only an admin's AI chooses a person's default computer, and only one of that person's own`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-95 ファイルは、持ち主と分け与えた相手にだけ見えて開け、消したファイルは戻らない**（上流）
    - 適用 → REQ-46 ファイル
    - PRM-163 ファイルの一覧と中身は、持ち主と、分け与えた相手（人・組織）にだけ出て、ほかの人には一覧に出ず、中身を求められると 404（無い）を返す（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-657 `test/files-http.test.ts` `owner sees their own file in owned[] and can open its bytes`
      - 検査 TST-658 `test/files-http.test.ts` `a grantee sees a shared file in shared[] and can open it; the owner doesn't double-list it`
      - 検査 TST-659 `test/files-http.test.ts` `a stranger sees nothing and cannot open the file (404 = null)`
      - 検査 TST-660 `test/files-http.test.ts` `an org grant surfaces the file to any org member`
      - 検査 TST-661 `test/agent-files-route.test.ts` `lists only files visible to the capability actor`
      - 検査 TST-662 `test/agent-files-route.test.ts` `returns 404 for another principal's file content`
    - PRM-164 何人かで話す会話で、分け与えたファイルを使えるのは、そこにいる全員が持ち主か分け与えた相手に入るときだけで、会話ごとのファイルの一覧は、別の人の個人の一覧を見せず、別の会話のファイルを含めず、一覧に出るファイルは、見る人が開けるものになっている（AMATE）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-663 `test/file-share.test.ts` `a person-grant resolves in a shared room of {owner, grantee} — but never leaks to an unentitled member`
      - 検査 TST-664 `test/file-share.test.ts` `an org grant surfaces for the whole audience; a team grant only when every member is in the team`
      - 検査 TST-665 `test/scope-resources-authz.test.ts` `a context view never leaks another scope's files or crons`
      - 検査 TST-666 `test/scope-resources-authz.test.ts` `personal contexts are isolated: a viewer sees their own, never a teammate's`
      - 検査 TST-667 `test/scope-resources-authz.test.ts` `every file a context lists is one the viewer is authorized to open`
      - 検査 TST-1489 `test/scope-resources-authz.test.ts`
    - PRM-165 AI が今の回の持ち主の外でアップロードを始めようとすると断られ、チャンネルなど共有の会話の回からは本人のアップロードを読むことも続けることもできず、別の人にはアップロードが見つからず、消したファイルは、止まったアップロードを続け直しても戻らない（上流）—— 変異 4 本、升 GRD-1・GRD-2
      - 検査 TST-668 `test/file-upload-routes.test.ts` `an agent can initiate only inside the token scope even when actor belongs elsewhere`
      - 検査 TST-669 `test/file-upload-routes.test.ts` `shared-scope tokens cannot read, sign, finish or abort the actor's personal uploads`
      - 検査 TST-670 `test/file-upload-routes.test.ts` `another actor cannot discover an upload or obtain its signed URLs`
      - 検査 TST-671 `test/direct-file-upload.test.ts` `recovery cannot resurrect a deleted file when the upload state update failed`
    - PRM-302 個人の持ち物（ファイルなど）に付けた共有の許しは、持ち主でない人や組織の管理者の求めでは外れずに残り、持ち主の求めで外れる。組織の持ち物に付けた許しは、組織の管理者の求めで足し外しでき、管理者の付与を何も持たない、つまり org_admin の付与も owner に当たる付与も持たない人の足す・外す・置き換える求めは断られて許しは残る。チームの持ち物の許しは、そのチームの人が足せ、チームの外の人は足すことも外すこともできず、組織の管理者は外せる。ペルソナの持ち物の許しは、そのペルソナに書ける人が足せ、読むだけの人は足すことも外すこともできず、組織の管理者は外せる。運用の署名だけの POST /v1/grants・POST /v1/grants/revoke は 404 を返し、許しは増えも減りもしない（AMATE）—— 変異 4 本、升 GRD-1・GRD-2
      - 検査 TST-2771 `test/grant-authority.test.ts` `the shared signing secret alone cannot grant or revoke in a person's name`
      - 検査 TST-2772 `test/grant-authority.test.ts` `an org-owned grant is changed by an org admin and refused to someone holding no admin grant`
      - 検査 TST-2773 `test/grant-authority.test.ts` `a team-owned grant takes a member of the team or an org admin`
      - 検査 TST-2774 `test/grant-authority.test.ts` `a persona-owned grant takes a writer of the persona or an org admin`
      - 検査 TST-2775 `test/grant-authority.test.ts` `a personal grant still takes its owner and no one else`
      - 検査 TST-2776 `test/grant-authority.test.ts`
      - 検査 TST-3428 `test/share-verb.test.ts` `an org admin cannot share or unshare a teammate's personal artifact`
    - PRM-524 チャンネルの範囲の U1 の能力トークンでの POST /v1/files/uploads/:id/parts/1 は、U1 の個人のアップロードに 404 を返し、どの part にも署名しない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-669 `test/file-upload-routes.test.ts` `shared-scope tokens cannot read, sign, finish or abort the actor's personal uploads`
    - PRM-525 チャンネルの範囲の U1 の能力トークンでの DELETE /v1/files/uploads/:id は、U1 の個人のアップロードに 404 を返し、何も中止しない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-669 `test/file-upload-routes.test.ts` `shared-scope tokens cannot read, sign, finish or abort the actor's personal uploads`
    - PRM-526 チャンネルの範囲の U1 の能力トークンでの POST /v1/files/uploads/:id/complete は、U1 の個人のアップロードに 404 を返し、何も完了しない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-669 `test/file-upload-routes.test.ts` `shared-scope tokens cannot read, sign, finish or abort the actor's personal uploads`
    - PRM-552 personal:U1 への POST /v1/files/uploads は、チャンネル C1 の U1 のエージェントトークンに 403 を返し、アップロード保存先の begin・sign・complete・abort は 1 つも呼ばれない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-668 `test/file-upload-routes.test.ts` `an agent can initiate only inside the token scope even when actor belongs elsewhere`
    - PRM-576 U1 の個人の範囲に属するファイル F1 を、U2 がいるチャンネル C1 に U2 が共有する control.shareArtifact は、forbidden を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1996 `test/share-verb.test.ts` `a teammate with view access cannot share a personal-homed artifact`
    - PRM-577 U1 がいないチャンネル C9 またはチーム T9 に、U1 がファイル F1 を共有する control.shareArtifact は、forbidden を返し、C9 への共有は付与を記録しない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1998 `test/share-verb.test.ts` `a non-member can't share into a scope they're not in (forbidden)`
      - 検査 TST-1999 `test/share-verb.test.ts` `sharing into a team the actor is NOT on is forbidden`
    - PRM-902 alice のブラウザのセッションを通して、GET /api/files/by-name/content は、bob だけが持つ bob.png に 404 を返し、interview-list.csv では、bob の後のものでなく alice のその名前の最新のファイルへリダイレクトする（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2502 `test/file-content-browser.test.ts` `sandbox markdown download resolves the newest authorized file-library item by name`
      - 検査 TST-2503 `test/file-content-browser.test.ts` `sandbox markdown download stays unavailable when no visible file matches`
      - 検査 TST-2506 `test/file-content-browser.test.ts`
    - PRM-911 alice のブラウザのセッションを通して、GET /api/playgrounds/:id は、bob のファイル bob.png に 404 not_found を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2505 `test/file-content-browser.test.ts` `a playground of a file the viewer cannot see answers not found`
      - 検査 TST-2506 `test/file-content-browser.test.ts`
    - PRM-1198 直のアップロードを設定した配備で、DELETE /v1/files/uploads/:id は、U1 の個人の範囲のアップロードに、U1 のチャンネルの範囲の AI の印で来ると 404 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-669 `test/file-upload-routes.test.ts` `shared-scope tokens cannot read, sign, finish or abort the actor's personal uploads`
      - 検査 TST-3210 `test/file-upload-routes.test.ts`
    - PRM-1621 同じ物への同じ権限を同じ人に渡し直すと、権限の記録は 1 件のままで、最後に渡した人の名が残る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4011 `test/acl-regrant-attribution.test.ts` `re-granting the same access records the latest granter (Postgres store)`
    - PRM-1622 ある物の権限の組は、呼んだ側が思っているとおりの組のままのときだけ、まとめて置き換わる。そのあいだに誰かが権限を足していたら、何も変わらない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4012 `test/acl-conditional-replace.test.ts` `conditional grant compensation preserves a newer full-tuple write`
      - 検査 TST-4150 `test/postgres-grant-store.test.ts` `pg grant persistence serializes competing empty-set conditional replacements`
    - PRM-1656 ファイルを共有するときは、Files にある id を使い、ファイルが有効なあいだだけ、持ち主の範囲の名前でだけ共有できる。道、ファイルの名、Files に無い id、無効にしたファイル、別の持ち主のファイルの共有は断り、本体がファイルを引けないときの共有も断る。無効にしたファイルの新しい共有を断ったとき、前からの共有はそのまま残る。ファイルを消した後でも、その共有を全部外すことはできる（上流）—— 変異 6 本、升 GRD-1
      - 検査 TST-4077 `test/acl-file-grants.test.ts` `file grants require a real, enabled Files ID owned by the granting scope`
      - 検査 TST-4078 `test/acl-file-grants.test.ts` `missing Files resolver fails closed for grants and replacement grants`
      - 検査 TST-4079 `test/acl-file-grants.test.ts` `conditional replacement validates file grants before changing persisted access`
    - PRM-1657 人に共有したファイルは、その人の一覧に、shared/ に Files での名を続けた形で、id と持ち主と許しの種類を付けて出る。ファイルを無効にするか消すと、もう出ない。道、Files に無い id、ファイルの持ち主でない範囲を名指した共有も、一覧に出ない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4080 `test/acl-file-grants.test.ts` `shared handles use the Files name and ID and disappear when the file is disabled or deleted`
      - 検査 TST-4081 `test/acl-file-grants.test.ts` `legacy paths, missing Files records and wrong-owner references never produce handles`
      - 検査 TST-4144 `test/postgres-grant-store.test.ts` `pg-backed AclStore: owner-only grant, dedup, permission-agnostic revoke, handle surfacing`
    - PRM-1695 ファイルのうち、開いた共有が回に出すのは、足した範囲が持つ物だけで、読めるが書けず、足した範囲を全部合わせて 200 まで。名前が同じ 2 つのファイルは別の道で出て、開くとそれぞれの中身が読める（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4129 `test/sharing-posture.test.ts` `carried file handles expose only selected source scopes read-only without mounting them`
      - 検査 TST-4130 `test/sharing-posture.test.ts` `Open file enumeration is globally capped across selected scopes`
    - PRM-1696 回の中で登録したファイルを誰が読めるかを選ぶ決まりは、公開のチャンネルでは組織の全員を選ぶ（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4131 `test/publish-audience.test.ts` `public channel (is_channel && !is_private) → one org read grant`
    - PRM-1697 メンバーのわかっている非公開のチャンネルでは、回の中で登録したファイルを誰が読めるかを選ぶ決まりは、組織の中の人であるほかのメンバーを、1 人ずつ選ぶ。持ち主とゲストは選ばず、ほかに組織の中の人がいなければ、誰も選ばない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4132 `test/publish-audience.test.ts` `private channel → personal grant per internal member ≠ owner; owner excluded`
      - 検査 TST-4133 `test/publish-audience.test.ts` `private channel grants all other internal members`
      - 検査 TST-4134 `test/publish-audience.test.ts` `private channel: externals/guests excluded from member grants (defense-in-depth)`
      - 検査 TST-4135 `test/publish-audience.test.ts` `private channel, only the owner is a member → authoritative owner-only`
    - PRM-1698 DM とグループ DM では、回の中で登録したファイルを誰が読めるかを選ぶ決まりは、持ち主だけと答える。グループ DM が、非公開でないチャンネルの形で来たときも同じ。DM では、ほかの相手を 1 人も挙げない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4136 `test/publish-audience.test.ts` `DM → owner-only`
      - 検査 TST-4137 `test/publish-audience.test.ts` `group / mpim → owner-only, never org (D4)`
    - PRM-1699 チャンネルが非公開かどうかがわからないときと、非公開のチャンネルに誰がいるかがわからないとき、回の中で登録したファイルを誰が読めるかを選ぶ決まりは、持ち主だけと答え、答えに、揃っていないという印を付ける（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4138 `test/publish-audience.test.ts` `absent public-private signal → never org, and FROZEN (incomplete) — a flaky info call can't revoke reach`
      - 検査 TST-4139 `test/publish-audience.test.ts` `private channel, members undefined → owner-only AND flagged incomplete (freeze)`
      - 検査 TST-4140 `test/publish-audience.test.ts` `KNOWN-private without member enumeration is frozen — a missing roster can't revoke reach`
    - PRM-1700 ある物について、1 つの相手が持つ権限は 1 つ。同じ権限をもう一度与えても記録は 1 つのまま、別の権限を与えると前の物と入れ替わり、権限を名指して外しても、違う権限は残る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4141 `test/postgres-grant-store.test.ts` `pg grant persistence: put is an idempotent upsert that replaces the grantee's permission`
    - PRM-1701 物に与えた権限は、見るたびにデータベースから読むので、ほかのプログラムがそこに書いた物も、次に見たときには見つかる。受け取った相手と、スキルのような物の種類で絞れる。相手を 1 つも挙げなければ、何も見つからない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4142 `test/postgres-grant-store.test.ts` `pg grant persistence: reads see writes that bypass the store entirely`
      - 検査 TST-4143 `test/postgres-grant-store.test.ts` `pg grant persistence: queries select by grantee and resource kind`
    - PRM-1702 組織に分けたファイルは、組織の中の人 2 人のチャンネルの会話で出る。分けるのをやめると、与えていた権限がどれでも、なくなる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4144 `test/postgres-grant-store.test.ts` `pg-backed AclStore: owner-only grant, dedup, permission-agnostic revoke, handle surfacing`
    - PRM-1768 本人だけの会話で働く AI は、その人が開けるファイルを、保存されたファイルから選んで便に添えられる。開けないファイルは断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4224 `test/reach-files.test.ts` `attaches a stored Files ID the sender can view`
      - 検査 TST-4225 `test/reach-files.test.ts` `refuses a stored Files ID the sender cannot view, without revealing it`
    - PRM-1769 社外の人の目に触れる回と、結果が部屋へ届く定期実行の回では、AI は、保存されたファイルのうち、人が自分のものとして置き、分け与えていないものを便に添えられない。頼んだ本人のファイルでも同じ。社外の人の目に触れる回では、その部屋のファイルは添えられる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4226 `test/reach-files.test.ts` `blocks personal stored file_id from guest or cross-scope turns while allowing current room files`
    - PRM-1773 Slack のボットが、自分だけの会話で始めた回では、AI は、そのボットの id で保存されたファイルを便に添えられない。組織のファイルは添えられる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4232 `test/reach-files.test.ts` `refuses a Slack bot's turn a swarm computer it may not use, named by sandbox_id or as the default`
    - PRM-1817 人が許しを付けて会話に共有した 2 つのファイルが同じ名のとき、AI はどちらも受け取らず、名があいまいだと知らされる。片方の共有が外れれば、残りを受け取れる。回の途中で共有が取り消されるか、ファイルの元の部屋を本人が抜けるか、元のボットを使えなくなると、同じ回の中でも AI はそのファイルを読めなくなり、断ったことが監査に残る（上流）—— 変異 6 本、升 GRD-1
      - 検査 TST-4309 `test/turn-context.test.ts` `ambiguous file aliases fail closed in the shared reader`
      - 検査 TST-4310 `test/turn-context.test.ts` `mid-turn revocation blocks all 3 sources with isError=true, preserves #4480 consultation, and batches liveFiles`
    - PRM-1858 ファイルを送る時間が切れ、届いた分を 1 つにまとめる頼みもまだ来ていないとき、本体は、その送りかけを、その組織のために取りやめる。届いた分を捨てるようファイルの置き場に伝え、その組織の送りかけに、取りやめた印を付ける（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4363 `test/tenant-background-sweeps.test.ts` `expired uploads are settled under their tenant and an orphaned S3 upload is checked against its owner`
    - PRM-1859 ファイルの置き場へ直に、いくつかに分けて送るファイルで、1 日より長く開いたままの送りかけは、本体が捨てる。ただし、その住所のその送りかけを、いまどこかの組織が 1 つのファイルにまとめている途中なら残す。住所に組織が書かれていれば、その組織の送りかけだけを数える（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4363 `test/tenant-background-sweeps.test.ts` `expired uploads are settled under their tenant and an orphaned S3 upload is checked against its owner`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-101 名前を付けた作業場に別の会話をつなげられるのは、名前を付けた人だけ**（上流）
    - PRM-180 名前を付けた作業場に別の会話をつなげられるのは名前を付けた人だけで、ほかの人は断られて名前を付けた人に頼むよう告げられ、無い名前は見つからないと返し、AI の求めの印が無い求めは、一覧を見る・名前を付ける・つなげるのどれも断られる（上流）—— 変異 9 本、升 GRD-1
      - 検査 TST-724 `test/environment-routes.test.ts` `create names THIS conversation's computer; the actor becomes its owner`
      - 検査 TST-725 `test/environment-routes.test.ts` `the owner attaches another conversation freely`
      - 検査 TST-726 `test/environment-routes.test.ts` `a non-owner is refused and told to ask the owner (owner mediation)`
      - 検査 TST-727 `test/environment-routes.test.ts` `attach to an unknown environment is a 404`
      - 検査 TST-728 `test/environment-routes.test.ts` `all verbs require a capability token (the auth gate rejects unauthed requests)`
    - PRM-546 U-owner が名指した prod への POST /v1/environments/attach は、U-stranger の能力トークンに、U-owner を名指して 403 owner_mediation_required を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-726 `test/environment-routes.test.ts` `a non-owner is refused and told to ask the owner (owner mediation)`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-103 AI が頼みを受けるのは社内の人と許した人で、外の人は社内の人として扱わない**（上流）
    - PRM-183 ゲスト・ほかの会社の人・Slack が記録を返さない人・Slack で無効にされた（退職した）人は社内の人として扱われず、メールで人を見分ける設定では、メールの見えない人も社内の人として扱われない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-737 `test/slack-identity.test.ts` `classifyUser flags guests, strangers, and other-workspace members as non-internal`
      - 検査 TST-738 `test/slack-identity.test.ts` `classifyUser fails closed when Slack returns no user record`
      - 検査 TST-739 `test/slack-identity.test.ts` `classifyUser flags a deactivated (deleted) member as non-internal — offboarding fails closed`
      - 検査 TST-740 `test/slack-identity.test.ts` `classifyUser email mode fails closed to guest when a member has no visible email`
      - 検査 TST-741 `test/slack-identity.test.ts` `classifyUser email mode still flags restricted/other-workspace members as guests`
    - PRM-184 許す人の一覧を置いた AMATE は、一覧に書いたメールの人と、書いたドメインのメールの人の頼みだけで動き、一覧に載っていてもゲストとボットの頼みでは動かない（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-9
      - 検査 TST-742 `test/slack-allow-from.test.ts` `createActorGate admits exact emails and whole domains, nothing else`
    - PRM-185 社内の人として扱うゲストの一覧に書いたゲストだけが社内の人になり、ほかのゲストは外の人のままで、この一覧が無ければゲストの扱いは変わらない（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-1445 SLACK_ACCOUNTS が無ければ、追加の Slack のアカウントは無い。あれば、各項目が 1 つのアカウントになり、それぞれの id・受け取り方・許す人の一覧・断りの文を持つ。JSON でないか配列でないとき、id の無い項目があるとき、2 つの項目の id が同じとき、受け取り方に要る鍵が項目に足りないときは断る（上流）—— 変異 7 本、升 GRD-1
      - 検査 TST-3555 `test/slack-allow-from.test.ts` `slackAccountConfigsFromEnv parses accounts as non-singleton email-keyed configs`
      - 検査 TST-3556 `test/slack-allow-from.test.ts` `slackAccountConfigsFromEnv is empty without SLACK_ACCOUNTS and fails closed on bad input`
    - PRM-1808 組織の外の人が見られる回では、組織の常の指示もそのチャンネルの指示も AI に渡らない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4296 `test/resolution.test.ts` `external audiences receive no organization or scope policy`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-106 AI の投稿は名指した人だけを呼び、チャンネルの全員を呼ぶ呼び出し（@here など）ではだれも呼ばない**（上流）
    - PRM-190 AI の投稿の中の @here・@channel・@everyone の呼び出しは、コードの中を除いて、だれも呼ばない文字に変えられ、名簿に here という名前の人がいても呼ばない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-770 `test/slack-mrkdwn.test.ts` `toSlackMrkdwn disarms encoded mass mentions outside code, leaves real mentions alone`
      - 検査 TST-771 `test/slack-mrkdwn.test.ts` `neutralizeMassMentions only touches the encoded broadcast forms`
      - 検査 TST-772 `test/slack-mrkdwn.test.ts` `armUserMentions: reserved broadcast names never arm`
    - PRM-191 AI の投稿の @名前 は名簿にある人だけを呼び、メールのアドレス・URL・コードの中の @ では呼ばず、Slack の投稿を引いて書くときは、その中の呼び出しを名前の文字に変えて呼ばない（上流）—— 変異 5 本、升 GRD-1
      - 検査 TST-773 `test/slack-mrkdwn.test.ts` `armUserMentions: plain @name arms to <@id> via toSlackMrkdwn`
      - 検査 TST-774 `test/slack-mrkdwn.test.ts` `wire mentions can be disarmed wholesale or only for the identities another author wrote`
      - 検査 TST-775 `test/slack-mrkdwn.test.ts` `a label-less wire mention is disarmed to the person's name when the directory knows it`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-107 AI がほかの人・チャンネル・グループ DM に送るのは、頼んだ人が自分で送れる相手だけ**（上流）
    - PRM-192 AI が頼まれて送る先は、社内の人への DM ならだれでもよく、だれでも入れるチャンネルは社内の人ならだれの頼みでもよく、プライベートチャンネルとグループ DM は頼んだ人が入っているときだけで、AMATE の名簿で見分けられない人がプライベートチャンネルへ頼むと、本人を確かめられないという理由で断られる（上流）—— 変異 8 本、升 GRD-1
      - 検査 TST-776 `test/reach.test.ts` `DMs any internal teammate (no membership gate — a human could DM anyone)`
      - 検査 TST-777 `test/reach.test.ts` `public channel: any internal member may post; private channel: only a member (403 otherwise)`
      - 検査 TST-778 `test/reach.test.ts` `denial is legible: a known non-member → not_a_member; an actor not in the directory → identity_unverified`
      - 検査 TST-779 `test/reach.test.ts` `group DM: resolved by the participant SET (sender folded in); member-only (parity)`
      - 検査 TST-780 `test/dm-relay.test.ts` `authorizes a private-channel send by membership: member → ok, non-member → 403`
      - 検査 TST-781 `test/dm-relay.test.ts` `refuses a group DM the sender isn't a member of (human parity)`
    - PRM-1770 AI が便に添えるファイルのうち 1 つでも見つからなければ、文もほかのファイルも送らない。答えは見つからないファイルの名を言い、送るために作ったほかのファイルの写しも残さない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4227 `test/reach-files.test.ts` `rolls back a staged stored file when a later workspace path in the batch is missing`
      - 検査 TST-4228 `test/reach-files.test.ts` `is all-or-nothing: a missing path refuses the WHOLE call and enqueues nothing`
      - 検査 TST-4229 `test/reach-files.test.ts` `rolls back the good file's staging when a mixed list fails — no orphaned blob or artifact behind the 400`
    - PRM-1775 便の宛先の人は、ファイルを取る前に調べる。組織にその名の人がいなければ断り、保存されたファイルに写しを残さない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-4236 `test/reach-files.test.ts` `resolves the target BEFORE staging files: a bad recipient refuses with nothing created`
    - PRM-1776 送る頼みは、添えるファイルが、作業場の道と保存されたファイルの番号の並びでないとき、道に .. の段があるとき、リアクションにファイルを付けたときに断る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4237 `test/reach-files.test.ts` `rejects a malformed files field instead of ignoring it`
      - 検査 TST-4238 `test/reach-files.test.ts` `rejects a path that climbs out of the workspace (.. segments)`
      - 検査 TST-4239 `test/reach-files.test.ts` `rejects files on a react/delete (attachments compose into a text post only)`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-109 サインインは、始めた画面と登録した戻り先でだけ終わり、パスワードでも前にサインインしたブラウザでも、許していない人は入れない**（上流）
    - PRM-195 サインインを始めた画面だけが知る合言葉が無いか合わないとき、合言葉の確かめ方が plain の頼みのとき、サインインの仕組みに登録していない画面が頼んだとき、登録と違う戻り先か合わない秘密の値を送ったときは、サインインは終わらず、合言葉が合わなかった引き換えの番号はもう使えず、署名を書き換えたサインインの結果は、サインインの仕組みが公開する鍵で確かめると本物と認められない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-793 `plugins/auth/test/flow.test.ts` `a mismatched PKCE verifier is refused and the code is still burned`
      - 検査 TST-794 `plugins/auth/test/flow.test.ts` `a missing PKCE verifier is refused`
      - 検査 TST-795 `plugins/auth/test/flow.test.ts` `authorize refuses plain PKCE, an unknown client, and a foreign redirect_uri`
      - 検査 TST-796 `plugins/auth/test/flow.test.ts` `the token endpoint refuses a wrong client secret and a wrong redirect_uri`
      - 検査 TST-797 `plugins/auth/test/flow.test.ts` `a tampered id_token signature does not verify`
    - PRM-196 パスワードでのサインインは、誤ったパスワード・無いアカウント・サインインを許すメールの一覧に無いメールのどれでも同じ断り方で断られ、保存したパスワードのハッシュが無いか壊れていても断られ、試せる回数はアカウントごとと、つないできた機械ごとに限られ、試した回数を記録できないときは、AMATE はサインインを止める（上流）—— 変異 1 本、升 GRD-1・GRD-4・GRD-6
      - 検査 TST-798 `plugins/auth/test/password-flow.test.ts` `a wrong password, an unknown account, and an unlisted email all fail the same way`
      - 検査 TST-799 `plugins/auth/test/password-flow.test.ts` `password attempts are rate limited per account and per client address`
      - 検査 TST-800 `plugins/auth/test/password-flow.test.ts` `password sign-in fails closed when core cannot record attempt claims`
      - 検査 TST-801 `plugins/auth/test/password.test.ts` `verifyPassword accepts the right password and refuses the wrong one`
      - 検査 TST-802 `plugins/auth/test/password.test.ts` `verifyPassword refuses when no hash or a malformed hash is stored, taking the same code path`
    - PRM-197 前にサインインしたブラウザでも、覚えた期限が切れたとき・覚えたことを取り消したとき・サインインし直すよう求められたとき・その人のメールでのサインインを許さなくなったときは、黙ってはサインインできず、覚えた記録を AMATE が読めないときも入れない（上流）—— 変異 8 本、升 GRD-1
      - 検査 TST-803 `plugins/auth/test/flow.test.ts` `fresh-auth requests, expired sessions, revocation and invalid requests cannot silently sign in`
      - 検査 TST-804 `plugins/auth/test/flow.test.ts` `remembered-session backend failures fail closed`
      - 検査 TST-805 `plugins/auth/test/flow.test.ts` `a remembered browser loses access when email eligibility is withdrawn`
    - PRM-418 デスクトップのサインインページは、ポータルにサインインした人が同一オリジンの POST で確認したときだけ、QM Desktop を開くコードを発行する。リンクを開いても確認が出るだけで何も発行せず、ほかのサイトからの求めは 403 で断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1684 `plugins/portal/test/desktop-login.test.ts` `GET requires explicit confirmation and cannot mint a code`
      - 検査 TST-1685 `plugins/portal/test/desktop-login.test.ts` `non-navigation, framed, cross-origin, and missing or mismatched confirm tokens are refused`
    - PRM-614 セッションなしで、ポータルは GET /idp/authorize?client_id=qm-portal&state=s を /authorize?client_id=qm-portal&state=s として認証ブローカーに中継してそのページを 200 で返し、同一オリジンの POST /idp/authorize を本文を変えずに中継して 200 を返し、同一オリジンの POST /idp/verify を本文を変えずに /verify に中継して 302 を返し、GET /idp/verify?token=abc の 302 をブローカーの location と 2 つの cookie（最初が qm_idp_session=abc）つきで返す。GET の /idp/token、/idp/userinfo、/idp/.well-known/jwks.json、/idp/healthz は 200 で答えず、/idp/verify の PUT や DELETE と同様に、ブローカーに届かない。brokerRouteFor は、GET と POST の /idp/authorize を /authorize に、GET の /idp/verify を /verify に対応づけ、DELETE の /idp/authorize と、GET の /idp/authorize/extra、/idpauthorize、/idp/、/idp、/idp/token、/authorize は何にも対応づけない。Origin https://evil.test、Origin null で fetch メタデータなし、cross-site の fetch メタデータ、same-site の fetch メタデータだけの /idp/authorize への POST と、Origin も fetch メタデータもない /idp/verify への POST は 403 で断り、Origin null と same-origin の fetch メタデータの /idp/authorize への POST は 200 を返す（上流）—— 変異 11 本、升 GRD-1
      - 検査 TST-2041 `plugins/portal/test/broker-proxy.test.ts` `only the browser-facing broker routes are exposed`
      - 検査 TST-2042 `plugins/portal/test/broker-proxy.test.ts` `brokerRouteFor matches only the exact public routes`
      - 検査 TST-2043 `plugins/portal/test/broker-proxy.test.ts` `the broker's sign-in pages are reachable without a session`
      - 検査 TST-2044 `plugins/portal/test/broker-proxy.test.ts` `the verify redirect is relayed back to the browser`
      - 検査 TST-2045 `plugins/portal/test/broker-proxy.test.ts` `confirming a sign-in posts through, same-origin only`
      - 検査 TST-2046 `plugins/portal/test/broker-proxy.test.ts` `the submit form posts through, same-origin only`
      - 検査 TST-2047 `plugins/portal/test/broker-proxy.test.ts` `a same-origin form POST is accepted even though no-referrer makes the browser send Origin: null`
    - PRM-615 信頼したサインインを、誤った state で、一時的な cookie なしで、または別のセッションの秘密を持つ信頼した入口を通して終えようとすると、無効な信頼したサインインの状態として断られ、最初の 2 つは claim もネットワーク呼び出しもしない。永続の claim サービスが失敗すると、コールバックは 400 と /auth/trusted/login へのリンクを返し、portal_session cookie を設定しない（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-2048 `plugins/portal/test/trusted-entry.test.ts` `state and cookie binding are checked before claims or network access`
      - 検査 TST-2049 `plugins/portal/test/trusted-entry-routes.test.ts` `durable claim service failure cannot issue a session`
      - 検査 TST-2062 `plugins/portal/test/trusted-entry.test.ts`
      - 検査 TST-2064 `plugins/portal/test/trusted-admin-routes.test.ts` `durable claim service failure cannot issue a session`
      - 検査 TST-2065 `plugins/portal/test/trusted-entry-default-routes.test.ts` `durable claim service failure cannot issue a session`
    - PRM-616 openAdminLogin は、セッションの秘密とポータルのアドレスに対して、公開された CLI の管理者サインインのトークンを開き、admin@example.com と 5 分以内の期限を返し、別の秘密、別のポータルのアドレス、期限のとき、1 分前に確かめたものでは、そのトークンを断る。目的が session か impersonate、audience が別のポータル、subject が空・admin・大文字・改行で終わる、id が空か ../admin、発行時刻が文字列か小数、期限が null・小数・発行時刻と同じ・発行の 301 秒後、またはセッションの鍵で封印されたトークンと、空・ごみ・拡張された・4097 文字のトークンを断る（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-2050 `test/admin-login-token.test.ts` `admin link validation enforces purpose, lifetime, and principal boundaries`
      - 検査 TST-2051 `test/admin-login-token.test.ts` `the published CLI token format is accepted by the portal`
    - PRM-621 CORE_SIGNING_SECRET を設定すると、公開の Web の入口に cookie でのサインインはなくなる。principal を名指す POST /signin は、署名されたセッションなしでは 401、alice の署名されたセッションでは 404 を返し、どちらでも cookie を設定しない（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2331 `test/browser-relay-moves.test.ts` `with a signing secret set, the public door has no cookie sign-in to name a principal through`
      - 検査 TST-2335 `test/browser-relay-moves.test.ts`
    - PRM-1387 サインインのサーバーの GET /userinfo は、正しい access token にサインインした人の subject とメールを返し、token が無い・形が違う・期限切れのときは 401 を返す（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-3471 `plugins/auth/test/flow.test.ts` `the whole authorization-code flow the portal drives succeeds`
      - 検査 TST-3472 `plugins/auth/test/flow.test.ts` `userinfo refuses a missing, malformed, or expired access token`
    - PRM-1460 会社の allowedEmails は、挙げた住所（大文字と小文字は区別しない）と、@ を付けて挙げたドメインの住所だけを許す。一覧の無い会社では、配備の決めに任せる（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-3576 `test/tenant-settings.test.ts` `checks allowed emails per tenant and leaves tenants without a list to the deployment`
    - PRM-1496 入口の画面がサインインの係に名のるとき、鍵で署名した短い証明を使い、共有の合言葉は送らない。証明を断られたときだけ合言葉でやり直す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-3657 `plugins/portal/test/client-assertion.test.ts`
      - 検査 TST-3658 `plugins/portal/test/client-assertion.test.ts` `exchangeCode names the client with a signed ES256 assertion instead of the shared secret`
      - 検査 TST-3659 `plugins/portal/test/client-assertion.test.ts` `exchangeCode falls back to the shared secret when the provider still refuses the assertion`
      - 検査 TST-3660 `plugins/portal/test/client-assertion.test.ts` `exchangeCode retries with the shared secret on a 400 invalid_client but not on other 400s`
      - 検査 TST-3661 `plugins/portal/test/client-assertion.test.ts` `clientAssertionFrom warns and keeps basic when the settings are partial or the key is not a P-256 private key`
    - PRM-1572 招待のリンクを開いただけでは、招待は使われず、誰もサインインしない。住所の ? の後ろに合言葉が書いてあっても同じ。頁のスクリプトは、住所の # の後ろから合言葉を取り、ブラウザに残る住所からその部分を消し、招待された人のメールの住所を見せ、はじめは押せない「受ける」のボタンを押せるようにする（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3936 `plugins/portal/test/invite-routes.test.ts` `GET shows an explicit confirmation without redeeming query-string tokens`
      - 検査 TST-3937 `plugins/portal/test/invite-routes.test.ts` `fragment script removes the token from browser history and waits for confirmation`
    - PRM-1573 人が招待を受けると、portal は署名した求めで core に尋ね、core が答えたメールの住所とテナントでその人をサインインさせ、ほかの人として動くための cookie を消す。core が招待を断ったら、頁は「期限切れか、取り消されたか、もう使われた」と言い、core が失敗したか接続が切れたら「いまはサインインできない」と言う。どちらも誰もサインインさせない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3938 `plugins/portal/test/invite-routes.test.ts` `redemption signs the core request and issues a session for the verified teammate`
      - 検査 TST-3939 `plugins/portal/test/invite-routes.test.ts` `invalid, revoked, and unavailable invitations fail without creating sessions`
    - PRM-1574 portal は、ほかのサイトから送られた招待と、Origin の見出しの無い招待を 403 で断り、合言葉の無い招待と、8,192 バイトまでの本文で 4,096 字より長い合言葉を送る招待を 400 で断る。どれも core に届かず、誰もサインインさせない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3940 `plugins/portal/test/invite-routes.test.ts` `cross-origin and missing-origin redemption never reaches core`
      - 検査 TST-3941 `plugins/portal/test/invite-routes.test.ts` `missing and oversized tokens never reach core`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-110 AMATE の画面からの読み書きは、サインインした本人の名前でだけ動き、ほかの人の名前では動かない**（上流）
    - PRM-198 AMATE の画面が AMATE の本体に渡す本人の署名が無い求めと、画面のものでない秘密の値で作った署名の求めは断られ、署名の人と違う人の名前で読む・書く・AI に話す求めも断られ、管理の求めも本人の署名が無ければ断られる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-806 `test/portal-identity-gate.test.ts` `passes the gate when a valid portal identity matches the requested viewer`
      - 検査 TST-807 `test/portal-identity-gate.test.ts` `rejects (401) when no portal identity is forwarded`
      - 検査 TST-808 `test/portal-identity-gate.test.ts` `rejects (403) when the portal identity names a different user than the viewer`
      - 検査 TST-809 `test/portal-identity-gate.test.ts` `rejects (401) a portal identity forged with the source-auth secret (what a surface holds)`
      - 検査 TST-810 `test/portal-identity-gate.test.ts` `per-user reads bind their caller-named identity field to the portal actor`
      - 検査 TST-811 `test/portal-identity-gate.test.ts` `a user-scoped write (skills) rejects a body principalId that doesn't match the portal identity`
      - 検査 TST-812 `test/portal-identity-gate.test.ts` `a web turn whose body actor doesn't match the portal identity is rejected`
      - 検査 TST-813 `test/portal-identity-gate.test.ts` `an admin route with no portal identity is rejected (x-admin-actor alone no longer suffices)`
      - 検査 TST-1889 `test/portal-identity-gate.test.ts` `binds webhook, app, and approval routes to the verified actor`
      - 検査 TST-1897 `test/portal-identity-gate.test.ts` `memory edits bind their body principalId to the portal actor`
    - PRM-339 人自身の接続リンクは、サインインした人の名でポータルが署名したポータルの身元を付けて core を呼ぶ（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-1422 `plugins/portal/test/router.test.ts` `new human path /connect/:provider/self-connect: session-gated; with session it starts a personal flow via core under the signed portal identity`
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
    - PRM-417 ポータルは、/v1、/v1/、一致しない /v1 の道に、ポータルのセッションがあっても 404 を返し、Web UI のページは返さない。入ってくる webhook の素通しは、GET、余計な道の区切り、素の /v1/webhooks に 404 を返す。エージェントの能力を持つ求めは core に届き、core は無効なものに 401 を返し、能力がない、またはソースの署名だけの求めは、core に届かず 404 を得る。配備の層の PUT は、ソースの署名と本文を、x-as-principal や cookie なしで core に運び、近い道は core に届かず 404 になる。配備のライブセッションの POST は、bearer とソースの署名を、x-as-principal や cookie なしで転送し、その GET と近い道は 404 になる。ループの入口の POST は、ポータルのセッションなしで Google の bearer と Slack の署名を転送し、その GET と余計な道の区切りは 404 になる（AMATE）—— 変異 11 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-1675 `plugins/portal/test/router.test.ts` `an unmatched /v1 path is a hard 404, never the SPA shell`
      - 検査 TST-1676 `plugins/portal/test/router.test.ts` `the webhook passthrough is exact-shape + POST-only (no widening of /v1)`
      - 検査 TST-1680 `plugins/portal/test/router.test.ts` `core rejects invalid agent capabilities, while missing/source-auth-only requests never reach core`
      - 検査 TST-1681 `plugins/portal/test/router.test.ts` `the exact deployment-layer route carries source auth to core without widening source-auth routing`
      - 検査 TST-1682 `plugins/portal/test/router.test.ts` `the deployment live session forwards both credentials only on its exact route`
      - 検査 TST-1683 `plugins/portal/test/router.test.ts` `Loop ingress forwards signed events and Google identity without a portal session`
    - PRM-493 U2 の Web のコマンド !run printf private がスレッド web:U2:private で承認を待つあいだ、U1 の確認済みのポータルの身元で尋ねた、そのスレッドの GET /v1/approvals/pending は pending null を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1889 `test/portal-identity-gate.test.ts` `binds webhook, app, and approval routes to the verified actor`
    - PRM-499 本文に principalId U2 を名指す PATCH /v1/memory は、U1 の確認済みのポータルの身元に 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1897 `test/portal-identity-gate.test.ts` `memory edits bind their body principalId to the portal actor`
    - PRM-510 署名された行為者 alice から principalId bob を名指す POST /v1/suggested-activities は、モデルを呼ばずに 403 forbidden を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1910 `test/suggested-activities-route.test.ts` `signed actor cannot generate for another principal`
    - PRM-522 U1 の確認済みのポータルの身元での POST /v1/session-cap は、actorId が U1 で scopeId が personal:U1 の能力トークンつきで 200 を返す（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-599 ポータルの身元を強制しているとき、GET /v1/directory/resolve は、ヘッダーのない求めとソースの署名だけの求めに 401 を返し、U1 のポータルの身元を運ぶ求めには 401 以外を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-2021 `test/portal-identity-gate.test.ts` `directory resolve requires a portal actor even though it names no identity field`
      - 検査 TST-2022 `test/directory-resolve.test.ts` `authenticates directory reads with the separate portal key`
    - PRM-909 alice のブラウザのセッションを通して、本文が surface slack、actor mallory、チャンネルの会話 C9、配達先 dm:D9、origin cron、会話のヘッダー、analyticsSuppressed を名乗る、text hello there つきの POST /api/turn は、alice の Web の回として、彼女の cookie の表示名で、そこに配達される DM web:alice:claims で、origin human にしてヘッダーも analyticsSuppressed もなしに app.turn に届く。text hello と threadRef dm:D1 つきの POST /api/turn は、web:alice:default の app.turn に届く（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2513 `test/web-turn-browser.test.ts` `the server writes who sent a turn and where it goes; the browser's own claims never reach the agent`
      - 検査 TST-2515 `test/web-turn-browser.test.ts`
    - PRM-953 署名されたポータルの身元を要る core で、principalId U1 つきの GET /v1/directory/channels?q=gen は、ポータルの身元がなければ 401 を返し、principalId U2 を名指す、または何も名指さない U1 のポータルの身元には 403 を返し、principalId U1 を名指す U1 のポータルの身元を処理に渡す（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-1199 portal の署名した身元を求める配備で、GET /v1/suggested-activities は、身元の無い求めに 401 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2295 `test/portal-identity-gate.test.ts`
      - 検査 TST-2602 `test/portal-identity-gate.test.ts` `binds the caller-named principalId of every person-scoped route to the portal actor`
    - PRM-1383 POST /v1/surface-cache/ingest は、署名の無い求めに 401、署名があって出来事が無い求めに 400、署名があって出来事が 1 件の求めに 200 と upserted 1 を返す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-3467 `test/web-route-answers.test.ts` `a signed surface event is stored for search, and an unsigned one is refused`
      - 検査 TST-3534 `test/web-route-answers.test.ts`
    - PRM-1500 サインアウトすると、管理者がほかの人になり代わる印も消える（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-3672 `plugins/portal/test/auth-flow-source.test.ts`
      - 検査 TST-3673 `plugins/portal/test/auth-flow-source.test.ts` `signing out ends an impersonation instead of leaving it armed for the next session`
    - PRM-1535 POST /v1/turns の本文は、core だけが付ける印を名乗れない。別の作業から始めた印、届け直しの鍵、どこの画面から来たかの印は捨てる。`slack:` で始まる重なり防ぎの鍵は断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3819 `test/turns-body-guard.test.ts` `POST /v1/turns strips spawned: an external body can't opt out of mid-turn steer folding`
      - 検査 TST-3820 `test/turns-body-guard.test.ts` `POST /v1/turns strips redeliveryKey: an external body cannot borrow Slack's redelivery namespace`
      - 検査 TST-3821 `test/turns-body-guard.test.ts` `POST /v1/turns rejects a client idempotencyKey in the reserved slack: namespace`
      - 検査 TST-3822 `test/turns-body-guard.test.ts` `POST /v1/turns drops a caller-supplied surface origin`
    - PRM-1553 外から届いた会話の求めが、自分の文に「システムが書いた」という印を付けても、印は外す。求めは受け付け、見せる文はそのまま残す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-3875 `test/turns-body-guard.test.ts`
      - 検査 TST-3876 `test/turns-body-guard.test.ts` `POST /v1/turns drops the core-only systemDisplay mark from an external body`
    - PRM-1633 署名した求めをもう受けたという記録は、どの AMATE のプロセスからも見える。同じ求めの id は、どのプロセスが見ても 1 度だけ受け、期限の切れた記録が片づけられた後は、また受けられる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4029 `test/postgres-replay-dedupe.test.ts` `pg replay dedupe: first claim wins; replays lose across sibling/restarted instances`
      - 検査 TST-4030 `test/postgres-replay-dedupe.test.ts` `pg replay dedupe: expired entries are pruned and don't block claims forever`
    - PRM-1635 誰がサインインしているかを portal が本体に伝える署名つきの文は、読み戻すと、人の id と名前と、なりすましている管理者がそのまま出る。中身か署名が変えられたもの、別の秘密で署名したもの、期限の切れたもの、人を名指さないもの、形の違うものは断る（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4032 `test/portal-identity.test.ts` `mint → verify roundtrip returns the claims`
      - 検査 TST-4033 `test/portal-identity.test.ts` `a tampered payload fails verification`
      - 検査 TST-4034 `test/portal-identity.test.ts` `the wrong secret fails verification`
      - 検査 TST-4035 `test/portal-identity.test.ts` `an expired token fails verification`
      - 検査 TST-4036 `test/portal-identity.test.ts` `malformed tokens and missing claims are rejected`
    - PRM-1636 AMATE のサービスどうしの署名つきの求めは、時刻・メソッド・問い合わせの付いた道・署名するよう渡された文（ふつうは本文）から作った署名を付け、本体も同じ署名を計算する。署名の秘密が無いときは、署名を付けない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4037 `test/source-auth-sign.test.ts` `canonicalPayload binds method + path + body with newlines`
      - 検査 TST-4038 `test/source-auth-sign.test.ts` `signRequest matches a hand-rolled v0= HMAC over v0:<ts>:<canonical>`
      - 検査 TST-4039 `test/source-auth-sign.test.ts` `source-auth.signRequest delegates to the single-sourced HMAC`
      - 検査 TST-4040 `test/source-auth-sign.test.ts` `signedRequestHeaders: no secret → just the base; secret → x-timestamp + x-signature`
    - PRM-1638 本体が署名した値は、読み戻すと同じ値になり、署名つきの文には方式 HS256 と、秘密から計算した id が入る。中身か署名が変えられたとき、別の秘密で確かめたとき、形の違う文のときは、本体は値を読み取らず、エラーも起こさない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4043 `test/signed-token.test.ts` `round-trips an arbitrary JSON value`
      - 検査 TST-4044 `test/signed-token.test.ts` `mints a compact JWS with an HS256 alg header and a kid derived from the secret`
      - 検査 TST-4045 `test/signed-token.test.ts` `rejects tampered payloads, tampered signatures, and the wrong secret`
      - 検査 TST-4046 `test/signed-token.test.ts` `malformed tokens are null, never throws`
    - PRM-1639 本体が新しい秘密と古い秘密の両方で確かめているあいだは、どちらで署名した文も読める。新しい秘密だけで確かめるようになると、古い秘密で署名した文は読めない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4047 `test/signed-token.test.ts` `key rotation: a verifier holding several secrets accepts tokens minted under any of them`
      - 検査 TST-4048 `test/signed-token.test.ts` `a legacy token verifies under a rotated secret list too`
    - PRM-1640 前に使っていた形で署名した文も、秘密が同じなら今も読める。前の種類の鍵の id が付いた 3 つに分かれた形と、署名を 16 進か base64url で書いた 2 つに分かれた形の両方（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4049 `test/signed-token.test.ts` `still verifies tokens carrying the previous key identifier`
      - 検査 TST-4050 `test/signed-token.test.ts` `still verifies the retired HMAC wire formats (hex and base64url digests)`
    - PRM-1670 サインインした本人の個人の範囲を指した POST /v1/sessions は 201 を返し、その人の Web の会話を、発言の無い形で開く。ほかの人の個人の範囲を指すと 403、範囲を書かないと 400 を返す（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4097 `test/session-spawn-route.test.ts` `a surface can open an empty web conversation for the signed-in person, only where they may chat`
    - PRM-1672 本体が 2 つの秘密の文を比べるとき、同じになるのは、どの文字も同じときだけ。長さの違う文は違う物とし、エラーは起こさない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4099 `test/util-crypto.test.ts` `constantTimeEqual: equal, unequal, and length-mismatched inputs`
    - PRM-2101 alice の頼んだ命令が承認を待つあいだ、alice のサインインの印を持つ署名した求めは、その会話で待っている物を見つけ、命令とともに開ける。同じ会話にいる bob のサインインの印では、前の求めは、ほかの人の承認を待っていることを返し、承認の中身は返さず、後の求めは 404 not_found になる。人のサインインの印が無ければ、どちらも 401 unauthorized になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4701 `test/signed-in-actions.test.ts` `the person who asked sees what waits for their approval, and a colleague in the same chat learns only that someone else must answer`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-111 外した人（退職した人など）は、社内の人として扱われない**（上流）
    - PRM-199 外した人は社内の人として扱われず、メールの大文字と小文字が違っても外れたままで、外したことは AMATE を起こし直しても、同時に動くほかの台でも残り、管理者が手で外した人は、Slack の名簿に戻っても外れたまま（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-814 `test/identity.test.ts` `a deactivated principal classifies as non-internal (fail-closed source, §3)`
      - 検査 TST-815 `test/identity.test.ts` `deactivation folds email case: a leaver stays out under any casing of their address`
      - 検査 TST-816 `test/identity.test.ts` `deactivation is durable: a fresh service over the same backing rehydrates it`
      - 検査 TST-817 `test/identity.test.ts` `a running instance refreshes deactivations written by another instance`
      - 検査 TST-818 `test/identity.test.ts` `a manual deactivation survives roster churn — only reactivate() clears it`
    - PRM-200 Slack の名簿から消えた人は外され、名簿に戻れば戻り、メールでサインインする人は Slack の名簿に無くても外されず、外す操作と戻す操作は監査に残り、AI の求めの印では外す操作ができない（上流）—— 変異 9 本、升 GRD-1・GRD-4
      - 検査 TST-819 `test/identity-offboarding.test.ts` `a roster swap that drops a member deactivates them; reappearing reactivates`
      - 検査 TST-820 `test/identity-offboarding.test.ts` `a Slack roster omission does not deactivate or hide a configured email-auth principal`
      - 検査 TST-821 `test/identity-offboarding.test.ts` `the deactivate/reactivate routes flip classification and are audited`
      - 検査 TST-822 `test/identity-offboarding.test.ts` `an agent capability token cannot reach the principals routes (source-auth only)`
      - 検査 TST-3614 `test/identity-offboarding.test.ts` `a signed-in member's agent capability token is refused by the principals routes`
    - PRM-1875 1 つの組織が手で外した人は、その組織では社内の人として扱われず、別の組織から外れることはない。1 つの組織で同じ人として結んだ 2 つの名前は、別の組織では結ばれない。1 つの組織のために外した人を読み直しても、別の組織の分は読み直さない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4386 `test/tenant-caches.test.ts` `identity rosters and principal links are kept and refreshed per tenant`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-112 管理者として扱われるのは、管理者の権限を与えた人だけ**（上流）
    - PRM-201 AMATE が信頼すると決めたサインインの出どころから、組織を始めた人を管理者にする知らせが来ても、偽の知らせ・ほかの組織やほかの出どころの知らせ・期限の切れた知らせ・ほかの人になりすました知らせ・使い回した知らせは断られ、AMATE の設定で許していなければ断られ、外した人は管理者にならない（上流）—— 変異 1 本、升 GRD-1・GRD-4
      - 検査 TST-823 `test/trusted-admin.test.ts` `provisioning rejects forged, unrelated, expired, impersonated, and replayed assertions`
      - 検査 TST-824 `test/trusted-admin.test.ts` `provisioning needs core opt-in and never reactivates a deactivated founder`
    - PRM-202 管理者かを尋ねる求めに、AMATE は、権限を与えていない人・ほかの組織の人・名前を書いていない求めを管理者でないと答え、署名が無いか合わない求めは断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-825 `test/admin-whoami.test.ts` `whoami reports ungranted, foreign-org and missing actors as not-admin (200)`
      - 検査 TST-828 `test/admin-whoami.test.ts` `with a signing secret set, a whoami GET with a BAD/missing signature is 401`
    - PRM-1385 管理者の表は、種をまく組織に初めて触れたとき、管理者が 1 人もいなければ設定の最初の管理者を置く。外した管理者は戻さず、すでに管理者がいる組織には足さない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3468 `test/admin-grant-store.test.ts` `grant store: seed applies only when empty and never undoes a revoke`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-113 2 つのサインイン（Slack とメールなど）を同じ人としてつなぐのは管理者だけで、つないでも、ほかの人の名前では動かない**（上流）
    - PRM-203 サインインをつなげるのは組織の管理者だけで、AI はつなげず、サインインをそれ自身につなぐことも、つないだサインインにさらにつなぐことも、根拠を書かずにつなぐことも、つないだサインインを別の人につなぎ直すことも断られ、管理者のサインインを管理者でない人につないでその人を管理者にすることもできず、管理者が 2 つのサインインを切り離すと、別々の人に戻る（上流）—— 変異 8 本、升 GRD-1・GRD-4
      - 検査 TST-829 `test/principal-links.test.ts` `refuses self-links, chains, reversed links, missing evidence, and conflicting re-links`
      - 検査 TST-830 `test/principal-links.test.ts` `only an org admin manages links, the agent never does, and a directory member stays canonical`
      - 検査 TST-831 `test/principal-links.test.ts` `deleting the link restores two separate principals`
    - PRM-204 つないだ 2 つのサインインは、どちらの名前でも同じ人として読め、ほかの人の名前では断られ、切り離すと、つないでいた間に作った本人の署名は断られる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-832 `test/principal-links.test.ts` `passes for the canonical viewer, the sign-in itself, and rejects another person`
      - 検査 TST-833 `test/principal-links.test.ts` `accepts a linked sign-in and rejects its stale canonical claim after unlink`
    - PRM-989 carol のブラウザのセッションを通した DELETE /v1/admin/principal-links/:principalId は、メッセージ admin grant required for this scope つきで 403 forbidden を返し、リンクを残して principal_link.delete イベントを書かず、admin-alice の同じ求めは 200 を返し、リンクを取り除いて principal_link.delete イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2641 `test/person-route-refusals.test.ts` `a member who is not an org admin cannot unlink a sign-in from the browser, and the link stays`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-1655 サインインがメールに結びついている人は、非公開のチャンネルの参加者の一覧にそのメールがあるあいだ、そのチャンネルの会話から頼んで、そこの自分の定期実行を止めたり消したりできる。メールが一覧から外れるか結びつきを外して、一覧にその人の id もメールも無くなった後は、そのチャンネルの会話から頼んでも消えない。チャンネルの外の人が、そのチャンネルの会話から頼んでも消えない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4076 `test/postgres-linked-identity-membership.test.ts` `pg: a linked identity manages its own cron in a private channel whose roster lists the linked email`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-120 アプリを開けるのは、持ち主と、持ち主が共有した相手（人・チャンネル・グループ・組織）だけで、共有を外すと、その相手は開けなくなる**（上流）
    - PRM-217 個人のアプリ（1 人が持ち主のアプリ）は、持ち主と、持ち主が共有した人と、共有したチャンネルかグループの名簿に今いる人だけが開け、共有を外すと、その人は開けなくなり、組織のアプリ（組織が持ち主のアプリ）と組織に共有したアプリは、組織のだれでも開け、だれからか分からない求めは、どのアプリも開けない（AMATE）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-873 `test/reach-app.test.ts` `reachApp: org → any non-empty principal; personal → owner only; empty/unknown → denied`
      - 検査 TST-874 `test/reach-app.test.ts` `reachApp: a read grant lets a non-owner reach a personal app; revoke re-denies`
      - 検査 TST-875 `test/reach-app.test.ts` `reachApp: shared-scope read grants require current channel or group membership`
      - 検査 TST-876 `test/reach-app.test.ts` `reachApp: an org grant on a personal app opens it to any verified principal`
      - 検査 TST-1512 `test/reach-app.test.ts`
    - PRM-218 自分が開けるアプリの一覧には、自分のアプリと、自分に共有されたアプリだけが出て、アプリの記録（ログ）と、AI がアプリの画面を読み取る求めは、そのアプリを開ける人にだけ答え、開けない人には、無いアプリと同じ答えを返し、だれからか分からない求めには答えない（AMATE）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-877 `test/reach-app.test.ts` `listAppsForViewer includes owned and ACL-visible apps only`
      - 検査 TST-878 `test/reach-app.test.ts` `HTTP: /v1/apps?principalId= filters through viewer authz`
      - 検査 TST-879 `test/deploy-logs-route.test.ts` `hides denied and missing deployments as not_found`
      - 検査 TST-880 `test/agent-app-fetch.test.ts` `hides an out-of-reach app`
      - 検査 TST-881 `test/agent-app-fetch.test.ts` `requires an identified viewer`
      - 検査 TST-1512 `test/reach-app.test.ts`
    - PRM-219 アプリ自身のアドレス（アプリごとに名前の付いたアドレス）で開くと、サインインしていない人はサインインの画面に送られ、偽のサインインはサインインしていないものとして扱われ、サインインした人でも、共有されていない人は断られ、組織に共有したアプリは組織の人だけが開け、組織の外の来客と組織を離れた人は開けず、前の共有のリンクに付けた印だけでは開けず、サインインなしで開けるようにしたアプリでは、開く人の名前はアプリに渡らず、組織の外への共有を止めると、そのアプリにもサインインが要り、サインインの設定が無いときは、だれも入れない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-882 `test/deploy-subdomain-signin.test.ts` `subdomain ingress: portal sign-in admits the owner, denies strangers, bounces the signed-out`
      - 検査 TST-883 `test/deploy-subdomain-signin.test.ts` `org-wide app access admits only signed-in org members`
      - 検査 TST-884 `test/deploy-subdomain-signin.test.ts` `forwarded app hosts fail closed before core routes when gateway configuration is absent`
      - 検査 TST-885 `test/deploy-subdomain-signin.test.ts` `subdomain ingress: without the session config the domain has no door — a 503, not a bounce`
      - 検査 TST-886 `test/deploy-subdomain-reach.test.ts` `subdomain ingress: a capability link grants nothing — reach is the ACL alone`
    - PRM-220 組織の外の来客は、その人に直に見る共有（開くことだけを許す共有）をしたアプリだけを開け、組織やチャンネルへの共有でも、その人への直せる共有（直すことも許す共有）だけでも開けず、開けたときも、持ち主用の枠（アプリの上に重ねて出す、アプリを直すための操作）には届かず、共有を外すか管理者が手でその人を外すと、同じサインインのままでもすぐ開けなくなり、名前を替えたアプリの共有は、前の名前で新しく作ったアプリに移らず、片づけたアプリ（持ち主が動かすのを止めて、取っておいたアプリ）は、共有されていても開けない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-887 `test/deploy-app-only.test.ts` `app-only gateway checks exact current personal read grants without inherited or management authority`
      - 検査 TST-888 `test/deploy-app-only.test.ts` `gateway parser keeps app-only authority and rejects malformed signed markers`
    - PRM-371 アプリの共有が守るのは動いているアプリ（画面・管理・配備の git）で、共有の無い人は作った場所のメンバーでもそのどれにも届かない。作ったチャンネルやプロジェクトの作業場に残したソースは、その場のメンバー全員の AI が読め、場の外の人の AI は読めない。アプリの権限の画面は、そのことを 1 文で示す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1506 `test/deploy-createdin-manage.test.ts` `the app's sharing guards the running app and its deployment git`
      - 検査 TST-1507 `test/app-workspace-source.test.ts` `a channel member's turn reads the source another member left`
      - 検査 TST-1508 `plugins/web-ui/test/deploy-permissions-note.test.ts` `sharing an app says, in `
      - 検査 TST-1510 `test/deploy-createdin-manage.test.ts`
    - PRM-372 開けないアプリの画面は見つからない旨だけを出し、権限の札と稼働中の版の行を出さない（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1509 `plugins/web-ui/test/apps-page.test.ts` `an app deep link the viewer cannot reach shows the notice without an access badge or a live version`
      - 検査 TST-1511 `plugins/web-ui/test/apps-page.test.ts`
    - PRM-1220 署名した portal の身元を求める配備で、U1 が公開したアプリについて、GET /v1/apps/:id/thumbnail は、サムネイルを持たないアプリと、共有を受けていない U2 と、sec-fetch-dest が document の求めには 404 を返す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-2986 `test/deploy-thumbnail.test.ts` `a published thumbnail survives republishing, is replaced over HTTP by a manager, and is served as sandboxed HTML`
      - 検査 TST-3244 `test/deploy-thumbnail.test.ts`
    - PRM-1221 署名した portal の身元を求める配備で、アプリを公開した U1 がトップの document でない求め（試したのは iframe）で GET /v1/apps/:id/thumbnail を求めると、サムネイルの HTML で終わる本文を text/html で、content-security-policy を sandbox; default-src 'none' で始めて返す。at にサムネイルの時刻を渡すと cache-control に immutable を含め、at を渡さないと no-store にする（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-2986 `test/deploy-thumbnail.test.ts` `a published thumbnail survives republishing, is replaced over HTTP by a manager, and is served as sandboxed HTML`
      - 検査 TST-3244 `test/deploy-thumbnail.test.ts`
    - PRM-2053 動いている回の札を付けて頼むと、公開アプリの記録は、アプリの持ち主の AI と、アプリを共有された人の AI が読める。共有されていない人の AI は、無いアプリを頼んだときと同じ 404 not_found になる（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4638 `test/app-connection-entrances.test.ts` `an app's log is read only by the AI of someone who can open the app`
    - PRM-2054 動いている回の札を付けて頼むと、公開アプリの、名指した番地の頁は、アプリの持ち主の AI と、アプリを共有された人の AI が読める。共有されていない人の AI は、無いアプリを頼んだときと同じ 404 not_found になる（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4626 `test/app-connection-entrances.test.ts`
      - 検査 TST-4639 `test/app-connection-entrances.test.ts` `an app's page is read only by the AI of someone who can open the app`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-121 新しく公開したアプリは、どの会話で公開しても持ち主だけが開け、ほかの人が開けるのは、持ち主が公開とは別に共有した後だけ**（上流）
    - PRM-221 チャンネルで公開したアプリは、公開した人が持ち主になり、チャンネルは作った場所として残り、どの会話で初めて公開しても、共有の相手は無く、サインインなしで開けるようにもならず、ほかの人は開けず、公開と一緒に見せる相手を決めようとすると断られて、共有の操作を使うよう案内され、後から共有した相手は、持ち主が公開し直しても残る（AMATE）—— 変異 2 本、升 GRD-1・GRD-2
      - 検査 TST-889 `test/publish-default-audience.test.ts` `D1: a channel publish is owned by personal:<initiator>, channel recorded as origin`
      - 検査 TST-890 `test/publish-default-audience.test.ts` `first publish is owner-only in every conversation kind`
      - 検査 TST-891 `test/publish-default-audience.test.ts` `publish refuses visibility inputs and points to the share action`
      - 検査 TST-892 `test/publish-default-audience.test.ts` `sharing after publish grants access separately`
      - 検査 TST-1483 `test/publish-default-audience.test.ts`
      - 検査 TST-1485 `test/deploy-app-shell.test.ts` `app shell: a member of the creation channel cannot manage or open the app or its assets without a read grant`
      - 検査 TST-1488 `test/deploy-createdin-manage.test.ts` `principalGitPermission: a member of the channel the app was created in gets no git access without a share`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-122 アプリを直せるのは、持ち主と、直せる共有を受けた相手と、アプリを作ったチャンネルに今いる人だけ**（上流）
    - PRM-222 持ち主はどの会話からでもアプリを直せ、アプリを作ったチャンネルの人も、持ち主から直せる共有を受けるまでは、どの会話からも直せず名前も変えられず、見る共有を受けただけのチャンネルの人と、作ったのと別のチャンネルにいる人は、どの会話からも直せず、チャンネルの名簿を引けないときは、作ったチャンネルの人でもほかの会話からは直せず、直せない人は、アプリをいつも動かしておく設定も変えられない（AMATE）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-893 `test/deploy-publish-gate-parity.test.ts` `canManage: a channel-creation member cannot manage from a DM/other context until the owner shares write`
      - 検査 TST-894 `test/deploy-publish-gate-parity.test.ts` `canManage: a member of a shared-into channel still cannot manage from any context`
      - 検査 TST-895 `test/deploy-publish-gate-parity.test.ts` `canManage: without the resolver, a channel member from a DM context is denied (fallback)`
      - 検査 TST-896 `test/deploy-publish-gate-parity.test.ts` `canManage: the creator may still manage from a DM context`
      - 検査 TST-897 `test/publish-default-audience.test.ts` `D1: a member acting in the creation channel cannot manage the app until the owner shares write`
      - 検査 TST-898 `test/publish-default-audience.test.ts` `Defect-2: acting in a different channel than the one the app was created in does not confer manage`
      - 検査 TST-899 `test/deploy-always-on-route.test.ts` `rejects a caller who does not manage the app`
      - 検査 TST-1484 `test/deploy-publish-gate-parity.test.ts`
    - PRM-223 持ち主用の枠は、直せる人にだけ出て、見る共有を受けた人・偽のサインイン・期限の切れたサインイン・前の持ち主の印（cookie: ブラウザに置く小さな記録）では出ず、直せる共有を見る共有に替えると、次に開いたときから出なくなり、作ったチャンネルの人も、見る共有が無ければアプリを開けない（AMATE）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-900 `test/deploy-app-shell.test.ts` `app shell: a plain visitor (granted, signed in) gets untouched HTML and no shell endpoints`
      - 検査 TST-901 `test/deploy-app-shell.test.ts` `app shell: forged and expired sessions cannot activate the shell`
      - 検査 TST-902 `test/deploy-app-shell.test.ts` `app shell: an old owner cookie cannot override the signed-in viewer`
      - 検査 TST-903 `test/deploy-app-shell.test.ts` `app shell: manage grants are checked on every navigation and version request`
      - 検査 TST-904 `test/deploy-app-shell.test.ts` `app shell: a member of the creation channel cannot manage or open the app or its assets without a read grant`
      - 検査 TST-1491 `test/deploy-app-shell.test.ts`
    - PRM-370 アプリの配備の git の住所には札が入らず、clone・fetch・push はその番の人の札で、その人が番の場に今いる間だけ通り（公開チャンネルは社内の誰でも居る場とみなす）、番が終わった後に始まる要求は通らず（走り出した 1 回の git は終わりまで走る）、明示の共有の取り消しが返った後に ref が書かれることも pack が送られることも無く、札の渡らない所（reach の先・範囲をまたぐ sandbox_id・持ち主の権限で動く実行）では git を打てず、住所が共用の作業場に残っても、共有の無い人の番では読めも押せもせず、見る共有だけの人の番では押せない（AMATE）—— 変異 11 本、升 GRD-1
      - 検査 TST-1502 `test/deploy-git-rw.test.ts` `the git URL carries no credential`
      - 検査 TST-1503 `test/deploy-git-rw.test.ts` `git-url endpoint: write for the owner, read for a read-grantee, 403 for no access`
      - 検査 TST-1504 `test/reach-app.test.ts` `HTTP: each /v1/apps row carries a clonable gitUrl with no credential when ingress is configured`
      - 検査 TST-1505 `test/deploy-git-rw.test.ts`
      - 検査 TST-1513 `test/deploy-git-rw.test.ts` `a turn's capability opens deployment git only while the turn runs and its person is still in the place it ran`
      - 検査 TST-1514 `test/deploy-git-rw.test.ts` `an explicit unshare waits for a push already past its check, so no push writes after the unshare returns`
      - 検査 TST-1515 `test/deploy-git-rw.test.ts` `a push or fetch whose turn ends after its request head arrives is refused before git runs`
      - 検査 TST-1516 `test/deploy-git-rw.test.ts` `a public channel counts as a place everyone in the company is in, so the owner's turn there still reaches git after leaving it`
      - 検査 TST-1517 `test/deploy-git-rw.test.ts` `deployment git refuses an empty or doubled capability header and a URL token with 401`
      - 検査 TST-1540 `test/deploy-git-rw.test.ts` `an explicit unshare waits for a fetch already past its check, so no pack goes out after the unshare returns`
      - 検査 TST-1541 `test/deploy-git-rw.test.ts` `a grant revoke of an app share waits for a fetch already past its check, so no pack goes out after the revoke returns`
      - 検査 TST-1542 `test/deploy-git-rw.test.ts` `a fetch through the app's name waits for an unshare the same as one through its id, so no pack goes out after the unshare returns`
      - 検査 TST-1543 `test/share-app.test.ts` `a transfer queued behind an unshare reads the shares under the lock, so the revoked share does not come back under the new owner`
      - 検査 TST-1544 `test/share-app.test.ts` `an unshare queued behind a transfer reads the owner under the lock, so it never reports success while the share survives`
    - PRM-1082 `POST /v1/apps/:id/thumbnail` は、ownerScopeId が `scopeId("personal", "U1")`、createdBy が `U1` で配った app について、署名された portal の身元で呼ぶと次のように答える。`U2` には 403 を返す。`U1` には thumbnail が `7` なら 400、card の HTML なら 200 を返す。`acl.grant` で `deployment:<id>` の `write` を `scopeId("personal", "U3")` に与えたあとは、`U3` に 200 を返し、最後の `deploy_thumbnail` の監査の principalId を `U3` にする。（上流）—— 変異 5 本、升 GRD-1
      - 検査 TST-2986 `test/deploy-thumbnail.test.ts` `a published thumbnail survives republishing, is replaced over HTTP by a manager, and is served as sandboxed HTML`
- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-127 スキルを直して片づけられるのは、個人のスキルでは持ち主の人、プライベートチャンネルとグループのスキルでは今の参加者だけで、組織を持ち主にしたスキルにできるのは管理者だけ**（上流）
    - PRM-233 個人のスキルは持ち主の人だけが直せ、プライベートチャンネルとグループのスキルは、今の参加者のだれもが、どの会話からでも直して片づけられ、直しても作った人の記録は変わらず、作った人でもチャンネルを離れると直せず、AMATE の名簿（だれがどの会話の参加者かの一覧）で参加者でない人は、前にその会話にいた記録があっても直せず、だれでも入れるチャンネルのスキルは作った人だけが直せ、スキルの一覧の「直せる」の印も、直せる人にだけ付く（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-936 `test/skills-http.test.ts` `GET /v1/skills marks a private-channel skill editable for a member and not for a non-member`
      - 検査 TST-937 `test/skills-http.test.ts` `PUT /v1/skills/:id refuses to edit a skill the caller doesn't own`
      - 検査 TST-938 `test/skills-http.test.ts` `PUT /v1/skills/:id lets a DIFFERENT member of the home channel edit it, preserving provenance and staying live`
      - 検査 TST-939 `test/skills-http.test.ts` `PUT/DELETE /v1/skills/:id refuse a NON-member of the home channel (404/403)`
      - 検査 TST-940 `test/skills-http.test.ts` `an author who LEAVES a private channel loses inline CRUD on its skill (membership, not authorship, decides)`
      - 検査 TST-941 `test/skills-http.test.ts` `management tracks CURRENT directory membership, not a stale session — a session-only non-member cannot edit`
      - 検査 TST-942 `test/skills-http.test.ts` `a group-DM skill is editable by any group member (the group-DM analog of a private channel)`
      - 検査 TST-943 `test/skills-http.test.ts` `a PUBLIC channel (self-joinable) stays owner-only — a non-author member cannot edit it`
      - 検査 TST-944 `test/member-edit-authz.test.ts` `skills: a PUBLIC-channel member may NOT edit or delete a shared skill`
      - 検査 TST-977 `test/skills-http.test.ts` `PUT /v1/skills/:id from a member's own DM (not the channel) still edits — management follows membership, not the turn's scope`
      - 検査 TST-978 `test/skills-http.test.ts` `DELETE /v1/skills/:id lets any member of the home channel archive it`
    - PRM-234 人の権限を持たない求め（定期実行など）は、チャンネルとグループのスキルを作れず、直せず、片づけられず、そこから外へ移すことも、個人のスキルをそこへ移すこともできず、持ち主の人の個人のスキルだけは直して片づけられる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-945 `test/skills-http.test.ts` `a shared-scope skill cannot be created/edited/deleted by a token without the person's authority`
      - 検査 TST-946 `test/skills-http.test.ts` `a PERSONAL-scope token without the person's authority cannot edit or delete a skill homed in a private channel they belong to`
      - 検査 TST-947 `test/skills-http.test.ts` `a PERSONAL-scope token without the person's authority may still edit + delete its OWNER'S OWN personal skill`
      - 検査 TST-948 `test/share-verb.test.ts` `a token without the person's authority cannot MOVE a skill out of its shared home — the move-verb sibling of the shared-skill mutation guard`
      - 検査 TST-949 `test/share-verb.test.ts` `a token without the person's authority cannot MOVE a personal skill INTO a shared scope either — a move that authors a group-wide skill is guarded like create`
    - PRM-235 組織とチーム（組織の中の組）を持ち主にしたスキルは、会話からは作れず、作った人でも会話からは直せず、スキルを組織に出す求めは、共有するときも移すときも、組織に上げる（組織を持ち主にした写しを作る）求めとして扱われ、管理者でない人の求めと、人の権限を持たない求めは断られ、断ったときは共有の記録も残らない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-950 `test/skills-http.test.ts` `POST /v1/skills refuses to home a skill directly in an org or team scope (promotion path only)`
      - 検査 TST-951 `test/skills-http.test.ts` `an ORG- or TEAM-homed skill is never inline-managed, even by its author (promotion/admin only)`
      - 検査 TST-952 `test/share-verb.test.ts` `ceding a skill to the ORG is admin-gated — a non-admin share to org is forbidden, never a silent grant`
      - 検査 TST-953 `test/share-verb.test.ts` `an org admin CAN cede a skill to the org — share to org promotes`
      - 検査 TST-954 `test/share-verb.test.ts` `a token without the person's authority cannot cede a skill to the org, even as an admin`
      - 検査 TST-955 `test/share-verb.test.ts` `ceding a skill to the org via MOVE is also refused for a non-admin (admin gate, not a frictionless move)`
      - 検査 TST-956 `test/share-verb.test.ts` `SkillStore.move changes the home scope in place; org move is refused (use promote)`
      - 検査 TST-1934 `test/share-verb.test.ts` `POST /v1/share: no capability → 403; bad type/missing fields → 400; non-admin org cede → 403`
    - PRM-578 チャンネル C7 にいるがスキル TS を持つチーム alpha にいない U3 が、TS を write 権限つきで C7 に共有する control.shareArtifact は、ok でないと答える（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1997 `test/share-verb.test.ts` `a team member who didn't create a team-owned skill can share it onward; a token without their authority cannot move it out`
      - 検査 TST-3429 `test/share-verb.test.ts`
    - PRM-579 U1 がスキル S1 を受け手 carol に移す control.shareArtifact は、forbidden を返し、何も移さない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2000 `test/share-verb.test.ts` `move into a teammate's personal scope is refused — a move re-homes only into a context you belong to`
    - PRM-580 人の権限のない起動は、非公開チャンネル C1 からグループ G9 へのスキル CM、U1 の個人の範囲からチャンネル C1 へのスキル S1、チーム alpha のスキル TS から personal:U2 への移動を、断って何も動かさず、CM と S1 には forbidden を返す。人の権限を運ぶ同じ CM と S1 の移動は通る（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-948 `test/share-verb.test.ts` `a token without the person's authority cannot MOVE a skill out of its shared home — the move-verb sibling of the shared-skill mutation guard`
      - 検査 TST-949 `test/share-verb.test.ts` `a token without the person's authority cannot MOVE a personal skill INTO a shared scope either — a move that authors a group-wide skill is guarded like create`
      - 検査 TST-1997 `test/share-verb.test.ts` `a team member who didn't create a team-owned skill can share it onward; a token without their authority cannot move it out`
      - 検査 TST-3429 `test/share-verb.test.ts`
    - PRM-1381 AI の skills の道具の share は、その id のスキルを名指した相手へ共有するよう頼み、断られたとき（持ち主でない）はその理由を AI に見せる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3465 `test/agent-tools-resources.test.ts` `resource actions preserve sharing targets and file contents`
- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-128 片づけたスキル（使うのを止めて、記録だけ残したスキル）は AI に渡らず、戻せるのは、そのスキルを直せる人だけ**（上流）
    - PRM-236 片づけたスキルは、AI が名前を指しても渡らず、AI に示すスキルの一覧にも出ないが、記録は残り、もう一度公開するか、直せる人が戻すと使え、片づけたスキルの名前で新しいスキルを作れ、管理者が片づけたチャンネルのスキルは、参加者が直しても戻らず、中身も変わらない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-957 `test/skill-archive.test.ts` `archive stops a skill resolving but keeps the record`
      - 検査 TST-958 `test/skill-archive.test.ts` `an archived skill can be re-published (resurrection on re-import)`
      - 検査 TST-959 `test/skills-http.test.ts` `DELETE /v1/skills/:id archives an owned personal skill`
      - 検査 TST-960 `test/skills-http.test.ts` `an archived skill can be restored by its manager`
      - 検査 TST-961 `test/skills-http.test.ts` `an archived skill name can be reused for a replacement`
      - 検査 TST-962 `test/member-edit-authz.test.ts` `skills: a member CANNOT resurrect an admin-archived shared skill via an inline edit`
- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-129 スキルのファイルは、作業場の中のそのスキルの置き場所にだけ書き出され、ほかのスキルのファイルも、スキルの本文も書き換えない**（上流）
    - PRM-238 スキルのファイルを作業場に書き出すとき、置き場所の名前は確かめてから使い、置き場所の外を指す道のファイル（../ で始まるものなど）は書き出さず、ファイルの中に SKILL.md（スキルの本文のファイル）があっても、確かめた本文を書き換えず、パックの共有のファイルは、そのパックの置き場所の下にだけ置く（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-967 `test/skills-materialize.test.ts` `materialized skill directory names are validated and never lossy`
      - 検査 TST-968 `test/skills-materialize.test.ts` `unsafe asset paths are skipped rather than escaping the skill directory`
      - 検査 TST-969 `test/skills-materialize.test.ts` `materializeSkillTree confines a pack's shared bundle below its pack root`
      - 検査 TST-970 `test/skills-materialize.test.ts` `text assets get the same path rewrite as the body and cannot shadow SKILL.md`
    - PRM-239 2 つのパックが同じ道の共有のファイルを持っても互いに書き換えず、ほかの持ち主のスキルがすでに持つ道のファイルを持つパックは取り込まれず、書き出すと置き場所の外に出るか、ほかのスキルの置き場所と紛れる名前（..・/ や \ を含む名前・空白を含む名前など）のスキルは作れず、保存した記録にそういう名前があっても公開できず、AI にも示されない（上流）—— 変異 5 本、升 GRD-1
      - 検査 TST-971 `test/skill-packs-routes.test.ts` `supporting files are namespaced per pack, so same paths never clobber`
      - 検査 TST-972 `test/ingest.test.ts` `a shared bundle cannot clobber a skill record in another scope`
      - 検査 TST-973 `test/durable-stores.test.ts` `skill mutations reject names that could escape or collide when materialized`
- 掛かる業務の節: REQ-53 管理画面と組織の設定
  - **REQ-130 管理画面を使えるのは組織の管理者だけで、管理者を増やす・外す操作と、なりすまし（管理者がほかの人として AMATE を使うこと）を始める操作も、管理者だけができる**（上流）
    - PRM-241 管理画面の route（/api/admin/…）は、サインインしていないブラウザ（cookie なし・期限切れ・別の組織の cookie）の求めを 401 で断り、断る求めには、管理者を増やす・外す、記憶のノートを書き換える、定期実行の送り先を変える、パックを扱う、利用者の一覧・外部サービスの鍵の一覧・範囲の一覧を見る、ファイルと費用の表を取り出す求めが入り、断った管理者を増やす求めで誰も管理者にならない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-2338 `test/admin-browser.test.ts` `every admin page refuses a browser that is not signed in, and an unsigned grant changes nobody's role`
    - PRM-242 AMATE の本体は、管理画面で会話の一覧・会話の記録・応答の速さの数・利用の続き具合・外への通信の記録・利用者の一覧・Slack の写し（AMATE が残す Slack の会話の写し）・作ったもの（定期実行・スキルなど）の一覧を見る求めを、管理者でない人から受けると断り、範囲を書くはずの求めに範囲が無いときも断り、利用者の一覧・利用の続き具合・作ったものの一覧を見たことは、監査の記録に残る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-987 `test/admin-observability.test.ts` `admin observability enforces scope grants (authz is the boundary)`
      - 検査 TST-988 `test/admin-egress.test.ts` `egress: authz is the boundary (scope grant required, scope required)`
      - 検査 TST-990 `test/admin-retention.test.ts` `retention endpoint: org-wide, org_admin-gated, audited; non-org scopes rejected`
      - 検査 TST-991 `test/admin-slack-mirror.test.ts` `the mirror is org-admin only and requires a container or query`
      - 検査 TST-992 `test/admin-users.test.ts` `/v1/admin/users: org_admin sees the roster + grants; a non-admin is denied; audited`
      - 検査 TST-993 `test/admin-artifact-pages.test.ts` `per-kind artifact reads are scope-filtered, authz-gated, and audited`
    - PRM-243 管理者を増やす・外す操作は組織の管理者だけができ、管理者でない人の求めは断られ、チームの管理者などのほかの役の求めと、範囲の合わない求めと、だれを管理者にするかが無い求めも断られ、組織の最後の管理者は外せず、1 人の名前が大文字と小文字の違いで 2 つ記録されていても、管理者 1 人と数える（上流）—— 変異 1 本、升 GRD-1・GRD-4
      - 検査 TST-994 `test/admin-grants.test.ts` `a team_admin grant is rejected (400) — the role is unsupported / not wired to data`
      - 検査 TST-995 `test/admin-grants.test.ts` `a non-admin cannot grant (403) — grant mutation is org_admin only`
      - 検査 TST-996 `test/admin-grants.test.ts` `malformed grants are rejected (400): bad role, removed role, scope mismatch, missing principal`
      - 検査 TST-997 `test/admin-grants.test.ts` `the last-admin guard counts one person's case-variant grants as ONE admin`
      - 検査 TST-998 `test/admin-grants.test.ts` `a non-admin cannot revoke (403)`
      - 検査 TST-999 `test/admin-grants.test.ts` `the last org admin cannot be revoked (400 lock-out guard)`
    - PRM-244 なりすましを始められるのは組織の管理者だけで、管理者でない人は始めることも終えることもできず、管理者は自分自身にはなりすませず、だれになりすますかが無い求めは断られ、始めたことと終えたことは監査の記録に残る（上流）—— 変異 7 本、升 GRD-1・GRD-4
      - 検査 TST-1000 `test/admin-impersonate.test.ts` `an org admin can start impersonating a user; audited`
      - 検査 TST-1001 `test/admin-impersonate.test.ts` `a non-admin cannot impersonate (403) — gated by the live grant store`
      - 検査 TST-1002 `test/admin-impersonate.test.ts` `an admin cannot impersonate themselves (400)`
      - 検査 TST-1003 `test/admin-impersonate.test.ts` `an empty target is rejected (400)`
      - 検査 TST-1004 `test/admin-impersonate.test.ts` `stopping impersonation is audited`
    - PRM-303 管理画面で記憶のノートを読む・書く求めは、管理者でない人からは 403 で断られ、断られた書く求めは記憶に何も書かず、範囲の無い読む求めは 400 で断られ、管理者は、チャンネルなど自分のものでない範囲の記憶も読み、丸ごと置き換え、空にでき、読み書きの後、監査の記録に読んだ印と書いた印が在る（上流）—— 変異 1 本、升 GRD-1・GRD-4
      - 検査 TST-1252 `test/memory-http.test.ts` `an admin edits any scope's facts by id; non-admins are refused without a write`
    - PRM-304 管理画面で利用者を新品に戻す求めは、管理者でない人からは 403 で断られ、個人の会話が 1 件の人を管理者が戻すと、その会話が消え、始めの案内は始める前に戻る（上流）—— 変異 1 本、升 GRD-1・GRD-4
      - 検査 TST-1254 `test/admin-users.test.ts` `/v1/admin/users/:principalId/reset: deletes the user's personal sessions + clears onboarding; non-admin denied; audited`
    - PRM-415 組織の管理者でないサインインした人は、管理画面と、ポータルが前に置く /admin/ の下のすべての道（/admin/ に畳まれる道を含む）で、求めが管理プラグインに届く前に 403 で断られ、組織の管理者の求めはその管理者として通る（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-420 組織の管理者でないサインインした人は、GET /v1/admin/directory でメンバー名簿を検索すると 403 で断られ、組織の管理者の検索は、名前や id を一致するメンバーに解決する（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1690 `test/admin-users.test.ts` `/v1/admin/directory: org_admin resolves a name or id to candidates; empty query → []; non-admin denied`
    - PRM-421 組織の管理者でない人は、POST /v1/admin/external-users で外部ユーザーを招くと 403 で断られ、組織の管理者の招待は、その外部ユーザーをその管理者が招いたものとして保存し、ユーザーとは別に一覧し、監査される（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1691 `test/admin-external-users.test.ts` `inviting an external user stores the record, lists it as active, audits, and reports the missing mailer`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4770 `test/admin-refusal-entrances.test.ts` `PRM-421: a person who is not an org admin is refused with 403 when inviting an external user, while an org admin's invitation is stored, listed apart and audited`
    - PRM-422 組織の管理者でない人は、POST /v1/admin/model-registry/lookup でモデルをその場で引くことも、POST /v1/admin/model-registry/:model/enable で組み込みのモデルを有効にすることも 403 で断られ、組織の管理者が有効にすると、モデルは足される前に提供元で確かめられる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-1692 `test/admin-model-lookup.test.ts` `live lookup is admin-only and builtin enable verifies without a duplicate or changed default`
    - PRM-423 Slack の導入の処理は、組織の管理者でない人を、導入の状態を読むものも Slack の設定や導入を始めるものも 403 で断り、組織の管理者には設定のリンクを渡し、選んだ手順を始める（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1693 `test/slack-setup-route.test.ts` `admin status supplies stable links before creation without enabling installation`
      - 検査 TST-1694 `test/slack-setup-route.test.ts` `explicit browser start selects setup or installation and rejects arbitrary steps`
    - PRM-592 PUT /v1/admin/model-registry/:model は、組織の管理者でない x-admin-actor bob@default-org に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1979 `test/model-overlay.test.ts` `live admin lifecycle is authorized, audited, immediately selectable and removed on delete`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4771 `test/admin-refusal-entrances.test.ts` `PRM-592: PUT /v1/admin/model-registry/:model answers 403 to x-admin-actor bob@default-org, who is not an org admin`
    - PRM-593 DELETE /v1/admin/model-registry/:model は、組織の管理者でない x-admin-actor bob@default-org に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1979 `test/model-overlay.test.ts` `live admin lifecycle is authorized, audited, immediately selectable and removed on delete`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4772 `test/admin-refusal-entrances.test.ts` `PRM-593: DELETE /v1/admin/model-registry/:model answers 403 to x-admin-actor bob@default-org, who is not an org admin`
    - PRM-594 提供元 anthropic と verify true の POST /v1/admin/model-registry/claude-opus-4-6/enable は、組織の管理者でない x-admin-actor bob@default-org に 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1692 `test/admin-model-lookup.test.ts` `live lookup is admin-only and builtin enable verifies without a duplicate or changed default`
    - PRM-595 PUT /v1/admin/scopes/:scope/:resource は、org:default-org のブランドの強調色と、その cron・subagent・fallback の実行時（admin-resources）、その基本モデル claude-opus-4-8 とブラウザ操作のステップ上限 120（admin-observability）について、x-admin-actor nobody@default-org に 403 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1980 `test/admin-resources.test.ts` `branding governance validates, round-trips through surface-config, clears, and is org-admin-only`
      - 検査 TST-1981 `test/admin-resources.test.ts` `org purpose runtimes round-trip, validate, and clear independently`
      - 検査 TST-1982 `test/admin-observability.test.ts` `admin governance: base model round-trips per-scope, validates ids`
      - 検査 TST-1983 `test/admin-observability.test.ts` `admin governance: browse-max-steps round-trips, validates, and is org-scoped`
    - PRM-596 a@corp.example への POST /v1/admin/users/invite は、組織の管理者でない x-admin-actor user-uma@default-org に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1985 `test/admin-external-users.test.ts` `teammate invitations validate expiry, require admin, and do not demote existing admins`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4773 `test/admin-refusal-entrances.test.ts` `PRM-596: POST /v1/admin/users/invite for a@corp.example answers 403 to x-admin-actor user-uma@default-org, who is not an org admin`
    - PRM-900 apply true つきの POST /v1/admin/users/U1/offboard は、管理者の付与を持たない x-admin-actor user-uma@default-org に 403 を返し、U1 は internal のままである。apply true つきの POST /v1/admin/users/admin-alice/offboard は、x-admin-actor admin-alice@default-org に 400 を返し、admin-alice は internal のままである（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-2500 `test/admin-offboard.test.ts` `offboarding refuses non-admins, the admin themselves, and unknown body fields`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4774 `test/admin-refusal-entrances.test.ts` `PRM-900: offboard of U1 with apply true answers 403 to user-uma and U1 stays internal; admin-alice offboarding admin-alice answers 400 and admin-alice stays internal`
    - PRM-901 本文のない POST /v1/admin/users/U1/reactivate は、管理者の付与を持たない x-admin-actor user-uma@default-org に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2500 `test/admin-offboard.test.ts` `offboarding refuses non-admins, the admin themselves, and unknown body fields`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4775 `test/admin-refusal-entrances.test.ts` `PRM-901: POST /v1/admin/users/U1/reactivate with no body answers 403 to x-admin-actor user-uma@default-org, who holds no admin grant`
    - PRM-930 8 つの /v1/admin/memory-registry route（registry の読み取り、brain の読み取り・put・削除、binding の読み取り・put・削除、member-brains の put）は、管理者の付与を持たない x-admin-actor U-nobody@default-org に、personal:U1、brain.acme.example、qm-personal のどれも名指さずに 403 を返し、registry の記録は元のままである（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2525 `test/memory-registry-pg.test.ts` `org-admin routes: admins only, secrets write-only, env providers read-only, audited`
      - 検査 TST-2526 `test/memory-registry-pg.test.ts` `a member without an admin grant reaches no registry route and changes nothing`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4776 `test/admin-refusal-entrances.test.ts` `PRM-930: the 8 /v1/admin/memory-registry routes answer 403 to x-admin-actor U-nobody@default-org, naming none of personal:U1, brain.acme.example or qm-personal, and the registry record stays as it was`
    - PRM-931 admin-alice のブラウザの cookie が admin-bob になりすましている状態を通して、8 つの memory registry の管理ページはそれぞれ、その /api の道でも /v1 の道でも 403 Unavailable while impersonating. を返し、admin-alice 自身の cookie から https://evil.example で行うそれぞれの書き込みは 403 cross-origin request refused を返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2530 `test/admin-browser.test.ts` `every admin page refuses an impersonating admin, even when the target is an admin, and foreign-origin writes`
      - 検査 TST-2531 `test/admin-browser.test.ts`
    - PRM-983 組織の範囲の GET /v1/admin/deliveries/shadow は、carol の署名されたポータルの身元に、メッセージ admin grant required for this scope つきで 403 forbidden を返して deliveries.shadow.read のイベントを書かず、admin-alice の同じ求めは 200 を返して 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2635 `test/person-route-refusals.test.ts` `the shadow deliveries refuse a member who is not an org admin, and the refusal reads nothing`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-984 carol のブラウザのセッションを通した DELETE /v1/admin/external-users/:email は、メッセージ admin grant required for this scope つきで 403 forbidden を返し、招いた外部ユーザーの記録を変えず、メールを internal に分類したままにして external_user.revoke イベントを書かず、admin-alice の同じ求めは 200 を返し、その後、外部ユーザーの記録が変わり、メールは guest に分類され、external_user.revoke イベントが 1 つ書かれる（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2636 `test/person-route-refusals.test.ts` `a member who is not an org admin cannot revoke an external user from the browser, and the user stays active`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-991 組織の範囲の alice の個人のスキルの GET /v1/admin/skills/:id は、carol のブラウザのセッションを通すと、メッセージ admin grant required for this scope つきで 403 forbidden を返して skill.read イベントを書かず、admin-alice の同じ求めはスキルの本文つきで 200 を返し、skill.read イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2643 `test/person-route-refusals.test.ts` `a skill's admin page refuses a member who is not an org admin, and the refusal reads nothing`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-992 carol のブラウザのセッションを通した GET /v1/admin/slack-installation は、メッセージ admin grant required for this scope つきで 403 forbidden を返して slack-installation.read イベントを書かず、admin-alice の同じ求めは 200 を返して 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2644 `test/person-route-refusals.test.ts` `the Slack installation page refuses a member who is not an org admin, and the refusal reads nothing`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-993 carol のブラウザのセッションを通した POST /v1/admin/slack-installation/start は、メッセージ admin grant required for this scope つきで 403 forbidden を返し、導入を始めず slack-installation.managed-start イベントを書かず、admin-alice の同じ求めは導入の URL つきで 200 を返し、導入の手順を 1 度始めて slack-installation.managed-start イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2645 `test/person-route-refusals.test.ts` `a member who is not an org admin cannot start the Slack installation, and it does not start`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-1024 memory-http と skill-packs-routes の試験が立てる、署名を確かめない試験用の server は、管理者の付与を何も持たない、つまり org_admin の付与も owner に当たる付与も持たない x-admin-actor nobody@default-org の次の求めに、403 を返す。GET /v1/admin/memory/scopes。そのノートに保存された事実の id での DELETE /v1/admin/memory?scope=channel:C9 で、その後もノートはその事実を持つ。登録されたパックの GET /v1/admin/skill-packs/:id/catalog。登録された固定のパックへの syncMode tracked つきの PATCH /v1/admin/skill-packs/:id で、その後もパックは固定のままである。登録されたパックの DELETE /v1/admin/skill-packs/:id で、その後もそのパックは登録された唯一のパックである。登録されたパックの POST /v1/admin/skill-packs/:id/sync（AMATE）—— 変異 15 本、升 GRD-1
      - 検査 TST-2115 `test/memory-http.test.ts` `a non-admin's DELETE of a scope's facts is refused with 403 and the notebook keeps them`
      - 検査 TST-2116 `test/memory-http.test.ts` `the admin memory directory lists every known scope, notebooks-first (powers the picker)`
      - 検査 TST-2117 `test/skill-packs-routes.test.ts` `a non-admin cannot browse a pack's catalog`
      - 検査 TST-2118 `test/skill-packs-routes.test.ts` `a non-admin cannot edit a pack, and the pack keeps its settings`
      - 検査 TST-2119 `test/skill-packs-routes.test.ts` `a non-admin cannot remove a pack, and the pack stays registered`
      - 検査 TST-2120 `test/skill-packs-routes.test.ts` `a non-admin cannot sync a pack`
      - 検査 TST-2122 `test/skill-packs-routes.test.ts`
    - PRM-1100 GET /me は、alice@example.com に permissions [] を返し、alice@example.com の inbox_loops の旗を入れた後は ["loops", "inbox"] を返す。このとき bob@example.com には [] を返す。admin-alice が carol@example.com になりすますと、permissions []、user "carol@example.com"、impersonatedBy "admin-alice"、displayName null を返し、analytics と browserErrors は返さない（undefined）。admin-alice が admin-bob になりすますと、permissions [] と user "admin-bob" を返す。なりすまさない admin-alice と admin-bob には ["admin"] を返す。admin-bob になりすました cookie での GET /api/admin/users は 403 を返す。canView("loops") は appState.me.permissions が [] のとき false、["loops"] のとき true を返し、canView("chats") は permissions が [] のとき true を返す。（上流）—— 変異 13 本、升 GRD-1
      - 検査 TST-3080 `test/web-me.test.ts` `loops and inbox permissions follow the person's inbox_loops flag`
      - 検査 TST-3081 `test/web-me.test.ts` `an impersonating admin sees the target's /me, marked as impersonated and without analytics or error reporting`
      - 検査 TST-3082 `test/web-me.test.ts` `an admin impersonating another admin gets no admin pages, since every admin route refuses impersonation`
      - 検査 TST-3083 `plugins/web-ui/test/permissions.test.ts` `loops view requires the loops permission`
    - PRM-1158 admin-alice が org_admin を持つあいだ、POST /v1/admin/slack-installation/create は、owner の役を持つ owner-pat に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-3152 `test/admin-owner-role.test.ts` `owner whoami, org management, private-read denial, and privilege-escalation refusal`
      - 検査 TST-4769 `test/admin-refusal-entrances.test.ts`
      - 検査 TST-4777 `test/admin-refusal-entrances.test.ts` `PRM-1158: while admin-alice holds org_admin, POST /v1/admin/slack-installation/create answers 403 to owner-pat, who holds the owner role`
    - PRM-1395 GET・PUT・DELETE /v1/admin/slack-config-token は、組織の管理者でないサインイン済みの人に 403 を返す。管理者には、access token の PUT に 200 を返し、その後の GET は token を見せずに設定済みと答え、DELETE の後の GET は未設定と答える（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-3485 `test/web-route-answers.test.ts` `the workspace Slack token is shown, saved and removed only by an org admin`
      - 検査 TST-3534 `test/web-route-answers.test.ts`
    - PRM-1490 管理者用の URL の文字を % の記号に書きかえて送っても、入口で 404 になる。ふつうの書き方の URL は、いつもの権限の確認を通る（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-3634 `test/admin-gate-encoded-path.test.ts`
      - 検査 TST-3635 `test/admin-gate-encoded-path.test.ts` `a percent-encoded admin path is refused before any route, while its plain spelling meets the gate`
      - 検査 TST-3636 `test/admin-gate-encoded-path.test.ts` `an admin content write spelled with percent-encoding never reaches its route`
      - 検査 TST-3637 `test/admin-gate-encoded-path.test.ts` `a scope percent-encoded into an admin path still reaches its route and its gate`
    - PRM-1869 本体が、配備の設定に書いた管理者を書き込むのは、配備が起動のときに結ばれる組織だけで、別の組織には書き込まない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4379 `test/tenant-caches.test.ts` `admin seed grants go only to the boot tenant, once`
    - PRM-2062 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、管理者が保存したモデルの定義を消せ、そのモデルは登録から外れる。管理者でない mallory は 403 forbidden になり、定義は残る（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4648 `test/model-setting-entrances.test.ts` `an admin deletes a model definition from the web screen, and a non-admin does not`
    - PRM-2063 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者が、AMATE がはじめから知っているモデルを探すと、その定義が返り、探しただけでは、そのモデルは画面で選べるモデルに足されない。管理者でない mallory は 403 forbidden になり、定義は返らない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4649 `test/model-setting-entrances.test.ts` `an admin looks a model up from the web screen without adding it to the picker, and a non-admin gets nothing`
    - PRM-2080 配備の秘密で署名し、本人の印を付けた求めで、組織の管理者が bob になり代わることを始めると、200 が返り、監査の記録に impersonate.start が管理者と bob の id つきで残り、終えると、200 が返り、impersonate.stop が同じ 2 つの id つきで残る。管理者でない mallory は、始めるのも終えるのも 403 forbidden になり、管理者本人の AI も、どちらも 403 forbidden になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4679 `test/people-and-connection-entrances.test.ts` `only an admin's signed request starts and ends acting as another person, and the admin's agent does neither`
    - PRM-2081 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、bob を新品に戻せる。bob の 1 件の個人の会話は消え、始めの案内は、終えた状態から始める前に戻る。管理者でない mallory は 403 forbidden になり、会話も案内も元のまま残る（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4680 `test/people-and-connection-entrances.test.ts` `an admin returns a person to brand new from the web screen, and a non-admin changes nothing`
    - PRM-2082 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、newcomer@example.com を仲間として招け、その宛先は招いた人の一覧に載る。管理者でない mallory は 403 forbidden になり、管理者本人の AI も 403 forbidden になり、どちらでも招いた人は増えない（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4681 `test/people-and-connection-entrances.test.ts` `an admin invites a teammate from the web screen, and neither a non-admin nor the admin's agent does`
    - PRM-2083 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者が carol を外す求めは、apply を付けなければ applied が false で返り、carol は社内の人のままである。apply を true にすると、carol は社内の人として扱われなくなり、管理者が carol を戻すと、また社内の人として扱われる。管理者でない mallory は、外すのも戻すのも 403 forbidden になり、carol の扱いは変わらない（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4682 `test/people-and-connection-entrances.test.ts` `removing a person takes an admin who says apply, and only an admin lets the person back in`
    - PRM-2084 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、bot の鍵と app の鍵で会社の Slack をつなげ、AMATE はその bot の鍵を持つ。答えにはどちらの鍵も出ない。管理者が外すと、AMATE は bot の鍵を持たなくなる。管理者でない mallory は、つなぐ求めが、Slack に何も尋ねないうちに 403 forbidden になり、外す求めも 403 forbidden になって、bot の鍵は残る（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4683 `test/people-and-connection-entrances.test.ts` `an admin connects and disconnects the company's Slack from the web screen, and a non-admin does neither`
    - PRM-2085 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、会社のアプリを Slack に作らせることができ、AMATE は Slack が付けた id を持つ。答えには、アプリの client secret も signing secret も、管理者が送った設定用のトークンも出ない。管理者でない mallory は 403 forbidden になり、Slack には何も尋ねない（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4684 `test/people-and-connection-entrances.test.ts` `an admin has Slack make the company's app from the web screen, and a non-admin does not`
    - PRM-2087 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、スキルパックを v1 の版から v2 の版へ移せる。管理者でない mallory は 403 forbidden になり、パックは v1 のままである（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4686 `test/people-and-connection-entrances.test.ts` `an admin moves a skill pack to another version from the web screen, and a non-admin does not`
    - PRM-2089 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、会社の記憶にある 2 つの事実のうち 1 つを消せ、もう 1 つは残る。管理者でない mallory は 403 forbidden になり、2 つとも残る（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4688 `test/people-and-connection-entrances.test.ts` `an admin erases one fact from the company's memory from the web screen, and a non-admin erases nothing`
    - PRM-2090 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、bob の個人の記憶を外の記憶サービスにつなぐ結び付けを消せ、続けて、そのサービスの登録も消せる。管理者でない mallory はどちらも 403 forbidden になり、管理者本人の AI もどちらも 403 forbidden になって、結び付けもサービスの登録も残る（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4689 `test/people-and-connection-entrances.test.ts` `an admin deletes a memory binding and then its brain from the web screen, and neither a non-admin nor the admin's agent does`
    - PRM-2091 管理者は画面から、bob の会話を開き、その中の 1 つの発言を番号で開ける。会話を開いたことは、管理者・会話・bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 8 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4691 `test/admin-private-read-entrances.test.ts` `an admin opens another person's conversation and one entry of it, and a non-admin and the admin's agent in a channel open neither`
    - PRM-2092 管理者は画面から、bob の会話の 1 つの回がモデルへ送った中身を読める。読んだことは、管理者・会話・bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4692 `test/admin-private-read-entrances.test.ts` `an admin reads what a conversation sent to the model, and a non-admin and the admin's agent in a channel do not`
    - PRM-2093 管理者は画面から、bob の範囲を指すと、bob の file の載った一覧を受け取り、そこに mallory の file は載らない。読んだことは、管理者と bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4693 `test/admin-private-read-entrances.test.ts` `an admin lists the files of the person named, and a non-admin and the admin's agent in a channel do not`
    - PRM-2094 管理者は画面から、AMATE が写しを残す 2 つの Slack のチャンネルを一覧で見て、1 つを開け、そこにはそのチャンネルの発言が出て、もう 1 つの発言は出ない。どちらも管理者の名とともに監査の記録に残り、開いた方はチャンネルの名も残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 10 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4694 `test/admin-private-read-entrances.test.ts` `an admin lists the kept Slack channels and reads one, and a non-admin and the admin's agent in a channel do neither`
    - PRM-2095 管理者は画面から、bob の範囲を指すと、bob の定期実行の載った一覧を受け取り、そこに mallory の定期実行は載らず、1 つを開いて、頼まれた中身を読める。どちらも管理者と bob の範囲の名とともに監査の記録に残り、開いた方は定期実行の番号も残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 10 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4695 `test/admin-private-read-entrances.test.ts` `an admin lists the scheduled runs of the person named and opens one, and a non-admin and the admin's agent in a channel do neither`
    - PRM-2096 管理者は画面から、bob の範囲に置いた鍵が 1 回使われたことを見られる。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4696 `test/admin-private-read-entrances.test.ts` `an admin sees how often a person's kept credential was used, and a non-admin and the admin's agent in a channel do not`
    - PRM-2097 管理者は画面から、bob の範囲を指すと、bob のスキルの載った一覧を受け取り、そこに mallory のスキルは載らない。読んだことは、管理者と bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4697 `test/admin-private-read-entrances.test.ts` `an admin lists the skills of the person named, and a non-admin and the admin's agent in a channel do not`
    - PRM-2102 管理者は画面から、チャンネルを指すと、AMATE がそこで話した理由を読め、ほかのチャンネルで話した理由は出ず、そのチャンネルの件数も見られる。読んだことは、管理者とチャンネルの名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4702 `test/admin-private-read-entrances.test.ts` `an admin reads why AMATE spoke or kept quiet in a channel, and a non-admin and the admin's agent in a channel do not`
    - PRM-2103 管理者は画面から、チャンネルを指すと、AMATE がそこの発言に付けた絵文字を発言とともに見られ、ほかのチャンネルの分は出ず、そのチャンネルの件数も見られる。読んだことは、管理者とチャンネルの名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4703 `test/admin-private-read-entrances.test.ts` `an admin reads which emoji AMATE put on a channel's messages, and a non-admin and the admin's agent in a channel do not`
    - PRM-2104 管理者は画面から、bob の範囲を指すと、bob の公開アプリの載った一覧を受け取り、そこに mallory の公開アプリは載らない。読んだことは、管理者と bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4704 `test/admin-private-read-entrances.test.ts` `an admin lists the published apps of the person named, and a non-admin and the admin's agent in a channel do not`
    - PRM-2105 管理者は画面から、bob の範囲を指すと、bob の仕事が、預けた鍵でつないだ外の相手と、つなぐのを断られた外の相手を見られ、mallory の仕事の相手は出ず、断られた件数も見られる。読んだことは、管理者と bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 8 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4705 `test/admin-private-read-entrances.test.ts` `an admin reads which outside hosts the work of the person named reached or was refused, and a non-admin and the admin's agent in a channel do not`
    - PRM-2106 管理者は画面から、bob の範囲を指すと、bob の仕事で起きた誤りを読め、mallory の仕事の誤りは出ない。読んだことは、管理者と bob の範囲の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4706 `test/admin-private-read-entrances.test.ts` `an admin reads the errors in the work of the person named, and a non-admin and the admin's agent in a channel do not`
    - PRM-2107 管理者のサインインの印を持つ署名した求めは、危ないとして止めた発言を理由とともに一覧で返し、サインインの記録は一覧に入れない。読んだことは、管理者の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になる。管理者本人の AI は、管理者との DM で頼まれると中身を受け取り、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4690 `test/admin-private-read-entrances.test.ts`
      - 検査 TST-4707 `test/admin-private-read-entrances.test.ts` `an admin's signed request lists the messages stopped as unsafe, and a non-admin and the admin's agent in a channel do not`
    - PRM-2108 管理者は画面から、carol の初めの案内がどこまで進んだかを変えられる。変えたことは、管理者・carol・新しい状態の名とともに監査の記録に残る。管理者でない mallory は 403 forbidden になり、案内は元のまま残る。管理者本人の AI は、管理者との DM で頼まれると変えられ、Open でないチャンネルで頼まれると、DM で頼むよう勧める文の付いた 403 forbidden になり、何も変えない（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4708 `test/people-and-connection-entrances.test.ts` `an admin and the admin's agent in a DM set how far a person's first-time guide is, and a non-admin and that agent in a channel do not`
- 掛かる業務の節: REQ-53 管理画面と組織の設定
  - **REQ-131 AI が管理者の代わりに管理画面の求めを出すときは、管理者がその場で頼んだ求めだけが通り、管理者を増やす・外す操作は、管理者がその求めを承認したときだけ AI から通り、なりすましは AI からはできず、ほかの人の中身は管理者の DM からだけ読める**（上流）
    - PRM-245 AI の求めの印を付けた管理画面の求めは、印の人が今も管理者のときだけ通り、管理者でない人の印に管理者の名前を足しても管理者にならず、印の宛先（印をどこで使ってよいか）が管理画面でない印・宛先の無い印・人の権限を持たない印は、印の人が管理者でも通らず、管理者を外すと、外す前に作った印もすぐ通らなくなる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1005 `test/admin-agent-capability.test.ts` `a non-admin's capability token gets 403 from admin routes (gate routes, the grant store decides)`
      - 検査 TST-1006 `test/admin-agent-capability.test.ts` `x-admin-actor cannot escalate a capability token — the header is the portal's source-authed door`
      - 検査 TST-1007 `test/admin-agent-capability.test.ts` `a wrong-audience or aud-less token never opens the admin door`
      - 検査 TST-1008 `test/admin-agent-capability.test.ts` `a token carrying no person's authority cannot act as an admin, even when its actor holds the grant`
      - 検査 TST-1010 `test/admin-agent-capability.test.ts` `revoking the admin grant cuts off an already-minted token immediately`
    - PRM-246 なりすましの始めは、管理者本人の AI の求めの印でも 403（portal-only）で断られ、終わりも 403 で断られる（上流）—— 変異 2 本、升 GRD-1・GRD-4
      - 検査 TST-1012 `test/admin-agent-capability.test.ts` `impersonation refuses agent tokens outright — acting as another user stays in the portal`
    - PRM-247 ほかの人の中身（会話の記録・記憶のノート・利用者ごとの記録・外部サービスの鍵・Slack の写しなど）を読む管理画面の求めは、AI の求めの印が管理者の DM のものでなければ断られ、組織の記憶のノートの読み書きと利用者の一覧はチャンネルからでも通り、共有の設定を確かめられないときは断られ、チャンネルからほかの人の定期実行の設定を直したときの答えに、その定期実行の頼みの文は入らない（上流）—— 変異 2 本、升 GRD-1・GRD-2
      - 検査 TST-1015 `test/admin-agent-capability.test.ts` `content reads need a DM-scoped token`
      - 検査 TST-1017 `test/admin-agent-capability.test.ts` `shared-channel admin runtime mutations do not return a private cron prompt`
      - 検査 TST-1956 `test/admin-agent-capability.test.ts` `rewriting another scope's notebook or uploading into its files needs a DM-scoped token, like reading them`
    - PRM-424 GET /v1/admin/unattended-grants の無人の管理の付与の一覧は、組織の管理者自身の live の回でだけエージェントのトークンに答える。組織の管理者でない人のエージェントのトークンは 403 で断られ、管理者の自律の実行は、無人の付与をすべて持っていても同じく断られる（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-549 PUT /v1/admin/mcp-servers/:id は、組織の管理者の能力トークンに、portal-only のメッセージつきで 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1955 `test/admin-agent-capability.test.ts` `MCP server and custom provider changes refuse agent tokens — the agent cannot change approvals or endpoints`
    - PRM-550 personal:U1 への POST /v1/admin/files/upload は、チャンネル C1 の admin-alice の能力トークンに、DM でエージェントに頼むよう述べて 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1956 `test/admin-agent-capability.test.ts` `rewriting another scope's notebook or uploading into its files needs a DM-scoped token, like reading them`
      - 検査 TST-1958 `test/admin-agent-capability.test.ts`
    - PRM-551 personal:U1 への POST /v1/admin/memory は、チャンネル C1 の admin-alice の能力トークンに、DM でエージェントに頼むよう述べて 403 を返し、何も書かず、admin-alice の DM からの personal:U1 への書き込みは 200 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1956 `test/admin-agent-capability.test.ts` `rewriting another scope's notebook or uploading into its files needs a DM-scoped token, like reading them`
      - 検査 TST-1958 `test/admin-agent-capability.test.ts`
    - PRM-591 管理操作を持たない文脈の回のために createAgentTools が control の道具とともに作る管理の道具は、操作 whoami を受け入れ、操作 memory を断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-2013 `test/admin-tool.test.ts` `ordinary turns only receive the inexpensive admin status action`
    - PRM-932 チャンネル C1 の admin-alice の live の能力では、9 つの memory registry の管理の呼び出しは 403 を返し、registry の記録を元のままにする。2 つの削除はエージェントを通らないと述べ、残りは DM でエージェントに頼むよう述べ、どれも personal:U1、brain.acme.example、qm-personal、alice を名指さない。彼女の DM の能力では、読み取りと put は 200（全員への binding は 409）を返し、2 つの削除は引き続きエージェントを通らないと述べて 403 を返す（AMATE）—— 変異 8 本、升 GRD-1
      - 検査 TST-2527 `test/memory-registry-pg.test.ts` `an admin's agent can register and bind a brain but never carries its secret, moves its url, deletes an entry or reaches the brain before its secret is set`
      - 検査 TST-2528 `test/memory-registry-pg.test.ts` `an agent reaches every registry route only where the registry may be shown`
      - 検査 TST-2529 `test/memory-registry-pg.test.ts`
    - PRM-933 admin-alice の DM の能力でエージェントを通した PUT /v1/admin/memory-registry/brains/acme-personal は、clientSecret を運ぶ本文に 400 を返し、url を elsewhere.acme.example に動かす本文に 400 を返し、保存された brain はその url を保ち、client secret を持たない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2527 `test/memory-registry-pg.test.ts` `an admin's agent can register and bind a brain but never carries its secret, moves its url, deletes an entry or reaches the brain before its secret is set`
      - 検査 TST-2529 `test/memory-registry-pg.test.ts`
    - PRM-1020 管理者のエージェントトークンを通した POST /v1/admin/grants は、管理者がその求めそのものに署名するまで 202 を返して役割を元のままにし、DELETE /v1/admin/grants/:principalId も署名されるまで 202 を返す。別の principal のために署名された POST は 403 を得て、署名された求めは 200 を返して役割を変え、取り除くものがない取り消しは、尋ねずに 200 を返す（上流）—— 変異 1 本、升 GRD-1・GRD-4
      - 検査 TST-2770 `test/admin-agent-capability.test.ts` `a role change or credential grant through the agent runs only once the admin approves that exact request`
    - PRM-1176 管理者の、動いている仕事に結びついたエージェントトークンを通した POST /v1/admin/keychain/grants は、管理者の署名の無い求めには 202 を返す。管理者が署名した同じ求めには 200 を返し、鍵の持ち主（試した U1）の許しを 1 つ作る（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2770 `test/admin-agent-capability.test.ts` `a role change or credential grant through the agent runs only once the admin approves that exact request`
      - 検査 TST-3180 `test/admin-agent-capability.test.ts`
    - PRM-1497 管理者用の「見る」ページはすべて、みんなの部屋にいる AI には中身を見せない印が付いているか、AI には全部閉じているか、個人の中身が無いページとして名前が挙がっている（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-3662 `deploy/layers/amate/test/admin-private-read-marks.test.ts`
      - 検査 TST-3663 `deploy/layers/amate/test/admin-private-read-marks.test.ts` `every admin GET either keeps an agent in a shared room out or is named here as carrying no private content`
      - 検査 TST-3664 `deploy/layers/amate/test/admin-private-read-marks.test.ts` `the walk reaches the admin GETs that carry the private-read mark`
    - PRM-1526 POST /v1/admin/keychain/grants は、Open でないチャンネル C1 で作った管理者の AI のトークンには 403 を返し、DM か Open の会話でと案内して、鍵を貸さない。管理者自身の DM のトークンで管理者が承認した求めには 200 を返し、貸し出しを 1 件だけ作る（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2770 `test/admin-agent-capability.test.ts` `a role change or credential grant through the agent runs only once the admin approves that exact request`
      - 検査 TST-3180 `test/admin-agent-capability.test.ts`
- 掛かる業務の節: REQ-53 管理画面と組織の設定
  - **REQ-132 管理画面は、外部サービスの鍵の秘密の値を出さず、管理者が選んだ範囲の外の中身も出さない**（上流）
    - PRM-248 管理画面で外部サービスの鍵を見る求めには、名前などの情報・使ってよいという許し・使いたいという頼みだけを返して秘密の値は返さず、まとめを見る求めには、持つ人の数と、続けて使ってよい許しの数だけを返し、1 人を選んだ求めにはその人のものだけを返し、管理者でない人の求めは断られ、見たことは監査の記録に残る（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1018 `test/admin-keychain.test.ts` `/v1/admin/keychain returns metadata, grants, and asks without secrets; non-admin denied; audited`
      - 検査 TST-1019 `test/admin-keychain.test.ts` `credentials-page summary avoids unrelated history and exposes counts only`
      - 検査 TST-1020 `test/admin-keychain.test.ts` `user keychain reads only the selected owner's metadata and grants`
    - PRM-249 管理画面で範囲を選んで外への通信の記録を見ると、その範囲の受け渡し役（broker）と防火壁（firewall）の記録だけが出て、ほかの人の見張りから届いた知らせの会話を開くと、組織の範囲では知らせの出どころ（見張りとその番号）と元の会話と AI に送った中身が出て、受け取った人の範囲では、見張りから届いたことが出て、元の会話と AI に送った中身は出ない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1021 `test/admin-egress.test.ts` `egress: a scoped read returns only that scope's records, across both sources`
      - 検査 TST-1022 `test/admin-observability.test.ts` `recipient delivery rows expose monitor wake provenance without cron idempotency`
    - PRM-1166 GET /v1/admin/scopes/:scope/credential-usage は、管理者でない人（試した 1 人）には 403 を返す。組織の管理者が組織の範囲を指すと、200 と、その範囲に置いた鍵（試した 1 本）の使った回数（試した 1 回）と最近使った人を返し、どの範囲にも置いていない名の鍵（試した 1 本）の使用とそれを使った人は入れない（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-3166 `test/service-credential-route.test.ts` `usage summaries authorize before reads and include only the requested scope's credentials`
      - 検査 TST-3176 `test/service-credential-route.test.ts`
    - PRM-1167 鍵の使用の記録に通った 1 回と断られた 5000 回があるとき、組織の管理者への GET /v1/admin/scopes/:scope/credential-usage は、その鍵の usageCount を 1、usageTruncated を false で返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-3167 `test/service-credential-route.test.ts` `denied rows cannot push a real use out of the admin view's window`
      - 検査 TST-3176 `test/service-credential-route.test.ts`
    - PRM-1391 管理者が新しい共有のサービスの鍵を PUT すると 200 を返し、その後の範囲の設定の GET は、それを秘密の値が在るものとして、値そのものは出さずに並べる。管理者でない人の PUT は断る（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-3176 `test/service-credential-route.test.ts`
      - 検査 TST-3478 `test/service-credential-route.test.ts` `admin creates a credential (default org-wide); GET projects it WITHOUT the secret`
      - 検査 TST-3479 `test/service-credential-route.test.ts` `a non-admin cannot vend a credential (authz unchanged)`
- 掛かる業務の節: REQ-53 管理画面と組織の設定
  - **REQ-133 管理画面のページは、開いたファイルの中の台本（ページの中で動くプログラム）を管理画面の権限で動かさず、フォーム（ページから書いて送る欄）の送り先とページのアドレスを外に広げず、管理者を増やす操作と、社内の人として扱う人の一覧を変える操作は、画面で管理者に尋ねてから送る**（上流）
    - PRM-250 管理画面からファイルを取り出す route は、画像を閉じた箱の決まり（sandbox）と中身の推測の禁止（nosniff）を付けて画面で開かせ、HTML は中身を読まない添付（application/octet-stream）で渡し、管理画面のページは、ページのアドレスをほかのサイトに渡さず（no-referrer）、フォームの送り先を AMATE 自身に絞り、Slack を AMATE の手配でつなぐ設定のときだけ、送り先に Slack を足し、アドレスのうちサイトの所だけを渡す（strict-origin）（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-2339 `test/admin-browser.test.ts` `an admin's file download opens viewable files in a sandbox and hands everything else over as an opaque attachment`
      - 検査 TST-2340 `test/admin-browser.test.ts` `the admin pages keep their address from other sites, and only a Slack-managed install adds Slack to the form targets and sends the site's origin`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-146 参加していない人には会話の裏の仕事が見えず、参加していない人は会話を枝分かれさせられず、参加者から外れた人は会話に付ける一言を変えられず、Web の画面の口は、回の様子を見せてよいかを AMATE の本体に決めさせる**（上流）
    - PRM-287 会話の裏の仕事（会話から起こした処理と見張り）の中身は、その会話の参加者にだけ見え、参加していない人と無い会話には、会話が有るかどうかも分からない形で何も返さず、処理の出力は、処理を起こした会話から参加者が読むときだけ返り、同じ持ち主の別の会話からは読めず、参加していない人と無い処理には何も返さず、会話を枝分かれさせる（fork: それまでの発言を持った、別の新しい会話を作る）のは参加者だけで、参加していない人と無い会話には作らない（上流）—— 変異 12 本、升 GRD-1・GRD-2
      - 検査 TST-1194 `test/sessions-background-activity.test.ts` `sessionBackground spells the badge out for the viewer — and stays invisible to strangers`
      - 検査 TST-1195 `test/sessions-background-activity.test.ts` `readSessionBackgroundOutput binds the job to the conversation, not just the scope`
      - 検査 TST-1196 `test/session-fork.test.ts` `a stranger cannot fork someone else's conversation`
      - 検査 TST-1202 `test/sessions-background-activity.test.ts` `background output selects the recorded private resource and fails closed when it is unavailable`
      - 検査 TST-1203 `test/session-fork.test.ts` `forking copies the transcript into a fresh independent web session`
    - PRM-2021 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分だけの Web の会話から起こした、動いている裏の仕事を、番号と命令つきで受け取る。会話に参加していない mallory は 404 not_found になる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4604 `test/signed-in-actions.test.ts` `a person sees the background work of their own chat on the web screen, and another person does not`
    - PRM-2022 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分だけの Web の会話から起こした裏の仕事の出力を読める。会話に参加していない mallory は 404 not_found になり、サンドボックスに出力を読みに行かない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4605 `test/signed-in-actions.test.ts` `a person reads the output of background work in their own chat on the web screen, and another person does not`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-147 プロジェクト（Web で何人かが使う場）は、メンバーにだけ見え、メンバーがメンバーを足してチャンネルをつなぎ、持ち主だけが名前を変えてメンバーを外し、範囲を読めるかはプロジェクトの今の名簿で決まり、持ち主が無効のあいだはだれもメンバーを足せない**（上流、retired）
    - PRM-291 AI の印で来るプロジェクトの一覧・作る・名前を変える・メンバーを足す・外す求めは、印の人の求めとして扱い、印の無い求めは断り（401）、一覧には印の人のプロジェクトだけが出て、組織の構えを設定していないときは、印の人と別の人を名乗る一覧と作る求めと、印の人がメンバーでないプロジェクトの名前を変える・メンバーを足す・外す求めを、無いものとして断る（404）（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-845 PUT /v1/projects/:id/slack-channel は、eng を名指す、プロジェクトのメンバーでない outsider に 403 を、member だけがいる非公開チャンネル war-room を名指す持ち主に 400 を返し、プロジェクトは結ばれないままである。持ち主が #eng を名指す PUT は 200 を返して C-ENG に結ぶ（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-846 DELETE /v1/projects/:id/slack-channel は、プロジェクトのメンバーでない outsider に 403 を返し、プロジェクトは C-ENG に結ばれたままである（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-847 Launch Cohort を Stolen に改名する PATCH /v1/projects/:id は、持ち主でないプロジェクトのメンバー member に 403 を返し、プロジェクトは名前 Launch Cohort を保つ。持ち主による Launch Renamed への改名は 200 を返し、プロジェクトの名前は Launch Renamed になる（AMATE、retired）—— 変異 0 本、升 GRD-1
- 掛かる業務の節: REQ-44 定期実行ときっかけ
  - **REQ-148 定期実行と Webhook を扱えるのは、持ち主と、名簿で入る人の決まる場所の今の参加者で、見張りを外せるのは持ち主の範囲からだけで、止めた見張りは 7 日で消える**（上流）
    - PRM-297 見張りを外せるのは、その見張りの持ち主の範囲からの求めだけで、ほかの持ち主の見張りは外れずに残り、止めた見張りは、7 日を過ぎると消え、期限・最後に起きた時・作った時のどれもが、消えるまでの 7 日の起点になり、止めていない見張りと、7 日の内の見張りと、消す前にまた動かし始めた見張りは消えない（上流）—— 変異 2 本、升 GRD-1・GRD-7
      - 検査 TST-1229 `test/monitor-broker.test.ts` `unwatch removes own monitors only`
      - 検査 TST-1230 `test/monitor-store.test.ts` `deleteDefunct removes disabled monitors more than the grace past their last activity`
      - 検査 TST-1231 `test/monitor-store.test.ts` `deleteDefunct spares enabled monitors however long past expiry`
      - 検査 TST-1232 `test/monitor-store.test.ts` `deleteDefunct spares disabled monitors still inside the grace window`
      - 検査 TST-1233 `test/monitor-store.test.ts` `deleteDefunct counts a recent fire as activity on a long-expired disabled monitor`
      - 検査 TST-1234 `test/monitor-store.test.ts` `deleteDefunct falls back to createdAt/lastFiredAt for rows without expiresAt`
      - 検査 TST-1235 `test/monitor-store.test.ts` `deleteDefunct spares a monitor re-enabled after the candidate scan`
    - PRM-541 U1 の webhook の GET /v1/webhooks/:id/events は、閲覧者 U2 を名指す署名つきの呼び出しと、閲覧者を名指さない署名つきの呼び出しに 404 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1944 `test/webhook-routes.test.ts` `signed webhook history enforces viewer permissions and links to an owner-readable worklog`
    - PRM-566 DELETE /v1/crons/:id は、チャンネル C で U1 が作った cron について U2 のチャンネル C のトークンに、チャンネル C のメンバーのために U1 が作った cron について U2 の個人の範囲のトークンに 403 を返し、非公開チャンネル C9 で U1 が作った cron についての U9 の個人の範囲からの control.deleteCron は、ok でないと答える（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1986 `test/capability-routes.test.ts` `another public-channel user can read an OWNER cron but cannot patch, run, or delete it`
      - 検査 TST-1987 `test/capability-routes.test.ts` `a channel cron is readable by a member but never administrable by them (your boss's channel cron stays out of your DM's control)`
      - 検査 TST-1988 `test/control-service.test.ts` `a channel cron belongs to its creator: members see it, only the owner or a write grantee changes it`
      - 検査 TST-2015 `test/control-service.test.ts`
    - PRM-567 POST /v1/crons/:id/run は、チャンネル C で U1 が作った cron について U2 のチャンネル C のトークンに、チャンネル C のメンバーのために U1 が作った cron について U2 の個人の範囲のトークンに 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1986 `test/capability-routes.test.ts` `another public-channel user can read an OWNER cron but cannot patch, run, or delete it`
      - 検査 TST-1987 `test/capability-routes.test.ts` `a channel cron is readable by a member but never administrable by them (your boss's channel cron stays out of your DM's control)`
    - PRM-568 admin-alice が無人の付与 admin.sessions.read つきで作った cron への control.runCron は、live の回を運ばない admin-alice の claims に、live の回を名指すメッセージつきで、ok でないと答える（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-569 U1 の個人の範囲で U1 が作った cron への control.noteCron は、U9 に forbidden を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1991 `test/control-service.test.ts` `noteCron stores a flattened shift-change note, overwriting the previous one, with owner authz`
      - 検査 TST-2015 `test/control-service.test.ts`
    - PRM-570 admin-alice が無人の付与 admin.sessions.read つきで作った cron に、cron 自身の起動でも live の回でもない admin-alice のトークンからのメモは、POST /v1/crons/:id/note では 403 を、control.noteCron では forbidden を返し、cron 自身の起動のスレッドからのメモは、HTTP では 200 を返し、control.noteCron では保存される（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-571 U1 の個人の範囲で U1 が作った cron への POST /v1/crons/:id/disable は、U2 の個人の範囲のトークンに 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1989 `test/capability-routes.test.ts` `a capability cannot cancel another user's cron`
    - PRM-572 チャンネル C で U1 が作った cron への、destinationKey k-root つきの POST /v1/crons/:id/destination は、U2 のチャンネル C のトークンに 403 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1990 `test/capability-routes.test.ts` `retarget is owner-gated (another user's token → 403) and rejects an unknown key (400)`
    - PRM-574 U1 の個人の cron を write 権限つきで personal:U2 に共有する control.shareArtifact は、bad_request を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1988 `test/control-service.test.ts` `a channel cron belongs to its creator: members see it, only the owner or a write grantee changes it`
      - 検査 TST-2015 `test/control-service.test.ts`
    - PRM-575 非公開チャンネル C9 の U1 の cron への write の付与を持つ U2 が、それを write 権限つきで personal:U9 に共有する control.shareArtifact は、成功する（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1988 `test/control-service.test.ts` `a channel cron belongs to its creator: members see it, only the owner or a write grantee changes it`
      - 検査 TST-2015 `test/control-service.test.ts`
    - PRM-581 U2 が webhook を作った後の、U1 の個人の範囲の能力トークンでの GET /v1/webhooks は、持ち主が U1 の webhook だけを一覧する（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2001 `test/capability-routes.test.ts` `lists only the caller's own webhooks under a capability, with secrets redacted`
    - PRM-582 U1 が作った webhook への POST /v1/webhooks/:id/disable は、組織の管理者の admin-alice の、人の権限つきの個人の範囲のトークンに 403 を返し、U1 のトークンには U1 がその求めを承認した後に 200 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2002 `test/capability-routes.test.ts` `webhook changes require person authority, the right conversation and approval of the exact request`
    - PRM-583 U1 が作った webhook への control.setWebhookEnabled(id, false) は、承認があっても U9 に forbidden を返し、U1 には成功する（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2003 `test/control-service.test.ts` `webhook create waits on a sign-off, then surfaces the inbound url + the secret verbatim; list elides; disable is owner-gated`
      - 検査 TST-2015 `test/control-service.test.ts`
    - PRM-971 bob のブラウザのセッションを通して、alice の止めた cron への POST /api/crons/:id/enable は 404 not_found を返し、cron は無効のままであり、alice の同じ求めは 200 を返して cron は有効になる（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2620 `test/web-ui-crons.test.ts` `a person who does not own a stopped cron cannot enable it, and it stays stopped`
      - 検査 TST-2623 `test/web-ui-crons.test.ts`
    - PRM-1016 組織の管理者の admin-alice は、bob の webhook を id で管理でき、carol は管理できない。admin-alice の id を運ぶ bot の回は管理できず、人の権限なしにチャンネル C1 で作った admin-alice の能力は管理できないが、それを運ぶ同じ能力は管理できる（AMATE、retired）—— 変異 0 本、升 GRD-1
    - PRM-1018 webhook の一覧は、bob 自身の webhook と bob のプロジェクトの webhook に、bob のために canEdit true を付ける。bob のプロジェクトの webhook には、それを所有しないプロジェクトのメンバーの carol のためにも、それを所有しない組織の管理者でプロジェクトのメンバーの admin-alice のためにも、false を付ける（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2761 `deploy/layers/amate/test/webhook-can-edit.test.ts`
      - 検査 TST-2762 `deploy/layers/amate/test/webhook-can-edit.test.ts` `the webhook list marks canEdit true for bob on his own webhooks, including one owned under a second address whose roster row carries his Slack ID, while the sign-in roster lookup is failing, and false on bob's project webhook for carol, a project member who does not own it`
      - 検査 TST-2763 `deploy/layers/amate/test/webhook-can-edit.test.ts` `the webhook list marks canEdit false on bob's project webhook for admin-alice, a project member who is an org admin and does not own it`
    - PRM-1481 非公開チャンネルにある他の人の cron に write の付与を持つ、管理者でない人が、cron のやることを書き換えると、cron の持ち主はその人に替わり、前の持ち主の script は消え、前の持ち主に知らせが 1 通届く。作った人の記録と、cron が属するチャンネルは変わらない（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-2015 `test/control-service.test.ts`
      - 検査 TST-3612 `test/control-service.test.ts` `a write grantee who rewrites a shared cron's task becomes its owner, and the previous owner hears about it`
    - PRM-1482 組織の管理者の admin-alice は、bob の個人の cron と skill を、自分の DM からは id で変えられ、チャンネル C1 からは C1 が Open のときだけ変えられる。carol は変えられない。部屋の cron は、C1 が Open でなくても C1 から管理できる。admin-alice の id を運ぶ bot の回は bob の cron を管理できず、人の権限なしに C1 で作った admin-alice の能力は、どちらの cron も管理できない（AMATE）—— 変異 7 本、升 GRD-1
      - 検査 TST-3615 `deploy/layers/amate/test/org-admin-cron.test.ts` `admin-alice, an org admin, administers bob's personal cron by id, and carol, who is not, does not`
      - 検査 TST-3616 `deploy/layers/amate/test/org-admin-cron.test.ts` `a bot turn carrying admin-alice's id does not administer bob's personal cron`
      - 検査 TST-3617 `deploy/layers/amate/test/org-admin-cron.test.ts` `admin-alice's capability minted in channel C1 administers a room's cron from there and bob's personal cron only while the channel is Open, neither without her person authority, and the one minted in her own DM administers bob's`
      - 検査 TST-3619 `deploy/layers/amate/test/org-admin-cron.test.ts`
      - 検査 TST-3759 `test/admin-agent-capability.test.ts` `an admin's agent changes a person's own cron, skill or persona from a DM or an Open channel, not a closed one`
      - 検査 TST-3760 `test/admin-agent-capability.test.ts` `an admin's agent changes a skill pack's personal copies from a DM or an Open channel, not a closed one`
    - PRM-1483 U1 の人の権限つきのトークンでの、U1 の webhook への POST /v1/webhooks/:id/update は、U1 が承認するまで 202 を返して何も変えない。その承認を別の仕事の文に使うと 403 を返して仕事の文は元のまま、承認した仕事の文に使うと 200 を返して変わる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2002 `test/capability-routes.test.ts` `webhook changes require person authority, the right conversation and approval of the exact request`
    - PRM-1484 U1 がチャンネルで作った webhook を、持ち主でないチャンネルのメンバーの U2 は、人の権限つきなら止められる。止めると、U2 の名で持ち主 U1 を書いた webhook_disable の監査の行が残り、U1 に知らせが届く。同じ U2 が入れることと、届けの記録を読むことは断る（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3618 `test/control-service.test.ts` `a Slack bot's turn can't change a channel cron or webhook it doesn't own, through a write grant or channel membership`
    - PRM-1752 共有の会話から外された人には、そこで自分が持つ webhook が一覧に出なくなり、止めようとしても 404 が返る。Slack のグループで持つ webhook は一覧に出続け、止められる（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-4207 `test/shared-chat-trigger-auth.test.ts` `shared-chat trigger access follows current membership while Slack-group owner access is unchanged`
    - PRM-1802 大文字と小文字、または前後の空白だけが違うメールアドレスは、同じ人を指す。メールでない id は、2 つがつながれていない限り、前後の空白を除いて 1 字ずつ同じでなければならない。空の id はだれも指さない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4282 `test/person-identity.test.ts` `trims, and lowercases emails only (the exact formula the connector/secret-drop checks used)`
      - 検査 TST-4283 `test/person-identity.test.ts` `equates email-case drift, never distinct ids, and never the empty id`
    - PRM-1803 Slack の id とメールアドレスは、名簿の 1 行に両方が載っていれば、同じ人と数える。そういう行が無ければ、2 つがつながれていない限り、同じ人と数えない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4284 `test/person-identity.test.ts` `bridges slackId ↔ email principal ONLY via an authoritative roster row`
      - 検査 TST-4285 `test/person-identity.test.ts` `personKeys collects every id the roster asserts for one person`
    - PRM-1804 自分だけの会話の定期実行や webhook は、持ち主のメールの大文字と小文字が違っていても、本人が持ち主として扱える。定期実行は、持ち主が Slack の id で書かれていて名簿に両方が載っているときも同じ。ほかの人は持ち主と数えず、名簿に無い Slack の id では足りない（上流）—— 変異 4 本、升 GRD-1
      - 検査 TST-4286 `test/person-identity.test.ts` `an email-cased owner passes for the lowercase capability actor`
      - 検査 TST-4287 `test/person-identity.test.ts` `a Slack-id owner resolves through the directory for an email-identity actor`
      - 検査 TST-4288 `test/person-identity.test.ts` `webhooks share the same owner rule`
    - PRM-1805 本体が多くの持ち主を 1 人の人と照らすときも、メールでも Slack の id でも、1 つずつ照らすときと同じ持ち主を見つける。その人が Slack の id で来ていて、持ち主がメールで書かれているときも同じ（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-4289 `test/person-identity.test.ts` `the list-path matcher agrees with the per-item check, including the roster bridge`
      - 検査 TST-4290 `test/person-identity.test.ts` `matches the actor's own row's ids without further lookups, and never a stranger`
      - 検査 TST-4291 `test/person-identity.test.ts` `an actor id with NO row of its own still bridges through the owner's row`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-246 Web の画面から回を見る・回の出来事を読む・待ちの文を直す・取り下げる・合図を送るのは、その回を使える人だけで、ほかの人には無い回として答える**（上流）
    - PRM-494 Web UI を通して、bob が alice の待ち行列にある回の入力を PATCH すると 404 を返し、回は pending のままで、その本文は alice private second のままである（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-502 本番のサーバーの GET /v1/runs/:id/events は、internal:U1 の終わった回について、internal:U2 の確認済みのポータルの身元に 404 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1901 `test/portal-identity-gate.test.ts` `run event streams require a verified actor and preserve run visibility`
    - PRM-503 Web UI を通して、alice のスレッドに実行中の回と待ち行列の回があるあいだ、bob がそのスレッドの有効な回を引くと、runId null と run null を返す（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-504 Web UI を通して、bob が alice の待ち行列の回を取り下げると 404 を返し、回は pending のままである（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-505 回へのシグナルは、Web UI を通して、alice の回について bob に 404 を返し、プロジェクトの持ち主の回について、外されて追加し直されたプロジェクトのメンバーにも 404 を返す。signalRun は、非公開チャンネル C-RUN とグループ G-RUN の shared-owner の待ち行列の回について、shared-member がそこを離れた後は、shared-member に accepted false と reason not_found を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1902 `test/run-signal-route.test.ts` `web: the submitting user can signal their run; others (and token-less strangers) cannot`
      - 検査 TST-1903 `test/run-signal-route.test.ts` `web: shared-chat roster revisions revoke pending run status, signals, and events`
      - 検査 TST-1904 `test/run-signal-route.test.ts` `run control follows current shared membership while public history requires an active principal`
      - 検査 TST-1922 `test/run-signal-route.test.ts`
    - PRM-907 alice のブラウザのセッションを通して、POST /api/approvals/a-1 は、空・解析できない・null・文字列・文字列の approved・空のオブジェクトの本文に 400 bad_request を返し、approved true つきの POST /api/approvals/:requestId は、a-missing、保存された求めが bob のものの a-theirs、保存されたスレッドが dm:D1 の a-slack に 404 not_found を返し、どれも app.turn や signalRun に届かない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2512 `test/web-turn-browser.test.ts` `a malformed approval or one that is not the approver's own is refused, never resolved as a denial`
      - 検査 TST-2515 `test/web-turn-browser.test.ts`
    - PRM-1022 Web UI を通して、alice の DM のスレッドに実行中の回と、本文が alice private second の待ち行列の回があるあいだ、その 2 つの回を出した本人でない bob には、次のとおり答える。そのスレッドの有効な回を引くと、runId null と run null を返す。待ち行列の回の入力を PATCH すると 404 を返す。待ち行列の回を取り下げると 404 を返す。その後も、待ち行列の回は pending のままで、その本文は alice private second のままである（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-1890 `test/web-run-ownership.test.ts` `another user cannot see a run's queued text, or edit, withdraw or answer its runs`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-247 Slack の出来事の受け口は、届いた Slack の署名の見出しを変えずに、署名を確かめる手元の受け手に渡す**（上流）
    - PRM-492 POST /slack/events は、Slack の署名の秘密で署名された url_verification のイベントを、x-slack-signature ヘッダーつきで 127.0.0.1 の非公開の Slack 受信側に転送するので、受信側はそれを受け入れ、core は受信側の 200 を challenge proxy-ok で返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1888 `test/slack-events-proxy.test.ts` `the public core endpoint proxies valid Slack events to the private receiver`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-248 アプリに外部サービスの接続を貸せるのは、アプリを公開した本人が人としてその場で頼んだときだけで、公開のアプリ（だれでも開けるアプリ）は接続を借りられない**（上流）
    - PRM-495 POST /v1/deployments/:id/connectors は、slack.com を貸すよう求めた app の共同管理者に 403 を返し、公開者の人の権限のないトークンには authority_required を返し、公開者自身の貸し出しには 202 approval_required を返し、公開 app に slack.com を貸すと、公開 app はコネクターを借りられないと答える（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-1891 `test/app-connector-lending.test.ts` `only the publisher can lend, with a signed-off card, per app and per connected-app host`
      - 検査 TST-1892 `test/app-connector-lending.test.ts` `public apps cannot borrow connectors`
      - 検査 TST-1920 `test/app-connector-lending.test.ts`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-249 チャンネルの見張りの方針を書けるのは、そのチャンネルの範囲に入っている人だけ**（上流）
    - PRM-496 PUT /v1/contexts/policy の処理は、どの文脈にもいない mallory が channel:C2 の方針を書くことには 403 を返し、alice がそこに保存した、デプロイの失敗を見張るという常設の指示を保つ（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1893 `test/context-policy-routes.test.ts` `context policy write validates trigger bots, persists, and audits`
    - PRM-2014 Web の画面の /api の番地に、サインインの印を付けて頼むと、非公開のチャンネル C1 に居る alice は見張りの指示を書け、同じく居る bob はその指示を読める。居ない mallory が書こうとすると 403 forbidden になり、指示は alice が書いたまま残る（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4597 `test/signed-in-actions.test.ts` `a channel member sets the channel's standing order from the web screen, and a non-member does not`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-250 ループの取り込み（webhook・Slack）の設定は、人がその場で操作したときだけ変わる**（上流）
    - PRM-498 alice のループへの POST /v1/loops/:id/ingestion は、mallory と、サインインした人なしで principalId=alice を名指す呼び出しに 403 を、alice に 201 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1896 `test/loop-ingress.test.ts` `ingestion configuration rejects nonowners and accepts its owner`
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-251 外部サービスの OAuth の接続は、始めた人の鍵としてだけ保存される**（上流）
    - PRM-500 principalId U1 つきの GET /v1/connectors/oauth/google/start による OAuth の開始は、callback が署名なしか、署名はあってもサインインした人を持たないとき 401 を返して code を交換せず、U1 としてサインインした署名つきの callback で完了すると、Google のトークン at-google を U1 に保存して U2 には保存しない。U7 のために始め、U7 としてサインインした callback で完了したものは U7 に保存する。person@acme-corp.com のための X の開始は、その人としてサインインした callback で完了すると、at-x を person@acme-corp.com に保存する（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1898 `test/oauth-routes.test.ts` `OAuth start, signed-in callback, status, and revoke are principal-bound`
      - 検査 TST-1899 `test/oauth-routes.test.ts` `authorize state stays inside the tightest provider limit and still carries the PKCE verifier`
      - 検査 TST-1900 `test/oauth-routes.test.ts` `a refusing audit sink does not make the callback report a connection that stands as a failed exchange`
      - 検査 TST-1921 `test/oauth-routes.test.ts`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-252 会話の目標を取り消す・子の会話を親から切り離すのは、その会話の範囲に今書ける人だけ**（上流）
    - PRM-507 U1 の Web セッションの有効なゴールまたは一時停止したゴールの取り消し（POST /v1/sessions/:id/goal/cancel の裏のアプリの cancelSessionGoal）は、U2 が U1 の個人の範囲に書けない参加者であるとき、U2 に null を返し、ゴールは開いたままである（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1906 `test/session-goal-cancel.test.ts` `the owner cancels an idle active goal; it closes for good and frees the session for a new goal`
      - 検査 TST-1907 `test/session-goal-cancel.test.ts` `the owner cancels an idle paused goal; it closes for good and frees the session for a new goal`
      - 検査 TST-2701 `test/session-goal-cancel.test.ts`
    - PRM-509 非公開チャンネル C1 の subagent セッションを親から切り離す操作（POST /v1/sessions/:id/detach の裏のアプリの detachSession）は、U1 が C1 を離れた後は U1 に null を返し、セッションは親を保つ（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1909 `test/session-parentage.test.ts` `detaching a subagent session requires current channel membership`
      - 検査 TST-1923 `test/session-parentage.test.ts`
    - PRM-2023 Web の画面の /api の番地に、サインインの印を付けて頼むと、alice は、自分の個人の範囲にある、仕事を渡した先の会話を、親の会話から切り離せる。どちらにも参加していない mallory は 404 not_found になり、親子は切れない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4606 `test/signed-in-actions.test.ts` `a person detaches a helper's chat from their own chat on the web screen, and another person does not`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-253 画面の状態（並べ方・canvas・画面の観測）は人ごとに分かれ、ほかの人の状態は読めず、観測の結果はその人の回にだけ届き、汎用の状態の口は canvas と観測の鍵を書かない**（上流）
    - PRM-511 U1 がそのキーでレイアウトを保存した後、U2 とキー split-canvas の GET /v1/ui-state は value null を返し、キー No Good! の GET は 400 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1911 `test/ui-state-http.test.ts` `ui-state stores and returns a per-user record, isolated by principal`
      - 検査 TST-1912 `test/ui-state-http.test.ts` `ui-state rejects bad keys and oversized values`
    - PRM-512 PUT /v1/ui-state は、キー canvas:<session id> と observe:abc に 400 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1913 `test/ui-canvas.test.ts` `keeps canvas and observe keys out of the generic ui-state API`
    - PRM-513 U1 からの、pinned true の POST /v1/ui/canvases/:sessionId は、U1 の canvas を固定して答える（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1914 `test/ui-canvas.test.ts` `serves the canvas only to its owner with the flag on, and lets the owner pin or dismiss it`
    - PRM-514 保留中の observe の呼び出しが U2 の回を指す U1 からの POST /v1/ui/observe/:callId/result は、404 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1915 `test/ui-canvas.test.ts` `does not deliver a result into a run the person does not own`
    - PRM-977 alice の live の Web の回が描いた alice の canvas について、GET /v1/ui/canvas は、エージェントの能力トークンのない alice の署名されたポータルの身元に 401 capability_required を、人の権限を運ばない同じ Web の会話の能力トークンにメッセージ Only available on a web UI turn. つきで 403 not_web_turn を返し、live の Web の回のトークンは、canvas の html <p>mine</p> を rev 1 で 200 で返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2629 `test/person-route-refusals.test.ts` `a person's own canvas is not read through the agent route by the person or a run without her authority`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-978 POST /v1/ui/canvas は、エージェントの能力トークンのない alice の署名されたポータルの身元に 401 capability_required を、人の権限を運ばない同じ Web の会話の能力トークンに 403 not_web_turn を返し、canvas を alice の live の Web の回が描いたままにして、ブラウザに信号を送らず、ui.canvas.write のイベントをこれ以上書かず、live の Web の回のトークンは html を rev 2 で置き換え、続いて、会話のスレッドの alice だけに宛てた canvas の種類の ui 信号をちょうど 1 つ送る（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-2630 `test/person-route-refusals.test.ts` `a person or a run without their authority cannot replace the canvas, and it stays as the live web turn drew it`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-979 DELETE /v1/ui/canvas は、エージェントの能力トークンのない alice の署名されたポータルの身元に 401 capability_required を、人の権限を運ばない同じ Web の会話の能力トークンに 403 not_web_turn を返し、canvas を残して ui.canvas.dismiss イベントを書かず、live の Web の回のトークンは canvas null で 200 を返し、それを消して ui.canvas.dismiss イベントを 1 つ書く（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2631 `test/person-route-refusals.test.ts` `a person or a run without their authority cannot dismiss the canvas, and it stays on the person's screen`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-980 POST /v1/ui/observe は、エージェントの能力トークンのない alice の署名されたポータルの身元に 401 capability_required を、人の権限を運ばない同じ Web の会話の能力トークンに 403 not_web_turn を返し、ブラウザに ui 信号を送らず、live の Web の回のトークンは、alice だけに唯一の ui 信号として observe の信号を送り、alice のブラウザが返すスナップショットとともに 200 を返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2632 `test/person-route-refusals.test.ts` `a person or a run without their authority cannot ask the browser to show its screen, and no request reaches it`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-1223 GET /v1/app-pins は、ピンの記録をまだ持たない人のうち、inbox_loops の旗が立っていない人（試験では dana）には 200 と空の pins を、旗が立った人（gus）には seed:todos・seed:calendar の順の pins を返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-3247 `test/inbox-loops-browser.test.ts` `a person without the flag gets no default app pins`
      - 検査 TST-3248 `test/inbox-loops-browser.test.ts` `a person reorders their default pins and the order survives a reload`
      - 検査 TST-3249 `test/inbox-loops-browser.test.ts`
    - PRM-1224 PUT /v1/app-pins は、order が一覧でないと 400 を返す。inbox_loops の旗が立ち、pins が既定の seed:todos・seed:calendar だけの人が order に [seed:calendar] を渡すと、seed:calendar・seed:todos の順の pins を返し、その後の GET /v1/app-pins も同じ順を返す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-3248 `test/inbox-loops-browser.test.ts` `a person reorders their default pins and the order survives a reload`
      - 検査 TST-3249 `test/inbox-loops-browser.test.ts`
    - PRM-1396 読めるアプリを留めると本人の留めに 1 度だけ足され、4 つまで留められる。読めないアプリと片づけたアプリは断る。外すと留めから消え、初めから留めてあったものも外したままになる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-3486 `test/app-pins.test.ts` `pins are personal, capped at four, and idempotent; archived and unreadable apps are refused`
      - 検査 TST-3487 `test/app-pins.test.ts` `Calendar is pinned once by default, resolves to the seeded app, and unpinning sticks`
      - 検査 TST-3536 `test/app-pins.test.ts`
    - PRM-1397 本人の予定表のアプリを頼むと 1 度だけ作り、次からは同じアプリを返す。作り直しを頼むと同じアプリのまま戻し、無い種は断る（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-3488 `test/seeded-apps.test.ts` `a person's seeded calendar is created once, lent Google, and reset in place`
      - 検査 TST-3537 `test/seeded-apps.test.ts`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-254 本人の AI の使い方（本人の AI のアカウントか会社の AI か）を変えられるのは本人の名前の求めだけで、組織が本人の AI のアカウントを求めているときは会社の AI に戻せない**（上流）
    - PRM-515 POST /v1/user-model-auth/account は、alice@default-org の確認済みのポータルの身元のもとで principalId bob@default-org を名指す本文に 403 を返し、組織が個人の AI アカウントを要るようになった後は、company を選ぶ alice@default-org に 403 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1924 `test/personal-model-account.test.ts` `account API binds choice to the signed-in person, preserves connections, fails closed after disconnect, and moves off a disconnected account`
    - PRM-1384 POST /v1/user-model-auth/chatgpt/start は、サインインした本人でない人を名指す body に 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2322 `test/personal-model-account.test.ts` `each personal AI connection route refuses a body naming someone other than the signed-in person`
      - 検査 TST-3535 `test/personal-model-account.test.ts`
    - PRM-2039 Web の画面の /api の番地に、サインインの印を付けて頼むと、carol は、Anthropic が受け入れる Claude の API の鍵を保存でき、鍵は carol に付き、alice には付かない。Anthropic が断る鍵は 400 invalid_api_key になり保存されず、本文に alice の名を書いて保存しようとすると 403 forbidden になる（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4623 `test/outside-entrances.test.ts` `a person saves their own model key once the vendor accepts it, and nobody can save one under someone else's name`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-255 サインインの仲介の会話は、署名した求めでだけ作られ、取り消しはサインインした本人の名前でだけ動く**（上流）
    - PRM-518 POST /v1/auth/broker/sessions/revoke は、ポータルの身元のない署名つきの求めに 401 を返し、user@example.com が other@example.com の取り消しを求めても 200 を返さず、user@example.com が user@example.com を取り消すときは、ブローカーの保存先は user@example.com だけを取り消すよう求められる（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1927 `test/auth-broker-claim.test.ts` `broker sessions cross the production identity gate, but revocation requires the owner`
    - PRM-519 POST /v1/auth/broker/sessions は、ソースの署名のない求めに 401 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1927 `test/auth-broker-claim.test.ts` `broker sessions cross the production identity gate, but revocation requires the owner`
    - PRM-1377 source の署名が付き portal の名乗りが無い POST /v1/auth/broker/sessions/use は、形の正しい token に 200 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1927 `test/auth-broker-claim.test.ts` `broker sessions cross the production identity gate, but revocation requires the owner`
    - PRM-1634 覚えておくサインインは、印そのものでなく印のハッシュで保存し、別の AMATE のプロセスでも使える。使うたびに期限が延びるが、最後の期限は超えず、どちらかの期限が過ぎると使えない。メールを指して取り消すと、そのメールの覚えたサインインは全部終わる（上流）—— 変異 6 本、升 GRD-1
      - 検査 TST-4031 `test/postgres-broker-sessions.test.ts` `broker sessions persist across instances, expire strictly, and revoke every remembered browser`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-256 Web の画面に出す話す場（チャンネル・グループ）は、その場に今入っている人にだけ出る**（上流）
    - PRM-520 GET /v1/contexts は、非公開チャンネル C2 のメンバーでない bob には personal:bob と公開チャンネル C1 だけを一覧し、alice が Slack で G1 で話したがディレクトリが彼女のメンバーシップを記録していないときは、alice に group:G1 を一覧しない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1928 `test/web-contexts.test.ts` `prior participation never authorizes a shared scope after directory membership is absent`
      - 検査 TST-1929 `test/web-contexts.test.ts` `GET /v1/contexts: personal always; public channels and current private memberships`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-257 アプリを分け与えた相手の一覧は、アプリの持ち主にだけ見える**（上流）
    - PRM-521 GET /v1/shares/app/:id は、持ち主 U1 に、受け手 personal:U2 が write であると答えて 200 を返し、U1 が管理の権限を与えた U2 にも 200 を返し、U1 が見る権限を与えた U3 と、能力の無い求めには 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-12 `test/share-app.test.ts`
      - 検査 TST-1930 `test/share-app.test.ts` `app permissions are visible to the owner and managers, not to viewers`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-258 会話のピンは、その会話に入っている人の AI の印でだけ読める**（上流）
    - PRM-527 GET /v1/pins は、U1 の会話の下に入れ子になった subagent の会話に結ばれた U2 の能力トークンに 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1933 `test/session-pins.test.ts` `nested children pin, list, and remove notes in the human conversation`
    - PRM-973 alice の署名されたポータルの身元でエージェントの能力トークンのない POST /v1/pins は、メッセージ this endpoint is for the agent self-API つきで 401 capability_required を返し、会話に固定を持たせず、conversation.pin イベントも書かず、その会話の alice の回の能力トークンでの同じ求めは 200 を返し、launch is Sept 4 を固定して conversation.pin イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2625 `test/person-route-refusals.test.ts` `a person without the agent's token cannot pin into a conversation, and nothing is pinned`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-974 alice の署名されたポータルの身元でエージェントの能力トークンのない DELETE /v1/pins/:id は、401 capability_required を返し、固定を残して conversation.unpin イベントを書かず、その会話の alice の回の能力トークンでの同じ求めは ok true で 200 を返し、固定を取り除いて conversation.unpin イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2626 `test/person-route-refusals.test.ts` `a person without the agent's token cannot unpin, and the pin stays`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-259 共有の口（POST /v1/share）は、AI の印の無い求めを断る**（上流）
    - PRM-528 src/api/routes/surface.ts の共有の route の処理 shareArtifact は、直接呼ぶと、能力トークンのない呼び出しに 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1934 `test/share-verb.test.ts` `POST /v1/share: no capability → 403; bad type/missing fields → 400; non-admin org cede → 403`
    - PRM-990 alice の cron を bob に read で共有する POST /v1/share は、能力トークンのない alice の署名されたポータルの身元に、メッセージ sharing requires an agent capability token つきで 403 forbidden を返し、bob の能力トークンに、メッセージ only someone who manages this cron can share it つきで 403 forbidden を返して bob に cron の写しを残さず、alice の能力トークンは 200 を返して bob に cron の無効な写しを与える（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2642 `test/person-route-refusals.test.ts` `a person without the agent's token cannot share a cron, and no copy reaches the recipient`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-260 ループを読む・直す・消す・一覧に出す・止める・出来事を入れるのは、そのループを扱える人（持ち主か、その範囲を管理する人）だけ**（上流）
    - PRM-530 josh の個人のループの GET /v1/loops/:id は、mallory の能力トークンと mallory として署名されたソースの呼び出しに 403 を、josh に 200 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1935 `test/loop-routes.test.ts` `only the owner may read, patch, or delete a personal loop`
      - 検査 TST-1936 `test/loop-routes.test.ts` `the portal's source-authed path acts as the signed principalId`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4787 `test/loop-entrances.test.ts` `PRM-530: GET /v1/loops/:id for josh's personal loop answers 403 to mallory's capability token and to a source call signed as mallory, and 200 to josh`
    - PRM-531 josh の個人のループの PATCH /v1/loops/:id は、ループの名前を変えるときもアイコンを設定するときも、mallory の能力トークンに 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1935 `test/loop-routes.test.ts` `only the owner may read, patch, or delete a personal loop`
      - 検査 TST-1937 `test/loop-routes.test.ts` `loop icons can be set and reset by their owner, reject invalid input and retain authorization`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4788 `test/loop-entrances.test.ts` `PRM-531: PATCH /v1/loops/:id on josh's personal loop answers 403 to mallory's capability token, whether it renames the loop or sets its icon`
    - PRM-532 josh の個人のループの DELETE /v1/loops/:id は、mallory の能力トークンに 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1935 `test/loop-routes.test.ts` `only the owner may read, patch, or delete a personal loop`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4789 `test/loop-entrances.test.ts` `PRM-532: DELETE /v1/loops/:id on josh's personal loop answers 403 to mallory's capability token`
    - PRM-533 GET /v1/loops は、josh が個人のループを持つあいだ、mallory の能力トークンに空の一覧を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1935 `test/loop-routes.test.ts` `only the owner may read, patch, or delete a personal loop`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4790 `test/loop-entrances.test.ts` `PRM-533: GET /v1/loops answers mallory's capability token with an empty list while josh owns a personal loop`
    - PRM-534 josh のループの enabled false つきの POST /v1/loops/:id/autopilot は、mallory の能力トークンに 403 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1938 `test/loop-routes.test.ts` `an agent can disable autopilot and revoke every active grant`
      - 検査 TST-4786 `test/loop-entrances.test.ts`
      - 検査 TST-4791 `test/loop-entrances.test.ts` `PRM-534: POST /v1/loops/:id/autopilot with enabled false on josh's loop answers 403 to mallory's capability token`
    - PRM-540 alice のループの POST /v1/loops/:id/events は、mallory に 403 を返す（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-988 bob のブラウザのセッションを通した alice のループの POST /v1/loops/:id/fire は、メッセージ you may not administer this loop つきで 403 forbidden を返し、起動せず loop_fire イベントも書かず、alice の同じ求めは ok true で 200 を返し、ループを 1 度起動して loop_fire イベントを 1 つ書く（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2640 `test/person-route-refusals.test.ts` `a person who may not administer a loop cannot fire it from the browser, and it does not fire`
      - 検査 TST-2646 `test/person-route-refusals.test.ts`
    - PRM-2015 inbox_loops が 2 人とも開いているとき、alice の個人のループに、Web の画面の /api の番地からサインインの印を付けて頼むと、PATCH は、alice ならループの名を変え、mallory には 403 forbidden を返し、mallory の書いた名は残らない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4598 `test/signed-in-actions.test.ts` `the owner renames a loop from the web screen, and another person does not`
    - PRM-2113 alice は画面から、自分のループの項目の一覧を見られ、項目を要約と、AMATE がそのために作った結果とともに開ける。mallory は、一覧も項目も 403 forbidden になり、自分のループの名で alice の項目を求めると 404 not_found になる（AMATE）—— 変異 6 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4713 `test/signed-in-actions.test.ts` `a person reads the items of their own loop on the web screen, and another person reaches none of them`
    - PRM-2115 alice は画面から、自分のループを消せ、項目と、出荷の許しも一緒に消える。mallory は 403 forbidden になり、何も消えない（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4715 `test/signed-in-actions.test.ts` `the owner deletes a loop with its items and standing permissions from the web screen, and another person does not`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-261 会話の塊（blob）は、その塊に当てた印か署名した求めでだけ読める**（上流）
    - PRM-543 GET /v1/blobs/:id は、別の blob id の読み取りトークンに 403 を、トークンも署名もない呼び出しに 401 か 403 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1948 `test/blob-capability-auth.test.ts` `a read token for a DIFFERENT blob id cannot fetch this one (403)`
      - 検査 TST-1949 `test/blob-capability-auth.test.ts` `no auth at all (with a signing secret set) is rejected`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-262 アプリを別の人に渡す（持ち主を移す）のは、人がその場で頼んだ回だけ**（上流）
    - PRM-544 U1 の人の権限なしの能力トークンで U1 の deploy D1 を carol に移そうとすると、forbidden を返し、何も移さない（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1950 `test/share-verb.test.ts` `a deploy ownership transfer needs its owner's own authority`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-263 外への通信の監査の記録は、署名した求めでだけ書ける**（上流）
    - PRM-545 POST /v1/egress-audit は、署名のない呼び出しに 401 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1951 `test/auth-gate.test.ts` `egress-audit ingest requires source auth: unsigned is 401, signed lands — including under portal-identity enforcement`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-264 鍵束に保存した鍵は、AI の印の人のものとして残る**（上流）
    - PRM-547 U1 の能力トークンでの、アカウントラベルつきの github の鍵の POST /v1/keychain/credentials は、ownerId が U1 の鍵を保存し、U2 の一覧は空のままである（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1953 `test/keychain.test.ts` `saves to the TOKEN's actor and lists only the caller's own credentials`
    - PRM-2146 人の AI が、その人の Composio の鍵や、その人自身のモデルの鍵を保存しようとすると 403 が返り、その人の保存済みの鍵は元のまま残る。AI が保存したほかの鍵は、頼みが別の出所を名乗っても、AI の会話から保存された物として記録される（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4760 `test/people-and-connection-entrances.test.ts` `a person's agent cannot save that person's Composio or own model key, and cannot say where a key it saves came from`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-267 会話の目標は 1 つの会話に開いたものが 1 つだけで、取り消しと再開は、目標を開いた後に人が自分で送った発言の回でだけ通る**（上流）
    - PRM-602 goal create は、会話のゴールが有効なあいだも一時停止のあいだも、すでにゴールが登録されていると答える（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2025 `test/goal-tools.test.ts` `create registers once; a second active goal is refused`
      - 検査 TST-2026 `test/goal-tools.test.ts` `agent cannot close a user-paused goal or replace it`
    - PRM-603 人が始めた回で、goal update cancel は、ゴールがこの回で作られたとき、keep-going の回で、この回での再開の後、途中で再開された回において、ユーザー自身のメッセージだけが取り消せると答え、ゴールは有効なままである（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2027 `test/goal-tools.test.ts` `the agent cannot cancel from a keep-going round or a goal it started or resumed this turn`
      - 検査 TST-2028 `test/goal-tools.test.ts` `a turn resumed mid-way cannot cancel: it is not answering a fresh message from the person`
    - PRM-604 文脈のない回、humanTurn のない回、humanTurn が false の回での、一時停止したゴールの goal update resume は、ユーザーだけが再開できると答え、ゴールはそのままである（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2029 `test/goal-tools.test.ts` `resume is refused on turns no person started, and the goal stays paused`
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-268 ほかの人が共有した canvas を自分の画面に入れるのは、入れられる回だけで、本人がその引数のまま承認したときだけ**（上流、retired）
    - PRM-600 共有の canvas を入れられる U1 の回で、f1 の files install_canvas は何も入れず、その引数のための承認カードを残す。そのカードが承認された後も、f2 の install_canvas は何も入れず、f1 は入り、installSharedCanvas のない回では、files の道具は install_canvas を出さない（上流、retired）—— 変異 0 本、升 GRD-1
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-269 連携の目録は、AI の印でも読める**（AMATE）
    - PRM-601 GET /v1/connectors/catalog は、U1 の個人の範囲のエージェントの能力トークンに、google を未設定として並べたカタログつきで 200 を返し、資格情報のない求めに 401 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1875 `test/connector-byo-route.test.ts`
      - 検査 TST-2024 `test/connector-byo-route.test.ts` `an agent capability token can read the connector catalog; an unauthenticated request cannot`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-270 別の会話から届いた内々の伝言の回は、子の AI を起こして新しい仕事を渡せない**（上流）
    - PRM-606 読み取り専用の非公開のセッションのメッセージの回のセッション room からの subagents open（open システムコール）は、ok でないと答える（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2031 `test/session-syscalls-mail.test.ts` `private session replies stay read-only, queue behind running work, and do not return to a parent`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-271 finish_silently は、見張りの fire でも surface の道具の回でもない回（人が答えを待つ回）では何もしない**（上流）
    - PRM-607 poll の起動での finish_silently は terminate を返して無言の求めを記録し、surface の道具なしで作られた道具での、poll の起動でない回では、terminate なしで何もしない文を返し、無言の求めを未設定のままにする（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2032 `test/agent-tools-surface.test.ts` `finish_silently terminates poll fires and surface turns; anywhere else it no-ops`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-272 サインインしていない人が portal を開くと、画面はサインインへ戻り先つきで送られ、API は 401 とサインインの場所を受け取る**（AMATE）
    - PRM-612 セッションなしで、ポータルは GET /api/sessions に 401 と loginUrl /auth/login を返し、text/html を求める GET / に /auth/login?returnTo=… への 302 を返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-2038 `plugins/portal/test/router.test.ts` `no session: JSON request is 401, HTML navigation is 302 to login`
      - 検査 TST-2039 `plugins/portal/test/router.test.ts` `root: a signed-in session proxies straight to the web UI; signed-out bounces to login`
    - PRM-1389 portal は、サインインした人の求め（GET /api/x?q=1）を本人の session の cookie つきで web UI へ渡す。共有のアプリだけのサインインで普通の画面を開くと（/・/settings/・/d/demo/ を試した）、共有のアプリしか開けないと書いた頁を 403 で返す（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-3474 `plugins/portal/test/router.test.ts` `valid session: the browser request reaches core's web shell with its own session cookie`
      - 検査 TST-3475 `plugins/portal/test/app-only.test.ts` `a browser opening an ordinary screen with an app-only sign-in gets a page in its language, not raw JSON`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-273 サインアウトの頁は、まだサインインしているブラウザに、サインアウトしたと言わない**（上流）
    - PRM-613 GET /auth/signed-out は、ポータルのセッションがまだあるブラウザに、Still signed in で 409 を返す（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2040 `plugins/portal/test/logout-routes.test.ts` `signed-out landing does not falsely claim an authenticated session ended`
    - PRM-1390 POST /auth/logout は、portal と同じ origin からなら session の cookie を消す。origin が無いとき、everywhere=1 をほかのサイトから送ったときは 403、session が無い everywhere=1 には 401 を返す（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-3476 `plugins/portal/test/router.test.ts` `auth/logout requires same-origin and clears the session cookie`
      - 検査 TST-3477 `plugins/portal/test/broker-proxy.test.ts` `logout clears the remembered cookie and everywhere requires an authenticated caller`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-274 共有した会話の頁は、外向けの写しならサインインも名前も渡さずに開け、内向けの写しはサインインした人にだけ開く**（上流）
    - PRM-610 サインインなしで、ポータルは GET /share/external/<id>、/share/external/<id>/files/<id>?inline=1、/assets/shared-Abc123.js を、ブラウザの cookie と送られた x-portal-identity ヘッダーを落として、同じ道の Web UI に中継して 200 を返す。GET の /share/internal/<id>、/api/sessions、/src/shared-session.ts、/@fs/etc/passwd、/share/external/<id>/other と、POST の /share/external/<id> は 401 を返し、Web UI に届かない（上流）—— 変異 3 本、升 GRD-1
      - 検査 TST-2036 `plugins/portal/test/session-sharing.test.ts` `anonymous public shares and app assets reach core without a session and do not open private routes`
    - PRM-619 Web UI は、サインインした人のいない GET /share/internal/<id> に、core を呼ばずに 401 を返し、身元のない GET /share/external/<id> に、core への呼び出しをちょうど 1 回、行為者を運ばない /v1/public-shares/<id> に対して行った後に、cache-control no-store つきで、本文に shared-transcript を含むページとともに 200 を返す（上流、retired）—— 変異 0 本、升 GRD-1
    - PRM-956 alice の社内向けの共有の GET /share/internal/:token は、bob のブラウザのセッションに、その固定されたスナップショットつきで 200 を返し、ブラウザのセッションもソースの署名もない呼び出しに 401 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2606 `test/web-shell.test.ts` `share pages render the frozen snapshot from core for their audience only`
      - 検査 TST-2608 `test/web-shell.test.ts`
    - PRM-957 GET /share/external/:token は、alice の社外向けの共有に、サインインなしで shared-transcript を載せたページつきの 200 を返し、彼女の社内向けの共有のトークンには、null の shared-transcript つきの 404 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2606 `test/web-shell.test.ts` `share pages render the frozen snapshot from core for their audience only`
      - 検査 TST-2608 `test/web-shell.test.ts`
    - PRM-1388 core は web UI の版にある /assets/ の file を配り、版に無い file には 404、符号にして上の階へ出る道には 403 を返す（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-3473 `test/web-shell.test.ts` `assets stream from their precompressed sibling or the raw file, and paths stay inside the release`
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-275 portal は、古い /web-ui の住所を頭を外した同じ住所へ恒久に移し、画面の資産はブラウザの受け取れる圧縮のまま取り次ぐ**（上流）
    - PRM-609 セッションなしで、ポータルは /web-ui/api/sessions?q=1 に /api/sessions?q=1 への 308 を、/web-ui に / への 308 を返す（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-2035 `plugins/portal/test/router.test.ts` `legacy /web-ui prefix redirects permanently to the same path at the root`
    - PRM-611 サインインなしで、ポータルは GET /assets/index-Abc123.js を、ブラウザの accept-encoding gzip つきで、同じ道の Web UI に中継する（上流、retired）—— 変異 0 本、升 GRD-1
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-276 portal・サインインの仕組み・web-ui のアイコンは、運用者が env で渡した SVG に替えられ、渡さなければ面ごとの既定の絵文字になる**（上流）
    - PRM-608 サインインなしで、ポータルは /favicon.ico と /favicon.svg に、海賊旗の絵文字を載せた image/svg+xml として 200 を返す。PORTAL_FAVICON_SVG に SVG 文書を設定すると、その両方でそのマークアップを nosniff つきでそのまま返し、「not an svg document」という文を設定すると、/favicon.svg は絵文字を載せる（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-2033 `plugins/portal/test/router.test.ts` `favicon: PORTAL_FAVICON_SVG replaces the emoji with operator-supplied markup, anything else falls back`
      - 検査 TST-2034 `plugins/portal/test/router.test.ts` `favicon: served unauthenticated as an SVG of the pirate-flag emoji`
    - PRM-617 AUTH_FAVICON_SVG を設定すると、サインインのサービスは /favicon.svg でそれを image/svg+xml としてそのまま返し、設定しなければ /favicon.ico は封筒の絵文字を載せる（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-2052 `plugins/auth/test/flow.test.ts` `AUTH_FAVICON_SVG replaces the envelope favicon`
    - PRM-620 WEB_UI_FAVICON_SVG を設定すると、Web UI は /favicon.svg でそれを nosniff つきでそのまま返し、マニフェストの最初のアイコンは /favicon.svg になる。設定しなければ /favicon.svg は海賊旗の絵文字を載せた image/svg+xml で、マニフェストの最初のアイコンは /brand-mark.svg になる（上流、retired）—— 変異 0 本、升 GRD-1
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-277 管理画面のデザインシステムの頁は、受信箱を使える人（INBOX_USERS）にだけ見え、ほかの人には無い頁として答える**（上流、retired）
    - PRM-618 INBOX_USERS が U-admin のとき、GET /design-system、/design-system/、/design、/design/ は、U-rando の管理者の cookie に error not_found で 404 を返す（上流、retired）—— 変異 0 本、升 GRD-1
- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-366 AI のスキルの道具が保存と編集を出すのは、AI が人の回の印で API を呼べるときだけで、API が断る保存（人の送っていない共有の場の回、strict の範囲）と、扱えない人のスキルの編集は、道具からもできない**（上流）
    - PRM-925 skills の道具の save は、live でない非公開チャンネル C9 の avery の能力に、共有スキルの引き金の断り（HTTP 403）つきで [error] を返し、strict の構えの strict-user に [error] Strict posture blocks direct control-plane mutations（HTTP 403）を返し、auto-thing も strict-thing も保存されない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-2522 `test/skills-http.test.ts` `the skills tool cannot save or edit where the skill API refuses`
      - 検査 TST-2524 `test/skills-http.test.ts`
    - PRM-926 self API のない skills の道具は、list・search・read・share だけを出し、チャンネル C9 の読み取り専用の回と strict の構えの回は self API を得ず、avery 自身の回は from-a-turn を channel:C9 に保存する（AMATE）—— 変異 3 本、升 GRD-1
      - 検査 TST-2522 `test/skills-http.test.ts` `the skills tool cannot save or edit where the skill API refuses`
      - 検査 TST-2523 `test/skills-http.test.ts` `a turn's skills tool saves with that turn's own capability, and read-only and strict-posture turns get no save`
      - 検査 TST-2524 `test/skills-http.test.ts`
    - PRM-927 mallory の能力での skills の道具の edit は、mallory がいない非公開チャンネル C9 に属するスキルについて isn't yours to edit を返し、スキルはその説明を保つ（AMATE）—— 変異 1 本、升 GRD-1
      - 検査 TST-2522 `test/skills-http.test.ts` `the skills tool cannot save or edit where the skill API refuses`
      - 検査 TST-2524 `test/skills-http.test.ts`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-435 Web の画面では、会社のモデルと、自分でつないだ AI アカウントのモデルを同じ一覧から選べ、送った言葉は選んだ口座で動く。組織が個人の AI アカウントを求めているときは、会社のモデルは選べない**（上流）
    - PRM-2137 Web の画面のモデルの一覧には、会社のモデルと、その人がつないだ AI アカウントのモデルが並び、送った言葉の回は、そのモデルを選んだ口座で始まる。名指した口座に無いモデルは断られる。組織が個人の AI アカウントを求めているときは、会社のモデルは並ばず、会社を名指して送っても、その人が使っている自分の口座で始まる（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4596 `test/signed-in-actions.test.ts`
      - 検査 TST-4745 `test/signed-in-actions.test.ts` `the model picker offers the company's models beside the person's own accounts, and a message runs on the account it was picked from`
- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-436 MCP サーバを登録できるのは管理者だけで、登録した後のつなぎ先は、鍵を入れ直さずには移せず、人ごとにサインインするサーバでは変えられない**（上流）
    - PRM-2142 役割が持ち主で、管理者でない人は、MCP サーバの登録を断られ、何も登録されない。Bearer の鍵で呼ぶサーバを、鍵を入れずに別の住所へ移すことは断られ、何も変わらない（AMATE）—— 変異 2 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4751 `test/people-and-connection-entrances.test.ts` `an admin cannot point a registered MCP server elsewhere with its old key, nor change where each person's sign-in goes, and an owner registers none`
    - PRM-2143 人ごとにサインインする登録済みの MCP サーバでは、管理者も、住所を変えること、1 つのサインインを共用するサーバに変えること、サインインの相手のホストを変えること、アカウントの種類を変えることができない。その変更は断られ、登録は元のまま残る（AMATE）—— 変異 4 本、升 GRD-1
      - 検査 TST-4678 `test/people-and-connection-entrances.test.ts`
      - 検査 TST-4751 `test/people-and-connection-entrances.test.ts` `an admin cannot point a registered MCP server elsewhere with its old key, nor change where each person's sign-in goes, and an owner registers none`
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-437 記憶の脳の秘密を入れるリンクのページは、会話の文がどこへ送られるかと、だれが最後に脳を変えたかを、入れる前に見せる**（上流）
    - PRM-2144 記憶の脳の秘密を入れるリンクのページは、会話の文の送り先の住所を示し、続けて、特別な空白の文字と読む向きを変える文字を除いた脳の名と、最後に変えた人と、それがエージェントを通した変更だったことを示す（AMATE）—— 変異 5 本、升 GRD-1
      - 検査 TST-4753 `test/memory-brain-secret-drop.test.ts`
      - 検査 TST-4754 `test/memory-brain-secret-drop.test.ts` `a brain link shows the pinned endpoint first, then a normalised label and whether the agent last changed the brain`

## 升 GRD-2 に移した要件

- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-66 安全の構えは、狭い範囲（人・チャンネル・組織のように、設定と記録を分ける単位）で強められても、組織の床より弱められない**（上流）
    - PRM-98 狭い範囲の安全の構えと承認の決まりは、強めることはできても、組織の床より弱められない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-444 `test/security-posture.test.ts` `narrower scopes may tighten but cannot weaken the org posture`
      - 検査 TST-445 `test/security-posture.test.ts` `approval grant modes default to all-on and compose tighten-only`
    - PRM-99 外から来た大きな道具の結果は、決まった長さに区切られ、末尾まで区切りに入る（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-446 `test/security-posture.test.ts` `oversize external tool output is screened in full as bounded chunks, never skipped`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-67 プライベートチャンネル（招かれた人だけが入れるチャンネル）には、そのメンバーしか届かない**（上流）
    - PRM-100 プライベートチャンネルは、メンバーには届き、メンバーでない人には届かない（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-777 `test/reach.test.ts` `public channel: any internal member may post; private channel: only a member (403 otherwise)`
      - 検査 TST-780 `test/dm-relay.test.ts` `authorizes a private-channel send by membership: member → ok, non-member → 403`
    - PRM-101 別のチャンネルの作業場で動かす命令も、命令の方針（拒む・承認を求める）を通る（上流、retired）—— 変異 0 本、升 GRD-2
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-87 個人の記憶は、本人の会話と本人の画面にだけ出て、チャンネルの会話や別の人には出ない**（上流）
    - PRM-145 個人の記憶は本人の DM の会話でだけ思い出し、チャンネルの会話では思い出さず、組織の記憶まで思い出す既定の設定でも、個人の記憶には入らない（上流）—— 変異 4 本、升 GRD-1・GRD-2
      - 検査 TST-579 `test/memory.test.ts` `personal memory does NOT surface in a channel (boundary / differentiator)`
      - 検査 TST-580 `test/memory.test.ts` `default memory policy recalls visible org memory without crossing into personal memory`
      - 検査 TST-581 `test/memory.test.ts` `memory recall policy can be tightened to writable scope only`
      - 検査 TST-582 `test/memory.test.ts` `query() retrieves matching facts and is scope-keyed (boundary-safe)`
    - PRM-146 記憶の画面は、サインインした本人のノートだけを読み書きし、サインインしていない人には何も返さない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-583 `test/web-ui-memory.test.ts` `a signed-in user lists, edits and forgets their own facts; identity is the cookie`
      - 検査 TST-584 `test/web-ui-memory.test.ts` `memory routes require a signed-in principal`
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-88 記憶を別の会話に出すときは、出す先の今の参加者のだれもが、元の会話で見てよかった事柄だけを出す**（上流）
    - PRM-147 個人の記憶は、本人しかいなくても共有の部屋には出さず、読めるノートへ写しても出してよい相手は広がらない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-588 `test/memory-disclosure.test.ts` `Open shared rooms cannot read personal notebooks or personal sources, even with only the owner present`
      - 検査 TST-589 `test/memory-disclosure.test.ts` `copying a private fact to a readable notebook does not make its audience eligible`
      - 検査 TST-590 `test/memory-disclosure.test.ts` `private owner reads recheck original membership for copied sensitive facts`
      - 検査 TST-4312 `test/turn-context.test.ts` `Open room turns exclude the owner's personal copy of a room fact`
    - PRM-148 記憶を出してよいかは、読むたびに今の参加者の一人ひとりについて決め、個人のノートは本人のほかには見てよいとせず、参加者が分からないときや、確かめるのに失敗したときや、外の人（ゲスト・ほかの会社の人・退職した人）が混じるときは出さない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-591 `test/memory-disclosure.test.ts` `opaque providers stay within their original audience, including routed queries`
      - 検査 TST-592 `test/memory-disclosure.test.ts` `empty audience and authorization lookup failures fail closed`
      - 検査 TST-593 `test/memory-disclosure.test.ts` `current destination members override an old audience snapshot on every read`
      - 検査 TST-595 `test/memory-disclosure.test.ts` `each routed provider is filtered independently and a failure does not invoke a raw fallback`
      - 検査 TST-596 `test/memory-disclosure.test.ts` `source decisions are shared within one read but never cached across reads`
      - 検査 TST-597 `test/memory-disclosure.test.ts` `complete memory audience rejects external or unresolved members rather than dropping them`
    - PRM-1813 記憶を全部使い、共有が開いている設定のとき、本人だけの会話では、本人が居る部屋の覚え書きは、頼みかその直前の数通に合う物だけが部屋の名の下に AI に示される。AI に示す覚え書きは全部で 6,000 字まで。AI が部屋を名指しして覚え書きを読むときは、その長さを超えても読める。ほかの人の覚え書きは読めない（上流）—— 変異 5 本、升 GRD-2
      - 検査 TST-4303 `test/turn-context.test.ts` `one context recalls capped, source-labelled memory and shares authority with reads, search, and files`
    - PRM-1814 本人だけの会話の回の途中で本人が部屋を抜けると、同じ回の中でも、AI はその部屋の覚え書きを探すことも読むこともできなくなる。次の回では、AI に示されることも無い（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4304 `test/turn-context.test.ts` `fresh turn re-resolves membership after an earlier successful read`
    - PRM-1887 本人の覚え書きと一緒に思い出す、部屋の覚え書きと投稿は、丸ごと入るときだけ出る。同じ投稿や覚え書きは 1 回だけ出る。もう選ばれた覚え書きと同じ文の、部屋の覚え書きは外れる（上流）—— 変異 3 本、升 GRD-2
      - 検査 TST-4401 `test/cross-scope-memory.test.ts` `roomRows pack after base recall unclipped and searchNotebooks reports selected builtin sources`
    - PRM-1888 本人だけの会話での検索が、本体のノートの覚え書きを返すとき、本体はその覚え書きがどの部屋から来たかを控える。控えるのは、返した当たりに入った覚え書きの分だけ（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4401 `test/cross-scope-memory.test.ts` `roomRows pack after base recall unclipped and searchNotebooks reports selected builtin sources`
    - PRM-1889 本人だけの会話の回で、部屋の覚え書きが、思い出しか AI の読み取りで AI に示されると、その同じ回で AI がその後に足す・直す覚え書きには、出所の 1 つとしてその部屋が付く。回の終わりの自動の書き留めにも、その部屋が渡る。動かす側が途中で倒れて回がやり直されても同じ。部屋の覚え書きが示されなかった回は、そういう部屋が無い状態で始まる。便が自分で名乗った部屋は採らない（上流）—— 変異 6 本、升 GRD-2
      - 検査 TST-4402 `test/dm-room-provenance-pg.test.ts` `DM room sources persist before consumption, restore on fresh-worker resume, and stay exact-turn bounded`
    - PRM-1890 本人だけの会話で AI が足す覚え書きは、本人の外の記憶サービスが書き留めを受けるなら、そこにも送られる。部屋の覚え書きが AI に示された回では、本体のノートにだけ残り、外へは送られない（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4402 `test/dm-room-provenance-pg.test.ts` `DM room sources persist before consumption, restore on fresh-worker resume, and stay exact-turn bounded`
    - PRM-1891 チャンネルとグループの会話のうち、本人だけの会話で覚え書きと投稿を思い出せるのは、名簿でその人が参加者になっている物だけ。チャットの側で 1 対 1 の会話と印の付いた物は外れ、その部屋の共有の設定が「閉じる」と記録されている物も外れる（上流）—— 変異 5 本、升 GRD-2
      - 検査 TST-4403 `test/member-recall-rooms.test.ts` `memberRecallRooms snapshots rooms, aliases, guards, and cross-tenant owner/RLS in one statement`
    - PRM-1892 誰かがチャンネルやグループの会話に居ることだけでは、その覚え書きと投稿は、本人だけの会話でない会話、ボットの仕事の会話、ほかの人が参加している会話、共有された会話には入らない。組織の共有の設定が「閉じる」と記録されている間も入らない（上流）—— 変異 5 本、升 GRD-2
      - 検査 TST-4403 `test/member-recall-rooms.test.ts` `memberRecallRooms snapshots rooms, aliases, guards, and cross-tenant owner/RLS in one statement`
    - PRM-1901 1 つのセッションの中で、ある回の返事と別の回の返事の相手が違うとき、書き留めのために話をまとめることはしない。相手ごとに分けて、それぞれの相手を付けて書き留める（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4418 `test/memory-strategy-per-turn.test.ts` `turns of one session answered to different audiences are captured apart, each under its own audience`
    - PRM-1902 いくつかの回をまとめて書き留めるとき、その覚え書きには、どの回であれ終わりまでに AI に示されていた部屋が、1 回ずつ付く。回の終わりより後に示された部屋は付かない。同じ文の覚え書きが前からあれば、それにもその部屋が付く（上流）—— 変異 3 本、升 GRD-2
      - 検査 TST-4419 `test/memory-strategy-per-turn.test.ts` `automatic capture unions shown room sources across bursts, dedupes, and snapshots at turn end`
    - PRM-1918 最初の覚え書きを運んだ便が AI の読む範囲にまだあるあいだ、会話の中で前に覚え書きを渡したノートを、後の回で AI が読めなくなったとき、記憶の出どころの一部がもう入っていないことと、それを頼りにしないことが AI に伝わる。どのノートか、覚え書きに何と書いてあったかは、そこには出ない（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4449 `test/memory-recall-delta.test.ts` `withdrawals never quote facts from a notebook that is no longer readable`
    - PRM-1923 思い出した部屋の投稿は、文が同じでも別の投稿なら 2 件と数える。最初の覚え書きを運んだ便が AI の読む範囲にまだあるあいだ、会話の中で前に AI に渡し、変わっていない投稿は、その回に思い出されなくても「渡した物」のまま。そういう投稿が消されたか直されたときは、その部屋の何件かが AI に伝わる。その部屋をもう読めないときは、記憶の出どころの一部がもう入っていないことだけが伝わる（上流）—— 変異 4 本、升 GRD-2
      - 検査 TST-4458 `test/memory-recall-delta.test.ts` `room messages handle previouslyShown, same-text ids, unmatched retention, edits, deletes, and revokes`
    - PRM-1935 本人だけの会話で、AI が本体の口で覚え書きを読む・探すとき、本人のノートにある、部屋から来た覚え書きは出ない。本人がその部屋に居て、共有が「open」で、回が本人の権限で動いていても出ない。本人と組織のノートにある、ほかに出所の無い覚え書きは出る（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-4479 `test/memory-agent-routes.test.ts` `signed Open DM reads return only facts from native sources`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-104 AI が読む Slack の投稿は今の会話のものだけで、外の人がいる会話では読まず、会話で作ったものをチャンネルの全員に分けるのは、全員が社内の人と確かめられたときだけ**（上流）
    - PRM-186 外の人が入った会話では、AI は AMATE が貯めた Slack の投稿も Slack の履歴も読まずに答え、どの会話でも、AMATE が貯めた投稿を AI が探して返るのは今の会話の投稿だけ（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-747 `test/slack-mirror-context.test.ts` `external audience is rejected before reading mirror or Slack`
      - 検査 TST-748 `test/slack-mirror-context.test.ts` `read_thread, whats_new and mirror search retain coverage notes and container isolation`
    - PRM-187 話している人がチャンネルの名簿に無いとき、チャンネルにゲストがいるとき、ほかの会社とつないだチャンネルの名簿が読めないときは、会話に外の人がいるとして扱われ、会話で作ったものをチャンネルの全員に分けるのは、名簿を全部読めて全員が社内の人のときだけで、そうでなければ話している人だけに分ける（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-749 `test/slack-identity.test.ts` `computeChannelAudience detects a guest MEMBER of a private channel, not just Connect (scenario 27)`
      - 検査 TST-750 `test/slack-identity.test.ts` `computeChannelAudience falls back to a Connect marker when membership is unreadable`
      - 検査 TST-751 `test/slack-identity.test.ts` `computePublishMembers: all-internal + complete → the deduped membership (incl. actor)`
      - 検査 TST-752 `test/slack-identity.test.ts` `computePublishMembers: WITHHELD (undefined → owner-only) on incompleteness`
      - 検査 TST-753 `test/slack-identity.test.ts` `computePublishMembers: WITHHELD on a Connect channel or any guest present`
      - 検査 TST-754 `test/slack-identity.test.ts` `allInternalChannelMembers: all-internal + complete → deduped ids; WITHHELD on guest / Connect / incomplete`
      - 検査 TST-755 `test/slack-identity.test.ts` `resolveChannelMembership: a sender whose Slack id is NOT in the channel roster fails closed`
      - 検査 TST-756 `test/slack-identity.test.ts` `resolveChannelMembership: never matches the sender's email against raw member ids (the email-mode regression)`
      - 検査 TST-757 `test/slack-identity.test.ts` `resolveChannelMembership handles large channels and withholds publishMembers on incomplete classify`
    - PRM-584 U1 が見られると確かめられない生のチャンネル id C0RAWID99 についての、U1 の能力トークンからの POST /v1/surface-context は、403 を返し、何も保留しない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-2004 `test/surface-context.test.ts` `refuses a raw channel id the actor can't be confirmed to see (fail-closed)`
    - PRM-585 U1 の能力トークンからの POST /v1/surface-context は、U1 がいない非公開チャンネル warroom に 403 not_visible を返して何も保留せず、その生の id C-SECRET に 403 not_visible を返し、ディレクトリにいない U-ghost への warroom に 403 identity_unverified を返す（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-2005 `test/surface-context.test.ts` `refuses a private channel the asking actor isn't a member of — never parks it`
      - 検査 TST-2006 `test/surface-context.test.ts` `tells an actor not in the directory to link Slack, rather than implying exclusion`
      - 検査 TST-2007 `test/surface-context.test.ts` `refuses a raw private-channel id the asking actor or room can't see, and allows it in the actor's own DM`
    - PRM-586 非公開チャンネル warroom の ts 1.0 の POST /v1/surface-file は、メンバーでない U1 に 403 not_visible を返して何も保留せず、メンバーの U-member に 200 を返す（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-2008 `test/surface-context.test.ts` `gates a file pull on the ASKER's visibility — a private channel's file is refused to a non-member, served to a member`
- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-126 AI が会話で使えるスキルは、DM では本人の、チャンネルではそのチャンネルの、どの会話でも組織のスキルと、人から人へ共有したスキルのうち会話にいる人がみな使ってよいものだけで、ほかの人の個人のスキル（1 人が持ち主のスキル）は使えない**（上流）
    - PRM-229 個人のスキルは、持ち主の DM で AI に示されて読み込めるが、チャンネルの会話では、持ち主がそのチャンネルにいても AI に示されない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-924 `test/skills-callable.test.ts` `a published personal skill is advertised and loads in the owner's DM`
      - 検査 TST-925 `test/skills-callable.test.ts` `a channel session does NOT see a personal skill (scope boundary)`
    - PRM-230 人から人へ共有したスキルは、会話にいる人がみな持ち主か共有を受けた人のときだけ AI が使え、共有を受けていない人が 1 人でもいると使えず、その会話で見える本人・チャンネル・組織のスキルに同じ名前のものがあるときは、そちらが使われ、まだ公開していないスキルの共有と、共有の記録に書いた持ち主がスキルの本当の持ち主と違う共有は、無いものとして扱われる（上流）—— 変異 2 本、升 GRD-2
      - 検査 TST-926 `test/skill-grant-autoload.test.ts` `person-to-person skill grant reaches the grantee's audience`
      - 検査 TST-927 `test/skill-grant-autoload.test.ts` `visibleFor includes granted skills, shadowed by scope-owned skills of the same name`
      - 検査 TST-928 `test/skill-grant-autoload.test.ts` `a grant redundant with scope visibility does not self-shadow`
      - 検査 TST-929 `test/skill-grant-autoload.test.ts` `a grant whose claimed owner scope does not match the skill's home is ignored`
      - 検査 TST-3611 `test/skill-grant-autoload.test.ts` `a forged grant beside a real one brings only the real one's skill`
    - PRM-231 外部サービスを使うためのスキル（Google・Dropbox・Linear・Slack などのスキル）は、管理者がその外部サービスをつないだときだけ AI に示される（上流）—— 変異 1 本、升 GRD-2・GRD-9
      - 検査 TST-930 `test/connector-skill-filter.test.ts` `provider skills are visible only for connectors configured by the admin`
    - PRM-232 スキルの一覧は名前と説明だけを返して本文を返さず、本文は見てよい人にだけ返し、ほかの人の個人のスキルを見る求めと戻す求めには、無いスキルと同じ答えを返し、だれからか分からない求めは断り、AI の求めの印を付けた求めでは、求めの中身に別の人の名前を書いても、印の人の求めとして扱い、ほかの持ち主のスキルは直せない（上流）—— 変異 1 本、升 GRD-1・GRD-2
      - 検査 TST-931 `test/skills-http.test.ts` `GET /v1/skills returns metadata only; authorized detail fetch returns the body`
      - 検査 TST-932 `test/skills-http.test.ts` `GET /v1/skills without principalId is a 400`
      - 検査 TST-933 `test/skills-http.test.ts` `skill detail and restore capability calls hide other principals' skills and require identity`
      - 検査 TST-934 `test/skills-http.test.ts` `POST /v1/skills via a capability token authors as the token's own principal (body principalId ignored)`
      - 検査 TST-935 `test/skills-http.test.ts` `PUT /v1/skills/:id via a capability token cannot edit another scope's skill (404)`
    - PRM-1626 いくつもの組織が使う配備では、ある組織から保存した配備の層のスキルが、別の組織でも、公開済みのスキルとして見つかる。スキルの表に行は増えない（上流）—— 変異 1 本、升 GRD-2
      - 検査 TST-4020 `test/deployment-layer-tenants.test.ts` `every tenant serves the stored deployment layer's skills without copying them into its own rows`
    - PRM-1816 開いた共有のとき、本人だけの会話では、AI は、開いた共有で本人に足された部屋のスキルも見つけられる。1 人に許されたスキルは、その人との会話で見つけられるが、許されていない人がその場にいるときは外れる。スキルを許す・取り消す、本人が部屋を抜ける、のどれも、同じ回の次に探すときから効く。AI が持ち主を 1 つ選んで探すときは、その持ち主の物だけを調べる（上流）—— 変異 6 本、升 GRD-2
      - 検査 TST-4306 `test/turn-context.test.ts` `skill discovery uses the same included scopes and audience-filtered explicit grants`
      - 検査 TST-4307 `test/turn-context.test.ts` `skill discovery refreshes carried membership and explicit grants in the same turn`
      - 検査 TST-4308 `test/turn-context.test.ts` `source selection precedes name shadowing and preserves skill-level grants`

## 升 GRD-3 に移した要件

- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-13 多言語**（AMATE）
    - 適用 → REQ-1 メールとカレンダー
    - PRM-8 出荷するソースには、カタログの外に日本語を含めない（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-8 `deploy/layers/amate/test/no-japanese-in-shipped-source.test.ts`
      - 検査 TST-73 `deploy/layers/amate/test/no-japanese-in-shipped-source.test.ts` `shipped source writes English and leaves Japanese to the catalogs`
- 掛かる業務の節: REQ-157 画面と API（web-ui・admin・外から使う口）
  - **REQ-14 日本語対応**（AMATE）
    - PRM-43 core が運用者に渡す文面は、項目があるか、記録した免除がある（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-34 `deploy/layers/amate/test/core-operator-copy-ja.test.ts`
      - 検査 TST-120 `deploy/layers/amate/test/core-operator-copy-ja.test.ts` `every English string these files hand the operator has a Japanese entry`
      - 検査 TST-121 `deploy/layers/amate/test/core-operator-copy-ja.test.ts` `every route file that emits a label is declared here`
    - PRM-1515 サインインの画面と断りの文は、その人のブラウザの言葉（日本語か英語）で出る（AMATE）—— 変異 3 本、升 GRD-3
      - 検査 TST-3721 `plugins/auth/test/i18n.test.ts`
      - 検査 TST-3722 `plugins/auth/test/i18n.test.ts` `Accept-Language picks the highest-weighted language we actually have`
      - 検査 TST-3723 `plugins/auth/test/i18n.test.ts` `a lower-weighted Japanese still wins over a language we cannot serve`
      - 検査 TST-3724 `plugins/auth/test/i18n.test.ts` `English first with Japanese as a fallback serves English, not Japanese`
      - 検査 TST-3725 `plugins/auth/test/i18n.test.ts` `a language we cannot serve falls through to the next acceptable one`
    - PRM-1518 日本語の会社では、仕事が失敗した知らせと、Slack にファイルを付けられなかった知らせに、英語の文がまざらない（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-3734 `test/run-result-delivery-ja.test.ts`
      - 検査 TST-3735 `test/run-result-delivery-ja.test.ts` `a recovered failure or quarantine note in a Japanese deployment carries no English`
      - 検査 TST-3736 `test/slack-upload-failure-ja.test.ts` `a Slack upload failure in a Japanese deployment carries no English beyond the Slack code and scope`
    - PRM-1519 日本語の会社では、メールの見張りの許可のお願いが日本語で出る（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-3737 `test/watch-approval-ja.test.ts`
      - 検査 TST-3738 `test/watch-approval-ja.test.ts` `the approval card for a mail watch is written in the deployment's language`
    - PRM-1988 本体と Web の入口が、共通の JSON の返し口から、辞書にあるエラーの記号だけで求めを断るとき、答えには人が読む文も付く。求めが日本語を頼めば日本語、英語を頼むか言語を言わなければ英語になる。断る側が自分で英語で書いた文も、日本語を頼まれ、本体に訳があれば日本語で返り、訳が無ければ書いたまま返る（AMATE）—— 変異 6 本、升 GRD-3
      - 検査 TST-4544 `test/error-message-language.test.ts`
      - 検査 TST-4545 `test/error-message-language.test.ts` `a refusal that carries only a code answers with a sentence in the language the request asks for`
      - 検査 TST-4546 `test/error-message-language.test.ts` `a refusal whose route wrote an English message answers in Japanese when the request asks for it`
      - 検査 TST-4554 `test/browser-api-aliases.test.ts` `the public front door hands every browser request to core in-process`
      - 検査 TST-4555 `test/error-message-language.test.ts` `a message without a translation keeps the names the caller sent, whatever the product is called`
    - PRM-1989 本体のソースが、共通の JSON の返し口を呼ぶその場に、文を添えずに直に書いたエラーの記号には、辞書に文がある。辞書の文には、どれも日本語の訳がある（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-4547 `test/error-message-coverage.test.ts`
      - 検査 TST-4548 `test/error-message-coverage.test.ts` `the walk reaches the error codes src sends, so the gate below cannot pass by seeing none`
      - 検査 TST-4549 `test/error-message-coverage.test.ts` `an error code sent without a message has a sentence in the error-message dictionary`
      - 検査 TST-4550 `test/error-message-coverage.test.ts` `every sentence in the error-message dictionary has a Japanese translation`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-15 Web の画面は日本語**（AMATE）
    - PRM-33 読む人に見える文面は `t()` を通り、下限を下げるのは理由を述べたときだけである（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-29 `plugins/web-ui/test/i18n-source.test.ts`
      - 検査 TST-112 `plugins/web-ui/test/i18n-source.test.ts` `every localized screen still routes its copy through t()`
    - PRM-34 `t()` に渡すすべてのキーは、カタログの項目に届く（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-29 `plugins/web-ui/test/i18n-source.test.ts`
      - 検査 TST-113 `plugins/web-ui/test/i18n-source.test.ts` `every string handed to t() has a Japanese translation`
    - PRM-35 日付と数は、画面の言語に従う（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-29 `plugins/web-ui/test/i18n-source.test.ts`
      - 検査 TST-114 `plugins/web-ui/test/i18n-source.test.ts` `every date and number is formatted through the app's language`
    - PRM-36 属性にも翻訳がある（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-29 `plugins/web-ui/test/i18n-source.test.ts`
      - 検査 TST-112 `plugins/web-ui/test/i18n-source.test.ts` `every localized screen still routes its copy through t()`
      - 検査 TST-115 `plugins/web-ui/test/i18n-source.test.ts` `copy the reader sees is never a bare literal in an attribute`
    - PRM-37 翻訳は、走査でなく描画で確かめる（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-30 `plugins/web-ui/test/rendered-ja.test.ts`
      - 検査 TST-116 `plugins/web-ui/test/rendered-ja.test.ts` `描画した画面に、訳し損ねた英語が残っていない`
    - PRM-38 文面の製品名は、ブランド名の表示に従う（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-30 `plugins/web-ui/test/rendered-ja.test.ts`
      - 検査 TST-116 `plugins/web-ui/test/rendered-ja.test.ts` `描画した画面に、訳し損ねた英語が残っていない`
    - PRM-39 翻訳は、画面を描画するときに引く（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-31 `deploy/layers/amate/test/translation-at-call-time.test.ts`
      - 検査 TST-117 `deploy/layers/amate/test/translation-at-call-time.test.ts` `a translation is looked up when the screen renders`
    - PRM-40 Web UI のカタログは安全に読み込む（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-32 `plugins/web-ui/test/i18n.test.ts`
      - 検査 TST-118 `plugins/web-ui/test/i18n.test.ts` `the catalog has no prototype`
    - PRM-41 core が既定で名付けるループは、その名を読む人の言語で表示する（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-32 `plugins/web-ui/test/i18n.test.ts`
      - 検査 TST-127 `plugins/web-ui/test/i18n.test.ts` `the inbox's default mail loop shows its name in the reader's language`
    - PRM-78 会話の自動の題は、人が書く言語で求め、それを囲む日本語の括弧と全角の句読点も、ラテン文字のものと同じく取り除く（AMATE）—— 変異 5 本、升 GRD-3
      - 検査 TST-401 `test/session-title.test.ts`
      - 検査 TST-402 `test/session-title.test.ts` `titles follow the language the person writes in, and a Japanese title survives the cleanup`
    - PRM-335 Web UI の fork origin の行は、その表示と非表示の切り替えを読む人の言語で書き、英語では show と hide のままにする（AMATE）—— 変異 3 本、升 GRD-3
      - 検査 TST-1403 `plugins/web-ui/test/i18n.test.ts` `the fork origin row and its show and hide toggle are written in the screen's language`
      - 検査 TST-1405 `plugins/web-ui/test/i18n.test.ts`
    - PRM-1516 AMATE が自分で書いた短い文（許可のお願いの見出し、定期の仕事を飛ばした訳、途中の知らせ）は、見る人の言葉で出る。AI や人が書いた文は、書いたまま出る（AMATE）—— 変異 3 本、升 GRD-3
      - 検査 TST-3726 `plugins/web-ui/test/approval-heading-ja.test.ts`
      - 検査 TST-3727 `plugins/web-ui/test/approval-heading-ja.test.ts` `an approval heading core wrote reads in the reader's language, and a model-written one stays as written even where the brand is not QM`
      - 検査 TST-3728 `plugins/web-ui/test/cron-run-skip-note-ja.test.ts` `a skipped or refused run's note reads in the reader's language in the run history, and a model reply stays as written`
      - 検査 TST-3729 `plugins/web-ui/test/wake-display-ja.test.ts` `a display line core wrote reads in the reader's language, and every other display stays as written`
    - PRM-1517 予定表とやることのアプリは、まわりの画面が日本語なら日本語で、予定表は英語なら英語で出る（AMATE）—— 変異 3 本、升 GRD-3
      - 検査 TST-3730 `plugins/web-ui/test/calendar-app-ja.test.ts`
      - 検査 TST-3731 `plugins/web-ui/test/calendar-app-ja.test.ts` `the calendar app speaks Japanese when its frame is Japanese, dates and guest counts included`
      - 検査 TST-3732 `plugins/web-ui/test/calendar-app-en.test.ts` `the calendar app speaks English when its frame is English`
      - 検査 TST-3733 `plugins/web-ui/test/todos-app-ja.test.ts` `the to-dos app speaks Japanese when its frame is Japanese`
    - PRM-1990 Web の画面が共通の送り口から送る求めは、ブラウザの設定が違っていても、その人が画面で選んだ言語を頼む。選んでいなければブラウザの言語を頼む。呼び出す側が自分で言語を名指ししていれば、それをそのまま送る（AMATE）—— 変異 3 本、升 GRD-3
      - 検査 TST-4551 `plugins/web-ui/test/web-fetch-language.test.ts`
      - 検査 TST-4552 `plugins/web-ui/test/web-fetch-language.test.ts` `a request carries the language the person chose in the web UI, not the browser's`
      - 検査 TST-4553 `plugins/web-ui/test/web-fetch-language.test.ts` `a caller that names a language keeps it, and a Request keeps its own headers`
- 掛かる業務の節: REQ-53 管理画面と組織の設定
  - **REQ-16 管理画面は日本語**（AMATE）
    - PRM-24 管理者が書くすべての状態行は翻訳されている（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-22 `plugins/web-ui/test/admin/i18n.test.ts`
      - 検査 TST-66 `plugins/web-ui/test/admin/i18n.test.ts` `the feature flag status on the settings screen is written in Japanese`
    - PRM-44 管理画面が描画する運用者のデータは、翻訳しない（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-35 `plugins/web-ui/test/admin/operator-data-i18n.test.ts`
      - 検査 TST-122 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `the English copy left on these screens is exactly the recorded list`
      - 検査 TST-123 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `operator text`
      - 検査 TST-124 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `an empty screen says nothing in English that is not on the recorded list`
      - 検査 TST-125 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `every admin screen with nothing to show`
      - 検査 TST-126 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `stays untranslated on`
    - PRM-45 管理画面が描画する文面は、翻訳されているか、記録した英語の一覧に載っている（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-35 `plugins/web-ui/test/admin/operator-data-i18n.test.ts`
      - 検査 TST-122 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `the English copy left on these screens is exactly the recorded list`
      - 検査 TST-123 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `operator text`
      - 検査 TST-124 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `an empty screen says nothing in English that is not on the recorded list`
      - 検査 TST-125 `plugins/web-ui/test/admin/operator-data-i18n.test.ts` `every admin screen with nothing to show`
    - PRM-334 管理者の機能旗のカードが書くすべての語は、それが出す機能ごとに、説明も含めて日本語であり、それに付く範囲選択の絞り込み欄も同じである（AMATE）—— 変異 1 本、升 GRD-3
      - 検査 TST-1402 `plugins/web-ui/test/admin/i18n.test.ts` `the scope picker's filter box is written in Japanese`
      - 検査 TST-1404 `plugins/web-ui/test/admin/i18n.test.ts`
    - PRM-410 管理者は、保存された鍵や秘密が設定済みかどうかを日本語で書く。対象は、両方のカスタム提供元の表の鍵の列、連携の秘密のプレースホルダー、すでに鍵のある導入の提供元の選択で、運用者が入力したモデル id と記録の文は書かれたままにする（AMATE）—— 変異 4 本、升 GRD-3
      - 検査 TST-1631 `plugins/web-ui/test/admin/custom-providers.test.ts` `each custom provider row says whether its key is set in Japanese`
      - 検査 TST-1632 `plugins/web-ui/test/admin/i18n.test.ts` `whether a stored key or secret is set is written in Japanese`
      - 検査 TST-1633 `plugins/web-ui/test/admin/custom-providers.test.ts`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-38 portal の画面は日本語**（AMATE）
    - PRM-42 ポータルの理由の走査には盲点がない（AMATE）—— 変異 2 本、升 GRD-3
      - 検査 TST-33 `plugins/portal/test/i18n.test.ts`
      - 検査 TST-119 `plugins/portal/test/i18n.test.ts` `the reason walk reads a throw split across lines`

## 升 GRD-4 に移した要件

- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-20 状態を変える操作は、誰がしたかを監査に残す**（上流）
    - PRM-1 状態を変える route は監査の行を書くか、減る一方の一覧に載って待つ（AMATE）—— 変異 4 本、升 GRD-1・GRD-4
      - 検査 TST-1 `deploy/layers/amate/test/audit-call-path.test.ts`
      - 検査 TST-95 `deploy/layers/amate/test/audit-call-path.test.ts` `a route that changes state writes an audit row itself`
      - 検査 TST-96 `deploy/layers/amate/test/audit-call-path.test.ts` `audit reached directly, through one callee`
      - 検査 TST-2766 `test/web-person-audit.test.ts` `deleting an ephemeral web conversation writes a row naming the person, and a miss writes none`
    - PRM-2 認証情報の頼みに対する持ち主の決めは、その人の名を入れた監査の行を 1 つ残す（AMATE）—— 変異 2 本、升 GRD-2・GRD-4
      - 検査 TST-2 `deploy/layers/amate/test/credential-decision-audit.test.ts`
      - 検査 TST-54 `deploy/layers/amate/test/credential-decision-audit.test.ts` `a credential decision (once)`
      - 検査 TST-55 `deploy/layers/amate/test/credential-decision-audit.test.ts` `a credential decision (standing)`
      - 検査 TST-56 `deploy/layers/amate/test/credential-decision-audit.test.ts` `a credential decision (deny)`
      - 検査 TST-57 `deploy/layers/amate/test/credential-decision-audit.test.ts` `the running core hands the approval service the audit log`
    - PRM-4 記録した各ファイルで、語彙に当たる書き込みの数は、どの操作でも表の数を下回らない（AMATE）—— 変異 3 本、升 GRD-4・GRD-7
      - 検査 TST-4 `deploy/layers/amate/test/audit-rows-survive.test.ts`
      - 検査 TST-97 `deploy/layers/amate/test/audit-rows-survive.test.ts` `in each recorded file, the writes the vocabulary matches do not fall below the table's count for any action`
    - PRM-1207 iPhone の通知の係（APNs）を持つ配備で、通知の端末の経路の PUT は、なりすましでない人が、偶数桁で小文字の 16 進の token（試した a1b2c3d4）と topic と APNs の environment（試した production）を渡すと 200 を返し、求めた人を名指す push.device.register の監査の行を、topic と environment を detail に入れて 1 行書く。その行のどこにも token は入らない。token が 16 進でないと 400 を返し、監査の行を書かない（AMATE）—— 変異 3 本、升 GRD-4
      - 検査 TST-3226 `deploy/layers/amate/test/push-device-audit.test.ts` `registering an iPhone for push writes one audit row naming the person, the app and the environment, never the token`
      - 検査 TST-3227 `deploy/layers/amate/test/push-device-audit.test.ts` `a refused registration writes no audit row`
      - 検査 TST-3229 `deploy/layers/amate/test/push-device-audit.test.ts`
    - PRM-1208 iPhone の通知の係（APNs）を持つ配備で、通知の端末の経路の DELETE は、偶数桁で小文字の 16 進の token（試した a1b2c3d4）を渡すと 200 を返し、求めた人を名指す push.device.unregister の監査の行を 1 行書く。その行のどこにも token は入らない（AMATE）—— 変異 2 本、升 GRD-4
      - 検査 TST-3228 `deploy/layers/amate/test/push-device-audit.test.ts` `dropping an iPhone from push writes one audit row naming the person, never the token`
      - 検査 TST-3229 `deploy/layers/amate/test/push-device-audit.test.ts`
    - PRM-1527 U1 のアプリを変えられる U2 が、名前・表示名・アイコン・埋め込み先・見本の絵・常に起こしておく設定を変え、片づけ、戻し、配備し直し、前の版に戻し、git に push したとき、監査の行はアプリを作った U1 でなく U2 を名指す。管理者が U2 になりすまして変えたとき（見本の絵と戻しで試した）は、その管理者も名指す。人を名指さない署名つきの「前の版に戻す」は 403 で、行を残さない（AMATE）—— 変異 3 本、升 GRD-4
      - 検査 TST-2411 `test/deploy-createdin-manage.test.ts`
      - 検査 TST-3762 `test/deploy-createdin-manage.test.ts` `every change a manager makes to an app names that manager; a signed rollback that names no one is refused`
      - 検査 TST-3763 `test/deploy-git-rw.test.ts` `a push names the person who pushed in the audit, not the app's creator`
    - PRM-1528 ループを作る・変える・動かす・消す、出荷の許しを出す・取り消す、自動運転を入れる・切る、できた出力を決める操作は、どれも、した人を名指す監査の行を残す。組織の管理者の carol が josh のループの許しを取り消し、自動運転を切り、止め、動かし、消したときは、josh でなく carol を名指す。もう出荷済みの出力で出荷を押しても、行は残らない（AMATE）—— 変異 3 本、升 GRD-4
      - 検査 TST-1957 `test/loop-routes.test.ts`
      - 検査 TST-3761 `test/loop-routes.test.ts` `every change to a loop leaves an audit row naming who did it`
- **REQ-41 監査**（上流、retired）
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-60 監査の記録は、再起動しても消えず、二度書いても 1 行になる**（上流）
    - PRM-86 監査の記録は DB に残り、新しい順に範囲を絞って読める。書いた直後に読んでも見える（上流）—— 変異 1 本、升 GRD-4・GRD-7
      - 検査 TST-426 `test/postgres-audit-log.test.ts` `pg audit log: tail returns newest `limit`, scoped, and reads-its-writes`
    - PRM-87 一度だけ書く監査の記録は、2 つの台から書いても 1 行になる（上流）—— 変異 1 本、升 GRD-4・GRD-7
      - 検査 TST-427 `test/postgres-audit-log.test.ts` `pg audit log: recordOnce is durable and idempotent across instances`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-62 サインインの成功・失敗・サインアウトが、理由と出どころとともに残る**（AMATE）
    - PRM-90 断られたサインインは、理由つきで記録される（AMATE）—— 変異 1 本、升 GRD-4・GRD-6
      - 検査 TST-431 `test/auth-audit-route.test.ts` `auth-audit: a refused sign-in is recorded with its reason`
      - 検査 TST-1201 `test/auth-audit-route.test.ts`
      - 検査 TST-2671 `test/auth-audit-route.test.ts` `the audit view shows a reason only where the reason is ours to show`
      - 検査 TST-2672 `test/auth-audit-route.test.ts` `auth-audit: the address a sign-in came from is kept next to its detail`
    - PRM-91 サインインの記録の長すぎる値は、捨ても全文保存もせず切り詰めて残し、アドレスでない ip は記録から外す（AMATE）—— 変異 1 本、升 GRD-4
      - 検査 TST-432 `test/auth-audit-route.test.ts` `auth-audit: a hostile field is truncated, not dropped and not stored whole`
      - 検査 TST-1201 `test/auth-audit-route.test.ts`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-63 管理者の強い操作（権限を与える・外す）は必ず残り、権限の無い人の求めは記録を汚さない**（上流）
    - PRM-92 管理者の権限を与える・外す操作は、必ず監査に残る（上流）—— 変異 1 本、升 GRD-4
      - 検査 TST-433 `test/admin-grants.test.ts` `an org admin promotes a user to org_admin; whoami reflects it; audited`
      - 検査 TST-434 `test/admin-grants.test.ts` `revoke flips a promoted user back to non-admin; audited`
    - PRM-93 権限の無い人が支出の情報を求めて断られたときは、監査の記録を書かない（上流）—— 変異 1 本、升 GRD-4
      - 検査 TST-435 `test/admin-spend.test.ts` `spend: a caller with no admin grant gets 403 and writes no audit event, JSON or CSV`

## 升 GRD-5 に移した要件

- 掛かる業務の節: REQ-17 外部サービスと鍵
  - **REQ-76 組織の接続のアプリの秘密は、保存時に暗号化され画面に出ず、止めた接続は使えない**（上流）
    - PRM-119 組織の接続のアプリの秘密は、一覧には有無しか出ず、取り出すと元の値に戻り、秘密を暗号にする処理は、暗号にした文に元の値を含まず、同じ鍵で元に戻せる（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-497 `test/connector-client-store.test.ts` `AES-GCM secret round-trips and ciphertext differs from plaintext`
      - 検査 TST-498 `test/connector-client-store.test.ts` `BYO record wins over env; the secret is encrypted at rest and never echoed`
    - PRM-120 管理者が止めた組織の接続は、新しくつなぐのに使えない（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-499 `test/connector-client-store.test.ts` `a disabled org connector is refused (grays out the app grid)`
    - PRM-1542 暗号の鍵を分ける前に保存した接続の秘密は、前の鍵を控えに残しておけば、新しい鍵に替えた後も読める。控えが無いときと、控えが違う鍵のときは、読むのに失敗する（上流）—— 変異 1 本、升 GRD-5
      - 検査 TST-3848 `test/secret-key-migration.test.ts` `rows encrypted under the pre-split signing-secret key still decrypt after CONNECTOR_SECRET_KEY lands`
      - 検査 TST-3849 `test/secret-key-migration.test.ts` `without the fallback, an old row throws — and a wrong fallback rethrows the primary failure`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-94 作業場に渡した鍵は、渡した命令だけが使い、作業場の中と処理の一覧に残らない**（上流）
    - PRM-162 命令に渡した鍵は、作業場の中にファイルとして残らず、処理の一覧と記録には伏せて出て、裏で動く処理を起こすときの設定には、今の回の環境変数を足さない（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-652 `test/exec-process-session.test.ts` `the env file is consumed at launch, leaving no turn secrets on the volume`
      - 検査 TST-653 `test/exec-process-session.test.ts` `listProcesses masks handle.env secrets that appear in the command itself`
      - 検査 TST-654 `test/exec-process-session.test.ts` `redactCommand strips secret-bearing flags`
      - 検査 TST-655 `test/background-exec-broker.test.ts` `start does not leak the foreground turn's env to a durable background job`
      - 検査 TST-656 `test/background-exec-broker.test.ts` `reattach keys on the whole whitespace-normalized command and never on a redacted secret`
      - 検査 TST-3411 `test/background-exec-broker.test.ts` `stored commands mask injected env values and redact secret arguments`
    - PRM-2067 命令が、渡された鍵を、そのままか base64 の形で出力したとき、AI が受け取る結果、回の途中に見せる経過、審査に回す文には、鍵の代わりに印が入る。base64 の形のときは、続いている base64 の文字の並びごと置き換わり、その外の文はそのまま残る。サーバーの番地を通る試験は無く、サンドボックスを置き換えて、回に渡す道具を呼ぶ試験で確かめている（上流）—— 変異 2 本、升 GRD-5
      - 検査 TST-4653 `test/execute-scratch.test.ts` `execute masks credential output before model delivery, screening, and transcript logging`
    - PRM-2068 命令の出力の伏せ字は、命令に渡した鍵はどの長さでも、命令の環境変数の値は、秘密でないと決めた設定を除き、8 文字から置き換える。8 文字からは、値の base64 も置き換え、途中で改行されていても、どの行も残さない。試験は、伏せ字の処理を直に呼ぶ（上流）—— 変異 4 本、升 GRD-5
      - 検査 TST-4654 `test/secret-masking.test.ts` `explicit secret fields are masked at any length, environment values only from eight characters`
      - 検査 TST-4655 `test/secret-masking.test.ts` `a token piped through echo and a line-wrapping base64 is masked on every line`
    - PRM-2069 伏せる値どうしが文の中で重なるとき、伏せ字は最後の値の終わりまでを置き換える。別の値の base64 を中に含む値は、そのままの形でも URL の形でも、まるごと置き換える。試験は、伏せ字の処理を直に呼ぶ（上流）—— 変異 2 本、升 GRD-5
      - 検査 TST-4656 `test/secret-masking.test.ts` `an encoded token inside a literal or URI-encoded credential cannot split its redaction`
      - 検査 TST-4657 `test/secret-masking.test.ts` `partially overlapping credentials are masked through the end of the last match`
    - PRM-2071 回の記録を memorable の記憶サービスに保存するとき、伏せる値は、道具への入力の中の並びや入れ子の中でも、欄の名でも、そのままの形でも base64 の形でも印に置き換わる。入力の残りは、改行のすぐ後に base64 が続く所でも、形が変わらない。試験では、サービスへの呼び出しは置き換えている（AMATE）—— 変異 3 本、升 GRD-5
      - 検査 TST-4659 `test/memorable-provider.test.ts`
      - 検査 TST-4660 `test/memorable-provider.test.ts` `a key in base64 after a line break leaves nested tool input whole and is not relayed`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-97 本人の鍵（話している人のログイン）は、共有の作業場と使い捨ての作業場では使えず、命令に渡す鍵は、命令が動くと決まるまで使った印が付かない**（上流）
    - PRM-169 本人の鍵を頼んだ命令は、共有の作業場でも使い捨ての作業場でも断られて鍵を取り出す前に止まり、本人の鍵を入れるためにその回だけ作る作業場でだけ動く（上流、retired）—— 変異 0 本、升 GRD-5
    - PRM-170 命令に渡す鍵は、命令の決まりを確かめて作業場を用意した後に取り出され、途中で取り消された命令と、同じ環境変数に違う値を入れる鍵どうしを頼んだ命令は動かず、頼んだ鍵に使った印も付かない（上流）—— 変異 1 本、升 GRD-5
      - 検査 TST-684 `test/execute-credential-preparation.test.ts` `credential resolution follows command policy and successful provisioning`
      - 検査 TST-685 `test/execute-credential-preparation.test.ts` `conflicting env credentials fail before grant consumption`
      - 検査 TST-686 `test/execute-credential-preparation.test.ts` `cancellation during resolution never commits a prepared grant`
    - PRM-171 一度だけ使える鍵は 1 つの命令に 1 つまでで、ほかの鍵が今も使えると確かめた後にだけ使い切り、ほかの鍵が使えないと分かれば使い切らずに残して命令を動かさず、取り消された鍵を頼む命令は断られる（上流）—— 変異 1 本、升 GRD-4・GRD-5
      - 検査 TST-687 `test/execute-credential-preparation.test.ts` `multiple single-use grants are rejected before any grant is committed`
      - 検査 TST-688 `test/execute-credential-preparation.test.ts` `single-use consumption follows all standing grant revalidation regardless of request order`
      - 検査 TST-689 `test/execute-credential-preparation.test.ts` `failed standing revalidation preserves the single-use grant and prevents execution`
      - 検査 TST-690 `test/execute-credential-preparation.test.ts` `newly available handles are resolved from the current catalog and revocation fails closed`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-100 ログインの鍵のファイルは、作業場の中身の写しと分けて置かれ、置き場を整えるときに消えない**（上流）
    - PRM-178 ログインの鍵のファイルは、サービスごとに分かれた一時の置き場に置かれてホームには置き場へのリンクだけが残り、ホームに前から在った鍵のファイルは消さずに隔離の場所へ退け、隔離の場所は作業場の中身の写しに入らず、隔離の場所がリンクで別の場所へ向けられていても鍵は隔離の外に出ない（上流）—— 変異 1 本、升 GRD-5
      - 検査 TST-713 `test/resident-paths.test.ts` `custom credential files use distinct ephemeral parent directories`
      - 検査 TST-714 `test/resident-paths.test.ts` `a stale file on $HOME itself is displaced, not deleted, and the box still comes up`
      - 検査 TST-715 `test/resident-paths.test.ts` `displaced credentials are quarantined out of $HOME's backup surface`
      - 検査 TST-716 `test/resident-paths.test.ts` `quarantined credentials are pruned from the backup archive, not just filtered after it`
      - 検査 TST-717 `test/resident-paths.test.ts` `a symlinked quarantine root cannot walk displaced credentials out of quarantine`
      - 検査 TST-718 `test/resident-paths.test.ts` `concurrent quarantine healing never moves the real quarantine onto the backup surface`
    - PRM-179 鍵の置き場を整える手順は、ホームと鍵のファイルを消す命令を含まず、同時に何度動いても互いが退けたファイルを壊さず、退けられなかったファイルも、同じ名前で前に退けたファイルも消さない（上流）—— 変異 8 本、升 GRD-5
      - 検査 TST-719 `test/resident-paths.test.ts` `prep never emits a command that could delete $HOME or a credential bundle`
      - 検査 TST-720 `test/resident-paths.test.ts` `prep contains no deletion that can reach $HOME outside the quarantine`
      - 検査 TST-721 `test/resident-paths.test.ts` `concurrent preps on one box both succeed and neither destroys the other's displaced state`
      - 検査 TST-722 `test/resident-paths.test.ts` `a quarantine squatter is never deleted when preserving it fails`
      - 検査 TST-723 `test/resident-paths.test.ts` `repeated displacement of the same path does not overwrite an earlier bundle`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-118 組織のモデルの鍵（管理者が登録したモデルの鍵）は、管理者だけが登録して消せ、暗号にして保存し、画面にも答えにも出ない**（上流）
    - PRM-213 組織のモデルの鍵を登録できるのは管理者だけで、登録した鍵は答えにも鍵の状態の一覧にも出ず、保存した記録には暗号にして残り、同じ記録を読むほかの台でも使え、提供元が断る鍵に替えようとすると前の鍵が残り、管理者が消すと、AMATE の設定に書いた鍵にも戻らない（上流）—— 変異 1 本、升 GRD-1・GRD-5・GRD-8
      - 検査 TST-861 `test/model-credential-route.test.ts` `admin model credentials are encrypted, write-only, live, and removable`
      - 検査 TST-862 `test/model-credential-route.test.ts` `a rejected rotation preserves the prior key and disabling suppresses environment fallback`
      - 検査 TST-863 `test/model-credential-route.test.ts` `admin model credentials survive a second app instance on the same durable store`
    - PRM-214 管理者が足す提供元（組織が自分で用意した、AI のモデルの口）の一覧を見られるのは管理者だけで、鍵は答えにも提供元の一覧にも出ずに暗号にして保存され、管理者が確かめずに登録すると明示したときを除き、提供元が断る鍵では登録できず、消すとその提供元のモデルは使えなくなる（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-864 `test/custom-provider-route.test.ts` `custom provider lifecycle: register, list, resolve, delete — admin only, no key leakage`
      - 検査 TST-865 `test/custom-provider-route.test.ts` `a rejected key blocks registration unless validate:false`
      - 検査 TST-866 `test/custom-providers.test.ts` `store round-trip: upsert encrypts the key, statuses never leak it, delete disables`
    - PRM-2057 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は組織の OpenAI の鍵を保存でき、答えにその鍵は出ない。管理者でない mallory は 403 forbidden、提供元が 401 を返す鍵は 400 invalid_api_key になり、はじめの鍵が使われ続ける（AMATE）—— 変異 3 本、升 GRD-5
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4643 `test/model-setting-entrances.test.ts` `an admin saves the company's model key from the web screen, and a non-admin or a refused key does not change it`
    - PRM-2058 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者が Anthropic の鍵を消すと、配備の設定に鍵があっても、組織の Anthropic の鍵は無くなり、管理者が保存した記録を消すと、配備の鍵に戻る。管理者でない mallory はどちらも 403 forbidden になり、使われる鍵は変わらない（AMATE）—— 変異 4 本、升 GRD-5
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4644 `test/model-setting-entrances.test.ts` `an admin turns the deployment's model key off and back on from the web screen, and a non-admin does neither`
    - PRM-2059 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、モデルの提供元を宛先と鍵を付けて足せ、答えにその鍵は出ない。管理者でない mallory や、動いている回の札を持つ管理者自身の AI が、その提供元を別の宛先と別の鍵に替えようとすると 403 forbidden になり、その宛先には何も送られず、はじめの宛先と鍵が残る（AMATE）—— 変異 3 本、升 GRD-5
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4645 `test/model-setting-entrances.test.ts` `an admin adds a model provider from the web screen, and a non-admin or the admin's agent cannot send it elsewhere`
    - PRM-2060 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者は、管理者が足したモデルの提供元を外せ、そのあとは提供元も鍵も使えない。管理者でない mallory は 403 forbidden になり、提供元は残る（AMATE）—— 変異 3 本、升 GRD-5
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4646 `test/model-setting-entrances.test.ts` `an admin removes an added model provider and its key from the web screen, and a non-admin does not`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-123 アプリは、見る人の AMATE のサインインを使えず、AMATE の画面の権限も持たない**（上流）
    - PRM-224 AMATE の画面と同じアドレスの下（/d/ の下）で開くアプリには、どの答えにも閉じた箱の決まり（sandbox: ブラウザが中身を AMATE の画面と切り離して動かす決まり）が付き、答えの中身の種類（content-type）を偽っても外れず、アプリは、見る人を AMATE からサインアウトさせられず、AMATE の画面をほかのサイトに埋め込めるようにもできない。アプリの住所の決まり（apps domain）があるときは、/d/ の下のページを開く操作は、手形（アプリの住所の頭に付く会社の名）のある会社では <手形>-<アプリの名>.<apps domain> の同じ道と問いへ 302 で移り、手形の無い会社では /d/ の下でそのまま開く（AMATE）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-905 `test/deploy-path-serving.test.ts` `/d/ path serving sandboxes proxied HTML so an app cannot act on the portal's origin`
      - 検査 TST-906 `test/deploy-path-serving.test.ts` `/d/ path serving sandboxes every response — content-type spoofing cannot dodge it`
      - 検査 TST-907 `test/deploy-path-serving.test.ts` `/d/ path serving strips clear-site-data so an app cannot log its viewers out of the portal`
      - 検査 TST-908 `plugins/portal/test/frame-policy.test.ts` `deployed app content never dictates the portal's frame policy, however it answers`
      - 検査 TST-2689 `test/deploy-path-serving.test.ts`
      - 検査 TST-2690 `test/deploy-path-serving.test.ts` `a company without an app handle keeps /d/ document navigations in place`
      - 検査 TST-2691 `test/deploy-path-serving.test.ts` `a /d/ document navigation upgrades to the app's subdomain once one is configured`
    - PRM-225 AMATE は、アプリに届く求めから、見る人の AMATE のサインインの印と、見る人が偽って付けた名前・署名・権限の印を外し、見る人の名前は、アプリごとに違う署名を付けて渡し、その署名はほかのアプリでは通らず、アプリは、AMATE のサインインの印と持ち主の印を、見る人のブラウザに置くことも書き換えることもできない（AMATE）—— 変異 1 本、升 GRD-5
      - 検査 TST-909 `plugins/portal/test/app-host-proxy.test.ts` `app proxy preserves uploads and app headers while stripping identity and hop headers`
      - 検査 TST-910 `test/deploy-subdomain-reach.test.ts` `subdomain ingress: the gateway vouches for the verified viewer with a per-deployment identity header`
      - 検査 TST-911 `test/deploy-proxy-headers.test.ts` `/d/ proxy forwards client cookies but scrubs the dpl_access gate token, and endpoint proxyHeaders still win`
      - 検査 TST-912 `test/deploy-app-shell.test.ts` `app shell: an app cannot plant the owner cookie on its visitors`
      - 検査 TST-1490 `test/deploy-app-shell.test.ts`
    - PRM-226 アプリをほかのサイトに埋め込めるのは、持ち主が名指した https のサイト（16 まで）だけで、すべてのサイト・http のサイト・道（パス）や口の番号（ポート）の付いたアドレス・番号だけのアドレス（IP アドレス）など、名指しより広く埋め込めるものは断られ、断られると何も公開されず、埋め込みを許していないアプリでは、埋め込み用のサインインの印は使われない（上流）—— 変異 1 本、升 GRD-1・GRD-5
      - 検査 TST-913 `test/embed-ancestors.test.ts` `embed ancestors: anything that could widen framing beyond a named origin is refused`
      - 検査 TST-914 `test/deploy-embed-ancestors.test.ts` `an invalid embed ancestor is refused before anything is published`
      - 検査 TST-915 `test/deploy-subdomain-reach.test.ts` `subdomain ingress: the SameSite=None twin is honoured only for framed requests to embeddable apps`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-124 公開したアプリが AMATE の預かる外部サービスの鍵を使えるのは、アプリが動いていて、公開した人が組織にいて、管理者がアプリに使うことを許している間だけ**（上流）
    - PRM-227 公開したアプリに渡す札（アプリが AMATE の預かる外部サービスの鍵を使うための、期限つきの印）は、アプリが動いている間だけ通り、アプリを止める・片づける・消すと断られ、公開した人と違う人の名前の札・ほかの用途の札・札の無い求めも断られ、公開した人が組織を離れたとき、札を出した会話に入れなくなったとき、管理者がその鍵を公開したアプリに使わせない設定にしたときも断られる（上流）—— 変異 2 本、升 GRD-4・GRD-5
      - 検査 TST-916 `test/app-token-gate.test.ts` `reaches upstream while the app is running and the credential is on for apps`
      - 検査 TST-917 `test/app-token-gate.test.ts` `is refused once the app is stopped, archived or gone, and for a token whose actor is not the publisher`
      - 検査 TST-918 `test/app-token-gate.test.ts` `is refused when an admin switches the credential off for published apps`
      - 検査 TST-919 `test/app-token-gate.test.ts` `is refused without a token, with the wrong audience, and after scope membership is revoked`
      - 検査 TST-920 `test/app-token-gate.test.ts` `is refused once the publisher is offboarded`

## 升 GRD-6 に移した要件

- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-30 起動と再起動**（AMATE）
    - PRM-25 ログイン時に AMATE は Postgres と Docker を待ち、固まった Docker に止められない（AMATE）—— 変異 2 本、升 GRD-6
      - 検査 TST-23 `deploy/layers/amate/test/boot-readiness.test.ts`
      - 検査 TST-75 `deploy/layers/amate/test/boot-readiness.test.ts` `a Docker that never answers cannot hold AMATE past the deadline`
    - PRM-1501 Linux の本番では、OpenAI と iPhone の知らせの鍵は、決まった秘密の置き場からだけ渡る。置き場に無ければ、周りに残った古い値も使わない。iPhone の鍵は、いっしょに使う 2 つの番号がそろったときだけ渡る（AMATE）—— 変異 2 本、升 GRD-6
      - 検査 TST-3674 `deploy/layers/amate/test/linux-launcher.test.ts`
      - 検査 TST-3675 `deploy/layers/amate/test/linux-launcher.test.ts` `the OpenAI key reaches core only from its credential file, and without one an inherited key is cleared`
      - 検査 TST-3676 `deploy/layers/amate/test/linux-launcher.test.ts` `without their credential files core reads no OpenAI or APNs value, even when the checkout's .env names them`
      - 検査 TST-3677 `deploy/layers/amate/test/linux-launcher.test.ts` `the APNs key reaches core only when both APNs ids are set, so a key file alone or a missing key never stops the boot`
    - PRM-1513 Linux の本番は、プログラムの置き場の持ち主の権限で動き、落ちたら自動で起き直る。止めた置き場は、機械を起こしても動かない。起こす命令は、動かし直してから、口が開くのを待つ（AMATE）—— 変異 3 本、升 GRD-6
      - 検査 TST-3674 `deploy/layers/amate/test/linux-launcher.test.ts`
      - 検査 TST-3717 `deploy/layers/amate/test/linux-launcher.test.ts` `on Linux install, down, running and install-front drive systemd units run by the tree's owner`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-39 受信箱の同期は、持ち主が元に届かないあいだ AI を起こさない**（AMATE）
    - PRM-64 受信箱の同期は、持ち主がその元のどれにも届かないときはエージェントを起こさず、その確認が失敗したときは動く（AMATE、retired）—— 変異 0 本、升 GRD-6
    - PRM-1302 受信箱の取り込みと判定の処理がつながった配備で、受信箱のループ（試した inbox:slack）の発火は、AI の回を起こさず、その処理を新しい会話を探す指定（discover true）で走らせ、silent と、処理の数を並べた note（試した `scanned 5, new 2, verdicts 3`）を返す（AMATE）—— 変異 3 本、升 GRD-6
      - 検査 TST-339 `test/loop-fire.test.ts`
      - 検査 TST-3364 `test/loop-fire.test.ts` `inbox fires run the fetch and verdict pass instead of an agent turn`
    - PRM-1303 受信箱の取り込みと判定の処理がつながった配備で、受信箱のループ（試した inbox:slack）の発火は、その処理が例外を投げると failed を返して続けての失敗を 1 と数え、次の発火で処理が通ると silent を返して続けての失敗を 0 に戻す（AMATE）—— 変異 2 本、升 GRD-6
      - 検査 TST-339 `test/loop-fire.test.ts`
      - 検査 TST-3365 `test/loop-fire.test.ts` `inbox pass exceptions count once and recover on a successful retry`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-54 運用の監視**（上流）
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-96 命令と裏で動く処理は、時間の上限と期限で止まり、しまった作業場はもう動かない**（上流）
    - PRM-166 命令に付ける時間の上限は、AI が長く頼んでも設定の最大まで縮められ、回を取り消す合図は、時間の上限とともに命令に渡る（上流）—— 変異 1 本、升 GRD-6
      - 検査 TST-672 `test/exec-timeout.test.ts` `an over-ceiling timeout_seconds is CLAMPED to the ceiling (G4: one session can't starve others)`
      - 検査 TST-673 `test/exec-timeout.test.ts` `no agent param → the configured default is used (and still clamped)`
      - 検査 TST-674 `test/exec-timeout.test.ts` `a misconfigured default ABOVE the ceiling is itself clamped (the ceiling is the hard cap)`
      - 検査 TST-675 `test/exec-timeout.test.ts` `the per-turn abort signal plumbs through execute() into sandbox.run (alongside timeoutMs)`
    - PRM-167 期限の過ぎた処理には止める合図を送り、応えなければ強く止め、それでも終わらない処理は止めたことにせず次の見回りでまた止め、見回りは同時に動く台のうち 1 台だけがする（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-676 `test/process-reaper.test.ts` `reaper flips expired sessions and calls kill for each`
      - 検査 TST-677 `test/process-reaper.test.ts` `a kill failure does not abort the sweep, leaves the record running, and is retried next sweep`
      - 検査 TST-678 `test/process-reaper.test.ts` `kill hook escalates TERM → KILL when the grace period passes without an exit`
      - 検査 TST-679 `test/process-reaper.test.ts` `a process that survives TERM+KILL is NOT marked reaped (zombie stays visible, kill retried)`
      - 検査 TST-680 `test/process-reaper.test.ts` `only the leader instance's interval sweep reaps (one replica kills, not all of them)`
    - PRM-168 alice のコンピューターが personal:alice の既定であるとき、それを退役させると既定についてのメッセージつきで断られる。既定を外した後は、コマンドが実行中でもコマンドを待たずに退役させ、バックエンドがそれを破棄する。その後は、そこでのコマンド実行は退役済みとして断られ、そのファイルの読み取り・バイトとしての読み取り・書き込み・バイトとしての書き込み、ディレクトリの一覧と削除、後始末、プロセスの開始・読み取り・書き込み・シグナル送出・一覧、書き出し、持ち込み、持ち出し、取り込み、状態と再起動も同じく断られ、startProcess、readProcess、writeStdin、signalProcess、exportFiles、stageIn、stageOut、importFiles はバックエンドに届かない。personal:alice の既定にすることも退役済みとして断られる。破棄に失敗したコンピューターは退役のままで、それを既定にしようとしても退役済みとして断られる（上流）—— 変異 2 本、升 GRD-1・GRD-6
      - 検査 TST-681 `test/sandbox-resources.test.ts` `retirement refuses the default, does not queue behind an in-flight command, and prevents future execution`
      - 検査 TST-682 `test/sandbox-resources.test.ts` `every handle operation rejects retirement before reaching a backend that could revive the machine`
      - 検査 TST-2020 `test/sandbox-resources.test.ts` `failed retirement stays unroutable and retries cleanup by backing scope after a core restart`
    - PRM-1856 いくつもの組織の、裏で動く処理が期限を過ぎたとき、見回りは、それぞれを、その処理の組織のために止め、止めた物に、その組織で、片づけた印を付ける（上流）—— 変異 3 本、升 GRD-6
      - 検査 TST-4361 `test/tenant-background-sweeps.test.ts` `the process reaper reaps each tenant's expired process under that tenant`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-114 AI の費用は、人ごとと組織全体に予算の上限を決められ、上限に届くと、その先の求めは AI に渡らない**（上流）
    - PRM-205 人ごとの予算の上限を決めると、決めた時間の枠の中で使った費用が上限に届いた人の求めは断られ、ほかの人の求めは断られず、時間の枠を過ぎた費用は数えず、上限を決めていないときは断らない（上流）—— 変異 1 本、升 GRD-6
      - 検査 TST-834 `test/budget.test.ts` `budget tracker accumulates per-principal and trips at the limit`
      - 検査 TST-835 `test/budget.test.ts` `caps are opt-in: an unconfigured tracker never refuses, a configured one does`
      - 検査 TST-836 `test/budget.test.ts` `a principal over budget is refused by the app`
    - PRM-206 組織全体の予算の上限を決めると、AMATE は、何人で使った費用も合わせて数え、合わせた費用が上限に届くと、まだ使っていない人の求めも断る（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-837 `test/budget.test.ts` `the org cap holds across principals`
    - PRM-207 使った費用は Postgres（AMATE が記録を保存するデータベース）に残り、AMATE は、同時に動くほかの台（同じ AMATE を動かすサーバの 1 つ 1 つ）で使った費用も合わせて数え、時間の枠を過ぎた費用は数えず、上限を決めていないときは断らない（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-838 `test/postgres-budget.test.ts` `pg budget: spend is shared across trackers (instances), trips at the limit, and expires out of the window`
      - 検査 TST-839 `test/postgres-budget.test.ts` `pg budget: caps are opt-in — unconfigured allows, configured refuses`
    - PRM-1877 組織が費用の上限に届いたかは、その組織が使った額で決まる。範囲の名が同じ別の組織の額を、本体が足し上げた直後でもそうなる（上流）—— 変異 1 本、升 GRD-6
      - 検査 TST-4388 `test/tenant-caches.test.ts` `spend totals are cached per tenant`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-115 1 人が決めた時間の中で AI に送れる求めの数には、上限がある**（上流、retired）
    - PRM-208 AMATE は、求めの数を人ごとに数え、上限に届いた人の求めを、数え始めてから決めた時間が過ぎるまで断り、ほかの人の求めは断らず、同時に動くほかの台に届いた求めも合わせて数える（上流、retired）—— 変異 0 本、升 GRD-6
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-137 AMATE は失敗を黙って消さず、失敗を、原因までたどれる形でログ（AMATE が動いた跡を書き出す文）に書き、ファイルの置き場の一時の失敗を「ファイルが無い」と読み替えず、書きかけのファイルを残さない**（上流）
    - PRM-259 AMATE が失敗を書き出す働きは、失敗を 1 つずつログに書き、ログには、もとの原因の文と、エラーに付いた番号と中身と、失敗した所までの道筋（スタック）が入り、知らせる失敗の印（エラーを外へ知らせたことを表す印）は、取り消した仕事と、受け付けを止めている間に断った仕事には付かず、見回りの回が失敗しても見回りは止まらず、その失敗は見回りの名前を付けてログに書かれる（上流）—— 変異 1 本、升 GRD-6
      - 検査 TST-1062 `test/errors.test.ts` `errMessage keeps the cause chain that fetch failures hide behind their generic message`
      - 検査 TST-1063 `test/errors.test.ts` `reportFailure logs every failure but marks only reportable ones as reported`
      - 検査 TST-1064 `test/errors.test.ts` `swallow logs the cause chain, structured error fields and stack instead of only the message`
      - 検査 TST-1065 `test/sweeper.test.ts` `createSweeper survives a throwing or rejecting fn`
      - 検査 TST-1066 `test/sweeper.test.ts` `createSweeper tags reported failures with its label`
    - PRM-260 受け渡しのファイルの置き場（AMATE の本体がファイルを一時に置く所。S3（Amazon のクラウドの AWS にある、ファイルの保管所）か、本体のディスク）は、大きさの上限を超えたファイルを書きかけのまま残さず、S3 に分けて送っている途中で上限を超えたときは送りかけの分を捨て、中身を確かめるための値（ハッシュ）が合わないときは書いたファイルを消し、送りかけの分を捨て損ねたときはログに残し、S3 の一時の失敗と、ディスクのファイルが無いこと以外の失敗を、ファイルが無いと読み替えない（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-1067 `test/blob-transfer.test.ts` `local-fs: a failed put (over cap) leaves no orphan blob file behind`
      - 検査 TST-1068 `test/blob-transfer.test.ts` `s3: open THROWS on a transient error (does NOT masquerade a 5xx/throttle as absent)`
      - 検査 TST-1069 `test/blob-transfer.test.ts` `local-fs: open THROWS on a non-ENOENT stat error (ENOTDIR), not a false 404`
      - 検査 TST-1070 `test/blob-transfer.test.ts` `s3: maxBytes tripped mid-multipart aborts the upload instead of stranding parts`
      - 検査 TST-1071 `test/blob-transfer.test.ts` `s3: a wrong expectedSha256 on a multipart body deletes the object it already wrote`
      - 検査 TST-1072 `test/blob-transfer.test.ts` `s3: a failed abort is reported, never silently swallowed (parts would bill forever)`
    - PRM-1798 もう送れないと断られた便は、二度と渡さず、同じ鍵で足し直しても戻らない。理由は残す。後で送れていたと分かれば、理由を外す（上流）—— 変異 3 本、升 GRD-6
      - 検査 TST-4277 `test/postgres-delivery-store.test.ts` `pg delivery store: a permanently refused row fails once and never revives`
    - PRM-1815 部屋の覚え書きを置き場から読めないとき、本人だけの会話の回は、本人の覚え書きで先へ進む。AI が自分から部屋の覚え書きを探したり読んだりしたときは、空の答えではなく失敗が返る（上流、retired）—— 変異 0 本、升 GRD-6
    - PRM-1841 1 回に許された時間より長く「動いている」のままの定期実行の記録は、どの組織の物も、失敗として閉じる（上流）—— 変異 2 本、升 GRD-6
      - 検査 TST-4344 `test/tenant-background-crons.test.ts` `fires each tenant's due cron under that tenant and sweeps and prunes fires across tenants`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-139 入れ替えの後の点検（入れ替えた版で、DB と各サービスと Slack と AI との会話が動くかを確かめる手順）と、準備の問い合わせ（AMATE の本体が求めを受けられるかを、外から尋ねる口）は、どこかが動いていないときに、動いていると答えない**（上流）
    - PRM-268 準備の問い合わせは、DB が問い合わせに答えるときは、受けられると答え、確かめる先が失敗すると、失敗の文を載せずに受けられないと答え、確かめる先が戻ると、前の答えを使わずに確かめ直して受けられると答え、確かめる先が止まったときと、DB とのつながりの手続きに相手が答えないときは、2 秒のうちに受けられないと答えて、確かめるのをやめ、作りかけのつながりを残さず、DB への SQL 文が止まったときと、つながりの束（DB へのつながりをまとめて貸す仕組み）を使い切ったときも、受けられないと答えてつながりを残さず、その間も、生きているかの問い合わせは DB に触れずにすぐ答える（上流）—— 変異 1 本、升 GRD-6
      - 検査 TST-1104 `test/readiness.test.ts` `readiness is public and ready`
      - 検査 TST-1105 `test/readiness.test.ts` `readiness detects dependency loss and recovery without changing liveness or leaking errors`
      - 検査 TST-1106 `test/readiness.test.ts` `a stalled dependency is aborted within the readiness deadline while liveness stays responsive`
      - 検査 TST-1107 `test/readiness.test.ts` `readiness bounds a blackholed Postgres handshake and cleans up the pending connection`
      - 検査 TST-1108 `test/readiness.test.ts` `a stalled Postgres query discards its client and the next readiness probe recovers`
      - 検査 TST-1109 `test/readiness.test.ts` `pool saturation fails readiness and a late acquired client is released before recovery`
    - PRM-1386 portal の GET /healthz はサインイン無しで 200 を返し、サインインのサーバーの /healthz も鍵無しで答える（AMATE）—— 変異 2 本、升 GRD-6
      - 検査 TST-1423 `plugins/portal/test/router.test.ts`
      - 検査 TST-3469 `plugins/portal/test/router.test.ts` `healthz is unauthenticated`
      - 検査 TST-3470 `plugins/auth/test/flow.test.ts` `discovery, JWKS, and health answer without credentials`
    - PRM-1543 入れ替えの後の会話の点検は、試しの会話をしまってから DB を確かめ、どの求めにも DB の操作にも時間の上限を付ける。DB に壊れた索引があれば失敗し、そのときも DB の接続を閉じる（上流、retired）—— 変異 0 本、升 GRD-6
    - PRM-1544 配備の道具が本物の会話で行う点検は、最後の返事が成功と言い、頼んだ番号と配備の番号が同じときだけ合格にする。その前に届く空白は受ける。つながりが切れたとき、返事が途中で切れたとき、断りの返事のときは、頼み直さずに失敗とする。最後の返事が成功と言わないときの失敗の文にはサーバの文を出さず、つながりが切れたときの失敗の文には Bearer の鍵を出さない（上流）—— 変異 2 本、升 GRD-6
      - 検査 TST-3851 `cli/test/live-session.test.ts` `live session accepts whitespace heartbeats before the final result`
      - 検査 TST-3852 `cli/test/live-session.test.ts` `live session requires an explicit final success bound to request and deployment`
      - 検査 TST-3853 `cli/test/live-session.test.ts` `live session never retries an ambiguous, truncated or refused response`

## 升 GRD-7 に移した要件

- **REQ-29 本番の運用**（AMATE、retired）
- 掛かる業務の節: REQ-44 定期実行ときっかけ
  - **REQ-68 定期実行は、決めた時に 1 度だけ動き、止めた・しまったものは動かない**（上流）
    - PRM-102 繰り返しの実行は、作った直後には動かず、間隔ごとに 1 度だけ動く。1 回きりの実行は 1 度動いたら二度と動かない（上流）—— 変異 2 本、升 GRD-4・GRD-7
      - 検査 TST-450 `test/cron-store.test.ts` `a recurring cron does NOT fire immediately — first fire is one interval out`
      - 検査 TST-451 `test/cron-store.test.ts` `a recurring cron fires once per interval after the last fire`
      - 検査 TST-452 `test/cron-store.test.ts` `a one-shot cron (no everyMs) fires once at firstFireAt and never again`
      - 検査 TST-453 `test/cron-scheduler.test.ts` `a one-shot cron is auto-disabled after it fires`
      - 検査 TST-4527 `test/cron-schedule-guardrails.test.ts` `allows a sub-day polling interval`
    - PRM-103 止めた・しまった定期実行は、時が来ても動かない。動いた記録の書き込みが、同時に止めた操作を消さない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-454 `test/cron-store.test.ts` `a disabled cron is never due`
      - 検査 TST-455 `test/cron-store.test.ts` `an archived cron is disabled and never due until re-enabled`
      - 検査 TST-456 `test/cron-store.test.ts` `markFired does not clobber a concurrent setEnabled(false) (field-level update)`
      - 検査 TST-459 `test/cron-store.test.ts` `claimSlot: refuses a stale slot, a disabled cron, and an archived cron`
    - PRM-104 同じ回を複数の作業者が取り合っても、動くのは 1 つだけ（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-457 `test/cron-store.test.ts` `claimSlot: exactly one claimant wins a slot; the claim advances the schedule`
      - 検査 TST-458 `test/cron-store.test.ts` `claimSlot: concurrent claimants on one slot still yield exactly one winner`
      - 検査 TST-459 `test/cron-store.test.ts` `claimSlot: refuses a stale slot, a disabled cron, and an archived cron`
      - 検査 TST-460 `test/cron-scheduler.test.ts` `only the leader instance fires due crons on tick (non-leader skips)`
      - 検査 TST-461 `test/cron-scheduler.test.ts` `a cron turn carries its fire key as the run idempotency key (atomic DB-level dedupe)`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-79 利用者の止めは、回（人が AI に頼んでから AI が答えるまで）を受け持つ側が替わっても、伝えるのに失敗しても消えず、必ず効く**（上流）
    - PRM-127 利用者の止めは、受け持ちを失った側が消さずに残し、受け持ちを取り直した側へ止めの合図として届き、回が終わるときにだけ消える（上流）—— 変異 5 本、升 GRD-7
      - 検査 TST-512 `test/run-signal-store.test.ts` `store: pending retains steers until acknowledged and leaves aborts for terminal drain`
      - 検査 TST-513 `test/run-signal-store.test.ts` `startSignalPoll: a user stop outlives a lease-losing poller, is honored by the reclaiming poller, and dies with the terminal drain`
      - 検査 TST-514 `test/run-signal-store.test.ts` `startSignalPoll: stop consumes nothing more — an undrained signal stays pending for the terminal drain`
    - PRM-128 止めの合図を届けるのに失敗しても止めは残って次に届け直され、添付の用意に失敗しても止めの合図は届く（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-515 `test/run-signal-store.test.ts` `startSignalPoll: a stop whose delivery throws is retried on the next drain instead of being lost`
      - 検査 TST-516 `test/run-signal-store.test.ts` `startSignalPoll: repeated stops in one drain collapse to one onAbort; the still-pending stop re-delivers on the next drain`
      - 検査 TST-517 `test/run-signal-store.test.ts` `failed attachment preparation does not block Stop`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-80 1 つの会話で同時に動く回は 1 つだけで、受け持ちの印の合わない側は回を動かせない**（上流）
    - PRM-129 1 つの会話で同時に取れる回は 1 つだけで、後から送った回は先に送った回を追い越さない（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-518 `test/run-store.test.ts` `claim is one-run-per-session and FIFO`
      - 検査 TST-519 `test/run-store.test.ts` `a targeted claim cannot overtake an earlier pending run`
      - 検査 TST-520 `test/run-store.test.ts` `same-instant submissions keep send order, and the claim takes the displayed head`
    - PRM-130 受け持ちの印が合わない側は、回を続けることも終えることも手放すこともできず、終わった回と続いている回は取り直されない（上流）—— 変異 6 本、升 GRD-7
      - 検査 TST-521 `test/run-store.test.ts` `lease fencing on heartbeat/complete`
      - 検査 TST-522 `test/run-store.test.ts` `releaseLease with a wrong/stale token is a no-op`
      - 検査 TST-523 `test/run-store.test.ts` `reaper does not requeue a run that completed after its lease expired`
      - 検査 TST-524 `test/run-store.test.ts` `reaper does not requeue a run whose lease was renewed mid-sweep`
      - 検査 TST-1169 `test/worker-reaper.test.ts` `a heartbeat landing between SELECT and retire leaves the run untouched`
    - PRM-1852 人が始めたのでも、人の回から引き継いだのでもない回（定期実行など）は、同じ組織の同じ会話で、人が 1 秒より長く回を待っているとき、止まって場所をゆずるよう頼まれる。働き手の席が空いている間は、別の組織で待っている人のためには頼まれず、会話の id が同じでもそうなる。もう 3 回ゆずった回は、頼まれない（上流）—— 変異 3 本、升 GRD-7
      - 検査 TST-4357 `test/tenant-background-runs.test.ts` `preemption checks each held run for waiting people under that run's own tenant`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-81 同じ頼みとやり直した回は、二度動かず、同じ投稿を二度出さない**（上流）
    - PRM-131 重複を見分ける番号が同じ頼みは 1 つの回にまとまり、違う番号の頼みは別の回になり、取り下げた頼みは同じ番号で送り直すと新しい回になり、断られた（refused）頼みは同じ番号で送り直しても元の回にまとまる（上流）—— 変異 4 本、升 GRD-7
      - 検査 TST-525 `test/run-store.test.ts` `enqueue dedups by dedup key`
      - 検査 TST-526 `test/run-store.test.ts` `a withdrawn run frees its dedup key`
      - 検査 TST-527 `test/run-store.test.ts` `a refused run keeps its dedup key`
    - PRM-132 やり直した回は、もう届けた投稿を出し直さず、まだ出していない投稿だけを出す（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-528 `test/turn-delivery-dedup.test.ts` `a retried turn does not re-post: the same position dedups against the delivered row`
      - 検査 TST-529 `test/turn-delivery-dedup.test.ts` `a resumed turn's NEW post after a completed one is delivered, not swallowed by the dedup`
      - 検査 TST-530 `test/turn-delivery-dedup.test.ts` `a retried automation fire (surface 'monitor') still seeds past its recorded post — the NEW post delivers`
      - 検査 TST-531 `test/turn-delivery-dedup.test.ts` `distinct posts in one turn each get their own key and all deliver`
    - PRM-1703 AMATE の部分どうしの求めで、時刻が数でない物は、送られた中身に対して署名が正しくても断る（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-4145 `test/source-auth.test.ts` `a non-numeric timestamp is rejected even when the signature matches the NaN canonical string`
    - PRM-1704 AMATE の部分どうしの署名つきの求めを、もう使われた物と照らすとき、本体は 1 度だけ受け入れ、2 度目は重なりとして断る。使われた物の記録を分け合う別の本体でも同じ（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4146 `test/source-auth.test.ts` `verify: accepts a fresh signed request once, rejects the replay as a duplicate`
      - 検査 TST-4147 `test/source-auth.test.ts` `a shared dedupe store closes the cross-instance replay window`
    - PRM-1705 AMATE の部分どうしの署名つきの求めは、その時刻が 5 分先まで（ちょうど 5 分を含む）なら受け入れ、その時刻から 5 分を過ぎると古いとして断る。もう使われた物と照らす所では、1 度使った求めが、その時刻からちょうど 5 分後にまた来ても、5 分先の時刻で署名した物が 9 分あまり後にまた来ても、重なりとして断る（上流）—— 変異 4 本、升 GRD-7
      - 検査 TST-4148 `test/source-auth.test.ts` `dedupe covers the FULL acceptance window: a future-stamped request can't be replayed late in its life`
      - 検査 TST-4149 `test/source-auth.test.ts` `a replay at the exact staleness boundary (|now - ts| == window) is still a duplicate`
    - PRM-1724 承認の古い頼みの片づけが 2 つ同時に同じ頼みに当たっても、答えは 1 回で、AI への知らせも 1 回だけ。答えの保存に失敗したときは、頼みは残り、答えは一部も残らず、回も増えず、ほかの古い頼みは片づき、次の片づけがその頼みを片づける。Slack からカードを消すのに失敗しても、片づけは止まらない（上流）—— 変異 5 本、升 GRD-7
      - 検査 TST-4179 `test/approval-bot-requester.test.ts` `expiry sweeps on a one-connection pool claim once, roll back a failed card and still expire the next`
    - PRM-1727 承認された道具の呼び出しから始まる回で、その呼び出しの id がもう会話に記録されているときは、その道具は二度は動かない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-4183 `test/approval-execute-on-click.test.ts` `an approved call whose call id is already recorded does not run again`
    - PRM-1735 終わった回に人の便が届くと、本体は、同じ会話に、便を送った人のものとして新しい回を 1 つ作る。便が決めていなければ、モデル・考える深さ・速いモード・時間帯は、終わった回のものを継ぐ。便を済みにするのに失敗しても、やり直しで 2 つめの回は増えない。その間に共有の会話に人が加わっていても同じ（上流）—— 変異 5 本、升 GRD-7
      - 検査 TST-4191 `test/session-human-replay.test.ts` `human child replay keeps one receipt across acknowledgement failure and a shared-chat roster change`
    - PRM-1840 1 分より前に始めてまだ終わっておらず、仕事が済んだ印も無く、いま手がけている所も無い定期実行の回は、その組織のために、前と同じ鍵でもう一度始めようとする。始める前の確かめはもう一度行うので、たとえば定期実行が止められていれば動かさない。ループの回、元の定期実行が消された回、失敗として閉じるほど古い回は別（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4346 `test/tenant-background-crons.test.ts` `re-drives each tenant's handed-off fires under that tenant`
    - PRM-1851 回の受け持ちの期限が切れていて、まだやり直してよい回なら、本体は、その回を、その回の組織の待っている回に戻す。別の組織の、受け持ちがまだ続いている回は、会話の id が同じでもそのままになる（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4356 `test/tenant-background-runs.test.ts` `the reaper requeues one tenant's expired lease under that tenant and leaves the other's run alone`
- 掛かる業務の節: REQ-45 受信箱（届いた仕事を AI が片付ける）
  - **REQ-83 ループは 1 つの項目に 1 度だけ取り組み、1 つの出力を 1 度だけ送り出し、受け持ちを失った側は項目も出力も仕上げられない**（上流）
    - PRM-136 ループは、同じ元の項目を何度取り込んでも仕事を 1 つにまとめ、二度取り組まない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-543 `test/loop-store.test.ts` `re-enqueueing the same source key never doubles the work`
      - 検査 TST-544 `test/loop-store.test.ts` `the same source key in two different loops is two items`
      - 検査 TST-545 `test/loop-runner.test.ts` `firing twice over the same source never works the item twice`
    - PRM-137 1 つの項目を取れるのは 1 つの側だけで、受け持ちを取り直された古い側は、項目を仕上げることも出力を送り出すこともできない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-546 `test/loop-store.test.ts` `two racing claims on one queued item yield exactly one winner`
      - 検査 TST-547 `test/loop-store.test.ts` `a stale item claim cannot mark ready after the lease is reclaimed`
      - 検査 TST-548 `test/loop-runner.test.ts` `a reclaimed stale claim cannot promote or auto-ship its outputs`
      - 検査 TST-549 `test/loop-runner.test.ts` `an attempt is fenced on the item before its outputs become ready`
    - PRM-138 1 つの出力を送り出せるのは 1 つの側だけで、人が決めた出力の決めは覆らず、受け持ちを取り直された古い側は送り出しを終えられない（上流）—— 変異 2 本、升 GRD-1・GRD-7
      - 検査 TST-550 `test/loop-output-store.test.ts` `an output is decided once — a second decision cannot flip it`
      - 検査 TST-551 `test/loop-output-store.test.ts` `two racing ship claims on one output yield exactly one winner`
      - 検査 TST-552 `test/loop-output-store.test.ts` `a stale shipping claim cannot complete after the lease is reclaimed`
      - 検査 TST-553 `test/loop-output-store.test.ts` `capturing the same artifact twice in one attempt is idempotent`
- 掛かる業務の節: REQ-48 記憶と検索
  - **REQ-90 記憶を消す・書き換える・履歴の古い版に戻すと、そのとおりに残り、消した事柄も後から付けた制限も戻らない**（上流）
    - PRM-153 記憶のノートを空にすると中身は消え、文字列でない中身を送られても、空と読み替えて消すことはしない（上流、retired）—— 変異 0 本、升 GRD-7
    - PRM-154 同じ時点のノートを読んだ 2 つの書き手が書き直そうとしても、書けるのは 1 つだけで、会話から事柄を覚えて書き足すときも、手で書いた文と前に覚えた事柄を消さない（上流、retired）—— 変異 0 本、升 GRD-7
    - PRM-155 記憶を履歴の古い版に戻しても、後から付けた制限は外れない（上流、retired）—— 変異 0 本、升 GRD-7
    - PRM-1304 記憶のノートの事実の書き換えと消去は、ノートに無い id（試した #77・78・999999）が混じると MemoryFactsMissing で断ってノートを変えず、書き換えの断りには無い id だけを名指す（AMATE）—— 変異 4 本、升 GRD-7
      - 検査 TST-3366 `test/memory.test.ts` `memory: edit and delete are all-or-nothing and name the bad ids`
      - 検査 TST-3367 `test/postgres-memory-service.test.ts` `pg memory: add, edit and delete by id; a bad id rolls back the whole call`
      - 検査 TST-3377 `test/postgres-memory-service.test.ts`
    - PRM-1305 Postgres の記憶のノートで、事実を書き換えると、書き換えの文に別の日付（試した 1 つ）を書いても取り込んだ日付を保ち、消した事実は作り直した記憶のサービスの読み出しに出さず、消した行は消した印（deleted_at）を付けて残す（AMATE）—— 変異 3 本、升 GRD-7
      - 検査 TST-3367 `test/postgres-memory-service.test.ts` `pg memory: add, edit and delete by id; a bad id rolls back the whole call`
      - 検査 TST-3377 `test/postgres-memory-service.test.ts`
    - PRM-1927 AI は、自分が書けるノートにあって自分が読める覚え書きを、id を示して書き換えることも消すこともできる。書き換えの求めの中にノートに無い id が 1 つでもあれば、「見つからない」と答えてその id を示し、同じ求めのほかの覚え書きも元のまま残る（上流）—— 変異 5 本、升 GRD-7
      - 検査 TST-4466 `test/memory-agent-routes.test.ts` `edits and deletes facts by id; an unknown id changes nothing`
    - PRM-1948 本人だけの会話で、本人が自分につないだ外の記憶サービスの事柄をいくつか忘れるよう本体に頼むと、本体は 1 つずつ、本人の名でサービスに頼む。サービスがまだ忘れ終えていない事柄は、終わった物と分けて「途中」と示される（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4494 `test/gbrain-memory-provider.test.ts` `a registry gbrain brain forgets a member's fact with the contract's forget_fact, and an unfinished one is pending`
    - PRM-1957 本体が覚え書きを意味で探して思い出すとき、1 度思い出された覚え書きも、消された後は思い出されない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-4502 `test/semantic-memory.test.ts` `empty/deleted notebooks and other scopes cannot return cached facts`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-98 使っていない作業場は止まって費用が止まり、止めても作業場の中身は次に使うときに戻る**（上流）
    - PRM-172 使っていない作業場は、作業場の種類ごとの待ち時間が全体の待ち時間より短ければ、種類ごとの待ち時間で止まり、止める前に中身の写し（バックアップ）を取り、写しの期限が近ければ延ばし、次に使うと中身が戻る（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-693 `test/modal-sandbox.test.ts` `native checkpoint references survive deep-idle reaping`
      - 検査 TST-694 `test/modal-sandbox.test.ts` `a near-expiry checkpoint of a reaped scope is renewed before Modal deletes it`
      - 検査 TST-695 `test/aws-sandbox.test.ts` `reapDeepIdle terminates a parked body but keeps its durable S3 state`
    - PRM-173 最近使った作業場と、裏で処理が動いている作業場は止めず、もう無い作業場の写しは残す（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-696 `test/modal-sandbox.test.ts` `reapDeepIdle leaves recently active scopes alone and keeps the checkpoint of an already-gone box`
      - 検査 TST-697 `test/modal-sandbox.test.ts` `reapDeepIdle spares a box running a detached background job`
      - 検査 TST-698 `test/modal-sandbox.test.ts` `maintenance checkpoints an idle scope with a live background job without reaping it`
    - PRM-174 AMATE の記録に無い作業場は、見つけてから猶予を置いて止められ、使い捨ての作業場と、別に動かしている AMATE の作業場は止めない（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-699 `test/modal-sandbox.test.ts` `untracked scope sandboxes are terminated after a grace period while scratch and other deployments are kept`
    - PRM-557 偽の microVM と偽の S3 を使う AWS の sandbox で、notes/todo.txt を書いた後に個人の範囲のハンドルを破棄すると、偽の S3 に 1 つのオブジェクトが残り、その本体が殺された後の次の provision は、コールドスタートでない 2 つ目の本体を起こして、notes/todo.txt から buy milk を読み戻す（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1966 `test/aws-sandbox.test.ts` `durable $HOME: state survives the body dying via the S3 snapshot`
    - PRM-558 偽の microVM を使う AWS の sandbox で、個人の範囲のハンドルの破棄は本体を SUSPENDED のままにし、次の provision は同じ本体を答え、コールドスタートでなく、2 度目の起動なしで再び RUNNING にし、一時的なハンドルの破棄は本体を TERMINATED にして、偽の S3 にオブジェクトを残さない（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1967 `test/aws-sandbox.test.ts` `between turns the body is suspended and the next turn resumes it warm (no relaunch)`
      - 検査 TST-1968 `test/aws-sandbox.test.ts` `a scratch box is a fresh, ephemeral body terminated on teardown`
    - PRM-622 aws の sandbox バックエンドで、両方のアイドル停止の設定が 0 のとき、バックグラウンドの作業を始めると、1 秒以内に 0 と 0 を渡して sandbox の保守を呼ぶ（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-2060 `test/sandbox-maintenance-wiring.test.ts` `sandbox maintenance runs when both idle stopping settings are disabled`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-99 消した作業場は、作業場の実体（作業場を動かす箱や機械）と中身の写しまで消え、ほかの作業場は消えない**（上流）
    - PRM-175 作業場を消すときは、作業場を起こさずに作業場の実体を見つけて消し、実体がもう無ければそのまま済ませ、消し損ねたときは失敗を返して記録を残し、次にまた消せる（上流）—— 変異 2 本、升 GRD-1・GRD-6・GRD-7
      - 検査 TST-700 `test/sandbox-destroy-scope.test.ts` `Local scope deletion removes deterministic resources without provisioning, tolerates absence and propagates failures`
      - 検査 TST-701 `test/sandbox-destroy-scope.test.ts` `Sprites scope deletion sends only DELETE, retries provider errors, and accepts missing bodies`
      - 検査 TST-702 `test/sandbox-destroy-scope.test.ts` `Local deletion retries remaining disk cleanup after partial failure without creating a container`
      - 検査 TST-703 `test/modal-sandbox.test.ts` `destroyScope deletes expired native state without provisioning and retains metadata on failure`
      - 検査 TST-704 `test/e2b-sandbox.test.ts` `destroyScope deletes paused native state without resuming and retains metadata on failure`
      - 検査 TST-705 `test/superserve-sandbox.test.ts` `destroyScope surfaces a failed listing instead of forgetting the scope`
    - PRM-176 1 つの持ち主の作業場を消しても、別の持ち主の作業場とその写しは残り、持ち主を付けずに作った作業場の記録は、ほかの作業場を 2 度続けて消しても変わらず、古い作業場を片づけても、同じ持ち主のために作り直した作業場は残る（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-706 `test/aws-sandbox.test.ts` `scope retirement terminates its body and removes only its snapshot, including after restart`
      - 検査 TST-707 `test/modal-sandbox.test.ts` `repeated destroy teardown never targets an unrelated default scope`
      - 検査 TST-708 `test/e2b-sandbox.test.ts` `repeated destroy teardown never targets an unrelated default scope`
      - 検査 TST-709 `test/aws-sandbox.test.ts` `destructive teardown of a stale AWS handle preserves a replacement scope`
    - PRM-177 持ち主の作業場を消すと、同時に動く別の台が作った同じ持ち主の作業場も見つけて消し、次に使うと前の作業場を使い続けずに新しい作業場で始まる（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-710 `test/superserve-sandbox.test.ts` `destroyScope also removes sandboxes only findable by metadata`
      - 検査 TST-711 `test/modal-sandbox.test.ts` `destroyScope clears a live Modal session cache after deleting its stored machine`
      - 検査 TST-712 `test/e2b-sandbox.test.ts` `destroyScope clears a live E2B session cache after deleting its stored machine`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-102 Slack から届く合図（投稿やボタンを押したことの知らせ）は、Slack の署名と時刻が合うものだけが AI を動かし、同じ投稿の合図は AI を 1 度だけ動かす**（上流）
    - PRM-181 署名が無いか合わない Slack の合図と、送った時刻が今から 5 分より前か後の合図は、AMATE が中身を読む前に断られ、AI は動かない（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-729 `test/slack-http-events.test.ts` `rejects an unsigned/tampered POST with 401 without invoking the app`
    - PRM-182 同じ投稿の合図は、Slack が合図に別の番号を付けて送り直しても AI を 1 度だけ動かし、AMATE が受け取ったと記録できなかった合図だけは、Slack に送り直させて AI を動かし直す（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-730 `test/slack-http-events.test.ts` `gated message envelope: 200 is held until the handler persists`
      - 検査 TST-731 `test/slack-http-events.test.ts` `handler failure before persistence answers 503 so the sender redelivers`
      - 検査 TST-732 `test/slack-message-gating.test.ts` `createDeduper drops a repeated event_id once seen (scenario 28)`
      - 検査 TST-733 `test/slack-message-gating.test.ts` `createDeduper.forget re-admits a failed event so a withheld-ack redelivery reprocesses`
      - 検査 TST-734 `test/slack-message-gating.test.ts` `dedupedRun (the dispatch flow): handler failure un-marks the key so a same-process redelivery reprocesses`
      - 検査 TST-735 `test/slack-message-gating.test.ts` `dedupeKey keys on the stable channel:ts identity, not the delivery envelope`
      - 検査 TST-736 `test/slack-message-gating.test.ts` `createDeduper suppresses a redelivery of the same message with a different envelope (incident regression)`
    - PRM-1065 tenants[0] と tenants[1] の設定がそれぞれ slackBridgeToken TOKENS[0] と TOKENS[1] を持つとき、組織の slackBridgeToken は次のように扱われる。 入れ込み: TOKENS[0] での install(0) と TOKENS[1] での install(1) は 202 で受けられ、TEAMS[0] と TEAMS[1] をそれぞれ tenants[0] と tenants[1] に結ぶ。"unknown-bridge-token" は 401 になる。TOKENS[1] で installId を "steal"、installedAt を 2000 に替えた install(0) を送ると 409 になり、TEAMS[0] は tenants[0] のまま残る。 出来事: 各 token が自分の install に送る出来事は 200 で、その組織の受け手に届く。token と install を入れ違えると 409 になり、その 1 件目（TOKENS[1] と install-0）は teamId が TEAMS[0]、tenant が tenants[1]、resolvedTenant が tenants[0] で "[slack-installation] installation_mismatch" を記録する。"unknown-bridge-token" は 401 になる。入れ違えた 2 件と "unknown-bridge-token" の 1 件は、どの受け手にも届かない。 setupStatus: 各組織は "Bearer " に自分の token を付けて Slack のサービスを呼ぶ。（上流）—— 変異 9 本、升 GRD-7
      - 検査 TST-2888 `test/slack-managed-tenants.test.ts` `binds each installation handoff to the tenant named by its own bridge token`
      - 検査 TST-2889 `test/slack-managed-tenants.test.ts` `refuses to let one tenant's token claim another tenant's workspace`
      - 検査 TST-2890 `test/slack-managed-tenants.test.ts` `delivers each tenant's events only to that tenant's own listener`
      - 検査 TST-2891 `test/slack-managed-tenants.test.ts` `calls the Slack service with the bound tenant's own bridge token`
    - PRM-2036 あるペルソナの Slack のアプリの番地では、そのアプリの署名の秘密で署名した出来事は 200 になり、そのアプリに届く。別のペルソナの署名の秘密の物と、正しい秘密で 301 秒前に署名した物は 401 invalid_signature になり、アプリに届かない（AMATE）—— 変異 3 本、升 GRD-7
      - 検査 TST-4611 `test/outside-entrances.test.ts`
      - 検査 TST-4620 `test/outside-entrances.test.ts` `a persona's Slack address passes on only events signed with that app's own signing secret`
- 掛かる業務の節: REQ-49 Slack で使う
  - **REQ-105 AI の投稿は、送り直したときも AMATE を入れ替えた後も、1 度だけ出る**（上流）
    - PRM-188 送る列に同じ投稿を 2 度積んでも 1 つにまとまり、一時の失敗で送れなかった投稿は捨てずに送り直し、送れない投稿も期限までは消さない（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-758 `test/delivery-store.test.ts` `memory delivery store: idempotent enqueue, pending-by-type, ack, get`
      - 検査 TST-764 `test/slack-delivery-outcomes.test.ts` `a transient post error is retried, never dropped`
      - 検査 TST-765 `test/slack-delivery-outcomes.test.ts` `a permanently failing post reports an undeliverable event but the row survives for the TTL`
    - PRM-189 AMATE を入れ替えた後に送り直すときは、Slack にもう出ている返事と作業中の表示を、投稿に付けた目印で見つけて書き換え、返事をもう 1 つ出さず、添えたファイルも出し直さず、返事が空なら作業中の表示を消す（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-766 `test/slack-delivery-outcomes.test.ts` `a redeployed poller finds a finalized-in-place reply by its marker and re-posts nothing`
      - 検査 TST-767 `test/slack-delivery-outcomes.test.ts` `an in-place recovery of a marked task-list reply does not replay attachments`
      - 検査 TST-768 `test/slack-delivery-recovery.test.ts` `a recovered run reply adopts the status placeholder it finds by metadata instead of posting beside it`
      - 検査 TST-769 `test/slack-delivery-recovery.test.ts` `a recovered empty run reply deletes the orphaned placeholder it finds by metadata`
    - PRM-1792 鍵を送り済みと記すと、送る列にあるその鍵の便が送り済みになる。その鍵の便がまだ無ければ、後から足す便は送り済みとして扱い、送るのを待たせない。1 度にまとめて足した便の中に同じ鍵が 2 つあれば、先の便を採る（上流）—— 変異 3 本、升 GRD-7
      - 検査 TST-4271 `test/postgres-delivery-store.test.ts` `pg delivery store: idempotent enqueue, pending-by-type, ack, get`
    - PRM-1794 同じ宛先へ同じ 1000 分の 1 秒に足された便は、足した順に取り出して送る。送るのをあきらめた後でまた足された便は、足し直したときの順番に入る（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4273 `test/postgres-delivery-store.test.ts` `pg delivery store: one target's same-millisecond rows are claimed in creation order`
    - PRM-1796 送り手が、1 つの種類の宛先へ送る、待っている便を送る列から全部受け持つとき、決めた時間より長く待った便は、宛先の種類を問わず、あきらめて渡さず、その時刻を残す。Web の会話へ写す Slack の返事だけは別。列を見るだけでは何もあきらめない。送り手が受け持っている間の便もあきらめない。あきらめた便が後で送れていたと分かれば、送り済みになる（上流）—— 変異 4 本、升 GRD-7
      - 検査 TST-4275 `test/postgres-delivery-store.test.ts` `pg delivery store: undelivered rows expire after the TTL instead of clogging the queue`
    - PRM-1797 長く待ちすぎてあきらめた便は、同じ鍵でまた足せる。そのときは新しい宛先になり、すぐに取り出せる。送り済みの便の鍵は、送り済みのまま。同じ鍵の便がいくつか同時に足されても、待つのは 1 つだけ（上流）—— 変異 4 本、升 GRD-7
      - 検査 TST-4276 `test/postgres-delivery-store.test.ts` `pg delivery store: once-ever keys revive after a TTL drop instead of deadlocking`
    - PRM-1853 いくつもの組織の便が、Slack のほかのチャット（Teams や Discord など）へ出るのを待っているとき、本体は、それぞれの便を、その便の組織のために送り、受け取られたら、その組織の便に送り済みの印を付ける。宛先の会話の名前が同じでもそうする（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4358 `test/tenant-background-sweeps.test.ts` `the webhook relay claims each tenant's conversation head and sends and acks it under that tenant`
    - PRM-1854 Slack のほかのチャットへの送り手が次に送る便を受け持つとき、決めた時間より長く待った便は、宛先がどこでも、どの組織の物も、あきらめて渡さない。Web の会話へ写す Slack の返事と、送り手が受け持っている間の便は別（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4359 `test/tenant-background-sweeps.test.ts` `overaged deliveries are expired across tenants and never handed out`
- 掛かる業務の節: REQ-51 サインインと利用者
  - **REQ-108 メールで届くサインインのリンクは、許した人にだけ届き、1 度だけ、期限の内だけ使える**（上流）
    - PRM-193 サインインのリンクと、リンクを開いた後に AMATE の画面が受け取る引き換えの番号（サインインを終えるのに使う番号）は 1 度だけ使え、使い回したもの・期限の切れたものは断られ、書き換えた引き換えの番号も断られ、リンクは AMATE の 2 つの台にまたがっても 2 度は使えず、リンクを使ったと記録できないときは、AMATE はサインインを止める（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-782 `plugins/auth/test/flow.test.ts` `a replayed magic link is refused`
      - 検査 TST-783 `plugins/auth/test/flow.test.ts` `a replayed authorization code is refused`
      - 検査 TST-784 `plugins/auth/test/flow.test.ts` `an expired magic link is refused`
      - 検査 TST-785 `plugins/auth/test/flow.test.ts` `an expired authorization code is refused`
      - 検査 TST-786 `plugins/auth/test/flow.test.ts` `a tampered authorization code does not open`
      - 検査 TST-787 `plugins/auth/test/flow.test.ts` `the broker fails closed when core cannot record a single-use claim`
      - 検査 TST-788 `plugins/auth/test/flow.test.ts` `the sign-in link is single-use across broker instances that share the claim store`
    - PRM-194 サインインのリンクは、サインインを許すメールの一覧に書いたメールの人・一覧に書いたドメインのメールの人・招待した人にだけ送られ、ほかの人には送られず、リンクを送ったと伝える画面は、許した人にもほかの人にも同じに見える（上流）—— 変異 1 本、升 GRD-6・GRD-7・GRD-9
      - 検査 TST-789 `plugins/auth/test/flow.test.ts` `an address outside the allowlist is never emailed and never redeemed`
      - 検査 TST-790 `plugins/auth/test/flow.test.ts` `an invited external address signs in through core's answer and an uninvited one does not`
      - 検査 TST-791 `plugins/auth/test/flow.test.ts` `the confirmation page is identical for permitted and unknown addresses`
      - 検査 TST-792 `plugins/auth/test/flow.test.ts` `an email domain allowlist admits the domain and nothing else`
    - PRM-542 POST /v1/auth/broker/claim は、署名のない呼び出しに 401 を返し、link:abc の 2 度目の claim は claimed null を返し、同じ 3 つの枠の 4 回の claim は、枠を順に返してから claimed null を返す（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1945 `test/auth-broker-claim.test.ts` `the claim route refuses unsigned callers`
      - 検査 TST-1946 `test/auth-broker-claim.test.ts` `the broker claim route hands out each id exactly once`
      - 検査 TST-1947 `test/auth-broker-claim.test.ts` `a batch claims the first free slot and reports exhaustion`
- 掛かる業務の節: REQ-22 アプリの共有と公開（作ったアプリを動かして、アドレスで開けるようにすること）
  - **REQ-125 片づけたアプリは、持ち主も共有された人も開けず、戻すときは、アプリの今の版を当て直した後にだけ開けるようになる**（上流）
    - PRM-228 片づけたアプリを戻すと、AMATE はアプリの今の版を当て直してから動いている状態にし、当て直せないと、片づけたまま、持ち主にも開けない状態に残り、同時に戻しても、続けて戻し直しても、動いている状態のまま変わらない（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-921 `test/deploy-restore.test.ts` `restore reapplies the archived current version before marking it running`
      - 検査 TST-922 `test/deploy-restore.test.ts` `a failed restore leaves the app archived and unreachable`
      - 検査 TST-923 `test/deploy-restore.test.ts` `restore is idempotent for retries and concurrent callers`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-134 AMATE の本体（人や AI の求めを受けて、設定と記録を読み書きするサーバ）は、仕事を受け付けるのを止めると、新しい仕事を断り、受け付けた仕事と、走っている見回り（決まった間隔で動く、後片づけや、状態を確かめる仕事）が終わるまで待ち、また受け付けるようにすると、新しい仕事を受け付ける。この働きは、版の入れ替えで古い版を止めるときに使う**（上流）
    - PRM-252 AMATE の本体が仕事を受け付けるのを止めた後は、新しい仕事は断られ、受け付けた仕事は最後まで走り、受け付けた仕事の中から始めた仕事も走って、その終わりも待たれ、受け付けた仕事が終わった後に遅れて始めようとした仕事は断られ、また受け付けるようにすると新しい仕事が走り、失敗した仕事も終わった仕事と数えるので、仕事の終わりを待つ所はいつまでも待たない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1030 `test/admitted-work.test.ts` `pause fences new work while accepted work drains, then rollback resumes`
      - 検査 TST-1031 `test/admitted-work.test.ts` `already admitted callbacks can start nested work after pause without leaking admission`
      - 検査 TST-1032 `test/admitted-work.test.ts` `detached async contexts lose admission when their accepting callback finishes`
      - 検査 TST-1033 `test/admitted-work.test.ts` `failed work does not strand drained`
    - PRM-253 見回りは、始める合図を 2 度受けても 1 つしか動かず、止めた後は動かず、止めるときは、走っている回が、失敗した回も含めて全部終わるまで止まったと答えず、その間に始める合図を受けても始めない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1034 `test/sweeper.test.ts` `createSweeper ticks fn on the interval until stopped`
      - 検査 TST-1035 `test/sweeper.test.ts` `createSweeper start is idempotent (no double interval)`
      - 検査 TST-1036 `test/sweeper.test.ts` `stop waits for all admitted sweeps and fences a restart until they settle`
      - 検査 TST-1037 `test/sweeper.test.ts` `stop drains overlapping callbacks including failed work before acknowledging`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-135 1 度だけするはずの仕事は、同じ仕事を重ねて頼まれても、AMATE の本体を起こし直しても 1 度だけ動き、同時に動く AMATE の台のうち 1 台だけがする仕事と、同時にしてはいけない仕事は重ならない**（上流）
    - PRM-254 1 度だけする仕事は、同じ仕事の名前で 2 度目に頼まれると動かず、失敗した仕事は済んだと記録されずにもう 1 度でき、済んだ記録は保存先に残って、AMATE の本体を起こし直しても 2 度目を動かさず、済んだ記録を残すと決めた期間を過ぎた記録は、消す前でも 2 度目を止めず、その後は保存先からも消える（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1038 `test/idempotency-store.test.ts` `once runs fn the first time and skips on replay`
      - 検査 TST-1039 `test/idempotency-store.test.ts` `a failed fn stays retryable (not committed)`
      - 検査 TST-1040 `test/idempotency-store.test.ts` `durable backing: a committed key survives a restart (new store over the same map)`
      - 検査 TST-1041 `test/idempotency-store.test.ts` `retention: records older than retentionMs are pruned from memory and the backing`
      - 検査 TST-1042 `test/idempotency-store.test.ts` `retention: an expired record stops deduping even before the sweep runs`
    - PRM-255 見回りの番（同時に動く台のうち 1 台だけが見回りをするための、持ち回りの権利）は、1 台が見回りをしている間、ほかの台の見回りにも同じ台の 2 つ目の見回りにも渡らず、その見回りは飛ばされ、番は見回りの種類ごとに別にあり、見回りが失敗しても番は手放されて失敗は伝わり、番を持つ台と DB とのつながりが切れると、ほかの台がすぐに番を取れ、番を持っていた台には番を失ったと伝わり、その台もまた番を取れる（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1043 `test/leader-lease.test.ts` `pg lease: while the leader's fn is running, a SECOND instance on the same key is skipped`
      - 検査 TST-1044 `test/leader-lease.test.ts` `pg lease: a second in-process hold on the same instance's held key is skipped (no reentrant win)`
      - 検査 TST-1045 `test/leader-lease.test.ts` `pg lease: a separate key is independent (each loop has its own leader gate)`
      - 検査 TST-1046 `test/leader-lease.test.ts` `pg lease: fn throwing still releases the lock (and the error propagates)`
      - 検査 TST-1047 `test/leader-lease.test.ts` `pg lease: a dead holder's lock auto-releases with its connection (no TTL wait), and the holder recovers`
    - PRM-256 同時にしてはいけない仕事の錠（台をまたいで、同じ名前の仕事を 1 つずつ動かすための決まり）は、同じ名前の仕事を重ねずに、1 つが終わってから次を始め、名前の違う仕事は同時に動かし、仕事が失敗しても錠を外し、決めた待ち時間を過ぎても錠が取れないときは、どの仕事の錠かを名指した失敗を返す（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1048 `test/advisory-lock.test.ts` `pg mutex: the SAME key serializes — the two fns never overlap (one finishes before the other starts)`
      - 検査 TST-1049 `test/advisory-lock.test.ts` `pg mutex: DIFFERENT keys run concurrently (independent locks)`
      - 検査 TST-1050 `test/advisory-lock.test.ts` `pg mutex: the lock is released after fn THROWS (the next acquire succeeds)`
      - 検査 TST-1051 `test/advisory-lock.test.ts` `pg mutex: waiting beyond timeoutMs throws a clear error`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-136 DB の移行は、同時に何台が起きても 1 度だけ当たり、途中で失敗した移行は済んだと記録しない**（上流）
    - PRM-257 同時に 2 台が同じ移行を当てても移行は 1 度だけ当たり、途中で失敗した移行は、当てる前の形に戻して済んだと記録せず、索引（表を速く引くための目次）を、表への書き込みを止めずに作る移行では、作り損ねた索引を済んだと記録せずに、次に当てると作り直し、すでにある索引はそのまま使い、そうして作る索引と、ほかの SQL 文（DB への指示の文）を 1 つの移行に混ぜると、何も動かす前に断る（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1052 `test/postgres-migrations.test.ts` `concurrent migrators apply one version exactly once`
      - 検査 TST-1053 `test/postgres-migrations.test.ts` `a failed migration rolls back and is not recorded`
      - 検査 TST-1054 `test/postgres-migrations.test.ts` `concurrent index migrations adopt prebuilt indexes and serialize retries`
      - 検査 TST-1055 `test/postgres-migrations.test.ts` `failed concurrent index builds are unrecorded and rebuild invalid indexes on retry`
      - 検査 TST-1056 `test/postgres-migrations.test.ts` `concurrent index migrations reject mixed transactional statements before execution`
    - PRM-258 移行は SQL 文を欄に分けて並べ、1 つの欄には SQL 文を 1 つだけ書け、2 つの SQL 文を詰めた欄と、名前の形が崩れた移行（../ で始まる名前など）は、移行を定めるときに断られ、文字列・$$ で囲んだ塊・注釈（-- から行の終わりまでの文）の中の ; は SQL 文の区切りと数えず、注釈の中の ' で、後ろの SQL 文の ; を隠せない（上流、retired）—— 変異 0 本、升 GRD-7
    - PRM-274 移行だけの起動（src/migrate-main.ts。本体を動かさずに、移行だけを当てて終わる）は、移行を当て終えたと書き出して、強いて止めなくても自分で終わる（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1126 `test/migrate-main.test.ts` `migration command readies the vector index for an app login, closes runtime listeners and exits naturally`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-140 AMATE の本体は、起こすときに、保存先から設定と人の記録（止めた人と、組織の外の人の記録）を読み込めないときと、別の組織の DB につないだときは、受け付けを始めずに起動を止め、保存した設定は、起こし直した後も同じに読み戻し、機能の旗（機能を範囲ごとに入れたり切ったりする設定）は、入れた範囲だけで働く**（上流）
    - PRM-269 起こすときに、設定と人の記録の読み込みが失敗すると、AMATE の本体は、どちらの読み込みかを名指してログに書き、読み込みをはっきり求めた所には、何度求めても同じ失敗を返し、DB は最初に使った組織のものと記録され、ほかの組織の本体は、その DB の読み込みを断る（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1110 `test/startup-hydration.test.ts` `tenant load failures are reported and fail closed until the stores recover`
      - 検査 TST-1111 `test/config-store-org.test.ts` `a durable database is pinned to one organization`
    - PRM-270 用途ごとの AI の設定（定期実行と、AI が仕事を分けて渡す下の AI に、それぞれ選んだ、AI を動かす仕組みとモデル）は、組織の会話の既定を作らずに、用途ごとに保存され、起こし直した本体が読み戻し、読み戻した値を書き換えても保存した値は変わらず、1 つの用途の設定を消しても、ほかの用途の設定は残る（上流）—— 変異 6 本、升 GRD-7・GRD-8
      - 検査 TST-1113 `test/config-store-org.test.ts` `purpose runtimes persist independently without manufacturing a conversation default`
    - PRM-1012 空のデータベースで、start-all.sh の prepare_db は、移行を当て、役割 qm_app を作って付与し、start-all.sh の core_env で走る core のセッションとファイルの保存先は、qm_app として Postgres に届く。テナント tenant-b に結ぶと、テナント tenant-a のセッションとファイルを id で取っても何も返らず、tenant-a に結ぶと両方が返る（AMATE）—— 変異 1 本、升 GRD-7
      - 検査 TST-2695 `deploy/layers/amate/test/app-role.test.ts` `core started the way start-all.sh starts it, bound to one tenant, cannot see another tenant's session or file`
      - 検査 TST-2697 `deploy/layers/amate/test/app-role.test.ts`
    - PRM-1102 移行を済ませた試験の DB で、持ち主が current_schema() の relkind 'r' または 'p' の表を問い合わせると、sessions、items、runs、crons、budget_spend、file_uploads、app_page_views、superserve_config_epochs が見つかる。試験の組織なしの一覧（qm_schema_migrations、tenants、qm_settings、source_auth_replay、instance_heartbeats、auth_broker_sessions、deployment_layer、render_sandbox_bases、superserve_config_epochs、fly_peer_claims、fly_deploy_ports、app_hosts、tenant_external_orgs）の外の表は、どれも NOT NULL の tenant_id 列・有効な行単位の守り（RLS）・名 tenant_isolation の policy・すべての一意の索引の先頭の列が tenant_id、のどれも欠けていない。一覧の表のうち tenants 以外は、どれも NOT NULL の tenant_id 列を持たない。tenants の表は RLS が有効で、tenant_isolation の policy を持つ。持ち主が表 tenant_probe を行単位の守り（RLS）と tenant_isolation の policy つきで作り、tenants に tenantA と tenantB を登録した上で、持ち主の login に表を持たない役 qm_app を置いて入る app の pool で開いた createPostgresMap（"tenant_probe"）は、tenantA が "same-id" に { who: "a" }、"only-a" に { who: "a" } を、tenantB が "same-id" に { who: "b" } を put した後、"same-id" を tenantA では { who: "a" }、tenantB では { who: "b" } で返し、tenantA だけが書いた "only-a" には tenantB で null を返す。tenantB が "same-id" を消した後も、tenantA には { who: "a" } を返す。（上流）—— 変異 9 本、升 GRD-7
      - 検査 TST-3089 `test/tenant-tables.test.ts` `gives every table a tenant column, tenant-first keys and the tenant_isolation policy unless listed`
      - 検査 TST-3090 `test/tenant-tables.test.ts` `keeps two tenants' key-value rows apart`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-141 AMATE は、記録を DB に書くときに、DB が受け付けない文字で書き込みを失敗させず、送り出すのを待っている返事は、版の入れ替えで送り手が 2 つ重なっても 2 度送らず、送り手が途中で止まっても落とさない**（上流）
    - PRM-272 記録を DB の JSON の欄（jsonb: Postgres の、JSON を収める欄）に書くための文は、値の中と値の名前（キー）の中の NUL（値が 0 の文字）を除き、半分に切れた絵文字の片割れを、置き換えたことを表す印の文字（U+FFFD）に変え、正しい文字・値の名前・並び・入れ子は、そのまま書く（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1119 `test/util-text.test.ts` `jsonbStringify drops NUL characters`
      - 検査 TST-1120 `test/util-text.test.ts` `jsonbStringify replaces a lone surrogate from a cut emoji with U+FFFD`
      - 検査 TST-1121 `test/util-text.test.ts` `jsonbStringify passes well-formed strings, keys, arrays, and nesting through untouched`
      - 検査 TST-1122 `test/util-text.test.ts` `jsonbStringify sanitizes keys`
    - PRM-273 送り出すのを待っている返事を、受け持つ時間を付けて読む送り手が 2 つ重なっても、1 つの返事は 1 つの送り手にだけ渡り、受け持つ時間を付けずに読む送り手（Web の画面へ返事を送る所）には、読むたびに同じ返事が見え、受け持った送り手が送らずに止まっても、受け持つ時間を過ぎると、その返事は次に読む送り手に渡る（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-1123 `test/delivery-drain-claim.test.ts` `two overlapping drain pollers with claimMs can't both receive the same delivery`
      - 検査 TST-1124 `test/delivery-drain-claim.test.ts` `a claim-less fetch stays claim-agnostic (the web-ui drain re-reads rows it left unacked)`
      - 検査 TST-1125 `test/delivery-drain-claim.test.ts` `an expired claim re-surfaces the row to a later poll (drainer died mid-post)`
      - 検査 TST-4280 `test/postgres-delivery-store.test.ts` `pg delivery store: concurrent claims from two instances never hand out the same row (rolling-deploy race)`
    - PRM-1793 送る列は、動いている本体どうしで分け合う。1 台が足した便は、ほかの台からも見つかる。1 台が送り済みと記せば、ほかの台でも待っている便ではなくなり、ほかの台から同じ鍵で足しても 2 つめの便はできない（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4272 `test/postgres-delivery-store.test.ts` `pg delivery store: the queue survives across store instances (deploy/multi-instance)`
    - PRM-1799 送る列へ入れる便の文に、DB が受け付けない文字があっても保存できる。値 0 の文字は除き、半分に割れた絵文字は置き換えの文字にし、ほかはそのまま残す（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4278 `test/postgres-delivery-store.test.ts` `pg delivery store: recovered reply text is safe to persist and retry`
    - PRM-1800 Web の会話へ書き込むのを待つ便は、200 を超えても全部が一覧に出る（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-4279 `test/postgres-delivery-store.test.ts` `pg delivery store: undelivered web rows beyond the oldest 200 still reach the transcript sweep`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-143 裏の仕事は持ち主と記録された版の台だけが動かし、1 つの回を受け持つのは 1 か所だけで、受け持つ側が落ちた回は古い受け持ちを締め出してから取り直され、台を止めるときは回が終わるまで受け持ちを手放さない**（上流）
    - PRM-280 裏の仕事は、裏の仕事の持ち主と記録された版の台だけが動かし、持ち主が記録されていないときはどの台も動かさず、持ち主が替わると、それまでの持ち主の版の台は手放して新しい持ち主の版の台が始め、持ち主を戻すと戻り、始めるのに失敗した台は手放して、次に尋ねるときに始め直し、持ち主の記録を読めないときと、読む求めが止まって確かめた時間が切れたときは、その台は新しい回を取らず、読めるようになると始め直し、止めた後に読めても始め直さず、始める途中で確かめた時間が切れると始めるのを取り消し、持ち主の記録を書き換える求めは、思っていた前の持ち主が違うと断り、同じ書き換えのやり直しは受ける（上流、retired）—— 変異 0 本、升 GRD-7
    - PRM-281 回を受け持つ側が落ちて受け持ちの時間が切れると、見回りはその回を待ちに戻し、戻す前に古い受け持ちを締め出すので、古い受け持ちの印では受け持ちを延ばせず会話にも書けず（新しい受け持ちの印では書ける）、決まった間隔の見回りは見回りの番を持つ台だけが行い、ほかの台が受け持っている回は動いていると答え、受け持ちの時間が切れた回は動いていると答えず、受け持ちの時間を過ぎた回と、取られた後に待ちに戻されてまだ取り直されていない回は、受け持つ側がいないと答え、受け持ちを延ばすか取り直すとその答えは消え、まだ取られていない回と終わった回は受け持つ側がいないと答えない（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1163 `test/worker-reaper.test.ts` `reapExpired fences the dead attempt before it requeues, so a zombie can neither revive the run nor write`
      - 検査 TST-1165 `test/worker-reaper.test.ts` `only the leader instance's interval sweep reaps expired leases`
      - 検査 TST-1166 `test/run-liveness-cross-instance.test.ts` `a run executing on another instance still reports alive`
      - 検査 TST-1167 `test/run-liveness-cross-instance.test.ts` `a run whose lease has lapsed is not alive`
      - 検査 TST-1168 `test/run-stale.test.ts` `getRun reports stale exactly when no live worker owns a previously-claimed run`
    - PRM-282 本体の台を止めるとき、回を受け持つ側は、走っている回にすぐ取り消しを伝え（回は利用者の止めと見分けられる）、取り消しに応じた回が終わるまでは回を待ちに戻さず、その間ほかの側はその回を取れず、終わってから失敗の数を増やさずに待ちに戻し、取り消しに応じない回も猶予の後に待ちに戻すが、古い台が抜けるまではだれもその回を取れず、古い受け持ちの印では会話に書くことも回を終えることもできず、次の側がその回を 2 度目の試みとして 1 度だけ続けて終え、戻した後の古い側は、新しい側の受け持ちを戻すことも、回を終えることも失敗にすることもできず、終えかけている回は、終わるのを待ってから止まる（上流）—— 変異 1 本、升 GRD-7
      - 検査 TST-1170 `test/worker-reaper.test.ts` `shutdown cancels before handback and holds the run until the turn unwinds`
      - 検査 TST-1171 `test/worker-reaper.test.ts` `an uncooperative turn is handed back after the settle grace, and resumes once after the old process exits`
      - 検査 TST-1172 `test/worker-reaper.test.ts` `shutdown aborts the blocked step before the handback, and the next worker resumes it exactly once`
      - 検査 TST-1173 `test/worker-reaper.test.ts` `final shutdown waits for an already-started completion instead of releasing its lease`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-144 会話の記録は、会話に書く受け持ちを持つ側だけが書け、記録のある会話は空の会話として捨てられず、終わった回の返事は、送り出しの記録が無くても見回りが送り出しの列に入れる**（上流）
    - PRM-283 記録のある会話は空の会話として捨てられず、捨てるのを断られた会話はそのまま残り、記録の無い会話は捨てられ、捨てた会話は読めず、捨てた会話には後から書けず、捨てた会話の記録は 1 行も残らない（上流）—— 変異 1 本、升 GRD-1・GRD-7
      - 検査 TST-1179 `test/session-store.test.ts` `deleteSessionIfEmpty refuses after entries land, and a discarded session takes no appends`
      - 検査 TST-2099 `test/postgres-store.test.ts` `pg deleteSessionIfEmpty: landed entries refuse the discard atomically`
    - PRM-284 終わった回の返事は、その場で送れたと記録された返事のほかは、送り出しを待つ列に入り、列に入らないまま終わった回は、見回りが、終わってから決まった待ちの時間を過ぎたものを、取りこぼさずに列に入れ、すでに列にある回と、その場で送れた回と、返事の無い回は入れ直さず、2 度目の見回りは何も入れない（上流）—— 変異 6 本、升 GRD-7
      - 検査 TST-1180 `test/run-result-delivery.test.ts` `wired stores: a completed turn lands in the outbox unless the live path acked it`
      - 検査 TST-1181 `test/run-result-delivery.test.ts` `sweep enqueues the recovery delivery for a terminal run whose outbox row never landed`
      - 検査 TST-1182 `test/run-result-delivery.test.ts` `sweep leaves runs alone when their delivery already exists, was acked live, or is still inside the grace window`
      - 検査 TST-1183 `test/run-result-delivery.test.ts` `sweep pages through terminal runs by (finishedAt, id) without skipping ties`
    - PRM-1855 列に入るはずの返事が入らないまま終わった回が、いくつもの組織に見つかったとき、見回りは、それぞれの返事を、その回の組織の列に入れる（上流）—— 変異 2 本、升 GRD-7
      - 検査 TST-4360 `test/tenant-background-sweeps.test.ts` `the run-result sweep recovers each tenant's terminal run under that tenant`
    - PRM-1862 いくつもの組織の定期実行の便が、Web の同じ名前の会話あてに待っているとき、本体は、それぞれを、自分の組織の会話に書き、その組織の聞き手に、会話が休みになったと伝え、別の組織の聞き手には伝えない。会話で回が動いている間は、その会話の便は待つ。文が空の便、会話が無い便、長く待ちすぎた便は、書かない（上流）—— 変異 3 本、升 GRD-7
      - 検査 TST-4366 `test/tenant-background-transcripts.test.ts` `writes each tenant's cron delivery into that tenant's conversation`
    - PRM-1863 1 つの組織から出た、会話の様子の知らせは、別の組織の聞き手には届かず、聞き手は、知らせの出た組織のためにそれを扱う（上流）—— 変異 3 本、升 GRD-7
      - 検査 TST-4367 `test/tenant-background-transcripts.test.ts` `a notify from one tenant reaches only that tenant's subscribers, bound to that tenant`
- 掛かる業務の節: REQ-42 AI と会話する
  - **REQ-145 回の終わりは 1 度だけ伝わり、失敗で終わった回の失敗の知らせは会話に 1 度だけ残り、会話の状態の知らせは最後の回が終わってから出る**（上流）
    - PRM-285 やり直しの回数を使い切って失敗で終わった回は、その回の会話に失敗の知らせを 1 つだけ残し（2 度目は書かない）、帯にも回の終わりの印を 1 つだけ書き、回の中ですでに失敗を書いた会話と、Web の画面へ送る所がすでに失敗を書いた会話には書き足さず、成功した回は何も書かず、Slack の会話では、会話に残すのと別に、失敗の知らせを送り出しの列に 1 つ入れる（上流）—— 変異 1 本、升 GRD-6・GRD-7
      - 検査 TST-1184 `test/run-result-delivery.test.ts` `wired stores: a parked run lands a durable, non-ackable failure note`
      - 検査 TST-1185 `test/run-result-delivery.test.ts` `a parked run's failure lands as a turn_failure entry in the run's own session, once`
      - 検査 TST-1186 `test/run-result-delivery.test.ts` `an orchestrator-recorded in-turn failure suppresses the onTerminal entry`
      - 検査 TST-1187 `test/run-result-delivery.test.ts` `a web-drain-recorded failure delivery suppresses the onTerminal entry by its key`
      - 検査 TST-1188 `test/run-result-delivery.test.ts` `a done run records nothing`
      - 検査 TST-1189 `test/run-result-delivery.test.ts` `wired stores: a parked Slack run gets both the durable session entry and the recovery note`
    - PRM-286 会話の状態の知らせ（会話が動いている・承認を待っている・手が空いた、を見ている画面に伝える知らせ）は、1 つの回では、動いているの後に 1 度だけ手が空いたと伝え、同じ会話にまだ待っている回があるうちは、先の回が終わっても手が空いたと伝えず、最後の回が終わってから伝え、失敗で終わった回でも、保存した記録に、まだ決まっていない承認が残っていれば承認を待っていると伝え、知らせには会話の番号と、回が終わった時として保存した時を付ける（上流）—— 変異 6 本、升 GRD-7
      - 検査 TST-1190 `test/session-state-events.test.ts` `a plain turn emits working then idle`
      - 検査 TST-1191 `test/session-state-events.test.ts` `a terminal run with another run still queued on the thread emits no settle — the LAST live run owns it`
      - 検査 TST-1192 `test/session-state-events.test.ts` `a FAILED (parked) run still settles from durable truth: leftover blocking approval wins, UUID intact`
      - 検査 TST-1193 `test/session-state-events.test.ts` `a settle frame is stamped with the run's durable finishedAt — a later enqueue always out-stamps it`

## 升 GRD-8 に移した要件

- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-28 ブラウザのモデルの支出を予算に数える**（上流）
    - PRM-17 会社のアカウントでのブラウザのモデルの支出は、AI の予算に数える（AMATE）—— 変異 2 本、升 GRD-5・GRD-8
      - 検査 TST-15 `test/browser-model.test.ts`
      - 検査 TST-76 `test/browser-model.test.ts` `company browser inference counts against the AI budget and stops when the budget is spent`
      - 検査 TST-77 `test/browser-model.test.ts` `company browser inference without a gateway counts against the AI budget too`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-59 Web の画面に出すモデルを、組織が選んだもの（Opus 5.5 と Sonnet 5.5）に絞る**（AMATE）
    - PRM-74 組織が Web のモデルの許可リストを設定すると、Web のモデル選択は、その回が受け入れるものだけを出す。許可リストがもう覆わない保存済みの選択は出さず、使えない印を付けて入力欄に代わりを求め、その回と AI の実行時の道具は断り、理由は日本語で人に届く（AMATE）—— 変異 4 本、升 GRD-2・GRD-3・GRD-8
      - 検査 TST-387 `test/admin-resources.test.ts`
      - 検査 TST-388 `test/admin-resources.test.ts` `a saved company runtime the web allowlist no longer covers is offered as unavailable, matching the turn that refuses it`
      - 検査 TST-389 `plugins/web-ui/test/runtime-unavailable-copy.test.ts` `the reasons core gives for refusing or withholding a model reach a person in Japanese`
      - 検査 TST-390 `test/runtime-tool.test.ts` `a saved override removed from the model picker cannot be newly selected`
    - PRM-1450 組織の webui-models に PUT すると、並べたモデルを順のまま、重なりを除いて保存し、範囲の読み取りと GET /v1/surface-config のどちらもその一覧を返す。空の一覧で消え、個人の範囲と知らないモデルには 400 を返す（AMATE）—— 変異 5 本、升 GRD-8
      - 検査 TST-387 `test/admin-resources.test.ts`
      - 検査 TST-3561 `test/admin-resources.test.ts` `webui-models is an org-wide string-list read back via admin GET and surface-config`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-116 管理者が足したモデルは、AI の提供元（Anthropic・OpenAI など、モデルを出す会社）で使えると確かめた後にだけ使え、確かめた後に設定かモデルの鍵（AI の提供元のモデルを使うための鍵）が変わると、確かめ直すまで使えない**（上流）
    - PRM-209 管理者がモデルを足すと、AMATE は提供元に試しの求めを送って確かめ、確かめていないモデル・確かめて失敗したモデル・確かめている途中のモデルは使えず、確かめて失敗しても、前に確かめた設定は残り、確かめた印（確かめたときの設定とモデルの鍵から作る印）は管理画面に出ない（上流）—— 変異 1 本、升 GRD-5・GRD-8
      - 検査 TST-842 `test/model-verification.test.ts` `no model can be enabled without provider verification`
      - 検査 TST-843 `test/model-verification.test.ts` `legacy unverified rows remain unavailable and statuses never expose proof fingerprints`
      - 検査 TST-844 `test/model-verification.test.ts` `failed probes never publish new models or replace previously verified definitions`
      - 検査 TST-845 `test/model-verification.test.ts` `a model stays unavailable until its pending probe completes`
      - 検査 TST-1204 `test/model-verification.test.ts` `live API verifies exact serving credentials, blocks denied models, rechecks edits, and invalidates rotated keys`
      - 検査 TST-1205 `test/model-verification.test.ts` `Anthropic verification exercises ordinary and fast requests, and gateway uses its serving target and credential`
    - PRM-210 確かめた後に、モデルの鍵・モデルの設定・提供元の宛先・窓口（ゲートウェイ: いくつもの提供元のモデルを 1 つの口から使う仕組み）の鍵が変わったモデルと、確かめた印が今のモデルと合わないモデル（ほかのモデルの確かめた印を写したもの・保存した記録が壊れたもの）は、確かめ直すまで使えず、確かめている間にモデルの鍵が変わったときとモデルを消したときは、確かめたことにならず、確かめ直して失敗すると、前に確かめたことも取り消される（上流）—— 変異 1 本、升 GRD-5・GRD-8
      - 検査 TST-846 `test/model-verification.test.ts` `corrupt persisted rows and copied proofs cannot enable a different model ID`
      - 検査 TST-847 `test/model-verification.test.ts` `credential rotation invalidates availability and a successful recheck restores it`
      - 検査 TST-848 `test/model-verification.test.ts` `a changed serving context during a probe is not certified`
      - 検査 TST-849 `test/model-verification.test.ts` `a deletion while verification runs cannot be undone by its late success`
      - 検査 TST-850 `test/model-verification.test.ts` `a failed recheck of the saved definition removes its prior certification`
      - 検査 TST-851 `test/model-verification.test.ts` `endpoint, template metadata, credential revision, and model edits change verification fingerprints`
      - 検査 TST-852 `test/model-verification.test.ts` `environment and gateway credential changes invalidate cached fingerprints`
    - PRM-1870 管理者が 1 つの組織に足したモデルは、その組織で選べるモデルの一覧にだけ出る。どの組織にも結ばれていない仕事からは見つからず、足したり外したりしても、別の組織のモデルが変わったことにはならない（上流）—— 変異 2 本、升 GRD-8
      - 検査 TST-4380 `test/tenant-caches.test.ts` `a tenant's custom providers neither bump another tenant's version nor resolve deployment-wide`
      - 検査 TST-4381 `test/tenant-caches.test.ts` `each tenant's model catalog lists only its own custom models`
    - PRM-2061 Web の画面の /api の番地に、サインインの印を付けて頼むと、組織の管理者のモデルの定義は、お金のかかる確かめに同意した頼みのときだけ、提供元で確かめてから保存される。同意が無いと 400 verification_consent_required、管理者でない mallory は同意を付けても 403 forbidden になり、どちらも確かめは行われず、何も保存されない（AMATE）—— 変異 3 本、升 GRD-8
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4647 `test/model-setting-entrances.test.ts` `a model definition is saved from the web screen only for an admin who agrees to the paid check`
    - PRM-2064 Web の画面の /api の番地に、サインインの印を付けて頼むと、AMATE がはじめから知っているモデルは、組織の管理者が頼んで、提供元でのお金のかかる確かめに同意すると、画面で選べるモデルに、前からある物の後に足される。同意が無いと 400 bad_request、管理者でない mallory は同意を付けても 403 forbidden になり、どちらも確かめは行われず、選べるモデルは変わらない（AMATE）—— 変異 3 本、升 GRD-8
      - 検査 TST-4642 `test/model-setting-entrances.test.ts`
      - 検査 TST-4650 `test/model-setting-entrances.test.ts` `a built-in model joins the web picker only for an admin who agrees to the paid check`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-117 組織が許していないモデルと AI を動かす仕組み（ハーネス: Pi・Claude Code・Codex など）は、求めても使われない**（上流）
    - PRM-211 組織が許していない AI を動かす仕組みを名指した求めは断られ、許す仕組みをほかの台で変えたときも、次の求めから、変えた後の許す仕組みだけが使われ、組織が使えなくしたモデルを前に選んでいた人の求めも、速い動き方（fast mode）に対応しないモデルを速い動き方で使う求めも断られ、窓口から消えたモデルを選んでいた求めは、ほかのモデルに替わらずに断られる（上流）—— 変異 2 本、升 GRD-5・GRD-8
      - 検査 TST-853 `test/runtime-selection.test.ts` `runtime resolution uses explicit choice, then scope, then org and rejects unapproved requests`
      - 検査 TST-854 `test/runtime-selection.test.ts` `runtime resolution reads selections from shared durable state on every turn`
      - 検査 TST-855 `test/runtime-selection.test.ts` `explicit runtime validation rejects a revoked scoped model and unsupported fast mode`
      - 検査 TST-856 `test/gateway-catalog.test.ts` `removed gateway selections never fall back to a different org or direct model`
    - PRM-212 モデルの鍵が無いモデルは使えるモデルに数えられず、窓口の目録（窓口が出すモデルの一覧）からは、窓口が使えると答え、道具を使えて大きさと値段の欄が正しいモデルだけが選べ、壊れた目録と大きすぎる目録からは、どのモデルも選べるようにならない（上流）—— 変異 1 本、升 GRD-5・GRD-8
      - 検査 TST-857 `test/model-registry.test.ts` `exposure is provider-key-aware: a model whose provider is unconfigured is not serviceable`
      - 検査 TST-859 `test/gateway-catalog.test.ts` `only models present in both responses with valid chat capabilities are selectable`
      - 検査 TST-860 `test/gateway-catalog.test.ts` `malformed and oversized catalogs cannot grant access`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-119 本人のモデルの鍵（本人が登録したモデルの鍵）で動く求めは、その鍵だけを使い、鍵が使えなくなっても、組織のモデルの鍵にもほかの提供元のモデルの鍵にも移らない**（上流）
    - PRM-215 本人のモデルの鍵で動く求めは、待っている間に本人が鍵を外すと、組織のモデルの鍵にもほかの提供元の本人のモデルの鍵にも移らずに失敗し、本人のモデルの鍵で使えないモデルを選んだ求め・許した AI を動かす仕組みでも本人のモデルの鍵の提供元のモデルと組み合わせられない仕組みを選んだ求め・組織が外したモデルを選んだ求めは断られ、本人のモデルの鍵が 1 つも無いときは、本人のモデルの鍵で動く道は選ばれず、代わりに組織のモデルの鍵も渡らない（上流）—— 変異 1 本、升 GRD-5・GRD-8
      - 検査 TST-867 `test/personal-model-account-execution.test.ts` `disconnecting a queued personal account fails without invoking any main agent or another connected provider`
      - 検査 TST-868 `test/personal-model-account-execution.test.ts` `personal web selections reject wrong providers, policy exclusions and disconnected keys`
      - 検査 TST-869 `test/personal-model-account-execution.test.ts` `a queued web selection cannot fall back to another personal provider after disconnect`
      - 検査 TST-870 `test/user-model-auth-injection.test.ts` `routing: no credentials -> null (falls through to gate, no deployment key)`
    - PRM-216 本人のモデルの鍵は人ごと・提供元ごとに保存され、ほかの人は読めず、同じグループの会話でも、モデルを選ぶ一覧には、一覧を開いた人の本人のモデルの鍵で使えるモデルだけが出て、組織が外したモデルは出ず、選んでも断られる（上流）—— 変異 1 本、升 GRD-1・GRD-2・GRD-5・GRD-8
      - 検査 TST-871 `test/user-model-auth-injection.test.ts` `user model credential store round-trips api key and oauth per user+provider`
      - 検査 TST-872 `test/personal-runtime-picker.test.ts` `personal picker keeps org restrictions and shared-scope caller isolation`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-207 会社の Claude サブスク（組織が Anthropic と結んだ Claude の定額の契約）でモデルを呼ぶときは、Anthropic が受け付ける版の Claude Code を名乗り、Opus 5.5 も呼べる**（AMATE）
    - PRM-440 Claude の購読の呼び出しは Claude Code 2.1.280 以上を名乗り（user agent は claude-cli/ とその版、x-app は cli、Claude Code のシステムプロンプトが先頭）、beta の messages エンドポイント /v1/messages?beta=true を通り、購読の beta を anthropic-beta ヘッダーに入れて本文には入れず、設定した beta が無いときは求めが使う beta だけを求める。API キーの呼び出しは Claude Code を名乗らない（AMATE）—— 変異 1 本、升 GRD-8
      - 検査 TST-1700 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts`
      - 検査 TST-1701 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts` `a company subscription call to Opus 5.5 names Claude Code 2.1.280 or newer on the beta messages endpoint`
      - 検査 TST-1702 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts` `without configured betas the subscription asks only for what the request uses, as pi-ai 1.x does`
      - 検査 TST-1703 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts` `a payload hook that drops stream still streams, and an API key call keeps its own identity`
    - PRM-441 Claude の購読の呼び出しを提供元が断ると、提供元の HTTP の状態とエラーの型を providerError で運ぶ（AMATE）—— 変異 2 本、升 GRD-8
      - 検査 TST-1700 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts`
      - 検査 TST-1704 `deploy/layers/amate/test/pi-ai-claude-code-2280.test.ts` `a refused subscription call carries the provider's HTTP status and error type`
    - PRM-1005 speed fast を運ぶ求めに 429 rate_limit_error（Usage credits are required for fast mode.）が返る claude-opus-5-5 の fast モードの回は、同じモデルにもう 1 つ、speed なしで fast-mode-2026-02-01 の beta ヘッダーなしの求めを送り、その求めの答えで返信し、それより前のすべての求めは speed fast とそのヘッダーを運ぶ（AMATE）—— 変異 3 本、升 GRD-8
      - 検査 TST-2667 `test/agent-run-fast-mode.test.ts` `a fast request the provider refuses with 429 is sent again at standard speed`
      - 検査 TST-2668 `test/agent-run-fast-mode.test.ts`
    - PRM-1006 fast の求めに使用クレジット以外の理由の 429（claude-opus-5-5 の毎分の rate_limit_error、gpt-5.6-sol の priority tier の rate_limit_exceeded）が返る fast モードの回も、fast の設定なしの求めをもう 1 つ送り、その求めの答えで返信し、それより前のすべての求めは fast の設定を運ぶ（AMATE）—— 変異 1 本、升 GRD-8
      - 検査 TST-2668 `test/agent-run-fast-mode.test.ts`
      - 検査 TST-2669 `test/agent-run-fast-mode.test.ts` `an Anthropic per-minute rate limit on a fast request is also sent again at standard speed`
      - 検査 TST-2670 `test/agent-run-fast-mode.test.ts` `an OpenAI priority-tier rate limit on a fast request is also sent again at standard speed`
- 掛かる業務の節: REQ-27 モデルと費用
  - **REQ-431 モデルの費用をだれが払うか（組織の鍵や契約・本人の鍵や契約・共用の中継先）を、使う人と AI が見分けられる**（上流）
    - PRM-1994 モデルへの道は、それぞれ、費用を払う所の名を持つ。たとえば、モデルの門を通る道は門に付けた名、組織の鍵を使う道は組織の物であることと提供元の名、本人の鍵や本人の Claude の契約を使う道は本人の物であることを示す名を持つ（上流、retired）—— 変異 0 本、升 GRD-8
    - PRM-1995 会話の前の回から、モデルの費用を払う所の名が、たとえば共用の中継先から組織の鍵へ変わったとき、AI は、前の名と、いまの名を知らされる。共用の中継先の名が付け替わっただけのときは除く（上流）—— 変異 1 本、升 GRD-8
      - 検査 TST-4562 `test/runtime-handoff.test.ts` `the agent is told when the inference source changes between turns, and only then`
    - PRM-1996 モデルを選ぶ一覧は、費用を払う所ごとにモデルをまとめる。払う所のモデルの提供元が 1 つなら、見出しは払う所の名になる。いくつかあるなら、提供元ごとに分かれ、見出しは両方の名になる（上流、retired）—— 変異 0 本、升 GRD-8
    - PRM-1997 日本語で読む人には、モデルを選ぶ一覧の、費用を払う所の名が日本語で出る。名を付けていない共用の中継先と、Anthropic・OpenAI・OpenRouter の API キー、Claude・ChatGPT の契約の、会社の物と個人の物がそうなる（AMATE）—— 変異 2 本、升 GRD-8
      - 検査 TST-4564 `plugins/web-ui/test/model-payer-ja.test.ts` `the model list names who pays in the reader's language`
      - 検査 TST-4565 `plugins/web-ui/test/model-payer-ja.test.ts`
    - PRM-1998 モデルの費用を払う所について、会話の最初の回、払う所の名が前の回と同じとき、共用の中継先の名だけが変わったときは、AI に知らせない（AMATE）—— 変異 3 本、升 GRD-8
      - 検査 TST-4566 `test/payer-change-silence.test.ts` `the AI hears nothing about who pays on a first turn, on the same payer, or on a renamed gateway`
      - 検査 TST-4567 `test/payer-change-silence.test.ts`
    - PRM-1999 設定 MODEL_GATEWAY_NAME に書いた名が、前後の空白を除いて、共用の中継先の名になる。設定が無いか空白だけのとき、中継先は自分の名を持たない（AMATE）—— 変異 3 本、升 GRD-8
      - 検査 TST-4568 `test/model-gateway-name.test.ts` `MODEL_GATEWAY_NAME names the gateway without its outer spaces, and a blank or missing one leaves it unnamed`
      - 検査 TST-4569 `test/model-gateway-name.test.ts`

## 升 GRD-9 に移した要件

- 掛かる業務の節: REQ-47 スキル（AI に仕事のやり方を教える、本文とファイルの組）
  - **REQ-55 スキルの本文とファイルは、公開した（確かめて AI が使える状態にした）あとに書き換えられたまま AI に渡らない**（AMATE）
    - PRM-66 署名鍵を設定していると、内容が署名に合わなくなった公開済みのスキルは AI から差し止められて 1 度だけ報告され、管理者には一覧に残り、鍵のない配備はすべてのスキルを出し続ける（AMATE）—— 変異 5 本、升 GRD-9
      - 検査 TST-345 `test/skills-visible.test.ts`
      - 検査 TST-346 `test/skills-visible.test.ts` `with a signing key configured, a published skill changed after signing is withheld from use and reported, but stays listed`
      - 検査 TST-347 `test/skills-visible.test.ts` `without a configured signing key the store keeps serving every published skill`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-138 AMATE の本体は、本番の設定に欠け・使い回し・壊れがあると、悪い設定を名指して、起動か読み込みを断る**（上流）
    - PRM-261 AI の求めの印（AI が AMATE に頼むときに付ける、話している人の名前の入った印）は、AMATE の本体だけが持つ秘密の値で確かめられ、入口（Slack や画面から来た求めを本体に渡す所）と分け合う秘密の値で作った印は断られ、本人の署名（画面が、サインインした人の名前に付けて AMATE の本体に送る署名）を求める設定のときと本番では、AI の求めの印の秘密の値と、本人の署名の秘密の値のどちらかが無いとき、どちらかが分け合う秘密の値と同じとき、2 つが同じときは、AMATE の本体は起動せず、本番では、分け合う秘密の値が無い本体は、外から切り離した台だと設定で明かしたときだけ起動する（上流）—— 変異 1 本、升 GRD-5・GRD-9
      - 検査 TST-1073 `test/capability-secret-isolation.test.ts` `rejects a capability forged with only the shared source-auth secret (what a surface holds)`
      - 検査 TST-1074 `test/capability-secret-isolation.test.ts` `throws when CAPABILITY_SECRET is absent (it would fall back to the source secret)`
      - 検査 TST-1075 `test/capability-secret-isolation.test.ts` `throws when PORTAL_IDENTITY_SECRET is absent`
      - 検査 TST-1076 `test/capability-secret-isolation.test.ts` `throws when a split secret equals CORE_SIGNING_SECRET`
      - 検査 TST-1077 `test/capability-secret-isolation.test.ts` `throws when portal identity and capability signing share a key`
      - 検査 TST-1078 `test/capability-secret-isolation.test.ts` `production refuses an unauthenticated core unless explicitly isolated`
      - 検査 TST-1079 `test/capability-secret-isolation.test.ts` `production enables signed-identity enforcement without a separate opt-in`
    - PRM-262 配備の層（組織が足す道具の記述を集めた置き場）を読み込むときは、置き場が無いとき、道具の記述が JSON（決まった形の文）として読めないとき、2 つの記述が同じ道具の名前を持つとき、記述の無い道具の置き場・道具の置き場の外の記述・ほかのファイルを指すだけの記述があるとき、道具が外部サービスの鍵を置く作業場の中の場所が、ほかの道具の場所や AMATE が決めた場所と重なるとき、道具と一緒に入れるファイルが無いか、文字でないか、決まった所の外に入るか、2 つの道具が同じ所に入れるときは、読み込みが失敗し、道具を黙って落とさない（上流）—— 変異 1 本、升 GRD-1・GRD-9
      - 検査 TST-1080 `test/deployment-layer-load.test.ts` `loadDeploymentLayer throws when the configured dir itself is missing`
      - 検査 TST-1081 `test/deployment-layer-load.test.ts` `loadDeploymentLayer throws on a malformed descriptor (boot fails loudly)`
      - 検査 TST-1082 `test/deployment-layer-load.test.ts` `loadDeploymentLayer rejects duplicate tool ids across descriptor dirs`
      - 検査 TST-1083 `test/deployment-layer-load.test.ts` `loadDeploymentLayer rejects misplaced tool entries instead of silently losing tools`
      - 検査 TST-1084 `test/deployment-layer-load.test.ts` `overlapping credential paths across tools are rejected while disjoint exact paths work`
      - 検査 TST-1085 `test/deployment-layer-load.test.ts` `a credentialPath overlapping a built-in resident path is rejected (ancestors and descendants)`
      - 検査 TST-1086 `test/deployment-layer-load.test.ts` `install.files: a declared file that is missing, binary, or claimed by two tools fails the load`
    - PRM-263 AMATE の本体の設定に、要る秘密の値がそろっているかを確かめる働きは、本番で外部サービスの鍵を暗号にする値が短いときと、AWS でアプリを公開する設定で、公開したアプリの入口の秘密の値が無いか、仮の値（replace-me）か、短いときと、AI の提供元を決めたのに、その提供元のモデルの鍵が無いか仮の値のときは、その値を足りないものとして名指し、確かめる秘密の値はどれも、設定を入れる道具（CLI: 命令を打って使う道具）で入れられる（上流）—— 変異 1 本、升 GRD-5・GRD-9
      - 検査 TST-1087 `test/secret-schema-drift.test.ts` `production rejects weak encryption key material for managed credentials`
      - 検査 TST-1088 `test/secret-schema-drift.test.ts` `AWS deployment app domains reject a missing or placeholder gate secret`
      - 検査 TST-1089 `test/secret-schema-drift.test.ts` `a declared base model provider is enforced at boot, not just at deploy time`
      - 検査 TST-1090 `test/secret-schema-conformance.test.ts` `every runtime-validated core secret is provisionable through the CLI schema`
    - PRM-275 AMATE の本体が起動のときに確かめる秘密の値の名は、設定を入れる道具が本体に要ると決めた秘密の値の名と、過不足なくそろい、1 つの秘密の値を名指す決まりは 1 つだけで、2 つの決まりが同じモデルの鍵を求めても、その鍵を 1 度だけ名指し、道具の、AI の提供元ごとに使える、AI を動かす仕組みの表は、本体のモデルの一覧が出せるものとそろい、本番の本体の箱の型（Docker の像）は NODE_ENV=production を固定し（本番のときだけ秘密の値を確かめる所は、この行に頼る）、Porter（アプリを置く先のクラウド）を使う設定では Porter を使うための鍵が無いと、Fly（アプリを置く先のクラウド）の 1 つのアプリにまとめて公開する設定では、そのアプリとつなぐ相手の秘密の値が無いと名指す（上流）—— 変異 1 本、升 GRD-5・GRD-9
      - 検査 TST-1128 `test/secret-schema-drift.test.ts` `the standalone CLI and core agree on runtime-enforced core secret names`
      - 検査 TST-1129 `test/secret-schema-drift.test.ts` `each core secret is named by exactly one spec, so boot failures never repeat a name`
      - 検査 TST-1132 `test/secret-schema-drift.test.ts` `deploy/core/Dockerfile pins NODE_ENV=production — the "production" secret gate is load-bearing on that line`
      - 検査 TST-1133 `test/secret-schema-drift.test.ts` `both porter roles share PORTER_DEPLOY_API_TOKEN`
      - 検査 TST-1134 `test/secret-schema-drift.test.ts` `shared Fly publishing validates its private peer secret`
    - PRM-1028 parseProviderBaseUrl は「 https://gw.example.com/v1// 」を https://gw.example.com/v1 にし、URL でない値・ftp の URL・利用者とパスワードを持つ URL・query か fragment を持つ URL を断る。providerBaseUrlsFromEnv は ANTHROPIC_BASE_URL と OPENAI_BASE_URL を末尾の斜線を除いて読み、空白だけの OPENROUTER_BASE_URL は入れない。loadConfig も ANTHROPIC_BASE_URL と OPENAI_BASE_URL から同じように providerBaseUrls を作り、どちらも無ければ空にし、nope という OPENAI_BASE_URL を断る（上流）—— 変異 14 本、升 GRD-9
      - 検査 TST-2777 `test/provider-endpoints.test.ts` `parseProviderBaseUrl normalizes trailing slashes and whitespace`
      - 検査 TST-2778 `test/provider-endpoints.test.ts` `parseProviderBaseUrl rejects bad values`
      - 検査 TST-2779 `test/provider-endpoints.test.ts` `providerBaseUrlsFromEnv reads the three provider variables`
      - 検査 TST-2780 `test/provider-endpoints.test.ts` `loadConfig parses provider base URLs`
      - 検査 TST-2781 `test/provider-endpoints.test.ts` `loadConfig rejects an invalid provider base URL`
      - 検査 TST-2782 `test/provider-endpoints.test.ts` `loadConfig leaves provider base URLs empty when no override is set`
    - PRM-1032 永続のデータベースのある本番の設定で、loadConfig は MEMORY_STRATEGY の agent-only・改行の付いた agent-only・per-turn を agent-only と per-turn として読み、無ければ per-turn にし、scratch-promote・off・Agent-Only・bogus は「is not recognized」で断る（上流）—— 変異 4 本、升 GRD-9
      - 検査 TST-2788 `test/config.test.ts` `a memory switch the operator set is read past whitespace, and an unknown spelling is refused`
    - PRM-1034 loadConfig は PORTER_DEPLOY_API_TOKEN だけの SANDBOX_BACKEND porter を、PORTER_DEPLOY_PROJECT_ID を名指して断る。DEPLOY_PROVIDER porter・PORTER_CLUSTER_ID 3・PORTER_SANDBOX_TTL_SEC 120 なら読み込み、Porter のサンドボックスと Porter の配備は同じ鍵を使い、サンドボックスの寿命は 120 秒になる（上流）—— 変異 4 本、升 GRD-9
      - 検査 TST-2790 `test/config.test.ts` `SANDBOX_BACKEND=porter locates the API and shares the deploy provider's token`
    - PRM-1037 loadConfig は、SECURITY_SCREEN_CLASSIFIER proxy で proxy の変数が 1 つも無いと、SECURITY_SCREEN_PROXY_PROVIDER・SECURITY_SCREEN_PROXY_ENDPOINT・SECURITY_SCREEN_PROXY_TOKEN を名指して断る。3 つともあれば securityScreenProxy をその provider・endpoint・token にし、どれも無ければ undefined にする。proxy の分類器の無い SECURITY_SCREEN_PROXY_PROVIDER は断る。provider の Bad Provider・surface・origin・-leading・64 文字のものは断り、endpoint の http・利用者とパスワードを持つもの・fragment を持つもの・host が点で終わるものも断る。qm.config では、secretEnv.core.SECURITY_SCREEN_PROXY_TOKEN のある proxy の securityScreen は書いたとおりに読み、その秘密が無ければ断り、securityScreen の無いその秘密も断る。classifier sdk・mode shadow・backend の鍵・provider の Bad Provider・surface・origin・http の endpoint・余分な鍵も断る（上流）—— 変異 19 本、升 GRD-9
      - 検査 TST-2796 `test/config.test.ts` `agent security posture defaults to auto and validates named modes`
      - 検査 TST-2797 `cli/test/config.test.ts` `securityScreen declares one external proxy and requires secret-store routing`
    - PRM-1059 loadConfig は、どの場合も DEPLOY_PROVIDER "porter"、PORTER_DEPLOY_PROJECT_ID "7"、PORTER_DEPLOY_CLUSTER_ID "9"、PORTER_DEPLOY_API_TOKEN "tok" に場合ごとの変数を足したとき、次のように振る舞う。
  - PORTER_DEPLOY_APPS_DOMAIN "apps.example.com"、PORTER_DEPLOY_RUNNER_IMAGE "ghcr.io/x/runner:1"、PORTER_DEPLOY_VISIBILITY "private"、PORTER_DEPLOY_TTL_SEC "3600" を足すと、porterDeploy に { token: "tok", baseUrl: "https://dashboard.porter.run/api/v2/alpha/projects/7/clusters/9", runnerImage: "ghcr.io/x/runner:1", appsDomain: "apps.example.com", visibility: "private", ttlSec: 3600 } を返す。
  - 何も足さないと、deployAppsDomain は undefined で、"without an apps domain" を含む警告を出す（{ stored: undefined, warned: true }）。
  - PORTER_DEPLOY_APPS_DOMAIN "apps.example.com" と AWS_DEPLOY_GATE_SECRET "0123456789abcdef0123456789abcdef" を足すと、deployAppsDomain は "apps.example.com" になる。
  - PORTER_DEPLOY_APPS_DOMAIN "  " を足し、AWS_DEPLOY_GATE_SECRET を足さないと、何も足さないときと同じ結果になる。
  - DEPLOY_APPS_DOMAIN "apps.example.com" と AWS_DEPLOY_GATE_SECRET "0123456789abcdef0123456789abcdef" を足すと、porterDeploy.appsDomain は undefined になる。そこに PORTER_DEPLOY_APPS_DOMAIN "apps.other.example.com" を足すと "apps.other.example.com" になる。
  - PORTER_DEPLOY_VISIBILITY "internal" を足すと visibility は "internal" になり、そこに PORTER_DEPLOY_APPS_DOMAIN "apps.example.com" を足すと /PORTER_DEPLOY_APPS_DOMAIN/ で例外を投げる。（上流）—— 変異 10 本、升 GRD-9
      - 検査 TST-2845 `test/config.test.ts` `DEPLOY_PROVIDER=porter selects the Porter deploy provider and reads its env`
      - 検査 TST-2846 `test/config.test.ts` `an apps domain holding only whitespace behaves exactly like an unset one, in the warning and in what is stored`
      - 検査 TST-2847 `test/config.test.ts` `PORTER_DEPLOY_VISIBILITY=internal is accepted and refuses an apps domain`
      - 検査 TST-2848 `test/config.test.ts` `DEPLOY_APPS_DOMAIN is the one-var apps setup: it feeds the gate and defaults every provider's domain`
    - PRM-1063 parseMemoryProviderConfig は、提供元 "missing" への route を /unknown memory provider/、env が PRIVATE_NETWORK_ALLOWED_ORIGINS を持たないとき、MCP の提供元の url が "http://example.com:48081" のものを /HTTPS or a recognized private HTTP host/、memorable の route の capture "explicit" を /does not support capture "explicit"/、型 "memorable" の提供元の passEnv ["lower"] を /passEnv/、型 "memorable" の提供元の bin [] を /bin/ で投げる。putBrain は overlayIds に在る id "gbrain" を 409 と /MEMORY_PROVIDER_CONFIG/ で断る。resolveMemoryRegistry は、overlayIds に在る brain "acme-personal" への結び "p1" だけを持つ保存済みの記録を、routes [] と disabled [["p1", "id_taken"]] にする。（上流）—— 変異 7 本、升 GRD-9
      - 検査 TST-2883 `test/memory-provider-config.test.ts` `provider config rejects unknown providers and public cleartext MCP URLs`
      - 検査 TST-2884 `test/memory-provider-config.test.ts` `provider config rejects explicit capture on a memorable route`
      - 検査 TST-2885 `test/memory-provider-config.test.ts` `provider config rejects malformed passEnv names and empty bin`
      - 検査 TST-2886 `test/memory-registry.test.ts` `env provider ids are read-only and a stored collision disables the route`
    - PRM-1436 core は、SECRETS_BACKEND が aws で SECRETS_PREFIX が空のとき、また SECRETS_BACKEND が知らない値（試したのは vault）のとき、設定の読み込みを断り、エラーに設定の名前を書く（AMATE）—— 変異 2 本、升 GRD-9
      - 検査 TST-3545 `deploy/layers/amate/test/setting-text-values.test.ts` `core refuses SECRETS_BACKEND aws without a SECRETS_PREFIX and a SECRETS_BACKEND it does not know`
      - 検査 TST-3602 `deploy/layers/amate/test/setting-text-values.test.ts`
    - PRM-1438 SANDBOX_BACKEND が render のとき、loadConfig は、RENDER_SANDBOX_IMAGE が無ければその名前を書いて断り、タグの無いイメージも断り、タグと digest の付いたイメージはそのまま使う。ほかの sandbox を使う配備では、Render の鍵・作業場・RENDER_SANDBOX_IMAGE がそろったときだけ、Render を 2 つ目の提供元として使える（AMATE）—— 変異 4 本、升 GRD-9
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-3547 `test/config.test.ts` `The Render sandbox backend needs a tagged, digest-pinned RENDER_SANDBOX_IMAGE`
    - PRM-1439 loadConfig は、TRANSFER_STORE の s3 と local（前後の空白は無視する）をそのまま読み、空の値は local とする。S3・Local・aws・bogus は is not recognized と断り、s3 なのに S3_BUCKET が無いか空白だけのときも断る（AMATE）—— 変異 4 本、升 GRD-9
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-3548 `test/config.test.ts` `a byte-store name the config does not know is refused, never quietly answered with the local disk`
      - 検査 TST-3549 `test/config.test.ts` `an s3 byte store without a bucket is refused, never quietly answered with the local disk`
    - PRM-1442 loadConfig は、CORE_SIGNING_SECRET が十分に強ければ WORKSPACE_PROVISIONER_URL をそのまま使う。CORE_SIGNING_SECRET が空なら断り、配備そのもののモデルの鍵と一緒に置いたときも、その名前を挙げて断る（試したのは OPENAI_API_KEY と CODEX_AUTH_CREDENTIAL の組）（AMATE）—— 変異 3 本、升 GRD-9
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-3551 `test/config.test.ts` `a workspace provisioner needs a strong signing secret and no deployment model credentials`
    - PRM-2070 SANDBOX_BACKEND が render のとき、loadConfig は、前後の空白を除いた RENDER_SANDBOX_GROUP_ID を sandbox の group にし、sbg- で始まらない id は断る（AMATE）—— 変異 3 本、升 GRD-9
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-4658 `test/config.test.ts` `The Render sandbox backend needs a tagged, digest-pinned RENDER_SANDBOX_IMAGE`

## 升 GRD-10 に移した要件

- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-52 危ない指示と外への通信を止める**（上流）
    - PRM-1007 example.com を許し api.example.com を拒む egress の方針では、egress の判定は api.example.com に denied を、www.example.com に ok を返す。許可リストが空で bad.test が拒否されているときは、x.bad.test に denied を返して anything.test を許し、api.internal だけが許されているときは、example.com に not_allowlisted を返して api.internal を許す（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-2673 `test/egress-policy.test.ts` `egressDecision: a deny wins, including over an allowlisted host`
      - 検査 TST-2674 `test/egress-policy.test.ts` `egressDecision: empty allowlist = pure denylist mode (allow anything not denied)`
      - 検査 TST-2675 `test/egress-policy.test.ts` `egressDecision: a non-empty allowlist requires a match`
    - PRM-1008 判定が failed-open・strict・clean のチャンクの選別は、最初の 2 つのチャンクだけを分類して strict の判定を返し、clean と strict のチャンクについて 2 つずつの束で選別すると、後のチャンクを分類せずに strict を返す。2 つのチャンクのうち最初が failed-open か判定なしで 2 つ目が clean のときは、結果は decision auto で unscreened の印がつく（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-2676 `test/security-screen-chunks.test.ts` `a strict chunk wins over an earlier failed-open chunk and stops screening`
      - 検査 TST-2677 `test/security-screen-chunks.test.ts` `batches screen in parallel and stop after the batch holding a strict verdict`
      - 検査 TST-2678 `test/security-screen-chunks.test.ts` `a failed-open or missing verdict makes the whole result unscreened`
    - PRM-1043 loadConfig は、EGRESS_PROXY_URL https://egress.test で、sprites・e2b・modal・smolmachines・porter・agent37・render・managed-agents のサンドボックスにその proxy の URL を付ける。EGRESS_PROXY_EXEMPT_BACKENDS が e2b, smolmachines, do-managed-agents なら、その 3 つには付けず、modal には付ける。EGRESS_PROXY_URL が無ければ e2b に付けない。MODAL_EGRESS_PROXY_URL か DO_AGENTS_EGRESS_PROXY_URL だけなら「No longer read」と「Set EGRESS_PROXY_URL」で断り、smolmachines を外した SMOLMACHINES_EGRESS_PROXY_URL は「No longer read」で断る。EGRESS_PROXY_URL のある MODAL_EGRESS_PROXY_URL は読み込み、modal を EGRESS_PROXY_URL にし、「No longer read」を 1 回警告する。SANDBOX_BACKEND e2b を、EGRESS_PROXY_URL 無し・proxy あり・e2b を外す、の 3 通りで読み込むと、「has no egress proxy」を合わせて 2 回警告する（上流）—— 変異 8 本、升 GRD-10
      - 検査 TST-2815 `test/config.test.ts` `EGRESS_PROXY_URL forces every proxy-capable provider through the proxy unless exempted`
      - 検査 TST-2816 `test/config.test.ts` `a retired per-provider egress proxy setting stops boot only when EGRESS_PROXY_URL would leave that provider unproxied`
      - 検査 TST-2817 `test/config.test.ts` `a default sandbox backend left outside the egress proxy warns that it runs fail-open`
    - PRM-1479 GIT_SSH_COMMAND・GIT_PAGER・GIT_EXTERNAL_DIFF・PAGER・LESSOPEN に、ファイルを消すプログラムを入れて走らせる命令は、既定の方針で、そのプログラムを直に走らせるときと同じく承認が要る。害の無い値（PAGER=cat・EDITOR=vi）と、プログラムを指さない変数は通す（AMATE）—— 変異 2 本、升 GRD-10
      - 検査 TST-3601 `test/command-policy.test.ts` `a program named by an environment prefix is scanned, not treated as a value`
      - 検査 TST-3609 `test/command-policy.test.ts`
    - PRM-1486 既定の方針で承認が要る命令（rm -rf で試した）は、シェルに渡す二重引用符の中の 2 行目以降にあっても（bash -c・eval・echo から sh へのパイプ）、1 行で書いたときと同じく承認が要る（AMATE）—— 変異 1 本、升 GRD-10
      - 検査 TST-3609 `test/command-policy.test.ts`
      - 検査 TST-3623 `test/command-policy.test.ts` `a double-quoted script keeps its line breaks, so a command on a later line is seen`
    - PRM-1495 記録してある命令と設定の組み合わせでは、AI が打つ命令を止める決まりは、記録したときより、ゆるくならない（AMATE）—— 変異 2 本、升 GRD-10
      - 検査 TST-3655 `test/command-policy-ratchet.test.ts`
      - 検査 TST-3656 `test/command-policy-ratchet.test.ts` `the gate never loosens without the ratchet being re-recorded`
    - PRM-1529 既定の方針では、3 つの試験に並べた命令は承認が要る。シェルやほかの実行役に読ませるためにパイプへ直に書いた危ない命令、シェルに読ませるために here-string へ直に書いた危ない命令、取ってきた物を実行役へ流すパイプ、同じ命令の中で決めた変数にシェル・命令の名・文を入れて使う形である。並べたパイプには、段が否定つきの物、まとまり・繰り返し・条件の中にある物、間に別の段を挟んだ物を含む。数える・並べる・表示するだけなど、試験に並べた害の無いパイプは通す（AMATE）—— 変異 9 本、升 GRD-10
      - 検査 TST-3609 `test/command-policy.test.ts`
      - 検査 TST-3764 `test/command-policy.test.ts` `a pipeline stage wrapped in !, a subshell, braces, a loop, or a conditional is read the same as the bare stage`
      - 検査 TST-3765 `test/command-policy.test.ts` `literal stdin executed by a shell and simple command variables stay inside the gate`
      - 検査 TST-3766 `test/command-policy.test.ts` `text and command names held in variables are read as the values they were given`
    - PRM-1533 AI がつなげる外の相手は、その場にいる人に合わせて狭まる。誰もいなければ全部断る。1 人なら、組織の許しとその人の許しを合わせる。複数人なら、全員の制限の内にある相手だけが残り、断る相手と「内側のネットワークへ出ない」は足し合わせる。外への中継の設定には、許しの確かめを通った住所を運ぶ見出しと、元の宛先へつなぐ形があり、名前を自分で引き直す中継は無い（上流）—— 変異 3 本、升 GRD-10
      - 検査 TST-3790 `test/audience-floor.test.ts` `audienceEgressFloor fails closed for an empty audience while keeping org/context denies`
      - 検査 TST-3791 `test/audience-floor.test.ts` `audienceEgressFloor combines single-principal scopes and narrows multi-principal reaches`
      - 検査 TST-3792 `test/audience-floor.test.ts` `audienceEgressFloor preserves restrictions across unrestricted, wildcard, and disjoint audiences`
      - 検査 TST-3793 `test/egress-proxy-config.test.ts` `the egress data plane dials only the address vetted by authorization`
    - PRM-1537 大きさの上限を付けて読む外からの返事は、上限に収まれば、分かれて届いても全部読める。上限より大きいと名乗る返事は断り、届く途中で上限を越えた返事は、断って流れを取り消す（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-3830 `test/util-bytes.test.ts` `readBoundedText returns the whole body when it fits, across chunk boundaries`
      - 検査 TST-3831 `test/util-bytes.test.ts` `readBoundedText refuses a declared oversize body before reading it`
      - 検査 TST-3832 `test/util-bytes.test.ts` `readBoundedText stops reading and cancels the stream once it passes the cap`
    - PRM-1538 命令の文に引用符で包んで入れた文字は、そのまま命令に届く。試した場合では、一重の引用符、命令を差し込む記号、区切りの記号、改行、空の文字が、入れたとおりに出てくる（上流）—— 変異 1 本、升 GRD-10
      - 検査 TST-3833 `test/util-shell.test.ts` `shq: plain, embedded-quote, and hostile inputs round-trip through a real shell`
      - 検査 TST-3834 `test/util-shell.test.ts` `shq: golden form matches the pre-consolidation escaping`
    - PRM-1547 外の選別の係が返した点が、しきい値を越えれば危ない文として扱い、下なら扱わない。長い文は、少しずつ重ねて分けて送り、字の途中では切らない。形の崩れた返事と HTTP の失敗は、通ったとせずに失敗とする（上流）—— 変異 3 本、升 GRD-10
      - 検査 TST-3858 `test/security-screener.test.ts` `the security screen proxy sends the neutral classifier contract and maps its scores`
      - 検査 TST-3859 `test/security-screener.test.ts` `the security screen proxy classifies long input in overlapping bounded windows`
      - 検査 TST-3860 `test/security-screener.test.ts` `the security screen proxy keeps Unicode chunk boundaries well formed`
      - 検査 TST-3861 `test/security-screener.test.ts` `the security screen proxy rejects malformed responses and HTTP failures`
    - PRM-1548 外の選別の係への求めは、決まった枠の中で終わる。混んでいると断られたら期限の中で試し直し、1 つの部分がだめと決まれば文全体の失敗とする。大きさの上限を越える返事と文は断り、時間を過ぎた求めは終える（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-3862 `test/security-screener.test.ts` `the security screen proxy retries throttled requests within its deadline`
      - 検査 TST-3863 `test/security-screener.test.ts` `the security screen proxy aborts sibling chunks after a terminal failure`
      - 検査 TST-3864 `test/security-screener.test.ts` `the security screen proxy bounds response size and request time`
      - 検査 TST-3865 `test/security-screener.test.ts` `the security screen proxy accepts concurrent classifications and rejects oversized work`
    - PRM-1549 選別を「見るだけ」にすると、文はすぐに通り、判定は届いた時に監査の記録に残る。止めるはずだった文は、止めるはずだったと記録する（上流）—— 変異 1 本、升 GRD-10
      - 検査 TST-3866 `test/security-screener.test.ts` `observed screening returns immediately and audits each verdict once it settles`
    - PRM-1556 選別の係が命令の出力を止めたとき、会話に残す道具の結果にその出力は載らず、人に解放してよいかを尋ねる。「この会話のあいだ」と「いつも」の許しは、1 回だけ解放できるという理由を付けて断る。1 回の許しでは、取っておいた出力を、命令を走らせ直さずに AI へ渡す。その許しは 2 つめの会話には効かず、そちらは改めて承認を尋ねる（上流）—— 変異 3 本、升 GRD-10
      - 検査 TST-3880 `test/screening-release.test.ts` `auto: real wrapper releases exact saved output without rerunning or widening permissions`
      - 検査 TST-3881 `test/screening-release.test.ts` `strict: real wrapper releases exact saved output without rerunning or widening permissions`
    - PRM-1557 安全の構えが auto のとき、命令の出力の選別が失敗しても時間切れになっても、出力は「選別していない」という印を付けて渡す。監査の記録には、選別が失敗したことと、出力を通したことの両方が残る（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-3882 `test/screening-release.test.ts` `real tool output is marked and audited when the proxy errors`
      - 検査 TST-3883 `test/screening-release.test.ts` `real tool output is marked and audited when the proxy timeouts`
    - PRM-1558 命令の長い出力を分けて選別するとき、どの部分にも、いまの頼みの文と、頼んだのが人か自動かを付けて選別の係に送り、前の頼みの文は付けない。Web・Slack・AI の群れ（swarm）のどこから来た頼みでも同じ。部屋の話題と、返事の届け先の候補の名も選別する（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-3884 `test/security-screen-context.test.ts` `HTTP web tool screening carries current request on every output chunk`
      - 検査 TST-3885 `test/security-screen-context.test.ts` `HTTP slack tool screening carries current request on every output chunk`
      - 検査 TST-3886 `test/security-screen-context.test.ts` `HTTP swarm tool screening carries current request on every output chunk`
    - PRM-1718 1 回だけ承認された命令が、その会話の計算機の用意ができていないために動けなかったとき、その承認は使われたことにならない。同じ回の中で次に試すと、聞き直さずに動き、その次はまた承認を求める（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-4172 `test/execute-approval-provision-retry.test.ts` `an approved command whose computer is not ready yet keeps its one-time approval for the retry`
    - PRM-1809 本人だけの会話では、組織・本人のチーム・本人のそれぞれに断ると決めた相手先を、全部断る。チャンネルでは、そのチャンネルに許した相手先と断った相手先も効く（上流）—— 変異 4 本、升 GRD-10
      - 検査 TST-4297 `test/resolution.test.ts` `egress floor includes the actor's team-scope denylist (resolved to the per-turn token)`
      - 検査 TST-4298 `test/resolution.test.ts` `egress floor includes the conversation scope policy for shared rooms`
    - PRM-1810 チャンネルの 2 人に共通して許された相手先が無いとき、AI の部屋に渡る通信の札に載るのは、本体の住所だけになる。1 人でも内側の網へ出てはいけない人がいれば、札はチャンネル全体についてそう書く（上流）—— 変異 2 本、升 GRD-10
      - 検査 TST-4299 `test/resolution.test.ts` `multi-user resolution narrows egress and fails closed on disjoint allowlists`
    - PRM-1811 本人の安全の構えが組織の構えより厳しければ、本人だけの会話では本人の構えが効く。道具の呼び出しに決まりとして承認を求めるのは、strict の構えだけ。文の選別は配備の設定どおりに行うが、dangerous の構えでは、止める設定でも見るだけになる（上流）—— 変異 4 本、升 GRD-10
      - 検査 TST-4300 `test/resolution.test.ts` `resolution carries the durable effective security posture`
      - 検査 TST-4301 `test/resolution.test.ts` `deployment screening mode is capped only by dangerous posture`
- 掛かる業務の節: REQ-156 運用（起動・監視・エラーと監査の記録）
  - **REQ-57 エラーの報告は、利用者の情報を外の業者に出さない**（AMATE）
    - PRM-67 Sentry に送るエラーと時間の報告は、例外の文、原因、追加のデータ、生の URL、ユーザー、組織を含まない（AMATE）—— 変異 7 本、升 GRD-10
      - 検査 TST-349 `test/error-reporting.test.ts`
      - 検査 TST-350 `test/error-reporting.test.ts` `real SDK sends one redacted exception when captured and logged, plus a classified record`
      - 検査 TST-351 `test/error-reporting.test.ts` `error event allowlist excludes content, credentials, paths and ambient scope`
      - 検査 TST-352 `plugins/web-ui/test/browser-errors.test.ts` `SDK processing failures cannot bypass browser event redaction`
      - 検査 TST-353 `test/request-timing.test.ts` `core requests are named by route template and carry no URL, query or header values`
      - 検査 TST-354 `plugins/web-ui/test/browser-timing.test.ts` `real browser SDK sends sanitized page load and request timings when sampled`
      - 検査 TST-355 `test/error-reporting.test.ts` `operator error records retain local details and send one classified event after safe logging`
      - 検査 TST-356 `test/error-reporting.test.ts` `reportFailure sends one classified event per distinct failure and skips cancellations and recorded errors`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-64 外への通信は、クラウドの管理用の住所や内部の住所に届かない**（上流）
    - PRM-94 クラウドの管理用の住所（IMDS・link-local・メタデータの名前）は、通行証が無くても、開いた方針でも止める（上流）—— 変異 1 本、升 GRD-10
      - 検査 TST-436 `test/egress-authz.test.ts` `isNeverAllowedIp covers IMDS, 169.254/16, fe80::/10, v4-mapped, IPv6 cloud metadata, loopback, NAT64 forms and Tailscale and Alibaba addresses`
      - 検査 TST-437 `test/egress-authz.test.ts` `IMDS + link-local + cloud metadata + localhost names are denied even tokenless / with open policy`
    - PRM-95 名前を引いた先が止める住所や自分自身（loopback）なら止める。書き方を変えた住所でも止める（上流）—— 変異 1 本、升 GRD-10
      - 検査 TST-438 `test/egress-authz.test.ts` `a name RESOLVING to link-local / denied IP is denied (rebind guard)`
      - 検査 TST-439 `test/egress-authz.test.ts` `loopback destinations are denied even under an open policy, by literal and by resolved IP`
      - 検査 TST-440 `test/egress-authz.test.ts` `isNeverAllowedIp catches non-canonical spellings of blocked addresses`
    - PRM-1441 loadConfig は、PRIVATE_NETWORK_ALLOWED_ORIGINS が未設定なら内部の住所を 1 つも許さず、設定すれば、コンマで区切って並べた住所だけを許す。利用者名とパスワードを含む項目があれば読み込みを止め、エラーには何番目の項目かと住所だけを書き、利用者名もパスワードも出さない（AMATE）—— 変異 4 本、升 GRD-10
      - 検査 TST-3346 `test/config.test.ts`
      - 検査 TST-3550 `test/config.test.ts` `PRIVATE_NETWORK_ALLOWED_ORIGINS is parsed at startup and a bad entry stops core without echoing it`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-65 通行証の無い・偽の・期限切れの通信と、名前を引けない通信は、止める側に倒れる**（上流）
    - PRM-96 通行証の無い通信は既定で止め、偽・宛先違い・期限切れの通行証も止める（上流）—— 変異 1 本、升 GRD-5・GRD-10
      - 検査 TST-441 `test/egress-authz.test.ts` `NO token asks for proxy credentials by default and is audited as unknown`
      - 検査 TST-442 `test/egress-authz.test.ts` `wrong-secret / wrong-audience / expired presented tokens fail closed`
    - PRM-97 名前を引けなかった通信は止める（上流）—— 変異 1 本、升 GRD-5・GRD-10
      - 検査 TST-443 `test/egress-authz.test.ts` `DNS failure => fail closed (403)`
    - PRM-1446 ORG_ID が無く CORE_ORG_ID があるとき、外への通信の門は、その組織に出した通行証に 200、別の組織に出した通行証に 403 を返す。どちらも無いときは、組織を問わず、正しい通行証に 200 を返す（上流）—— 変異 3 本、升 GRD-10
      - 検査 TST-3557 `test/egress-authz.test.ts` `egress authz enforces CORE_ORG_ID when set and allows tokens when no org env is set`
- 掛かる業務の節: REQ-43 作業場と道具（サンドボックス・ファイル）
  - **REQ-93 作業場の中からは、作業場の外のファイルと、許していない外の宛先には届かない**（上流）
    - PRM-160 作業場のファイルを読む・書く・送る・公開するとき、上の階層へ上がる「..」を含む名前は断られ、作業場の外のファイルを読む前に止まる（上流）—— 変異 1 本、升 GRD-1・GRD-10
      - 検査 TST-641 `test/exec-file-ops.test.ts` `posixJoin rejects parent path segments`
      - 検査 TST-642 `test/smolmachines-sandbox.test.ts` `read and write refuse parent path segments before any provider request`
      - 検査 TST-643 `test/surface-post-files.test.ts` `collectNamedOutbound: rejects parent traversal before reading outside the workspace`
      - 検査 TST-644 `test/surface-post-files.test.ts` `surface post rejects traversal before provisioning or staging any attachment`
      - 検査 TST-645 `test/publish-primitive.test.ts` `publish rejects parent traversal before listing outside the workspace`
    - PRM-161 外への通信を絞る設定では、作業場は許した宛先にだけ通じるように作られ、AI が渡した中継（プロキシ）の設定は使われず、絞れていると確かめられない作業場と、通信の決まりが変わる前に止めてあった作業場は、そのまま使われない（上流）—— 変異 1 本、升 GRD-5・GRD-10
      - 検査 TST-646 `test/smolmachines-sandbox.test.ts` `a configured egress proxy allow-lists only the proxy host at create and injects the proxy env`
      - 検査 TST-647 `test/smolmachines-sandbox.test.ts` `force-through fails closed on a machine that was created with open networking`
      - 検査 TST-648 `test/smolmachines-sandbox.test.ts` `an egress proxy url without a hostname is rejected at creation, never fail-open`
      - 検査 TST-649 `test/sprites-sandbox.test.ts` `force-through strips agent-supplied proxy vars`
      - 検査 TST-650 `test/sprites-sandbox.test.ts` `proxy migration rejects mismatched provider policy and invalid configuration`
      - 検査 TST-651 `test/superserve-sandbox.test.ts` `a paused sandbox under a different egress policy is destroyed and replaced, never resumed`
    - PRM-1057 loadConfig は、{} では spritesSandbox.egressProxyAdditionalUrls に undefined を返す。EGRESS_PROXY_URL "https://primary.example.com" と SPRITES_EGRESS_PROXY_ADDITIONAL_URLS " https://old.example.com, ,https://next.example.com " を与えると、egressProxyUrl に "https://primary.example.com"、egressProxyAdditionalUrls に ["https://old.example.com", "https://next.example.com"] を返す。（上流）—— 変異 3 本、升 GRD-10
      - 検査 TST-2842 `test/config.test.ts` `Sprites proxy transition URLs are optional and parsed independently of the primary`

## 層の決まり

- **REQ-33 上流との同期**（AMATE）
  - **REQ-31 版の入れ替え（新しい版の AMATE を起こし、古い版から仕事を引き継ぐこと）と観測**（AMATE）
    - PRM-29 入れ替えは未観測の項目を残し、次のカナリア実行がそれを名指す（AMATE）—— 変異 4 本
      - 検査 TST-27 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh`
      - 検査 TST-79 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `入れ替えた版の借りが無い`
      - 検査 TST-80 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `前の本番の借りを鳴らさない`
      - 検査 TST-81 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `obs-fails`
      - 検査 TST-82 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `obs-ro`
      - 検査 TST-83 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `巻き戻した先の借りが無い`
      - 検査 TST-84 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `obs-absent`
    - PRM-51 myqm-ops の canary 自己試験の約束が成り立つ（赤い門や死んだ面があれば、本番が新しい版のまま残らない）（AMATE）—— 変異 58 本
      - 検査 TST-40 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh`
      - 検査 TST-220 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**門が赤なら動いている木を 1 度も動かさない**`
      - 検査 TST-221 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `門が rc=1 なら動いている木を動かさない`
      - 検査 TST-222 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**rc=1 を記録していない。上の`
      - 検査 TST-223 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**記録しない。**壊れた lock の版を見張りの間隔ごとに永久に打ち続ける`
      - 検査 TST-224 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**在る依存を動かした**`
      - 検査 TST-225 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `門が緑で約束も満ちれば、入れ替えて再起動する`
      - 検査 TST-226 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `見出しに約束の値があれば入れ替える`
      - 検査 TST-227 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `送り先が約束の先頭で始まれば入れ替える`
      - 検査 TST-228 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**外部 module script しか無い面でも、取りに行って判定する**`
      - 検査 TST-229 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**インラインの type="module" を JS として数える**`
      - 検査 TST-230 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**type="application/json" は JS として数えない**`
      - 検査 TST-231 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `本線が進んだのに入れ替えない`
      - 検査 TST-232 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**見出しに約束の値が無ければ入れ替えない**`
      - 検査 TST-233 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**約束が「名前=値」でなければ入れ替えない**（見出しは在っても）`
      - 検査 TST-234 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**別の所へ送っていれば入れ替えない**（サインインが IdP を通らない）`
      - 検査 TST-235 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**巻き戻しが、戻す先の版が出さない見出しの約束で止まった**`
      - 検査 TST-236 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**rc=2 を版の欠陥として記録した。人が MYQM_RETRY=1 を打つまで締め出される**`
      - 検査 TST-237 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**締め出した。**網の一時不調でその版が永久に打てなくなる`
      - 検査 TST-238 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**環境の失敗で版を締め出した。**人が MYQM_RETRY=1 を打つまで止まる`
      - 検査 TST-239 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**走らせられなかっただけの版を締め出した。**同じ形が致命 3 だった`
      - 検査 TST-240 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**判定が出ていないことと、その rc を名指しする**`
      - 検査 TST-241 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**指す先が無い置き場で門を走らせた。**check-all.sh はこの状態でも`
      - 検査 TST-242 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**launchctl の一時失敗で版を締め出した**`
      - 検査 TST-243 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**新しい版の口は 200 でも、配られた script が壊れていれば戻す**`
      - 検査 TST-244 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `壊れた面を名指しする`
      - 検査 TST-245 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `失敗を記録しない`
      - 検査 TST-246 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**外部 module script が壊れていれば戻す**`
      - 検査 TST-247 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `壊れた外部 script を名指しする`
      - 検査 TST-248 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**巻き戻したのに依存が新しい版のまま**`
      - 検査 TST-249 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**巻き戻し先に戻っていない**`
      - 検査 TST-250 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `巻き戻せたことを名指しする`
      - 検査 TST-251 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `門の木が残っている`
      - 検査 TST-252 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**木が漏れた**`
      - 検査 TST-253 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `取れない外部 script を名指しする`
      - 検査 TST-254 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `空の script を名指しする`
      - 検査 TST-255 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**json-has の 4 語目が無ければ、緑に倒れず赤にする**`
      - 検査 TST-256 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `何を含むべきか書かれていないと言う`
      - 検査 TST-257 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `入れ替え先を 2 つ渡したら止まる`
      - 検査 TST-258 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `共有の置き場が無いときは門を走らせずに止まる`
      - 検査 TST-259 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**0 byte の外部 script を「通る」と読まない**`
      - 検査 TST-260 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**script が 1 本も無い面を緑と読まない**`
      - 検査 TST-261 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `が無いことを名指しする`
      - 検査 TST-262 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `本線と同じなのに動いた`
      - 検査 TST-263 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `既に落ちた版をもう一度試した`
      - 検査 TST-264 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `繰り返さない理由を言う`
      - 検査 TST-265 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**門の木が動いている木の node_modules を借りている。**その木で建てたものは読まれない`
      - 検査 TST-266 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**動いている木で npm ci を打った**`
      - 検査 TST-267 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**新しい版の依存が入っていない**`
      - 検査 TST-268 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `どの lock が変わったかを名指しする`
      - 検査 TST-269 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**「plugins/日本 語」の依存が入っていない。**引用された path が走査から黙って消えている`
      - 検査 TST-270 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**依存ゼロのまま残った**`
      - 検査 TST-271 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `戻したことを名指しする`
      - 検査 TST-272 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**古い方を入れた。**HEAD は新しい版なのに依存が合わず、以後どの走行も直さない`
      - 検査 TST-273 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**MYQM_SELF_* が子に漏れている**`
      - 検査 TST-274 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `入れ忘れた root が在る`
      - 検査 TST-275 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `入れた本数を数えて言う`
      - 検査 TST-276 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**prepare が走る形で npm ci を打った。**husky が動いている木の .git/config に書く`
      - 検査 TST-277 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**中途半端な dir が残った**`
      - 検査 TST-278 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `入れ替えが落ちたことを名指しする`
      - 検査 TST-279 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**lock が消えた版で入れ替えが詰まった**`
      - 検査 TST-280 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**外部 script が取れなければ戻す**`
      - 検査 TST-282 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**docs が実装に無いものを名指ししている**`
      - 検査 TST-283 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**docs の本数が腐っている**`
      - 検査 TST-284 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**host の門に渡した範囲が違う**`
      - 検査 TST-285 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**full の門に渡した範囲が違う**`
      - 検査 TST-286 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_canary.sh` `**この走行が本物の状態置き場を書き換えた**`
    - PRM-52 myqm-ops の observe 自己試験の約束が成り立つ（未観測の項目は、その sha の記録が 1 つ付くまで名指される）（AMATE）—— 変異 10 本
      - 検査 TST-27 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh`
      - 検査 TST-287 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `借りを鳴らさない`
      - 検査 TST-288 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `別の sha の観測を受けた`
      - 検査 TST-289 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `形の崩れた観測を受けた`
      - 検査 TST-290 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `記録が違う`
      - 検査 TST-291 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `記録した後も借りが残る`
      - 検査 TST-292 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `重なった借りの言い方が違う`
      - 検査 TST-293 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `置き場が無いのに借りが無いと読んだ`
      - 検査 TST-294 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_observe.sh` `既定の置き場が canary とずれている`
    - PRM-53 myqm-ops の preflight 自己試験の約束が成り立つ（足りない道具・版・場所は、手順を動かす前に失敗する）（AMATE）—— 変異 12 本
      - 検査 TST-41 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh`
      - 検査 TST-295 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `**版が下限に届かなければ不合格**（在るだけで合格にしない）`
      - 検査 TST-296 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `要る道具が無ければ不合格`
      - 検査 TST-297 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `任意の道具が無くても合格（そう名指しする）`
      - 検査 TST-298 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `**任意でも、在るのに下限を満たさなければ不合格**`
      - 検査 TST-299 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `同梱の実装が欠けていれば不合格`
      - 検査 TST-300 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `場所が分からなければ不合格`
      - 検査 TST-301 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `**要求が無いことを満たしたと読まない**`
      - 検査 TST-302 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `層の門は、場所が渡されないときは確かめられないと名指しする`
      - 検査 TST-303 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `要求の表が無ければ rc=2 で止まる`
      - 検査 TST-304 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `要求を全部満たせば合格`
      - 検査 TST-1289 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `**node_modules が別の木への symlink か、lock の在る dir（plugin・cli）に無ければ不合格**`
      - 検査 TST-1290 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_preflight.sh` `**connector SDK が組まれていなければ不合格**`
    - PRM-54 myqm-ops の visible-english 自己試験の約束が成り立つ（未翻訳の英語は数え、名前は数えない）（AMATE）—— 変異 7 本
      - 検査 TST-42 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_visible_english.sh`
      - 検査 TST-305 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_visible_english.sh` `拾い方が違う`
      - 検査 TST-306 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_visible_english.sh` `名前を英語と数えた`
      - 検査 TST-307 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_visible_english.sh` `数え方が違う`
      - 検査 TST-308 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_visible_english.sh` `ブラウザの外で null でない`
    - PRM-264 入れ替えの後の点検は、本体の口（http://127.0.0.1:8080/healthz）、外から入る入口の口（http://127.0.0.1:8000/healthz）、公開の URL（https://qm-core.fly.dev/healthz）の、生きているかの問い合わせ（/healthz）を順に尋ね、入口の口の番号（PUBLIC_PORT）が無いと尋ねる先を決めずに失敗し、どれかが健康でない答えを返すと、そのアドレスと答えの番号（503 など）を名指して失敗する（上流）—— 変異 3 本
      - 検査 TST-1093 `test/postdeploy-smoke.test.ts` `deployed staging smoke reaches core's API, its public front door, and the public URL`
      - 検査 TST-1094 `test/postdeploy-smoke.test.ts` `deployed staging health rejects an unhealthy service`
    - PRM-265 入れ替えの後の点検は、組織の管理者として設定された 1 人目の人の名前で求めを出し、組織の管理者が設定されていないと始めず、求めには、本番の AMATE の本体が確かめるのと同じ形の本人の署名を付け、その署名は、本人の署名の秘密の値で確かめると、その管理者の名前として読める（上流）—— 変異 1 本、升 GRD-1
      - 検査 TST-1095 `test/postdeploy-smoke.test.ts` `deployed API smoke uses a configured real org admin`
      - 検査 TST-1096 `test/postdeploy-smoke.test.ts` `deployed API smoke proves the production portal-identity boundary`
    - PRM-266 入れ替えの後の点検は、AI との会話を、読むだけで覚え書きを残さない形で 1 度始め、AI の返事が決めた文と違うとき、会話を始める求めが失敗を表す答えの番号を返したとき、会話の題名が 60 秒のうちに付かないときは失敗し、60 秒を過ぎてから付いた題名も失敗と数え、題名を読む求めが止まると打ち切り、題名が付いてから、その会話のエラーの一覧を確かめ、成功しても失敗しても、点検のために作った会話をしまう（会話の一覧から外す）（上流）—— 変異 1 本、升 GRD-1・GRD-8
      - 検査 TST-1097 `test/postdeploy-smoke.test.ts` `live session smoke proves a model turn, persistence, title, error log, and cleanup`
      - 検査 TST-1098 `test/postdeploy-smoke.test.ts` `live session smoke waits for a background worker title before checking errors and archiving`
      - 検査 TST-1099 `test/postdeploy-smoke.test.ts` `live session smoke aborts a hung first title read and still archives`
      - 検査 TST-1100 `test/postdeploy-smoke.test.ts` `live session smoke rejects a title returned after the deadline`
    - PRM-267 動いている版の点検の求め（入れ替えの手順が、新しい版の AMATE の本体に、AI との会話を試させる求め）は、点検が済むと application/x-ndjson で ok と求めの番号と答えた版（deploymentId）をそのまま返し、同じ求めの番号の 2 度目は 409 で断り、求めた側がつながりを切っても点検を 1 つしか動かさず（その間の次の求めは 409）、点検の途中で新しい版が追い越すと deployment_smoke_superseded と答え、点検が失敗すると deployment_smoke_failed と答えて失敗の生の文を答えに載せない（上流）—— 変異 2 本、升 GRD-1
      - 検査 TST-1101 `test/deployment-live-smoke-routes.test.ts` `live smoke returns exact identity and rejects request replay`
      - 検査 TST-1102 `test/deployment-live-smoke-routes.test.ts` `live smoke keeps singleflight through client disconnect and cleanup`
      - 検査 TST-1103 `test/deployment-live-smoke-routes.test.ts` `live smoke fails when a newer build supersedes it mid-check and never returns raw errors`
    - PRM-1512 先に作っておいた画面の部品は、いまの版から作ったものだけが使われる。ちがう版のものや、半分だけのものは捨てられる（AMATE）—— 変異 3 本
      - 検査 TST-3714 `deploy/layers/amate/test/prebuilt-restart.test.ts`
      - 検査 TST-3715 `deploy/layers/amate/test/prebuilt-restart.test.ts` `a bundle built from another commit is thrown away and the live build is left for the restart to redo`
      - 検査 TST-3716 `deploy/layers/amate/test/prebuilt-restart.test.ts` `half a bundle is not adopted, and nothing is adopted when none was built`
    - PRM-2078 DB に、並べて走らせてよいという印が付いていて誤りを受け止める plpgsql の関数があると、入れ替えの後の点検は、その関数を名指して失敗し、印の無い関数では失敗しない。索引作りが途中で止まって壊れた索引が残っていると、その索引を名指して失敗する（AMATE）—— 変異 3 本
      - 検査 TST-4675 `test/postdeploy-database-check.test.ts`
      - 検査 TST-4676 `test/postdeploy-database-check.test.ts` `the check after a swap fails and names a parallel-safe function that catches errors, or a broken index`
  - **REQ-32 DB（データベース。AMATE では Postgres）の移行（DB の表の形を、新しい版に合わせて変える手順）を壊さない**（AMATE）
    - PRM-5 木が固定した migration の checksum は書き換えず、足すだけにする（AMATE）—— 変異 3 本、升 GRD-7
      - 検査 TST-5 `deploy/layers/amate/test/migration-checksum-ancestry.test.ts`
      - 検査 TST-98 `deploy/layers/amate/test/migration-checksum-ancestry.test.ts` `a released migration's checksum is never edited or removed, only added to`
      - 検査 TST-99 `deploy/layers/amate/test/migration-checksum-ancestry.test.ts` `the ledger holds every migration the tree declares`
      - 検査 TST-100 `deploy/layers/amate/test/migration-checksum-ancestry.test.ts` `an edited and a removed migration are both caught`
    - PRM-1506 本番のデータベースに当てた変更と、これから出す版の変更がちがうと、入れかえの前の検査は赤になる。読めなかったときは「合っている」と言わない（AMATE）—— 変異 2 本
      - 検査 TST-3695 `deploy/layers/amate/test/check-migration-drift.test.ts`
      - 検査 TST-3696 `deploy/layers/amate/test/check-migration-drift.test.ts` `a changed checksum is drift and stops the swap with 1`
      - 検査 TST-3697 `deploy/layers/amate/test/check-migration-drift.test.ts` `a checksum that differs only in its padding is drift, as the core compares it`
      - 検査 TST-3698 `deploy/layers/amate/test/check-migration-drift.test.ts` `a database that cannot be read ends with 3`
      - 検査 TST-3699 `deploy/layers/amate/test/check-migration-drift.test.ts` `psql that fails after printing every row ends with 3, not agreement`
    - PRM-1507 うちで足した表は、先にあった本番のデータベースでも、新しく作ったデータベースでも、同じ形になる（AMATE）—— 変異 0 本
      - 検査 TST-3700 `deploy/layers/amate/test/fork-schema-names.test.ts`
    - PRM-1536 人の番号をメールの住所に替える移行では、試しの走行は表の行を元のまま残す。書き込む走行では、表の行も、鍵と値の記録も移り、250 件でも全部移る。鍵と値の記録は、移し先に違う中身が先にあれば両方を残し、手で合わせるよう知らせる。表の行は、移し先が先に埋まっていれば古い行を消し、移し先の行を残す。途中で落ちた後の走り直しは、同じ中身の余りだけを消す。ほかの接続があるうちは断り、進めると指定したときだけ動く（上流）—— 変異 2 本
      - 検査 TST-3823 `test/migrate-principals.test.ts` `dry run reports but writes nothing`
      - 検査 TST-3824 `test/migrate-principals.test.ts` `re-keys relational columns and kv rows (id + json payload)`
      - 検査 TST-3825 `test/migrate-principals.test.ts` `relational re-key deletes the old row when the email row already exists (PK collision)`
      - 検査 TST-3826 `test/migrate-principals.test.ts` `kv re-key never clobbers different data already under the email id`
      - 検査 TST-3827 `test/migrate-principals.test.ts` `kv re-run after a crash between insert and delete cleans up the redundant old row`
      - 検査 TST-3828 `test/migrate-principals.test.ts` `kv pass streams in batches — rows beyond one batch are all re-keyed`
      - 検査 TST-3829 `test/migrate-principals.test.ts` `apply refuses while another client is connected; dry run only warns`
    - PRM-1552 アプリのサインインが前に作った仕事に印を付ける DB の移行は、後でアプリに結ばれた名前で作ったループを、アプリの物と印し、自動の出荷を止めて待たせ、出荷の許しをシステムの名で取り消す。もともとアプリの物と印のあるループの自動の出荷は、そのまま残す（上流）—— 変異 0 本
      - 検査 TST-3874 `test/postgres-hold-bot-loop-ships-migration.test.ts` `0001-mark-earlier-links marks and holds earlier work of linked app sign-ins without re-holding unrelated bot loops`
  - **REQ-34 core の変更はパッチが持つ**（AMATE、retired）
  - **REQ-35 上流の取り込み**（AMATE）
    - PRM-26 sync.sh --check は、その同期で上流が足したか変えたすべてのテストファイルを動かす（AMATE）—— 変異 10 本
      - 検査 TST-24 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh`
      - 検査 TST-61 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `fork の形の src を読む上流の試験が走っていない`
      - 検査 TST-62 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `src の外の file を読む試験を拾っていない`
      - 検査 TST-63 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `fork の形の src を読む上流の試験が走っていない`
      - 検査 TST-68 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `上流が足したか変えた試験の一部しか走らせていない、または数を出していない`
      - 検査 TST-321 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `上流が触れた plugin の、fork だけが持つ試験を走らせていない`
      - 検査 TST-348 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `DB の宛先が点検の回す試験に見えた`
      - 検査 TST-357 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `約束の台帳が名指す web-ui の試験を回していない`
      - 検査 TST-358 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `台帳を引けないのに黙った`
      - 検査 TST-362 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `台帳の file が木に無いのに名指さない`
      - 検査 TST-363 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `名指していない変数が点検の回す試験に見えた`
      - 検査 TST-364 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `立っている Docker の変数が届かないか、立っていない変数が空で届いた`
    - PRM-30 sync.sh は未観測の項目を名指し、その上に同期を始めない（AMATE）—— 変異 2 本
      - 検査 TST-24 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh`
      - 検査 TST-85 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `記録が見えないことを言わない`
      - 検査 TST-86 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `点検が観測の借りを鳴らさない`
      - 検査 TST-87 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `観測の借りがあるのに取り込みを始めた`
    - PRM-46 myqm-ops の sync 自己試験の約束が成り立つ（merge、check、印、衝突、名指しの試験が在る）（AMATE）—— 変異 19 本
      - 検査 TST-24 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh`
      - 検査 TST-61 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `fork の形の src を読む上流の試験が走っていない`
      - 検査 TST-62 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `src の外の file を読む試験を拾っていない`
      - 検査 TST-68 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `上流が足したか変えた試験の一部しか走らせていない、または数を出していない`
      - 検査 TST-86 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `点検が観測の借りを鳴らさない`
      - 検査 TST-92 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `門の無い新しい環境変数を通した`
      - 検査 TST-93 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `何も指さない承知の行を通した`
      - 検査 TST-94 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `前の取り込みの承知が今回も効いた`
      - 検査 TST-128 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `衝突なしの取り込みが`
      - 検査 TST-129 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `merge の後に点検が走っていない`
      - 検査 TST-130 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `枝が origin/main を含まない`
      - 検査 TST-131 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `赤い点検が`
      - 検査 TST-132 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `当たらない glob を緑と読んだ`
      - 検査 TST-133 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `どの試験が赤いかを出していない`
      - 検査 TST-134 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `赤の後の点検が走っていない`
      - 検査 TST-135 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `衝突の印を見逃した`
      - 検査 TST-136 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `区切りだけの解き残しを見逃した`
      - 検査 TST-137 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `未追跡の file の印を見逃した`
      - 検査 TST-138 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `見出しの下線で止まった`
      - 検査 TST-139 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `観測を記録しても鳴りやまない`
      - 検査 TST-140 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `解けていない衝突を見逃した`
      - 検査 TST-141 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `衝突の後に点検を案内していない`
      - 検査 TST-142 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `点検が名指す試験がこの木に無い`
      - 検査 TST-143 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `承知した項目がまだ赤い`
      - 検査 TST-144 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `lint か format:check の赤を通した`
      - 検査 TST-145 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `衝突の後に merge が残っていないか、パッチの手順を案内した`
    - PRM-49 myqm-ops の upstream-changes 自己試験の約束が成り立つ（新しい route と面が、それを足した commit つきで見つかる）（AMATE）—— 変異 8 本
      - 検査 TST-38 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh`
      - 検査 TST-179 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `rc=1`
      - 検査 TST-180 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `1 行の経路を、それを足した commit つきで拾う`
      - 検査 TST-181 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `**method と path が別の行に分かれた経路を、server/ の中でも拾う**`
      - 検査 TST-182 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `**pathname === の形の経路を拾う**`
      - 検査 TST-183 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `範囲で足された画面の file を、足した commit つきで拾う`
      - 検査 TST-184 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `範囲の前から在る経路を新しいと読んだ`
      - 検査 TST-185 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_changes.sh` `commit が 4 本`
    - PRM-50 myqm-ops の feature-list 自己試験の約束が成り立つ（すべての commit が 1 度だけ置かれ、新しい面と route がすべて触れられる）（AMATE）—— 変異 29 本
      - 検査 TST-39 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh`
      - 検査 TST-186 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `全 commit が 1 か所に振られ、面と経路に触れている。**唯一の緑**`
      - 検査 TST-187 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `長い sha でも同じ commit と読む`
      - 検査 TST-188 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `行末の空白と CRLF は外して判定する（正しい一覧を落とさない）`
      - 検査 TST-189 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `commit を 1 本振り忘れた`
      - 検査 TST-190 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `同じ commit を 2 つの項目に振った`
      - 検査 TST-191 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**範囲に無い commit を根拠にした（書き間違いも含む）**`
      - 検査 TST-192 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**先頭 8 字だけ本物の長い sha を本物と読まない**`
      - 検査 TST-193 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `新しい面に触れていない`
      - 検査 TST-194 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `新しい経路に触れていない`
      - 検査 TST-195 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**前方が同じ別の経路（/v1/admin/spend-report）を、その経路に触れたと読まない**`
      - 検査 TST-196 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**後ろが同じ別の経路（/x/v1/admin/spend）を、その経路に触れたと読まない**`
      - 検査 TST-197 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `根拠の commit が無い主張`
      - 検査 TST-198 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**場所と経路を、それを足していない commit の項目に付けた**`
      - 検査 TST-199 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**全部をコードの塊に入れて、数えられる項目を 0 にした**`
      - 検査 TST-200 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**「* 」の箇条も項目として根拠を要る**`
      - 検査 TST-201 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**字下げした箇条も項目として根拠を要る**`
      - 検査 TST-202 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `~~~ の塊も書式の外`
      - 検査 TST-203 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `4 字下げのコードの塊も書式の外`
      - 検査 TST-204 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `決めていない節に振った項目を通さない`
      - 検査 TST-205 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**註は書式の外。画面に出ない項目を置かせない**`
      - 検査 TST-206 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**項目の行末の註も書式の外。根拠を画面から隠させない**`
      - 検査 TST-207 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `下線の見出しは節を取り違えるので通さない`
      - 検査 TST-208 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `水平線も書式の外`
      - 検査 TST-209 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**リンクの行き先に sha を隠させない**`
      - 検査 TST-210 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**HTML の属性に sha を隠させない**`
      - 検査 TST-211 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `途中の # 題は、画面では別の節に見えるので通さない`
      - 検査 TST-212 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `**commit が 0 本の変化を緑と読まない**`
      - 検査 TST-213 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `p_substring`
      - 検査 TST-214 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `s_prefix`
      - 検査 TST-215 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `n_noheading`
      - 検査 TST-216 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `q_comment`
      - 検査 TST-217 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `t_tailnote`
      - 検査 TST-218 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `y_image`
      - 検査 TST-219 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_feature_list.sh` `変化の一覧が無いか空`
    - PRM-308 myqm-ops の upstream-issues 自己試験の約束が成り立つ（前回読んでから変わった issue が、変わった内容と安全の印つきで並び、読んだ印は、良い読みの後に求めたときだけ動く）（AMATE）—— 変異 9 本
      - 検査 TST-1283 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh`
      - 検査 TST-1284 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**印が無ければ rc=2 で止まる**`
      - 検査 TST-1285 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**印より前のコメントは数えない**`
      - 検査 TST-1286 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `ラベルでも安全の印を付け`
      - 検査 TST-1287 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `--mark で印を今に進める`
      - 検査 TST-1288 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**一覧を取れなければ rc=2 で、印を進めない**`
      - 検査 TST-1292 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**一度に引ける上限に届いたら止め、印を進めない**`
      - 検査 TST-1293 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**gh の標準エラーの警告を一覧に混ぜず、題の改行とタブで 1 件を割らない**`
      - 検査 TST-1294 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_upstream_issues.sh` `**初めての案内の命令は、そのまま打てて印を作る**`
    - PRM-1014 myqm-ops の runtime-vulns 自己試験の約束が成り立つ（brew update の後、見える動いているプロセスが brew の Cellar から読み込んだすべての実行ファイルとライブラリは、由来の formula の stable と、revision と文字も含めて照らされ、違えばその pid つきで名指される。root の launchd の動いているサービスは、ラベルによらずそのプログラムが brew の Cellar に解決されるなら、lsof が示さないので測れないものとして名指される。start-all.sh が起こす形の node [options] src/index.ts として始めた動いているすべてのプロセス（core）で、その node が作業ディレクトリの .node-version と違うものは、ずれたものとして名指される。違うものがあれば、測れないものがなければ rc=1 で終わり、測れないものは、失敗した brew・lsof・launchctl・pgrep、services の節のない launchctl の答え、プログラムを読めないか空の root のサービス、brew が説明しない formula、実行ファイルを読めない core、作業ディレクトリを読めない core、作業ディレクトリに .node-version がないか node が版に答えない core を含め、道具自身の言葉で名指され、通さずに rc=2 で終わる）（AMATE）—— 変異 36 本
      - 検査 TST-2702 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh`
      - 検査 TST-2703 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**全部が新しければ rc=0 で、見張りの外の古いものは並べない**`
      - 検査 TST-2704 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**最初に brew update を打つ**`
      - 検査 TST-2705 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew の Cellar から動いている過程の formula を全部見て、Cellar の外の過程は数えない**`
      - 検査 TST-2706 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**どの木で動く src/index.ts も core とみなし、その木の .node-version と比べ、その node の古さも見る**`
      - 検査 TST-2707 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**動いている過程の版で比べ、新しい版が入っていても古い過程が動いていれば ✗ と rc=1**`
      - 検査 TST-2708 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の node が .node-version と違えば、版がずれていると言い、その node が来た formula と比べる**`
      - 検査 TST-2709 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**同じ major でも brew の stable と違えば ✗**`
      - 検査 TST-2711 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew が stable を答えなければ rc=2 で、✓ にしない**`
      - 検査 TST-2712 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の過程が無ければ rc=2 で、Node を測れなかったと言う**`
      - 検査 TST-2713 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew update が失敗すれば rc=2 で、そう言う**`
      - 検査 TST-2714 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**名指していない formula の過程も、brew の stable と違えば ✗ を 1 行だけ出す**`
      - 検査 TST-2715 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew info が失敗すれば rc=2 で brew の言葉だけを添え、残りの formula は見る**`
      - 検査 TST-2716 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の候補の作業 dir が読めなければ rc=2 で、黙って外さない**`
      - 検査 TST-2717 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**Cellar の外の node で動く core は、.node-version とだけ比べる**`
      - 検査 TST-2718 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew の formula から動いている過程が 1 つも無ければ rc=2**`
      - 検査 TST-2719 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**同じ版でも formula の revision が古ければ ✗**`
      - 検査 TST-2720 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**root の launchd で動く過程は、label の形を問わず program の実体が Cellar なら rc=2 で名指し、Cellar の外の過程と止まっている service は問わない**`
      - 検査 TST-2721 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**lsof が実行 file を答えなければ rc=2 で、lsof の言葉を添える**`
      - 検査 TST-2722 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の node が版を答えなければ rc=2 で、その言葉を添える**`
      - 検査 TST-2723 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**pgrep が失敗すれば、過程が無いのと分けて rc=2**`
      - 検査 TST-2724 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**brew info の答えが JSON でなければ rc=2**`
      - 検査 TST-2728 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**動いている過程が読み込んだ library も、来た formula の stable と比べる**`
      - 検査 TST-2729 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**Cellar の外の core の node も、.node-version と違えば ✗**`
      - 検査 TST-2730 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**版は英字まで含めて brew の stable と突き合わせ、違えば上でも下でも ✗**`
      - 検査 TST-2731 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**launchctl が system の service を答えなければ rc=2**`
      - 検査 TST-2732 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**launchctl の答えに services の欄が無ければ、0 件と読まず rc=2**`
      - 検査 TST-2733 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**root の service の program が引けなければ rc=2**`
      - 検査 TST-2734 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の木に .node-version が無ければ rc=2 で、その道を言う**`
      - 検査 TST-2735 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**src/index.ts を引数に持っていても node でない過程は core とみなさない**`
      - 検査 TST-2740 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**lsof が実行 file を見せない core は外さず rc=2 で、測れなかったと言う**`
      - 検査 TST-2741 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**root の service の program が空なら rc=2 で、program が無いと言う**`
      - 検査 TST-2742 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**違うものと測れないものが両方あれば rc=2 で、違うものも名指す**`
      - 検査 TST-2744 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core の node の --version が版を答えなければ、ずれと言わず rc=2**`
      - 検査 TST-2747 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**core が居ず、src/index.ts を引数に持つだけの node が居れば、core とみなさず rc=2**`
      - 検査 TST-2748 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**作業 dir でない木の src/index.ts を走らせる node は、core とみなさない**`
      - 検査 TST-2749 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**道具が理由を言わずに失敗しても、空の括弧でなく stderr なしと言う**`
      - 検査 TST-2750 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**argv の途中に /node src/index.ts を持つ node でない過程は core とみなさない**`
      - 検査 TST-2751 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**src/index.ts の後ろに引数が続く node は core とみなさない**`
      - 検査 TST-2752 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_runtime_vulns.sh` `**名が node で終わるだけの別の実行 file は core とみなさない**`
  - **REQ-36 上流が足した面を見張る**（AMATE）
    - PRM-31 上流が足した、どの門も歩かない面は、この同期に限って確認済みとしない限り赤になる（AMATE）—— 変異 16 本
      - 検査 TST-28 `deploy/layers/amate/test/new-surface.test.ts`
      - 検査 TST-88 `deploy/layers/amate/test/new-surface.test.ts` `the list expires at the next sync: a line stamped with another base, or with none, vouches for nothing`
      - 検査 TST-89 `deploy/layers/amate/test/new-surface.test.ts` `a line that names nothing new, names a watched item, repeats, or gives no reason is itself red`
      - 検査 TST-90 `deploy/layers/amate/test/new-surface.test.ts` `each kind lists only what the new base added, names the gate that walks it, and leaves the rest unwatched`
      - 検査 TST-91 `deploy/layers/amate/test/new-surface.test.ts` `on sync (12) the walk still sees what upstream added`
      - 検査 TST-359 `deploy/layers/amate/test/new-surface.test.ts` `a gone name is watched only by a promise test that a mutation removing that name turns red, and that sync.sh --check runs; a test that merely spells it vouches for nothing`
      - 検査 TST-360 `deploy/layers/amate/test/new-surface.test.ts` `the ledger's tests sync.sh --check runs are listed per place, and a ledger row whose file left the tree is named`
      - 検査 TST-361 `deploy/layers/amate/test/new-surface.test.ts` `the files of the diff no kind walks are counted by declared kind, and a file no declaration covers is named`
      - 検査 TST-1349 `deploy/layers/amate/test/new-surface.test.ts` `an environment variable read through a helper that takes its name as a string is new surface`
      - 検査 TST-1350 `deploy/layers/amate/test/new-surface.test.ts` `the tree's environment variables read through a helper given the name as a string are all seen`
      - 検査 TST-1355 `deploy/layers/amate/test/new-surface.test.ts` `core and cli/src are diffed apart`
    - PRM-32 sync.sh --check は、見張りのない新しい面で失敗する（AMATE）—— 変異 1 本
      - 検査 TST-24 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh`
      - 検査 TST-92 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `門の無い新しい環境変数を通した`
      - 検査 TST-93 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `何も指さない承知の行を通した`
      - 検査 TST-94 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `前の取り込みの承知が今回も効いた`
    - PRM-324 カタログが数えるすべての面（route、道具とその操作、画面、環境変数、接続、トリガー、見回り、プラグイン）は、現行の要件で名指されるか、未結合の一覧で待つ。カタログから消えた名前は赤になり、足場を失った歩きは、0 と数えずに失敗する（AMATE）—— 変異 67 本
      - 検査 TST-1337 `deploy/layers/amate/test/surface-coverage.test.ts`
      - 検査 TST-1338 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface the catalog counts is named by a current requirement`
      - 検査 TST-1339 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface a requirement or the list names is in the catalog`
      - 検査 TST-1341 `deploy/layers/amate/test/surface-coverage.test.ts` `each kind's count matches the recorded count`
      - 検査 TST-1342 `deploy/layers/amate/test/surface-coverage.test.ts` `the walk reads every kind from a fixed small tree`
      - 検査 TST-1343 `deploy/layers/amate/test/surface-coverage.test.ts` `name control`
      - 検査 TST-1344 `deploy/layers/amate/test/surface-coverage.test.ts` `surface control`
      - 検査 TST-1345 `deploy/layers/amate/test/surface-coverage.test.ts` `footing control: an anchor renamed, a source file gone, or an anchored list emptied is an error, never zero surfaces`
      - 検査 TST-1346 `deploy/layers/amate/test/surface-coverage.test.ts` `naming control`
      - 検査 TST-1347 `deploy/layers/amate/test/surface-coverage.test.ts` `count control`
      - 検査 TST-1352 `deploy/layers/amate/test/surface-coverage.test.ts` `the gate and the sync check walk the same files`
      - 検査 TST-1354 `deploy/layers/amate/test/surface-coverage.test.ts` `line control`
      - 検査 TST-1473 `deploy/layers/amate/test/surface-coverage.test.ts` `read control`
      - 検査 TST-1524 `deploy/layers/amate/test/surface-coverage.test.ts` `knob binding control`
      - 検査 TST-1659 `deploy/layers/amate/test/surface-coverage.test.ts` `relay control`
      - 検査 TST-1660 `deploy/layers/amate/test/surface-coverage.test.ts` `whole binding control`
      - 検査 TST-1661 `deploy/layers/amate/test/surface-coverage.test.ts` `spawn helper control`
      - 検査 TST-1665 `deploy/layers/amate/test/surface-coverage.test.ts` `plugin route control: a path compared`
      - 検査 TST-1667 `deploy/layers/amate/test/surface-coverage.test.ts` `plugin route ledger`
      - 検査 TST-1668 `deploy/layers/amate/test/surface-coverage.test.ts` `plugin relay control`
    - PRM-345 面は事業の木の節に結ばれ、升や層に置かれた要件には結ばれず、升の行は、持つ操作によって、現行の事業の節が名指す面だけを、それぞれ 1 度ずつ名指す（AMATE）—— 変異 2 本
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1456 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1457 `deploy/layers/amate/test/grids.test.ts` `surface control`
      - 検査 TST-1461 `deploy/layers/amate/test/requirements.test.ts` `placement control`
      - 検査 TST-1523 `deploy/layers/amate/test/grids.test.ts` `knob row control`
    - PRM-365 すべての外向きの口（ソースが呼ぶ host、依存するパッケージ、起こすバイナリ）は、文書の host と開発用の依存を除き、面として数えられ、事業の節に名指され、歩きが宛先を読めないものは数として報告される（AMATE）—— 変異 22 本
      - 検査 TST-1338 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface the catalog counts is named by a current requirement`
      - 検査 TST-1341 `deploy/layers/amate/test/surface-coverage.test.ts` `each kind's count matches the recorded count`
      - 検査 TST-1342 `deploy/layers/amate/test/surface-coverage.test.ts` `the walk reads every kind from a fixed small tree`
      - 検査 TST-1345 `deploy/layers/amate/test/surface-coverage.test.ts` `footing control: an anchor renamed, a source file gone, or an anchored list emptied is an error, never zero surfaces`
      - 検査 TST-1478 `deploy/layers/amate/test/surface-coverage.test.ts` `outbound control`
      - 検査 TST-1479 `deploy/layers/amate/test/surface-coverage.test.ts`
      - 検査 TST-1660 `deploy/layers/amate/test/surface-coverage.test.ts` `whole binding control`
      - 検査 TST-1661 `deploy/layers/amate/test/surface-coverage.test.ts` `spawn helper control`
    - PRM-366 身元を運ぶすべてのヘッダー（認証情報のヘッダー、または誰・どこ・誰の署名かを表す x- ヘッダー）は、ソースが読む・書く・外すどこでも面として数えられ、事業の節に名指され、歩きが名前を読めないヘッダーの読み書きは数として報告される（AMATE）—— 変異 9 本
      - 検査 TST-1341 `deploy/layers/amate/test/surface-coverage.test.ts` `each kind's count matches the recorded count`
      - 検査 TST-1342 `deploy/layers/amate/test/surface-coverage.test.ts` `the walk reads every kind from a fixed small tree`
      - 検査 TST-1480 `deploy/layers/amate/test/surface-coverage.test.ts` `identity name control`
      - 検査 TST-1481 `deploy/layers/amate/test/surface-coverage.test.ts` `header control`
      - 検査 TST-1482 `deploy/layers/amate/test/surface-coverage.test.ts`
    - PRM-374 管理者やユーザーが配備なしで回すすべての摘み（各機能旗、各管理者設定、ユーザーのモデルアカウントと接続する鍵の種類）は、取りうる値（旗や真偽の設定ではオンかオフ、安全と共有の構え設定ではソースが挙げる構え）を持つ面として数えられ、要件ではなく摘みの升 GRD-9 の行に結ばれる。摘みの行が摘み以外の面を名指せるのは、本線の同じ行がすでにそうしていたときだけである。動いた足場、歩きが見つけられない定義、名前として読めない要素を持つ一覧・和・設定は、読めたものを数えずに歩きを止める（AMATE）—— 変異 10 本
      - 検査 TST-1338 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface the catalog counts is named by a current requirement`
      - 検査 TST-1339 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface a requirement or the list names is in the catalog`
      - 検査 TST-1341 `deploy/layers/amate/test/surface-coverage.test.ts` `each kind's count matches the recorded count`
      - 検査 TST-1342 `deploy/layers/amate/test/surface-coverage.test.ts` `the walk reads every kind from a fixed small tree`
      - 検査 TST-1345 `deploy/layers/amate/test/surface-coverage.test.ts` `footing control: an anchor renamed, a source file gone, or an anchored list emptied is an error, never zero surfaces`
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1442 `deploy/layers/amate/test/grids.test.ts` `the derived unsettled only shrinks`
      - 検査 TST-1523 `deploy/layers/amate/test/grids.test.ts` `knob row control`
      - 検査 TST-1524 `deploy/layers/amate/test/surface-coverage.test.ts` `knob binding control`
      - 検査 TST-1526 `deploy/layers/amate/test/surface-coverage.test.ts`
      - 検査 TST-1527 `deploy/layers/amate/test/surface-coverage.test.ts` `knob value control`
      - 検査 TST-1530 `deploy/layers/amate/test/grids.test.ts` `knob ledger control`
    - PRM-414 現行の要件が結ぶすべての面は、環境変数を除き、grids.json のどれかの升の行の surfaces に名指されるか、升にない一覧で待ち、その一覧の行のうち、カタログが持たないもの、升の行が名指すもの、2 度載るものは赤になる（AMATE）—— 変異 8 本
      - 検査 TST-1654 `deploy/layers/amate/test/surface-coverage.test.ts` `every surface a current requirement binds, other than an environment variable, is named by a row of some grid`
      - 検査 TST-1655 `deploy/layers/amate/test/surface-coverage.test.ts` `every line on the ungridded list is a surface a current requirement binds`
      - 検査 TST-1657 `deploy/layers/amate/test/surface-coverage.test.ts` `grid naming control`
      - 検査 TST-1658 `deploy/layers/amate/test/surface-coverage.test.ts`
      - 検査 TST-1659 `deploy/layers/amate/test/surface-coverage.test.ts` `relay control`
    - PRM-1488 AMATE が足していた行が上流の取り込みで消えると、取り込みの点検がその行をファイル名と並べて一覧に出し、ほかのファイルへ移った行は区別して出す（AMATE）—— 変異 3 本
      - 検査 TST-3625 `deploy/layers/amate/test/fork-lines-lost.test.ts`
      - 検査 TST-3626 `deploy/layers/amate/test/fork-lines-lost.test.ts` `the lines our fork added and the merge dropped are listed, and the ones it kept, moved or never owned are told apart`
      - 検査 TST-3627 `deploy/layers/amate/test/fork-lines-lost.test.ts` `a deleted file loses every line our fork added, and a line another file already had is not a move`
      - 検査 TST-3628 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `消えた fork の行の表が違う`
    - PRM-1489 AMATE の版と上流の版のどちらにもあった試験が取り込みの後に消えていると、取り込みの点検がその試験の名前をファイル名と並べて一覧に出し、ほかのファイルへ移っただけの試験は出さない（AMATE）—— 変異 2 本
      - 検査 TST-3629 `deploy/layers/amate/test/fork-lines-lost.test.ts`
      - 検査 TST-3630 `deploy/layers/amate/test/fork-lines-lost.test.ts` `a test our fork and upstream both had and the merge dropped is listed by name, and one that moved, was renamed on one side or left with upstream is not`
      - 検査 TST-3631 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_sync.sh` `両方の版にあったのに消えた試験の表が違う`
  - **REQ-37 門そのものが腐らない**（AMATE）
    - PRM-7 テンプレートは、閉じタグを改行をまたいで開いたままにしない（AMATE）—— 変異 1 本
      - 検査 TST-7 `deploy/layers/amate/test/template-closing-tags.test.ts`
      - 検査 TST-49 `deploy/layers/amate/test/template-closing-tags.test.ts` `no template in the tree leaves a closing tag without its bracket`
    - PRM-9 この層が約束した apps 領域の約束は、木にまだ残っている（AMATE）—— 変異 2 本
      - 検査 TST-9 `deploy/layers/amate/test/apps-domain-promises.test.ts`
      - 検査 TST-109 `deploy/layers/amate/test/apps-domain-promises.test.ts` `the apps domain promises this layer made are still in the tree`
    - PRM-27 変異表は、runner が読むより前に腐らない（AMATE）—— 変異 2 本
      - 検査 TST-25 `deploy/layers/amate/test/mutation-table.test.ts`
      - 検査 TST-110 `deploy/layers/amate/test/mutation-table.test.ts` `every mutation target still finds its text exactly once`
      - 検査 TST-111 `deploy/layers/amate/test/mutation-table.test.ts` `every runner is used by a target`
    - PRM-28 配線が省く任意の依存は、一覧に載った決めであり、その一覧は減る一方である（AMATE）—— 変異 2 本
      - 検査 TST-26 `deploy/layers/amate/test/optional-deps-wired.test.ts`
      - 検査 TST-78 `deploy/layers/amate/test/optional-deps-wired.test.ts` `every optional dependency field src/wiring.ts and src/start.ts construct is passed at every site, or is on the list that can only shrink`
    - PRM-47 myqm-ops の gate 自己試験の約束が成り立つ（完全に緑の check-all だけが通り、断られた実行は rc=3 のまま）（AMATE）—— 変異 17 本
      - 検査 TST-36 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh`
      - 検査 TST-146 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `全部走って通った。**唯一の緑**`
      - 検査 TST-147 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `SKIPPED が 1 本。**check-all.sh 自身は rc=0 を返す**`
      - 検査 TST-148 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `**名前欄が長い SKIPPED を取り落とさない**`
      - 検査 TST-149 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `ok, but が 1 本。中で一部を飛ばしている`
      - 検査 TST-150 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `**名指しが違えば通らない**`
      - 検査 TST-151 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `名指しが空なら通らない`
      - 検査 TST-152 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `理由を名指しすれば通る`
      - 検査 TST-153 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `GATE_ALLOW_PARTIAL=1 なら丸ごと通る`
      - 検査 TST-154 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `NOT RUN の行だけで赤。check-all.sh の rc が 0 でも`
      - 検査 TST-155 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `FAILED の行だけで赤。check-all.sh の rc が 0 でも`
      - 検査 TST-156 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `行は全部緑だが rc=1。台帳が数を出せていない等`
      - 検査 TST-157 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `行が 0 本で rc=0。**形が変わったのを緑と読まない**`
      - 検査 TST-158 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `**走らせられなかったことを 1 に畳まない**（畳むと版を永久に締め出す）`
      - 検査 TST-159 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `1 行も出さず rc=3 のとき、出どころを名指しする`
      - 検査 TST-160 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `**dir が無い場合も同じ扱い**（立っているかだけを見ない）`
      - 検査 TST-161 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `3 にすると、毎 tick 全 root の npm ci を永久に繰り返す`
      - 検査 TST-162 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh` `**この対照は「試験 0 本」の枝に入っていない**:`
    - PRM-60 要件の木と約束の地図は JSON の台帳から生成し、手で編集しない（AMATE）—— 変異 6 本
      - 検査 TST-48 `deploy/layers/amate/test/requirements.test.ts`
      - 検査 TST-317 `deploy/layers/amate/test/requirements.test.ts` `the requirement tree and the README promise map are generated from the JSON`
      - 検査 TST-318 `deploy/layers/amate/test/requirements.test.ts` `each requirement hangs from one level up`
      - 検査 TST-319 `deploy/layers/amate/test/requirements.test.ts` `each promise belongs to a requirement`
      - 検査 TST-320 `deploy/layers/amate/test/requirements.test.ts` `each test is a tracked file`
    - PRM-343 升の台帳のすべての升は、各判定が何を意味するかを述べ、すべての行のすべての欄にセルを持つ。事業の木から引いた行は、横断の章の外にある現行の節を名指す。すべてのセルの根拠は、木がまだ追う file の中の、表を読んだ commit での行の範囲であり、それが名指すすべての約束は現行である。許か断のセルは file:line か約束に、働き無しのセルはそのどちらかか理由の語に裏づけられる。升と要件から導いた、未確かめのセルと、事業の節が名指すが升の行は名指さない面は、本線が同じ形で導くものを超えない。したがって、セルが未確定でなくなるのは裏づけのある判定によるときだけで、面が外れるのは、升の行がそれを名指すか、どの事業の節ももうそれを名指さないときだけである。本線が持つセルは 1 つも消えない（AMATE）—— 変異 20 本
      - 検査 TST-1439 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1442 `deploy/layers/amate/test/grids.test.ts` `the derived unsettled only shrinks`
      - 検査 TST-1443 `deploy/layers/amate/test/grids.test.ts` `shape control`
      - 検査 TST-1444 `deploy/layers/amate/test/grids.test.ts` `column control`
      - 検査 TST-1445 `deploy/layers/amate/test/grids.test.ts` `verdict control`
      - 検査 TST-1446 `deploy/layers/amate/test/grids.test.ts` `evidence control`
      - 検査 TST-1447 `deploy/layers/amate/test/grids.test.ts` `promise control`
      - 検査 TST-1448 `deploy/layers/amate/test/grids.test.ts` `node control`
      - 検査 TST-1449 `deploy/layers/amate/test/grids.test.ts` `axis control`
      - 検査 TST-1450 `deploy/layers/amate/test/grids.test.ts` `shrink control`
      - 検査 TST-1452 `deploy/layers/amate/test/grids.test.ts` `rows control`
      - 検査 TST-1462 `deploy/layers/amate/test/grids.test.ts` `range control`
      - 検査 TST-1463 `deploy/layers/amate/test/grids.test.ts` `settle control`
      - 検査 TST-1492 `deploy/layers/amate/test/grids.test.ts` `unsettled door control`
      - 検査 TST-1518 `deploy/layers/amate/test/grids.test.ts` `branch control`
      - 検査 TST-1522 `deploy/layers/amate/test/grids.test.ts` `walk control`
      - 検査 TST-1669 `deploy/layers/amate/test/grids.test.ts` `plugin route rename control`
    - PRM-346 すべての要件は、事業の木か、grids.json が持つ升か、層のどれかに置かれ、事業の節は事業の節の下にだけ、層の決まりは層の決まりの下にだけ掛かり、約束が属する升は、その要件が置かれた升と、その約束を引くセルを持つすべての升（それぞれ grids.json が持つもの）である（AMATE）—— 変異 7 本
      - 検査 TST-1459 `deploy/layers/amate/test/requirements.test.ts`
      - 検査 TST-1460 `deploy/layers/amate/test/requirements.test.ts` `every requirement sits in the business tree, a grid, or the layer`
      - 検査 TST-1461 `deploy/layers/amate/test/requirements.test.ts` `placement control`
      - 検査 TST-1474 `deploy/layers/amate/test/requirements.test.ts` `split control`
    - PRM-347 myqm-ops の script やその自己試験のために親の殻が設定した摘み（MYQM_ で始まる名と、機械固有のものを除き既定値つきで読むほかのすべての名）は、層の試験が起こす子に届かず、層の試験が起こす git 以外のすべての子は、試験が選んだ環境を得るので、MYQM_RETRY=1 でやり直したカナリアは、最初の試みと同じ自己試験を走らせる（AMATE）—— 変異 8 本
      - 検査 TST-1464 `deploy/layers/amate/test/layer-skills.test.ts` `no knob a parent shell set for the myqm-ops scripts or their self-tests reaches the self-tests, so a canary retried with MYQM_RETRY=1 cannot turn them red`
      - 検査 TST-1465 `deploy/layers/amate/test/layer-skills.test.ts`
      - 検査 TST-1466 `deploy/layers/amate/test/layer-skills.test.ts` `every child a layer test starts, git aside, gets an environment the test chose, never the parent's whole`
    - PRM-348 働き無しのセルで file:line や約束の代わりに理由の語を置けるのは、欄の当事者がまだ存在しえない「作る前」のときだけで、それ以外の働き無しのセルはすべて、file:line か約束に裏づけられるか、未確かめのままである。升の行が名指す面のうち、その行自身の節の下のどの事業の節も名指さないものは、行と面ごとに升と要件から導き、本線のものを超えない。本線にあるそのような行と面が外れるのは、行がその面を、それを名指す事業の節が下に付く節から名指すようになったとき、別の升の行がまだその面を名指すあいだに行がその面を名指さなくなったとき、どの事業の節ももうその面を名指さないときだけで、行が節を失うことや本線の節の祖先へ上がることでは外れない。本線のファイルの読みは、commit に無いファイルと、失敗した git とを、git の終了状態で見分け、その文言では見分けないので、これらの門はどの locale でも成り立つ（AMATE）—— 変異 6 本
      - 検査 TST-1442 `deploy/layers/amate/test/grids.test.ts` `the derived unsettled only shrinks`
      - 検査 TST-1467 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1468 `deploy/layers/amate/test/grids.test.ts` `reason control`
      - 検査 TST-1469 `deploy/layers/amate/test/grids.test.ts` `stray control`
      - 検査 TST-1470 `deploy/layers/amate/test/grids.test.ts` `locale control`
    - PRM-364 本線の台帳から導かれる約束と升のすべての組は、ここでも導かれ、組が消えるのは、その約束が現行でなくなるか、その升が台帳から消えるときだけである（AMATE）—— 変異 1 本
      - 検査 TST-1475 `deploy/layers/amate/test/grids.test.ts` `no promise loses a grid against the mainline`
      - 検査 TST-1476 `deploy/layers/amate/test/grids.test.ts` `pair control`
      - 検査 TST-1477 `deploy/layers/amate/test/grids.test.ts`
    - PRM-373 判定や振る舞いが摘みで決まる升のセルは、それを枝で述べる。最後の枝を除くすべての枝は、カタログが数える摘み（環境変数、機能旗、管理者設定、構え、ユーザー自身の設定）だけを when の欄に名指し、その摘みが取りうる文字列の値を 1 つずつ持ち、名指す面はカタログが持つものである。最後の枝は otherwise の枝であり、どの枝も前の枝に隠されない。各枝は自分の判定・根拠・文を持ち、カタログが持つ面だけを選び、セルの約束はセルに置く。升のすべての読み手（セルの検査、根拠の行、未確定のセル、約束の組）は、枝を 1 つの歩きで読む。したがって、未確かめのまま残る枝はそのセルを未確定のままにし、上流が外した面は、それを選ぶセルを赤にする（AMATE）—— 変異 9 本
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1518 `deploy/layers/amate/test/grids.test.ts` `branch control`
      - 検査 TST-1519 `deploy/layers/amate/test/grids.test.ts` `branch shape control`
      - 検査 TST-1520 `deploy/layers/amate/test/grids.test.ts` `knob control`
      - 検査 TST-1521 `deploy/layers/amate/test/grids.test.ts` `order control`
      - 検査 TST-1522 `deploy/layers/amate/test/grids.test.ts` `walk control`
      - 検査 TST-1525 `deploy/layers/amate/test/grids.test.ts`
    - PRM-375 表が事実の欄と宣言した升の欄は、種類つきで、各セルに事実を置き、判定・約束・枝は決して置かない。事実とは、本番で見た値で、読んだ日と本番が走らせた commit を付けたもの（seen）か、コードが示す値で、表の commit で読んだ file:line を付けたもの（read）であり、引用した値はその行に現れる（quoted）。ほかの欄は、セルにもその枝にも事実を置かず、事実の欄は判定の意味を持たず、本線が判定したセルが事実に変わることはないので、事実を述べても判定は消えず、事実のセルは未確定と数えない。_ で始まる升台帳のキーは、読みが検査せずに捨てるので赤になる（AMATE）—— 変異 12 本
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1442 `deploy/layers/amate/test/grids.test.ts` `the derived unsettled only shrinks`
      - 検査 TST-1528 `deploy/layers/amate/test/grids.test.ts` `fact column control`
      - 検査 TST-1529 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1531 `deploy/layers/amate/test/grids.test.ts` `hidden key control`
    - PRM-376 本線が同じ形で決めていなかった（未確かめだった、観測した値だった、本線に無かった、または別の枝が持っていた）升のセルを、枝が許・断・働き無しと決めたときは、cell-checks.jsonl に記録があり、枝のあるセルでは決めた枝ごとに 1 行ある。本線が持つ行は、形が変わったセルの枝の代わりにならない。各記録は決めたセルを名指し、手段（試験・読み・観測）、not_seen（見ないで残したものが無ければ空）、この枝が育った元の commit、確かめた人、分、日を持つので、どう確かめ何を見なかったかを言わずに判定を置くことはできない。本線が持つ記録は決して落とさず、JSON のオブジェクトでない行は読みを止め、記録は判定を持たない。判定を持つのは升だけである（AMATE）—— 変異 20 本
      - 検査 TST-1532 `deploy/layers/amate/test/grids.test.ts` `every cell a branch decides where the mainline had not has a record`
      - 検査 TST-1533 `deploy/layers/amate/test/grids.test.ts` `record control`
      - 検査 TST-1534 `deploy/layers/amate/test/grids.test.ts` `record branch control`
      - 検査 TST-1535 `deploy/layers/amate/test/grids.test.ts` `unrecorded control`
      - 検査 TST-1536 `deploy/layers/amate/test/grids.test.ts` `record drop control`
      - 検査 TST-1537 `deploy/layers/amate/test/grids.test.ts` `record read control`
      - 検査 TST-1538 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1539 `deploy/layers/amate/test/grids.test.ts` `record key control`
    - PRM-404 コードが挙げるすべての画面（plugins/web-ui/src/shell-state.ts の web-ui の VIEWS と、plugins/web-ui/src/admin/sections.ts で管理画面の ADMIN_SECTIONS に続けて ADMIN_VIEWS が足す画面）は、画面メニューの升 GRD-11 のちょうど 1 行であり、その升の各行はちょうど 1 つの画面を名指し、その升の各表は 1 種類の画面を持ち、どの種類も 2 つの表にまたがらず、コードがもう挙げない画面の行は赤になる。カタログがどちらの種類の画面も挙げないときは、歩きは 0 行を読まずに止まる（AMATE）—— 変異 5 本
      - 検査 TST-1605 `deploy/layers/amate/test/grids.test.ts` `every screen the web-ui's VIEWS and the admin's SECTIONS`
      - 検査 TST-1607 `deploy/layers/amate/test/grids.test.ts` `screen control`
      - 検査 TST-1609 `deploy/layers/amate/test/grids.test.ts`
    - PRM-411 要件の木は、grids.json のすべての升を、grid-views.json が言うとおりに、行が持つ 2 つの軸に沿って畳んで示し、畳んだ表は升のすべてのセルをちょうど 1 度ずつ置くので、畳みがセルを隠すことはない（AMATE）—— 変異 25 本
      - 検査 TST-1635 `deploy/layers/amate/test/grid-views.test.ts` `the folded tables place every cell of grids.json exactly once`
      - 検査 TST-1636 `deploy/layers/amate/test/grid-views.test.ts` `every grid has a view, and every view names only the grid's own columns and verdicts`
      - 検査 TST-1637 `deploy/layers/amate/test/grid-views.test.ts` `a column with a default lists only the rows that depart from it`
      - 検査 TST-1638 `deploy/layers/amate/test/grid-views.test.ts` `a view that names a column the grid does not hold is a fault`
      - 検査 TST-1639 `deploy/layers/amate/test/grid-views.test.ts` `a folded axis puts each row's cells under the column its second axis names`
      - 検査 TST-1640 `deploy/layers/amate/test/grid-views.test.ts`
      - 検査 TST-1641 `deploy/layers/amate/test/grid-views.test.ts` `a same-as column lists every row whose cell differs from the column it copies`
      - 検査 TST-1646 `deploy/layers/amate/test/grid-views.test.ts` `a merged table puts the operations of one thing whose marks match on one line`
      - 検査 TST-1647 `deploy/layers/amate/test/grid-views.test.ts` `a merged row needs two axes that make its name`
      - 検査 TST-1649 `deploy/layers/amate/test/grid-views.test.ts` `a merged table merges along the two axes a row carries`
    - PRM-412 権限の升 GRD-1 は、その構えの欄を名指し、column_meanings にその全欄が何かを述べる。構えの規則で読んだ表の構えのセルは、許・断・変わらない・未確かめのどれかを与え、働き無しは決して与えず、その文は判定で始まり、後ろに「（」か「。」が続くか、何も続かない。変わらないのセルは、decided_by に、同じ行の構えの欄のうち判定が許か断のものだけを 1 度ずつ名指し、decided_by を名指すのはそのようなセルだけである。読んだ表の構えのセルは枝を持たず、構えがすべて変わらないの行は赤になり、構えの欄は事実の欄にならない。構えを読むのは GRD-1 だけで、本線のすべての構えを保つ。GRD-1 の表のうち構えの規則でまだ読んでいないものは unrevised を true（決して false でなく）で持ち、本線に対して減る一方で、行は id と name で照らされ、構えのない本線は、その減る判定のために升のすべての行を未読と数える。構えの規則で未読として持っていた行は、決めた構えのセルごとに cell-checks に新しい記録があるときだけ読まれる（AMATE）—— 変異 25 本
      - 検査 TST-1642 `deploy/layers/amate/test/grids.test.ts` `the permission grid keeps every stance of the mainline, and its tables not yet read under its stance rules only shrink against the mainline`
      - 検査 TST-1643 `deploy/layers/amate/test/grids.test.ts` `stance control`
      - 検査 TST-1644 `deploy/layers/amate/test/grids.test.ts` `meaning control`
      - 検査 TST-1645 `deploy/layers/amate/test/grids.test.ts` `unrevised control`
      - 検査 TST-1648 `deploy/layers/amate/test/grids.test.ts`
    - PRM-413 grids.json の升で supported を設定したもの（これは常に true だけである）は、事実のセルを含むすべてのセルに support を持つ。support は問い合わせ窓口が読む文で、設定「X」と書く設定を除き、file・行・コードの識別子・内部の名を名指さず、セルに置いて枝には決して置かず、書いた元（セルの判定・値・文と、各枝の摘み・判定・値・文）のハッシュを of の欄に記録するので、support を書いた後に読みが変わったセルは、support がそこから書き直されるまで赤になる（AMATE）—— 変異 19 本
      - 検査 TST-1440 `deploy/layers/amate/test/grids.test.ts` `every grid holds its axes and a full row of cells`
      - 検査 TST-1652 `deploy/layers/amate/test/grids.test.ts`
      - 検査 TST-1653 `deploy/layers/amate/test/grids.test.ts` `support control: every cell of a supported grid holds support, written for the cell as it reads now, through each branch, naming in Latin letters only the reader's words and the settings it lists, each a knob the catalog counts, while a grid not supported may hold none, and support sits on the cell, never on a branch`
    - PRM-1013 route の呼び出し元の歩きは、fetch("/v1/stats", { headers: {}, signal }) を /v1/stats の GET の呼び出し元として数え、道の後のオブジェクトに fetch の選択肢でないキーを持つ postAssertion(config, "/v1/allowed", { purpose: "allowed" }) は、メソッドを決められない呼び出しとして一覧し、/v1/allowed の GET の呼び出し元としては決して数えない（AMATE）—— 変異 1 本
      - 検査 TST-2699 `deploy/layers/amate/test/route-callers.test.ts` `caller body control: an object after the path that holds only fetch options means GET, and one that holds anything else is a request body, so the call's method is undecided`
      - 検査 TST-2700 `deploy/layers/amate/test/route-callers.test.ts`
    - PRM-1499 使っている部品に中くらい（moderate）以上の危険が見つかると、検査は赤になる。軽い危険（low）では赤にならない。例外にした危険も、直した版が出たら赤になる。検査が動かなかったときも通さない（AMATE）—— 変異 3 本
      - 検査 TST-3667 `test/audit-lockfiles.test.ts`
      - 検査 TST-3668 `test/audit-lockfiles.test.ts` `moderate or worse advisories fail unless accepted for that lockfile`
      - 検査 TST-3669 `test/audit-lockfiles.test.ts` `an accepted advisory fails once a fix is available`
      - 検査 TST-3670 `test/audit-lockfiles.test.ts` `an accepted advisory that drops below moderate still fails once a fix is available`
      - 検査 TST-3671 `test/audit-lockfiles.test.ts` `an audit that could not run fails with npm's own message instead of passing empty`
    - PRM-1503 人の名などの出してはいけない語を数える道具は、全角や見えない文字で隠しても見つける。数えられないときは 0 と言わずに止まる（AMATE）—— 変異 3 本
      - 検査 TST-3680 `deploy/layers/amate/test/private-words.test.ts`
      - 検査 TST-3681 `deploy/layers/amate/test/private-words.test.ts` `the count walks every tracked file under deploy/layers/amate/six-lists/ and .vicara/ledger/`
      - 検査 TST-3682 `deploy/layers/amate/test/private-words.test.ts` `a link under the ledger dirs, or dirs with no files at all, stop the count`
      - 検査 TST-3683 `deploy/layers/amate/test/private-words.test.ts` `a word in full width,behind an invisible character, or behind character references however often encoded is counted`
      - 検査 TST-3684 `deploy/layers/amate/test/private-words.test.ts` `a word list that would count wrongly is refused, and the refusal never quotes the list`
      - 検査 TST-3685 `deploy/layers/amate/test/private-words.test.ts` `a missing ledger dir, a ledger that is not JSON, or one with no strings stops the count without quoting it`
    - PRM-1505 要件の公開ページは、出してはいけない語が 1 つでもあると作られず、どこにあるかを言う。無ければ、行と状態は全部残り、内部の印だけが消える（AMATE）—— 変異 3 本
      - 検査 TST-3689 `deploy/layers/amate/test/requirements-site.test.ts`
      - 検査 TST-3690 `deploy/layers/amate/test/requirements-site.test.ts` `a private word in a row, a step, a key or a config value stops the export and names where it is`
      - 検査 TST-3691 `deploy/layers/amate/test/requirements-site.test.ts` `a private word in full width, split by an invisible or control character, a tag or a comment, or written as a character reference is caught`
      - 検査 TST-3692 `deploy/layers/amate/test/requirements-site.test.ts` `the page check reads the built page and names each word it finds`
      - 検査 TST-3693 `deploy/layers/amate/test/requirements-site.test.ts` `the public lists drop the marks and keep every row of the seven lists`
      - 検査 TST-3694 `deploy/layers/amate/test/requirements-site.test.ts` `each row's tag reaches the page as its status, and an untagged row has an empty one`
    - PRM-1514 うちの部分の、型の検査と書き方の検査は、手元と同じ命令で GitHub の自動の検査でも走る。下書きの間に休んだ検査は、下書きを外すと走る（AMATE）—— 変異 2 本
      - 検査 TST-3718 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts`
      - 検査 TST-3719 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `every layer check that check-all.sh runs, CI runs too`
      - 検査 TST-3720 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `a job held back on drafts runs when the pull request becomes ready, so holding back is not never running`
    - PRM-1531 コードを変えたのに約束がそのままの変更は、GitHub の自動の検査で赤になる。上流の commit を取り込む変更では、一覧に並べるだけにする。見る道具そのものが落ちたときは、どちらの変更でも赤になる（AMATE）—— 変異 3 本
      - 検査 TST-3718 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts`
      - 検査 TST-3769 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `code left behind its promise fails layer-gates, and is only listed when the change brings in upstream commits`
    - PRM-1555 GitHub の自動の検査は、TypeScript と JavaScript の試験 file で、どの約束にも題名の無い試験を、file ごと約束に結んだ file の中も含めて、上流から来た分とここで足した分に分けて数え、両方の数を出す。ここで足した分が上限を超えたら赤になり、上流から来た分には上限が無い。unbound.json に理由を書いた試験は数えず、理由が空なら赤になる（AMATE）—— 変異 4 本
      - 検査 TST-3718 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts`
      - 検査 TST-3879 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `tests added here without a promise or a reason fail layer-gates once they pass their cap, and those from upstream are only counted`
    - PRM-2012 push の前に、check-all.sh は、作り直せる一覧を書き直し、その結果が commit されるまで赤になる。ここで足した試験のうち、約束も理由も無い物が上限を超えたときも、公開の頁の元の file が変わったのに頁を読み直していないときも赤になる。コードを変えたのに約束がそのままのときも赤になり、上流の commit を取り込む変更では、この最後の決まりだけを外す。動いている版を入れ替える機械では、取り込み元の枝の先頭にいるとき、これらの確かめを CI に任せる（AMATE）—— 変異 11 本
      - 検査 TST-4590 `deploy/layers/amate/test/check-all.test.ts` `a generated list that is out of date is rewritten and fails the run until it is committed`
      - 検査 TST-4591 `deploy/layers/amate/test/check-all.test.ts` `a count of tests without a promise over its cap fails the run, and so does changed code whose promise stayed as it was, or a text without its clauses`
      - 検査 TST-4592 `deploy/layers/amate/test/check-all.test.ts` `a change that brings in upstream commits is not held to the rule that a promise follows its code`
      - 検査 TST-4593 `deploy/layers/amate/test/check-all.test.ts`
      - 検査 TST-4594 `deploy/layers/amate/test/check-all.test.ts` `at the mainline tip the host scope leaves the generated lists, the cap and the follow rule to CI`
      - 検査 TST-4661 `deploy/layers/amate/test/check-all.test.ts` `a public page whose source changed since it was read fails the run until it is read again, and the machine that swaps versions does not ask`
    - PRM-2072 CI と、push する前の点検で、有効な要件か約束を足すか、文を変えるか、前から句が在るとき、six-lists/clauses.json が、つなぐと元の文になる句に分けていなければ赤になる。句のそれぞれは、空でなく、それを守る壊し方か約束を名指すか、守る物が無い理由を書く。その約束の壊し方、その要件の約束のうち、どの句も名指さない物があれば赤になる。「すべて」や「だけ」と言う句は、句が挙げる字を持つコードの file をすべて並べるか、並べない理由を書き、ほかの file がその字を持つと赤になる。名指した物が句の意味を本当に確かめているかは、査読に任せる。（AMATE）—— 変異 14 本
      - 検査 TST-4591 `deploy/layers/amate/test/check-all.test.ts` `a count of tests without a promise over its cap fails the run, and so does changed code whose promise stayed as it was, or a text without its clauses`
      - 検査 TST-4662 `deploy/layers/amate/test/clauses.test.ts`
      - 検査 TST-4663 `deploy/layers/amate/test/clauses.test.ts` `a new or reworded text needs clauses that add up to it, and a text nobody touched needs none`
      - 検査 TST-4664 `deploy/layers/amate/test/clauses.test.ts` `each clause names what holds it or says why nothing does, and nothing that holds the text is left out`
      - 検査 TST-4665 `deploy/layers/amate/test/clauses.test.ts` `a clause that says only lists every file of the code that does the thing, and is red when another file starts to`
      - 検査 TST-4666 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `a requirement reworded without its clauses fails layer-gates, and this tree passes`
      - 検査 TST-4667 `deploy/layers/amate/test/clauses.test.ts` `a row stays in the table for as long as its text is in force`
    - PRM-2130 上流の commit を取り込む変更では、GitHub の自動の検査が、消えたこの repo の行を一覧に出し、見る門が無く、その取り込みに限った確認済みの一覧にも無い新しい面が入ったら赤になる。行の一覧を作れないときも赤になる。上流の commit を含まない変更は、この段では調べずに通す。（AMATE）—— 変異 4 本
      - 検査 TST-3718 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts`
      - 検査 TST-4734 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `a change that brings in upstream commits fails layer-gates on a surface no gate covers, and lists the lines it removed`
    - PRM-2131 上流の試験の folder にあって索引に載っていない試験の file が、上限の数を超えると、GitHub の自動の検査が赤になる。索引で入口を通らないとした試験に結ばれ、理由の無い約束の数が上限を超えたときと、入口を通るとした試験のうち要件の名も理由も無い物の数が上限を超えたときも、赤になる。（AMATE）—— 変異 3 本
      - 検査 TST-3718 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts`
      - 検査 TST-4735 `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` `layer-gates fails when a test file under the folders of the upstream tests is in no entry of the index, and when a promise tied only to tests below an entrance gives no reason`
    - PRM-2132 pull request では、変異試験の仕組みが、取り込み先の commit から変わった壊し方を頼み、80 個までの組に分け、どの壊し方もちょうど 1 つの組に入れる。試験が赤にならなかった壊し方があると道具が知らせた組は赤になり、頼んだ壊し方より結果が少ない組も赤になる。（AMATE）—— 変異 6 本
      - 検査 TST-4736 `deploy/layers/amate/test/mutation-workflow.test.ts`
      - 検査 TST-4737 `deploy/layers/amate/test/mutation-workflow.test.ts` `the mutation workflow breaks each chosen target in exactly one shard and is red when a pull request's target stays green or leaves no result`
      - 検査 TST-4738 `deploy/layers/amate/test/mutation-workflow.test.ts` `a pull request asks for the targets changed since the commit it is merged onto, eighty to a shard`
    - PRM-2133 変異試験の仕組みが予定の時刻に始まると、その repository 自身の main ブランチで全部を通した、いちばん新しい結果と比べ、全部を通す時だと道具が言えば台帳の全部を組に分け、そうでなければ組を 1 つも始めない。（AMATE）—— 変異 6 本
      - 検査 TST-4736 `deploy/layers/amate/test/mutation-workflow.test.ts`
      - 検査 TST-4739 `deploy/layers/amate/test/mutation-workflow.test.ts` `a scheduled start compares with the newest whole run on this repository's main branch and splits every target only when a whole run is due`
    - PRM-2140 作り直せる表に、core の経路ごとに、それを持つ操作と、その操作に付いた有効な約束が載る。Web の画面やサインインの頁の番地のうち、経路に読み替えられる物の行には、読み替えた先の経路と、その経路と番地自身の両方の操作と約束が載る。表が台帳か経路より古いと、試験が赤になる（AMATE）—— 変異 4 本
      - 検査 TST-4749 `deploy/layers/amate/test/six-lists-links.test.ts`
      - 検査 TST-4750 `deploy/layers/amate/test/six-lists-links.test.ts` `route-promises.json holds the current promises of every core route, and of the web and portal addresses that lead to one`
  - **REQ-198 src が変わらない版は、2 つの置き場で新旧を並べ、入口の中継を向け替えて入れ替える**（AMATE）
    - 適用 → REQ-31 版の入れ替え（新しい版の AMATE を起こし、古い版から仕事を引き継ぐこと）と観測
    - PRM-1281 canary.sh に 2 つの置き場の木を渡し（MYQM_SLOT_DIRS）、入口が置き場 a を指す試験の配備で、src が変わっていない版は、置き場 b の木に置き、入口を b に向け、a の木は古い版のまま残す（AMATE）—— 変異 2 本
      - 検査 TST-3332 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_bluegreen.sh`
      - 検査 TST-3333 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_bluegreen.sh` `src の変わらない版は空いている側 b に置いて起こし、入口を b に向ける（a の木は動かさない）`
    - PRM-1282 canary.sh に 2 つの置き場の木を渡し（MYQM_SLOT_DIRS）、入口が置き場 a を指す macOS の試験の配備で、src が変わった版は止める入れ替えに落ち、a の木を新しい版に動かして launchctl kickstart でその job を起こし直し、入口は a のまま、置き場 b は起こさない（AMATE）—— 変異 1 本
      - 検査 TST-3332 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_bluegreen.sh`
      - 検査 TST-3334 `deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_bluegreen.sh` `**src の変わる版は、いまの止める入れ替えに落とす**（a の木を入れ替えて再起動、b は起こさない）`
    - PRM-1508 新しい版に切りかえても、使っている途中のやりとりは切れず、最後まで元の側で続く。新しいやりとりは新しい側へ行く（AMATE）—— 変異 2 本
      - 検査 TST-3701 `deploy/layers/amate/test/front.test.ts`
      - 検査 TST-3702 `deploy/layers/amate/test/front.test.ts` `the front sends each new request to the current target, keeps a request already running on the side it started, and passes headers and bodies through`
      - 検査 TST-3703 `deploy/layers/amate/test/front.test.ts` `on one kept-alive connection, a request asking for an upgrade does not pin the next request to the old side`
      - 検査 TST-3704 `deploy/layers/amate/test/front.test.ts` `a body the upstream answered without reading is drained, so the next request on the connection still gets through`
    - PRM-1509 入れかえの間に来た人は、新しい側の用意ができるまで待ってからつながる。待っても用意できなければ、自動で開き直すと書いたページが出る。つなぐ先が決まっていないときは 503 になる（AMATE）—— 変異 3 本
      - 検査 TST-3701 `deploy/layers/amate/test/front.test.ts`
      - 検査 TST-3705 `deploy/layers/amate/test/front.test.ts` `while a swap holds the front, a request waits until the target is healthy, then goes through`
      - 検査 TST-3706 `deploy/layers/amate/test/front.test.ts` `a hold does not slow a healthy target, outlasting it gives a 503 reload page, and without it a dead target is 502 at once`
    - PRM-1510 本番の 2 つの置き場は、同じ番号の口を取り合わず、入口の口も取らない。それぞれに、自分の口の番号と名前と、共用のデータの置き場が伝わる。共用の置き場が無ければ、置き場は作られない（AMATE）—— 変異 3 本
      - 検査 TST-3707 `deploy/layers/amate/test/slots.test.ts`
      - 検査 TST-3708 `deploy/layers/amate/test/slots.test.ts` `slot a and slot b never share a port, neither takes the front door, and only install reads MYQM_SLOT`
      - 検査 TST-3709 `deploy/layers/amate/test/slots.test.ts` `core of a slot is told both its ports, the shared data and a deployment id of its own start, and core without a slot only its ports`
      - 検査 TST-3710 `deploy/layers/amate/test/slots.test.ts` `a slot is not installed without one data directory both slots share`
    - PRM-1511 止めた側の置き場は、機械に入り直しても勝手に動き出さない。止めるときは、中の仕事が自分で終わるのを待つ。入口の向け先には、口の番号しか書けない（AMATE）—— 変異 3 本
      - 検査 TST-3707 `deploy/layers/amate/test/slots.test.ts`
      - 検査 TST-3711 `deploy/layers/amate/test/slots.test.ts` `stopping a slot disables its job so a login does not start the idle side, leaves the shared watcher alone, and starting it enables the job first`
      - 検査 TST-3712 `deploy/layers/amate/test/slots.test.ts` `the front door points by an atomic rename and refuses anything but a port`
      - 検査 TST-3713 `deploy/layers/amate/test/slots.test.ts` `the launcher waits for core's own forced exit before it kills it`

## 升（読むための畳んだ表）

正本は `grids.json` のマスで、根拠はマスごとにそこにある。ここは `grid-views.json` の畳み方で並べ直した表。
印: ○ 許、× 断、? 未確かめ、― 働き無し、＝ 変わらない（その立場だから変わることは無く、ほかの立場の判定で決まる）。枝で分かれるマスは枝ごとの印を | でつなぐ。
既定の列は、既定と働き無しのマスを省き、外れたマスだけを例外の行に並べる。「○○と同じ」の列は、○○と印も値も同じマスを省き、違うマスを例外の行に並べる（片方だけ働き無しのマスも違いに数える）。
畳んだ表は、行の 2 つの軸（`grids.json` の `axes`）の 1 つ目を行に、2 つ目を列に置く。行の名前が 2 つの軸のほかに札か注を持つ行は、表の下に行の id と名前を並べる。

### GRD-1 権限

列の意味:

| 列 | 意味 |
|---|---|
| 作った人 | その物を作った人。作った直後は持ち主と同じ人で、持ち主を移した後や、共有の場所に作った後に持ち主と別の人になる。 |
| 持ち主 | 物の置かれた範囲（個人の物ならその人、プロジェクトやチャンネルの物ならその範囲）に書ける人。「作る」行では、作る先の範囲の持ち主。 |
| メンバー | 持ち主の範囲に属するが持ち主でない人と、共有を受けた人。印は物が個人の範囲にあるときの結果で、チャンネル・グループで変わるときは文に書く。 |
| 組織の管理者 | admin の役を持つ人。portal の成り代わりで他人として入れることは数えない（成り代わりは なりすまし の行が持つ）。 |
| AI（人が頼んだ回） | 人の発言から始まった回で、AI が道具で操作する。頼んだ人の権限で判定される。 |
| AI（頼んでいない回） | 人がその場にいない回。定期実行・ループ・Webhook・見張り・受信箱の同期・記録係の見回りなど、前もって仕掛けたものから始まる。 |
| 外の人 | 名簿の分類（identity.classify）が組織の内側と分けない人と、サインインしていない人。 |
| 運用の印 | 人の印も AI の印も持たず、運用の署名（plugin の source の署名など）だけで来た求め。本番でない配備で principalId を名乗れば通る形も含む。 |
| 取り消せるか | その操作が外に出した作用を取り消せるか（立場の列でなく、操作の性質）。 |

表 1（物 × 操作（最初の下書きの 26 物））

| 列 | 既定 | 例外 |
|---|---|---|
| 運用の印 | 既定は ×（断） | 5/130（働き無しの 27 は省く） |
| 取り消せるか | 既定は ―（働き無し） | 41/130（働き無しの 89 は省く） |
| 外の人 | 既定は ×（断） | 3/130（働き無しの 25 は省く） |
| 作った人 | 既定は「持ち主」と同じ | 32/130（働き無しの 43 は省く） |
| AI（頼んでいない回） | 既定は「AI（人が頼んだ回）」と同じ | 13/130（働き無しの 26 は省く） |

例外の行:

- 運用の印: ROW-26 会話 × 続ける（発話） → ○
- 運用の印: ROW-56 群れと子 × 子の会話に人が話しかける → ○
- 運用の印: ROW-57 群れと子 × 消す・持ち主を移す・書き出す・共有する → ?
- 運用の印: ROW-152 Webhook × 届けを受ける（外から） → ○
- 運用の印: ROW-185 外部サービスの接続 × 同意のリンクを使う（押す） → ○
- 取り消せるか: ROW-22 会話 × 作る（Web の新しい糸） → ×
- 取り消せるか: ROW-26 会話 × 続ける（発話） → ×
- 取り消せるか: ROW-28 会話 × 題名を作り直す（AI に付けさせる） → ×
- 取り消せるか: ROW-35 会話 × 止める（走っている回の abort）・取り下げ → ×
- 取り消せるか: ROW-46 群れと子 × 起こす（最初の子と群れを作る） → ×
- 取り消せるか: ROW-47 群れと子 × 子を足す（spawn） → ×
- 取り消せるか: ROW-49 群れと子 × 伝言を送る（send） → ×
- 取り消せるか: ROW-52 群れと子 × 一時停止・再開（control） → ?
- 取り消せるか: ROW-53 群れと子 × 停止（control stopped） → ×
- 取り消せるか: ROW-56 群れと子 × 子の会話に人が話しかける → ×
- 取り消せるか: ROW-57 群れと子 × 消す・持ち主を移す・書き出す・共有する → ?
- 取り消せるか: ROW-60 会話の裏の処理 × 入力を書く → ×
- 取り消せるか: ROW-61 会話の裏の処理 × 止める → ×
- 取り消せるか: ROW-62 ピン × 作る → ○
- 取り消せるか: ROW-64 ピン × 外す → ○
- 取り消せるか: ROW-66 個人の記憶のノート × 書く・直す → ×
- 取り消せるか: ROW-73 チャンネル・プロジェクトの記憶のノート × 書く・直す → ×
- 取り消せるか: ROW-80 組織の記憶のノート × 書く・直す → ×
- 取り消せるか: ROW-101 作業場 × 止める（使っていないものの自動停止） → ×
- 取り消せるか: ROW-102 作業場 × 消す（backend の destroyScope） → ×
- 取り消せるか: ROW-133 定期実行 × 作る → ?
- 取り消せるか: ROW-136 定期実行 × 直す（題・仕事・時刻・モデル等） → ×
- 取り消せるか: ROW-137 定期実行 × 片づける・戻す（archived） → ×
- 取り消せるか: ROW-138 定期実行 × 止める・入れる（enabled） → ×
- 取り消せるか: ROW-139 定期実行 × 消す → ×
- 取り消せるか: ROW-140 定期実行 × 今すぐ動かす → ×
- 取り消せるか: ROW-141 定期実行 × 送り先を変える → ×
- 取り消せるか: ROW-144 定期実行 × 引き継ぎ書き（note） → ×
- 取り消せるか: ROW-152 Webhook × 届けを受ける（外から） → ×
- 取り消せるか: ROW-163 ループ × 今すぐ動かす → ×
- 取り消せるか: ROW-169 ループの項目 × 決める（出力の送り出し・差し戻し） → ×
- 取り消せるか: ROW-170 ループの項目 × 送り出す（Gmail・Slack への送信 kind=send） → ×
- 取り消せるか: ROW-178 鍵 × 認める（許しを出す） → ?
- 取り消せるか: ROW-179 鍵 × 断る（頼みを断る） → ?
- 取り消せるか: ROW-181 鍵 × 頼む（ほかの人の鍵を使いたいと頼む） → ×
- 取り消せるか: ROW-182 鍵 × 使う（鍵を取り出す） → ×
- 取り消せるか: ROW-183 外部サービスの接続 × つなぐ（本人の OAuth を始める・Composio の接続を始める） → ×
- 取り消せるか: ROW-187 外部サービスの接続 × 取り消す（本人の接続を切る） → ×
- 取り消せるか: ROW-190 モデルの鍵 × 本人の鍵を登録する（API の鍵・サブスクのログイン） → ×
- 取り消せるか: ROW-197 提案 × 見る（提案を出させる・読む） → ×
- 取り消せるか: ROW-614 見張り × 出力で AI を起こす → ×
- 外の人: ROW-57 群れと子 × 消す・持ち主を移す・書き出す・共有する → ?
- 外の人: ROW-102 作業場 × 消す（backend の destroyScope） → ○
- 外の人: ROW-182 鍵 × 使う（鍵を取り出す） → ?
- 作った人: ROW-23 会話 × 見る（1 つ） → ―
- 作った人: ROW-24 会話 × 一覧 → ―
- 作った人: ROW-25 会話 × 検索 → ―
- 作った人: ROW-65 個人の記憶のノート × 見る → ―
- 作った人: ROW-66 個人の記憶のノート × 書く・直す → ―
- 作った人: ROW-67 個人の記憶のノート × 空にする → ―
- 作った人: ROW-102 作業場 × 消す（backend の destroyScope） → ―
- 作った人: ROW-134 定期実行 × 見る（一覧・1 件） → ―
- 作った人: ROW-135 定期実行 × 見る（実行の記録 runs） → ―
- 作った人: ROW-136 定期実行 × 直す（題・仕事・時刻・モデル等） → ―
- 作った人: ROW-137 定期実行 × 片づける・戻す（archived） → ―
- 作った人: ROW-138 定期実行 × 止める・入れる（enabled） → ―
- 作った人: ROW-139 定期実行 × 消す → ―
- 作った人: ROW-140 定期実行 × 今すぐ動かす → ―
- 作った人: ROW-141 定期実行 × 送り先を変える → ―
- 作った人: ROW-144 定期実行 × 引き継ぎ書き（note） → ―
- 作った人: ROW-147 Webhook × 見る（一覧・届いた記録） → ―
- 作った人: ROW-149 Webhook × 止める・入れる → ―
- 作った人: ROW-154 見張り × 見る → ―
- 作った人: ROW-159 ループ × 見る → ―
- 作った人: ROW-160 ループ × 直す → ―
- 作った人: ROW-161 ループ × 止める・入れる（state） → ―
- 作った人: ROW-162 ループ × 消す → ―
- 作った人: ROW-163 ループ × 今すぐ動かす → ―
- 作った人: ROW-164 ループ × 送り出しの許し（grant・autopilot） → ―
- 作った人: ROW-166 ループの項目 × 見る → ―
- 作った人: ROW-168 ループの項目 × 直す（下書き） → ―
- 作った人: ROW-169 ループの項目 × 決める（出力の送り出し・差し戻し） → ―
- 作った人: ROW-170 ループの項目 × 送り出す（Gmail・Slack への送信 kind=send） → ―
- 作った人: ROW-171 ループの項目 × 閉じる（dismiss・replied） → ―
- 作った人: ROW-172 ループの項目 × 並べ替え（prioritize・ungroup） → ―
- 作った人: ROW-173 ループの項目 × 開き直す（reopen） → ―
- AI（頼んでいない回）: ROW-32 会話 × 消す（中身のある会話） → ×
- AI（頼んでいない回）: ROW-80 組織の記憶のノート × 書く・直す → ×
- AI（頼んでいない回）: ROW-81 組織の記憶のノート × 空にする → ×
- AI（頼んでいない回）: ROW-146 Webhook × 作る → ×
- AI（頼んでいない回）: ROW-169 ループの項目 × 決める（出力の送り出し・差し戻し） → ×
- AI（頼んでいない回）: ROW-175 鍵 × 見る（鍵の情報） → ×
- AI（頼んでいない回）: ROW-182 鍵 × 使う（鍵を取り出す） → ×
- AI（頼んでいない回）: ROW-188 外部サービスの接続 × 組織の接続アプリを作る・直す・止める・消す → ×
- AI（頼んでいない回）: ROW-189 外部サービスの接続 × 組織の接続アプリを見る → ×
- AI（頼んでいない回）: ROW-194 モデルの鍵 × 組織の鍵を登録する → ×
- AI（頼んでいない回）: ROW-195 モデルの鍵 × 組織の鍵を見る（鍵の状態） → ×
- AI（頼んでいない回）: ROW-196 モデルの鍵 × 組織の鍵を消す → ×
- AI（頼んでいない回）: ROW-614 見張り × 出力で AI を起こす → ○

| 行 | 持ち主 | メンバー | 組織の管理者 | AI（人が頼んだ回） | 要件 |
|---|---|---|---|---|---|
| ROW-22 会話 × 作る（Web の新しい糸） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-23 会話 × 見る（1 つ） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-24 会話 × 一覧 | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-25 会話 × 検索 | ○ | ○ | ○ | × | REQ-42 |
| ROW-26 会話 × 続ける（発話） | ○ | ○ | ○ | ― | REQ-42 |
| ROW-27 会話 × 題名を変える（自分の見え方） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-28 会話 × 題名を作り直す（AI に付けさせる） | ○ | ○ | ○ | × | REQ-42 |
| ROW-29 会話 × 一言（status: 絵文字＋短い文） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-30 会話 × 片づける（archive・pin・色、本人の見え方だけ） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-31 会話 × 捨てる（中身の無い会話を消す） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-32 会話 × 消す（中身のある会話） | ― | × | ○ | ○ | REQ-42 |
| ROW-33 会話 × 枝分かれ（fork） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-34 会話 × 子の会話を切り離す・付け直す（detach/adopt） | ○ | ○ | ○ | × | REQ-42 |
| ROW-35 会話 × 止める（走っている回の abort）・取り下げ | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-36 会話 × 送った文を直す（待っている回） | ○ | × | ○ | × | REQ-42 |
| ROW-37 会話 × 持ち主を移す | ― | ― | ― | ― | REQ-42 |
| ROW-38 会話 × 書き出す | ― | ― | ― | ― | REQ-42 |
| ROW-40 共有の写し × 中身を選ぶ（何が載るか） | ― | ― | ― | ― | REQ-42 |
| ROW-46 群れと子 × 起こす（最初の子と群れを作る） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-47 群れと子 × 子を足す（spawn） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-48 群れと子 × 見る（inspect） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-49 群れと子 × 伝言を送る（send） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-50 群れと子 × 伝言を読む（read） | × | × | ― | ○ | REQ-42 |
| ROW-51 群れと子 × 文脈を変える（context） | ○ | ○ | ― | ○ | REQ-42 |
| ROW-52 群れと子 × 一時停止・再開（control） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-53 群れと子 × 停止（control stopped） | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-54 群れと子 × 停止した子を再開 | × | × | × | × | REQ-42 |
| ROW-55 群れと子 × 根の会話を停止 | × | × | × | × | REQ-42 |
| ROW-56 群れと子 × 子の会話に人が話しかける | ○ | ○ | ― | ? | REQ-42 |
| ROW-57 群れと子 × 消す・持ち主を移す・書き出す・共有する | ? | ? | ? | ? | REQ-42 |
| ROW-58 会話の裏の処理 × 一覧（会話ごと） | ○ | ○ | ○ | ○ | REQ-43 |
| ROW-59 会話の裏の処理 × 出力を読む | ○ | ○ | ○ | ○ | REQ-43 |
| ROW-60 会話の裏の処理 × 入力を書く | ― | ― | ― | ○ | REQ-43 |
| ROW-61 会話の裏の処理 × 止める | ― | ― | ― | ○ | REQ-43 |
| ROW-62 ピン × 作る | ― | ― | ― | ○ | REQ-42 |
| ROW-63 ピン × 見る | ○ | ○ | ○ | ○ | REQ-42 |
| ROW-64 ピン × 外す | ― | ― | ― | ○ | REQ-42 |
| ROW-65 個人の記憶のノート × 見る | ○ | ― | ○ | ○ | REQ-48 |
| ROW-66 個人の記憶のノート × 書く・直す | ○ | ― | ○ | ○ | REQ-48 |
| ROW-67 個人の記憶のノート × 空にする | ○ | ― | ○ | ○ | REQ-48 |
| ROW-68 個人の記憶のノート × 消す | ― | ― | ― | ― | REQ-48 |
| ROW-69 個人の記憶のノート × 履歴を見る | ― | ― | ― | ― | REQ-48 |
| ROW-70 個人の記憶のノート × 古い版に戻す | ― | ― | ― | ― | REQ-48 |
| ROW-71 個人の記憶のノート × 書き出す | ― | ― | ― | ― | REQ-48 |
| ROW-72 チャンネル・プロジェクトの記憶のノート × 見る | ― | ― | ○ | ○ | REQ-48 |
| ROW-73 チャンネル・プロジェクトの記憶のノート × 書く・直す | ― | ○ | ○ | ○ | REQ-48 |
| ROW-74 チャンネル・プロジェクトの記憶のノート × 空にする | ― | ○ | ○ | ○ | REQ-48 |
| ROW-75 チャンネル・プロジェクトの記憶のノート × 消す | ― | ― | ― | ― | REQ-48 |
| ROW-76 チャンネル・プロジェクトの記憶のノート × 履歴を見る | ― | ― | ― | ― | REQ-48 |
| ROW-77 チャンネル・プロジェクトの記憶のノート × 古い版に戻す | ― | ― | ― | ― | REQ-48 |
| ROW-78 チャンネル・プロジェクトの記憶のノート × 書き出す | ― | ― | ― | ― | REQ-48 |
| ROW-79 組織の記憶のノート × 見る | ― | ○ | ○ | ○ | REQ-48 |
| ROW-80 組織の記憶のノート × 書く・直す | ― | × | ○ | ○ | REQ-48 |
| ROW-81 組織の記憶のノート × 空にする | ― | × | ○ | ○ | REQ-48 |
| ROW-82 組織の記憶のノート × 消す | ― | ― | ― | ― | REQ-48 |
| ROW-83 組織の記憶のノート × 履歴を見る | ― | ― | ― | ― | REQ-48 |
| ROW-84 組織の記憶のノート × 古い版に戻す | ― | ― | ― | ― | REQ-48 |
| ROW-85 組織の記憶のノート × 書き出す | ― | ― | ― | ― | REQ-48 |
| ROW-101 作業場 × 止める（使っていないものの自動停止） | ― | ― | ― | ― | REQ-43 |
| ROW-102 作業場 × 消す（backend の destroyScope） | ○ | ○ | ○ | ○ | REQ-43 |
| ROW-133 定期実行 × 作る | ○ | ○ | ― | ○ | REQ-44 |
| ROW-134 定期実行 × 見る（一覧・1 件） | ○ | ○ | ○ | ○ | REQ-44 |
| ROW-135 定期実行 × 見る（実行の記録 runs） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-136 定期実行 × 直す（題・仕事・時刻・モデル等） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-137 定期実行 × 片づける・戻す（archived） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-138 定期実行 × 止める・入れる（enabled） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-139 定期実行 × 消す | ○ | ○ | ― | ○ | REQ-44 |
| ROW-140 定期実行 × 今すぐ動かす | ○ | ○ | ― | ○ | REQ-44 |
| ROW-141 定期実行 × 送り先を変える | ○ | ○ | ○ | ○ | REQ-44 |
| ROW-142 定期実行 × 持ち主を移す | ― | ― | ― | ― | REQ-44 |
| ROW-143 定期実行 × 共有する（grant） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-144 定期実行 × 引き継ぎ書き（note） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-145 定期実行 × 届け先の同意を決める | ― | ― | ― | ― | REQ-44 |
| ROW-146 Webhook × 作る | ○ | ○ | ― | ○ | REQ-44 |
| ROW-147 Webhook × 見る（一覧・届いた記録） | ○ | ○ | ― | ○ | REQ-44 |
| ROW-148 Webhook × 直す | ― | ― | ― | ― | REQ-44 |
| ROW-149 Webhook × 止める・入れる | ○ | ○ | ― | ○ | REQ-44 |
| ROW-150 Webhook × 消す | ― | ― | ― | ― | REQ-44 |
| ROW-151 Webhook × 持ち主を移す | ― | ― | ― | ― | REQ-44 |
| ROW-152 Webhook × 届けを受ける（外から） | ― | ― | ― | ― | REQ-44 |
| ROW-153 見張り × 作る | ― | ― | ― | ○ | REQ-44 |
| ROW-154 見張り × 見る | ○ | ○ | ○ | ○ | REQ-44 |
| ROW-155 見張り × 直す（指示・型） | ― | ― | ― | ○ | REQ-44 |
| ROW-156 見張り × 止める | ― | ― | ― | ― | REQ-44 |
| ROW-157 見張り × 消す（unwatch） | ― | ― | ― | ○ | REQ-44 |
| ROW-158 ループ × 作る | ○ | ― | ― | ○ | REQ-45 |
| ROW-159 ループ × 見る | ○ | ○ | ― | ○ | REQ-45 |
| ROW-160 ループ × 直す | ○ | ○ | ― | ○ | REQ-45 |
| ROW-161 ループ × 止める・入れる（state） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-162 ループ × 消す | ○ | ○ | ― | ○ | REQ-45 |
| ROW-163 ループ × 今すぐ動かす | ○ | ○ | ― | ○ | REQ-45 |
| ROW-164 ループ × 送り出しの許し（grant・autopilot） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-165 ループ × 持ち主を移す | ― | ― | ― | ― | REQ-45 |
| ROW-166 ループの項目 × 見る | ○ | ○ | ― | ○ | REQ-45 |
| ROW-167 ループの項目 × 取り込む | × | × | × | ○ | REQ-45 |
| ROW-168 ループの項目 × 直す（下書き） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-169 ループの項目 × 決める（出力の送り出し・差し戻し） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-170 ループの項目 × 送り出す（Gmail・Slack への送信 kind=send） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-171 ループの項目 × 閉じる（dismiss・replied） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-172 ループの項目 × 並べ替え（prioritize・ungroup） | ○ | ○ | ― | × | REQ-45 |
| ROW-173 ループの項目 × 開き直す（reopen） | ○ | ○ | ― | ○ | REQ-45 |
| ROW-174 鍵 × 作る（鍵を登録） | ○ | ― | ? | ○ | REQ-50 |
| ROW-175 鍵 × 見る（鍵の情報） | ○ | × | ○ | ○ | REQ-50 |
| ROW-176 鍵 × 見る（許し・頼み） | ○ | ○ | ○ | ○ | REQ-50 |
| ROW-177 鍵 × 消す（鍵） | ○ | × | ? | ○ | REQ-50 |
| ROW-178 鍵 × 認める（許しを出す） | ○ | × | × | × | REQ-50 |
| ROW-179 鍵 × 断る（頼みを断る） | ○ | × | × | × | REQ-50 |
| ROW-180 鍵 × 取り消す（許しを取り消す） | ○ | × | ? | ○ | REQ-50 |
| ROW-181 鍵 × 頼む（ほかの人の鍵を使いたいと頼む） | ? | ○ | ? | ○ | REQ-50 |
| ROW-182 鍵 × 使う（鍵を取り出す） | ○ | ○ | ? | ○ | REQ-50 |
| ROW-183 外部サービスの接続 × つなぐ（本人の OAuth を始める・Composio の接続を始める） | ? | ? | ○ | × | REQ-17 |
| ROW-184 外部サービスの接続 × 同意のリンクを作る | ○ | × | ― | ― | REQ-17 |
| ROW-185 外部サービスの接続 × 同意のリンクを使う（押す） | ○ | × | × | × | REQ-17 |
| ROW-186 外部サービスの接続 × 見る（本人の接続の状態・一覧） | ○ | × | ○ | × | REQ-17 |
| ROW-187 外部サービスの接続 × 取り消す（本人の接続を切る） | ○ | × | ○ | ○ | REQ-17 |
| ROW-188 外部サービスの接続 × 組織の接続アプリを作る・直す・止める・消す | ― | × | ○ | ○ | REQ-17 |
| ROW-189 外部サービスの接続 × 組織の接続アプリを見る | ― | ○ | ○ | ○ | REQ-17 |
| ROW-190 モデルの鍵 × 本人の鍵を登録する（API の鍵・サブスクのログイン） | ○ | × | ○ | × | REQ-27 |
| ROW-191 モデルの鍵 × 本人の鍵を見る（つないだ提供元・種類だけ） | ○ | × | ○ | × | REQ-27 |
| ROW-192 モデルの鍵 × 本人の鍵を消す（切る） | ○ | × | ○ | × | REQ-27 |
| ROW-193 モデルの鍵 × 本人の鍵と会社の鍵を切り替える | ○ | × | ○ | × | REQ-27 |
| ROW-194 モデルの鍵 × 組織の鍵を登録する | ― | × | ○ | ○ | REQ-27 |
| ROW-195 モデルの鍵 × 組織の鍵を見る（鍵の状態） | ― | × | ○ | ○ | REQ-27 |
| ROW-196 モデルの鍵 × 組織の鍵を消す | ― | × | ○ | ○ | REQ-27 |
| ROW-197 提案 × 見る（提案を出させる・読む） | ○ | × | ○ | × | REQ-42 |
| ROW-198 提案 × 消す・dismiss | ○ | × | ○ | × | REQ-42 |
| ROW-199 受信箱 × 開く（受信箱の一覧） | ○ | × | ○ | × | REQ-45 |
| ROW-200 受信箱 × 項目を見る | ○ | × | ○ | × | REQ-45 |
| ROW-201 受信箱 × 選ぶ（受信箱に出すループを決める） | ○ | × | ○ | × | REQ-45 |
| ROW-614 見張り × 出力で AI を起こす | ○ | ― | ― | ― | REQ-44 |

表 2（物 × 操作（まとめて足した 23 行が割れた 69 行））

| 列 | 既定 | 例外 |
|---|---|---|
| 運用の印 | 既定は ×（断） | 28/77（働き無しの 7 は省く） |
| 取り消せるか | 既定は ―（働き無し） | 24/77（働き無しの 53 は省く） |
| 外の人 | 既定は ×（断） | 8/77（働き無しの 13 は省く） |
| 作った人 | 既定は「持ち主」と同じ | 15/77（働き無しの 43 は省く） |
| AI（頼んでいない回） | 既定は「AI（人が頼んだ回）」と同じ | 10/77（働き無しの 12 は省く） |

例外の行:

- 運用の印: ROW-202 命令の承認 × 決める（許す・断る） → ○
- 運用の印: ROW-209 会話の裏の処理 × 始める（始める） → ?
- 運用の印: ROW-210 アプリの git × 住所を得る（`git-url` の口） → ?
- 運用の印: ROW-211 アプリの git × 住所を得る（アプリの一覧の `gitUrl`） → ?
- 運用の印: ROW-212 アプリの git × 取り出す（clone・fetch） → ?
- 運用の印: ROW-213 アプリの git × 押す（push。版が増えて、すぐ当たる） → ?
- 運用の印: ROW-216 名簿 × 名簿の様子を見る（`meta`） → ○
- 運用の印: ROW-217 名簿 × チャンネルの参加を尋ねる → ○
- 運用の印: ROW-218 名簿 × 名簿を書く（`POST /v1/directory`） → ○
- 運用の印: ROW-221 Slack の取り付け × つなぐ（管理つき: 取り付けを始める） → ○
- 運用の印: ROW-224 Slack の取り付け × 外す（取り付けの service から） → ○
- 運用の印: ROW-228 Slack の投稿 × 貯めた投稿を書く・チャンネルの方針を書く（`surface-cache`） → ○
- 運用の印: ROW-238 範囲の設定 × surface-cache の決まりを見る・変える（`/v1/surface-cache/policy`） → ○
- 運用の印: ROW-241 人（利用者）を外す・戻す × 外す（手で、`/v1/principals/:id/deactivate`） → ○
- 運用の印: ROW-242 人（利用者）を外す・戻す × 戻す（手で、`/v1/principals/:id/reactivate`） → ○
- 運用の印: ROW-243 人（利用者）を外す・戻す × 外す・戻す（Slack の名簿の同期） → ○
- 運用の印: ROW-246 サインインの印 × 作る（ブラウザを覚える） → ○
- 運用の印: ROW-247 サインインの印 × 使う（覚えた印で黙ってサインイン） → ○
- 運用の印: ROW-249 サインインの印 × 使い切りの印を消費する（claim） → ○
- 運用の印: ROW-250 招待 × 受け取る（リンクを押してサインインする） → ○
- 運用の印: ROW-256 画面の土台 × 読む（portal の favicon） → ○
- 運用の印: ROW-257 画面の土台 × 読む（portal 経由の `/assets/*`: 組み立てた JS・CSS） → ○
- 運用の印: ROW-260 画面の土台 × 読む（auth の favicon） → ○
- 運用の印: ROW-266 運用の口 × 読む（配備の層 `GET /v1/deployment-layer`） → ○
- 運用の印: ROW-267 運用の口 × 書く（配備の層 `PUT /v1/deployment-layer`） → ○
- 運用の印: ROW-270 運用の口 × 走らせる（動いている版の点検 `POST /v1/deployment/live-session`） → ○
- 運用の印: ROW-616 アプリ × 共有の知らせを受け取る → ?
- 運用の印: ROW-621 アプリ × 見る人の AMATE の画面に働きかける（サインアウトさせる・ほかのサイトに埋め込ませる） → ?
- 取り消せるか: ROW-202 命令の承認 × 決める（許す・断る） → ×
- 取り消せるか: ROW-204 ループの項目 × 話す（話す（項目に書いて AI に答えさせる）） → ×
- 取り消せるか: ROW-208 メール × 送る（送る（下書きを送る）） → ×
- 取り消せるか: ROW-209 会話の裏の処理 × 始める（始める） → ×
- 取り消せるか: ROW-210 アプリの git × 住所を得る（`git-url` の口） → ?
- 取り消せるか: ROW-211 アプリの git × 住所を得る（アプリの一覧の `gitUrl`） → ?
- 取り消せるか: ROW-212 アプリの git × 取り出す（clone・fetch） → ?
- 取り消せるか: ROW-213 アプリの git × 押す（push。版が増えて、すぐ当たる） → ?
- 取り消せるか: ROW-219 Slack の絵文字 × 足す → ×
- 取り消せるか: ROW-221 Slack の取り付け × つなぐ（管理つき: 取り付けを始める） → ○
- 取り消せるか: ROW-222 Slack の取り付け × つなぐ（自前の Slack app の札を入れる） → ○
- 取り消せるか: ROW-223 Slack の取り付け × 外す（管理画面から） → ○
- 取り消せるか: ROW-224 Slack の取り付け × 外す（取り付けの service から） → ○
- 取り消せるか: ROW-228 Slack の投稿 × 貯めた投稿を書く・チャンネルの方針を書く（`surface-cache`） → ×
- 取り消せるか: ROW-232 範囲の設定 × 見出しのピンを変える（範囲ごと） → ×
- 取り消せるか: ROW-233 範囲の設定 × 見出しのピンの組織の既定を変える → ×
- 取り消せるか: ROW-235 範囲の設定 × モデルの既定を変える → ○
- 取り消せるか: ROW-244 人（利用者）を外す・戻す × 招いた人（来客・メールでサインインする仲間）を外す（管理画面） → ×
- 取り消せるか: ROW-245 人（利用者）を外す・戻す × 招き直す（戻す、管理画面） → ×
- 取り消せるか: ROW-262 外部サービスの接続を使う × 使う（道具を動かす `execute`） → ×
- 取り消せるか: ROW-270 運用の口 × 走らせる（動いている版の点検 `POST /v1/deployment/live-session`） → ×
- 取り消せるか: ROW-616 アプリ × 共有の知らせを受け取る → ×
- 取り消せるか: ROW-618 メール × 下書きを直す（Outlook） → ×
- 取り消せるか: ROW-621 アプリ × 見る人の AMATE の画面に働きかける（サインアウトさせる・ほかのサイトに埋め込ませる） → ?
- 外の人: ROW-212 アプリの git × 取り出す（clone・fetch） → ?
- 外の人: ROW-213 アプリの git × 押す（push。版が増えて、すぐ当たる） → ?
- 外の人: ROW-214 アプリの git × 外の git に仲介で通す（`brokerGitHttp`） → ○
- 外の人: ROW-246 サインインの印 × 作る（ブラウザを覚える） → ?
- 外の人: ROW-256 画面の土台 × 読む（portal の favicon） → ○
- 外の人: ROW-257 画面の土台 × 読む（portal 経由の `/assets/*`: 組み立てた JS・CSS） → ○
- 外の人: ROW-260 画面の土台 × 読む（auth の favicon） → ○
- 外の人: ROW-621 アプリ × 見る人の AMATE の画面に働きかける（サインアウトさせる・ほかのサイトに埋め込ませる） → ?
- 作った人: ROW-204 ループの項目 × 話す（話す（項目に書いて AI に答えさせる）） → ―
- 作った人: ROW-231 範囲の設定 × 見出しのピンを見る（範囲ごと） → ―
- 作った人: ROW-232 範囲の設定 × 見出しのピンを変える（範囲ごと） → ―
- 作った人: ROW-234 範囲の設定 × モデルの既定を見る → ―
- 作った人: ROW-235 範囲の設定 × モデルの既定を変える → ―
- 作った人: ROW-236 範囲の設定 × AI が自分から話す決まりを見る → ―
- 作った人: ROW-237 範囲の設定 × AI が自分から話す決まりを変える → ―
- 作った人: ROW-239 なりすまし × 始める → ―
- 作った人: ROW-240 なりすまし × 止める → ○
- 作った人: ROW-244 人（利用者）を外す・戻す × 招いた人（来客・メールでサインインする仲間）を外す（管理画面） → ―
- 作った人: ROW-245 人（利用者）を外す・戻す × 招き直す（戻す、管理画面） → ―
- 作った人: ROW-250 招待 × 受け取る（リンクを押してサインインする） → ―
- 作った人: ROW-254 画面の状態 × 見る（`/api/playgrounds/:id`: HTML のファイルを遊び場として開く） → ―
- 作った人: ROW-611 メール × 招待に返事する（承諾・仮・辞退） → ○
- 作った人: ROW-616 アプリ × 共有の知らせを受け取る → ―
- AI（頼んでいない回）: ROW-208 メール × 送る（送る（下書きを送る）） → ×
- AI（頼んでいない回）: ROW-220 Slack の取り付け × 見る → ×
- AI（頼んでいない回）: ROW-221 Slack の取り付け × つなぐ（管理つき: 取り付けを始める） → ×
- AI（頼んでいない回）: ROW-222 Slack の取り付け × つなぐ（自前の Slack app の札を入れる） → ×
- AI（頼んでいない回）: ROW-223 Slack の取り付け × 外す（管理画面から） → ×
- AI（頼んでいない回）: ROW-232 範囲の設定 × 見出しのピンを変える（範囲ごと） → ×
- AI（頼んでいない回）: ROW-233 範囲の設定 × 見出しのピンの組織の既定を変える → ×
- AI（頼んでいない回）: ROW-235 範囲の設定 × モデルの既定を変える → ×
- AI（頼んでいない回）: ROW-244 人（利用者）を外す・戻す × 招いた人（来客・メールでサインインする仲間）を外す（管理画面） → ×
- AI（頼んでいない回）: ROW-245 人（利用者）を外す・戻す × 招き直す（戻す、管理画面） → ×

| 行 | 持ち主 | メンバー | 組織の管理者 | AI（人が頼んだ回） | 要件 |
|---|---|---|---|---|---|
| ROW-202 命令の承認 × 決める（許す・断る） | ○ | × | × | × | REQ-42 |
| ROW-203 命令の承認 × 見る（待っている承認を見る） | ○ | × | × | × | REQ-42 |
| ROW-204 ループの項目 × 話す（話す（項目に書いて AI に答えさせる）） | ○ | ○ | × | × | REQ-45 |
| ROW-205 受信箱 × 送った控えを見る（送った控えを見る（一覧・1 通）） | ○ | × | ― | × | REQ-45 |
| ROW-206 受信箱 × 見る人を決める（知らせの宛先を決める（viewers）） | ― | ― | ― | ― | REQ-45 |
| ROW-207 受信箱 × 見る人を決める（受信箱に出すループを選ぶ（PUT /v1/inbox）） | ○ | × | ― | × | REQ-45 |
| ROW-208 メール × 送る（送る（下書きを送る）） | ― | × | ― | ○ | REQ-1 |
| ROW-209 会話の裏の処理 × 始める（始める） | ― | ― | ― | ○ | REQ-43 |
| ROW-210 アプリの git × 住所を得る（`git-url` の口） | ? | ? | ? | ? | REQ-22 |
| ROW-211 アプリの git × 住所を得る（アプリの一覧の `gitUrl`） | ? | ? | ― | ? | REQ-22 |
| ROW-212 アプリの git × 取り出す（clone・fetch） | ? | ? | ― | ? | REQ-22 |
| ROW-213 アプリの git × 押す（push。版が増えて、すぐ当たる） | ? | ? | ― | ? | REQ-22 |
| ROW-214 アプリの git × 外の git に仲介で通す（`brokerGitHttp`） | ― | ― | ― | ○ | REQ-22 |
| ROW-215 名簿 × 名前から人を引く（`resolve`） | ― | ○ | ― | ○ | REQ-51 |
| ROW-216 名簿 × 名簿の様子を見る（`meta`） | ― | ― | ― | × | REQ-51 |
| ROW-217 名簿 × チャンネルの参加を尋ねる | ― | ― | ― | × | REQ-51 |
| ROW-218 名簿 × 名簿を書く（`POST /v1/directory`） | ― | ― | ― | × | REQ-51 |
| ROW-219 Slack の絵文字 × 足す | ― | ― | ― | ○ | REQ-49 |
| ROW-220 Slack の取り付け × 見る | ― | × | ○ | ○ | REQ-49 |
| ROW-221 Slack の取り付け × つなぐ（管理つき: 取り付けを始める） | ― | × | ○ | ○ | REQ-49 |
| ROW-222 Slack の取り付け × つなぐ（自前の Slack app の札を入れる） | ― | × | ○ | ○ | REQ-49 |
| ROW-223 Slack の取り付け × 外す（管理画面から） | ― | × | ○ | ○ | REQ-49 |
| ROW-224 Slack の取り付け × 外す（取り付けの service から） | ― | ― | ― | × | REQ-49 |
| ROW-225 Slack の投稿 × 名指したチャンネルの投稿を読む | ― | ― | ― | ○ | REQ-49 |
| ROW-226 Slack の投稿 × いまの会話の投稿を読む（名指し無し） | ― | ― | ― | ○ | REQ-49 |
| ROW-227 Slack の投稿 × 投稿のファイルを取る | ― | ― | ― | ○ | REQ-49 |
| ROW-228 Slack の投稿 × 貯めた投稿を書く・チャンネルの方針を書く（`surface-cache`） | ― | ― | ― | × | REQ-49 |
| ROW-229 範囲の設定 × SOUL を見る | ― | ― | ○ | ○ | REQ-53 |
| ROW-230 範囲の設定 × SOUL を変える | ― | ― | ○ | ○ | REQ-53 |
| ROW-231 範囲の設定 × 見出しのピンを見る（範囲ごと） | ○ | ○ | ○ | ○ | REQ-53 |
| ROW-232 範囲の設定 × 見出しのピンを変える（範囲ごと） | ○ | ○ | ― | ○ | REQ-53 |
| ROW-233 範囲の設定 × 見出しのピンの組織の既定を変える | ― | × | ○ | ○ | REQ-53 |
| ROW-234 範囲の設定 × モデルの既定を見る | ○ | ○ | ○ | ○ | REQ-53 |
| ROW-235 範囲の設定 × モデルの既定を変える | ○ | ○ | ○ | ○ | REQ-53 |
| ROW-236 範囲の設定 × AI が自分から話す決まりを見る | ○ | ○ | ○ | ○ | REQ-53 |
| ROW-237 範囲の設定 × AI が自分から話す決まりを変える | ○ | ○ | ○ | ○ | REQ-53 |
| ROW-238 範囲の設定 × surface-cache の決まりを見る・変える（`/v1/surface-cache/policy`） | ― | ― | ― | × | REQ-53 |
| ROW-239 なりすまし × 始める | × | × | ○ | × | REQ-53 |
| ROW-240 なりすまし × 止める | ― | ― | ― | × | REQ-53 |
| ROW-241 人（利用者）を外す・戻す × 外す（手で、`/v1/principals/:id/deactivate`） | ― | ― | ― | × | REQ-51 |
| ROW-242 人（利用者）を外す・戻す × 戻す（手で、`/v1/principals/:id/reactivate`） | ― | ― | ― | × | REQ-51 |
| ROW-243 人（利用者）を外す・戻す × 外す・戻す（Slack の名簿の同期） | ― | ― | ― | × | REQ-51 |
| ROW-244 人（利用者）を外す・戻す × 招いた人（来客・メールでサインインする仲間）を外す（管理画面） | × | × | ○ | ○ | REQ-51 |
| ROW-245 人（利用者）を外す・戻す × 招き直す（戻す、管理画面） | × | × | ○ | ○ | REQ-51 |
| ROW-246 サインインの印 × 作る（ブラウザを覚える） | ○ | × | ― | × | REQ-51 |
| ROW-247 サインインの印 × 使う（覚えた印で黙ってサインイン） | ○ | ― | ― | × | REQ-51 |
| ROW-248 サインインの印 × 取り消す（すべての端末から） | ○ | × | ○ | × | REQ-51 |
| ROW-249 サインインの印 × 使い切りの印を消費する（claim） | ― | ― | ― | × | REQ-51 |
| ROW-250 招待 × 受け取る（リンクを押してサインインする） | ○ | ― | ― | × | REQ-51 |
| ROW-251 画面の状態 × 見る（画面の状態） | ○ | × | ○ | × | REQ-51 |
| ROW-252 画面の状態 × 変える（画面の状態） | ○ | × | ○ | × | REQ-51 |
| ROW-253 画面の状態 × 見る（`/me`: 自分の名・権限・モデルの接続） | ○ | × | ○ | × | REQ-51 |
| ROW-254 画面の状態 × 見る（`/api/playgrounds/:id`: HTML のファイルを遊び場として開く） | ○ | ○ | ○ | ― | REQ-51 |
| ROW-255 API の目録 × 見る | ― | × | × | ○ | REQ-43 |
| ROW-256 画面の土台 × 読む（portal の favicon） | ― | ○ | ○ | ― | REQ-42 |
| ROW-257 画面の土台 × 読む（portal 経由の `/assets/*`: 組み立てた JS・CSS） | ― | ○ | ○ | ― | REQ-42 |
| ROW-258 画面の土台 × 読む（portal 経由の `/`・`manifest.webmanifest`・`brand-mark.svg`・web-ui の `favicon.svg`） | ― | ○ | ○ | ― | REQ-42 |
| ROW-259 画面の土台 × 読む（portal 経由の `/admin/`・admin の `brand-mark.svg`） | ― | ― | ― | ― | REQ-42 |
| ROW-260 画面の土台 × 読む（auth の favicon） | ― | ○ | ○ | ― | REQ-42 |
| ROW-261 画面の土台 × 読む（web-ui・admin を直に開いたとき: `/`・`/assets/*`・`manifest`・`brand-mark`・`/admin` の殻） | ― | ― | ― | ― | REQ-42 |
| ROW-262 外部サービスの接続を使う × 使う（道具を動かす `execute`） | × | × | ― | ○ | REQ-17 |
| ROW-263 外部サービスの接続を使う × 調べる（道具・アプリの目録 `tools`・`toolkits`） | ○ | ― | ○ | ○ | REQ-17 |
| ROW-264 外部サービスの接続を使う × 自分の Composio の id を見る（`identity`） | ○ | × | ― | ○ | REQ-17 |
| ROW-265 外部サービスの接続を使う × Slack の本人の連携を結ぶ（`slack/authorize`・`slack/complete`、状態の `slack`） | ○ | × | × | × | REQ-17 |
| ROW-266 運用の口 × 読む（配備の層 `GET /v1/deployment-layer`） | ― | ― | × | × | REQ-53 |
| ROW-267 運用の口 × 書く（配備の層 `PUT /v1/deployment-layer`） | ― | ― | × | × | REQ-53 |
| ROW-268 運用の口 × 読む（裏の仕事の持ち主 `GET /v1/background-work`） | ― | ― | ― | ― | REQ-53 |
| ROW-269 運用の口 × 書く（裏の仕事の持ち主 `POST /v1/background-work`） | ― | ― | ― | ― | REQ-53 |
| ROW-270 運用の口 × 走らせる（動いている版の点検 `POST /v1/deployment/live-session`） | ― | ― | × | × | REQ-53 |
| ROW-611 メール × 招待に返事する（承諾・仮・辞退） | ? | × | ○ | ? | REQ-1 |
| ROW-612 予定表 × 招待を出す・他人の予定に書く | ― | × | ― | × | REQ-1 |
| ROW-616 アプリ × 共有の知らせを受け取る | × | ○ | ― | ― | REQ-25 |
| ROW-617 メール × 読む（Outlook の受信箱と本文） | ― | × | ― | ○ | REQ-8 |
| ROW-618 メール × 下書きを直す（Outlook） | ― | × | ― | ○ | REQ-9 |
| ROW-619 作業場のファイル × 作業場の外を読む・書く・送る・公開する（「..」を含む名前） | ― | ― | ― | × | REQ-43 |
| ROW-620 Slack の合図 × 受ける（署名が無いか合わない合図、送った時刻が今から 5 分より離れた合図） | ― | ― | ― | ― | REQ-49 |
| ROW-621 アプリ × 見る人の AMATE の画面に働きかける（サインアウトさせる・ほかのサイトに埋め込ませる） | × | ? | ? | ? | REQ-22 |

表 3（③ 作る物 × 操作（アプリ・ファイル・作業場・名前を付けた作業場・スキル・共有の写し。本線 873283b9b で読み直した））

| 列 | 既定 | 例外 |
|---|---|---|
| 運用の印 | 既定は ×（断） | 14/51（働き無しの 7 は省く） |
| 取り消せるか | 既定は ―（働き無し） | 20/51（働き無しの 31 は省く） |

例外の行:

- 運用の印: ROW-119 アプリ × 公開する（新規） → ?
- 運用の印: ROW-120 アプリ × 公開し直す（同じ名前）・版を戻す → ?
- 運用の印: ROW-121 アプリ × 開く → ?
- 運用の印: ROW-122 アプリ × 一覧・詳細を見る → ?
- 運用の印: ROW-123 アプリ × ログを見る → ?
- 運用の印: ROW-124 アプリ × 名前を変える・表示名 → ?
- 運用の印: ROW-125 アプリ × 片づける（archive＝止める） → ?
- 運用の印: ROW-126 アプリ × 戻す（restore） → ?
- 運用の印: ROW-127 アプリ × 消す → ?
- 運用の印: ROW-128 アプリ × いつも動かす → ?
- 運用の印: ROW-129 アプリ × 埋め込みを許すサイト → ?
- 運用の印: ROW-131 アプリ × 外の人を招く・サインインなしで開けるようにする → ?
- 運用の印: ROW-90 ファイル × 会話で使う（分け与えたものが回に入る） → ○
- 運用の印: ROW-42 共有の写し × 見る（外向きの写し） → ○
- 取り消せるか: ROW-119 アプリ × 公開する（新規） → ×
- 取り消せるか: ROW-120 アプリ × 公開し直す（同じ名前）・版を戻す → ×
- 取り消せるか: ROW-121 アプリ × 開く → ?
- 取り消せるか: ROW-122 アプリ × 一覧・詳細を見る → ?
- 取り消せるか: ROW-123 アプリ × ログを見る → ?
- 取り消せるか: ROW-125 アプリ × 片づける（archive＝止める） → ×
- 取り消せるか: ROW-126 アプリ × 戻す（restore） → ×
- 取り消せるか: ROW-127 アプリ × 消す → ?
- 取り消せるか: ROW-128 アプリ × いつも動かす → ×
- 取り消せるか: ROW-130 アプリ × 共有する・外す（人・ch・組織） → ×
- 取り消せるか: ROW-131 アプリ × 外の人を招く・サインインなしで開けるようにする → ?
- 取り消せるか: ROW-87 ファイル × 上げかけを続ける・止める → ×
- 取り消せるか: ROW-90 ファイル × 会話で使う（分け与えたものが回に入る） → ×
- 取り消せるか: ROW-96 作業場 × 作る → ×
- 取り消せるか: ROW-97 作業場 × 使う（命令を動かす） → ×
- 取り消せるか: ROW-99 作業場 × 状態を見る・再起動 → ×
- 取り消せるか: ROW-100 作業場 × しまう（retire） → ×
- 取り消せるか: ROW-104 名前を付けた作業場 × 名前を付ける（作る） → ?
- 取り消せるか: ROW-105 名前を付けた作業場 × 別の会話をつなぐ → ?
- 取り消せるか: ROW-39 共有の写し × 作る → ×

マスの印が同じ操作は 1 行にまとめ、元の行の id を右端に並べる。

| 物 | 操作 | 作った人 | 持ち主 | メンバー | 組織の管理者 | AI（人が頼んだ回） | AI（頼んでいない回） | 外の人 | 要件 | 行 |
|---|---|---|---|---|---|---|---|---|---|---|
| アプリ | 公開する（新規） | ? | ○ | ○ | ＝ | ○ | ○ | × | REQ-22 | ROW-119 |
| アプリ | 公開し直す（同じ名前）・版を戻す | ○ | ○ | ○ | ＝ | ○ | ○ | × | REQ-22 | ROW-120 |
| アプリ | 開く | ? | ? | ○ | ? | ? | ? | × | REQ-22 | ROW-121 |
| アプリ | 一覧・詳細を見る | ? | ? | ○ | ○ | ? | ? | × | REQ-22 | ROW-122 |
| アプリ | ログを見る・名前を変える・表示名・片づける（archive＝止める）・戻す（restore）・いつも動かす・埋め込みを許すサイト・外の人を招く・サインインなしで開けるようにする | ? | ? | ? | ? | ? | ? | × | REQ-22 | ROW-123・ROW-124・ROW-125・ROW-126・ROW-128・ROW-129・ROW-131 |
| アプリ | 消す | ? | ? | ? | ? | ? | ? | ? | REQ-22 | ROW-127 |
| アプリ | 共有する・外す（人・ch・組織） | ? | ? | × | ? | ○ | ○ | × | REQ-22 | ROW-130 |
| アプリ | 持ち主を移す | ○ | ○ | × | ＝ | ○ | × | × | REQ-22 | ROW-132 |
| ファイル | 上げる | ＝ | ○ | × | ○ | ○ | ○ | × | REQ-46 | ROW-86 |
| ファイル | 上げかけを続ける・止める | ○ | ＝ | ＝ | ＝ | ○ | ○ | × | REQ-46 | ROW-87 |
| ファイル | 一覧・開く・書き出す | ＝ | ○ | ○ | ○ | ○ | ○ | × | REQ-46 | ROW-88・ROW-89・ROW-94 |
| ファイル | 会話で使う（分け与えたものが回に入る） | ＝ | ○ | ○ | ＝ | ○ | ○ | × | REQ-46 | ROW-90 |
| ファイル | 分け与える | ○ | ○ | × | ＝ | ○ | ○ | × | REQ-46 | ROW-91 |
| ファイル | 許しを外す・消す | × | × | × | × | × | × | × | REQ-46 | ROW-92・ROW-93 |
| 作業場 | 一覧・作る・既定にする・しまう（retire） | ＝ | ○ | × | ○ | ○ | ○ | × | REQ-43 | ROW-95・ROW-96・ROW-98・ROW-100 |
| 作業場 | 使う（命令を動かす）・状態を見る・再起動 | ＝ | ○ | × | ＝ | ○ | ○ | × | REQ-43 | ROW-97・ROW-99 |
| 名前を付けた作業場 | 一覧 | ? | ○ | × | ? | ○ | ○ | × | REQ-43 | ROW-103 |
| 名前を付けた作業場 | 名前を付ける（作る） | ? | ? | × | ? | ○ | ○ | × | REQ-43 | ROW-104 |
| 名前を付けた作業場 | 別の会話をつなぐ | ○ | ○ | × | ＝ | ○ | ○ | × | REQ-43 | ROW-105 |
| 名前を付けた作業場 | 外す・名前を変える・消す | × | × | × | × | × | × | × | REQ-43 | ROW-106 |
| スキル | 作る | ＝ | ○ | × | ＝ | ○ | ○ | × | REQ-47 | ROW-107 |
| スキル | 見る（一覧）・見る（本文） | ○ | ○ | ○ | ○ | ○ | ○ | × | REQ-47 | ROW-108・ROW-109 |
| スキル | 直す・戻す・共有する（grant）・持ち主を移す（move） | ○ | ○ | × | ＝ | ○ | ○ | × | REQ-47 | ROW-110・ROW-112・ROW-114・ROW-117 |
| スキル | 片づける | ○ | ○ | × | ○ | ○ | ○ | × | REQ-47 | ROW-111 |
| スキル | 消す（記録を消す） | ＝ | ○ | × | ○ | ○ | ○ | × | REQ-47 | ROW-113 |
| スキル | 共有を外す | × | × | × | × | × | × | × | REQ-47 | ROW-115 |
| スキル | 組織に上げる（promote）・パックの登録・取り込み・取り込み直し・直す・外す | × | × | × | ○ | ○ | × | × | REQ-47 | ROW-116・ROW-118 |
| 共有の写し | 作る・見る（内向き） | ○ | ○ | ○ | ＝ | × | × | × | REQ-42 | ROW-39・ROW-41 |
| 共有の写し | 見る（外向きの写し） | ○ | ○ | ○ | ＝ | × | × | ○ | REQ-42 | ROW-42 |
| 共有の写し | 作った人が外れた・組織を離れた後・取り消す・直す・持ち主を移す・書き出す | × | × | × | × | × | × | × | REQ-42 | ROW-43・ROW-44・ROW-45 |

### GRD-2 会話の種類

| 列 | 既定 | 例外 |
|---|---|---|
| DM | 既定は ○（許） | 0/22 |
| 公開チャンネル | 既定は ○（許） | 1/22 |
| グループ DM | 既定は ○（許） | 1/22 |
| 個人の範囲 | 既定は ○（許） | 0/22 |

例外の行:

- 公開チャンネル: ROW-287 群れ × 共有の構え isolated → ?
- グループ DM: ROW-287 群れ × 共有の構え isolated → ?

マスの値: 非公開チャンネル / 来客がいる会話（(a) 社内の Slack に来客がいる） / 来客がいる会話（(b) ほかの会社の Slack として入れたアカウント） / Web のプロジェクト / 組織の範囲 の順に印を並べる。

| 行 | isolated | open | 要件 |
|---|---|---|---|
| 会話の turn | ○ / × / ○ / ○ / ― | ○ / × / ○ / ○ / ― | REQ-42 |
| 定期実行 | ○ / ? / ? / ○ / ○ | ○ / ? / ? / ○ / ○ | REQ-44 |
| ループ | ○ / ? / ? / ○ / ? | ○ / ? / ? / ○ / ? | REQ-45 |
| webhook | ○ / ? / ? / ○ / ? | ○ / ? / ? / ○ / ? | REQ-44 |
| 見張り | ○ / ? / ? / ○ / ? | ○ / ? / ? / ○ / ? | REQ-44 |
| ファイル | ○ / ○ / ○ / ○ / ○ | ○ / ○ / ○ / ○ / ○ | REQ-46 |
| 記憶 | ○ / ○ / × / ○ / ○ | ○ / ○ / × / ○ / ○ | REQ-48 |
| アプリの公開と共有 | ○ / ○ / ○ / ○ / ○ | ○ / ○ / ○ / ○ / ○ | REQ-22 |
| 群れ | ? / ○ / × / ? / ? | ○ / ○ / × / ○ / ? | REQ-42 |
| 子の AI | ○ / ○ / ? / ○ / ? | ○ / ○ / ? / ○ / ? | REQ-42 |
| 接続の鍵・キーチェーンの使用 | ○ / ? / × / ○ / ― | ? / ? / × / ? / ? | REQ-50 |

### GRD-3 言葉

マスの値: ja を求めた人 / en を求めた人 の順に印を並べる。

| 行 | t() の訳 | 上流の英語の定数 | fork の日本語 | AI の生成 | 要件 |
|---|---|---|---|---|---|
| web-ui | ○ / ○ | ? / ? | ― / ― | × / × | REQ-42 |
| 管理画面 | ○ / ○ | ? / ? | ― / ― | ○ / ○ | REQ-53 |
| portal | ○ / ? | ? / ? | ― / ― | ? / ? | REQ-51 |
| サインイン | ○ / ○ | ? / ? | ― / ? | ? / ? | REQ-51 |
| Slack | ○ / ? | ? / ? | ― / ― | ? / ? | REQ-49 |
| メール | ? / ? | ? / ? | ― / ? | ? / ? | REQ-51 |
| AI の文 | ○ / ○ | × / ? | ? / ? | ○ / ○ | REQ-42 |
| 来客の画面 | ○ / ○ | （行が無い） | （行が無い） | （行が無い） | REQ-23 |

名前が 2 つの軸のほかに札か注を持つ行:

- ROW-293 W1 web-ui × t() の訳
- ROW-294 W2 web-ui × 上流の英語の定数
- ROW-295 W3 web-ui × fork の日本語
- ROW-296 W4 web-ui × AI の生成
- ROW-297 A1 管理画面 × t() の訳（後から置き換える目録）
- ROW-298 A2 管理画面 × 上流の英語の定数
- ROW-299 A3 管理画面 × fork の日本語
- ROW-300 A4 管理画面 × AI の生成
- ROW-301 P1 portal × t() の訳
- ROW-302 P2 portal × 上流の英語の定数
- ROW-303 P3 portal × fork の日本語
- ROW-304 P4 portal × AI の生成
- ROW-305 U1 サインイン × t() の訳
- ROW-306 U2 サインイン × 上流の英語の定数
- ROW-307 U3 サインイン × fork の日本語
- ROW-308 U4 サインイン × AI の生成
- ROW-309 S1 Slack × t() の訳
- ROW-310 S2 Slack × 上流の英語の定数
- ROW-311 S3 Slack × fork の日本語
- ROW-312 S4 Slack × AI の生成
- ROW-313 E1 メール × t() の訳
- ROW-314 E2 メール × 上流の英語の定数
- ROW-315 E3 メール × fork の日本語
- ROW-316 E4 メール × AI の生成
- ROW-317 I1 AI の文 × t() の訳
- ROW-318 I2 AI の文 × 上流の英語の定数
- ROW-319 I3 AI の文 × fork の日本語
- ROW-320 I4 AI の文 × AI の生成
- ROW-607 G1 来客の画面 × t() の訳

### GRD-4 監査

表 1（操作）

| 列 | 既定 | 例外 |
|---|---|---|
| 通った | 既定は 残る | 21/63 |
| 断った | 既定は 残らない | 33/63 |
| 失敗した | 既定は 残らない | 38/63 |

例外の行:

- 通った: ROW-321 A0 認可の門 → ?
- 通った: ROW-325 K4 頼みの期限切れ → ?
- 通った: ROW-326 K5 鍵の取り出し → ?
- 通った: ROW-327 K6 一度だけの鍵の使い切り → 残らない
- 通った: ROW-332 K11 git の仲介 → ?
- 通った: ROW-336 K15 MCP の道具の呼び出し → ?
- 通った: ROW-337 X1 外への通信の門 → ?
- 通った: ROW-340 C3 cron の手動の起動 → 残らない
- 通った: ROW-344 C7 見張りの作成・解除（・） → 残らない
- 通った: ROW-346 C9 ループの作成・変更（・） → 残らない
- 通った: ROW-348 C11 ループの出力の決め・自動で出す許し → 残らない
- 通った: ROW-350 C13 ループの自動の出荷・隔離 → ?
- 通った: ROW-354 D4 アプリの共有・公開の設定・移譲（・） → ?
- 通った: ROW-355 D5 アプリの止める・アーカイブ・戻す → ?
- 通った: ROW-356 D6 アプリの git push → ?
- 通った: ROW-357 D7 管理者がアプリへ中継する読み書き → ?
- 通った: ROW-359 P1 管理者の権限を与える・外す（起動時） → ?
- 通った: ROW-366 P8 サインイン（plugins/auth のパスワード・メールのリンク） → 残らない
- 通った: ROW-367 P9 サインインのセッションの作成・使用・取り消し → ?
- 通った: ROW-383 T9 群れの起動・操作（・） → ?
- 通った: ROW-384 T10 記憶の自動の書き込み（・） → ?
- 断った: ROW-322 K1 キーチェーンの鍵の保存・削除・許しの取り消し → ?
- 断った: ROW-324 K3 頼みの承認・断り（Slack） → ?
- 断った: ROW-325 K4 頼みの期限切れ → ?
- 断った: ROW-326 K5 鍵の取り出し → ?
- 断った: ROW-327 K6 一度だけの鍵の使い切り → 残る
- 断った: ROW-328 K7 受け渡しリンクの発行 → ?
- 断った: ROW-329 K8 受け渡しリンクの受け取り → ?
- 断った: ROW-330 K9 メールの仲介役 → 残る
- 断った: ROW-331 K10 credential broker → 残る
- 断った: ROW-332 K11 git の仲介 → ?
- 断った: ROW-334 K13 Composio の実行・接続 → ?
- 断った: ROW-335 K14 本人の AI の口座 → ?
- 断った: ROW-336 K15 MCP の道具の呼び出し → ?
- 断った: ROW-337 X1 外への通信の門 → ?
- 断った: ROW-341 C4 cron の見回りの発火 → ?
- 断った: ROW-346 C9 ループの作成・変更（・） → ?
- 断った: ROW-347 C10 ループの削除・起動・試しの仕分け → ?
- 断った: ROW-349 C12 ループの項目の操作（外へ送る） → ?
- 断った: ROW-350 C13 ループの自動の出荷・隔離 → ?
- 断った: ROW-351 D1 ファイルの上げ（管理画面） → ?
- 断った: ROW-352 D2 ファイルの共有（AI の道具） → ?
- 断った: ROW-353 D3 アプリの公開・版・戻し（・） → ?
- 断った: ROW-354 D4 アプリの共有・公開の設定・移譲（・） → ?
- 断った: ROW-355 D5 アプリの止める・アーカイブ・戻す → ?
- 断った: ROW-356 D6 アプリの git push → ?
- 断った: ROW-357 D7 管理者がアプリへ中継する読み書き → ?
- 断った: ROW-365 P7 サインイン（portal） → ?
- 断った: ROW-366 P8 サインイン（plugins/auth のパスワード・メールのリンク） → ?
- 断った: ROW-374 M7 Slack の導入・鍵 → ?
- 断った: ROW-377 T3 命令の承認の決め → 残る
- 断った: ROW-378 T4 命令が承認を求める・方針で拒む（・） → ?
- 断った: ROW-379 T5 中身の安全の検査（・・） → 残る
- 断った: ROW-384 T10 記憶の自動の書き込み（・） → ?
- 失敗した: ROW-322 K1 キーチェーンの鍵の保存・削除・許しの取り消し → ?
- 失敗した: ROW-323 K2 鍵の頼み → ?
- 失敗した: ROW-324 K3 頼みの承認・断り（Slack） → ?
- 失敗した: ROW-325 K4 頼みの期限切れ → ?
- 失敗した: ROW-326 K5 鍵の取り出し → ?
- 失敗した: ROW-328 K7 受け渡しリンクの発行 → ?
- 失敗した: ROW-329 K8 受け渡しリンクの受け取り → ?
- 失敗した: ROW-330 K9 メールの仲介役 → 残る
- 失敗した: ROW-331 K10 credential broker → ?
- 失敗した: ROW-332 K11 git の仲介 → ?
- 失敗した: ROW-334 K13 Composio の実行・接続 → ?
- 失敗した: ROW-335 K14 本人の AI の口座 → ?
- 失敗した: ROW-336 K15 MCP の道具の呼び出し → ?
- 失敗した: ROW-337 X1 外への通信の門 → ?
- 失敗した: ROW-341 C4 cron の見回りの発火 → ?
- 失敗した: ROW-343 C6 webhook の受け取り → ?
- 失敗した: ROW-345 C8 見張りの発火 → ?
- 失敗した: ROW-349 C12 ループの項目の操作（外へ送る） → ?
- 失敗した: ROW-350 C13 ループの自動の出荷・隔離 → ?
- 失敗した: ROW-351 D1 ファイルの上げ（管理画面） → ?
- 失敗した: ROW-352 D2 ファイルの共有（AI の道具） → ?
- 失敗した: ROW-353 D3 アプリの公開・版・戻し（・） → ?
- 失敗した: ROW-355 D5 アプリの止める・アーカイブ・戻す → ?
- 失敗した: ROW-356 D6 アプリの git push → 残る
- 失敗した: ROW-357 D7 管理者がアプリへ中継する読み書き → ?
- 失敗した: ROW-361 P3 ID の結合（Composio の連携） → ?
- 失敗した: ROW-363 P5 招待・外部の利用者 → ?
- 失敗した: ROW-364 P6 管理者の自動付与 → ?
- 失敗した: ROW-367 P9 サインインのセッションの作成・使用・取り消し → ?
- 失敗した: ROW-368 M1 組織の設定 → ?
- 失敗した: ROW-369 M2 モデル・提供元・MCP サーバ → ?
- 失敗した: ROW-372 M5 利用者の初期化・状態 → ?
- 失敗した: ROW-374 M7 Slack の導入・鍵 → ?
- 失敗した: ROW-377 T3 命令の承認の決め → ?
- 失敗した: ROW-378 T4 命令が承認を求める・方針で拒む（・） → 残る
- 失敗した: ROW-379 T5 中身の安全の検査（・・） → 残る
- 失敗した: ROW-381 T7 会話の操作（複製・付け替え・変更・ピン） → ?
- 失敗した: ROW-384 T10 記憶の自動の書き込み（・） → 残る

表 2（操作（本線 bca3d46ea で読んだ、GRD-12 の入口のうち上の表に無いもの））

| 列 | 既定 | 例外 |
|---|---|---|
| 通った | 既定は 残る | 0/3（働き無しの 2 は省く） |
| 断った | 既定は 残らない | 0/3（働き無しの 3 は省く） |
| 失敗した | 既定は 残らない | 0/3（働き無しの 2 は省く） |

### GRD-5 鍵

マスの値: 許のある列 生＝生の値、仲介＝仲介役を通す、許し＝許しを通す、本人＝自分の鍵、配備＝配備全体の鍵、引数＝実行の引数。? を頭に付けたものは許が無く未確かめのある列、※ は枝で判定が分かれる列。許も未確かめも無く断があれば「届かない」。

| 行 | 作業場 | core | MCP サーバ | 仲介役 | 外への通信 | 要件 |
|---|---|---|---|---|---|---|
| キーチェーンの鍵 | 生・許し・本人・?引数 | 生・本人・配備 | 届かない | 届かない | ?生・?許し・?本人 | REQ-50 |
| Google のメールの host | 生・本人・?引数 | 生・本人 | ?本人 | 届かない | ?生・?許し・?本人 | REQ-2 |
| Google のメールでない host | 生・許し・本人・配備・?引数 | 生・本人・配備 | 生・本人 | 届かない | ?生・?許し・?本人・?配備 | REQ-17 |
| Microsoft | 仲介・本人・?引数 | 生・?仲介・本人 | ?本人 | 生・仲介・本人 | ?生・?許し | REQ-3 |
| Slack | 生・許し・本人・配備・?引数 | 生・本人・配備 | 生・本人 | ― | ?生・?許し・?本人・?配備 | REQ-49 |
| GitHub | 生・許し・本人・配備・?引数 | 生・?許し・本人 | 生・本人 | ― | ?生・?許し・?本人・?配備 | REQ-17 |
| Linear・Notion・Dropbox・X | 生・許し・本人・配備・引数 | 生・本人 | 生・本人 | 届かない | ?生・?許し・?本人・?配備 | REQ-17 |
| MCP の資格 | ― | 生・本人・配備 | 生・?本人・配備 | ― | 生・本人・配備 | REQ-17 |
| 配備の環境変数の鍵 | 配備・引数 | 生・配備・引数 | 届かない | 生・仲介・?許し・配備・引数 | 生・配備 | ― |
| AI の口座の鍵 | 仲介・?許し・引数 | 生・?許し・本人・配備・?引数 | 届かない | 生・?仲介・?本人・?配備・?引数 | ?生・?仲介・?本人・?配備・?引数 | REQ-27 |
| 仲介役の札 | 生・仲介・許し・本人・配備・?引数 | 生・配備 | 届かない | 生・仲介・許し・本人・配備 | 生・配備・引数 | ― |
| 同意用の印（aud=oauth-consent） | （行が無い） | 生・配備 | （行が無い） | （行が無い） | （行が無い） | REQ-17 |

名前が 2 つの軸のほかに札か注を持つ行:

- ROW-435 仲介役の札 × 作業場（公開したアプリの箱を含む）

### GRD-6 失敗

マスの値: 許のある列 再＝再試行する、知＝人に知らせる、黙＝黙る。? を頭に付けたものは許が無く未確かめのある列、※ は枝で判定が分かれる列。許も未確かめも無く断があれば「どれもしない」。

| 行 | 落ちる | 遅い | 認証切れ | 量の制限 | 来客の招待の 1 日の上限 | 失敗が続く | 断る・落ちる | 要件 |
|---|---|---|---|---|---|---|---|---|
| AI の提供元 | 再・知・黙 | ?再・?知・?黙 | 知・?黙 | 再・知 | （行が無い） | （行が無い） | （行が無い） | REQ-27 |
| Slack | 再・知・黙 | 知・?黙 | 再・黙 | 再・知・黙 | （行が無い） | （行が無い） | （行が無い） | REQ-49 |
| Gmail・Google | 再・知・黙 | ?知・?黙 | 知・?黙 | ?再・知・?黙 | （行が無い） | （行が無い） | （行が無い） | REQ-2 |
| Microsoft Graph | 知 | ?知・?黙 | 知・?黙 | ?再・知 | （行が無い） | （行が無い） | （行が無い） | REQ-3 |
| Postgres | 再・黙 | ?黙 | 再・?知・黙 | ?知・?黙 | （行が無い） | （行が無い） | （行が無い） | ― |
| 作業場 | 再・知・?黙 | ?知 | ?知・?黙 | ?知・?黙 | （行が無い） | （行が無い） | （行が無い） | REQ-43 |
| MCP サーバ | 知・黙 | 知・黙 | 再・知・黙 | ?知・?黙 | （行が無い） | （行が無い） | （行が無い） | REQ-17 |
| メールの送り手 | ?知・黙 | 知・黙 | ?黙 | 黙 | ?再・?知・?黙 | （行が無い） | （行が無い） | REQ-51・REQ-23 |
| IdP | 再・知・黙 | ?黙 | ?知・?黙 | ?再・?知・?黙 | （行が無い） | （行が無い） | （行が無い） | REQ-51 |
| ループの発火 | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | 再・?知・?黙 | （行が無い） | REQ-45 |
| 検索の探し先（ファイル・Slack など） | ?再・?知 | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | REQ-48 |
| core（auth が試した回数を記録する先） | ?再・?知 | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | REQ-51 |
| 仲介役の向こうの外部サービス | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | （行が無い） | ?再・?知・?黙 | REQ-50 |

名前が 2 つの軸のほかに札か注を持つ行:

- ROW-440 L1 AI の提供元 × 落ちる（5xx・接続断・stream の切れ）
- ROW-441 L2 AI の提供元 × 遅い
- ROW-442 L3 AI の提供元 × 認証切れ
- ROW-443 L4 AI の提供元 × 量の制限（429・529・quota）
- ROW-444 S1 Slack × 落ちる
- ROW-445 S2 Slack × 遅い
- ROW-446 S3 Slack × 認証切れ（bot token の取り消し）
- ROW-447 S4 Slack × 量の制限（429）
- ROW-448 G1 Gmail・Google × 落ちる
- ROW-449 G2 Gmail・Google × 遅い
- ROW-450 G3 Gmail・Google × 認証切れ（refresh の失敗・取り消し）
- ROW-451 G4 Gmail・Google × 量の制限（429・quota）
- ROW-452 M1 Microsoft Graph × 落ちる
- ROW-453 M2 Microsoft Graph × 遅い
- ROW-454 M3 Microsoft Graph × 認証切れ
- ROW-455 M4 Microsoft Graph × 量の制限（429・throttling）
- ROW-456 P1 Postgres × 落ちる（接続断・起動時に無い）
- ROW-457 P2 Postgres × 遅い（query が返らない）
- ROW-458 P3 Postgres × 認証切れ（パスワードの変更・権限）
- ROW-459 P4 Postgres × 量の制限（接続の枯渇）
- ROW-460 X1 作業場 × 落ちる（起動失敗・docker が止まる）
- ROW-461 X2 作業場 × 遅い（命令の時間切れ）
- ROW-462 X3 作業場 × 認証切れ（e2b・modal の鍵）
- ROW-463 X4 作業場 × 量の制限（429・capacity）
- ROW-464 C1 MCP サーバ × 落ちる
- ROW-465 C2 MCP サーバ × 遅い
- ROW-466 C3 MCP サーバ × 認証切れ
- ROW-467 C4 MCP サーバ × 量の制限（429）
- ROW-468 E1 メールの送り手 × 落ちる
- ROW-469 E2 メールの送り手 × 遅い
- ROW-470 E3 メールの送り手 × 認証切れ（送り手の鍵）
- ROW-471 E4 メールの送り手 × 量の制限（送り手の 429・自前の上限）
- ROW-472 I1 IdP × 落ちる（discovery・token・userinfo・JWKS）
- ROW-473 I2 IdP × 遅い
- ROW-474 I3 IdP × 認証切れ（招待・凍結の API）
- ROW-475 I4 IdP × 量の制限
- ROW-624 E5 メールの送り手 × 来客の招待の 1 日の上限
- ROW-625 W1 ループの発火 × 失敗が続く
- ROW-626 Q1 検索の探し先（ファイル・Slack など）× 落ちる
- ROW-627 A1 core（auth が試した回数を記録する先）× 落ちる
- ROW-628 B1 仲介役の向こうの外部サービス × 断る・落ちる（401・403・429・5xx・答え無し）

### GRD-7 耐久

表 1（置き場の状態）

| 行 | 複数の台が同時に動く | 再起動・配備の入れ替え | 同時の書き込み | 要件 |
|---|---|---|---|---|
| ROW-476 P1 run の lease と重複の番号 | ○ | ? | ○ | ― |
| ROW-477 P2 会話の受け持ちと追記 | ○ | ○ | ○ | ― |
| ROW-478 P3 送り出しの outbox | ○ | ○ | ○ | ― |
| ROW-479 P4 cron（発火記録） | ○ | ○ | ○ | ― |
| ROW-480 P5 trigger・webhook・ループの重複の印 | × | × | ○ | ― |
| ROW-481 P6 ループ（・・） | ○ | ○ | ○ | ― |
| ROW-482 P7 監査 | × | ? | ○ | ― |
| ROW-484 P9 予算・費用 | × | × | × | ― |
| ROW-485 P10 速さの制限 | ? | ? | ? | ― |
| ROW-486 P11 番と錠（leader lease・advisory lock・） | ○ | ○ | × | ― |
| ROW-488 P13 設定の保存（DurableMap） | ○ | ○ | × | ― |
| ROW-490 P15 ファイルの記録 | ○ | ? | ○ | ― |
| ROW-491 P16 アプリの記録 | ○ | ○ | × | ― |
| ROW-493 P18 移行 | ○ | ○ | ○ | ― |
| ROW-495 R2 記憶の取り込みの溜め | × | × | ○ | ― |
| ROW-496 R3 設定の写し | × | ○ | × | ― |
| ROW-498 R5 回の途中の表示 | × | × | ○ | ― |
| ROW-500 R7 文脈の頼みの札（・・） | × | × | ? | ― |
| ROW-501 R8 間引き（断りの返事、速さの知らせ） | × | × | ○ | ― |
| ROW-502 R9 キャッシュ（名簿 5 分、人の分類 10 秒、DurableMap） | × | ○ | ○ | ― |
| ROW-504 R11 公開アプリの口の番号 | ? | × | ○ | ― |
| ROW-505 R12 ループの持ち主のキャッシュ | × | ○ | × | ― |
| ROW-506 R13 安全の検査の処理中（・） | × | ○ | ○ | ― |
| ROW-507 F1 ファイルの中身（ の既定は local） | × | ○ | ○ | ― |
| ROW-508 F2 受け渡しの置き場 | × | ○ | ○ | ― |
| ROW-509 F3 workspace の store | ? | ? | ? | ― |
| ROW-510 F4 作業場（local の docker volume・） | × | ○ | ? | ― |
| ROW-511 F5 公開アプリの docker と中身 | × | ○ | ○ | ― |
| ROW-512 F6 アプリの git（写しは Postgres か S3） | ○ | ○ | ○ | ― |
| ROW-513 F7 core の tmp（Pi の回の使い捨ての置き場 agentDir） | ○ | ? | ? | ― |
| ROW-514 F8 Codex の auth.json | × | ○ | ○ | ― |
| ROW-515 E1 Slack へ送る（ の目印） | × | ○ | ○ | ― |
| ROW-516 E2 Slack から受ける（台の中の LRU、DB の、run の重複の番号） | ○ | ○ | ○ | ― |
| ROW-517 E3 S3 | ○ | ○ | ○ | ― |
| ROW-518 E4 AI の提供元 | ? | ― | ? | ― |
| ROW-519 E5 回のやり直しで外へ出る作用（道具の副作用） | ○ | ? | ? | ― |
| ROW-630 P22 群れの求めの番号と伝言 | ○ | ○ | ○ | ― |

表 2（置き場の状態（本線 763b17dd6 で読み直した））

| 行 | 複数の台が同時に動く | 再起動・配備の入れ替え | 同時の書き込み | 要件 |
|---|---|---|---|---|
| ROW-483 P8 事象の表（error_events・egress_events・credential_usage） | ○ | × | ○ | ― |
| ROW-487 P12 裏の仕事の持ち主と drain（・・） | ? | ? | ○ | ― |
| ROW-489 P14 記憶のノート | ○ | ○ | ○ | ― |
| ROW-492 P17 スキル | × | ○ | × | ― |
| ROW-494 R1 外への通信の記録の溜め（・） | ? | × | × | ― |
| ROW-497 R4 会話と run を memory に置く設定（・・） | ― | ― | ― | ― |
| ROW-503 R10 予算（上限を決めていないとき） | ― | ― | ― | ― |
| ROW-610 P19 利用者の止め（回が始まる前の止め） | ○ | ○ | ○ | ― |
| ROW-629 P21 鍵の頼みの期限切れの知らせ | ○ | ○ | ? | ― |
| ROW-631 P23 止めた見張りの片づけ | ○ | ○ | ○ | ― |
| ROW-632 P24 本人向けの知らせの列（命令の承認の頼み） | ? | ○ | ? | ― |

表 3（置き場の状態（取り込みで上流 efcbae65e を載せた 9ec72cd10 で読み直した））

| 行 | 複数の台が同時に動く | 再起動・配備の入れ替え | 同時の書き込み | 要件 |
|---|---|---|---|---|
| ROW-499 R6 Codex の端末ログインの途中 | ○ | ○ | ○ | ― |

### GRD-8 モデルの実行

表 1（機能）

| 行 | 使う鍵 | 鍵が無いとき | 個人の AI 接続のスイッチ（individual-model-auth） | 画面 | 要件 |
|---|---|---|---|---|---|
| ROW-521 A2 Web の、AI が立てた会話 | 会社 | ? | 効かない | env か API だけ | REQ-27 |
| ROW-522 A3 Slack の mention・DM | 本人 | ? | 効く | 見えて変えられる | REQ-27 |
| ROW-523 A4 Slack の thread の続き（ambient の回） | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |
| ROW-524 A5 Slack の ambient の判定の後の回 | 本人 | ? | 効く | 見えて変えられる | REQ-27 |
| ROW-525 A6 外の Slack | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |
| ROW-526 A7 定期実行（cron） | 会社 | ? | 効かない | 見えて変えられる | REQ-27 |
| ROW-527 A8 ループ | 会社 | ? | 効かない | ? | REQ-27 |
| ROW-528 A9 webhook | 会社 | ? | 効かない | ? | REQ-27 |
| ROW-529 A10 見張り（monitors） | 会社 | ? | 効かない | ? | REQ-27 |
| ROW-530 A11 子の AI（swarms・subagent・delegate） | 会社 | ? | 効かない | 見えて変えられる | REQ-27 |
| ROW-531 A12 ブラウザのモデル | 本人 | ? | 効く | ? | REQ-27 |
| ROW-532 A13 補助: 題名・承認の要約 | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |
| ROW-533 A14 補助: 判定役（ambient・goal） | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |
| ROW-534 A15 補助: 検出（ambient の回に返事をするか） | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |
| ROW-535 A16 補助: 検査（security screen） | 会社 | 一般の文か黙る | 効かない | ? | REQ-27 |
| ROW-536 A17 補助: 記憶・履歴の要約 | 会社 | 一般の文か黙る | 効かない | env か API だけ | REQ-27 |

表 2（HARNESS × モデルに届く鍵）

| 行 | CLAUDE_CODE_OAUTH_TOKEN | ANTHROPIC_API_KEY | ANTHROPIC_AUTH_TOKEN | CLAUDE_AUTH_CREDENTIAL | OPENAI_API_KEY | CODEX_AUTH_CREDENTIAL | admin の会社の鍵 | 個人の接続 | 要件 |
|---|---|---|---|---|---|---|---|---|---|
| ROW-537 HARNESS claude | ― | ― | ― | ― | ― | ― | ― | ― | REQ-27 |
| ROW-538 HARNESS pi | × | ○ | × | ○ | ○ | ○ | ○ | ○ | REQ-27 |
| ROW-539 HARNESS codex | ― | ― | ― | ― | ― | ― | ― | ― | REQ-27 |
| ROW-540 HARNESS opencode | ― | ― | ― | ― | ― | ― | ― | ― | REQ-27 |
| ROW-541 HARNESS mock | ― | ― | ― | ― | ― | ― | ― | ― | REQ-27 |

表 3（機能（本線 6d8dd3c16 で読み直した行。摘みで分かれるマスは枝で書く））

| 行 | 使う鍵 | 鍵が無いとき | 個人の AI 接続のスイッチ（individual-model-auth） | 画面 | 要件 |
|---|---|---|---|---|---|
| ROW-520 A1 Web の人の会話 | 会社\|本人\|本人\|本人\|本人\|― | 理由が届く | 効く | 見えて変えられる | REQ-27 |

### GRD-9 構え

表 1（構えを変える環境変数）

| 列 | 既定 | 例外 |
|---|---|---|
| 覆しうる升のマス | 既定は ○（許） | 13/57 |
| 門が縛っているか | 既定は ×（断） | 16/57（働き無しの 9 は省く） |
| 本番で要る値 | 既定は ?（未確かめ） | 0/57 |

例外の行:

- 覆しうる升のマス: ROW-542 NODE_ENV → ?
- 覆しうる升のマス: ROW-544 ALLOW_UNSIGNED_TEST_IDENTITY → ×
- 覆しうる升のマス: ROW-545 REQUIRE_SIGNED_PORTAL_IDENTITY → ?
- 覆しうる升のマス: ROW-548 PORTAL_PLAYGROUND → ×
- 覆しうる升のマス: ROW-555 WEB_UI_PRINCIPALS → ×
- 覆しうる升のマス: ROW-556 INBOX_USERS → ×
- 覆しうる升のマス: ROW-557 LOOPS_USERS → ×
- 覆しうる升のマス: ROW-573 ADMIN_ENABLED → ×
- 覆しうる升のマス: ROW-575 PORTAL_DEPLOYMENTS_ENABLED → ×
- 覆しうる升のマス: ROW-577 WEB_UI_DEV → ×
- 覆しうる升のマス: ROW-580 REACH_EXEC → ×
- 覆しうる升のマス: ROW-581 EXECUTE_SCRATCH → ×
- 覆しうる升のマス: ROW-596 RATE_LIMIT_PER_WINDOW → ×
- 門が縛っているか: ROW-543 ALLOW_UNAUTHENTICATED_CORE → ○
- 門が縛っているか: ROW-545 REQUIRE_SIGNED_PORTAL_IDENTITY → ○
- 門が縛っているか: ROW-546 PORTAL_LOCAL_AUTH_BYPASS → ○
- 門が縛っているか: ROW-549 CORE_SIGNING_SECRET → ○
- 門が縛っているか: ROW-553 SKILL_SIGNING_SECRET → ○
- 門が縛っているか: ROW-565 OIDC_PRINCIPAL_CLAIM → ○
- 門が縛っているか: ROW-568 AUTH_PASSWORD_USERS → ○
- 門が縛っているか: ROW-576 PORTER_DEPLOY_VISIBILITY → ○
- 門が縛っているか: ROW-579 SURFACE_DEBUG_FOOTER → ○
- 門が縛っているか: ROW-582 HARNESS_SECURITY_POSTURE → ○
- 門が縛っているか: ROW-583 HARNESS_SHARING_POSTURE → ○
- 門が縛っているか: ROW-584 SECURITY_SCREEN → ○
- 門が縛っているか: ROW-585 SECURITY_SCREEN_CLASSIFIER → ○
- 門が縛っているか: ROW-600 PI_CAPTURE_REQUESTS → ○
- 門が縛っているか: ROW-608 PORTER_DEPLOY_APPS_DOMAIN と門の鍵 → ?
- 門が縛っているか: ROW-615 SWARMS_ENABLED → ○

表 2（構えを変える組織の設定（管理者が画面で変える旗・一覧・接続））

| 列 | 既定 | 例外 |
|---|---|---|
| 覆しうる升のマス | 既定は ○（許） | 1/3 |
| 門が縛っているか | 既定は ×（断） | 0/3（働き無しの 1 は省く） |
| 本番で要る値 | 既定は ?（未確かめ） | 0/3 |

例外の行:

- 覆しうる升のマス: ROW-635 社内の人として扱うゲストの一覧 → ×

表 3（構えを変える摘み（管理者と利用者が配備なしで変える旗・設定・構え。本線 6d8dd3c16 で読んだ））

| 列 | 既定 | 例外 |
|---|---|---|
| 覆しうる升のマス | 既定は ○（許） | 7/42 |
| 門が縛っているか | 既定は ×（断） | 0/42（働き無しの 6 は省く） |

例外の行:

- 覆しうる升のマス: ROW-639 機能の旗 responsive_spine → ×
- 覆しうる升のマス: ROW-649 admin の設定 auto-flagger → ×
- 覆しうる升のマス: ROW-658 admin の設定 unfulfilled-insights → ×
- 覆しうる升のマス: ROW-660 admin の設定 internal-member-overrides → ×
- 覆しうる升のマス: ROW-671 admin の設定 approved-harnesses → ×
- 覆しうる升のマス: ROW-673 admin の設定 people-directory-url → ×
- 覆しうる升のマス: ROW-676 admin の設定 browse-model → ×

| 行 | 本番の値（観測） | 要件 |
|---|---|---|
| ROW-638 機能の旗 persistent_subagents | 既定と同じ（off、旗の行が無い） | ― |
| ROW-639 機能の旗 responsive_spine | 既定と同じ（off、旗の行が無い） | ― |
| ROW-640 機能の旗 inbox_loops | 組織で on（ほかの範囲 1） | ― |
| ROW-642 機能の旗 external_app_sharing | 組織で on（ほかの範囲 0） | ― |
| ROW-643 機能の旗 loop_triage | 既定と同じ（off、旗の行が無い） | ― |
| ROW-645 機能の旗 team_scopes | 既定と同じ（off、旗の行が無い） | ― |
| ROW-646 機能の旗 ui_canvas | 既定と同じ（off、旗の行が無い） | ― |
| ROW-647 admin の設定 security-posture | auto | ― |
| ROW-648 admin の設定 sharing-posture | 既定と同じ（isolated、組織の上書きは null） | ― |
| ROW-649 admin の設定 auto-flagger | 既定と同じ（null） | ― |
| ROW-650 admin の設定 decisions | 既定と同じ（提供元 0・規則 0） | ― |
| ROW-651 admin の設定 approval-grant-modes | 既定と同じ（always: true・session: true） | ― |
| ROW-652 admin の設定 command-policy | mode denylist・規則 6 | ― |
| ROW-653 admin の設定 soul | 文がある（soulVersion 1） | ― |
| ROW-654 admin の設定 ambient-policy | 既定と同じ（null） | ― |
| ROW-655 admin の設定 egress | 宛先 0 の object | ― |
| ROW-656 admin の設定 feature-flags | 旗の行 2 つ（external_app_sharing・inbox_loops が組織で on） | ― |
| ROW-657 admin の設定 teams | 0 件 | ― |
| ROW-658 admin の設定 unfulfilled-insights | 既定と同じ（false） | ― |
| ROW-659 admin の設定 external-slack-participants | 既定と同じ（false） | ― |
| ROW-660 admin の設定 internal-member-overrides | 0 件 | ― |
| ROW-661 admin の設定 channel-header-pin-default | 既定と同じ（false） | ― |
| ROW-662 admin の設定 org-ambient | 既定と同じ（true） | ― |
| ROW-663 admin の設定 interactive-fast-mode | false | ― |
| ROW-664 admin の設定 individual-model-auth | 既定と同じ（false） | ― |
| ROW-665 admin の設定 memory-embedding-model | 既定と同じ（null） | ― |
| ROW-666 admin の設定 base-model | claude-opus-5-5 | ― |
| ROW-667 admin の設定 runtime | harness claude・model claude-opus-5-5 | ― |
| ROW-668 admin の設定 cron-runtime | 既定と同じ（null） | ― |
| ROW-669 admin の設定 subagent-runtime | 既定と同じ（null） | ― |
| ROW-670 admin の設定 fallback-runtime | 既定と同じ（null） | ― |
| ROW-671 admin の設定 approved-harnesses | 既定と同じ（null） | ― |
| ROW-672 admin の設定 webui-models | claude-opus-5-5・claude-sonnet-5-5 | ― |
| ROW-673 admin の設定 people-directory-url | 既定と同じ（null） | ― |
| ROW-674 admin の設定 ack-emoji | 既定と同じ（null） | ― |
| ROW-675 admin の設定 branding | 設定がある | ― |
| ROW-676 admin の設定 browse-model | 既定と同じ（null） | ― |
| ROW-677 admin の設定 browse-max-steps | 既定と同じ（null） | ― |
| ROW-678 admin の設定 connectors | 接続アプリ 2 件（microsoft・slack） | ― |
| ROW-679 admin の設定 service-credentials | 0 件 | ― |
| ROW-682 利用者ごとの設定 model-account（AI の口座の選び） | 人ごと | ― |
| ROW-683 利用者ごとの設定 model-key（つないだ鍵の種類） | 人ごと | ― |

表 4（構えを変える環境変数（本線 763b17dd6 で読み直した））

| 列 | 既定 | 例外 |
|---|---|---|
| 覆しうる升のマス | 既定は ○（許） | 0/4 |
| 門が縛っているか | 既定は ×（断） | 0/4 |
| 本番で要る値 | 既定は ?（未確かめ） | 0/4 |

### GRD-10 外への通信

| 行 | クラウドの管理用の住所 | 自分自身（loopback） | 構内の網 | 許していない外の宛先 | 名前を引けない宛先 | 通行証の無い通信 | 偽・宛先違い・期限切れの通行証 | 要件 |
|---|---|---|---|---|---|---|---|---|
| ROW-601 作業場（外への通信の番を通る外の箱: modal・e2b・porter・managed-agents ほか）× 外へ通信する | × | × | × | × | × | × | × | REQ-43 |
| ROW-602 local の作業場 × 外へ通信する | ○ | ○ | ○ | ○ | ○ | ― | ― | REQ-43 |
| ROW-603 MCP サーバへの呼び出し（core から）× 外へ通信する | ? | ? | ? | ? | ? | ? | ? | REQ-17 |
| ROW-604 仲介役（credential broker・mail broker）の呼び出し × 外へ通信する | ? | ? | ? | ? | ? | ? | ? | REQ-17 |
| ROW-605 ブラウザのモデル（core から提供元へ）× 外へ通信する | ? | ? | ? | ? | ? | ? | ? | REQ-27 |
| ROW-606 公開したアプリ（配備の箱）× 外へ通信する | ? | ? | ? | ? | ? | ? | ? | REQ-22 |
| ROW-633 受信箱の項目の画像の中継（core から Slack へ）× 外へ通信する | ? | ? | ? | × | ? | ? | ? | REQ-17 |

### GRD-11 画面メニュー

表 1（web-ui の画面（plugins/web-ui/src/shell-state.ts の VIEWS））

| 列 | 既定 | 例外 |
|---|---|---|
| メンバー | 既定は ○（許） | 4/16 |
| 組織の管理者 | 既定は ○（許） | 4/16 |
| 外の人 | 既定は ×（断） | 0/16 |
| 旗で隠れる | 既定は ×（断） | 5/16 |

例外の行:

- メンバー: ROW-685 web-ui の inbox → ○|×
- メンバー: ROW-686 web-ui の calendar → ○|×
- メンバー: ROW-695 web-ui の loops → ○|×
- メンバー: ROW-741 web-ui の meetings → ○|×
- 組織の管理者: ROW-685 web-ui の inbox → ○|×
- 組織の管理者: ROW-686 web-ui の calendar → ○|×
- 組織の管理者: ROW-695 web-ui の loops → ○|×
- 組織の管理者: ROW-741 web-ui の meetings → ○|×
- 旗で隠れる: ROW-685 web-ui の inbox → ○
- 旗で隠れる: ROW-686 web-ui の calendar → ○
- 旗で隠れる: ROW-695 web-ui の loops → ○
- 旗で隠れる: ROW-738 web-ui の personas → ○
- 旗で隠れる: ROW-741 web-ui の meetings → ○

| 行 | 表示名 ja | 表示名 en | メニューの節と順 | 遷移先 | 要件 |
|---|---|---|---|---|---|
| ROW-684 web-ui の chats | チャット | Chats | 左の列（quick-nav）に札が無い | /（会話を開いていれば /s/<会話>） | REQ-42 |
| ROW-685 web-ui の inbox | 受信箱 | Inbox | 左の列の 1 番目（旗が許すとき） | /inbox | REQ-45 |
| ROW-686 web-ui の calendar | 予定表 | Calendar | 左の列に専用の札は無い。予定表は固定したアプリの行（種 calendar）として並ぶ | /calendar | REQ-1 |
| ROW-687 web-ui の contexts | プロジェクト | Projects | Browse の一覧の 1 番目 | /contexts（範囲を選ぶと /contexts?scope=<範囲>） | REQ-42 |
| ROW-688 web-ui の files | ファイル | Files | Browse の一覧の 2 番目 | /files | REQ-46 |
| ROW-689 web-ui の crons | 定期実行 | Crons | Browse の一覧の 3 番目 | /crons | REQ-44 |
| ROW-690 web-ui の webhooks | ウェブフック | Webhooks | Browse の一覧の 4 番目 | /webhooks | REQ-44 |
| ROW-691 web-ui の keychain | キーチェーン | Keychain | Browse の一覧の 5 番目 | /keychain | REQ-50 |
| ROW-692 web-ui の deploys | アプリ | Apps | 左の列、Search の後の 2 番目（Bots が出ないときは 1 番目） | /apps | REQ-22 |
| ROW-693 web-ui の memory | メモリ | Memory | Browse の一覧の 6 番目 | /memory | REQ-48 |
| ROW-694 web-ui の skills | スキル | Skills | Browse の一覧の 7 番目 | /skills | REQ-47 |
| ROW-695 web-ui の loops | ループ | Loops | Browse の一覧の 8 番目（旗が許すとき） | /loops | REQ-45 |
| ROW-696 web-ui の settings | 設定 | Settings | 左の列の下の端の歯車（文字は札と吹き出しだけ） | /settings | REQ-27 |
| ROW-738 web-ui の personas | ボット | Bots | 左の列、Search の後の 1 番目（旗が許すとき） | /bots | REQ-42 |
| ROW-740 web-ui の app | アプリ | App | 左の列、Inbox の次に固定したアプリの行が並ぶ | /app/<固定の id> | REQ-22 |
| ROW-741 web-ui の meetings | 会議 | Meetings | 左の列、検索と画面の行の後に会議の行と録音のボタン（旗が許すとき） | /meetings | ― |

表 2（admin の画面（plugins/web-ui/src/admin/sections.ts の ADMIN_SECTIONS と、その後に ADMIN_VIEWS が足す画面。web-ui の設定の中に出る））

| 列 | 既定 | 例外 |
|---|---|---|
| メンバー | 既定は ×（断） | 2/26 |
| 組織の管理者 | 既定は ○（許） | 0/26 |
| 所有者 | 既定は ×（断） | 12/26 |
| 外の人 | 既定は ×（断） | 0/26 |
| 旗で隠れる | 既定は ×（断） | 0/26 |

例外の行:

- メンバー: ROW-739 admin の my-spend → ○
- メンバー: ROW-742 admin の connections → ○
- 所有者: ROW-697 admin の governance → ○
- 所有者: ROW-698 admin の models → ○
- 所有者: ROW-699 admin の credentials → ○
- 所有者: ROW-700 admin の connectors → ○
- 所有者: ROW-701 admin の slack-settings → ○
- 所有者: ROW-744 admin の teams-settings → ○
- 所有者: ROW-702 admin の customize → ○
- 所有者: ROW-703 admin の users → ○
- 所有者: ROW-704 admin の spend → ○
- 所有者: ROW-717 admin の onboarding → ○
- 所有者: ROW-739 admin の my-spend → ○
- 所有者: ROW-742 admin の connections → ○

| 行 | 表示名 ja | 表示名 en | メニューの節と順 | 遷移先 | 要件 |
|---|---|---|---|---|---|
| ROW-697 admin の governance | ガバナンス | Governance | 設定の左の列、Organization の節の 1 番目（管理者と所有者に出る） | /settings/governance | REQ-53 |
| ROW-698 admin の models | モデル | Models | 設定の左の列、Organization の節の 2 番目（管理者と所有者に出る） | /settings/models | REQ-27 |
| ROW-699 admin の credentials | 認証情報 | Credentials | 設定の左の列、Organization の節の 3 番目（管理者と所有者に出る） | /settings/credentials | REQ-50 |
| ROW-700 admin の connectors | コネクタ | Connectors | 設定の左の列、Organization の節の 4 番目（管理者と所有者に出る。組織に使える Composio の鍵があるときは出ない） | /settings/connectors | REQ-18 |
| ROW-701 admin の slack-settings | Slack ワークスペース | Slack workspace | 設定の左の列、Organization の節の 5 番目（管理者と所有者に出る） | /settings/slack-settings | REQ-49 |
| ROW-743 admin の discord-settings | Discord | Discord | 設定の左の列、Organization の節の 6 番目（管理者にだけ出る） | /settings/discord-settings | REQ-424 |
| ROW-744 admin の teams-settings | Microsoft Teams | Microsoft Teams | 設定の左の列、Organization の節の 7 番目（管理者と所有者に出る） | /settings/teams-settings | REQ-423 |
| ROW-702 admin の customize | カスタマイズ | Customize | 設定の左の列、Organization の節の 8 番目（管理者と所有者に出る） | /settings/customize | REQ-53 |
| ROW-703 admin の users | ユーザ | Users | 設定の左の列、Organization の節の 9 番目（管理者と所有者に出る） | /settings/users | REQ-51 |
| ROW-704 admin の spend | 費用 | Spend | 設定の左の列、Organization の節の 10 番目（管理者と所有者に出る） | /settings/spend | REQ-27 |
| ROW-705 admin の history | セッション | Sessions | 設定の左の列、Logs の節の 1 番目（管理者にだけ出る） | /settings/history | REQ-156 |
| ROW-707 admin の judgments | 判定 | Judgments | 設定の左の列、Logs の節の 2 番目（管理者にだけ出る） | /settings/judgments | REQ-49 |
| ROW-708 admin の errors | エラー | Errors | 設定の左の列、Logs の節の 3 番目（管理者にだけ出る） | /settings/errors | REQ-156 |
| ROW-709 admin の audit | 監査 | Audit | 設定の左の列、Logs の節の 4 番目（管理者にだけ出る） | /settings/audit | REQ-61 |
| ROW-710 admin の egress | 外向き通信 | Egress | 設定の左の列、Logs の節の 5 番目（管理者にだけ出る） | /settings/egress | REQ-156 |
| ROW-711 admin の files | ファイル | Files | 設定の左の列、Artifacts の節の 1 番目（管理者にだけ出る） | /settings/files | REQ-46 |
| ROW-712 admin の skills | スキル | Skills | 設定の左の列、Artifacts の節の 2 番目（管理者にだけ出る） | /settings/skills | REQ-47 |
| ROW-713 admin の memory | メモリ | Memory | 設定の左の列、Artifacts の節の 3 番目（管理者にだけ出る） | /settings/memory | REQ-48 |
| ROW-714 admin の deployments | アプリ | Apps | 設定の左の列、Artifacts の節の 4 番目（管理者にだけ出る） | /settings/apps | REQ-22 |
| ROW-715 admin の crons | 定期実行 | Crons | 設定の左の列、Artifacts の節の 5 番目（管理者にだけ出る） | /settings/crons | REQ-44 |
| ROW-717 admin の onboarding | 初期設定 | Onboarding | メニューの外（画面の中のリンクか道から開く） | /settings/onboarding | REQ-53 |
| ROW-718 admin の user | ユーザ | User | メニューの外（画面の中のリンクか道から開く） | /settings/user | REQ-51 |
| ROW-719 admin の ackemoji | 確認絵文字 | Ack emoji | メニューの外（画面の中のリンクか道から開く） | /settings/ackemoji | REQ-49 |
| ROW-720 admin の keychain | キーチェーン | Keychain | メニューの外（画面の中のリンクか道から開く） | /settings/keychain | REQ-50 |
| ROW-739 admin の my-spend | 自分の費用 | My spend | 設定の左の列、見出しの無い上の節の 3 番目（My connections の次） | /settings/my-spend | REQ-27 |
| ROW-742 admin の connections | 自分の接続 | My connections | 設定の左の列、見出しの無い上の節の 2 番目（General の次） | /settings/connections | REQ-17 |

### GRD-12 門

| 行 | 許可一覧で弾く | 凍結を弾く | 要件 |
|---|---|---|---|
| ROW-721 パスワードでサインイン（passwordSubmit、plugins/auth/src/server.ts） | ○ | × | REQ-51 |
| ROW-722 前にサインインしたブラウザで入る（authorizeForm、plugins/auth/src/server.ts） | ○ | × | REQ-51 |
| ROW-723 メールのリンクで入る（verify、plugins/auth/src/server.ts） | ○ | × | REQ-51 |
| ROW-724 招待のリンクで入る（inviteLogin、plugins/portal/src/index.ts） | ○ | ○ | REQ-51 |
| ROW-725 信頼した IdP で入る（trustedAuth、plugins/portal/src/index.ts） | × | × | REQ-51 |
| ROW-726 IdP から戻ってサインイン（authCallback、plugins/portal/src/index.ts） | ○ | × | REQ-51 |
| ROW-727 管理者のリンクで入る（adminLogin、plugins/portal/src/index.ts） | ○ | × | REQ-51 |
| ROW-728 開発用の近道で入る（authLogin の localDevSession、plugins/portal/src/index.ts） | ― | ― | REQ-51 |
| ROW-729 匿名の試し場に入る（mintPlaygroundSession、plugins/portal/src/index.ts） | ― | ― | REQ-51 |
| ROW-730 管理者がほかの人になりすます（/auth/impersonate、plugins/portal/src/index.ts） | ○ | × | REQ-51 |
| ROW-731 開発用に名前を名乗って入る（web-ui の /signin、plugins/web-ui/server/index.ts） | ― | ― | REQ-51 |
| ROW-732 Slack の外部ゲストを社内扱いにする上書き（withInternalOverride、src/slack/directory.ts） | ― | ― | REQ-49 |
| ROW-733 Slack の人を社内と外に分ける（classifyUserCached・refreshUserSnapshot、src/slack/directory.ts） | ○ | × | REQ-49 |
| ROW-734 Slack の個別の会話で続きを返す（continueInPrivate、src/slack/private-continuation.ts） | ○ | × | REQ-49 |

## 適用で被さる要件

- REQ-2 Gmail ← REQ-13 多言語
- REQ-3 Outlook ← REQ-13 多言語
- REQ-4 Gmail のメールを探して読む ← REQ-13 多言語
- REQ-5 Gmail の返信を下書きし、本人が承認したものだけを送る ← REQ-13 多言語
- REQ-6 Gmail の受信箱を取り込み、外で返信したものは閉じる ← REQ-13 多言語
- REQ-7 Outlook を組織のディレクトリに委任の OAuth でつなぐ ← REQ-13 多言語
- REQ-8 Outlook のメールを探して読む ← REQ-13 多言語
- REQ-9 Outlook の返信を下書きし、送るのは本人が Outlook で押す ← REQ-13 多言語
- REQ-10 Outlook の受信箱を取り込む ← REQ-13 多言語
- REQ-11 Outlook のフォルダ分けと仕分けのルール ← REQ-13 多言語
- REQ-12 Outlook のカレンダーを読み、予定を入れて直す ← REQ-13 多言語
- REQ-31 版の入れ替え（新しい版の AMATE を起こし、古い版から仕事を引き継ぐこと）と観測 ← REQ-198 src が変わらない版は、2 つの置き場で新旧を並べ、入口の中継を向け替えて入れ替える
- REQ-46 ファイル ← REQ-95 ファイルは、持ち主と分け与えた相手にだけ見えて開け、消したファイルは戻らない
- REQ-184 Outlook の送信済みを読み、そこから開いた会話で返事を送る ← REQ-13 多言語
