<script setup lang="ts">
/**
 * WHO PAID FOR THIS ANSWER, AND WHERE THEY LIVE: one line, drawn the same way everywhere.
 *
 * IT IS A COMPONENT AND NOT A STRING because a translated sentence cannot contain an element: `t()`
 * answers text, and the name has to be inside the sentence AND be a link. So the key stays exactly
 * as it was, "sponsored by {name}", and this splits the TRANSLATION around its one slot, which is
 * the only way the link lands in the right place in a language that writes the name first ("{name}
 * द्वारा प्रायोजित") or around it ("由 {name} 赞助"). The rotation below adds a second key of the
 * same shape, and it is split the same way.
 *
 * IT CARRIES NO CLASSES OF ITS OWN. The thread styles it with Tailwind and the widget with its own
 * stylesheet inside a shadow root, where Tailwind does not reach; both style the anchors from the
 * wrapper they already had. Every link is `target="_blank" rel="noopener noreferrer"`, and a part
 * with no address is plain text rather than a link to somewhere plausible.
 *
 * NOTHING HERE IS EVER FED BACK TO THE MODEL. This is the reader's receipt, drawn from a footer the
 * runtime already cut off the answer (`lib/conversation.ts`), and no part of it re-enters a prompt.
 *
 * ── AND IT IS COUNTED, AND IT MAY TURN (2026-09-19) ────────────────────────────────────────────
 *
 *   · THE PAID LINE IS SHOWN FIRST AND COUNTED ALWAYS. Mounting this component reports one `line`
 *     impression for the sponsor who paid for the answer above it, once per answer, whatever the
 *     screen does afterwards, and whether or not rotation is switched on. It is what pays for the
 *     tokens, so it is not somebody's preference.
 *   · ROTATION IS OPT-OUT AND IS THE LAST ANSWER'S ALONE. `rotate` is set by the thread for the last
 *     agent row only (a whole thread of cycling names is a wall of advertising, and a receipt is not
 *     that), and only while the person leaves the switch in the sponsored brain's card on. Each turn
 *     is one `rotation` impression for the sponsor it put up, once per answer.
 *
 * The wheel itself is in `lib/sponsored-impressions.ts` and has no timer in it: this component ticks
 * it while the tab is visible, which is the whole of the pausing rule.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Sponsor } from "@00/agent-models";
import { useT } from "../i18n/vue.js";
import {
  SPONSOR_TICK_MS,
  type SponsorShown,
  noteSponsorImpression,
  sponsorRotation,
  sponsorRotator,
} from "../lib/sponsored-impressions.js";

const props = withDefaults(
  defineProps<{
    sponsor: Sponsor;
    /** The answer this line is under, which is what an impression is counted against. */
    rowId?: string;
    /** Where it is drawn, as one word for the pool's own report: the thread, or the widget. */
    placement?: string;
    /** May this line turn? True for the last answer only, and only while the switch is on. */
    rotate?: boolean;
  }>(),
  { rowId: "", placement: undefined, rotate: false },
);
const { t } = useT();

const SLOT = "{name}";

/**
 * WHO IS ON THE LINE, which is the payer until the wheel says otherwise.
 *
 * It is seeded FROM the wheel rather than from nothing, so a line re-rendered mid-turn (a thread
 * that repainted, a widget that opened) carries on from the sponsor already on screen instead of
 * snapping back. `shownFor` answers only about THIS answer's payer: a wheel turning under a newer
 * answer is none of an older line's business.
 */
const shown = ref<SponsorShown | null>(props.rotate ? sponsorRotator.shownFor(props.sponsor) : null);

const seen = computed<Sponsor>(() => shown.value?.sponsor ?? props.sponsor);
const rotated = computed(() => shown.value?.rotated === true);

/**
 * The sentence, in the wording that is true of whoever is on the line.
 *
 * TWO `t()` CALLS AND NOT A TERNARY INSIDE ONE, because `scripts/i18n-keys.mjs` reads each call's
 * literal argument out of this file: a key it cannot see is a key no translator is ever given.
 */
const sentence = computed(() => (rotated.value ? t("also sponsored by {name}") : t("sponsored by {name}")));

/** The translated sentence, cut in two at its slot: what comes before the name, and what comes after. */
const around = computed(() => {
  const line = sentence.value;
  const at = line.indexOf(SLOT);
  // A translation that lost its placeholder would otherwise swallow the name. `test/i18n-files.test.ts`
  // makes that impossible, and this is what it would look like if it ever became possible: the
  // sentence, then the name after it.
  if (at === -1) return { before: `${line} `, after: "" };
  return { before: line.slice(0, at), after: line.slice(at + SLOT.length) };
});

/** This line's turn of the shared wheel. 0 means it is not turning anything. */
let run = 0;
let timer: ReturnType<typeof setInterval> | null = null;

function hidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/** A sponsor went up: draw them, and count a turn of the wheel as one rotation impression. */
function show(next: SponsorShown | null): void {
  if (!next) return;
  shown.value = next;
  if (next.rotated) {
    noteSponsorImpression({ kind: "rotation", sponsor: next.sponsor, rowId: props.rowId, placement: props.placement });
  }
}

function onVisibility(): void {
  // Coming back gives whoever is on the line their five seconds from now, rather than turning at
  // once because the tab spent a minute in the background.
  if (!hidden()) sponsorRotator.resume(run);
}

function begin(): void {
  if (typeof document === "undefined") return;
  run = sponsorRotator.start(props.sponsor);
  shown.value = sponsorRotator.current();
  // The feed is cached for a minute and a door that is not built yet answers nothing: either way
  // this is at most one read a minute for the whole tab, and a line that never turns is a correct
  // line.
  void sponsorRotation().then((rows) => sponsorRotator.offer(rows, run));
  timer = setInterval(() => {
    if (hidden()) return;
    show(sponsorRotator.tick(run));
  }, SPONSOR_TICK_MS);
  document.addEventListener("visibilitychange", onVisibility);
}

function end(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
  // Only this line's OWN run: a newer answer may already have taken the wheel over, and stopping it
  // here would take the sponsor off a line somebody is looking at.
  sponsorRotator.stop(run);
  run = 0;
  shown.value = null;
}

onMounted(() => {
  // WHAT PAYS FOR THE TOKENS, counted once per answer and never behind a preference.
  noteSponsorImpression({ kind: "line", sponsor: props.sponsor, rowId: props.rowId, placement: props.placement });
  if (props.rotate) begin();
});

// The last answer moves: the line that was last stops turning and the new one starts. The switch
// being turned off is the same event, and it ends the same way.
watch(
  () => [props.rotate, props.sponsor] as const,
  ([on]) => {
    end();
    if (on) begin();
  },
);

onBeforeUnmount(end);
</script>

<template>
  <span>
    <span>{{ around.before }}</span>
    <a v-if="seen.url" :href="seen.url" target="_blank" rel="noopener noreferrer">{{ seen.name }}</a>
    <span v-else>{{ seen.name }}</span>
    <span>{{ around.after }}</span>
    <template v-if="seen.handle">
      <span> · </span>
      <a v-if="seen.profileUrl" :href="seen.profileUrl" target="_blank" rel="noopener noreferrer">{{ seen.handle }}</a>
      <span v-else>{{ seen.handle }}</span>
    </template>
    <!-- The price is text and stays text: there is nowhere for it to point. It belongs to the answer
         and therefore to its payer, so a sponsor the wheel put up carries none. -->
    <span v-if="seen.cost"> · {{ seen.cost }}</span>
  </span>
</template>
