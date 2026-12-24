/**
 * `dist/embed/m/faces.js` — the thirty pixel-emotion clips, fetched on the first non-idle mood.
 *
 * The seventh lazy module, and the cheapest one: `src/avatars/pixel-emotions.ts` is a table of
 * drawings — sixteen expressions and fourteen motions, each a handful of 8 × 8 frames — with two pure
 * lookups over it and nothing else. No renderer, no engine, no DOM.
 *
 * WHY IT IS NOT IN `e.js`. The loader's budget is 60 KB gzipped and the moods are worth about a
 * kilobyte of it gzipped — which is not nothing for a table most widgets never show. A visitor who
 * never opens the panel sees a resting face; a resting face is the mark and its blink, and those have
 * been in `e.js` since the first build. Everything past that is a thing that HAPPENED — a turn
 * started, an owner replied, a rule fired — and by then there has been an interaction and a fetch is
 * free.
 *
 * WHY IT IS NOT PART OF `m/avatar.js`. That one is the bloub family: ~50 KB of vendored engine, for
 * the sites that chose that face. The pixel face is the DEFAULT, so folding the moods in there would
 * make the majority of sites download the engine to see their own agent blink at them.
 *
 * The seam registers `moodFrameLookup` into `mini/brand.ts` (`registerMoodFrames`) and redraws; until
 * then, and for ever if the fetch never lands, `pixelFaceSvg` degrades to the three frames it already
 * has — `thinking` thinks and everything else is the mark, which is exactly what the widget did
 * before this module existed.
 */

export { moodFrameLookup } from "../../../src/avatars/pixel-emotions.js";
