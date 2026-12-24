<script setup lang="ts">
/**
 * SCENE 2 — a tree grows, an editor fills with real lines, and a preview renders the page they make.
 *
 * "Write it, run it, see it" is a claim about a LOOP, so the scene is the loop in order: the files
 * arrive first, the code is written into the middle pane second, and the third pane is the result of
 * the second — the heading in the preview is the string on the highlighted line, and the button in it
 * is the one the code puts there. A preview showing some other page would be the one detail that
 * makes the whole frame a mock-up.
 *
 * THE TOKENS ARE SPELT OUT RATHER THAN HIGHLIGHTED AT RUNTIME. `src/lib/highlight.ts` is the real
 * highlighter and it is in the app; pulling it into the landing chunk to colour six words of a
 * drawing would be a kilobyte of scanner for a picture. The three kinds used here — keyword, string,
 * plain — are the same three names it uses, so the colours stay in step with the editor by vocabulary.
 *
 * The contract: `{ progress, active }`, no external state, no timer (`src/landing/reel.ts`).
 */
import { computed } from "vue";
import SceneFrame from "./SceneFrame.vue";
import { ease, entrance, stagger } from "./beats.js";

const props = defineProps<{ progress: number; active: boolean }>();

/** The tree, in the order a tree is written: folders then files, each one a real name. */
const TREE = [
  { name: "src", depth: 0, dir: true },
  { name: "index.html", depth: 1, dir: false },
  { name: "app.js", depth: 1, dir: false },
  { name: "style.css", depth: 1, dir: false },
  { name: "package.json", depth: 0, dir: false },
];

/** Six lines of the file the preview is showing. `k`: keyword, `s`: string, `p`: plain. */
const CODE: { k: string; t: string }[][] = [
  [
    { k: "k", t: "export" },
    { k: "p", t: " " },
    { k: "k", t: "function" },
    { k: "p", t: " page() {" },
  ],
  [
    { k: "p", t: "  " },
    { k: "k", t: "return" },
    { k: "p", t: " html`" },
  ],
  [
    { k: "p", t: "    <h1>" },
    { k: "s", t: "Hello from a tab" },
    { k: "p", t: "</h1>" },
  ],
  [
    { k: "p", t: "    <button>" },
    { k: "s", t: "Ship it" },
    { k: "p", t: "</button>" },
  ],
  [{ k: "p", t: "  `;" }],
  [{ k: "p", t: "}" }],
];

const treeIn = (i: number): number => stagger(props.progress, i, 0.08, 0.045, 0.05);
/** The editor writes line by line, and each line arrives by unrolling from the left, as text does. */
const lineIn = (i: number): number => stagger(props.progress, i, 0.32, 0.05, 0.06);
const reload = computed(() => ease(props.progress, 0.66, 0.78));
/** 0 → 1 → 0 across the reload: how far the preview has dipped. */
const dip = computed(() => Math.sin(Math.PI * reload.value));
</script>

<template>
  <SceneFrame word="write. run. see." note="a tree · an editor · a preview, side by side" :enter="entrance(progress)" :active="active">
    <div class="panes">
      <div class="pane pane-tree">
        <p class="pane-tag">files</p>
        <p
          v-for="(node, i) in TREE"
          :key="node.name"
          class="tree-row"
          :style="{ opacity: treeIn(i) * 0.82, paddingInlineStart: `${node.depth * 0.7}em`, transform: `translateX(${(1 - treeIn(i)) * -4}px)` }"
        >
          <span :class="node.dir ? 'tree-dir' : ''">{{ node.dir ? "▸" : "·" }} {{ node.name }}</span>
        </p>
      </div>

      <div class="pane pane-edit">
        <p class="pane-tag">app.js</p>
        <p v-for="(line, i) in CODE" :key="i" class="code-line" :style="{ opacity: lineIn(i), clipPath: `inset(0 ${(1 - lineIn(i)) * 100}% 0 0)` }">
          <span v-for="(tok, j) in line" :key="j" :class="`tok-${tok.k}`">{{ tok.t }}</span>
        </p>
      </div>

      <div class="pane pane-view">
        <p class="pane-tag">preview</p>
        <div class="view" :style="{ opacity: 1 - dip * 0.55, transform: `scale(${1 - dip * 0.03})` }">
          <span class="view-url">localhost:5173</span>
          <p class="view-h1">Hello from a tab</p>
          <p class="view-p">Written, run and served without leaving the browser.</p>
          <span class="view-btn">Ship it</span>
        </div>
      </div>
    </div>
  </SceneFrame>
</template>

<style scoped>
.panes {
  display: grid;
  grid-template-columns: 0.85fr 1.5fr 1.15fr;
  gap: 0.5em;
  width: 100%;
  max-width: 27em;
  text-align: start;
}
/* Under ~560 px the three columns are 100 px each and nothing in them is readable, so the preview —
   which is the RESULT and wants the width — takes a row of its own.

   THE QUESTION IS ABOUT THE STAGE, NOT THE WINDOW (2026-09-12). This was a `@media` query, and a
   scene that asks the viewport how wide IT is gets the wrong answer on both of its hosts: in the
   landing's reel it is one half of a split, and in the tour it is a panel inside a modal. Both hosts
   declare `container-name: scene` on the box they mount a scene in (`LandingPage.vue`'s `.reel-stage`,
   `src/tour/TourModal.vue`'s `.tour-stage`), the same way both of them set `--sc-base`, so the scene
   measures the room it was actually given. A host that declares neither gets the wide layout, which
   is the right default for a surface big enough not to have said anything. */
@container scene (max-width: 560px) {
  .panes {
    grid-template-columns: 0.9fr 1.4fr;
  }
  .pane-view {
    grid-column: 1 / -1;
  }
}
.pane {
  min-width: 0;
  min-height: 7.5em;
  padding: 0.5em 0.55em;
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  border-radius: 0.55em;
  background: color-mix(in srgb, currentColor 3.5%, transparent);
}
.pane-tag {
  margin: 0 0 0.45em;
  font: 400 0.58em/1.4 var(--font-mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  /* 0.45 measured 4.04:1 at this size (phase D's contrast pass). A pane's label is chrome, and it
     still has to be a word rather than a grey smudge. */
  opacity: 0.56;
}
.tree-row,
.code-line {
  margin: 0;
  font: 400 0.62em/1.75 var(--font-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tree-dir {
  color: var(--half-accent);
}
.tok-k {
  color: var(--half-accent);
}
.tok-s {
  opacity: 0.85;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--half-accent) 45%, transparent);
  text-underline-offset: 0.25em;
}
.tok-p {
  opacity: 0.62;
}
.view {
  display: flex;
  flex-direction: column;
  gap: 0.35em;
  padding: 0.45em;
  border-radius: 0.35em;
  background: color-mix(in srgb, currentColor 7%, transparent);
  transform-origin: top center;
  transition: none;
}
.view-url {
  font: 400 0.48em/1.3 var(--font-mono);
  opacity: 0.55;
}
.view-h1 {
  margin: 0.1em 0 0;
  font: 600 0.68em/1.2 var(--font-sans);
  letter-spacing: -0.02em;
}
.view-p {
  margin: 0;
  font: 400 0.5em/1.4 var(--font-sans);
  opacity: 0.72;
}
.view-btn {
  align-self: flex-start;
  margin-top: 0.2em;
  border-radius: 999px;
  padding: 0.25em 0.7em;
  background: var(--half-accent);
  color: var(--half-on-accent, var(--half-ground));
  font: 600 0.55em/1.5 var(--font-sans);
}
</style>
