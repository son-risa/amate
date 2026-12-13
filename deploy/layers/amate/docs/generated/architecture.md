# 構成と外部システムの図

この頁は `docs/build.ts` が 7 覧・非機能・要件詳細から作ります。手で直さず、元を直して作り直します。

外部システムの覧の行から作った図です。矢印は呼ぶ向きで、AMATE から出るもの・AMATE が受けるもの・両方があります。

```mermaid
flowchart LR
  AMATE(("AMATE"))
  subgraph 相手
    X_01["Anthropic"]
    X_02["OpenAI"]
    X_03["OpenRouter"]
    X_04["モデルの関所（gateway）"]
    X_05["独自のモデル提供元"]
    X_06["Google"]
    X_07["Microsoft"]
    X_08["Slack"]
    X_09["GitHub"]
    X_10["Notion"]
    X_11["Linear"]
    X_12["Dropbox"]
    X_13["X"]
    X_14["Zoom"]
    X_15["Composio"]
    X_16["MCP サーバ"]
    X_17["Stripe"]
    X_18["汎用の webhook の送り手（HMAC）"]
    X_19["外の IdP（OIDC・自社製）"]
    X_20["Resend"]
    X_21["SMTP"]
    X_22["鍵束に登録したサービス"]
    X_23["相手先の会話（partner chat）"]
    X_24["組織を用意する相手（workspace provisioner）"]
  end
  subgraph 基盤
    B_01["Postgres"]
    B_02["S3"]
    B_03["AWS Secrets Manager"]
    B_04["AWS（STS・ECS・microVM・CLI）"]
    B_05["Docker（手元）"]
    B_06["Fly（Sprites・Machines）"]
    B_07["smolmachines"]
    B_08["e2b"]
    B_09["Modal"]
    B_10["agent37"]
    B_11["superserve"]
    B_12["DigitalOcean（managed agents）"]
    B_13["Porter"]
    B_14["Render"]
    B_15["Sentry"]
    B_17["SOCKS の中継（公開アプリへの道）"]
    B_18["配備の利用の計測の送り先"]
  end
  AMATE --> X_01
  AMATE --> X_02
  AMATE --> X_03
  AMATE --> X_04
  AMATE --> X_05
  AMATE --> X_06
  AMATE --> X_07
  AMATE <--> X_08
  AMATE <--> X_09
  AMATE --> X_10
  AMATE <--> X_11
  AMATE --> X_12
  AMATE --> X_13
  AMATE --> X_14
  AMATE --> X_15
  AMATE --> X_16
  X_17 --> AMATE
  X_18 --> AMATE
  AMATE --> X_19
  AMATE --> X_20
  AMATE --> X_21
  AMATE --> X_22
  AMATE <--> X_23
  AMATE --> X_24
  AMATE --> B_01
  AMATE --> B_02
  AMATE --> B_03
  AMATE --> B_04
  AMATE --> B_05
  AMATE --> B_06
  AMATE --> B_07
  AMATE --> B_08
  AMATE --> B_09
  AMATE --> B_10
  AMATE --> B_11
  AMATE --> B_12
  AMATE --> B_13
  AMATE --> B_14
  AMATE --> B_15
  AMATE --> B_17
  AMATE --> B_18
```

- X-01 Anthropic（外部の相手・出る）
- X-02 OpenAI（外部の相手・出る）
- X-03 OpenRouter（外部の相手・出る）
- X-04 モデルの関所（gateway）（外部の相手・出る）
- X-05 独自のモデル提供元（外部の相手・出る）
- X-06 Google（外部の相手・出る）
- X-07 Microsoft（外部の相手・出る）
- X-08 Slack（外部の相手・両方）
- X-09 GitHub（外部の相手・両方）
- X-10 Notion（外部の相手・出る）
- X-11 Linear（外部の相手・両方）
- X-12 Dropbox（外部の相手・出る）
- X-13 X（外部の相手・出る）
- X-14 Zoom（外部の相手・出る）
- X-15 Composio（外部の相手・出る）
- X-16 MCP サーバ（外部の相手・出る）
- X-17 Stripe（外部の相手・受ける）
- X-18 汎用の webhook の送り手（HMAC）（外部の相手・受ける）
- X-19 外の IdP（OIDC・自社製）（外部の相手・出る）
- X-20 Resend（外部の相手・出る）
- X-21 SMTP（外部の相手・出る）
- X-22 鍵束に登録したサービス（外部の相手・出る）
- X-23 相手先の会話（partner chat）（外部の相手・両方）
- X-24 組織を用意する相手（workspace provisioner）（外部の相手・出る）
- B-01 Postgres（基盤・出る）
- B-02 S3（基盤・出る）
- B-03 AWS Secrets Manager（基盤・出る）
- B-04 AWS（STS・ECS・microVM・CLI）（基盤・出る）
- B-05 Docker（手元）（基盤・出る）
- B-06 Fly（Sprites・Machines）（基盤・出る）
- B-07 smolmachines（基盤・出る）
- B-08 e2b（基盤・出る）
- B-09 Modal（基盤・出る）
- B-10 agent37（基盤・出る）
- B-11 superserve（基盤・出る）
- B-12 DigitalOcean（managed agents）（基盤・出る）
- B-13 Porter（基盤・出る）
- B-14 Render（基盤・出る）
- B-15 Sentry（基盤・出る）
- B-17 SOCKS の中継（公開アプリへの道）（基盤・出る）
- B-18 配備の利用の計測の送り先（基盤・出る）
