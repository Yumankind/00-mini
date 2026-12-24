/**
 * THE ONE PLACE THE PACKAGES ARE CONSTRUCTED.
 *
 * `@00/agent-fs`, `@00/agent-models` and `@00/agent-runtime` are written in parallel with this app,
 * against the three frozen contracts (`agent-fs/src/types.ts`, `agent-models/src/types.ts`,
 * `agent-runtime/src/api.ts`). Every `new` of a package lives HERE, so the wiring is one file to
 * rewire rather than a hunt through components, and the rest of `src/` knows only the contracts.
 *
 * WHAT IS REAL (re-checked against each package's `index.ts` on 2026-09-10, at the end of this work):
 *   `@00/agent-fs`      OpfsFs, MemoryFs, scaffoldAgent, exportBundle, importBundleInto
 *   `@00/agent-models`  WebLLMProvider, sponsoredProvider, overblastProvider, byokProvider,
 *                       registerDevice, IndexedDbDeviceKeyStore
 *   `@00/agent-runtime` createAgentRuntime, fullTools, createVault
 * Nothing in this app is stubbed any more; `agent.stubs` stays, empty, because the Settings pane
 * prints it and a screen that can say "everything here is real" should be able to say so from the
 * same source that would have said otherwise. It fills up again the moment a capability another
 * builder owns is not there yet — see the wiring block in `createOwnedAgent` (git ops, the workspace
 * index, the WASM shell, the network policy), which is written now and comes alive on its own.
 *
 * THE FAÇADE IS GONE. `createAgentRuntime` used to take its providers
 * at construction, so switching brains mid-session meant rebuilding the runtime under
 * a wrapper that kept the listeners alive. `AgentRuntime.setProviders` now does it in the package,
 * where the rule about WHEN a swap bites (at the next run, never mid-turn) can be stated once and
 * tested. This file just calls it.
 */
import type { AgentFs, AgentGitOps, FsStat, GitRemote } from "@00/agent-fs";
// Namespace imports beside the named ones, and only for the capabilities the parallel builders own:
// `typeof ns.thing === "function"` is a question a missing export can answer, where an import of it
// is a build failure. See the wiring block in `createOwnedAgent`.
import * as agentFsExports from "@00/agent-fs";
import * as agentRuntimeExports from "@00/agent-runtime";
// `src/power/` is another agent's folder and landed while this wiring was being written; the rest of
// the app imports it statically (PreviewPane, state/terminal), so this file does too — a lazy glob
// bought nothing once the module existed and cost a chunking warning on every build. The GUARD stays
// where it matters: which door that module offers is still asked, never assumed.
import * as powerExports from "../power/index.js";
import { companionGitOps } from "../companion/git.js";
import { macShellRunner } from "./mac-run.js";
import { companionGitRemote, companionProxyTarget } from "../state/companion.js";
// The publish door, and the tool over it. `state/publish.ts` is deliberately built out of the LEAF
// registry modules (the ref, the link key, the client) rather than out of `state/registry.ts`, so
// this import cannot close a cycle back through `state/agent.ts` into this file, see its header.
import { sitePublishDoor } from "../state/publish.js";
import { publishSiteTool } from "./publish-tool.js";
import {
  MemoryFs,
  OpfsFs,
  exportBundle,
  fullModeInclude,
  ignoreMatcherFor,
  importBundleInto,
  scaffoldAgent,
} from "@00/agent-fs";
import type {
  AgentRuntime,
  GitOps,
  PermissionDecision,
  NetworkPolicy,
  PermissionTier,
  SecretsAccess,
  Shell,
  Tool,
  Vault,
  WorkspaceIndex,
} from "@00/agent-runtime";
import { DEFAULT_WORKSPACE, createAgentRuntime, createVault, fullTools } from "@00/agent-runtime";
import { pinnedModelRegion, type ModelRegion, type ModelRegionSetting } from "@00/shared";
import type { ModelInfo, ModelProvider } from "@00/agent-models";
import {
  BYOK_BASE_URLS,
  IndexedDbDeviceKeyStore,
  LiteRtProvider,
  TransformersProvider,
  WEBLLM_CATALOG,
  WEBLLM_DEFAULT_MODEL_ID,
  WEBLLM_MODEL_BASE_URL,
  WebLLMProvider,
  byokProvider,
  callsToolsNatively,
  localProviders,
  overblastProvider,
  registerDevice,
  sponsoredProvider,
  type ByokVendor,
  type LiteRtCatalogRow,
  type LocalRuntime,
  type PromptFamily,
} from "@00/agent-models";
import { parseAvatarChoice, serialiseAvatarChoice, type AvatarChoice } from "../avatars/choice.js";
import { answerLanguageLine } from "../i18n/i18n.js";
import type { StepId, StepState } from "../lib/boot-steps.js";
import { AGENT_ID_KEY, CREDENTIAL_KEY, SETTINGS_KEY, kvGet, kvSet } from "../lib/kv.js";
import type { BrainId } from "../lib/brains.js";
import { byokSecretName } from "../lib/brains.js";
import { noteSponsoredBalance } from "../lib/sponsored-balance.js";
import { sponsoredOrigin } from "../lib/sponsored-connect.js";
import { pickSponsoredModel, sponsoredCatalog } from "../lib/sponsored-models.js";
import { noteSponsoredRefusal } from "../lib/sponsored-refusal.js";
import { newAgentId } from "../lib/id.js";
import { macBrainHandle } from "../mac/transport.js";
import {
  agentRow,
  deviceGate,
  isPhone,
  loadLiteRtCatalog,
  localCatalogRows,
  phoneRow,
  staleLocalChoice,
  type CatalogResult,
  type DeviceGate,
} from "../lib/litert-catalog.js";
import { deviceMemoryClass, deviceMemoryGb, fitsBudget, isWebKitBrowser } from "../lib/device-memory.js";
import { armLocalLoad, clearLocalLoad, localLoadBlocked, recordBootCrash, resetLocalLoadCrashes } from "../state/local-crash.js";
import type { Readiness } from "../lib/readiness.js";
import { needDetail, sealedNeed, type BrainNeed, type VaultFacts } from "../lib/brain-need.js";
import { vaultKeyStore } from "../lib/vault-key-store.js";
import { VAULT_FILE, includeForExport, type VaultKind } from "../lib/vault-policy.js";
import { createPrfCredential, getPrfSecret, webauthnAvailable } from "../lib/webauthn-prf.js";

/**
 * What a device nothing fits is told, for the LOG and the provider's `detail` (2026-09-12).
 *
 * The sentence a person READS is `t()`'d in the two components that draw it (ModelPicker, BrainCards),
 * because only a component's `t` re-renders when a language lands. These two are the same words in
 * English, kept here so the provider that refuses to load carries a reason a developer reading a
 * console can act on rather than an empty `unsupported`.
 */
const LOCAL_GATE_DETAIL: Record<"ios" | "phone", string> = {
  ios: "No local brain fits an iPhone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.",
  phone: "No local brain fits this phone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.",
};

/** Where the LiteRT Gemma weights are served from unless the environment says otherwise. */
export const DEFAULT_LITERT_MODEL_BASE = "https://dl.0-0.chat/litert";

/**
 * Where the Transformers.js (ONNX) model files are served from — the same bucket, a sibling prefix.
 *
 * A SECOND BASE AND NOT A DERIVATION of the LiteRT one, even though today it is the same host with
 * `/litert` swapped for `/onnx`: the two prefixes hold different LAYOUTS (flat bundles against repo
 * paths), the mirror's `catalog.json` names only the LiteRT base in its `base` field, and a deploy
 * that moves one has no reason to have moved the other. Deriving it would be a string replace on a URL
 * a person configured, which is the kind of cleverness that fails silently.
 *
 * `VITE_ONNX_MODEL_BASE` overrides it, and `off` builds no ONNX provider at all. Pointing it at
 * `https://huggingface.co` works and is how the row is checked live before a publish: the repo is
 * ungated and its CDN answers CORS and ranges, and `pathTemplateFor` in the package notices the host
 * and switches to the Hub's `{model}/resolve/{revision}/` layout on its own.
 */
export const DEFAULT_ONNX_MODEL_BASE = "https://dl.0-0.chat/onnx";

/**
 * Where the WebLLM (MLC) weights and compiled libraries are served from — a third sibling prefix.
 *
 * A THIRD BASE FOR THE SAME REASON THERE IS A SECOND (2026-09-13, the day these rows joined the
 * picker): the layout under `webllm/` is the Hub's own `<model>/resolve/main/<file>` shape, which is
 * neither of the other two, and `webllm/catalog.json` is a manifest rather than the document the app
 * joins its rows to. `VITE_WEBLLM_MODEL_BASE` overrides it, exactly as its two siblings are
 * overridden, so a deploy serving the mirror from its own origin names all three.
 *
 * THERE IS NO `off` HERE, and that asymmetry is deliberate. `off` on the other two means "this deploy
 * hosts no weights for that runtime, so offer none" — but web-llm resolves most of its catalogue from
 * its own prebuilt config against Hugging Face and needs no host of ours at all; only the phone tier's
 * rows point here. Turning this off would withdraw those rows and leave the others, which is not a
 * thing anyone would want to express with one word. The default is the package's own constant so the
 * app and the package cannot disagree about where the bytes are.
 */
export const DEFAULT_WEBLLM_MODEL_BASE = WEBLLM_MODEL_BASE_URL;

// ── Shapes this app needs on top of the contracts ─────────────────────────────────────────────────

/** The subset of the engine's `AgentProfile` a browser-scaffolded agent is sure to carry. */
export interface OwnedProfile {
  id: string;
  displayName: string;
  emoji: string;
  createdAt: string;
  /**
   * The face this agent wears, everywhere it is drawn (`avatars/choice.ts`).
   *
   * IN THE PROFILE AND NOT IN A SECOND FILE, because `profile.json` is what a bundle carries: a
   * face chosen here rides along in every export and every move with nothing extra to remember, and
   * an agent that arrives from a Mac brings the avatar the engine wrote into the very same key.
   * Absent until somebody chooses one, and the mark is what every surface draws then.
   */
  avatar?: AvatarChoice;
  /**
   * THE AI MODEL REGION (2026-09-23): where this agent's AI-credits requests are processed. The Mac's
   * own field (`AgentProfile.modelRegion` in @00/shared), in the same `profile.json` key, so it survives
   * a move to or from the Mac in the `.00agent` bundle. Absent means global, and global is stored as
   * absent, as the engine stores it. Only the Overblast brain carries it (`X-Region`); an on-device
   * model never leaves the browser and a BYOK key talks to its vendor directly.
   */
  modelRegion?: ModelRegion;
}

/** A patch of the profile, as the Appearance screen and the region control write it. */
export interface ProfilePatch {
  displayName?: string;
  avatar?: AvatarChoice;
  /** `global` clears the pin (the key is removed), `eu`/`us` sets it. */
  modelRegion?: ModelRegionSetting;
}

export interface ProviderHandle {
  /** The contract's provider id: `local`, `sponsored`, `overblast`, `byok:<vendor>`. */
  id: string;
  peer: BrainId;
  provider: ModelProvider | null;
  readiness: Readiness;
  /**
   * WHAT THIS PEER NEEDS NEXT, when it is the vault or a sign-in (2026-09-24, `lib/brain-need.ts`).
   * Typed beside the readiness rather than read back out of its `detail`, because the picker draws a
   * BUTTON from it and a button keyed on an English sentence breaks the day the sentence is reworded.
   * Absent when nothing of the kind is missing.
   */
  need?: BrainNeed;
}

/**
 * WHICH LOCAL MODEL, remembered. Everything a `LiteRtProvider` needs to be rebuilt after a reload is
 * here — including the host, because the mirror's catalogue names its own `base` and a person who
 * downloaded two gigabytes from it must not have that thrown away by an environment variable change.
 * The label is carried only so a screen can name the choice before the catalogue has loaded.
 */
export interface LocalModelChoice {
  id: string;
  assetFile: string;
  base: string;
  family?: PromptFamily;
  label?: string;
  /**
   * WHICH RUNTIME LOADS IT (additive, 2026-09-11). Absent means LiteRT, which is what every choice
   * saved before this field meant — so a reload after the upgrade keeps the model it had rather than
   * silently becoming the ONNX row.
   */
  runtime?: LocalRuntime;
}

export interface ConnectionSettings {
  /** A provider id, or `auto` to let the first ready peer answer. */
  selected: string;
  /** The row the LiteRT half of the local pair is pointed at. */
  localModel?: LocalModelChoice;
  /**
   * THE SPONSORED PEER'S ROW, and the two roads it can carry (2026-09-18).
   *
   * `person` is an END USER signed in at sponsoredtokens.com, spending the public pool under its own
   * allowance rules; their token is sealed in the vault under `sponsored.personToken` and this row
   * only names them. `appId`/`deviceId` is the older developer road: this browser registered as a
   * device of an app, signing every call. Both may be present — they are different credentials for
   * the same pool — and the person's wins, because it is the one somebody signed in for.
   *
   * `rotate` is the one thing in this row that is not a credential (2026-09-19): whether the line
   * under the last answer may cycle through the pool's other sponsors after five seconds. ABSENT
   * MEANS ON, which is why nothing reads it as a plain boolean: a browser that has never seen the
   * switch has not asked for the wheel to be stopped.
   */
  sponsored?: {
    appId?: string;
    deviceId?: string;
    person?: { id: string; name?: string };
    model?: string;
    rotate?: boolean;
  };
  overblast?: { baseUrl: string; model: string };
  byok?: { vendor: ByokVendor; baseUrl?: string; model: string };
  /**
   * `allow` is READING: a host on it is fetched without asking. `allowPost` is SENDING, and it is a
   * separate list rather than a flag on the first because approving a site to be read is not an
   * answer to the question "may this agent write into that site" — see `NetworkPolicy.allowPost` in
   * @00/agent-runtime, which is where the same distinction is enforced. Both are empty by default,
   * and an empty list is still a policy: it is the one that asks every time.
   *
   * WHAT WRITES THEM: the settings screen, where the person types (and may type a `*.` wildcard),
   * and the approval dialog's "always" button, which appends the exact host it was about to dial
   * and never a wildcard.
   */
  network?: { allow: string[]; allowPost?: string[] };
}

/**
 * `localModel` set, or REMOVED — one helper because a settings document is stored as it is written.
 *
 * `{ ...settings, localModel: undefined }` keeps the key with an `undefined` value, which survives a
 * structured clone into IndexedDB and comes back as a key that exists and answers nothing. Every
 * reader here uses `??`, so it would behave — until the day one uses `in` or `Object.keys`. Deleting
 * it is what "there is no choice on this device" actually means.
 */
function withLocalModel(settings: ConnectionSettings, choice: LocalModelChoice | null): ConnectionSettings {
  if (choice) return { ...settings, localModel: choice };
  const { localModel: _dropped, ...rest } = settings;
  return rest;
}

/**
 * Call a factory a package may or may not export yet, or answer `null`.
 *
 * A CLASS AND A FACTORY ARE BOTH `typeof === "function"`, and which of the two a builder chose is not
 * settled — so `new` is tried first and a plain call second. Either throwing means the export is not
 * what this file assumed, and `null` (a named stub, not a crash) is the right answer to that during a
 * boot: the agent opens without the capability rather than not opening.
 */
function callIfExported<T>(mod: Record<string, unknown>, name: string, args: unknown[]): T | null {
  const factory = mod[name];
  if (typeof factory !== "function") return null;
  try {
    return (factory as (...a: unknown[]) => T)(...args);
  } catch {
    // A CLASS throws when called without `new` ("Class constructor X cannot be invoked…"), and which
    // of the two a builder chose is not something this file gets to insist on. A plain call first,
    // because a factory called with `new` silently returns the wrong thing rather than throwing.
    try {
      return new (factory as new (...a: unknown[]) => T)(...args);
    } catch {
      return null;
    }
  }
}

/**
 * The shell the agent's `bash` runs in.
 *
 * `createBrowserShell(fs)` is the door `src/power/index.ts` documents for exactly this call (it hangs
 * git off the shell's `git` subcommand); the bare class is the fallback for the day that factory is
 * renamed, and `null` — `NoShell`, "wakes on your Mac" — is the answer if both are gone.
 */
function loadPowerShell(fs: AgentFs, agent: () => { id: string; displayName?: string }): Shell | null {
  const mod = powerExports as unknown as Record<string, unknown>;
  return (
    // `publish` and `macRun` ride beside it for the same reason and with the same tolerance: a build
    // of `src/power` that predates either option ignores a field it does not read, and the command
    // then answers its own sentence instead of a missing command.
    callIfExported<Shell>(mod, "createBrowserShell", [
      fs,
      { gitRemote: companionGitRemote, agent, publish: sitePublishDoor, macRun: macShellRunner() },
    ]) ?? callIfExported<Shell>(mod, "BuiltinShell", [fs])
  );
}

export interface ExportChoices {
  /** The vault rides along. Only ever true for a password-wrapped vault; see lib/vault-policy.ts. */
  carrySecrets?: boolean;
}

export interface CreateOwnedAgentOptions {
  onStep(id: StepId, state: StepState, detail?: string): void;
  askPermission(req: {
    name: string;
    tier: PermissionTier;
    args: Record<string, unknown>;
  }): Promise<PermissionDecision>;
  /** Name and emoji for a first visit; ignored when an agent already lives on this origin. */
  identity?: { displayName: string; emoji: string };
}

export interface OwnedAgent {
  fs: AgentFs;
  profile: OwnedProfile;
  /** Stable across a brain change — see the façade note in the module header. */
  runtime: AgentRuntime;
  vault: Vault;
  providers(): Promise<ProviderHandle[]>;
  settings(): ConnectionSettings;
  saveSettings(next: ConnectionSettings): Promise<void>;
  /**
   * Change the name or the face, in `profile.json`, keeping everything else in the file.
   *
   * READ-MODIFY-WRITE of the raw document rather than a re-serialisation of `OwnedProfile`: the file
   * carries fields this app never models (`capabilities`, `onboarded`, `installedChannels`, an
   * engine's `model`), and rewriting it from the four fields we do model would delete them — which
   * for `onboarded` would restart an interview that has already happened.
   */
  updateProfile(patch: ProfilePatch): Promise<OwnedProfile>;
  /** Re-reads settings and the vault and hands the loop a new provider list. */
  refreshBrains(): Promise<ProviderHandle[]>;
  registerSponsoredDevice(appId: string): Promise<{ deviceId: string }>;
  /** `passkey` here is the plan's word for the package's `prf`. */
  vaultKind(): Promise<VaultKind | null>;
  createVaultWithPassword(password: string): Promise<void>;
  createVaultWithPasskey(): Promise<void>;
  unlockVault(password?: string): Promise<boolean>;
  passkeyPossible(): boolean;
  exportBundleFile(passphrase: string, opts?: ExportChoices): Promise<Blob>;
  /** `vaultTravelled` is what the far side reports back, read off the files actually written. */
  importBundleFile(file: Blob, passphrase: string): Promise<{ agentId: string; vaultTravelled: boolean }>;
  /** Progress of the local model download, 0..100, or null while nothing is downloading. */
  localProgress(): number | null;

  // ── The local brain picker, fed by the mirror ──────────────────────────────────────────
  /** What is chosen now, whether this device gets a picker at all, and where the weights come from. */
  /**
   * `gate` (2026-09-12) is the memory refusal: `"ios"` or `"phone"` when no local row fits this
   * device at all, `null` on every device that has one. It is what the picker and the Local AI card
   * turn into a sentence, and it is decided WITHOUT the network, at boot, from the package's rows.
   */
  localBrain(): { choice: LocalModelChoice | null; base: string; available: boolean; gate: DeviceGate };
  /** The mirror's rows joined to the package's, cached for five minutes. Never called during boot. */
  localCatalog(force?: boolean): Promise<CatalogResult>;
  /** Is THIS row already on the device? A provider built for it, asked; nothing is downloaded. */
  localRowReadiness(row: LiteRtCatalogRow): Promise<Readiness>;
  /** Point the local brain at a row: a new provider, the old one released, the loop told, the choice saved. */
  chooseLocalModel(row: LiteRtCatalogRow, base?: string): Promise<void>;
  /**
   * There was no answer to that question. A row could be chosen, unloaded from the GPU and crashed
   * past; its several hundred megabytes in Cache Storage could only be got rid of by clearing the
   * whole site, which also takes the agent. So this is the fourth verb, and it does the four things
   * that together mean "forget it": the leader is unloaded if it IS this row, the bytes are deleted
   * through the runtime that wrote them (`clearCache()`, which all three providers have as of this
   * round), the crash latch for the row is reset — a row nobody has any more cannot be a row that
   * crashed twice — and, if it was the chosen one, the choice goes back to this device's default by
   * exactly the road the stale-choice replacement above takes.
   */
  forgetLocalModel(row: LiteRtCatalogRow): Promise<void>;
  /** Give the GPU back (`unload()` on both local providers). The next turn loads again. */
  unloadLocal(): Promise<void>;
  /** Stop a model download or compile in flight, without touching a model already loaded (the composer's Stop). */
  stopLocalLoads(): void;
  /**
   * What the SURFACE the agent is running on wants it to know, appended verbatim to the system
   * prompt of every run from the next one on (`ContextManagerOptions.extra`). `null` takes it away.
   *
   * It is context and never a message: the person's row shows what they typed, the session's title
   * is what they typed, and a reopened thread replays what they typed.
   */
  setRunContext(text: string | null): void;
  workspaceIndex: WorkspaceIndex | null;
  /** True when this very load created the agent — drives the persist call and the install nag. */
  freshlyCreated: boolean;
  /** Empty when nothing is standing in for a real implementation. Printed in Settings regardless. */
  stubs: string[];
}


const DEFAULT_SETTINGS: ConnectionSettings = { selected: "auto" };


/**
 * A catalog the person supplies, not one we ship. The house rule is that clients render what the
 * contract sends and never hardcode a list; for a key someone pasted there IS no contract, so the
 * model id is a field on the card, and this turns it into the one-entry catalog a provider wants.
 */
function catalogFor(modelId: string): ModelInfo[] {
  if (!modelId) return [];
  return [{ id: modelId, label: modelId, class: "strong", local: false, supportsTools: true }];
}

/**
 * What a row that has killed this browser twice is told, in English, for a log and a `detail`.
 * The sentence a person reads is `t()`'d in ModelPicker.vue, where a language change repaints it.
 */
export const CRASH_BLOCKED_DETAIL = "Loading this model crashed this browser twice, so it is no longer loaded automatically.";

/**
 * THE CRASH LATCH, WRAPPED AROUND THE ONE PROVIDER THAT CAN DOWNLOAD TWO GIGABYTES (2026-09-12).
 *
 * WHY A WRAPPER AND NOT TWO CALLS IN THE UI. A local provider downloads and compiles from inside
 * `chat()` and `stream()` as well as from `load()` — the picker's "Download it now" is only the most
 * visible of the three doors. A latch armed at one of them is a latch that is not there when the
 * tab dies at another, and that is exactly the failure this is for. One wrapper, three doors, and
 * the contract's own methods forwarded otherwise.
 *
 * IT IS ALSO THE REFUSAL. Past two crashes the wrapper does not call through at all: `readiness()`
 * answers `unsupported` with the reason, and every road that would load throws. "Try once more"
 * (`resetLocalLoadCrashes`) is the only way back, and it is a press rather than a retry.
 */
export function latchedLocal(provider: ModelProvider, id: string): ModelProvider {
  const refuse = (): never => {
    throw new Error(CRASH_BLOCKED_DETAIL);
  };
  const arm = async (): Promise<void> => {
    if (localLoadBlocked(id)) refuse();
    // AWAITED, and before anything else: a latch written after the bytes start moving is a latch
    // that may not be on disk when the process is killed.
    await armLocalLoad(id, "download");
  };
  const wrapped: ModelProvider = {
    id: provider.id,
    models: () => provider.models(),
    async readiness(): Promise<Readiness> {
      if (localLoadBlocked(id)) return { ready: false, reason: "unsupported", detail: CRASH_BLOCKED_DETAIL };
      return provider.readiness();
    },
    async chat(req) {
      await arm();
      try {
        return await provider.chat(req);
      } finally {
        // A caught error is not a crash: the tab is alive to run this line, which is the whole test.
        await clearLocalLoad();
      }
    },
    async *stream(req) {
      await arm();
      let cleared = false;
      try {
        for await (const chunk of provider.stream(req)) {
          // The first chunk means the weights are loaded and the GPU is answering — the wait this
          // latch is about is over, and what follows is generation, which does not belong to it.
          if (!cleared) {
            cleared = true;
            await clearLocalLoad();
          }
          yield chunk;
        }
      } finally {
        if (!cleared) await clearLocalLoad();
      }
    },
    unload: () => provider.unload?.() ?? Promise.resolve(),
    abortLoad: () => provider.abortLoad?.(),
  };
  // `load()` is not on the frozen contract — `state/model-choice.ts` duck-types it — so it is
  // forwarded the same way it is asked for, and only when the wrapped provider actually has one.
  const inner = provider as ModelProvider & {
    load?: (signal?: AbortSignal) => Promise<unknown>;
    clearCache?: () => Promise<boolean>;
  };
  // `clearCache()` is off the contract in the same way, and it is forwarded UNLATCHED and past the
  // refusal on purpose: a row that has crashed this browser twice is precisely the row somebody
  // wants the disk back from, and arming a load latch around a delete would be a latch for a load
  // that never happens. (`forgetLocalModel` resets the count separately, after the bytes are gone.)
  if (typeof inner.clearCache === "function") {
    (wrapped as typeof inner).clearCache = () => inner.clearCache?.() ?? Promise.resolve(false);
  }
  if (typeof inner.load === "function") {
    (wrapped as typeof inner).load = async (signal?: AbortSignal) => {
      await arm();
      try {
        return await inner.load?.(signal);
      } finally {
        await clearLocalLoad();
      }
    };
  }
  return wrapped;
}

async function readinessOf(provider: ModelProvider | null, whenMissing: Readiness): Promise<Readiness> {
  if (!provider) return whenMissing;
  try {
    return await provider.readiness();
  } catch (err) {
    return { ready: false, reason: "credential", detail: err instanceof Error ? err.message : "unavailable" };
  }
}

/**
 * THE SECOND ROAD TO A URL THE BROWSER WILL NOT LET THIS PAGE READ (`NetworkPolicy.proxy`, contract
 * revision 2026-09-11).
 *
 * A tab may only read a cross-origin response when the far side sent `Access-Control-Allow-Origin`,
 * and almost no website does — so `http_get` answered "could not reach" for most of the web while
 * the fetch itself had worked fine. The Worker that serves this page has no such rule (there is no
 * CORS server-to-server), and `/~fetch` is its read-only door: GET, https, public hosts, text, 1 MiB,
 * 10 seconds, and same-origin callers only (apps/infinite-site/src/fetch-proxy.ts).
 *
 * It is `null` with no `location` — a node test, or any host that is not a page — because there is no
 * origin to point at and a made-up one would be a second failure on top of the first. The tool then
 * reports the original refusal, which is the behaviour that existed before this function.
 */
export function proxyUrlFor(url: URL): string | null {
  if (typeof location === "undefined" || !location.origin || location.origin === "null") return null;
  return `${location.origin}/~fetch?url=${encodeURIComponent(url.href)}`;
}

/**
 * THE COMPANION FIRST, THE SITE'S PROXY SECOND.
 *
 */
export async function companionOrSiteProxy(url: URL): Promise<{ url: string; headers: Record<string, string> } | string | null> {
  const viaCompanion = await companionProxyTarget(url).catch(() => null);
  return viaCompanion ?? proxyUrlFor(url);
}

/**
 * Point a live policy at what the settings document now says, IN PLACE.
 *
 * Exported so a test can hold the one rule that makes a sticky approval work at all: the tools were
 * built with this object and re-read its arrays on every call, so the arrays are emptied and refilled
 * rather than replaced. `splice` is the ugly spelling of "same array, new contents", and the ugliness
 * is the point — a `policy.allow = [...]` here would type-check, pass a unit test that reads the
 * policy back, and quietly stop working in the app, where the tool is still holding the first array.
 */
export function syncNetworkPolicy(policy: NetworkPolicy, settings: ConnectionSettings): void {
  policy.allow.splice(0, policy.allow.length, ...(settings.network?.allow ?? []));
  policy.allowPost ??= [];
  policy.allowPost.splice(0, policy.allowPost.length, ...(settings.network?.allowPost ?? []));
}

// ── The one entry point ───────────────────────────────────────────────────────────────────────────

export async function createOwnedAgent(opts: CreateOwnedAgentOptions): Promise<OwnedAgent> {
  const stubs: string[] = [];

  opts.onStep("shell", "done", "offline-capable");

  // 2. Workspace: OPFS, then the agent, scaffolded if this origin has none.
  opts.onStep("workspace", "active", "mounting storage");
  let agentId = (await kvGet<string>(AGENT_ID_KEY)) ?? "";
  let freshlyCreated = false;
  let fs: AgentFs;
  let opfs = true;
  try {
    if (!navigator.storage?.getDirectory) throw new Error("no OPFS on this browser");
    if (!agentId) {
      agentId = newAgentId();
      freshlyCreated = true;
    }
    // The DOM lib's `FileSystemDirectoryHandle` is missing `values()`, which the adapter's structural
    // type requires and every browser that has OPFS actually implements. A cast, not a shim.
    fs = await OpfsFs.atAgentRoot(navigator.storage as unknown as Parameters<typeof OpfsFs.atAgentRoot>[0], agentId);
  } catch {
    // A browser with no OPFS still gets a real agent — it just does not survive the tab, and the
    // shell says so rather than refusing to open.
    opfs = false;
    stubs.push("MemoryFs — this browser has no OPFS, so the agent lives only until the tab closes");
    if (!agentId) {
      agentId = newAgentId();
      freshlyCreated = true;
    }
    fs = new MemoryFs();
  }

  let profile: OwnedProfile;
  if (!(await fs.stat("profile.json"))) {
    freshlyCreated = true;
    opts.onStep("workspace", "active", "creating your agent");
    const scaffolded = await scaffoldAgent(fs, {
      id: agentId,
      displayName: opts.identity?.displayName ?? "Zero",
      emoji: opts.identity?.emoji ?? "\u{1F7E2}",
    });
    profile = {
      id: scaffolded.id,
      displayName: scaffolded.displayName,
      emoji: scaffolded.emoji,
      createdAt: scaffolded.createdAt,
    };
  } else {
    const raw = JSON.parse(await fs.readText("profile.json")) as Partial<OwnedProfile>;
    profile = {
      id: raw.id ?? agentId,
      displayName: raw.displayName ?? "Zero",
      emoji: raw.emoji ?? "\u{1F7E2}",
      createdAt: raw.createdAt ?? new Date().toISOString(),
      // Strictly, or not at all: an `avatar` this build cannot read is a face nobody chose, and the
      // mark is a better answer than a guess (`parseAvatarChoice`).
      ...(parseAvatarChoice(raw.avatar) ? { avatar: parseAvatarChoice(raw.avatar)! } : {}),
      // Strictly a region, or global: a hand-edited value this build cannot read pins nothing.
      ...(pinnedModelRegion(raw.modelRegion) ? { modelRegion: pinnedModelRegion(raw.modelRegion)! } : {}),
    };
  }
  await kvSet(AGENT_ID_KEY, profile.id);
  opts.onStep(
    "workspace",
    "done",
    opfs ? `${profile.emoji} ${profile.displayName}` : "in memory only — no OPFS here",
  );

  const vault = createVault(fs, { keyStore: vaultKeyStore() });
  let settings: ConnectionSettings = { ...DEFAULT_SETTINGS, ...((await kvGet<ConnectionSettings>(SETTINGS_KEY)) ?? {}) };
  // THE CRASH LATCH IS READ BEFORE ANYTHING CAN START A LOAD (2026-09-12). A latch left in the KV is
  // a load the previous visit began and never finished — no `catch`, no `pagehide`, nothing, which
  // for a model load means the tab was killed. It is counted here, once, and deleted as it is
  // counted; `latchedLocal` reads the tally from that moment on. See `state/local-crash.ts`.
  await recordBootCrash();

  // The local brain is built FIRST, and not only because its readiness is the boot line: the router
  // refuses to exist without a provider (`a runtime needs at least one ModelProvider`), and the one
  // peer that is always constructible is the one that needs nothing. Its own refusal — no WebGPU, not
  // downloaded — is then what a person sees, in the provider's words, instead of a boot failure.
  //
  // THREE LOCAL BRAINS, IN THE ORDER THE RULINGS NAME: LiteRT leads because it is faster and
  // because web-llm errors outright on some Windows machines; Transformers.js on ONNX Runtime Web
  // joined on 2026-09-11 because it is the ONLY one that can show Gemma 4 a picture (LiteRT's Gemma 4
  // web builds are text-only and its vision rows are Gemma 3n, gated); and WebLLM stands behind both
  // so a browser neither can serve still answers. `localProviders()` is what puts them in that order —
  // the router then walks past a provider whose readiness is `unsupported` on its own, and ranks a
  // sighted peer first for a turn that carries an image.
  //
  // EXACTLY ONE OF LITERT AND TRANSFORMERS EXISTS AT A TIME, and that is not a limitation: a provider
  // is fixed to one row at construction, the person has chosen one row, and building the other would
  // mean a second three-gigabyte download offered by a card nobody asked. `localLeader` is whichever
  // the chosen row needs, and `chain()` puts it in the right slot.
  //
  // Neither is built unless the owner has named a host for that runtime's files. The package refuses
  // to invent one (the weights are somebody's, and their terms travel with whoever serves them) and so
  // does this app: with no `VITE_LITERT_MODEL_BASE` there is one local brain, WebLLM, and nothing
  // anywhere claims otherwise; with no `VITE_ONNX_MODEL_BASE` there is no local vision row.
  let localPct: number | null = null;
  const onLocalProgress = (report: { progress?: number }): void => {
    localPct = Math.round((report.progress ?? 0) * 100);
  };
  // The webllm base is read BEFORE the fallthrough provider is built, because the fallthrough is now
  // one of the rows the picker lists and has to resolve its library from the same host they do.
  const webllmEnv = (import.meta.env?.VITE_WEBLLM_MODEL_BASE as string | undefined)?.trim();
  const webllmBase = webllmEnv || DEFAULT_WEBLLM_MODEL_BASE;
  const webllm = new WebLLMProvider({ modelId: WEBLLM_DEFAULT_MODEL_ID, modelBaseUrl: webllmBase, onProgress: onLocalProgress });
  // The weights' home was decided on 2026-09-10: the public
  // mirror on dl.0-0.chat, published by scripts/publish-litert-models.sh. An environment can point
  // elsewhere, or say `off` to run WebLLM only — the app then says so on the Connections screen.
  const litertEnv = (import.meta.env?.VITE_LITERT_MODEL_BASE as string | undefined)?.trim();
  const litertBase = litertEnv === "off" ? "" : litertEnv || DEFAULT_LITERT_MODEL_BASE;
  // The runtime's wasm: same-origin by default (the vite build copies it beside the bundle, the
  // service worker keeps it offline). A hosted deploy whose asset layer cannot carry 27 MB files names
  // the R2 copy instead — CORS is open on that bucket for GET (apps/infinite-site/README.md).
  const litertWasm = (import.meta.env?.VITE_LITERT_WASM_BASE as string | undefined)?.trim() || undefined;
  // THE THIRD LOCAL RUNTIME (2026-09-11): Transformers.js on ONNX Runtime Web, the only one that can
  // show Gemma 4 a picture (LiteRT's Gemma 4 web builds are text-only, its vision rows are Gemma 3n),
  // and since 2026-09-17 the only one that can call a tool natively (the Granite rows).
  // Same shape as LiteRT's two variables, for the same two reasons: the host is the owner's decision,
  // and `off` must mean off rather than a silent CDN.
  //
  // AND THE ROAD FOR A ROW THE MIRROR HAS NOT GOT YET (2026-09-17).
  // `VITE_ONNX_MODEL_BASE=https://huggingface.co` points this runtime straight at the Hub and needs
  // no second setting: `pathTemplateFor` in the package recognises the Hub and switches from the
  // mirror's `{model}/` layout to the Hub's `{model}/resolve/{revision}/`, and every row pins the
  // revision it was measured at. That is how a new row is tried live BEFORE
  // `scripts/publish-litert-models.sh` has mirrored it. It is a dev setting and not a fallback: a
  // shipped deploy serves the weights its owner hosts, which is the whole of rule 3 in litert.ts.
  const onnxEnv = (import.meta.env?.VITE_ONNX_MODEL_BASE as string | undefined)?.trim();
  const onnxBase = onnxEnv === "off" ? "" : onnxEnv || DEFAULT_ONNX_MODEL_BASE;
  // ORT's wasm: same-origin by default, copied beside the bundle by `ortWasm()` in vite.config.ts.
  const onnxWasm = (import.meta.env?.VITE_ONNX_WASM_BASE as string | undefined)?.trim() || undefined;

  /** Which host a row's files come from. The three prefixes are configured apart; see the constants. */
  const baseFor = (runtime: LocalRuntime | undefined): string =>
    runtime === "transformers" ? onnxBase : runtime === "webllm" ? webllmBase : litertBase;

  /**
   * A provider for exactly one row, in the runtime that row names.
   *
   * ONE FUNCTION AND NOT TWO CALL SITES, because three things need a provider built for a row and
   * getting the runtime branch wrong in one of them would be a picker that offers a model and then
   * loads a different one: the boot's chosen row, the lazy "is it downloaded" probe, and
   * `chooseLocalModel`. `null` when this deploy serves no weights for that runtime at all.
   */
  const makeLocal = (choice: LocalModelChoice | null, probe = false): ModelProvider | null => {
    // WEB-LLM AS A CHOSEN ROW (2026-09-13), not only as the router's fallthrough. The provider is the
    // same class the fallthrough uses; what differs is that it is fixed to the row the person picked
    // and that it is wrapped in the crash latch, which the fallthrough is not — the fallthrough is a
    // brain the router reaches on its own, and latching it would arm a counter nobody pressed.
    //
    // There is no `if (!webllmBase) return null` twin of the two branches below, and the constant
    // says why: most of web-llm's catalogue resolves from its own prebuilt config against Hugging
    // Face, so "this deploy hosts no weights" is not a thing that can be true for this runtime.
    if (choice?.runtime === "webllm") {
      return latchedLocal(
        new WebLLMProvider({
          modelId: choice.id,
          modelBaseUrl: choice.base || webllmBase,
          onProgress: onLocalProgress,
          // ASKED ONLY BY THE PICKER'S PROBE (2026-09-13). web-llm cannot report "already
          // downloaded" without importing the library, which is a megabyte the boot does not
          // otherwise fetch — so the leader never probes and the per-row lookup always does. See
          // `WebLLMProviderOptions.probeCache`.
          ...(probe ? { probeCache: true } : {}),
        }),
        choice.id,
      );
    }
    if (choice?.runtime === "transformers") {
      if (!onnxBase) return null;
      return latchedLocal(
        new TransformersProvider({
          modelBaseUrl: choice.base || onnxBase,
          wasmBaseUrl: onnxWasm,
          onProgress: onLocalProgress,
          modelId: choice.id,
        }),
        choice.id,
      );
    }
    if (!litertBase) return null;
    const litert = new LiteRtProvider({
      modelBaseUrl: choice?.base || litertBase,
      wasmBaseUrl: litertWasm,
      onProgress: onLocalProgress,
      ...(choice ? { modelId: choice.id, assetFile: choice.assetFile, family: choice.family } : {}),
    });
    // The latch is keyed by the ROW, so a person who moved off a model that crashed is not punished
    // for the one they moved to — and `litert.modelId` is the row a provider with no choice loads.
    return latchedLocal(litert, choice?.id ?? litert.modelId);
  };

    // `localCatalogRows` rather than the LiteRT list alone, so the offline picker holds every row all
  // three runtimes would serve — which is why this now lands on **Qwen3.5 0.8B (phone)**, 447 MB of
  // web-llm weights under a library compiled at `prefill_chunk_size=128`, costing 585 MB against an
  // iPhone's 780 MB budget. It was the 0.67 GB ONNX Qwen3.5 until 2026-09-12 and nothing at all for a
  // day after that: the memory gate refused the ONNX row (1.5 GB at the peak) and no other row fitted.
  const phoneDefault = (): LocalModelChoice | null => {
    const row = phoneRow(localCatalogRows(null));
    return row ? { id: row.id, assetFile: row.assetFile, base: baseFor(row.runtime), family: row.family, label: row.label, runtime: row.runtime } : null;
  };
  /**
   * THE FIRST DOWNLOAD IS A BRAIN THAT CAN WRITE A FILE.
   *
   * WHAT WAS WRONG WITH THE OLD ANSWER. A computer that had never chosen got `null` here, which means
   * the LiteRT provider's own default row: Gemma 4 E2B. It chats well and it cannot drive a tool.
   * Measured that morning: the prompt fallback on that row produces a call with no arguments and
   * never a `write`, so the very first thing the agent is asked to do, write its own identity file,
   * could not be done by the brain it was handed. A person's first visit ended in a brain explaining
   * that it would write the file rather than writing it.
   *
   * `agentRow` answers the same question with the row's own capability instead of its size: the
   * catalogue's `agentDefault` (Granite 4.0 1B at q4, 1.79 GB, whose template declares the tools and
   * whose answers carry `<tool_call>` JSON) when it is offered here, fits this device's memory and
   * runs on this browser's engine, and the smallest other native row when it is not, which today is
   * the 713 MB Granite 350M at fp16. Both were seen making the setup call in a browser on
   * 2026-09-17, each at the one quantisation of itself that works; the rows carry the measurements.
   *
   * IT IS TRIED ON EVERY HARNESS, phone included, and that is not a change of the phone rule: no row
   * offered on `browser-phone` calls tools natively today, so `agentRow` answers `null` there and
   * `phoneDefault` still decides. The day one does, the phone gets it for the same reason a computer
   * does.
   *
   * A RUNTIME THIS DEPLOY SERVES NO WEIGHTS FOR IS NOT A DEFAULT. With `VITE_ONNX_MODEL_BASE=off`
   * there is no host for the Granite files, `makeLocal` would answer `null`, and the person would be
   * told this deployment serves no weights while a LiteRT row sat there unoffered. So the base is
   * checked here and the boot falls through to what it always did.
   */
  const agentDefault = (): LocalModelChoice | null => {
    const row = agentRow(localCatalogRows(null));
    if (!row) return null;
    const base = baseFor(row.runtime);
    if (!base) return null;
    return { id: row.id, assetFile: row.assetFile, base, family: row.family, label: row.label, runtime: row.runtime };
  };
  const onPhone = isPhone();

  // ── THE MEMORY GATE (2026-09-12) ────────────────────────────────────────────────────────────────
  const memoryClass = deviceMemoryClass();
  const memoryGb = deviceMemoryGb();
  const packageRows = localCatalogRows(null);
  const webkitHere = isWebKitBrowser();
  /**
   * THE RULE NOW. A saved choice this device cannot run is REPLACED by the device's own default —
   * `phoneDefault()` on a phone, and on a computer the same `null` the no-choice path uses, which
   * means the LiteRT provider's own default row. Only if the replacement fits nothing is the DEVICE
   * gated, which is what `deviceGate` was always for. The replacement is written back through the
   * same settings key `chooseLocalModel` writes, so the chip, the Local AI card and the picker all
   * read one answer rather than three; and it is named in `stubs`, because a brain silently swapped
   * under somebody is exactly the kind of thing the Settings pane's list of stand-ins exists for.
   */
  // The saved choice first, then the brain that can do the work (2026-09-17), then the phone's own
  // row. A person who has chosen is never moved; a person who has not is handed a brain that can
  // finish the setup it is about to be given.
  let localChoice: LocalModelChoice | null = settings.localModel ?? agentDefault() ?? (onPhone ? phoneDefault() : null);
  const stale = staleLocalChoice(localChoice?.id, packageRows, memoryClass, memoryGb, webkitHere);
  if (stale) {
    const swapped = localChoice;
    // The replacement is chosen by the same rule a first visit is (2026-09-17): a brain that can do
    // the work first, this device's own row second. Being swapped is already a surprise; being
    // swapped onto something that cannot finish the setup would be the same bug twice.
    localChoice = agentDefault() ?? (onPhone ? phoneDefault() : null);
    settings = withLocalModel(settings, localChoice);
    await kvSet(SETTINGS_KEY, settings);
    stubs.push(
      `local brain ${swapped?.id ?? "?"} was replaced — ${stale}; now ${localChoice ? localChoice.id : "this device's default"}`,
    );
  }
  /**
   * Which sentence this device is owed, or `null` when it is owed none.
   *
   * ONE QUESTION NOW, and it is the one `deviceGate` was always written to answer: with the stale
   * choice already replaced above, a null `localChoice` on a phone means `phoneRow` found nothing —
   * which is the same fact `deviceGate` reports, from the same rows. On a computer it is the
   * ordinary no-choice path and `deviceGate` says `null` there by definition.
   */
  const gate: DeviceGate = localChoice ? null : deviceGate(memoryClass, memoryGb, packageRows);
  if (gate) localChoice = null;
  /**
   * THE CHOSEN LOCAL BRAIN, whichever runtime it needs. Exactly one of the two is ever built: a
   * provider is fixed to one row at construction, and the person has chosen one row. On a gated
   * device, none is built at all.
   */
  let localLeader = gate ? null : makeLocal(localChoice);
  if (localChoice && localLoadBlocked(localChoice.id)) {
    stubs.push(`local brain ${localChoice.id} crashed this browser twice and is not loaded automatically`);
  }
  /**
   * THE BRAIN THAT CANNOT FINISH THE SETUP, NAMED WHERE THE STAND-INS ARE LISTED (2026-09-17).
   *
   * A local brain on the prompt fallback may never make a usable tool call, and the first thing the
   * agent is asked to do is one. Where `agentDefault` found a row this is never reached, because the
   * choice IS that row; it is reached by the person who chose a chat row on purpose, and by the
   * device where nothing offered can act. Either way the honest thing is to say it before the first
   * turn rather than let a setup that cannot complete look like a model being slow. The picker says
   * the same thing in its own words, on the screen where the choice can be changed
   * (`localToolGap`).
   */
  const chosenRow = localChoice ? (packageRows.find((row) => row.id === localChoice?.id) ?? null) : null;
  if (chosenRow && !callsToolsNatively(chosenRow)) {
    stubs.push(`local brain ${chosenRow.label} cannot be relied on to call tools, so it cannot finish the setup by itself`);
  }
  // The router's fallthrough, gated by the same number: `WEBLLM_DEFAULT_MODEL_ID` is 879 MB of VRAM
  // against an iPhone's 780 MB budget, so the brain that would have caught a refused LiteRT is itself
  // refused there. On every device that fits, this is `true` and nothing about the chain changed.
  const webllmRow = WEBLLM_CATALOG.find((m) => m.id === WEBLLM_DEFAULT_MODEL_ID);
  const webllmFits = !gate && (!webllmRow || fitsBudget(webllmRow.vramMb, memoryClass, memoryGb));
  /**
   * WHAT A GATED DEVICE GETS INSTEAD OF A BRAIN — a provider that answers and never loads.
   *
   * `AgentRuntime.setProviders` refuses an empty list on purpose (an agent with no brain is a bug
   * everywhere else), and handing it a real local provider would be handing it the download that
   * killed the tab. So the chain holds ONE object that reports `unsupported` and throws if anything
   * ever asks it to answer: the card says why, the composer says the message cannot be sent, the
   * router walks past it to a cloud brain if one is configured, and no byte is ever fetched.
   */
  const refusedLocal: ModelProvider = {
    id: "local-unavailable",
    async models() {
      return [];
    },
    async readiness(): Promise<Readiness> {
      return { ready: false, reason: "unsupported", detail: LOCAL_GATE_DETAIL[gate ?? "phone"] };
    },
    chat() {
      return Promise.reject(new Error(LOCAL_GATE_DETAIL[gate ?? "phone"]));
    },
    async *stream(): AsyncIterable<never> {
      throw new Error(LOCAL_GATE_DETAIL[gate ?? "phone"]);
    },
  };
  const leaderRuntime = (): LocalRuntime => localChoice?.runtime ?? "litert";
  const chain = (): ModelProvider[] => {
    // A CHOSEN WEB-LLM ROW TAKES THE `webllm` SLOT AND THE FALLTHROUGH STANDS DOWN (2026-09-13).
    // Both would be `WebLLMProvider`s, and two of them in one chain is two engines competing for one
    // GPU and a second multi-hundred-megabyte download nobody asked for. The chosen row IS the
    // web-llm brain in that case; there is nothing left for the fallthrough to catch.
    const leaderIsWebllm = Boolean(localLeader) && leaderRuntime() === "webllm";
    const local = localProviders({
      ...(localLeader && leaderRuntime() === "litert" ? { litert: localLeader } : {}),
      ...(localLeader && leaderRuntime() === "transformers" ? { transformers: localLeader } : {}),
      ...(leaderIsWebllm ? { webllm: localLeader as ModelProvider } : webllmFits ? { webllm } : {}),
    });
    return local.length ? local : [refusedLocal];
  };

  /** What the ONE "Local AI" card shows: the leader, unless this browser cannot run it at all. */
  const preferredLocal = async (): Promise<{ provider: ModelProvider; readiness: Readiness }> => {
    const localChain = chain();
    const first = localChain[0] as ModelProvider;
    const readiness = await readinessOf(first, { ready: false, reason: "unsupported" });
    const cannotRunHere = !readiness.ready && readiness.reason === "unsupported";
    if (!cannotRunHere || localChain.length === 1) return { provider: first, readiness };
    const second = localChain[1] as ModelProvider;
    return { provider: second, readiness: await readinessOf(second, { ready: false, reason: "unsupported" }) };
  };
  if (!localLeader) stubs.push("Local AI is web-llm only — VITE_LITERT_MODEL_BASE is off");
  if (!onnxBase) stubs.push("no local vision brain — VITE_ONNX_MODEL_BASE is off, so no ONNX row is offered");
  const deviceStore = new IndexedDbDeviceKeyStore();

  opts.onStep("runtime", "active", "starting");

  // ── WHAT THE OTHER BUILDERS ARE MAKING, WIRED AS SOON AS IT EXISTS ──────────────────────────────
  const fsExports = agentFsExports as unknown as Record<string, unknown>;
  const runtimeExports = agentRuntimeExports as unknown as Record<string, unknown>;

  /**
   * The factory is taken rather than called, because what the runtime gets is a DELEGATING ops
   * object (`src/companion/git.ts`): status, diff and commit are the package's own, and clone, push,
   * pull and fetch ask the companion store for a road on every call. That is what makes a companion
   * that arrives after boot — the ordinary case, since it is started by hand in a terminal — work
   * without rebuilding the tool table and dropping every pane's listener.
   */
  const createGitOpsFn = fsExports.createGitOps as
    | ((fs: AgentFs, root: string, opts?: { remote?: GitRemote }) => AgentGitOps)
    | undefined;
  const git =
    typeof createGitOpsFn === "function"
      ? (companionGitOps(createGitOpsFn, fs, DEFAULT_WORKSPACE, companionGitRemote) as unknown as GitOps)
      : null;
  if (!git) stubs.push("no git tools — @00/agent-fs does not export createGitOps yet");

  const workspaceIndex =
    callIfExported<WorkspaceIndex>(runtimeExports, "createWorkspaceIndex", [fs]) ??
    callIfExported<WorkspaceIndex>(fsExports, "createWorkspaceIndex", [fs]);
  if (!workspaceIndex) stubs.push("no offline retrieval — no package exports createWorkspaceIndex yet");

  // A5 / B7: with a real shell, `bash` stops answering 127 on every call while the prompt claims the
  // agent can run commands.
  const shell = loadPowerShell(fs, () => ({ id: profile.id, displayName: profile.displayName })) ?? undefined;
  if (!shell) stubs.push("bash answers 127 — src/power exports no shell yet");

  /**
   * B17: hosts a tool may reach without asking. The lists are the person's (settings); the
   * enforcement is the package's. An EMPTY list is still a policy — it is what makes `http_get`
   * exist at all, with every host a `confirm` — and it is the only safe default for an agent in
   * someone's browser. `allowPost` is the same for the tool that SENDS, and it is deliberately never
   * read off `allow` (see the field's note in @00/agent-runtime's api.ts).
   *
   * `proxy` is the second road to the SAME url, not a wider policy: the allow list still decides what
   * is asked about, and the proxy is dialled only after the browser has refused the direct read
   * (`proxyUrlFor`, and the note above it). `http_post` never takes it.
   *
   * THE ARRAYS ARE MUTATED, NEVER REPLACED (`syncNetworkPolicy`, and `saveSettings` below), and that
   * is the whole mechanism behind a sticky approval. The tool table is built once, at boot, and the
   * tools hold THIS object; `hostAllowed` re-reads `policy.allow` on every call. So a host the
   * person approves in the dialog is on the list before the next tool call asks, with no rebuilt
   * runtime and no dropped listeners. Assigning a fresh array here would leave every tool holding
   * the old one.
   */
  const network: NetworkPolicy = { allow: [], allowPost: [], proxy: companionOrSiteProxy };
  syncNetworkPolicy(network, settings);
  const secretNames = await vault.list().catch(() => [] as string[]);

  const secrets: SecretsAccess = {
    names: () => vault.list().catch(() => [] as string[]),
    get: async (name) => (vault.unlocked ? await vault.get(name).catch(() => null) : null),
  };

  // One options object, one place. `fullTools` grew every one of these fields the same day this
  // wiring did (`index` → search_workspace, `secrets` → list_secrets, `network` → http_get), so what
  // is passed here is exactly what the agent can do.
  const tools: Tool[] = fullTools({
    fs,
    workspace: DEFAULT_WORKSPACE,
    secrets,
    network,
    /**
     * WHO THE AGENT IS goes in as a GETTER, for the same reason the context block above is one: the
     * display name is edited while the app is open (Settings → Looks), and `profile` here is the
     * mutable object `updateProfile` writes through — so a tool built at boot with a copy of the name
     * would assign work to a name the person has since changed. The id never moves, which is why it
     * is the id `whoDoesIt` compares.
     *
     * There is no `owner` name to give: this app knows what the AGENT is called and has never asked
     * the person their own name, so a task assigned back to them carries the engine's `operator`
     * marker — which is the word the Mac already reads as "the human who owns this agent".
     */
    tasks: { agent: () => ({ id: profile.id, displayName: profile.displayName }) },
    ...(git ? { git } : {}),
    ...(shell ? { shell } : {}),
    ...(workspaceIndex ? { index: workspaceIndex } : {}),
  });

  /**
   * `publish_site`, PUSHED ON TOP of `fullTools()` rather than passed into it.
   *
   * The package builds the tools every host has; this one is the browser's own, it needs this
   * origin's site ref, its link key and its approvals queue, none of which `@00/agent-runtime` knows
   * about, so it is registered here beside the wiring, exactly as the prompt paragraph that mentions
   * it is conditional on the name being in `toolNames`.
   */
  tools.push(publishSiteTool(sitePublishDoor));

  /**
   * THE RUNTIME'S CONTEXT BLOCK, HELD AND MUTABLE — the road a SURFACE's context takes (2026-09-11).
   *
   * `AgentRuntime.runOne` spreads `opts.context` on every run, so what this object says at the
   * moment a turn starts is what the system prompt carries. That is the only per-run context seam
   * the frozen contract offers (`RunOptions` has `prompt`, `workspace`, `model`, `brain`, `tools`,
   * `maxSteps`, `sessionId`, `signal` and nothing else) — and it is the RIGHT one: the landing
   * page's section map is a fact about where the agent is standing, not a sentence the person
   * typed, and it used to be prepended to their first message, where it became the thread's title
   * and sat in the transcript as their own words (QA pass, 2026-09-11).
   *
   * `embed/src/brain-impl.ts` has done exactly this since the embed had a brain; this is the same
   * mechanism on the app's side of the wall.
   */
  let surfaceContext: string | undefined;
  const contextBlock: { secretNames: string[]; shell?: "browser"; readonly extra?: string } = {
    secretNames,
    /**
     * WHICH SHELL THE PROMPT DESCRIBES, and until today it described the wrong one (2026-09-18).
     *
     * `ContextManagerOptions.shell` defaults to `"none"`, and with a `bash` tool registered that
     * renders "there is no real shell in this browser. `bash` will tell you so, by name" — in front
     * of an agent that HAS a real shell, a real `node` and a real `npm install`. An agent living in
     * the Mini duly worked the runtime out by trial and wrote its own (half wrong) notes about it.
     * `"browser"` is the paragraph that is true here, and it brings the "This runtime" section with
     * it. Set only when a shell was actually loaded, because the two must never disagree.
     */
    ...(shell ? { shell: "browser" as const } : {}),
    /**
     * TWO SENTENCES SHARE THE ONE `extra` SLOT, so it is a GETTER rather than a field: the surface's
     * own context (above) and THE LANGUAGE THE MODEL MUST ANSWER IN (src/i18n/i18n.ts). Read again
     * on every run because the runtime spreads `opts.context` once per turn, which is what lets a
     * language chosen in Settings reach the very next answer with no subscription, no rebuild of the
     * runtime and nothing to keep in step. English contributes nothing, and a surface that never
     * called `setRunContext` contributes nothing, and when both say nothing `extra` is absent.
     */
    get extra(): string | undefined {
      const lines = [surfaceContext, answerLanguageLine() ?? undefined].filter(
        (line): line is string => Boolean(line),
      );
      return lines.length ? lines.join("\n\n") : undefined;
    },
  };

  const runtime: AgentRuntime = createAgentRuntime({
    fs,
    providers: chain(),
    tools,
    askPermission: opts.askPermission,
    trust: "full",
    origin: typeof location === "undefined" ? "local" : location.origin,
    context: contextBlock,
    // The loop's half of the same two facts: `${secret:NAME}` is resolved (and redacted back out of
    // every output) by the one place that sees every call, and the policy the network tool enforces
    // is the one the runtime was built with.
    secrets,
    network,
  });
  opts.onStep("runtime", "done", `${tools.length} tools`);

  const buildProviders = async (): Promise<ProviderHandle[]> => {
    const out: ProviderHandle[] = [];

    const chosenLocal = await preferredLocal();
    out.push({ id: "local", peer: "local", provider: chosenLocal.provider, readiness: chosenLocal.readiness });

    const unlocked = vault.unlocked;
    /**
     * WHAT THE VAULT CAN SAY WHILE IT IS SHUT — whether there is one at all, and the names inside it
     * (2026-09-24). Every peer below used to answer "unlock your vault" for any vault that was not
     * open, including one that did not exist and one that held nothing of theirs; `sealedNeed` asks
     * the names instead, so "unlock" is only said where unlocking would make the brain answer.
     */
    const vaultFacts: VaultFacts = {
      exists: (await vault.kind().catch(() => null)) !== null,
      unlocked,
      sealed: await vault.list().catch(() => [] as string[]),
    };

    // ── THE SPONSORED PEER'S TWO ROADS (2026-09-18) ───────────────────────────────────────────────
    //
    // A PERSON signed in at sponsoredtokens.com spends the public pool on a token of their own, and
    // that token is sealed in the vault; an APP's device registration signs instead. The person's
    // road wins when there is one, because it is the one somebody pressed a button for.
    //
    // THE TOKEN IS READ THROUGH A FUNCTION, not read out here, and that is the whole reason a vault
    // opening makes this brain answer: the transport re-reads on every call, so the tick the vault
    // opens is the tick the token is there, with nothing rebuilt in between. What a shut vault does
    // change is the LINE ON SCREEN, which is why the readiness below is answered here rather than by
    // a transport that can only say "no token": "unlock your vault" is a thing a person can act on
    // and "sign in" is not, when they already have.
    const sponsoredPerson = settings.sponsored?.person;
    const appId = settings.sponsored?.appId;
    // THE POOL'S OWN CATALOGUE, and why an empty one was a brain that could not answer. A person's
    // token spends the POOL only: an id that is not the pool's is refused `403
    // person_token_pool_only`, and the empty `model` an empty catalogue produces is not a request
    // either. `lib/sponsored-models.ts` reads the list through the door that resolves the caller,
    // falls back to the public region list, and caches per token — so this await is one fetch after
    // a sign-in and nothing at all on the rebuilds that follow. Every row it answers with carries
    // the `sponsored/` prefix, which is what makes an id the pool's; the app road below is handed an
    // empty catalogue and never meets one.
    const personToken = sponsoredPerson && unlocked ? await vault.get("sponsored.personToken").catch(() => "") : "";
    const poolRows = personToken ? await sponsoredCatalog(sponsoredOrigin(), personToken) : [];
    const sponsored = sponsoredPerson
      ? sponsoredProvider({
          personToken: async () => (vault.unlocked ? await vault.get("sponsored.personToken").catch(() => "") : ""),
          catalog: poolRows,
          // The person's own choice among the pool's rows, then the preferred one, then the first
          // the pool named. Never an id this app made up: `pickSponsoredModel` picks only from what
          // came back, answers `""` for a pool that named nothing, and answers the ROW's prefixed id
          // so that a choice remembered in its older bare spelling is not stranded.
          defaultModel: pickSponsoredModel(settings.sponsored?.model, poolRows),
          // WHAT THE ANSWER SAID IS LEFT, posted where a screen can hear it. The provider reads the
          // pool's `x-sponsored-*` headers off every answer; `lib/sponsored-balance.ts` is the seam
          // that carries them to `state/sponsored.ts` without this file importing a store.
          onBalance: noteSponsoredBalance,
          // AND WHY IT SAID NO, through the same kind of seam: a weekly budget that is spent is a
          // sentence a person can act on, and `lib/sponsored-refusal.ts` is what carries the pool's
          // own code to the store that words it.
          onRefusal: noteSponsoredRefusal,
        })
      : appId
        ? sponsoredProvider({
            appId,
            deviceKeyStore: deviceStore,
            catalog: [],
            onBalance: noteSponsoredBalance,
            onRefusal: noteSponsoredRefusal,
          })
        : null;
    // A person whose vault is shut: `unlock` when their token is sealed in it, the sign-in again when
    // it is not (or when there is no vault for it to be in).
    const sponsoredNeed = sponsoredPerson && !unlocked ? sealedNeed(vaultFacts, "sponsored.personToken", "sign-in") : null;
    out.push({
      id: "sponsored",
      peer: "sponsored",
      provider: sponsored,
      readiness: sponsoredNeed
        ? { ready: false, reason: "credential", detail: needDetail("sponsored", sponsoredNeed) }
        : await readinessOf(sponsored, {
            ready: false,
            reason: "credential",
            detail: "needs a sponsored tokens sign-in",
          }),
      ...(sponsoredNeed ? { need: sponsoredNeed } : {}),
    });

    const obToken = unlocked ? await vault.get("overblast.deviceToken").catch(() => "") : "";
    const ob = settings.overblast;
    const overblast =
      ob?.baseUrl && obToken
        ? overblastProvider({
            baseUrl: ob.baseUrl,
            token: obToken,
            catalog: catalogFor(ob.model),
            // `X-Region` on every request when this agent is pinned; nothing at all for global.
            ...(profile.modelRegion ? { region: profile.modelRegion } : {}),
          })
        : null;
    // NO PROVIDER IS A MISSING TOKEN, and a token comes from the connect flow — which creates or
    // opens the vault itself at its step 5. So the only case that is NOT a sign-in is a shut vault
    // that holds this browser's token: then opening it is the whole step.
    const overblastNeed = overblast
      ? null
      : ob?.baseUrl
        ? sealedNeed(vaultFacts, "overblast.deviceToken", "sign-in")
        : "sign-in";
    out.push({
      id: "overblast",
      peer: "overblast",
      provider: overblast,
      readiness: await readinessOf(overblast, {
        ready: false,
        reason: "credential",
        detail: needDetail("overblast", overblastNeed ?? "sign-in"),
      }),
      ...(overblastNeed ? { need: overblastNeed } : {}),
    });

    const byok = settings.byok;
    const byokKey = byok && unlocked ? await vault.get(byokSecretName(byok.vendor)).catch(() => "") : "";
    const byokInstance =
      byok && byokKey
        ? byokProvider({
            vendor: byok.vendor,
            apiKey: byokKey,
            baseUrl: byok.baseUrl || (byok.vendor === "custom" ? "" : BYOK_BASE_URLS[byok.vendor]),
            catalog: catalogFor(byok.model),
          })
        : null;
    // A pasted key: `unlock` when it is sealed in a shut vault, `create` when there is no vault to
    // paste it into, and otherwise the card's own form ("needs a key"), which is what it always was.
    const byokNeed = byokInstance ? null : sealedNeed(vaultFacts, byok ? byokSecretName(byok.vendor) : "", null);
    out.push({
      id: byok ? `byok:${byok.vendor}` : "byok",
      peer: "byok",
      provider: byokInstance,
      readiness: await readinessOf(byokInstance, {
        ready: false,
        reason: "credential",
        detail: byokNeed ? needDetail("byok", byokNeed) : "needs a key",
      }),
      ...(byokNeed ? { need: byokNeed } : {}),
    });

    out.push(await macBrainHandle(vault, vaultFacts));

    return out;
  };

  /**
   * The router's input list, in the order it should try them.
   *
   * The list is never empty: `local` is always constructible, and a runtime with no provider throws.
   */
  const refreshBrains = async (): Promise<ProviderHandle[]> => {
    const handles = await buildProviders();
    const usable = handles.filter((h) => h.provider);
    const chosen =
      settings.selected === "auto"
        ? [...usable.filter((h) => h.readiness.ready), ...usable.filter((h) => !h.readiness.ready)]
        : usable.filter((h) => h.id === settings.selected || h.peer === settings.selected);
    // The local peer expands back into its ordered pair here: the CARD shows one brain, the router
    // gets both, so a LiteRT that turns out to be unusable mid-session falls through to WebLLM.
    const localChain = chain();
    const providers = chosen.flatMap((h) => (h.peer === "local" ? localChain : h.provider ? [h.provider] : []));
    // `setProviders` rather than a rebuilt runtime (contract revision 2026-09-10): the listeners the
    // panes took at mount survive, and a run in flight finishes on the brain it started with.
    runtime.setProviders(providers.length ? providers : localChain);
    return handles;
  };

  // 5. Local AI's boot line — the readiness of the local provider, verbatim, never a guess.
  opts.onStep("local-ai", "active");
  const localReadiness = (await preferredLocal()).readiness;
  if (localReadiness.ready) opts.onStep("local-ai", "done", "ready");
  else if (localReadiness.reason === "unsupported") opts.onStep("local-ai", "failed", "unsupported here");
  else if (localReadiness.reason === "download") opts.onStep("local-ai", "done", "not downloaded yet");
  else opts.onStep("local-ai", "done", localReadiness.detail ?? "not loaded");

  await refreshBrains();

  return {
    fs,
    profile,
    runtime,
    vault,
    async updateProfile(patch) {
      let raw: Record<string, unknown> = {};
      try {
        raw = JSON.parse(await fs.readText("profile.json")) as Record<string, unknown>;
      } catch {
        /* no readable profile (a MemoryFs that never scaffolded): the patch is then the file */
      }
      const next = { ...raw };
      if (patch.displayName !== undefined) next.displayName = patch.displayName;
      if (patch.avatar !== undefined) next.avatar = serialiseAvatarChoice(patch.avatar);
      const region = patch.modelRegion !== undefined ? pinnedModelRegion(patch.modelRegion) : undefined;
      if (patch.modelRegion !== undefined) {
        if (region) next.modelRegion = region;
        else delete next.modelRegion;
      }
      await fs.writeFile("profile.json", `${JSON.stringify(next, null, 2)}\n`);
      // The object every caller already holds is updated in place, so a pane that kept a reference
      // to `agent.profile` does not go on showing the old name.
      if (patch.displayName !== undefined) profile.displayName = patch.displayName;
      if (patch.avatar !== undefined) profile.avatar = patch.avatar;
      if (patch.modelRegion !== undefined) {
        if (region) profile.modelRegion = region;
        else delete profile.modelRegion;
        // The Overblast brain carries the region on every request, so it is rebuilt with the new one.
        await refreshBrains();
      }
      return profile;
    },
    setRunContext(text) {
      surfaceContext = text?.trim() ? text.trim() : undefined;
    },
    providers: buildProviders,
    refreshBrains,
    settings: () => settings,
    async saveSettings(next) {
      settings = next;
      // The tools hold the policy OBJECT, so the lists are refilled rather than rebuilt: this is
      // what makes a host the person just approved reachable on the very next tool call.
      syncNetworkPolicy(network, next);
      await kvSet(SETTINGS_KEY, next);
      await refreshBrains();
    },

    async vaultKind() {
      const kind = await vault.kind();
      return kind === "prf" ? "passkey" : kind;
    },
    passkeyPossible: () => webauthnAvailable(),
    async createVaultWithPassword(password) {
      await vault.createWithPassword(password);
      await refreshBrains();
    },
    async createVaultWithPasskey() {
      // The WebAuthn ceremony belongs to the app — the runtime package has no DOM. It hands the
      // vault the 32 bytes and never sees them again.
      const cred = await createPrfCredential(profile.displayName);
      if (!cred) throw new Error("This device's passkey will not hand back a secret. Use a password.");
      const secret = await getPrfSecret(cred.credentialId);
      if (!secret) throw new Error("The passkey did not return its secret. Use a password.");
      await vault.createWithPrf(secret);
      await kvSet(CREDENTIAL_KEY, cred.credentialId);
      await refreshBrains();
    },
    async unlockVault(password) {
      try {
        const kind = await vault.kind();
        if (kind === "prf") {
          const credentialId = await kvGet<string>(CREDENTIAL_KEY);
          if (!credentialId) throw new Error("This browser has forgotten which passkey holds the vault.");
          const secret = await getPrfSecret(credentialId);
          if (!secret) return false;
          await vault.unlockWithPrf(secret);
        } else {
          await vault.unlockWithPassword(password ?? "");
        }
        await refreshBrains();
        return true;
      } catch {
        // A wrong password and a damaged file are indistinguishable under AES-GCM, and both mean the
        // same thing to the person: still locked.
        return false;
      }
    },

    async registerSponsoredDevice(appId) {
      const device = await registerDevice({ appId, store: deviceStore });
      settings = { ...settings, sponsored: { ...(settings.sponsored ?? {}), appId, deviceId: device.deviceId } };
      await kvSet(SETTINGS_KEY, settings);
      await refreshBrains();
      return { deviceId: device.deviceId };
    },

    async exportBundleFile(passphrase, choices) {
      // The default rules first (the four classes plus the person's own `.00ignore`), then the one
      // exception this app adds. Building the matcher here rather than inside the predicate keeps the
      // `.00ignore` read to once per export instead of once per path.
      const base = fullModeInclude(await ignoreMatcherFor(fs));
      const include = includeForExport(base, choices?.carrySecrets === true);
      const bytes = await exportBundle(fs, { secret: passphrase, host: "browser", include });
      return new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/octet-stream" });
    },
    async importBundleFile(file, passphrase) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await importBundleInto(fs, bytes, { secret: passphrase });
      await kvSet(AGENT_ID_KEY, result.manifest.agentId);
      // Reported from what was WRITTEN, never from what the sender believed it sent: a bundle made
      // before the tick existed, or by an engine, is answered honestly either way.
      return { agentId: result.manifest.agentId, vaultTravelled: result.written.includes(VAULT_FILE) };
    },

    localProgress: () => localPct,

    localBrain: () => ({ choice: localChoice, base: litertBase, available: Boolean(localLeader), gate }),
    localCatalog: (force = false) => loadLiteRtCatalog({ modelBaseUrl: litertBase, force }),
    async localRowReadiness(row) {
      // A provider is a small object until something asks it to load — building one per row is how
      // "is it already downloaded" is answered honestly, from the same Cache Storage key the real
      // download would write. Lazily, at the caller's pace: seven of these on one screen is seven
      // cache lookups, not seven requests. The runtime branch is `makeLocal`'s, so a row's answer
      // comes from the cache the runtime that would load it actually writes to.
      const host = baseFor(row.runtime);
      if (!host) return { ready: false, reason: "unsupported", detail: "no model host is configured" };
      const probe = makeLocal({ id: row.id, assetFile: row.assetFile, base: host, family: row.family, runtime: row.runtime }, true);
      return readinessOf(probe, { ready: false, reason: "unsupported" });
    },
    async chooseLocalModel(row, base) {
      const next: LocalModelChoice = {
        id: row.id,
        assetFile: row.assetFile,
        base: base || baseFor(row.runtime),
        family: row.family,
        label: row.label,
        ...(row.runtime ? { runtime: row.runtime } : {}),
      };
      // The GPU first: the old model is compiled and holding memory, and the new one is about to ask
      // for the same memory. `unload` is optional on the contract, so it is called as one — and it is
      // the LEADER that is released, whichever of the two runtimes it turned out to be.
      await localLeader?.unload?.();
      localChoice = next;
      localLeader = makeLocal(next);
      settings = withLocalModel(settings, next);
      await kvSet(SETTINGS_KEY, settings);
      await refreshBrains();
    },
    async forgetLocalModel(row) {
      const wasChosen = localChoice?.id === row.id;
      // THE GPU FIRST, AND ONLY IF IT IS HOLDING THIS ROW. `unload()` on the leader when the leader
      // is a different model would give back memory nobody asked about; `clearCache()` on the
      // provider below unloads its own engine anyway, which is what makes the delete safe.
      if (wasChosen) await localLeader?.unload?.();
      // THE BYTES, THROUGH THE RUNTIME THAT WROTE THEM. A provider built for this row is the only
      // thing that knows the cache name and the keys — `makeLocal`'s branch, so a row's bytes are
      // deleted out of the same place its download would have written them. `clearCache` is not on
      // the frozen `ModelProvider` contract, so it is asked for as a duck-type: a runtime that has
      // no way to forget simply forgets nothing, and the rest of this still happens.
      const host = baseFor(row.runtime);
      const forgettable = host
        ? (makeLocal({ id: row.id, assetFile: row.assetFile, base: host, family: row.family, runtime: row.runtime }) as {
            clearCache?: () => Promise<boolean>;
          } | null)
        : null;
      await forgettable?.clearCache?.();
      // THE LATCH. A row whose bytes are gone cannot be the row that crashed this browser twice, and
      // leaving the count would mean a fresh download arriving pre-refused.
      await resetLocalLoadCrashes(row.id);
      // AND THE CHOICE, if this was it — the same replacement the boot makes for a stale one, so
      // there is one road to "this device's default" rather than two that can disagree.
      if (wasChosen) {
        localChoice = onPhone ? phoneDefault() : null;
        // On a gated device there is no leader to rebuild — `refusedLocal` is the whole of the
        // chain there, and building one would be the download the gate exists to prevent.
        localLeader = gate ? null : makeLocal(localChoice);
        settings = withLocalModel(settings, localChoice);
        await kvSet(SETTINGS_KEY, settings);
      }
      await refreshBrains();
    },
    async unloadLocal() {
      await Promise.all(chain().map(async (p) => p.unload?.()));
      localPct = null;
    },
    stopLocalLoads() {
      for (const p of chain()) p.abortLoad?.();
    },

    workspaceIndex,
    freshlyCreated,
    stubs,
  };
}

/** Exported for the Files pane, which wants one walk it can fold into a tree in a single pass. */
export async function walkAll(fs: AgentFs, root = "", maxEntries = 5000): Promise<{ path: string; stat: FsStat }[]> {
  const out: { path: string; stat: FsStat }[] = [];
  for await (const entry of fs.walk(root, { maxEntries })) out.push(entry);
  return out;
}
