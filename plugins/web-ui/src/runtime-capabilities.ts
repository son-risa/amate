import { t } from "./i18n.ts";
import type { Api, Model } from "@earendil-works/pi-ai";

export type EffortLevel = "low" | "medium" | "high" | "xhigh" | "max" | "ultracode" | "auto" | "adaptive" | "default";

export const EFFORT_LEVELS: Array<{ value: EffortLevel; label: string }> = [
  { value: "auto", label: "Default" },
  { value: "adaptive", label: "Auto" },
  { value: "default", label: "Provider default" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
  { value: "max", label: "Max" },
  { value: "ultracode", label: "Ultracode" },
];

const EFFORT_LABELS: Record<EffortLevel, () => string> = {
  auto: () => t("Default"),
  adaptive: () => t("Auto"),
  default: () => t("Provider default"),
  low: () => t("Low"),
  medium: () => t("Medium"),
  high: () => t("High"),
  xhigh: () => t("Extra high"),
  max: () => t("Max"),
  ultracode: () => "Ultracode",
};

export function effortLabel(level: EffortLevel): string {
  return EFFORT_LABELS[level]?.() ?? level;
}

export function defaultEffortForModel(model: Model<Api> | undefined): EffortLevel {
  const provider = String(model?.provider ?? model?.api ?? "").toLowerCase();
  return provider.includes("anthropic") ? "low" : "auto";
}
