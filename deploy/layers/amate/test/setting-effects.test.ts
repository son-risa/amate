import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../../../src/config.ts";

const SET = 7001;
const PORTER_URL = "https://dashboard.porter.run/api/v2/alpha/projects/41/clusters/42";
const SANDBOX_PROVIDERS = [
  "awsSandbox",
  "localSandbox",
  "spritesSandbox",
  "smolmachinesSandbox",
  "agent37Sandbox",
  "superserveSandbox",
  "porterSandbox",
  "renderSandbox",
  "e2bSandbox",
  "managedAgentsSandbox",
  "modalSandbox",
];
const withEnv = (env: Record<string, string>) =>
  loadConfig(env) as unknown as Record<string, Record<string, unknown> | undefined>;

test("with each numeric setting set in the env, the config uses that number: 31 core settings with seconds and hours converted to ms, 31 sandbox and 9 deploy provider settings, SANDBOX_TIMEOUT_SEC on all 11 sandbox providers, the two Porter ids forming the sandbox and deploy API URLs, and the AWS deploy snapshot interval floored at one minute", () => {
  const coreRows = [
    ["APPROVAL_SUMMARY_TIMEOUT_MS", "approvalSummaryTimeoutMs", 1],
    ["BACKGROUND_JOB_TTL_MAX_SEC", "backgroundJobTtlMaxMs", 1_000],
    ["BACKGROUND_JOB_TTL_SEC", "backgroundJobTtlMs", 1_000],
    ["BUDGET_USD_PER_WINDOW", "budgetUsdPerWindow", 1],
    ["BUDGET_WINDOW_MS", "budgetWindowMs", 1],
    ["CRON_FIRE_CONCURRENCY", "cronFireConcurrency", 1],
    ["DEEP_IDLE_MACHINE_MS", "deepIdleMachineMs", 1],
    ["DEPLOY_DIAL_TIMEOUT_MS", "deployDialTimeoutMs", 1],
    ["DEPLOY_IDLE_TTL_MS", "deployIdleTtlMs", 1],
    ["DEV_IDLE_MACHINE_MS", "devIdleMachineMs", 1],
    ["EXEC_TIMEOUT_DEFAULT_SEC", "execTimeoutDefaultMs", 1_000],
    ["EXEC_TIMEOUT_MAX_SEC", "execTimeoutMaxMs", 1_000],
    ["HEARTBEAT_INTERVAL_MS", "heartbeatIntervalMs", 1],
    ["LEASE_TTL_MS", "leaseTtlMs", 1],
    ["MAX_ATTEMPTS", "maxAttempts", 1],
    ["MAX_CLAIMS", "maxClaims", 1],
    ["MEMORY_CAPTURE_MAX_TURNS", "memoryCaptureMaxTurns", 1],
    ["MEMORY_CAPTURE_QUIET_MS", "memoryCaptureQuietMs", 1],
    ["MONITOR_HEARTBEAT_SEC", "monitorHeartbeatMs", 1_000],
    ["MONITOR_POLL_MS", "monitorPollMs", 1],
    ["ORG_BUDGET_USD_PER_WINDOW", "orgBudgetUsdPerWindow", 1],
    ["PROCESS_REAPER_INTERVAL_MS", "processReaperIntervalMs", 1],
    ["PUBLIC_PORT", "publicPort", 1],
    ["REAPER_INTERVAL_MS", "reaperIntervalMs", 1],
    ["RUN_MAX_AGE_MS", "runMaxAgeMs", 1],
    ["SANDBOX_CAPABILITY_TTL_HOURS", "sandboxCapabilityTtlMs", 3_600_000],
    ["SECURITY_SCREEN_TIMEOUT_MS", "securityScreenTimeoutMs", 1],
    ["SHUTDOWN_DRAIN_MS", "shutdownDrainMs", 1],
    ["SKILL_SYNC_POLL_MS", "skillSyncPollMs", 1],
    ["TURN_WALL_CLOCK_SEC", "turnWallClockMs", 1_000],
    ["WORKERS", "workers", 1],
  ] as const;
  const providerRows = [
    ["AGENT37_CPUS", "agent37Sandbox", "cpus"],
    ["AGENT37_DISK_GB", "agent37Sandbox", "diskGb"],
    ["AWS_SANDBOX_AGENT_PORT", "awsSandbox", "agentPort"],
    ["AWS_SANDBOX_CPUS", "awsSandbox", "cpus"],
    ["AWS_SANDBOX_DISK_GB", "awsSandbox", "diskGb"],
    ["AWS_SANDBOX_MAX_DURATION_SEC", "awsSandbox", "maximumDurationInSeconds"],
    ["AWS_SANDBOX_MAX_IDLE_SEC", "awsSandbox", "maxIdleDurationSeconds"],
    ["AWS_SANDBOX_ROTATE_AFTER_SEC", "awsSandbox", "rotateAfterSeconds"],
    ["AWS_SANDBOX_SNAPSHOT_INTERVAL_MS", "awsSandbox", "snapshotIntervalMs"],
    ["AWS_SANDBOX_SUSPENDED_SEC", "awsSandbox", "suspendedDurationSeconds"],
    ["DO_AGENTS_IDLE_TIMEOUT_SEC", "managedAgentsSandbox", "idleTimeoutSec"],
    ["DO_AGENTS_SNAPSHOT_INTERVAL_SEC", "managedAgentsSandbox", "snapshotIntervalSec"],
    ["E2B_MAX_LIFETIME_SEC", "e2bSandbox", "maxLifetimeSec"],
    ["E2B_NATIVE_SNAPSHOT_INTERVAL_SEC", "e2bSandbox", "nativeSnapshotIntervalSec"],
    ["E2B_SANDBOX_TTL_SEC", "e2bSandbox", "sandboxTtlSec"],
    ["E2B_SNAPSHOT_INTERVAL_SEC", "e2bSandbox", "snapshotIntervalSec"],
    ["LOCAL_SANDBOX_CPUS", "localSandbox", "cpus"],
    ["MODAL_CPUS", "modalSandbox", "cpus"],
    ["MODAL_NATIVE_SNAPSHOT_INTERVAL_SEC", "modalSandbox", "nativeSnapshotIntervalSec"],
    ["MODAL_REAP_IDLE_SEC", "modalSandbox", "reapIdleSec"],
    ["MODAL_ROTATE_AFTER_SEC", "modalSandbox", "rotateAfterSec"],
    ["MODAL_SANDBOX_TIMEOUT_SEC", "modalSandbox", "sandboxTimeoutSec"],
    ["MODAL_SNAPSHOT_RETENTION_SEC", "modalSandbox", "snapshotRetentionSec"],
    ["PORTER_SANDBOX_TTL_SEC", "porterSandbox", "ttlSec"],
    ["SMOLMACHINES_AUTOSTOP_SEC", "smolmachinesSandbox", "autoStopSec"],
    ["SMOLMACHINES_CPUS", "smolmachinesSandbox", "cpus"],
    ["SMOLMACHINES_DISK_GB", "smolmachinesSandbox", "diskGb"],
    ["SMOLMACHINES_SNAPSHOT_INTERVAL_SEC", "smolmachinesSandbox", "snapshotIntervalSec"],
    ["SUPERSERVE_CONFIG_GENERATION", "superserveSandbox", "configGeneration"],
    ["SUPERSERVE_IDLE_PAUSE_SEC", "superserveSandbox", "idlePauseSec"],
    ["SUPERSERVE_RETENTION_SEC", "superserveSandbox", "retentionSec"],
    ["AWS_DEPLOY_AGENT_PORT", "awsDeploy", "agentPort"],
    ["AWS_DEPLOY_APP_PORT", "awsDeploy", "appPort"],
    ["AWS_DEPLOY_MAX_DURATION_SEC", "awsDeploy", "maximumDurationInSeconds"],
    ["AWS_DEPLOY_MAX_IDLE_SEC", "awsDeploy", "maxIdleDurationSeconds"],
    ["AWS_DEPLOY_ROTATE_AFTER_SEC", "awsDeploy", "rotateAfterSeconds"],
    ["AWS_DEPLOY_SUSPENDED_SEC", "awsDeploy", "suspendedDurationSeconds"],
    ["AWS_DEPLOY_TOKEN_TTL_MIN", "awsDeploy", "tokenTtlMinutes"],
    ["FLY_DEPLOY_DATA_VOLUME_SIZE_GB", "flyDeploy", "dataVolumeSizeGb"],
    ["PORTER_DEPLOY_TTL_SEC", "porterDeploy", "ttlSec"],
  ] as const;
  const timeout = withEnv({ SANDBOX_TIMEOUT_SEC: String(SET) });
  const porter = withEnv({ PORTER_DEPLOY_PROJECT_ID: "41", PORTER_DEPLOY_CLUSTER_ID: "42" });
  const snapshotMs = (value: string) =>
    withEnv({ AWS_DEPLOY_SNAPSHOT_INTERVAL_MS: value }).awsDeploy?.snapshotIntervalMs;
  assert.deepEqual(
    {
      ...Object.fromEntries(coreRows.map(([env, key]) => [env, withEnv({ [env]: String(SET) })[key]])),
      ...Object.fromEntries(
        providerRows.map(([env, section, key]) => [env, withEnv({ [env]: String(SET) })[section]?.[key]]),
      ),
      SANDBOX_TIMEOUT_SEC: Object.fromEntries(
        SANDBOX_PROVIDERS.map((section) => [section, timeout[section]?.defaultTimeoutSec]),
      ),
      PORTER_DEPLOY_IDS: [porter.porterSandbox?.baseUrl, porter.porterDeploy?.baseUrl],
      AWS_DEPLOY_SNAPSHOT_INTERVAL_MS: [snapshotMs("90000"), snapshotMs(String(SET))],
    },
    {
      ...Object.fromEntries(coreRows.map(([env, , factor]) => [env, SET * factor])),
      ...Object.fromEntries(providerRows.map(([env]) => [env, SET])),
      SANDBOX_TIMEOUT_SEC: Object.fromEntries(SANDBOX_PROVIDERS.map((section) => [section, SET])),
      PORTER_DEPLOY_IDS: [PORTER_URL, PORTER_URL],
      AWS_DEPLOY_SNAPSHOT_INTERVAL_MS: [90_000, 60_000],
    },
  );
});
