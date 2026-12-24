import { computed, ref, shallowRef } from "vue";
import { bootFailed, bootProgress, initialBootSteps, setStep, shellReady, type BootStep, type StepId, type StepState } from "../lib/boot-steps.js";
import { requestPersistence, type DurabilityReport } from "../lib/durability.js";
import { createOwnedAgent, type OwnedAgent, type OwnedProfile, type ProfilePatch } from "../runtime/bootstrap.js";
import { avatarChoiceOrDefault, type AvatarChoice } from "../avatars/choice.js";
import { askPermission } from "./approvals.js";

const steps = ref<BootStep[]>(initialBootSteps());
const agentRef = shallowRef<OwnedAgent | null>(null);
/**
 * The profile, held apart from the agent so that a change to it REPAINTS.
 *
 * `agentRef` is a `shallowRef` — the agent holds a runtime, a vault and a filesystem, and making
 * those deeply reactive would be Vue proxying a WebGPU pipeline. But the name and the face are
 * edited while the app is open (Settings → Appearance), and a `computed` over a shallow ref cannot
 * see a field change underneath it. So the profile is its own ref, written by `saveProfile`, and
 * `OwnedAgent.profile` is mutated in step with it for the panes that hold the agent itself.
 */
const profileRef = ref<OwnedProfile | null>(null);
const durability = ref<DurabilityReport | null>(null);
const failure = ref<string | null>(null);
let booting: Promise<OwnedAgent> | null = null;

export const bootSteps = computed(() => steps.value);
export const progress = computed(() => bootProgress(steps.value));
export const ready = computed(() => shellReady(steps.value) && agentRef.value !== null);
export const blocked = computed(() => bootFailed(steps.value));
export const bootError = computed(() => failure.value);
export const agent = computed<OwnedAgent | null>(() => agentRef.value);
export const profile = computed<OwnedProfile | null>(() => profileRef.value);
/** The face every surface draws — the profile's, or the mark while there is no agent yet. */
export const avatarChoice = computed<AvatarChoice>(() => avatarChoiceOrDefault(profileRef.value?.avatar));
export const persistence = computed(() => durability.value);
export const stubs = computed(() => agentRef.value?.stubs ?? []);

export function markStep(id: StepId, state: StepState, detail?: string): void {
  steps.value = setStep(steps.value, id, state, detail);
}

/**
 * Idempotent: a second call while the first is in flight joins it. Vue's dev-mode double mount and a
 * hot reload both do exactly that, and scaffolding an agent twice would be a second agent.
 */
export function boot(identity?: { displayName: string; emoji: string }): Promise<OwnedAgent> {
  if (agentRef.value) return Promise.resolve(agentRef.value);
  if (booting) return booting;
  booting = (async () => {
    try {
      const owned = await createOwnedAgent({
        identity,
        askPermission,
        onStep: (id, state, detail) => markStep(id, state, detail),
      });
      agentRef.value = owned;
      profileRef.value = { ...owned.profile };
      if (owned.freshlyCreated) durability.value = await requestPersistence();
      return owned;
    } catch (err) {
      failure.value = err instanceof Error ? err.message : String(err);
      markStep("workspace", "failed", failure.value);
      throw err;
    } finally {
      booting = null;
    }
  })();
  return booting;
}

/** After a Restore, everything downstream of the filesystem has to be built again. */
export function forgetAgent(): void {
  agentRef.value = null;
  profileRef.value = null;
  steps.value = initialBootSteps();
  failure.value = null;
}

/**
 * Write a name or a face into `profile.json`, and repaint everything drawing it.
 *
 * It BOOTS if it has to: the avatar gallery at `/avatars` is a screen that deliberately starts no
 * agent (`Root.vue`), and "Use this face" there is still a real choice that has to land in a real
 * profile. Pressing a button is a fine moment to start an agent; loading a page of pictures is not.
 */
export async function saveProfile(patch: ProfilePatch): Promise<OwnedProfile> {
  const owned = agentRef.value ?? (await boot());
  const next = await owned.updateProfile(patch);
  profileRef.value = { ...next };
  return next;
}

/** Choose the agent's face. A thin name over `saveProfile`, because that is what every caller means. */
export function setAvatarChoice(choice: AvatarChoice): Promise<OwnedProfile> {
  return saveProfile({ avatar: choice });
}

export async function checkPersistence(): Promise<DurabilityReport> {
  const report = await requestPersistence();
  durability.value = report;
  return report;
}
