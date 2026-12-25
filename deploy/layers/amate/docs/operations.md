# 運用

この頁は手順だけを書きます。サーバの名前・鍵・道などの値は repo に入れず、動かす機械の上に置きます。命令はどれも repo の根で走らせます。

## 立て方

1. repo を取り出し、依存を入れる。repo の根と、`plugins/` のうち `package-lock.json` を持つ dir のそれぞれで `npm ci` を打つ。
2. repo の根の設定の file に、公開の住所・DB の住所・サインインの設定を書く。秘密は repo の外に置く。
3. 層の起動の台本で、service として登録して起こす。Linux では systemd の unit、macOS では launchd の job になる。

サインインの登録は [サインインの登録](../oidc-clients.md)、macOS の手順は [macOS の機械に立てる](../second-machine-bringup.md) にあります。

Linux では、repo を `<親の dir>/tree-a` と `<親の dir>/tree-b` に 1 つずつ取り出し、同じ data の dir を指させます。状態は、何も渡さなければ `<親の dir>/state` に置きます。

- `/etc/amate/secrets/` に、秘密を 1 つ 1 file で置きます。`amateagent-oauth`（モデルの鍵）、`amateagent-resend`（メールの鍵）、`amateagent-qmrp`（サインインの client secret）が無いと起動しません。
- `/etc/amate/env` に、機械ごとの設定を置きます。置き場を 2 つ使うときは、`CORE_SIGNING_SECRET` と、それとは別の値の `DEPLOYMENT_CONTROL_SECRET` が要ります。どちらも 32 字以上です。この file は root と service を動かす利用者だけが読めるようにします。
- 番が見に行く配備の枝は、`canary.sh` の `MYQM_MAINLINE` の既定の値（`production`）です。無ければ先に作り、`main` の先頭へ早送りで進めます。

まず、それぞれの木で root として登録します。

```sh
cd <親の dir>/tree-a && sudo MYQM_SLOT=a MYQM_DATA_DIR=<data の絶対の道> bash deploy/layers/<層>/start-all.sh install
cd <親の dir>/tree-b && sudo MYQM_SLOT=b MYQM_DATA_DIR=<data の絶対の道> bash deploy/layers/<層>/start-all.sh install
```

次に、a の木で起こして入口を開けます。

```sh
cd <親の dir>/tree-a
bash deploy/layers/<層>/start-all.sh front-point <a の公開の口>
bash deploy/layers/<層>/start-all.sh up
sudo MYQM_SLOT_DIRS="<tree-a の道> <tree-b の道>" bash deploy/layers/<層>/start-all.sh install-front
bash deploy/layers/<層>/start-all.sh status
```

公開の口の番号は、a の木で `start-all.sh port public` を打つと出ます。core は `/healthz` が答えるまで待ってから「起きた」とします。

## 配備

機の中に 2 つの置き場（a と b）があり、入口はそのどちらかへ要求を流します。`install-front` が置く番（`amate-canary.timer`）が、配備の枝を決まった間隔で見に行き、新しい版があれば入れ替えます。入れ替えの前と後に、健全性とサインインの送り先を確かめます。送り先は `OIDC_AUTH_ENDPOINT` と比べ、無ければ `OIDC_ISSUER` の発行元が名乗る住所と比べます。どちらも読めなければ入れ替えません。

配備の枝には、必須の点検を付けておきます。`install-front` が置く番は、`main` の先頭になったことのある版だけを受け取り、それ以外は入れ替えません。機の中では、依存が入ること・起動とサインインを確かめ、DB の記録との食い違いが見つかれば止めます。

- 試験以外の `src/` を変えない版: 空いている置き場で起こし、`/healthz` で確かめてから入口を向け替えます。止まりません。
- `src/` を変える版: 立て直しで入れ替えます。その間の要求は入口が待たせ、新しい版が答えたら流します。

## 監視

- 生きているか: `start-all.sh status` が各口の答えを並べます。外からは `/healthz` を見ます。
- 記録: core の log は層の起動の台本が決めた dir に出ます。失敗と監査の行は Postgres に残ります。
- 誤りの報告: `amateagent-sentry-dsn` を秘密の置き場に置くと、Sentry に送ります。
- 警報: disk の空きと memory のしきい値の警報は、この repo には入っていません。使う監視の道具で張ります。

## 戻し方

入れ替えが途中で落ちたときは、番が自分で前の版へ戻します。入れ替えの後に戻すときは、入れ替えの台本に前の版を渡します。古い側の置き場は入れ替えの後に止まっているので、入口の向け先だけを変えても戻りません。戻した版は記録に残り、番が同じ版をまた入れることはありません。

```sh
MYQM_SLOT_DIRS="<tree-a の道> <tree-b の道>" XDG_STATE_HOME=<状態の dir> \
  bash deploy/layers/<層>/sandbox/skills/myqm-ops/scripts/canary.sh --rollback-to <前の版の sha>
```

先に root で `systemctl stop amate-canary.timer` を打って番を止め、上の命令は service を動かす利用者で打ちます。終わったら root で番を起こします。

### 新しい機械でデータから戻す

1. 同じ大きさの機械を用意し、上の「立て方」のうち、2 つの木の `install` までを済ませる。まだ起こさない。
2. DB の写しと data の dir の写しの、それぞれ一番新しい物を取ってくる。
3. DB の写しを空の DB に戻す（custom の形は `pg_restore`、平文は `psql`）。data の dir の写しを元の道に置く。
4. 「立て方」の残りを打って起こし、`/healthz`・サインイン・会話 1 つを確かめてから、公開の住所をこの機械へ向ける。

### 戻す練習

2 と 3 を別の名の DB に向けて行います。表の数と行の数を、写しを取った時点の元の DB と見比べ、終わったらその DB を消します。日付・写しを取ってきた場所・写しの古さ・かかった時間を記録します。
