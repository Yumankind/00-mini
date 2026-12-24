<script setup lang="ts">
/**
 * A VISITOR'S FACE — one device id, drawn.
 *
 * Everything it decides is `visitorIdentity` (`lib/visitor.ts`): the body, the colour and the fact that
 * they are always the same for the same device. This component is the three sizes the product uses and
 * the two props that separate a stranger's face from the agent's.
 *
 *  · **`gaze: false`.** The bloub family follows the pointer, which is what makes the agent feel present.
 *    Eight of them in a sidebar all tracking the mouse is a haunted house — and worse, it would make a
 *    row of strangers the liveliest thing on a screen whose live thing is supposed to be the agent.
 *  · **`selfAnimate` is never passed**, so a visitor's face blinks and breathes on the shared clock and
 *    nothing more. It never thinks: `state` stays `idle`, because nothing about a visitor is running.
 *
 * The accessible name is the handle, so a screen reader says "Yuki · k7" where a sighted reader sees the
 * face beside it — and never a device id, which is neither a name nor readable out loud.
 */
import { computed } from "vue";
import AgentFace from "./AgentFace.vue";
import { visitorIdentity } from "../lib/visitor.js";

const props = withDefaults(
  defineProps<{
    deviceId: string;
    /** 20 in a sidebar row, 28 in a dense list, 40 in a timeline header. */
    size?: number;
    /** What shows through the eyes' backing — the surface this face sits on. */
    paper?: string;
  }>(),
  { size: 20, paper: "var(--color-panel)" },
);

const identity = computed(() => visitorIdentity(props.deviceId));
</script>

<template>
  <AgentFace
    :choice="identity.avatar"
    :size="props.size"
    :paper="props.paper"
    :gaze="false"
    :label="identity.label"
  />
</template>
