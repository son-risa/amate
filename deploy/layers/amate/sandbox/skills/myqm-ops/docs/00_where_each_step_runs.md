# 00: どの段がどこで走るか

**測って書いた。読んで書いたところは、そう書いてある。**
測ったのはそのときの本線、母艦は macOS。

---

## 結論

```
① 上流取り込み  器の中  ✓
② 約束の commit 器の中  ✓
③ 門            器の中  ✓
④ 入れ替え      **器の中では走らない**
```

器 = サンドボックス。qm が既定で使う `local` の背では colima 上の docker の器である。

---

## ① スキルのスクリプトは器の中で走る。母艦では走らない

道は 1 本しかなかった。

```
src/tools/ に在る file は primitives.ts 1 本だけ
  :811  すべての命令が deps.sandbox.run(...) を通る
        母艦で直に走る道は 0 件
  :791  命令が skills/<名>/… に触れると、先に砂場へその木を敷いてから走らせる
        ensureSkillTree(skillDir, "exec", sandboxId)

src/skills/materialize.ts:1
  敷く相手の型は Sandbox / SandboxHandle のみ。母艦に書く口が無い
```

背は 8 つある (`src/config.ts:50`)。

```
aws / local / sprites / smolmachines / e2b / modal / porter / agent37
```

**「母艦」という選択肢は無い。** `SANDBOX_BACKEND` が空なら `local` になる
(`src/config.ts:950`)。`local` は docker である。

```
src/sandbox/local-sandbox.ts:31   qm-sandbox-local:latest
                          :289   docker run
                          :116   daemon が無ければその場で落ちる
```

**つまり docker (colima) は「有ると便利」ではなく、スキルが動く床そのものである。**

---

## ② コンテナは母艦の file を見ない（器の側の環境の話）

**この節は器 (debian のコンテナ) 側の話である。**

```
local-sandbox.ts:281  -v は **名前つき volume を home に当てる 1 本だけ**
                      母艦の path を bind する行は 0 件
              :283  --add-host=host.docker.internal:host-gateway
```

だから器から母艦の作業木は見えない。`launchctl` も届かない。
**④ が器の中で走らないのは、この 2 つが理由である。**

---

## ③ 器から外と母艦には届く (実測)

母艦で 1 回測った。

```
器 → 外
  github.com             届く
  registry.npmjs.org     届く

器 → 母艦 (host.docker.internal)
  8080  401
  8082  401
  8090  200
```

8090 は当時の admin。取り込み(24) から母艦の口は core の 8080 と公開の 8082 の 2 つ。

**401 と 404 は正常。** 口が生きている証拠である。**000 だけが落ちている。**

だから ①〜③ は器の中で完結する。clone も npm も届く。
そして ④ は、**器から母艦の引き金を網越しに叩く**形にすれば届く。

---

## ④ 入れ替えが母艦 (ホスト) で成立する根拠 — macOS の環境の話

**この節は母艦 (macOS) 側の話である。** launchctl も keychain も macOS のものである。

```
launchctl kickstart -k gui/$(id -u)/<label>
  ssh からでも通る
  立て直した側は keychain を読める (GUI の領域で走るため)
```

ssh の session では keychain は施錠されていて、値が読めない。
`security unlock-keychain` は session 限りである。
**kickstart は GUI の領域に打つので、立ち上がった側は施錠の影響を受けない。**
これが「人が母艦の前に居なくても入れ替えられる」ことの根拠になっている。

---

## ⑤ 踏んだもの（母艦が macOS ＋ colima の環境での話）

**以下はすべて母艦が macOS (Apple Silicon) ＋ colima の構成での話である。**
Linux の母艦や Docker Desktop の構成には当てはまらない。
器の中 (debian) の話は、そう書いてある段落だけである。

### docker client の設定に `credsStore` の名残が残っていた

消えた Docker Desktop が置いた `credsStore: docker-credential-desktop` が
ホームの docker 設定に残っており、**`docker run` が全部落ちていた。**

```
docker: error getting credentials - err: exec: "docker-credential-desktop":
        executable file not found in $PATH
```

像を pull する段で落ちるので、**サンドボックスの像を焼くこともできない。**
その鍵を外して直る。**colima を入れただけでは直らない。**
(設定には registry の資格も入りうるので、鍵名だけを見て外すこと。値は読まない。)

### colima の VM は `/tmp` を持ち込まない

`-v /tmp/xxx:/skills` は**エラーにならない。空のディレクトリが出来る。**

```
cp: cannot stat '/skills/myqm-ops': No such file or directory
```

colima が VM に渡すのは `$HOME` と `/tmp/colima` だけである。
母艦の file を器に渡すときは `$HOME` の下に置く。
**「無い」が「空」として現れる形なので、bind した先を必ず数えること。**

### 像は事前に焼く。実行時には補われない

`qm-sandbox-local:latest` が無いと `local-sandbox.ts:121` で落ちる。
実行系はイメージを補完しない（skill-ops の「実行コードを持つスキル」の章）。

M1 では `LOCAL_SANDBOX_PLATFORM=linux/arm64` を立てて焼く。
既定は `linux/amd64` で、全部エミュレーションになる。

---

## 読んだだけで、測っていないこと

```
`local` の背が器に出口の制限をかけるかどうか
  sprites と porter には egress proxy の警告が在る (config.ts:1142,1157)。
  local に同じものが在るかは確かめていない。
  **上の実測は「届いた」であって「制限が無い」ではない。**

定期実行から呼んだときに、この 5 つが同じに振る舞うか
  cron は origin.kind === "automation" で走る。
  手で動かして通ったことは、定期実行で通ることの証拠にならない。
```
