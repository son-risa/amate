#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { dirname } from "node:path";
import process from "node:process";

const SEVERITIES = new Set(["moderate", "high", "critical"]);

type Advisory = { name: string; severity: string; range: string; url: string };
type Report = {
  message?: string;
  error?: { summary?: string; detail?: string };
  vulnerabilities?: Record<string, { via: Array<string | Advisory>; fixAvailable?: unknown }>;
};

const ACCEPTED_ADVISORIES: Record<string, string[]> = {
  "plugins/web-ui": ["GHSA-mrhx-c7xc-m3w5"],
};

export function unacceptedAdvisories(report: Report, accepted: string[] = []): string[] {
  if (report.error)
    throw new Error(
      [report.message, report.error.summary, report.error.detail].filter(Boolean).join(" ") ||
        JSON.stringify(report.error),
    );
  const { vulnerabilities } = report;
  if (typeof vulnerabilities !== "object" || vulnerabilities === null || Array.isArray(vulnerabilities))
    throw new Error(`npm audit returned no vulnerabilities list: ${JSON.stringify(report)}`);
  const found = new Map<string, string>();
  for (const vulnerability of Object.values(vulnerabilities)) {
    for (const via of vulnerability.via) {
      if (typeof via === "string") continue;
      const id = via.url.split("/").at(-1) ?? via.url;
      if (accepted.includes(id)) {
        if (vulnerability.fixAvailable !== false)
          found.set(id, `${id} is accepted but now has a fix; upgrade and drop it from ACCEPTED_ADVISORIES`);
      } else if (SEVERITIES.has(via.severity)) found.set(id, `${via.name} ${via.range} ${via.severity} ${via.url}`);
    }
  }
  return [...found.values()];
}

function auditedDirectories() {
  const directories = execFileSync("git", ["ls-files", "*package-lock.json"], { encoding: "utf8" })
    .split("\n")
    .filter((path) => path && path !== "package-lock.json")
    .map((path) => dirname(path));
  if (directories.length === 0) throw new Error("no tracked lockfile besides the root one to audit");
  return directories;
}

function main() {
  let failed = false;
  for (const directory of auditedDirectories()) {
    const result = spawnSync("npm", ["audit", "--omit=dev", "--package-lock-only", "--json"], {
      cwd: directory,
      encoding: "utf8",
      maxBuffer: Infinity,
    });
    const outcome = () =>
      `status ${result.status}, signal ${result.signal}, stderr: ${result.stderr ?? ""}, stdout: ${result.stdout ?? ""}`;
    if (result.error || !result.stdout)
      throw new Error(`${directory}: npm audit gave no report: ${result.error?.message ?? ""} ${outcome()}`, {
        cause: result.error,
      });
    let findings: string[];
    try {
      findings = unacceptedAdvisories(JSON.parse(result.stdout) as Report, ACCEPTED_ADVISORIES[directory]);
    } catch (error) {
      throw new Error(`${directory}: ${error instanceof Error ? error.message : String(error)} ${outcome()}`, {
        cause: error,
      });
    }
    for (const finding of findings) console.error(`${directory}: ${finding}`);
    failed ||= findings.length > 0;
  }
  if (failed) process.exit(1);
}

if (import.meta.main) main();
