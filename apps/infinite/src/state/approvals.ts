/**
 * WHY A QUEUE AND NOT A CALLBACK. `AgentRuntimeOptions.askPermission` returns a promise, and the loop
 * WAITS on it: whatever this resolves with is what happens next, so the modal is not a notification,
 * it is the decision. A queue is what makes that safe when a turn asks twice before the person has
 * answered once — the second request waits behind the first instead of replacing the dialog under
 * their finger. Cancelling the whole queue (the tab closing, `abort()`) must resolve every waiter,
 * or the loop hangs forever holding a lock nobody can see.
 */
import { computed, ref } from "vue";
import type { PermissionDecision, PermissionTier } from "@00/agent-runtime";

export interface PendingApproval {
  id: number;
  name: string;
  tier: PermissionTier;
  args: Record<string, unknown>;
  /**
   * ONE ACT, ASKED ABOUT ONCE (2026-09-18, the comms tools).
   *
   * The modal's third button is "Always allow", remembered per TOOL NAME: right for `write`, where
   * the person is agreeing that this agent may write files at all, and wrong for a message going to
   * a named human being on a named channel. There is no such thing as always sending, so a request
   * that sets this draws no such button: Cancel, or allow this one. `askOnce` below is how a caller
   * asks, and it hands back a plain yes or no rather than a decision with a memory in it.
   */
  once?: boolean;
  /**
   * THIS SPENDS THE WORKSPACE'S AI CREDITS (2026-09-24, `image_generate` / `video_generate`). The
   * modal leads with that sentence and shows the model, its published price, the prompt and where the
   * file lands, instead of a JSON dump under "Your agent wants to make a change". Always `once` too:
   * there is no such thing as always spending.
   */
  credits?: boolean;
  resolve(decision: PermissionDecision): void;
}

const queue = ref<PendingApproval[]>([]);
let nextId = 1;

export const pending = computed(() => queue.value);
export const current = computed<PendingApproval | null>(() => queue.value[0] ?? null);
export const waiting = computed(() => queue.value.length);

/** Handed straight to `createOwnedAgent`; the returned promise is what the loop blocks on. */
export function askPermission(req: {
  name: string;
  tier: PermissionTier;
  args: Record<string, unknown>;
}): Promise<PermissionDecision> {
  return new Promise<PermissionDecision>((resolve) => {
    queue.value = [...queue.value, { id: nextId++, ...req, resolve }];
  });
}

/**
 * ASK ABOUT ONE ACT, AND TAKE A YES OR A NO.
 *
 * The same queue, so a send proposed while the loop is already waiting on a `write` lines up behind
 * it instead of replacing the dialog under the person's finger, and so `refuseAll` answers it too
 * when the tab goes away. What is different is what the caller gets: a boolean. A tool holding its
 * own confirmation (`packages/agent-runtime/src/tools-comms.ts`) has nothing to do with "remember
 * this" - the next message is a different message to a different person.
 *
 * `args` is what the person READS, so it is written for them and not for the model: the channel, who
 * it goes to, and the exact text that would be sent.
 */
export function askOnce(req: { name: string; args: Record<string, unknown>; credits?: boolean }): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    queue.value = [
      ...queue.value,
      { id: nextId++, tier: "high-risk", once: true, ...req, resolve: (decision) => resolve(decision.allowed) },
    ];
  });
}

/** The modal's three buttons: Cancel, Allow once, Always allow. */
export function answer(id: number, decision: PermissionDecision): void {
  const item = queue.value.find((a) => a.id === id);
  if (!item) return;
  queue.value = queue.value.filter((a) => a.id !== id);
  item.resolve(decision);
}

export function allowOnce(id: number): void {
  answer(id, { allowed: true });
}

export function allowAlways(id: number): void {
  answer(id, { allowed: true, remember: "always" });
}

export function refuse(id: number): void {
  answer(id, { allowed: false });
}

/** Every waiter gets an answer, or the loop never returns. */
export function refuseAll(): void {
  const items = queue.value;
  queue.value = [];
  for (const item of items) item.resolve({ allowed: false });
}

/** Test seam: the queue is module state, and a suite must be able to start from empty. */
export function resetApprovals(): void {
  queue.value = [];
  nextId = 1;
}
