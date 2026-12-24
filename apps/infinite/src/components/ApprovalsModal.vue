<script setup lang="ts">
/**
 * The MODAL IS THE DECISION, not a notification: the loop is blocked on the promise behind these
 * buttons. So there is no way to dismiss it by clicking outside and no Escape key — an accidental
 * dismissal would either hang the run or silently answer for the person, and both are worse than a
 * dialog that insists. The arguments are shown in full, because "allow `write`" without the path is
 * not a question anyone can answer.
 *
 * THE TWO NETWORK TOOLS GET THEIR OWN DIALOG (2026-09-18), because the generic one was asking the
 * wrong question about them and getting an answer nobody could use:
 *
 */
import { computed } from "vue";
import { describeHttpPost } from "@00/agent-runtime";
import TablerIcon from "./TablerIcon.vue";
import { TIER_HEADLINE } from "../lib/conversation.js";
import { allowAlways, allowOnce, current, refuse, waiting } from "../state/approvals.js";
import { allowHostAndAnswer, hostOfUrl, type HostList } from "../state/network-hosts.js";
import { useT } from "../i18n/vue.js";

const { t } = useT();

/** Which of the two network tools this is, and about which host — or `null` for every other tool. */
const network = computed<{ list: HostList; host: string } | null>(() => {
  const item = current.value;
  if (!item) return null;
  const host = hostOfUrl(item.args.url);
  if (!host) return null;
  if (item.name === "http_get") return { list: "get", host };
  if (item.name === "http_post") return { list: "post", host };
  return null;
});

/**
 * AN EDIT TO THE PUBLIC AGENT'S KNOWLEDGE (2026-09-23, `public_knowledge_edit`): drawn as a DIFF, the
 * lines that go and the lines that come, because "allow this JSON" is not a question anybody can
 * answer about what a business tells its customers. The package built the diff
 * (`diffLines`), so the dialog and the write cannot disagree about what changes.
 */
const knowledge = computed(() => {
  const item = current.value;
  if (!item || typeof item.args.diff !== "string") return null;
  return {
    document: typeof item.args.document === "string" ? item.args.document : "",
    summary: typeof item.args.summary === "string" ? item.args.summary : "",
    lines: item.args.diff.split("\n").map((line) => ({
      text: line,
      tone: line.startsWith("+ ") ? "add" : line.startsWith("- ") ? "remove" : "same",
    })),
  };
});

/**
 * A GENERATION ON THE WORKSPACE'S AI CREDITS (2026-09-24, `runtime/media-bridge.ts`). Led by the one
 * fact the person is being asked about — it uses credits — then what they need to answer: the model,
 * its published price line as the catalogue printed it, the prompt, and the file. No "Always allow":
 * the request is `once`, and every generation asks again.
 */
const credits = computed(() => {
  const item = current.value;
  if (!item?.credits) return null;
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return {
    kind: item.args.kind === "video" ? "video" : "image",
    model: text(item.args.model),
    price: text(item.args.price),
    prompt: text(item.args.prompt),
    saveTo: text(item.args.saveTo),
  };
});

/** The send, summarised by the very package that will send it. */
const post = computed(() => (current.value?.name === "http_post" ? describeHttpPost(current.value.args) : null));

const args = computed(() => {
  const item = current.value;
  if (!item) return "";
  try {
    return JSON.stringify(item.args, null, 2);
  } catch {
    return String(item.args);
  }
});

// A generation is a spend the person chose to be asked about, not a danger: amber, not red.
const tone = computed(() =>
  current.value?.tier === "high-risk" && !current.value.credits ? "var(--color-red)" : "var(--color-amber)",
);

/** The host goes on the list BEFORE the waiting promise is resolved — see `allowHostAndAnswer`. */
async function allowThisHost(): Promise<void> {
  const item = current.value;
  const net = network.value;
  if (!item || !net) return;
  await allowHostAndAnswer(item.id, net.list, item.args.url);
}
</script>

<template>
  <div
    v-if="current"
    class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-6"
    style="background: rgba(0, 0, 0, 0.55)"
  >
    <div
      class="ia-float w-full max-w-md overflow-hidden ia-rise rounded-b-none sm:rounded-2xl"
      :style="{ borderColor: tone, paddingBottom: 'env(safe-area-inset-bottom)' }"
    >
      <div class="flex items-start gap-2.5 px-4 pt-4">
        <TablerIcon name="shield-lock" :size="18" :style="{ color: tone }" class="mt-0.5 shrink-0" />
        <div class="min-w-0">
          <div class="text-[15px] font-semibold tracking-tight">
            <template v-if="credits">{{ t("This uses your workspace's AI credits") }}</template>
            <template v-else-if="network && post">{{ t("Your agent wants to send to {host}", { host: network.host }) }}</template>
            <template v-else-if="network">{{ t("Your agent wants to read {host}", { host: network.host }) }}</template>
            <template v-else-if="knowledge">{{ t("Your agent wants to change what your public agent knows") }}</template>
            <template v-else>{{ TIER_HEADLINE[current.tier] }}</template>
          </div>
          <div class="text-[11px] text-[var(--color-ink-faint)]">
            {{ current.tier }} · <span class="font-mono">{{ current.name }}</span>
            <span v-if="waiting > 1"> · {{ waiting - 1 }} more waiting</span>
          </div>
        </div>
      </div>

      <!-- A generation: what it is, on which model, at what published price, and where it lands. -->
      <div v-if="credits" class="mx-4 my-3 space-y-2" data-approval="credits">
        <p class="text-[13px] text-[var(--color-ink)]">
          {{ credits.kind === "video" ? t("Your agent wants to generate a video") : t("Your agent wants to generate an image") }}
        </p>
        <dl class="text-[12px] grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt class="text-[var(--color-ink-faint)]">{{ t("Model") }}</dt>
          <dd class="min-w-0 break-words">{{ credits.model }}</dd>
          <template v-if="credits.price">
            <dt class="text-[var(--color-ink-faint)]">{{ t("Price") }}</dt>
            <dd class="min-w-0 break-words tabular-nums">{{ credits.price }}</dd>
          </template>
          <dt class="text-[var(--color-ink-faint)]">{{ t("Saves to") }}</dt>
          <dd class="min-w-0 break-all font-mono text-[11.5px]">{{ credits.saveTo }}</dd>
        </dl>
        <div class="text-[11px] text-[var(--color-ink-faint)]">{{ t("Prompt") }}</div>
        <pre
          class="text-[11.5px] leading-[1.55] whitespace-pre-wrap break-words max-h-40 ia-scroll rounded-xl p-3"
          :style="{ background: 'var(--color-panel)' }"
          >{{ credits.prompt }}</pre
        >
      </div>

      <!-- A send, shown as what is going rather than as JSON: the request line, then the body. -->
      <div v-else-if="post" class="mx-4 my-3 space-y-2">
        <div
          class="text-[11.5px] font-mono leading-[1.55] break-all rounded-xl p-3"
          :style="{ background: 'var(--color-panel)' }"
        >
          {{ post.method }} {{ post.host }}{{ post.path }}
        </div>
        <div class="text-[11px] text-[var(--color-ink-faint)]">
          {{ t("Content type") }}: <span class="font-mono">{{ post.contentType }}</span>
        </div>
        <div v-if="post.headerNames.length" class="text-[11px] text-[var(--color-ink-faint)]">
          {{ t("Headers") }}: <span class="font-mono">{{ post.headerNames.join(", ") }}</span>
        </div>
        <div class="text-[11px] text-[var(--color-ink-faint)]">{{ t("Body") }}</div>
        <pre
          class="text-[11.5px] font-mono leading-[1.55] whitespace-pre-wrap break-words max-h-40 ia-scroll rounded-xl p-3"
          :style="{ background: 'var(--color-panel)' }"
          >{{ post.bodyPreview }}</pre
        >
        <p v-if="post.bodyTruncated" class="text-[11px] text-[var(--color-ink-faint)]">
          {{
            t("Showing the first {shown} of {total} characters.", {
              shown: post.bodyPreview.length,
              total: post.bodyLength,
            })
          }}
        </p>
      </div>

      <!-- The knowledge edit: which document, the one-line summary, and the diff itself. -->
      <div v-else-if="knowledge" class="mx-4 my-3 space-y-2">
        <div class="text-[11px] text-[var(--color-ink-dim)]">
          {{ knowledge.document }} · {{ knowledge.summary }}
        </div>
        <pre
          class="text-[11.5px] font-mono leading-[1.55] whitespace-pre-wrap break-words max-h-72 ia-scroll rounded-xl p-3"
          :style="{ background: 'var(--color-panel)' }"
        ><span
            v-for="(line, i) in knowledge.lines"
            :key="i"
            class="block"
            :style="{
              color: line.tone === 'add' ? 'var(--color-phosphor)' : line.tone === 'remove' ? 'var(--color-red)' : 'var(--color-ink-dim)',
            }"
          >{{ line.text }}</span></pre>
      </div>

      <pre
        v-else
        class="mx-4 my-3 text-[11.5px] font-mono leading-[1.55] whitespace-pre-wrap break-words max-h-56 ia-scroll rounded-xl p-3"
        :style="{ background: 'var(--color-panel)' }"
        >{{ args }}</pre
      >

      <div v-if="credits" class="flex flex-col-reverse sm:flex-row gap-2 px-4 pb-4">
        <button type="button" class="ia-btn flex-1 h-10 text-[13px]" @click="refuse(current.id)">{{ t("Cancel") }}</button>
        <button type="button" class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]" @click="allowOnce(current.id)">
          {{ t("Generate") }}
        </button>
      </div>
      <div v-else-if="network" class="flex flex-col-reverse sm:flex-row gap-2 px-4 pb-4">
        <button type="button" class="ia-btn flex-1 h-10 text-[13px]" @click="refuse(current.id)">{{ t("Cancel") }}</button>
        <button type="button" class="ia-btn flex-1 h-10 text-[13px]" @click="allowOnce(current.id)">
          {{ post ? t("Send once") : t("Just this once") }}
        </button>
        <button type="button" class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]" @click="allowThisHost()">
          {{ post ? t("Allow sending to {host}", { host: network.host }) : t("Always allow {host}", { host: network.host }) }}
        </button>
      </div>
      <div v-else class="flex flex-col-reverse sm:flex-row gap-2 px-4 pb-4">
        <button type="button" class="ia-btn flex-1 h-10 text-[13px]" @click="refuse(current.id)">{{ t("Cancel") }}</button>
        <button
          type="button"
          class="ia-btn flex-1 h-10 text-[13px]"
          :class="current.once ? 'ia-btn-primary' : ''"
          @click="allowOnce(current.id)"
        >
          Allow once
        </button>
        <!-- No "always" for an act that happens once (state/approvals.ts::askOnce): there is no such
             thing as always sending a message to a named person on a named channel. -->
        <button
          v-if="!current.once"
          type="button"
          class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]"
          @click="allowAlways(current.id)"
        >
          Always allow
        </button>
      </div>
      <p class="px-4 pb-4 -mt-1 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
        <template v-if="credits">{{ t("You are asked before every generation. Cancel and nothing is generated.") }}</template>
        <template v-else-if="network">{{ t("Allowed hosts are listed in Settings, where you can remove them.") }}</template>
        <template v-else-if="current.once">
          This one act only, and nothing like it is remembered. Cancel and nothing happens at all.
        </template>
        <template v-else>“Always” is remembered for this tool on this origin, and travels with your agent.</template>
      </p>
    </div>
  </div>
</template>
