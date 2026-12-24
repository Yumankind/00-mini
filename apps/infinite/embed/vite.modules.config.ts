import { defineConfig } from "vite";

/**
 * The NINE lazy modules, `dist/embed/m/*.js` — everything the embed is allowed to have but must
 * not carry. Was `vite.model.config.ts`, which built the model alone.
 *
 *   m/brain.js    — the agent loop (@00/agent-runtime, @00/agent-fs) and the local model pair
 *                   (@00/agent-models: LiteRT, then web-llm). Fetched when somebody presses
 *                   "Load local AI" or a site has a brain configured.
 *   m/setup.js    — the owner's setup wizard. Fetched when the gear is pressed.
 *   m/registry.js — the registry client, the ed25519 device key, the public-bundle reader. Fetched
 *                   on the first call that genuinely needs the registry, and never at level 0.
 *   m/avatar.js   — the bloub face: the vendored ~50 KB engine and a Vue-free renderer for it.
 *                   Fetched only when a site's settings choose that family (`panel/avatar-seam.ts`).
 *   m/feedback.js — the feedback pointer (2026-09-12): the pick overlay, the anchored bubble and the
 *                   record of what a visitor pointed at. `capabilities.feedback` is off by default,
 *                   so most sites never fetch it; a site that turned it on fetches it on the press.
 *   m/telemetry.js — the journey batcher (2026-09-12): the loop that posts what a visitor did to the
 *                   owner's registry. `capabilities.telemetry` is off by default and the browser's
 *                   own Do-Not-Track signal turns it off again, so a site that never asked for it
 *                   downloads none of it. The BUFFER, the console hook and the trigger evaluator are
 *                   in `e.js` — they run at level 0 and make no call.
 *   m/faces.js    — the pixel emotions (2026-09-12): sixteen expressions and fourteen motions, each
 *                   a few hand-drawn 8 × 8 frames. Fetched on the first mood that is not the resting
 *                   face — a turn starting, an owner's reply, a rule that names one — which means a
 *                   visitor who never speaks to the widget never fetches it. The mark's own three
 *                   frames stay in `e.js`, and so does the reducer that decides which mood is on.
 *   m/overblast.js — the linked Overblast workspace (2026-09-17): the brain provider, the knowledge
 *                   and visitor task tools, and the transcript poster that puts each exchange in the
 *                   workspace's website inbox. Fetched only when the app card says a link is ACTIVE
 *                   and the owner left `capabilities.workspace` on, which on most sites is never.
 *
 * WHY THIS IS THE EXACT OPPOSITE BUILD to `vite.embed.config.ts`: ES modules with code splitting,
 * megabytes of WebGPU runtime in one of them, and nothing about any of it belongs in a script that
 * every page load of every site fetches. The loader reaches them by COMPUTED URL against its own
 * origin (`embed/src/modules.ts`), so a shared chunk beside them resolves and the site Worker
 * already serves the whole of `/m/*` with `Cross-Origin-Resource-Policy: cross-origin`
 * (apps/infinite-site/src/headers.ts) — the header that lets a third-party page load them at all.
 *
 * `emptyOutDir` is FALSE and deliberately so: `vite.embed.config.ts` empties `dist/embed` and must
 * therefore run FIRST. Both `pnpm build:embed` and apps/infinite-site/scripts/build-site.sh keep
 * that order.
 *
 * Run it from apps/infinite, not from this folder — vite's `root` is the working directory, and every
 * path below is relative to it:
 *     npx vite build --config embed/vite.modules.config.ts
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/embed/m",
    emptyOutDir: false,
    target: "es2020",
    minify: "esbuild",
    reportCompressedSize: true,
    lib: {
      entry: {
        brain: "embed/src/entries/brain.ts",
        setup: "embed/src/entries/setup.ts",
        registry: "embed/src/entries/registry.ts",
        avatar: "embed/src/entries/avatar.ts",
        feedback: "embed/src/entries/feedback.ts",
        telemetry: "embed/src/entries/telemetry.ts",
        faces: "embed/src/entries/faces.ts",
        overblast: "embed/src/entries/overblast.ts",
        // Website chat phase 3: the visitor side of a linked site (`visitor/seam.ts` says when).
        visitor: "embed/src/entries/visitor.ts",
        // A visitor's email, to get a request back: the field and "Find my requests", fetched by
        // `m/visitor.js` when a form, the basket or the card first needs them.
        recover: "embed/src/entries/recover.ts",
        // A visitor's voice note: the recorder, the bar and the player, fetched by `m/visitor.js` on the
        // first press of the microphone or when the history holds a note.
        voice: "embed/src/entries/voice.ts",
        // The embed, next (2026-09-25): the request and policy half of more logs, and monitoring
        // without the chat for a copy of `e.js` whose chat is off. `w.js` carries both statically.
        failures: "embed/src/entries/failures.ts",
        monitor: "embed/src/entries/monitor.ts",
        // The face preview the Overblast console frames: the embed's own
        // renderer drawing the face an owner is picking in the workspace's Settings.
        preview: "embed/src/entries/preview.ts",
        // Page prompts (2026-09-27): a signed `?obp=` link or a workspace page rule makes the chat speak first.
        prompts: "embed/src/entries/prompts.ts",
        // The chat's extras (2026-09-27): the page guide, transcript cards, human tool lines and the phone
        // sheet's scroll lock, fetched on the panel's first open (`panel/chat-seam.ts`).
        chat: "embed/src/entries/chat.ts",
        // The reassurance after a server error (2026-09-28, `tools.reassure`): fetched only after the telemetry
        // door accepted a 5xx from this site (`journey/reassure-rule.ts`).
        reassure: "embed/src/entries/reassure.ts",
        // Problem reports in the chat (2026-10-15): `InfiniteAgent.feedback`, the capabilities and `report_problem`,
        // fetched in idle time on a site whose app this browser knows (`report/mount.ts`).
        report: "embed/src/entries/report.ts",
        // The workspace's brand before the first open (2026-10-15): the theme and colour from the worker's site-config.
        brand: "embed/src/entries/brand.ts",
      },
      formats: ["es"],
      fileName: (_format, name) => `${name}.js`,
    },
  },
});
