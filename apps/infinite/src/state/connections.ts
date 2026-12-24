/**
 * WHY READINESS IS POLLED AND NOT CACHED. `readiness()` is the contract's only honest answer to "can
 * this brain answer right now", and it changes without telling anyone: a download finishes, a token
 * expires, the network drops. Re-asking on an interval while the pane is open is cheap (the contract
 * says it is, and for the local provider it is a WebGPU probe), and it is what makes the boot line and
 * the card agree.
 */
import { computed, ref, shallowRef } from "vue";
import type { ByokVendor } from "@00/agent-models";
import { BRAIN_PEERS, byokProviderId, byokSecretName, type BrainId } from "../lib/brains.js";
import { statusLine, statusTone, type Readiness } from "../lib/readiness.js";
import { brainRowPlan, type BrainRowPlan } from "../lib/model-chip.js";
import type { BrainNeed } from "../lib/brain-need.js";
import type { ConnectionSettings, ProviderHandle } from "../runtime/bootstrap.js";
import { agent } from "./agent.js";
import { blockedReason } from "./offline.js";

const handles = shallowRef<ProviderHandle[]>([]);
const busy = ref(false);
const lastError = ref<string | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;

export const brains = computed(() => handles.value);
export const connectionsBusy = computed(() => busy.value);
export const connectionsError = computed(() => lastError.value);

/**
 * THE SETTINGS, COPIED INTO A REF rather than read through a computed — the same trap, and the same
 * fix, as `localBrain()` in `state/local-models.ts`.
 *
 * `settings()` is a method on a plain object held in a `shallowRef`, so a computed over it depends
 * on the REF and not on the answer: the ref never changes after boot, the computed caches its first
 * result forever, and choosing a brain would leave every screen ticking the old one. It is synced at
 * the one moment it can change — `refreshBrains`, which every writer here already calls.
 */
const settingsRef = ref<ConnectionSettings>({ selected: "auto" });

export const selectedBrain = computed<string>(() => settingsRef.value.selected);
export const settings = computed<ConnectionSettings>(() => settingsRef.value);

/** Re-read the bootstrap's settings. Safe before boot: it stays at the default. */
export function syncSettings(): void {
  settingsRef.value = agent.value?.settings() ?? { selected: "auto" };
}

export interface BrainCard {
  peer: (typeof BRAIN_PEERS)[number];
  handle: ProviderHandle | null;
  status: string;
  tone: ReturnType<typeof statusTone>;
  unreachable: string | null;
  selected: boolean;
  /**
   * WHAT A PRESS ON THIS ROW DOES — select it, go and set it up, or nothing at all because it cannot
   * be used here and says why (`brainRowPlan`, 2026-09-17). It is on the CARD rather than in a
   * component because the composer's picker and the Connections pane draw the same five peers, and a
   * rule that lived in one of them is a rule the other can disagree with.
   */
  plan: BrainRowPlan;
  /**
   * WHAT THIS PEER NEEDS NEXT when it is the vault or a sign-in — the button the card draws in place
   * of a line of text nobody could press. Null otherwise, and
   * null on a card offline has taken away: a sign-in page or an unlock is no help to a brain that
   * cannot be reached.
   */
  need: BrainNeed | null;
}

const UNKNOWN: Readiness = { ready: false, reason: "credential", detail: "not set up" };

export const cards = computed<BrainCard[]>(() =>
  BRAIN_PEERS.map((peer) => {
    const handle = handles.value.find((h) => h.peer === peer.id) ?? null;
    const readiness = handle?.readiness ?? UNKNOWN;
    const chosen = selectedBrain.value;
    const unreachable = peer.remote ? blockedReason(handle?.id ?? peer.id) : null;
    return {
      peer,
      handle,
      status: statusLine(handle?.id ?? peer.id, readiness),
      tone: statusTone(readiness),
      unreachable,
      selected: chosen === peer.id || chosen === handle?.id,
      plan: brainRowPlan({ readiness, hasProvider: Boolean(handle?.provider), unreachable }),
      need: unreachable || readiness.ready ? null : (handle?.need ?? null),
    };
  }),
);

/**
 * THE CARD A SCREEN ELSEWHERE ASKED FOR — the composer's picker sending somebody to a peer's setup.
 *
 * A ref rather than an event, for the reason the move pane's `receiveRequested` is one: the press is
 * in the composer, the pane that answers it is three components away and not mounted yet, and an
 * emit chain through the thread column would be four components carrying a message none of them is
 * about. `App.vue` watches it and shows Settings; `BrainCards.vue` takes it when it mounts, opens
 * that card and scrolls to it. Taken rather than merely read, so a second visit to Connections does
 * not re-open a card nobody asked about this time.
 */
const cardWanted = ref<BrainId | null>(null);
export const brainCardWanted = computed(() => cardWanted.value);

export function askForBrainCard(id: BrainId): void {
  cardWanted.value = id;
}

/** Read it and clear it. Null when nothing was asked for. */
export function takeBrainCard(): BrainId | null {
  const id = cardWanted.value;
  cardWanted.value = null;
  return id;
}

export async function refreshBrains(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  busy.value = true;
  try {
    handles.value = await owned.providers();
    syncSettings();
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}

/**
 * REBUILD THE BRAINS *AND* REPAINT THE ROWS — the call a vault that has just opened has to make.
 *
 * `handles` is this store's snapshot of `ProviderHandle[]`, and every screen's readiness — the chip's
 * tone, `brainRowPlan`, the card's status line — is read off it. It is refreshed by exactly two
 * things: `refreshBrains` (polled only while the Connections pane is mounted) and the writers below.
 * Unlocking the vault is neither. `state/vault.ts::unlock` called `agent.refreshBrains()` directly,
 * which rebuilds the RUNTIME'S providers and answers a fresh list to nobody — so the runtime started
 * answering on the newly unsealed brain while every row on screen went on printing the readiness that
 * was captured while the vault was shut, until something else happened to refresh it.
 *
 * So there is one call that does both halves, and the vault store makes it: the bootstrap rebuilds
 * its providers (which is what makes the brain answer) and the answer it gives back becomes the rows
 * (which is what makes them green). `refreshBrains` above stays as it is — it is the POLL, and it
 * deliberately only reads.
 */
export async function rebuildBrains(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  try {
    handles.value = await owned.refreshBrains();
    syncSettings();
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : String(err);
  }
}

export function startBrainPolling(everyMs = 5000): () => void {
  void refreshBrains();
  timer = setInterval(() => void refreshBrains(), everyMs);
  return () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
}

export async function chooseBrain(id: string): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  await owned.saveSettings({ ...owned.settings(), selected: id });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

// ── The three cards that ask for something ────────────────────────────────────────────────────────

export async function saveOverblast(baseUrl: string, model: string, token: string): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  if (!owned.vault.unlocked) throw new Error("Unlock your vault first — the token is only stored sealed.");
  await owned.vault.set("overblast.deviceToken", token.trim());
  await owned.saveSettings({ ...owned.settings(), overblast: { baseUrl: baseUrl.trim(), model: model.trim() } });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

export async function saveOverblastModel(model: string): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  const current = owned.settings().overblast;
  if (!current) throw new Error("This browser is not connected to a workspace.");
  const next = model.trim();
  if (!next) throw new Error("Choose a model for your workspace to run.");
  await owned.saveSettings({ ...owned.settings(), overblast: { ...current, model: next } });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

/**
 * THE OTHER HALF OF THE OVERBLAST CARD: give the brain back.
 *
 * Signing out of the ACCOUNT is `state/overblast-account.ts::signOutOverblast`, and it deliberately
 * leaves the device token alone. Disconnect is the bigger sentence and means what it says: the
 * sealed token is removed, the settings row goes with it, and a brain that was answering on it stops
 * being the chosen one. Every step is attempted even if an earlier one fails, for the reason every
 * other disconnect in this app is written that way: the person pressed it, and a half-forgotten
 * credential is the one state nobody asked for.
 *
 * The settings key is DELETED rather than set to undefined. `withLocalModel` in
 * `runtime/bootstrap.ts` carries the note about why: an `undefined` value survives a structured
 * clone into IndexedDB as a key that exists and answers nothing.
 */
export async function forgetOverblast(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  await owned.vault.remove("overblast.deviceToken").catch(() => {
    /* a shut vault or a token that was never sealed: the settings half below is what a brain runs on */
  });
  const { overblast: _dropped, ...rest } = owned.settings();
  // The peer's own name, and the provider id the handle carries: the pane and the composer both
  // select by one or the other, so both have to fall back or the app keeps pointing at a brain that
  // has no token any more.
  const provider = handles.value.find((h) => h.peer === "overblast")?.id;
  const selected = rest.selected === "overblast" || rest.selected === provider ? "auto" : rest.selected;
  await owned.saveSettings({ ...rest, selected });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

export async function saveByok(vendor: ByokVendor, key: string, baseUrl: string, model: string): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  if (!owned.vault.unlocked) throw new Error("Unlock your vault first — a key is only stored sealed.");
  await owned.vault.set(byokSecretName(vendor), key.trim());
  await owned.saveSettings({
    ...owned.settings(),
    byok: { vendor, baseUrl: baseUrl.trim() || undefined, model: model.trim() },
  });
  await chooseBrain(byokProviderId(vendor));
}

/**
 * THE PERSON BEHIND THE SPONSORED BRAIN, written into the settings.
 *
 * The TOKEN is sealed in the vault under `sponsored.personToken` by `state/sponsored.ts`; this row
 * is the flag that tells `runtime/bootstrap.ts` which of the two sponsored roads to build — the
 * person's bearer, or the older app-device signature. It carries a name and an id and nothing else:
 * a settings document is not a place a credential goes, and everything else about that person is
 * re-read from `/api/people/me` whenever the card is looked at.
 *
 * The name is DELETED rather than set to undefined when there is none, for the reason
 * `withLocalModel` in `runtime/bootstrap.ts` carries: an `undefined` value survives a structured
 * clone into IndexedDB as a key that exists and answers nothing.
 */
export async function saveSponsoredPerson(person: { id: string; name?: string }): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  const current = owned.settings();
  const name = person.name?.trim();
  const row = { ...(current.sponsored ?? {}), person: { id: person.id, ...(name ? { name } : {}) } };
  await owned.saveSettings({ ...current, sponsored: row });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

/**
 * WHICH OF THE POOL'S MODELS THE SPONSORED BRAIN WRITES WITH, chosen on a brain already signed in.
 *
 * It writes the SAME settings row the sign-in writes and deliberately does not touch the vault, for
 * `saveOverblastModel`'s reason: the token is already sealed and is not changing, so reading it back
 * out in plaintext to write it straight back in would be a credential handled for nothing — and it
 * would make changing a model impossible behind a shut vault, which is the state every fresh tab is
 * in. The id is the pool's own, taken from the list the pool published; nothing here invents one,
 * and `runtime/bootstrap.ts::pickSponsoredModel` drops a choice the pool has stopped serving.
 */
export async function saveSponsoredModel(model: string): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  const current = owned.settings();
  if (!current.sponsored?.person) throw new Error("This browser is not signed in to sponsored tokens.");
  const next = model.trim();
  if (!next) throw new Error("Choose one of the models the pool serves.");
  await owned.saveSettings({ ...current, sponsored: { ...current.sponsored, model: next } });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

/**
 * WHETHER THE LINE UNDER THE LAST ANSWER MAY TURN (2026-09-19), which is a preference and not a
 * credential.
 *
 * It is the one write in this file that asks for NO sign-in and rebuilds NO brain: nothing about a
 * provider changes when somebody stops the wheel, and a `refreshBrains` here would rebuild every
 * peer over a decision about a line of small print. It is stored in the sponsored row because that
 * is where everything about this brain lives, and it survives a sign-out for the same reason the
 * app registration does: it is this browser's preference, not that person's.
 */
export async function saveSponsoredRotate(on: boolean): Promise<void> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  const current = owned.settings();
  await owned.saveSettings({ ...current, sponsored: { ...(current.sponsored ?? {}), rotate: on } });
  syncSettings();
}

/**
 * The other half: this browser is no longer that person's.
 *
 * The `person` key goes and the app-device registration beside it STAYS — they are two different
 * roads to the same pool (`@00/agent-models/src/sponsored.ts`), and a developer who registered this
 * browser for their app has not asked for that to be undone by somebody signing out of theirs. When
 * nothing is left in the row, the row itself goes, so a settings document never carries an empty
 * object that reads as "something is set up here".
 */
export async function forgetSponsoredPerson(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  const current = owned.settings();
  // The MODEL goes with the person, unlike the Overblast card's remembered one: it is an id out of
  // a pool this browser no longer reaches, and the next person signs in to their own catalogue.
  const { person: _dropped, model: _alsoDropped, ...rest } = current.sponsored ?? {};
  const next = Object.keys(rest).length ? { ...current, sponsored: rest } : dropSponsored(current);
  // The peer's own name, and the provider id the handle carries: the pane and the composer select by
  // one or the other, so both fall back or the app keeps pointing at a brain with no token.
  const provider = handles.value.find((h) => h.peer === "sponsored")?.id;
  const selected = next.selected === "sponsored" || next.selected === provider ? "auto" : next.selected;
  await owned.saveSettings({ ...next, selected });
  handles.value = await owned.refreshBrains();
  syncSettings();
}

/** `sponsored` REMOVED rather than set to undefined — `withLocalModel`'s note, one line of it. */
function dropSponsored(settings: ConnectionSettings): ConnectionSettings {
  const { sponsored: _gone, ...rest } = settings;
  return rest;
}

export async function registerSponsored(appId: string): Promise<string> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  const { deviceId } = await owned.registerSponsoredDevice(appId.trim());
  handles.value = await owned.refreshBrains();
  syncSettings();
  return deviceId;
}

export function resetConnections(): void {
  handles.value = [];
  settingsRef.value = { selected: "auto" };
  busy.value = false;
  lastError.value = null;
  cardWanted.value = null;
}

export type { BrainId };
