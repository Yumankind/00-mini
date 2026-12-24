<script setup lang="ts">
/**
 * SPOTLIGHT 4 — IT ANSWERS WITH CARDS, AND SAYS WHAT IT IS DOING (`embed/src/chat/cards-model.ts`,
 * `embed/src/chat/labels.ts`).
 *
 * Two turns of one booking: a question about Saturday, "Checking availability…", the free times as a
 * card; then "10:00, please", "Creating your booking…", and the request as a card with its payment
 * link. Every heading, working line and payment sentence on it is the embed's own English, so a site
 * owner who tries it sees these words and not a paraphrase of them.
 *
 * THE TRANSCRIPT STICKS TO ITS LAST LINE, as the real one does (`panel.ts`): the body is a column
 * packed to the bottom with its top clipped, so each new message pushes the older ones up and out
 * rather than the figure growing. Nothing is pressed: the Pay link is drawn, not followed.
 */
import { computed } from "vue";
import { at, eased } from "../web/timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

const p = computed(() => props.progress);
const q1 = computed(() => eased(p.value, 0.02, 0.1));
const checking = computed(() => at(p.value, 0.1, 0.11) >= 1 && at(p.value, 0.24, 0.25) < 1);
const slots = computed(() => eased(p.value, 0.24, 0.34));
const q2 = computed(() => eased(p.value, 0.38, 0.46));
const booking = computed(() => at(p.value, 0.46, 0.47) >= 1 && at(p.value, 0.56, 0.57) < 1);
const sent = computed(() => eased(p.value, 0.56, 0.68));

/** A message arriving takes its height as it fades in, so the column slides rather than jumps. */
function grow(t: number, em: number): Record<string, string> {
  return { opacity: String(t), maxHeight: `${(t * em).toFixed(2)}em` };
}
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="show-chat">
      <div class="reel-panel-head">
        <span class="reel-panel-face" :data-think="checking || booking ? 'yes' : 'no'"><i /><i /></span>
        <span class="reel-panel-title">Studio Vela</span>
      </div>
      <div class="show-chat-body">
        <p v-if="q1 > 0.01" class="reel-bubble reel-bubble-me" :style="grow(q1, 3)">any time on Saturday?</p>
        <p v-if="checking" class="show-line"><span class="reel-dots-row"><i /><i /><i /></span>Checking availability…</p>
        <div v-if="slots > 0.01" class="show-card-ui" :style="grow(slots, 10)">
          <b class="show-card-heading">Available times</b>
          <span class="show-card-row"><span>Sat 12 Oct</span><span>10:00</span></span>
          <span class="show-card-row"><span>Sat 12 Oct</span><span>14:30</span></span>
          <span class="show-card-row"><span>Sat 12 Oct</span><span>16:00</span></span>
        </div>
        <p v-if="q2 > 0.01" class="reel-bubble reel-bubble-me" :style="grow(q2, 3)">10:00, please</p>
        <p v-if="booking" class="show-line"><span class="reel-dots-row"><i /><i /><i /></span>Creating your booking…</p>
        <div v-if="sent > 0.01" class="show-card-ui" :style="grow(sent, 13)">
          <b class="show-card-heading">Request sent</b>
          <span class="show-card-title">Family sitting</span>
          <span class="show-card-row"><span>When</span><span>Sat 12 Oct, 10:00</span></span>
          <span class="show-card-pay">A booking fee of €40 holds this.</span>
          <span class="show-card-link">Pay €40</span>
        </div>
      </div>
    </div>
  </div>
</template>
