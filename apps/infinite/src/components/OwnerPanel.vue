<script setup lang="ts">
/**
 * The owner's controls for a claimed app — origins, knowledge, messages, notifications, workspace, purse.
 *
 * SIX SECTIONS, IN THE ORDER A PERSON MEETS THEM. Addresses first, because an origin that is not
 * allowed makes every other section moot; then the knowledge the agent publishes; then the messages
 * that come back; then notifications; then the Overblast workspace, which is where a business's own
 * brain, knowledge and inbox come from; then the purse link, which is last because it is the only one
 * that is about money and the only one that is optional in every sense.
 *
 * THE WORKSPACE IS NOT A FIELD ANY MORE (§OB1, 2026-09-17). There was a text box here that wrote an
 * `overblastCid` straight into the app's row, and the deployed worker now refuses it by name
 * (`409 link_needs_workspace`): a link spends a workspace's credits, so its owner OFFERS it from the
 * console and this owner ACCEPTS it here, in the one browser that holds the link key. What the section
 * draws is `state/workspace-link.ts`'s single value, and the workspace's NAME is the point of the
 * pending card — it is what lets an owner say "that is not mine" to an offer they never asked for.
 *
 * AND ONE BUTTON THAT SKIPS THE DANCE (website chat phase 2, 2026-09-25): "Move this agent to my
 * workspace", offered when this browser is signed in to Overblast with a workspace chosen. The same
 * person owns both ends, so one press signs with the agent's key and sends their session, and the agent
 * becomes the workspace's website chat with the snippet on the site unchanged. Offer-then-accept stays
 * for two different people.
 *
 * THE MESSAGES THEMSELVES MOVED (2026-09-11). They are conversations now, in Settings → Inbox
 * (`InboxPane.vue`), and this pane keeps only a sentence pointing at them: draining marks items
 * DELIVERED at the worker, so exactly one pane in the app may do it, and the pane that does it is the
 * one built to read them. What stays here is what is ABOUT the app rather than about a visitor —
 * addresses, published knowledge, notifications and the purse link.
 *
 * EVERY REFUSAL IS PRINTED WITH ITS CODE. `stale_signature` means a clock, `not_claimed` means claim
 * first, `too_large` means delete a file, `dev_origin` means a localhost origin cannot be proved from
 * the internet: five different next moves, and a single "something went wrong" would hide all of them.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { pushPossible, pushRefusal } from "../registry/push.js";
import { moveOffered } from "../registry/overblast-link.js";
import { overblastJwt, overblastSignedIn } from "../state/overblast-account.js";
import { activateWorkspaceId, activateWorkspaceName } from "../state/activate-brain.js";
import {
  acceptWorkspaceOffer,
  moveToWorkspace,
  refreshWorkspaceLink,
  withdrawWorkspaceLink,
  workspaceLink,
  workspaceLinkBusy,
  workspaceLinkMinutes,
  workspaceOfferUrl,
} from "../state/workspace-link.js";
import {
  isClaimed,
  openOwnerPanel,
  previewPublicBundle,
  publicBundlePreview,
  publishPublicBundle,
  registryApp,
  registryBusy,
  registryCard,
  registryError,
  registryNotice,
  registryOrigins,
  registryPush,
  removePush,
  saveLink,
  setOriginStatus,
  subscribeBrowser,
  unpublishPublicBundle,
  verifyOrigin,
  pushIsSending,
  registryVapidKey,
} from "../state/registry.js";

const { t, tn } = useT();

const stAppId = ref("");

const bundle = computed(() => publicBundlePreview.value);
// Both read the key off the app card, so the button turns real the moment a registry publishes one —
// no rebuild, no env var. The env var is only the fallback for a worker too old to answer the field.
const pushSentence = computed(() => pushRefusal(registryVapidKey.value));
const canSubscribe = computed(() => pushPossible(registryVapidKey.value));

onMounted(async () => {
  await openOwnerPanel();
  // Not part of `openOwnerPanel`, which belongs to `state/registry.ts`: the link store reads that
  // module's client, and having it reach back would be a cycle between two stores.
  await refreshWorkspaceLink();
});

const link = computed(() => workspaceLink.value);
const linkName = computed(() =>
  link.value.state === "offered" || link.value.state === "expired" || link.value.state === "linked"
    ? link.value.workspaceName
    : null,
);
const linkedSince = computed(() => {
  if (link.value.state !== "linked" || !link.value.since) return null;
  const at = new Date(link.value.since);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
});
const linkProblem = computed(() => (link.value.state === "refused" ? link.value : null));
/** "Move this agent to my workspace" is offered (see `moveOffered`), and the workspace it would go to. */
const canMove = computed(() => moveOffered(link.value, overblastSignedIn.value, activateWorkspaceId.value));
const moveTo = computed(() => activateWorkspaceName.value ?? t("your workspace"));
const moveNow = () =>
  moveToWorkspace({ computerId: activateWorkspaceId.value, workspaceName: activateWorkspaceName.value, jwt: () => overblastJwt() });
const movedTo = computed(() => (link.value.state === "moved" ? link.value.workspaceName : null));

/** `unknown` is "nothing read yet", and it draws the same invitation as "no link" rather than a spinner. */
const linkIdle = computed(() => link.value.state === "none" || link.value.state === "unknown");

const originIcon = (status: string) =>
  status === "verified" ? "shield-check" : status === "blocked" ? "x" : status === "allowed" ? "circle-check" : "alert-triangle";
</script>

<template>
  <div class="space-y-6">
    <p v-if="registryNotice" class="panel px-3 py-2 text-[11px] text-[var(--color-phosphor)] leading-relaxed">
      {{ registryNotice }}
    </p>
    <p v-if="registryError" class="panel px-3 py-2 text-[11px] text-[var(--color-amber)] leading-relaxed">
      {{ registryError.message }}
      <span class="opacity-60 font-mono">({{ registryError.code }})</span>
    </p>

    <p v-if="!isClaimed" class="panel px-3 py-3 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
      This app is <strong>{{ registryCard?.status ?? registryApp?.status }}</strong>. Claim it from
      the panel on the site itself — its admin flow opens this app with a one-time link — and the
      controls below start working.
    </p>

    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">Addresses</h2>
      <div class="panel px-3 py-3 space-y-3">
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          Only these addresses may run your agent. Someone pasting your snippet on their own site
          lands here as <em>requested</em>, and stays there until you say otherwise.
        </p>
        <div v-if="registryOrigins.length === 0" class="text-[11px] text-[var(--color-ink-dim)]">
          Nothing listed yet.
        </div>
        <div v-for="row in registryOrigins" :key="row.origin" class="space-y-1.5">
          <div class="flex items-start gap-2">
            <TablerIcon :name="originIcon(row.status)" :size="13" class="mt-0.5 shrink-0" />
            <div class="min-w-0 flex-1">
              <div class="text-[11px] break-all">{{ row.origin }}</div>
              <div class="text-[10px] text-[var(--color-ink-dim)]">{{ row.status }} · added by {{ row.addedBy }}</div>
            </div>
          </div>
          <div class="flex gap-1.5">
            <button
              type="button"
              class="ia-btn h-7 px-2 text-[10px]"
              :disabled="registryBusy || row.status === 'allowed' || row.status === 'verified'"
              @click="setOriginStatus(row.origin, 'allowed')"
            >
              Allow
            </button>
            <button
              type="button"
              class="ia-btn h-7 px-2 text-[10px]"
              :disabled="registryBusy || row.status === 'blocked'"
              @click="setOriginStatus(row.origin, 'blocked')"
            >
              Block
            </button>
            <!-- `verified` is never set by hand: it is earned by the site file, and the worker
                 answers `bad_status` to anyone who types it. This button asks for the fetch. -->
            <button type="button" class="ia-btn h-7 px-2 text-[10px]" :disabled="registryBusy" @click="verifyOrigin(row.origin)">
              Verify
            </button>
          </div>
        </div>
      </div>
    </section>

    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">Published knowledge</h2>
      <div class="panel px-3 py-3 space-y-2">
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          Everything in <code class="font-mono">workspace/public/</code> — your persona and whatever
          you put beside it — and nothing else. Never memory, never projects, never sessions.
        </p>
        <ul v-if="bundle && bundle.files.length" class="space-y-0.5">
          <li v-for="f in bundle.files" :key="f.path" class="text-[10px] font-mono flex justify-between gap-2">
            <span class="truncate">{{ f.path }}</span>
            <span class="text-[var(--color-ink-dim)] shrink-0">{{ f.bytes }} B</span>
          </li>
        </ul>
        <p v-else class="text-[11px] text-[var(--color-ink-dim)]">
          Nothing in <code class="font-mono">workspace/public/</code> yet.
        </p>
        <p v-if="bundle && !bundle.ok && bundle.code === 'too_large'" class="text-[11px] text-[var(--color-amber)] leading-relaxed">
          That is {{ bundle.bytes }} bytes and the ceiling is {{ bundle.maxBytes }}. Remove something
          rather than trusting it to be trimmed — nothing here trims.
        </p>
        <div class="flex gap-1.5">
          <button type="button" class="ia-btn flex-1 h-8 text-[11px]" :disabled="registryBusy" @click="previewPublicBundle()">
            Re-read
          </button>
          <button
            type="button"
            class="ia-btn ia-btn-primary flex-1 h-8 text-[11px]"
            :disabled="registryBusy || !bundle?.ok"
            @click="publishPublicBundle()"
          >
            Publish
          </button>
          <button
            v-if="registryCard?.hasPublicBundle"
            type="button"
            class="ia-btn h-8 px-2 text-[11px]"
            :disabled="registryBusy"
            @click="unpublishPublicBundle()"
          >
            <TablerIcon name="trash" :size="13" />
          </button>
        </div>
      </div>
    </section>

    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">Messages</h2>
      <div class="panel px-3 py-3 space-y-2">
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          What visitors sent your agent is in <strong class="text-[var(--color-ink)]">Settings &rarr;
          Inbox</strong>, grouped into conversations &mdash; one per visitor, with the website, whatever
          contact they gave and the transcript from the panel on your site. Each one is filed in your
          agent's <code class="font-mono">escalations/</code> folder as it arrives, so it is yours even
          if this tab closes.
        </p>
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          The flat list that used to be here was the same queue read twice: two panes draining one
          inbox is two cursors over items the worker hands over exactly once.
        </p>
      </div>
    </section>

    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">Notifications</h2>
      <div class="panel px-3 py-3 space-y-2">
        <p v-if="pushSentence" class="text-[11px] text-[var(--color-amber)] leading-relaxed">{{ pushSentence }}</p>
        <!-- The key exists, so subscribing is real: a permission prompt and a subscription minted
             against that key. Sending is not — the routes still answer `sending: false`, and this
             sentence is that answer rather than a guess. -->
        <p v-else-if="!pushIsSending" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          Subscribing stores this browser against your registry's notification key. Nothing is sent
          yet: the worker keeps subscriptions this round and gains a sender in the next.
        </p>
        <div v-for="row in registryPush" :key="row.endpoint" class="flex items-start gap-2">
          <div class="min-w-0 flex-1 text-[10px] font-mono break-all text-[var(--color-ink-dim)]">{{ row.endpoint }}</div>
          <button type="button" class="ia-btn h-7 px-2 text-[10px]" :disabled="registryBusy" @click="removePush(row.endpoint)">
            Forget
          </button>
        </div>
        <button
          type="button"
          class="ia-btn w-full h-8 text-[11px]"
          :disabled="registryBusy || !canSubscribe"
          @click="subscribeBrowser()"
        >
          Notify this browser
        </button>
      </div>
    </section>

    <!-- ── §OB1 The Overblast workspace ──────────────────────────────────────────────────────── -->
    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">{{ t("Overblast workspace") }}</h2>
      <div class="panel px-3 py-3 space-y-2">
        <!-- No link, and no offer: the invitation, and where it is pressed. -->
        <template v-if="linkIdle">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ t("No workspace linked.") }}</p>
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Offer the link from the websites page of your Overblast console. It comes back here, and you accept it in this browser.") }}
          </p>
          <!-- Same tab, deliberately: the console sends the person back to this page with the offer
               on it, and a second tab would leave the offer behind in a window nobody returns to. -->
          <a
            v-if="workspaceOfferUrl"
            :href="workspaceOfferUrl"
            class="ia-btn w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
          >
            <TablerIcon name="cloud" :size="13" />
            {{ t("Connect an Overblast workspace") }}
          </a>
        </template>

        <!-- An offer, with the name that makes it recognisable and the minutes it has left. -->
        <template v-else-if="link.state === 'offered'">
          <p class="text-[11px] leading-relaxed">{{ t("A workspace offers to link this agent.") }}</p>
          <p v-if="linkName" class="text-[11px] font-mono break-all text-[var(--color-phosphor)]">{{ linkName }}</p>
          <p class="text-[10px] text-[var(--color-ink-dim)]">
            {{ tn(workspaceLinkMinutes ?? 0, "{n} minute left to accept", "{n} minutes left to accept") }}
          </p>
          <div class="flex gap-1.5">
            <button
              type="button"
              class="ia-btn ia-btn-primary flex-1 h-8 text-[11px]"
              :disabled="workspaceLinkBusy"
              @click="acceptWorkspaceOffer()"
            >
              {{ t("Accept") }}
            </button>
            <button type="button" class="ia-btn flex-1 h-8 text-[11px]" :disabled="workspaceLinkBusy" @click="withdrawWorkspaceLink()">
              {{ t("Decline") }}
            </button>
          </div>
        </template>

        <!-- An offer that ran out while it was on screen, or that the worker refused as expired. -->
        <template v-else-if="link.state === 'expired'">
          <p class="text-[11px] text-[var(--color-amber)] leading-relaxed">
            {{ t("This offer has expired. Ask the workspace owner for a new one.") }}
          </p>
          <p v-if="linkName" class="text-[11px] font-mono break-all text-[var(--color-ink-dim)]">{{ linkName }}</p>
          <a
            v-if="workspaceOfferUrl"
            :href="workspaceOfferUrl"
            class="ia-btn w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
          >
            <TablerIcon name="cloud" :size="13" />
            {{ t("Connect an Overblast workspace") }}
          </a>
        </template>

        <!-- Linked: what it means, and the one way out of it from this side. -->
        <template v-else-if="link.state === 'linked'">
          <p class="text-[11px] leading-relaxed">{{ t("This agent is linked to a workspace.") }}</p>
          <p v-if="linkName" class="text-[11px] font-mono break-all text-[var(--color-phosphor)]">{{ linkName }}</p>
          <p v-if="linkedSince" class="text-[10px] text-[var(--color-ink-dim)]">{{ t("Linked since {date}.", { date: linkedSince }) }}</p>
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Your agent answers visitors on this workspace's brain, its knowledge and its inbox.") }}
          </p>
          <button type="button" class="ia-btn w-full h-8 text-[11px]" :disabled="workspaceLinkBusy" @click="withdrawWorkspaceLink()">
            {{ t("Unlink") }}
          </button>
        </template>

        <!-- Moved to a workspace (website chat phase 2): managed there now; the snippet stays. -->
        <template v-else-if="link.state === 'moved'">
          <p class="text-[11px] leading-relaxed">
            {{ t("This agent is your workspace's website chat now. Manage it from the Overblast console, the 00 app or the phone. The snippet on your site stays as it is.") }}
          </p>
          <p v-if="movedTo" class="text-[11px] font-mono break-all text-[var(--color-phosphor)]">{{ movedTo }}</p>
        </template>

        <!-- Every other refusal, printed with its code like the rest of this panel. -->
        <p v-else-if="linkProblem" class="text-[11px] text-[var(--color-amber)] leading-relaxed">
          {{ linkProblem.message }}
          <span class="opacity-60 font-mono">({{ linkProblem.code }})</span>
        </p>

        <!-- ONE PRESS INSTEAD OF OFFER → ACCEPT, when the same person owns both (website chat phase 2). -->
        <div v-if="canMove" class="pt-2 mt-1 border-t border-[var(--color-line)] space-y-2">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Make it {workspace}'s website chat. The snippet on your site stays as it is; its settings, addresses and inbox move to the workspace.", { workspace: moveTo }) }}
          </p>
          <button
            type="button"
            class="ia-btn ia-btn-primary w-full h-8 text-[11px]"
            :disabled="workspaceLinkBusy"
            @click="moveNow()"
          >
            {{ t("Move this agent to my workspace") }}
          </button>
        </div>
      </div>
    </section>

    <section v-if="isClaimed">
      <h2 class="ia-label font-pixel mb-2">Purse</h2>
      <div class="panel px-3 py-3 space-y-2">
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          A stronger brain and a bigger mailbox are paid for somewhere else. This field is the only
          link between here and there; nothing checks it, and a wrong one costs only a broken card.
        </p>
        <input
          v-model="stAppId"
          type="text"
          maxlength="64"
          placeholder="sponsoredtokens app id"
          class="w-full text-[11px] px-2 py-1.5 bg-transparent border border-[var(--color-line)] rounded font-mono"
        />
        <button type="button" class="ia-btn w-full h-8 text-[11px]" :disabled="registryBusy" @click="saveLink(stAppId)">
          Save
        </button>
      </div>
    </section>
  </div>
</template>
