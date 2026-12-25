# サインインの登録（OIDC の client）

サインインの提供元（IdP）に作る登録の、作り方と確かめ方です。例の住所は `https://app.example.com` とします。IdP に rust-idp を使うときだけの手順は、そう書きます。

## 一覧を持つ

登録の一覧は repo に入れず、運用者の手元に置きます。登録を足した・消した・戻り先を変えたときに、一緒に直します。1 件ごとに次を書きます。

- client id と用途
- 戻り先（サインインとサインアウト）
- 認証方式
- 秘密の置き場（値は書かない）
- 作成日と、最後に確かめた日

秘密の置き場の名前から、使っている登録を推し量りません。下の「確かめ方」で client id を読みます。

## サインインの登録

1. IdP に登録を作り、戻り先を 2 種類とも入れる。サインアウトの戻り先が無いと、サインアウトだけ落ちる。
   - `redirect_uris`: `https://app.example.com/auth/callback`
   - `post_logout_redirect_uris`: `https://app.example.com/`
2. repo の根の設定の file に `OIDC_ISSUER` と `OIDC_CLIENT_ID` を書く。
3. client secret を `amateagent-qmrp` に置く。macOS では Keychain の項目、Linux では `/etc/amate/secrets/` の file。`start-all.sh` が `OIDC_CLIENT_SECRET` として core に渡す。

rust-idp では、管理画面で登録用の token（IAT）を発行して登録の API を呼びます。既存の登録のサインアウトの戻り先は、管理画面の client の詳細で直せます。

公開の住所が増えたら、同じ登録に新しい戻り先を足します。別の登録は作りません。

## 招待の登録（rust-idp を使うとき）

招待のメールに passkey の登録リンクを載せるには、サインインとは別の登録を作ります。この登録は、外の人を完全に外すときに、IdP の側のアカウントを止めるのにも使います。無ければ、招待のメールに登録リンクが付かず、外した人のアカウントも IdP に有効なまま残ります。

1. rust-idp に登録を作り、`redirect_uris` に `https://app.example.com/auth/callback` を入れる。サインアウトの戻り先は要らない。
2. rust-idp の `INVITE_CLIENT_IDS` に、その client id を足す。
3. repo の根の設定の file に `IDP_INVITE_URL` と `IDP_INVITE_CLIENT_ID` を書く。招待のメールを送るには `AUTH_EMAIL_FROM` も要る。
4. client secret を `amateagent-idp-invite` に置く。`start-all.sh` が `IDP_INVITE_CLIENT_SECRET` として core に渡す。

公開の住所を変えたら、この登録にも新しい戻り先を足します。足さないと、登録リンクの無いメールが届き、受けた人は passkey を作れません。メールが届いただけでは気づけないので、本文にリンクがあるかを見ます。理由は、招待の API の応答の `registrationLinkProblem` に入ります。IdP の側でその住所が凍結されているときも、リンクは付きません。

## 公開の住所を変えるとき

1. 使っている登録のすべてに、新しい住所の戻り先を足す。古い戻り先は残す。
2. 公開の住所の設定を変えて、起こし直す。
3. 下の「確かめ方」を新しい住所で行う。
4. 古い住所を使う人と物が無くなったら、古い戻り先を消す。

passkey は IdP のドメインに結び付くので、IdP を変えなければ登録し直しは要りません。

## 確かめ方

どちらも秘密を読まずに確かめられます。

```sh
# 使っている登録: 飛び先の client_id が OIDC_CLIENT_ID と同じことを見る
curl -s -o /dev/null -D - https://app.example.com/auth/login | grep -i '^location'

# サインアウトの戻り先（rust-idp）: 登録済みなら 303、未登録なら 200 で断りの頁
curl -s -o /dev/null -w '%{http_code}\n' \
  "<OIDC_ISSUER>/end-session?client_id=<client id>&post_logout_redirect_uri=https://app.example.com/"
```

## 登録や秘密を消すとき

1. 使っていないことを、上の「確かめ方」と一覧で確かめる。
2. 登録の控えを取る。
3. 秘密を消すなら、先に、それを読む配備の設定から参照を外す。参照が残ると、動いている間は無事でも、次の起動で落ちる。
4. 消した後に、サインインとサインアウトを 1 回ずつ試す。
