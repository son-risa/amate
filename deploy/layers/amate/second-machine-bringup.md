# macOS の機械に立てる

Linux の立て方と、配備・戻し方は [運用](docs/operations.md) にあります。この頁は macOS だけの手順です。命令は repo の根で走らせます。

## 先に確かめること

- ssh で確かめるときは、ログインシェルを通す（`ssh <host> 'bash -lc "…"'`）。通さないと Homebrew の道が PATH に無く、`node` も `brew` も「無い」と出る。
- 使う口が空いているか。core は 8080、公開の口は 8082。gbrain を使うなら 3131、`expose.sh` を使うなら 443 も使う。
- Docker が動いているか。

## 順番

前の段が後の段の前提になっています。

1. repo を取り出す。
2. 依存を入れる。repo の根と、`plugins/` のうち `package-lock.json` を持つ dir のそれぞれで `npm ci` を打つ。根の `npm ci` は `plugins/` の依存を入れない。
3. Postgres を入れて起こす。

   ```sh
   brew install postgresql@17
   brew services start postgresql@17
   "$(brew --prefix postgresql@17)/bin/createdb" qm
   ```

4. 秘密を login の Keychain に置く（下の節）。
5. repo の根の設定の file に、公開の住所・DB の住所・サインインの設定を書く。portal と web-ui は core の中で動き、この file を読む。
6. サインインの登録を作る（[サインインの登録](oidc-clients.md)）。
7. GUI のセッションの端末で、登録して起こす。`install` は、入れ替えの番の状態の置き場が無いと止まるので、先に作る。

   ```sh
   mkdir -p ~/.local/state/ratchet
   bash deploy/layers/<層>/start-all.sh install
   bash deploy/layers/<層>/start-all.sh up
   ```

   `install` は入れ替えの番も登録する。番は 120 秒ごとに配備の枝を見て、違っていればこの木の版を入れ替える。

8. tailnet に出すなら、証明書を取ってから `expose.sh` を打つ（下の節）。

## 秘密を Keychain に置く

`start-all.sh` は、秘密を login の Keychain から読みます。`amateagent-oauth`（モデルの鍵）、`amateagent-resend`（メールの鍵）、`amateagent-qmrp`（サインインの client secret）が無いと起動しません。

```sh
security add-generic-password -a "$USER" -s <項目の名前> -w
```

`-w` を最後に置くと、値を画面で聞かれます。値が命令の履歴に残りません。

ssh では Keychain が施錠されたままなので、`User interaction is not allowed` で失敗します。GUI の端末で打つか、先に解錠します。解錠はその ssh のセッションの間だけ効きます。

```sh
security unlock-keychain ~/Library/Keychains/login.keychain-db
```

置けたかは、値を出さずに長さで確かめます。

```sh
v=$(security find-generic-password -a "$USER" -s <項目の名前> -w); echo "${#v}"
```

`CORE_SIGNING_SECRET` などの署名の鍵は、機械ごとに新しく作ります。片方が漏れても、もう片方に及びません。

## tailnet に出す

`expose.sh` は、口がサインインを求めることを確かめてから `tailscale serve` を打ちます。証明書が無いと TLS の握手で落ち、`tlsv1 alert internal error` が出ます。先に証明書を取ります。証明書と秘密鍵の file が repo の中に出ないよう、repo の外の dir で打ちます。

```sh
mkdir -p -m 700 ~/.config/tailscale-cert
(cd ~/.config/tailscale-cert && tailscale cert <host>.<tailnet>.ts.net)
bash deploy/layers/<層>/expose.sh --check
bash deploy/layers/<層>/expose.sh
```

## 確認の順番

1. 口が listen しているか: `lsof -nP -iTCP:<port> -sTCP:LISTEN`
2. 面が応答するか: `start-all.sh status`。401 と 404 も立っている証拠で、`000` だけが「立っていない」。
3. log に FATAL が無いか: `start-all.sh install` が「入れ替えの記録」として出す `canary.log` と同じ dir の、各 log の末尾。
4. サインインの送り先が正しいか: [サインインの登録](oidc-clients.md) の「確かめ方」。
5. サインインの後に画面が開くか。

## 詰まったとき

- `vite: command not found` で web-ui のビルドが落ちる: `plugins/web-ui` で `npm ci` を打つ。
- ディスカバリが見つからない: 発行元の住所に path が付いていることがある。`<OIDC_ISSUER>/.well-known/openid-configuration` が 200 を返す住所を `OIDC_ISSUER` に書く。
