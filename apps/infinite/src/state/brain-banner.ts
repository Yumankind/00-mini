/**
 * ── WHERE THE TIER COMES FROM ──────────────────────────────────────────────────────────────────
 *
 * `chip` in `state/model-choice.ts`, which is the brain that would answer the NEXT message and not
 * the row in the settings document. That difference is the whole point: on `auto` the settings say
 * `auto` and the composer says Sponsored, and it is the sponsored pool the person is actually being
 * capped by. When nothing at all can answer, the chip has no brain, the tier is `unknown`, and this
 * shows nothing: the composer is already saying something much more useful in that state.
 *
 * ── WHERE "IS THE WORKSPACE PAYING" COMES FROM (2026-09-24) ─────────────────────────────────
 *
 * The entitlement of the workspace this browser works in (`activatePlan`, read by
 * `state/activate-brain.ts::refreshWallet` from `GET …/compute-usage` with the signed-in session),
 * through `lib/brain-banner.ts::entitlementPaid`. That read is made at boot, after a sign-in, after
 * the vault opens, when the workspace changes, after an answer and on the workspace stream's
 * refresh, so this follows all of them with no read of its own.
 *
 */
import { computed, ref } from "vue";
import {
  bannerToShow,
  brainTier,
  entitlementPaid,
  type BannerDismissal,
  type BannerKind,
  type BrainTier,
} from "../lib/brain-banner.js";
import { plansPageUrl } from "../registry/overblast-link.js";
import { activatePlan, activateWorkspaceId } from "./activate-brain.js";
import { chip } from "./model-choice.js";

/**
 * The same `00.infinite.*` corner of localStorage the install nag and the theme use
 * (`state/install.ts`), and localStorage rather than the settings KV for the reason `state/layout.ts`
 * gives: this is a preference of THIS browser about interruptions, and it must never travel with the
 * agent to another device that has not been nagged yet.
 */
const BRAIN_KEY = "00.infinite.brainBannerDismissed";
const WORKSPACE_KEY = "00.infinite.workspaceBannerDismissed";

const brainDismissed = ref<BannerDismissal | null>(null);
const workspaceDismissed = ref<BannerDismissal | null>(null);
/**
 * The moment this browser last asked the question. It is a ref rather than a `Date.now()` inside the
 * computed because a computed with a hidden clock in it is a value that changes when nothing did;
 * and it is re-stamped on a dismissal as well as on the load, because "not now" is pressed AFTER the
 * page opened and a window measured from the older moment would read the new stamp as being from the
 * future (`bannerDue` calls that due, correctly, which would leave the line on screen).
 */
const clock = ref(0);

function remember(key: string, at: number): void {
  try {
    localStorage.setItem(key, String(at));
  } catch {
    /* a browser that will not remember a dismissal still shows the app, and nags again tomorrow */
  }
}

function recall(key: string): BannerDismissal | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const at = Number(raw);
    return Number.isFinite(at) ? { at } : null;
  } catch {
    return null;
  }
}

/**
 * Read both stamps. Called from `App.vue`'s mount, the way `startInstallWatch` is: nothing in this
 * module touches `localStorage` at import time, so it loads in a node test.
 */
export function loadBannerDismissals(now: number = Date.now()): void {
  brainDismissed.value = recall(BRAIN_KEY);
  workspaceDismissed.value = recall(WORKSPACE_KEY);
  clock.value = now;
}

/** Which class of brain answers the next message. */
export const currentBrainTier = computed<BrainTier>(() => brainTier(chip.value.brain?.peer ?? null));

/**
 * `true`, `false`, or null for "this browser has not been told" — about the workspace whose
 * entitlement was read last, which `state/activate-brain.ts` clears the moment the workspace changes.
 */
export const workspacePaid = computed<boolean | null>(() => entitlementPaid(activatePlan.value));

/**
 * Where Upgrade goes, or null on a build with no console origin.
 *
 * WITH THE CONNECTED WORKSPACE ON IT. The banner is about the workspace whose
 * credits are answering, so the page it opens has to be about that one and not about whichever the
 * console had selected last; `consoleUrl` puts the id on, and a browser connected to nothing sends
 * no parameter at all.
 */
export const plansUrl = computed<string | null>(() => plansPageUrl(activateWorkspaceId.value));

/** The one answer the component renders from: `"brain"`, `"workspace"` or nothing. */
export const brainBanner = computed<BannerKind | null>(() =>
  bannerToShow({
    tier: currentBrainTier.value,
    paid: workspacePaid.value,
    canUpgrade: plansUrl.value !== null,
    dismissed: { brain: brainDismissed.value, workspace: workspaceDismissed.value },
    now: clock.value || Date.now(),
  }),
);

/** "Not now", for 72 hours, for this banner only. */
export function dismissBanner(kind: BannerKind, now: number = Date.now()): void {
  const stamp = { at: now };
  clock.value = now;
  if (kind === "brain") {
    brainDismissed.value = stamp;
    remember(BRAIN_KEY, now);
    return;
  }
  workspaceDismissed.value = stamp;
  remember(WORKSPACE_KEY, now);
}

/** Test seam: the module as a browser that has never been nagged. */
export function resetBrainBanner(): void {
  brainDismissed.value = null;
  workspaceDismissed.value = null;
  clock.value = 0;
}
