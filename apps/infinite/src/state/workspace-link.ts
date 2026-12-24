/**
 * THE OVERBLAST WORKSPACE THIS AGENT IS LINKED TO — the second of §OB1's two consents, as state.
 *
 * A linked agent answers the visitors of its website on a WORKSPACE's credits, from that workspace's
 * persona, business knowledge and inbox. Two people have to want that, and they say so in a fixed
 * order: the workspace's owner offers the link from the console's websites page, and the agent's owner
 * accepts it HERE, because accepting takes the link key and the link key lives in exactly one browser.
 *
 * ── WHY THIS IS NOT IN `state/registry.ts` ─────────────────────────────────────────────────────
 *
 * The same reason `state/sites.ts` is not: that module owns this browser's identity — its ref, its
 * key, its claim, its inbox — and a link is not an identity. It is a relationship with somebody else's
 * workspace, it changes without this browser doing anything (a workspace owner can revoke it), and its
 * whole lifetime is one section of one panel. What it takes from `registry.ts` is the signed client,
 * through `registryClient()`, exactly as the sites store does.
 *
 * ── ONE VALUE, AND NO TEXT BOX ─────────────────────────────────────────────────────────────────
 *
 * Everything the panel draws comes out of `workspaceLink` (`registry/overblast-link.ts` has the six
 * states). There is deliberately nothing here that takes a workspace id from a person: the field that
 * used to do that wrote a cid nobody had consented to, and the deployed worker now answers
 * `409 link_needs_workspace` to it.
 *
 * ── THE CLOCK IS LOCAL, AND IT COSTS NOTHING ───────────────────────────────────────────────────
 *
 * An offer expires 30 minutes after it was made, and it expires by itself: no call is made and nothing
 * arrives. So the countdown is a tick over a number this browser already has, never a poll — the
 * worker is asked again only when the person presses something.
 */
import { computed, ref } from "vue";
import {
  linkFrom,
  minutesToAccept,
  offerPageUrl,
  withClock,
  type WorkspaceLink,
} from "../registry/overblast-link.js";
import { registryClient } from "./registry.js";

/** How often the "N minutes left" line is recomputed while an offer is on screen. */
export const OFFER_TICK_MS = 15_000;

const linkValue = ref<WorkspaceLink>({ state: "unknown" });
const busy = ref(false);
const clock = ref(Date.now());

let ticker: ReturnType<typeof setInterval> | null = null;

/** The state the owner panel renders, with the clock applied — an offer runs out on its own. */
export const workspaceLink = computed<WorkspaceLink>(() => withClock(linkValue.value, clock.value));

/** Whole minutes left to accept the pending offer, or null when nothing is pending. */
export const workspaceLinkMinutes = computed<number | null>(() => {
  const link = workspaceLink.value;
  return link.state === "offered" ? minutesToAccept(link.expiresAt, clock.value) : null;
});

/** True while one of the three calls is in flight. The panel's buttons read it; so does `accept`. */
export const workspaceLinkBusy = computed(() => busy.value);

/**
 * Where the offer is made — the console's websites page, with this agent's id filled in and a way
 * back. Null while nothing is claimed or this build has no console origin, and the panel then says so
 * rather than drawing a link to nowhere.
 */
export const workspaceOfferUrl = computed<string | null>(() => {
  const api = registryClient();
  if (!api) return null;
  const here = typeof location === "undefined" ? "" : location.href;
  return offerPageUrl(api.appId, here);
});

function tick(): void {
  clock.value = Date.now();
  const pending = linkValue.value.state === "offered";
  if (pending && !ticker) {
    ticker = setInterval(() => {
      clock.value = Date.now();
    }, OFFER_TICK_MS);
    // A countdown must never be the reason a node process, or a test run, stays alive.
    (ticker as { unref?: () => void }).unref?.();
  } else if (!pending && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

/**
 * Every refusal becomes a state rather than a thrown error, for `state/registry.ts`'s reason: the
 * person's next move is different for each code. `410 link_expired` is the one refusal with a state of
 * its own, because "that offer ran out" is a sentence with a next step in it — ask for another one.
 */
function refused(code: string, message: string): WorkspaceLink {
  if (code === "link_expired") return { state: "expired", workspaceName: null };
  // The agent moved to a workspace (here, or from another browser holding the same key): every owner
  // route now answers this. It is a state with a sentence, not a failure.
  if (code === "workspace_owned") return { state: "moved", workspaceName: null };
  return { state: "refused", code, message };
}

/** Ask the worker what is offered or linked. Called when the owner panel opens, and after every write. */
export async function refreshWorkspaceLink(): Promise<void> {
  const api = registryClient();
  if (!api) {
    linkValue.value = { state: "unknown" };
    tick();
    return;
  }
  const result = await api.getOverblast();
  linkValue.value = result.ok ? linkFrom(result.value, Date.now()) : refused(result.code, result.message);
  clock.value = Date.now();
  tick();
}

/**
 * Accept the offer that is pending, by ITS id — never by an id read off a URL.
 *
 * ONCE, AND ONLY FROM THE PENDING STATE. The linkId comes out of the state the worker answered, so a
 * second press after a successful accept has nothing to send (the state is `linked` by then) and a
 * press while the first is in flight is refused by `busy`. The worker is idempotent on a retry of the
 * SAME id, which covers a dropped response; what neither side would forgive is two different offers
 * accepted because a button was pressed twice.
 */
export async function acceptWorkspaceOffer(): Promise<boolean> {
  const api = registryClient();
  const link = workspaceLink.value;
  if (!api || busy.value || link.state !== "offered") return false;
  busy.value = true;
  try {
    const result = await api.acceptOverblast(link.linkId);
    if (!result.ok) {
      const next = refused(result.code, result.message);
      // The workspace's name survives its offer running out: "that one expired" names which one.
      linkValue.value = next.state === "expired" ? { state: "expired", workspaceName: link.workspaceName } : next;
      tick();
      return false;
    }
    linkValue.value = {
      state: "linked",
      workspaceName: result.value.workspaceName ?? link.workspaceName,
      since: result.value.acceptedAt,
    };
    tick();
    return true;
  } finally {
    busy.value = false;
  }
}

/**
 * Decline a pending offer, or unlink an active workspace. One door for both (`DELETE
 * /infinite/apps/:id/overblast`, 204): the worker revokes whatever this agent has, and from the next
 * call no workspace answers for it. A second press is the worker's 404 `no_link`, which is how a panel
 * learns its state was stale — so the answer is refreshed either way.
 */
export async function withdrawWorkspaceLink(): Promise<boolean> {
  const api = registryClient();
  if (!api || busy.value) return false;
  busy.value = true;
  try {
    const result = await api.unlinkOverblast();
    if (!result.ok) {
      linkValue.value = refused(result.code, result.message);
      tick();
      return false;
    }
    linkValue.value = { state: "none" };
    tick();
    return true;
  } finally {
    busy.value = false;
  }
}

/**
 * "MOVE THIS AGENT TO MY WORKSPACE" (website chat phase 2): one act, two proofs. This browser signs the
 * request with the agent's link key (the agent is mine) and sends the signed-in person's internal JWT
 * (the workspace is mine); the worker makes the app the workspace's website chat with its id, ref and
 * addresses unchanged, so the snippet on the site stays. It replaces offer → come back → accept within
 * 30 minutes for the common case where one person owns both.
 *
 * `deps` is how the caller (the owner panel) hands over the chosen workspace and a JWT minter, so this
 * store does not import the account store (which would make the two a cycle through `registry.ts`).
 */
export async function moveToWorkspace(deps: {
  computerId: string | null | undefined;
  workspaceName?: string | null;
  jwt: () => Promise<string>;
}): Promise<boolean> {
  const api = registryClient();
  const cid = deps.computerId?.trim();
  if (!api || busy.value || !cid) return false;
  busy.value = true;
  try {
    let token: string;
    try {
      token = await deps.jwt();
    } catch (err) {
      linkValue.value = { state: "refused", code: "not_signed_in", message: err instanceof Error ? err.message : "Sign in to Overblast first." };
      tick();
      return false;
    }
    const result = await api.adoptToWorkspace(cid, token);
    if (!result.ok) {
      linkValue.value = refused(result.code, result.message);
      tick();
      return false;
    }
    linkValue.value = { state: "moved", workspaceName: deps.workspaceName ?? null };
    tick();
    return true;
  } finally {
    busy.value = false;
  }
}

/** For a test, and for the day the owner panel is closed: forget the link and stop the countdown. */
export function resetWorkspaceLinkState(): void {
  linkValue.value = { state: "unknown" };
  busy.value = false;
  clock.value = Date.now();
  if (ticker) clearInterval(ticker);
  ticker = null;
}
