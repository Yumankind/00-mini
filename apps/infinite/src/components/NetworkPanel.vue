<script setup lang="ts">
/**
 * NETWORK — the two host lists, where the person can see them all at once and take one back.
 *
 * WHY IT IS A SCREEN AND NOT ONLY A DIALOG. The approval dialog can only ever ask about the host in
 * front of it, and a permission that can be granted and never reviewed is a permission that quietly
 * accumulates. This is the other half of a sticky approval: everything the person has ever pressed
 * "always" on, in one list, each with a way to withdraw it.
 *
 * WHY TWO LISTS ON ONE SCREEN, drawn apart rather than as one list with a tick. Reading a site and
 * writing to it are different permissions (`NetworkPolicy.allow` and `allowPost`), and a single row
 * with two checkboxes invites exactly the mistake the split exists to prevent: a person tidying the
 * reading list and granting a send by reflex. Two headings, two fields, two verbs.
 *
 * THE WILDCARD LIVES HERE AND ONLY HERE. `*.example.com` and `*` are accepted from this field,
 * because typing one is a deliberate act with the whole list in view. An approval dialog never
 * writes one (`state/network-hosts.ts`, rule 1).
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import {
  allowHost,
  allowedHosts,
  allowedPostHosts,
  forgetHost,
  normaliseHost,
  syncNetworkHosts,
  type HostList,
} from "../state/network-hosts.js";
import { useT } from "../i18n/vue.js";

const { t } = useT();

const drafts = ref<Record<HostList, string>>({ get: "", post: "" });
const problem = ref<HostList | null>(null);

const lists = computed<{ which: HostList; title: string; hosts: string[] }[]>(() => [
  { which: "get", title: t("Hosts your agent may read"), hosts: allowedHosts.value },
  { which: "post", title: t("Hosts your agent may send to"), hosts: allowedPostHosts.value },
]);

onMounted(() => syncNetworkHosts());

async function add(which: HostList): Promise<void> {
  const raw = drafts.value[which];
  if (!raw.trim()) return;
  // Checked before the write so the field keeps what was typed and can be corrected, rather than
  // being emptied by a save that silently did nothing.
  if (!normaliseHost(raw)) {
    problem.value = which;
    return;
  }
  problem.value = null;
  await allowHost(which, raw);
  drafts.value = { ...drafts.value, [which]: "" };
}
</script>

<template>
  <div class="h-full ia-scroll">
    <div class="max-w-lg mx-auto px-4 py-6 space-y-6">
      <section v-for="list in lists" :key="list.which">
        <h2 class="ia-label font-pixel mb-2">{{ list.title }}</h2>
        <div class="panel px-3 py-3 space-y-2">
          <p v-if="!list.hosts.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("No hosts yet. Your agent asks before every one.") }}
          </p>
          <ul v-else class="space-y-1">
            <li
              v-for="host in list.hosts"
              :key="host"
              class="flex items-center gap-2 text-[12px] font-mono break-all"
            >
              <span class="flex-1 min-w-0">{{ host }}</span>
              <button
                type="button"
                class="ia-btn ia-btn-ghost h-7 px-2 gap-1 text-[11px] shrink-0"
                :aria-label="t('Remove')"
                :title="t('Remove')"
                @click="forgetHost(list.which, host)"
              >
                <TablerIcon name="trash" :size="13" />
                <span>{{ t("Remove") }}</span>
              </button>
            </li>
          </ul>
          <div class="flex items-center gap-2">
            <input
              v-model="drafts[list.which]"
              type="text"
              class="ia-input text-[12px] flex-1 min-w-0"
              placeholder="example.com"
              @keyup.enter="add(list.which)"
            />
            <button type="button" class="ia-btn h-8 px-3 text-[11px] shrink-0" @click="add(list.which)">
              {{ t("Add") }}
            </button>
          </div>
          <p v-if="problem === list.which" class="text-[11px] text-[var(--color-amber)]">
            {{ t("That is not a host.") }}
          </p>
        </div>
      </section>

      <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("Reading a host is never permission to send to it.") }}
      </p>
    </div>
  </div>
</template>
