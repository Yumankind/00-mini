
export type StepId = "shell" | "workspace" | "runtime" | "local-ai";
export type StepState = "pending" | "active" | "done" | "failed";

export interface BootStep {
  id: StepId;
  label: string;
  state: StepState;
  /** The tail after the `·`: a readiness phrase, a reason, or nothing. */
  detail?: string;
}

/** `local-ai` is last on purpose: the shell is usable before it, and often without it. */
export const BOOT_STEP_LABELS: Record<StepId, string> = {
  shell: "Shell",
  workspace: "Workspace",
  runtime: "Runtime",
  "local-ai": "Local AI",
};

export const BOOT_STEP_ORDER: StepId[] = ["shell", "workspace", "runtime", "local-ai"];

export function initialBootSteps(): BootStep[] {
  return BOOT_STEP_ORDER.map((id) => ({ id, label: BOOT_STEP_LABELS[id], state: "pending" as StepState }));
}

export function setStep(steps: BootStep[], id: StepId, state: StepState, detail?: string): BootStep[] {
  return steps.map((s) => (s.id === id ? { ...s, state, detail } : s));
}

export function stepLine(step: BootStep): string {
  return step.detail ? `${step.label} · ${step.detail}` : step.label;
}

/** 0..1 over the four steps; a failed step counts as finished, because it will not finish later. */
export function bootProgress(steps: BootStep[]): number {
  if (steps.length === 0) return 1;
  const settled = steps.filter((s) => s.state === "done" || s.state === "failed").length;
  return settled / steps.length;
}

export function shellReady(steps: BootStep[]): boolean {
  const blocking: StepId[] = ["shell", "workspace", "runtime"];
  return blocking.every((id) => {
    const s = steps.find((x) => x.id === id);
    return s?.state === "done";
  });
}

export function bootFailed(steps: BootStep[]): BootStep | null {
  const blocking: StepId[] = ["shell", "workspace", "runtime"];
  return steps.find((s) => s.state === "failed" && blocking.includes(s.id)) ?? null;
}
