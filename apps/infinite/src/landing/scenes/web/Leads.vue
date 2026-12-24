<script setup lang="ts">
/**
 * SCENE 4 — NEEDS A PERSON. *"talk to a human"* → the lead form → the owner's notice.
 *
 * THE ORDER IS THE PROMISE. The visitor asks for a person; the agent does not answer the question it
 * cannot answer — it asks for a way to reach them (`capabilities.leads`, `embed/src/registry/lead-form.ts`);
 * and the owner's own screen says a lead arrived, with the whole conversation attached. Three beats,
 * left to right in time, because a picture that showed the form alone would be a picture of a form.
 *
 * The form is two fields and a button, drawn at the proportions the real one has in a 400 px panel.
 * Nothing here is typeable: it is a still of a thing that happens on `/demo`, where it is real.
 *
 * The contract: `{ progress, active }`, no external state, no timer.
 */
import { computed } from "vue";
import { at, eased } from "./timing.js";

const props = defineProps<{ progress: number; active: boolean }>();

const ask = computed(() => eased(props.progress, 0.05, 0.2));
const offer = computed(() => eased(props.progress, 0.22, 0.36));
const form = computed(() => eased(props.progress, 0.34, 0.5));
/** The email fills in, character by character, in the one field that is not a placeholder. */
const TYPED = "rafa@vela.example";
const typed = computed(() => TYPED.slice(0, Math.round(at(props.progress, 0.52, 0.68) * TYPED.length)));
const sent = computed(() => at(props.progress, 0.7, 0.74));
const toast = computed(() => eased(props.progress, 0.74, 0.86));
</script>

<template>
  <div class="reel-stage-inner reel-wide" :data-active="active ? 'yes' : 'no'">
    <div class="reel-lead">
      <p class="reel-bubble reel-bubble-me" :style="{ opacity: ask }">can I talk to a human?</p>
      <p class="reel-bubble reel-bubble-them" :style="{ opacity: offer }">
        I can pass this on. What is the best way to reach you?
      </p>

      <div class="reel-lead-form" :style="{ opacity: form, transform: `translateY(${(1 - form) * 6}px)` }">
        <span class="reel-field">
          <b>Email</b>
          <em>{{ typed }}<i v-if="typed.length && !sent" class="reel-caret" /></em>
        </span>
        <span class="reel-field is-empty"><b>Phone</b><em>optional</em></span>
        <span class="reel-field-send" :class="{ 'is-on': sent > 0 }">Send</span>
      </div>

      <p class="reel-lead-toast" :style="{ opacity: toast, transform: `translateY(${(1 - toast) * 8}px)` }">
        New lead on studiovela.com · the whole conversation attached
      </p>
    </div>
  </div>
</template>
