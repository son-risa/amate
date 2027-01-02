export const ja: Record<string, string> = {
  "Updated ↻ Reload": "更新されました ↻ 再読み込み",
  "Chat about {slug}": "{slug} について相談する",

  "Not your link": "あなた宛てのリンクではありません",
  "This link is for someone else": "このリンクは別の方宛てです",
  "Secret drop": "シークレットの受け渡し",
  "This link has expired": "このリンクは期限切れです",
  "Secret-drop links are single-use. Ask the agent for a fresh one.":
    "シークレット受け渡しリンクは1回限りです。エージェントに新しいリンクを依頼してください。",
  "Received — you can close this tab and return to the conversation.":
    "受け取りました。このタブを閉じて会話に戻ってください。",
  "Could not save (the link may have expired, been used, or was missing a field).":
    "保存できませんでした（リンクの期限切れ・使用済み、または項目の入力漏れの可能性があります）。",
  "Provide a credential": "認証情報を入力",
  "The agent asked for this so it can:": "エージェントは次の目的でこれを求めています:",
  "Paste the secret here": "ここにシークレットを貼り付けてください",
  Credential: "資格情報",
  "Submit securely": "安全に送信",

  "Sign-in didn't reach this app": "ログインがこのアプリに届きませんでした",
  "Try signing in again": "もう一度ログインする",
  "This app hasn't been shared with you": "このアプリはあなたに共有されていません",
  "Ask the owner for access, or for the app's share link.":
    "所有者にアクセス権、またはアプリの共有リンクを依頼してください。",
  "Request access": "アクセスを申請",
  "You're signed in as": "ログイン中",
  "Sending…": "送信中…",
  "Request sent ✓": "申請を送信しました ✓",
  "Couldn't send — try again": "送信できませんでした — 再試行してください",
  "This credential request was created for a different teammate. If it was meant for you, sign in as yourself and open it again.":
    "この認証情報の要求は別のメンバー向けに作成されました。あなた宛てであれば、ご自身でログインしてから開き直してください。",
  "Provide your {service} {kind}": "{service} の{kind}を入力",
  login: "ログイン情報",
  credential: "認証情報",
  Requested: "要求",
  "Requested by {requester}": "{requester} からの要求",
  "in {conversation}": "（{conversation}）",
  "Where it goes:": "届く先:",
  "this conversation": "この会話",
  "It is only sent to {host}.": "{host} にだけ送られます。",
  "Everyone in {where} can use it until you revoke it.": "取り消すまで、{where} の全員が使えます。",
  "{where} can use it once.": "{where} で 1 回だけ使えます。",
  "It replaces your {service} credential saved {when}.": "{when} に保存した {service} の認証情報を置き換えます。",
  "What you enter goes straight to the keychain over TLS and is encrypted at rest. It is never shown in chat. This link works once.":
    "入力内容は TLS 経由でキーチェーンに直接送られ、保存時に暗号化されます。チャットに表示されることはありません。このリンクは1回限り有効です。",
  "What you enter goes straight to QM's memory registry over TLS and is encrypted at rest. Only QM's core uses it, to call this brain; it never reaches chat, the keychain or the agent's computer. This link works once.":
    "入力内容は TLS 経由で QM のメモリ登録簿に直接送られ、保存時に暗号化されます。この brain を呼ぶために QM のコアだけが使い、チャット・キーチェーン・エージェントのコンピュータには届きません。このリンクは1回限り有効です。",
  "Could not save:": "保存できませんでした:",
  "Where conversation text goes:": "会話の文の送り先:",
  "Named “{label}”.": "名前は「{label}」です。",
  "Last changed by {person}, {when}.": "最後に変えた人は {person}、日時は {when} です。",
  "Last changed by {person} through the agent, {when}.":
    "最後に変えたのは {person}（エージェント経由）、日時は {when} です。",
  "QM sends recall queries to this brain and saves facts only where capture is enabled. Bound scopes: {scopes}.":
    "QM はこの brain に想起の問い合わせを送り、事実は記録が有効な所にだけ保存します。結び付いた範囲: {scopes}。",
  "none yet": "まだありません",
  "You signed in, but this app never received your session. This usually means the app gateway is misconfigured — tell whoever runs it.":
    "ログインは完了しましたが、このアプリにセッションが届きませんでした。多くの場合アプリゲートウェイの設定不備です。運用担当者にご連絡ください。",
  ", but this app's owner hasn't shared it with you.": " ですが、このアプリの所有者はあなたに共有していません。",

  "{agent} is using {model} here.": "{agent} はここで {model} を使っています。",
  "Using {model} here.": "ここでは {model} を使っています。",
  "More settings": "詳細設定",
  Cron: "定期実行",
  Webhook: "ウェブフック",
  Settings: "設定",
  Calendar: "予定表",
  Persona: "ペルソナ",
  "Answered as {origin}": "{origin} として回答",

  "Hi! I'm the agent for this channel. Mention me and I'll help out — scheduled jobs, skills, files, and apps I run here are shared with everyone in the channel.":
    "こんにちは。このチャンネルのエージェントです。メンションいただければお手伝いします。ここで動かす定期実行・スキル・ファイル・アプリは、チャンネルの全員で共有されます。",
  "Hi! I'm the agent for this channel. Everyone here can see and manage what I'm doing — scheduled jobs, skills, files, and apps — on this channel's shared page: {url}":
    "こんにちは。このチャンネルのエージェントです。定期実行・スキル・ファイル・アプリなど、私がしていることはチャンネルの共有ページから全員が確認・管理できます: {url}",

  "Stopped.": "停止しました。",
  "Sent for @{sender}": "@{sender} の代理で送信",
  Chat: "チャット",
  "Hide bar (⌘⇧. to bring it back)": "バーを隠す（⌘⇧. で戻す）",
  "Hide bar": "バーを隠す",
  "Resize chat": "チャットの幅を変える",
  "I only take requests from the team I work for, so I can't help with this one here.":
    "私が依頼を受けるのは担当のチームからだけなので、ここではお手伝いできません。",

  Approve: "承認",
  'Approved. {requester} can now open "{label}".': "承認しました。{requester} が「{label}」を開けるようになりました。",
  '{actor} declined your request for access to "{label}".': "{actor} が「{label}」へのアクセスの依頼を断りました。",
  "Declined. {requester} was told.": "断りました。{requester} に知らせました。",
  "That app no longer exists.": "そのアプリはもうありません。",
  "Couldn't complete that.": "完了できませんでした。",
  "You can try the button again.": "もう一度ボタンを押してください。",
  "Files attached.": "ファイルを添付しました。",
  "Continue this request privately instead of resuming a shared approval.":
    "共有の承認を再開せず、この依頼は個別に続けてください。",
  "I'll continue this in your DM, where I can use your private context.":
    "あなたの個人の文脈を使えるよう、DM で続けます。",
  Decline: "辞退",

  "My security screen flagged part of this message. Allow it?":
    "このメッセージの一部をセキュリティ検査が検出しました。許可しますか？",
  "Approval needed.": "承認が必要です。",
  "Approval needed:": "承認が必要です:",
  "Why:": "理由:",
  "Command:": "コマンド:",
  "Flagged as:": "検出理由:",
  "Approval required": "承認が必要です",
  "flagged message": "検出されたメッセージ",
  Denied: "拒否しました",
  "recursive delete": "再帰削除",
  "force push": "強制プッシュ",
  "destructive SQL": "破壊的なSQL",
  "destructive / fork bomb": "破壊的 / フォークボム",
  "pipe-to-shell": "シェルへのパイプ",
  "not in allowlist": "許可リストに無い",
  "unknown command": "不明なコマンド",
  "requires approval": "承認が必要",
  "Refresh my suggested activities": "おすすめの作業を更新する",
  "This conversation is waiting on a pending approval.": "この会話は、承認を待っています。",
  "I can't respond just now — {reason}.": "いまは応答できません（{reason}）。",
  "I can't respond here — {reason}. Try a DM or a fully-internal channel.":
    "ここでは応答できません（{reason}）。DM か、社内メンバーだけのチャンネルでお試しください。",
  "I hit an error and couldn't finish — {clause}.": "エラーが起きて、最後まで終えられませんでした（{clause}）。",
  "Full error: {url}": "エラーの詳細（{url}）",
  "I can't continue — {clause}.": "続けられません（{clause}）。",
  "Try again, or DM me.": "もう一度試すか、DM で話しかけてください。",
  "I'm not shared with you, so I can't answer. One of my owners can give you access.":
    "私はあなたに共有されていないので、答えられません。私の所有者に、共有を頼んでください。",
  "This request came from a bot or app, and the next step needs a person's approval. A person has to ask for it directly.":
    "この依頼はボットかアプリから来ており、次の段には人の承認が要ります。人が自分で依頼してください。",
  "This step needs approval ({reason}) and has no person who can approve it, so it did not run.":
    "この段には承認（{reason}）が要りますが、承認できる人がいないため、実行しませんでした。",
  "This approval stays pending; try again once the conversation is unblocked.":
    "この承認は保留のままです。会話の待ちが解けたら、もう一度試してください。",
  "This approval is being resolved right now — give it a moment.": "この承認はいま処理中です。少し待ってください。",
  "Slack is temporarily limiting history reads, so I may be missing earlier context.":
    "Slack が履歴の読み取りを一時的に制限しているため、前の流れを読み落としているかもしれません。",
  "Try again in {seconds} seconds.": "{seconds} 秒後にもう一度試してください。",
  "Try again in {seconds} seconds, or {setup}.": "{seconds} 秒後にもう一度試すか、{setup}。",
  "Try again shortly.": "少し待ってからもう一度試してください。",
  "Try again shortly, or {setup}.": "少し待ってからもう一度試すか、{setup}。",
  "set up your own Slack app": "自分の Slack アプリを設定してください",

  "Allow once": "1回だけ許可",
  "Allow session": "この会話の間は許可",
  "Allow always": "常に許可",
  "{label} stops asking {where}": "「{label}」を選ぶと{where}確認しなくなります",
  "in this conversation": "この会話では",
  "in any conversation": "どの会話でも",
  "{covers}: {choices}.": "{covers}: {choices}。",
  "; ": "。",
  "Allowed once": "1回だけ許可しました",
  "Allowed for this conversation": "この会話の間は許可しました",
  "Allowed always": "常に許可しました",
  Deny: "拒否",
  "I couldn't check on that approval just now — try the button again in a moment.":
    "いまその承認を確認できませんでした。少し待ってからボタンをもう一度押してください。",
  "Only the person who requested this command can approve or deny it.":
    "このコマンドを認めるか断るかを決められるのは、依頼した本人だけです。",
  "icon must be a lowercase icon name, a PNG data URL up to 64 KiB and 128×128 pixels, or null for the default":
    "アイコンは小文字のアイコン名か、64 KiB 以下で 128×128 ピクセルの PNG データ URL か、既定に戻す null のいずれかです。",
  "that principal is a directory member; directory members stay canonical, so link the other identity to it instead":
    "その相手は名簿の一員です。名簿の一員は正規のままにするので、もう一方の身元をこちらへ結びつけてください。",
  "that sign-in holds an org admin grant; a link may not make another principal an admin, so grant the canonical principal first or revoke it":
    "そのログインは組織管理者の権限を持っています。結びつけで別の相手を管理者にはできないので、正規の相手に先に権限を与えるか、こちらの権限を外してください。",
  "that principal is a Slack bot or app, not a person, so it cannot be linked to one":
    "その相手は Slack のボットかアプリで、人ではないので、人に結びつけられません。",
  "principalId and canonicalId must be non-empty ids of at most {max} characters":
    "principalId と canonicalId は、空でない {max} 文字以下の ID にしてください。",
  "a system actor is QM itself, not a person, so it cannot be linked to one":
    "システムの行為者は人ではないので、人に結びつけられません。",
  "evidence must say how the two identities were verified as one person":
    "evidence には、2 つの身元が同じ人だとどう確かめたかを書いてください。",
  "a principal cannot be linked to itself": "相手を自分自身に結びつけることはできません。",
  "{principalId} is already linked to {canonicalId}": "{principalId} はすでに {canonicalId} に結びついています。",
  "{canonicalId} is itself linked to {target}; link to that principal instead":
    "{canonicalId} 自体が {target} に結びついています。そちらの相手に結びつけてください。",
  "{principalId} is the canonical principal of other links; unlink those first":
    "{principalId} はほかの結びつけの正規の相手です。先にそれらを外してください。",
  Public: "公開",
  "Anyone on the internet with the link can open": "リンクを知っていれば誰でも開けます",
  Restricted: "制限付き",
  "Only you can open": "あなただけが開けます",
  "Only the owner can open": "持ち主だけが開けます",
  "Your organization": "あなたの組織",
  "your organization": "あなたの組織",
  "Anyone signed in to {org} can open": "{org} にログインしている人なら誰でも開けます",
  "I can't approve this from here.": "ここからは承認できません。",
  "I couldn't record that click. Try again in a moment.":
    "そのクリックを記録できませんでした。少し待ってからもう一度お試しください。",
  "I couldn't attach the file(s). Try again in a moment.":
    "ファイルを添付できませんでした。少し待ってからもう一度お試しください。",
  "⚠️ I couldn't attach the file(s). Try again in a moment.":
    "⚠️ ファイルを添付できませんでした。少し待ってからもう一度お試しください。",
  "⚠️ I couldn't attach the file(s) (Slack said: {code}). Try again in a moment.":
    "⚠️ ファイルを添付できませんでした（Slack の応答: {code}）。少し待ってからもう一度お試しください。",
  "⚠️ I couldn't attach the file(s) — check my upload permission ({needed}).":
    "⚠️ ファイルを添付できませんでした。アップロードの権限（{needed}）を確かめてください。",
  "Your access has no expiration date.": "利用の期限はありません。",
  "This address is frozen at the identity provider. Unfreeze it in the identity provider's admin screen, then invite again.":
    "このアドレスは IdP で凍結されています。IdP の管理画面で凍結を解いてから、もう一度招待してください。",
  "The identity provider will not freeze this address because it is one of its admins. Revoke the admin role there first, then remove again.":
    "このアドレスは IdP の管理者なので、IdP は凍結しません。先に IdP で管理者の役割を外してから、もう一度削除してください。",
  "Your access ends on {date}.": "利用の期限は {date} までです。",
  "Use this single-use link to sign in. The link is valid for 24 hours.":
    "このリンクから一度だけログインできます。リンクの有効期限は 24 時間です。",
  "Sign in using this email address ({email}).": "このメールアドレス（{email}）でログインしてください。",
  "Use this link to create a passkey for this email address ({email}), then sign in with it. The link is valid for 7 days.":
    "このリンクから、このメールアドレス（{email}）の passkey を作成し、その passkey でログインしてください。リンクの有効期限は 7 日です。",
  "Create a passkey": "passkey を作成",
  "You've been invited to {brand}": "{brand} に招待されました",
  "{inviter} invited you to {brand}.": "{inviter} さんから {brand} に招待されました。",
  "Sign in": "ログイン",
  "Or paste this address into your browser:": "または、このアドレスをブラウザに貼り付けてください:",
  '{by} gave you access to the app "{name}".': "{by} さんがアプリ「{name}」を共有しました。",
  '{by} gave you access to the app "{name}" (you can also manage it).':
    "{by} さんがアプリ「{name}」を共有しました（管理もできます）。",
  "Open it: {url}": "開く: {url}",
  "Thinking it through": "考えています",
  "Working on it": "取り組んでいます",
  Queued: "順番待ち",
  "Picking back up shortly": "まもなく再開します",
  "Watching for updates": "更新を見張っています",
  "Background job": "バックグラウンドの処理",
  "Keeping watch": "見張っています",
  "Running in the background": "バックグラウンドで動いています",
  "Wrapping up": "仕上げています",
  "Open in QM": "QM で開く",

  "Create a loop that ships without holding for review": "レビューで止めずに出すループを作る",
  "Create a loop that posts to a chosen destination": "選んだ宛先に投稿するループを作る",
  'Re-enable loop "{name}"': "ループ「{name}」を再び有効にする",
  'Let loop "{name}" ship without holding for review': "ループ「{name}」をレビューで止めずに出せるようにする",
  'Change triage for loop "{name}"': "ループ「{name}」の振り分けを変える",
  'Change where loop "{name}" posts': "ループ「{name}」の投稿先を変える",
  'Preview triage for loop "{name}"': "ループ「{name}」の振り分けを試す",
  'Decide a held output of loop "{name}"': "ループ「{name}」の保留中の出力を決める",
  'Let loop "{name}" ship an action without review from now on':
    "ループ「{name}」がこれから先、ある操作をレビューなしで出せるようにする",
  'Turn on autopilot for loop "{name}"': "ループ「{name}」の自動運転をオンにする",
  'Revoke a ship grant on loop "{name}"': "ループ「{name}」の出す許可を取り消す",
  'Change inbox sources for loop "{name}"': "ループ「{name}」の受信元を変える",
  "Delete persona {id}": "ペルソナ {id} を削除する",
  "Allow {holders} to use {services} through {name}?":
    "{holders} が {name} を通して {services} を使えるようにしますか？",
  "your {services} credential": "あなたの {services} の認証情報",
  "your {services} credentials": "あなたの {services} の認証情報",
  "the attached {services} credential": "付けられた {services} の認証情報",
  "the attached {services} credentials": "付けられた {services} の認証情報",
  "Anyone in {org} can join {channels} and use {credentials} through {name}.":
    "{org} の人はだれでも {channels} に参加して、{name} を通して{credentials}を使えます。",
  "anyone in {org}": "{org} の人全員",
  "anyone in {org} who joins {channels}": "{channels} に参加する {org} の人",
  "people outside {org} in {channels}": "{channels} にいる {org} の外の人",
  "members of unverified channel {channels}": "公開の範囲を確かめられないチャンネル {channels} のメンバー",
  "members of unverified channels {channels}": "公開の範囲を確かめられないチャンネル {channels} のメンバー",
  "{audiences} can use {credentials} through {name}.": "{audiences}が、{name} を通して{credentials}を使えます。",
  "Enable webhook {id}": "ウェブフック {id} を有効にする",
  "Disable webhook {id}": "ウェブフック {id} を止める",
  "Update webhook {id}": "ウェブフック {id} を変更する",
  "{editor} paused your shared webhook {id}.": "{editor} が、あなたの共有ウェブフック {id} を止めました。",
  "I couldn't act because my security screen flagged part of this message or its conversation context. Please retry without the flagged context, or ask an admin to review the quarantine.":
    "このメッセージか会話の文脈の一部をセキュリティ検査が検出したため、動けませんでした。検出された文脈を除いてやり直すか、管理者に隔離の確認を頼んでください。",
  "Something went wrong on my end and I couldn't finish that. Try again in a moment.":
    "こちら側で問題が起きて、最後まで終えられませんでした。少し待ってからもう一度お試しください。",
  "something went wrong on my end": "こちら側で問題が起きました",
  "the model provider blocked the reply ({reason})": "モデルの提供元が返事を止めました（{reason}）",
  "the model provider refused the model key ({reason}); whoever owns that key needs to fix its billing or access, or replace it":
    "モデルの提供元がモデルの鍵を拒みました（{reason}）。鍵の持ち主が支払いか権限を直すか、鍵を差し替える必要があります",
  "I couldn't finish that: {clause}.": "最後まで終えられませんでした（{clause}）。",
  "— full error: {url}": "エラーの詳細（{url}）",
  "I couldn't finish that turn: {clause}": "そのターンを終えられませんでした（{clause}）",
  "Could not verify access to the watched connection or its standing grant.":
    "見張り先の接続と、その継続の許可を確かめられませんでした。",
  "internal-only: non-internal principals cannot interact": "社内の人だけが使えます。社外の人とはやり取りできません",
  "internal-only: shared audience includes a non-internal participant":
    "社内の人だけが使えます。共有の相手に社外の人が含まれています",
  refused: "断りました",
  "this request is taking unusually long — I'm still on it and will post the result here as soon as it finishes":
    "この頼みはいつもより時間がかかっています。続けていて、終わりしだいここに結果を出します",
  "the agent finished without producing a reply": "エージェントが返事を出さずに終わりました",
  "The delegated task could not continue: {reason}": "任せた作業を続けられませんでした（{reason}）",
  "Results will return to the original conversation.": "結果は元の会話に戻ります。",
  "Results will be delivered to the destination.": "結果は届け先に送ります。",
  "{error} — the approval is still pending; use the buttons to try again.":
    "{error}（承認はまだ保留中です。ボタンでもう一度お試しください）",
  "{error} — the approval is still pending; try again:": "{error}（承認はまだ保留中です。もう一度お試しください）:",
  "{decision} by {who}": "{who} が{decision}",
  "Couldn't complete this approval: approvals aren't available right now. Try again shortly.":
    "この承認を終えられませんでした。いまは承認を使えません。少し待ってからお試しください。",
  "Couldn't complete this approval.": "この承認を終えられませんでした。",
  "This conversation is waiting for someone else to resolve a pending approval.":
    "この会話は、ほかの人が保留中の承認を決めるのを待っています。",
  "Approve or decline the pending call to continue.": "続けるには、保留中の呼び出しを認めるか断ってください。",
  "target run already ended": "対象の実行はもう終わっています",
  "idempotency key already used in another conversation": "この冪等キーは別の会話で使われています",
  "External Slack requests require their current authenticated source context.":
    "社外の Slack からの依頼には、いまの認証済みの送り元の情報が要ります。",
  "I can't run this: a sign-in in this principal link is marked as a bot or app, and a bot can't act as a person. An org admin can delete the link.":
    "実行できません。この利用者のつながりにあるサインインがボットかアプリとして印を付けられていて、ボットは人の代わりに動けません。組織の管理者がつながりを消せます。",
  "approval isn't visible to you in this conversation": "この承認は、この会話ではあなたから見えません",
  "membership changed while this was sending; send it again":
    "送っている間にメンバーが変わりました。もう一度送ってください",
  "The previous script trial did not save its result.": "前回のスクリプトの試しは、結果を保存しませんでした。",
  "empty message": "メッセージが空です",
  "Slack workspace access changed; start a fresh request in Slack.":
    "Slack のワークスペースへのアクセスが変わりました。Slack で新しく頼み直してください。",
  "External Slack cannot delegate to a swarm.": "社外の Slack からは、群れに任せられません。",
  "subagent session access is no longer current": "サブエージェントの会話へのアクセスは、もう有効ではありません",
  "that approval request expired — ask again if you still want it to run":
    "その承認の依頼は期限が切れました。まだ実行したいなら、もう一度頼んでください",
  "only the person who requested this command can approve or decline it":
    "このコマンドを認めるか断るかを決められるのは、依頼した本人だけです",
  "The released output is no longer readable by this conversation’s audience. Request the source again with current access.":
    "解放した出力は、この会話の参加者からはもう読めません。いまの権限で元をもう一度取り寄せてください。",
  "this tool asks for approval before each call": "このツールは呼び出しのたびに承認が必要です",
  "approval declined for {command}": "{command}は承認されませんでした",
  "budget exceeded ({spent} of {limit}); try again later":
    "予算を超えました（{limit} のうち {spent}）。しばらくしてからやり直してください",
  "you're not a member of that context": "あなたはその場のメンバーではありません",
  "you cannot continue that subagent session": "そのサブエージェントの会話は続けられません",
  "that conversation lives in a different context": "その会話は別の場にあります",
  "you can't continue that conversation from the web": "その会話は Web からは続けられません",
  "you can only start a new conversation on your own thread": "新しい会話は、自分のスレッドでしか始められません",
  "This deployment is not accepting synchronous work": "この配備は、いま同期の依頼を受け付けていません",
  'the "{scope}" approval option is disabled by an admin here — approve once or decline':
    "ここでは管理者が「{scope}」を無効にしています。今回だけ認めるか、断ってください",
  "quarantined content can only be released once — approve once or decline":
    "隔離した内容は1回しか解放できません。今回だけ認めるか、断ってください",
  'this approval does not allow the "{scope}" option — approve once or decline':
    "この承認では「{scope}」を選べません。今回だけ認めるか、断ってください",
  "{reason}; flagged sources: {sources}": "{reason}（検出された元: {sources}）",
  message: "メッセージ",
  "command denied ({reason}): {command}": "コマンド {command} を拒否しました（{reason}）",
  "denied by policy": "方針で拒否",
  "denied by target sandbox policy": "対象のサンドボックスの方針で拒否",
  "strict security screen verdict": "セキュリティ検査が厳格と判定しました",
  "too long for the security screen to read, over {chars} characters":
    "長すぎてセキュリティ検査が読めません。{chars} 文字を超えています",
  "attachment-metadata": "添付ファイルの情報",
  sender: "送り手",
  "conversation-header": "会話の見出し",
  "conversation-metadata": "会話の情報",
  overheard: "周りの発言",
  attachment: "添付ファイル",
  "inbound-file-note": "受け取ったファイルの注記",
  "command exceeds policy scan derived script budget": "コマンドの中のスクリプトが多すぎて、決まりを確かめきれません",
  "command exceeds policy scan input byte budget": "コマンドが長すぎて、決まりを確かめきれません",
  "command exceeds policy scan output byte budget": "コマンドを読み解いた結果が長すぎて、決まりを確かめきれません",
  "command exceeds policy scan script depth": "コマンドの中のスクリプトの入れ子が深すぎて、決まりを確かめきれません",
  "command exceeds policy scan wrapper depth": "コマンドを包むコマンドの重なりが深すぎて、決まりを確かめきれません",
  "requires sandbox approval": "サンドボックスの承認が必要",
  "needs your sign-off": "サインオフが必要",
  "Needs your sign-off": "サインオフが必要です",
  "strict posture: this tool call requires human approval": "厳格な設定のため、この道具の呼び出しには人の承認が必要",
  "Security screen quarantined this tool's output — release it to the agent?":
    "セキュリティ検査がこの道具の出力を隔離しました。エージェントに渡しますか？",
  "environment replaces what runs": "環境変数が実行するものを置き換える",
  "Let through a message held by the security screen": "セキュリティ検査が止めたメッセージを通す",
  "release quarantined {tool} output": "隔離した {tool} の出力の解放",
  "security screen flagged this {tool} output": "セキュリティ検査がこの {tool} の出力に印を付けました",
  "security screen flagged this {tool} output: {reason}":
    "セキュリティ検査がこの {tool} の出力に印を付けました（{reason}）",
  "Release the quarantined {tool} output into the conversation (once), or keep it blocked.":
    "隔離した {tool} の出力を会話に1回だけ解放するか、止めたままにしてください。",
  "Blocked content preview: {preview}": "止めた内容の冒頭: {preview}",
  "a conversation in QM": "QM の会話",
  "a group DM": "グループ DM",
  "a thread": "スレッド",
  "{thread} in {channel}": "{channel} の{thread}",
  "From {source}": "{source}から",
  "Settings on the web": "Web の設定",
  "Revoke in {settings}.": "{settings}で取り消せます。",
  Allow: "許可",
  "Always allow": "常に許可",
  "Review details": "詳細を見る",
  "Always allow covers every later one too.": "「常に許可」は、この後の同じ呼び出しもすべて許可します。",
  "Always allow covers {covers}.": "「常に許可」の対象: {covers}。",
  Command: "コマンド",
  "Page {page} of {pages}": "{pages} ページ中 {page} ページ目",
  "{count} calls": "呼び出し {count} 件",
  Previous: "前へ",
  Next: "次へ",
  Close: "閉じる",
  Declining: "断っています",
  Allowing: "許可しています",
  "Always allowing": "常に許可しています",
  Declined: "断りました",
  Allowed: "許可しました",
  "Always allowed": "常に許可しました",
  "No longer active": "もう有効ではありません",
  "Covers {covers} in every conversation.": "すべての会話で {covers} が対象です。",
  "Only someone who manages the app can decide this request.": "この依頼を決められるのは、アプリを管理する人だけです。",
  "{service} credential": "{service} の認証情報",
  "Covers {access}.": "対象: {access}。",
  "ongoing access across this group": "このグループでの継続的な利用",
  "ongoing access across your personal conversations": "あなたの個人の会話での継続的な利用",
  "ongoing access across this channel": "このチャンネルでの継続的な利用",
  "one-time access": "1 回だけの利用",
  "This request expired.": "この依頼は期限が切れました。",
  "Approved — {access}.": "許可しました（{access}）。",
  "Denied.": "拒否しました。",
  "Use your {credential} {where}?": "{credential}を使いますか？{where}",
  "This approval is no longer active.": "この承認はもう有効ではありません。",
  "This card was out of date. Review the request and choose again.":
    "このカードは古くなっていました。依頼を見直して、もう一度選んでください。",
  "Loading…": "読み込み中…",
  "I couldn't open that just now — try again.": "いまは開けませんでした。もう一度お試しください。",
  "{clause}.": "{clause}。",
  "{error} — the approval is still pending.": "{error}（承認はまだ保留中です）",
  "Another request needs approval; its card will arrive separately.":
    "別の依頼にも承認が必要です。そのカードは別に届きます。",
  "Every {tool} call": "{tool} のすべての呼び出し",
  "Commands matching {rule}": "{rule} に当てはまるコマンド",
  "Messages the security screen flags on {place}": "{place} でセキュリティ検査が検出するメッセージ",
  "{title} reported back": "「{title}」から報告が届きました",
  "Watch {route}": "{route} を見張る",
  "Pause {route}": "{route} の見張りを一時停止する",
  "Update watch instructions or model for {route}": "{route} の見張りの指示またはモデルを変更する",
  "Switch connection or feed for {route}": "{route} の接続またはフィードを切り替える",
  "Enable the app’s inbox trigger (may deliver full emails to this server even while paused) for {route}":
    "{route} でアプリの受信トリガーを有効にする（一時停止中でも、メールの全文がこのサーバに届くことがあります）",
  "Pause local checks only (the app trigger stays active) for {route}":
    "{route} の手元の確認だけを一時停止する（アプリのトリガーは有効なままです）",
  "Allow registration and renewal (may replace an existing feed) for {route}":
    "{route} の登録と更新を許可する（既存のフィードを置き換えることがあります）",
  "We couldn't tell who sent this request. Sign in again and retry.":
    "この要求を送った人がわかりません。ログインし直してから、もう一度お試しください。",
  "Only an agent can use this. It isn't available from your browser.":
    "これはエージェントだけが使えます。ブラウザからは使えません。",
  "Part of what this step would do couldn't be shown for approval, so it did not run. Ask for it again.":
    "承認のために見せるべき中身の一部を表示できなかったので、この手順は実行しませんでした。もう一度頼んでください。",
  "This is archived. Restore it before changing it.": "これはアーカイブされています。変更する前に元に戻してください。",
  "This sign-in confirmation was already used. Start signing in again.":
    "このログインの確認はすでに使われています。最初からログインし直してください。",
  "The attachments are too large to share. Remove some and try again.":
    "添付ファイルが大きすぎて共有できません。いくつか外してから、もう一度お試しください。",
  "This step needs a person's own authority. Ask that person to do it.":
    "この操作には本人の権限が必要です。本人に操作を頼んでください。",
  "Background work can't be controlled on this server. Try again later.":
    "このサーバではバックグラウンドの作業を操作できません。しばらくしてから、もう一度お試しください。",
  "The request isn't in the expected form. Reload the page and try again.":
    "要求の形が正しくありません。ページを読み込み直してから、もう一度お試しください。",
  "That app name is invalid. Choose an app from the list.":
    "アプリの名前が正しくありません。一覧からアプリを選んでください。",
  "Sign in from your browser to continue.": "続けるには、ブラウザでログインしてください。",
  "You need to sign in to do this. Sign in and try again.":
    "この操作にはログインが必要です。ログインしてから、もう一度お試しください。",
  "The chat for this item couldn't be opened. Try again later.":
    "この項目のチャットを開けませんでした。しばらくしてから、もう一度お試しください。",
  "Connected apps aren't set up on this deployment. Ask an administrator.":
    "この環境では接続アプリが設定されていません。管理者に問い合わせてください。",
  "This connection isn't authorized for you. Reconnect the app and try again.":
    "この接続はあなたに許可されていません。アプリを接続し直してから、もう一度お試しください。",
  "That connection no longer exists. Reload to see your current connections.":
    "その接続はもうありません。読み込み直して、いまの接続を確かめてください。",
  "The credential for this connection isn't available. Reconnect it in Settings.":
    "この接続の資格情報を使えません。設定で接続し直してください。",
  "This decision is already being processed. Wait a moment and reload.":
    "この判断は処理中です。少し待ってから読み込み直してください。",
  "This deployment check already ran. Start a new check.":
    "この公開の確認はすでに実行されています。新しい確認を始めてください。",
  "A deployment check is already running. Wait for it to finish.": "公開の確認を実行中です。終わるまでお待ちください。",
  "A newer deployment check replaced this one. Follow the newer check.":
    "より新しい公開の確認に置き換えられました。新しい方の確認を見てください。",
  "Deployment checks aren't available on this server.": "このサーバでは公開の確認を使えません。",
  "This model doesn't support that reasoning effort. Choose another level.":
    "このモデルはその推論の度合いに対応していません。別の度合いを選んでください。",
  "No speech was heard in the recording. Record again.": "録音から声を聞き取れませんでした。もう一度録音してください。",
  "This can only be used from inside a conversation.": "会話の中からだけ使えます。",
  "This no longer exists.": "もうありません。",
  "This work has already ended. Start a new one.": "この作業はもう終わっています。新しく始めてください。",
  "This conversation has nothing to share yet.": "この会話には、まだ共有する内容がありません。",
  "The fast mode setting is invalid. Turn it on or off.":
    "高速モードの指定が正しくありません。オンかオフにしてください。",
  "This feature is turned off. Ask an administrator to turn it on.":
    "この機能は無効です。管理者に有効にするよう頼んでください。",
  "You don't have permission to do this. Ask an administrator if you need access.":
    "この操作は許可されていません。必要なら管理者に問い合わせてください。",
  "This can only be done in your own direct messages.": "これは自分の DM の中でだけできます。",
  "This account is deactivated. Ask an administrator to reactivate it.":
    "このアカウントは無効になっています。管理者に有効にし直すよう頼んでください。",
  "This Slack workspace is already connected to another organization.":
    "この Slack ワークスペースは、すでに別の組織につながっています。",
  "This Slack installation belongs to another organization. Start the installation again.":
    "この Slack のインストールは別の組織のものです。インストールを最初からやり直してください。",
  "That account choice is invalid. Choose one of your accounts again.":
    "アカウントの指定が正しくありません。自分のアカウントから選び直してください。",
  "The sign-in confirmation is invalid. Start signing in again.":
    "ログインの確認が正しくありません。最初からログインし直してください。",
  "An attachment couldn't be found. Attach the file again.": "添付ファイルが見つかりません。もう一度添付してください。",
  "The sharing audience is invalid. Choose who to share with again.":
    "共有の相手が正しくありません。共有する相手を選び直してください。",
  "The request body must be a JSON object.": "要求の本文は JSON のオブジェクトでなければなりません。",
  "The return address is invalid. Start again from the app.":
    "戻り先が正しくありません。アプリから最初からやり直してください。",
  "The deployment check request is invalid.": "公開の確認の要求が正しくありません。",
  "The email address is invalid. Check it and try again.":
    "メールアドレスが正しくありません。確かめてから、もう一度お試しください。",
  "The Slack installation is invalid. Start the installation again.":
    "Slack のインストールが正しくありません。インストールを最初からやり直してください。",
  "This invitation is invalid. Ask for a new invitation.": "この招待は正しくありません。新しい招待を頼んでください。",
  "The requested lifetime is invalid.": "有効期間の指定が正しくありません。",
  "The message is invalid. Write it again and send.": "メッセージが正しくありません。書き直してから送ってください。",
  "The call couldn't start because its connection offer was invalid. Try calling again.":
    "接続の申し出が正しくないため、通話を始められませんでした。もう一度かけ直してください。",
  "The request body is invalid.": "要求の本文が正しくありません。",
  "The search is invalid. Change the search and try again.":
    "検索の指定が正しくありません。検索を変えてから、もう一度お試しください。",
  "The return from sign-in is missing its state. Start connecting again.":
    "ログインからの戻りに状態が欠けています。接続を最初からやり直してください。",
  "That return address isn't allowed. Start again from the app.":
    "この戻り先は許可されていません。アプリから最初からやり直してください。",
  "The session in this request is invalid. Reload and try again.":
    "要求のセッションが正しくありません。読み込み直してから、もう一度お試しください。",
  "The request signature is invalid.": "要求の署名が正しくありません。",
  "The setup step is invalid.": "設定の段階の指定が正しくありません。",
  "The token is invalid or expired. Get a new one and try again.":
    "トークンが正しくないか、期限切れです。新しいものを取ってから、もう一度お試しください。",
  "That app is invalid. Choose an app from the list.": "そのアプリは正しくありません。一覧からアプリを選んでください。",
  "That voice isn't available. Choose another voice.": "その声は使えません。別の声を選んでください。",
  "This invitation was revoked. Ask for a new invitation.":
    "この招待は取り消されています。新しい招待を頼んでください。",
  "This invitation was already used. Sign in or ask for a new invitation.":
    "この招待はすでに使われています。ログインするか、新しい招待を頼んでください。",
  "This model isn't enabled. Choose another model or ask an administrator.":
    "このモデルは有効になっていません。別のモデルを選ぶか、管理者に問い合わせてください。",
  "This model isn't supported here. Choose another model.":
    "ここではこのモデルに対応していません。別のモデルを選んでください。",
  "This file can't be shown because it isn't an HTML page.":
    "このファイルは HTML のページではないため、表示できません。",
  "This isn't set up on this deployment. Ask an administrator.":
    "この環境では設定されていません。管理者に問い合わせてください。",
  "This conversation is a regular chat and can't become an off-the-record chat.":
    "この会話は通常のチャットのため、履歴に残らないチャットにはできません。",
  "This Slack identity is connected to another QM account. Ask your administrator for help.":
    "この Slack のアカウントは、別の QM のアカウントに接続されています。管理者に相談してください。",
  "Ando couldn't be read just now. It will be tried again.": "いま Ando を読めませんでした。もう一度試します。",
  "Your Slack identity already has connected services. Ask your administrator to combine these accounts so those connections are preserved.":
    "この Slack のアカウントには、すでに接続済みのサービスがあります。接続を残したままアカウントをまとめるよう、管理者に頼んでください。",
  "This server can't watch that Gmail account. Ask your administrator to set up Gmail notifications.":
    "このサーバでは、その Gmail アカウントを見張れません。管理者に Gmail の通知の設定を頼んでください。",
  "An account is inactive. Ask your administrator for help.":
    "アカウントが無効になっています。管理者に相談してください。",
  "The list can't continue from there. Reload it from the start.":
    "一覧の続きをそこから読めません。初めから読み込み直してください。",
  "That filter isn't available. Choose one from the list.": "その絞り込みは使えません。一覧から選んでください。",
  "The request body isn't valid JSON.": "要求の本文が正しい JSON ではありません。",
  "That selection isn't valid. Reload the page and choose again.":
    "その選び方は正しくありません。ページを読み込み直してから、もう一度選んでください。",
  "QM could not check your Slack account just now. Try again in a moment.":
    "QM はいま Slack アカウントを確かめられませんでした。少し待ってからもう一度試してください。",
  "QM could not find your company Slack membership. Message the bot and try again, or ask your administrator for help.":
    "QM が会社の Slack のメンバーであることを確かめられませんでした。ボットにメッセージを送ってからもう一度試すか、管理者に相談してください。",
  "The message couldn't be saved. Send it again.": "メッセージを保存できませんでした。もう一度送ってください。",
  "Connect your personal Slack account, not a bot account.":
    "ボットのアカウントではなく、自分の Slack アカウントを接続してください。",
  "These accounts need an administrator's help to connect. Your existing data has not been moved.":
    "これらのアカウントを接続するには、管理者の手助けが必要です。いまのデータは移していません。",
  "This server has no account for the address that sent this.":
    "このサーバには、送り元の宛先に当たるアカウントがありません。",
  "Slack access is authorized. Ask an administrator to finish installing the company bot, then check the connection again.":
    "Slack へのアクセスは許可されました。管理者に会社のボットのインストールを済ませてもらい、もう一度接続を確かめてください。",
  "Connect the Slack workspace where your company uses QM.":
    "会社で QM を使っている Slack ワークスペースに接続してください。",
  "Not found, or you don't have access to it.": "見つからないか、見る権限がありません。",
  "This conversation isn't in Slack, so you can't reply in Slack.":
    "この会話は Slack のものではないため、Slack で返信できません。",
  "This isn't supported here.": "ここでは対応していません。",
  "The call couldn't start because its connection offer was too large. Try calling again.":
    "接続の申し出が大きすぎるため、通話を始められませんでした。もう一度かけ直してください。",
  "What you sent is too large. Send something smaller.": "送った内容が大きすぎます。小さくしてから送ってください。",
  "This conversation is too large to share.": "この会話は大きすぎて共有できません。",
  "The Slack app isn't ready yet. Finish setting it up and try again.":
    "Slack のアプリはまだ準備ができていません。設定を終えてから、もう一度お試しください。",
  "Slack events aren't accepted on this server.": "このサーバでは Slack のイベントを受け付けていません。",
  "Slack isn't ready yet. Try again in a moment.":
    "Slack はまだ準備ができていません。少ししてから、もう一度お試しください。",
  "Slack couldn't be reached to check the connection. Try again later.":
    "Slack に届かず、接続を確かめられませんでした。しばらくしてから、もう一度お試しください。",
  "The directory changed while it was being read. Try again.":
    "読み取りの間に名簿が変わりました。もう一度お試しください。",
  "Someone else changed this first. Reload and make your change again.":
    "先にほかの変更がありました。読み込み直してから、もう一度変更してください。",
  "The status couldn't be checked. Try again later.":
    "状態を確かめられませんでした。しばらくしてから、もう一度お試しください。",
  "This tool isn't authorized. Connect the app that provides it.":
    "このツールは許可されていません。ツールを提供するアプリを接続してください。",
  "You need to sign in. Sign in and try again.": "ログインが必要です。ログインしてから、もう一度お試しください。",
  "This isn't available right now. Try again later.": "いまは使えません。しばらくしてから、もう一度お試しください。",
  "Connected apps can only be used where everyone is in your organization.":
    "接続アプリは、全員が組織の一員である場でだけ使えます。",
  "This audio format isn't supported. Record again in a supported format.":
    "この音声の形式には対応していません。対応する形式で録音し直してください。",
  "A connected service returned an error. Try again later.":
    "接続先のサービスがエラーを返しました。しばらくしてから、もう一度お試しください。",
  "A connected service couldn't be reached. Try again later.":
    "接続先のサービスに届きませんでした。しばらくしてから、もう一度お試しください。",
  "Voice isn't turned on for this account.": "このアカウントでは音声が有効になっていません。",
  "This event came from a different Slack workspace than the one installed.":
    "このイベントは、インストールしたのとは別の Slack ワークスペースから来ました。",
  "Someone else is editing this right now. Try again after they finish.":
    "いまほかの人が編集しています。終わってから、もう一度お試しください。",
  "This step needs a person's own authority, and this turn carries none: it is a bot's work, it has an external audience, or it is a conversation's own task.":
    "この操作には本人の権限が要りますが、このターンにはありません: ボットの仕事か、外部の人がいる場か、会話自身のタスクです。",
  "Check who will be able to read this chat before you add them.":
    "追加する前に、このチャットを読める人の範囲を確かめてください。",
  "The notification couldn't be read. Check how it is sent.":
    "通知の内容を読み取れませんでした。送り方を確かめてください。",
  "Your private connections can't be used here.": "ここでは、あなたの非公開の接続を使えません。",
  "This watch can't be set up here.": "ここでは、この見張りを設定できません。",
  "This request may not use the browser agent's model. Start a new turn.":
    "この要求では、ブラウザ操作のモデルを使えません。新しい依頼から始めてください。",
  "The browser agent is turned off by your organization's security setting.":
    "組織のセキュリティ設定により、ブラウザ操作は無効になっています。",
  "The browser agent sent a request that couldn't be read. Try again.":
    "ブラウザ操作の要求を読み取れませんでした。もう一度お試しください。",
  "Reconnect your selected AI account in Settings, then start a new turn.":
    "設定で、選んだ AI アカウントを接続し直してから、新しい依頼を始めてください。",
  "Claude subscription access does not support the browser agent. Choose company access, ChatGPT, or a Claude API key in Settings.":
    "Claude のサブスクリプションでは、ブラウザ操作を使えません。設定で、会社の接続、ChatGPT、Claude の API キーのどれかを選んでください。",
  "The AI usage budget is used up. Try again later.":
    "AI の利用枠を使い切りました。しばらくしてから、もう一度お試しください。",
  "Personas aren't available on this server.": "このサーバではペルソナを使えません。",
  "Send either access or chatBot, not both.": "access と chatBot は、どちらか一方だけを送ってください。",
  "The request doesn't say who is viewing.": "だれが見ているかが、要求に書かれていません。",
  "Swarms are turned off on this server.": "このサーバではエージェントの群れは無効です。",
  "This conversation doesn't exist, or you can't open it.": "この会話は、見つからないか、開く権限がありません。",
  "This can only be done from inside a conversation.": "これは会話の中からだけできます。",
  "Your organization requires a personal AI account.": "この組織では、個人の AI アカウントが必要です。",
  "Connect an AI account first.": "先に AI アカウントを接続してください。",
  "Connect this AI account first.": "先にこの AI アカウントを接続してください。",
  "The message is empty. Write something or attach a file.":
    "メッセージが空です。何か書くか、ファイルを添付してください。",
  "I can't respond here — this conversation isn't fully internal.":
    "ここでは返信できません。この会話には社外の人がいます。",
  "Try a DM or a fully-internal channel.": "DM か、社内の人だけのチャンネルで試してください。",
  "From outside your organization: {people}.": "組織の外の人：{people}。",
  "An organization owner or admin whose Slack account is connected to me can mention me here to trust them.":
    "Slack アカウントを接続済みの組織のオーナーか管理者がここで私にメンションすると、その人たちを信頼できます。",
  "If you trust them, I'll answer your team here and everyone in the conversation will see what I post.":
    "この人たちを信頼すると、私はここであなたのチームに答えます。私の投稿は、この会話の全員が読めます。",
  "Trust everyone here": "ここにいる全員を信頼",
  "The people here changed since I asked, so I didn't trust anyone. Mention me again to see who is here now.":
    "確認の後でメンバーが変わったため、だれも信頼していません。いまいる人を確かめるには、もう一度メンションしてください。",
  "Couldn't trust this conversation: {error}": "この会話を信頼できませんでした：{error}",
  "Trusted. Mention me again and I'll answer. If someone new from outside joins, I'll stop and ask again. To undo this, DM me to stop answering here.":
    "信頼しました。もう一度メンションすると答えます。社外の新しい人が参加したら、返信を止めて改めて確認します。取り消すには、ここで答えるのをやめるよう DM で伝えてください。",
  "Only an organization owner or admin can do this.": "これは組織のオーナーか管理者だけができます。",
  "Outside participants are turned off here, or I couldn't confirm who everyone is.":
    "ここでは社外の参加者が無効になっているか、全員がだれかを確認できませんでした。",
  "Invitation email acceptance unconfirmed: unreadable response or missing message ID":
    "招待メールが受け付けられたか確認できません：応答を読み取れないか、メッセージ ID がありません",
  "Invitation email delivery failed: {reason}": "招待メールを送れませんでした：{reason}",
  "Invitation link activation failed: duplicate receipt":
    "招待リンクを有効にできませんでした：受付の記録が重複しています",
  "Invitation email accepted but link activation failed":
    "招待メールは受け付けられましたが、リンクを有効にできませんでした",
  " in {scope}, owned by {owner}": "（場所：{scope}、持ち主：{owner}）",
  "Session logs saved for *{label}*:": "*{label}* のセッションログを保存しました：",
  "{label} (file {id})": "{label}（ファイル {id}）",
  "report of problems hit": "起きた問題の報告",
  "logs, secrets scrubbed": "ログ（秘密の値は除去済み）",
  "no logs uploaded (none found, or too large); the report says which":
    "ログはアップロードしていません（見つからないか、大きすぎます）。どちらかは報告に書いてあります",
  "{name} before release ({reason})": "解放前の {name}（{reason}）",
  "retired by QM": "QM が廃止",
  "coding session": "コーディングのセッション",
  "Claude Code: {purpose}": "Claude Code：{purpose}",
  "invalid, expired or revoked personal token": "この個人用トークンは、正しくないか、期限切れか、取り消されています。",
  "A personal token can't do this. Sign in to QM instead.": "個人用トークンではできません。QM にログインしてください。",
  "An admin's personal token can only read sessions. Sign in to QM to send messages.":
    "管理者の個人用トークンでは、セッションを読むことだけができます。発言を送るには、QM にログインしてください。",
  "A personal token can only send to a session that lives on the web.":
    "個人用トークンで送れるのは、Web にあるセッションだけです。",
};
