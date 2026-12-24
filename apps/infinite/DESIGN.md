# 00 Mini — design brief (2026-09-11)

The product formerly labelled "Infinite Agent" in the UI is branded **00 Mini**: an AI agent you do
not install. Code names (`infinite`, `ia_` refs, `@00/agent-*`) do not change; only what a person
reads does. Three surfaces share one look:

| Surface | Where | Owner |
|---|---|---|
| **Full app** — Codex-like IDE/chat, every pane | `/app` (and any deep link the app already answers) | `src/App.vue` and the panes |
| **Floating 00 Mini** — one session, minimalist, over the landing page, follows the scroll | `/` (landing + widget), expand → `/app` | `src/mini/`, `src/landing/` |
| **Embedded 00 Mini** — the same widget on any website | `/e/<ref>.js` | `embed/src/panel/` |

The floating widget and the embed are **pixel-for-pixel the same UI**: both render the class names
and the CSS string in `src/mini/mini-css.ts` (import-free, so the 60 KB embed can carry it) and the
brand SVG in `src/mini/brand.ts`. The full app is the "expanded" reading of the same brand.

## Brand

- Name: **00 Mini**. Never "Infinite Agent" in copy (the plan keeps the working name in prose).
- Logo: the 8×8 pixel face of the main website (`landing/components/PixelFace.vue`), lit in mint on
  near-black. Vue port at `src/components/PixelFace.vue`; string SVG at `src/mini/brand.ts`
  (`pixelFaceSvg({ size, color, bg })`). The face blinks on idle, "thinks" while a run is in flight.
- Voice: short, plain, no exclamation marks. Feature claims match what ships.

## Tokens (the existing variable names stay; the values move to a Codex-neutral palette)

Light (default when the system asks for light):

```
--color-void: #ffffff      page
--color-card: #fafafa      grouped background
--color-panel: #f4f4f5     surfaces (sidebar, cards)
--color-panel-2: #ececee   raised / hover
--color-line: #e4e4e7      hairlines
--color-ink: #111113       text
--color-ink-dim: #6b6b74   secondary text
--color-ink-faint: #9b9ba3 tertiary (new)
--color-phosphor: #16a37a  the one accent (mint, darker for contrast on white)
--color-cyan: #2f8fd6  --color-amber: #c98a12  --color-red: #d64545
```

Dark:

```
--color-void: #0f0f10   --color-card: #131315   --color-panel: #18181b   --color-panel-2: #212124
--color-line: #2a2a2e   --color-ink: #ededef    --color-ink-dim: #9a9aa3  --color-ink-faint: #64646c
--color-phosphor: #4ade9b  --color-cyan: #5cc8e8  --color-amber: #ecc36b  --color-red: #f0555f
```

- Type: `-apple-system, "Inter", "Segoe UI", system-ui, sans-serif`; body 14px/1.55; small 12px;
  micro 11px. Mono: `"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace`, 12.5px.
- Radii: controls 10px, cards 14px, composer/widget 18px, launcher 999px.
- Shadows: `0 1px 2px rgba(0,0,0,.06)` on light cards; `0 12px 40px rgba(0,0,0,.18)` for floating.
- Primary button: ink on void (black on white / white on black), never mint. Mint is for status
  dots, the face, progress and links.
- Focus: 2px ring in `--color-phosphor` at 40% alpha, offset 1px. Every control keyboard-reachable.
- Motion: 160 ms ease-out; respect `prefers-reduced-motion`.

## The full app (Codex-like)

```
┌ sidebar 260 ┬──────────── thread ────────────┬ workspace (toggle) ┐
│ face 00 Mini│  messages, max-w 44rem centred │ Editor·Preview·Git │
│ + New thread│                                │ Terminal below     │
│ search      │                                │                    │
│ Today       │                                │                    │
│  · thread   │  ┌────────── composer ───────┐ │                    │
│ Yesterday   │  │ textarea                  │ │                    │
│ ─────────── │  │ [+] [model ▾] [sel]  [↑]  │ │                    │
│ Files Git … │  └───────────────────────────┘ │                    │
│ Connections │                                │                    │
│ Vault Move  │                                │                    │
└─────────────┴────────────────────────────────┴────────────────────┘
```

- Sidebar collapses to icons (≥ sm) and becomes a drawer on a phone. Threads grouped by day.
- Messages: user = right-aligned soft bubble (`--color-panel`), agent = full-width rendered
  markdown, no bubble. Tool calls = one compact "activity" card per run of consecutive calls
  ("Read 3 files", "Ran `npm test`") that expands to the detail. Status/download rows inline.
- Composer: one rounded card; attach image (paste, drop, button) → vision parts with thumbnails;
  model chip with download bar; selection chip; round send button; Stop while running.
- Markdown (`src/lib/markdown-lite.ts`, no dependency): headings, nested lists, task lists, tables,
  quotes, rules, links (new tab), images (workspace paths → blob URLs via AgentFs, http(s) as is),
  fenced code with language label + copy button + a small keyword highlighter. Escape first, always.
- Empty state: the face, "What are we building?", four suggestion chips.
- Keyboard: ⌘K command palette (new thread, open file, choose model, toggle workspace, theme,
  lock, move). Esc closes overlays.
- Light and dark, both first-class.

## The floating widget (and the embed)

- Launcher: a pill bottom-right, `position: fixed` (so it follows the scroll), face + "00 Mini".
- Panel: 400 × 640 max, `calc(100vh - 32px)` cap; under 480 px it is the whole screen (fixed, 100dvh, safe-area insets, 44 px close), and in the embed the page behind is locked and the sheet follows the keyboard (`embed/src/chat/phone.ts`).
- Header: face (thinking while busy), "00 Mini", one line under it (agent name or site name, model
  or "on this device"), actions: new thread · expand (full app; the embed hides it) · close.
- Body: the same row kinds as the app (user, agent markdown, activity line, status, footer, error),
  smaller type (13px).
- Composer: single rounded field, send on Enter, Shift+Enter newline, an attach button when the
  brain sees images, a Stop while running.
- Footer: "on your device only" / sponsor line; the embed keeps "Clear memory", and the embed's
  footer OPENS with "Powered by 00 Mini · " — a text-only link to the product origin `e.js` came
  from, always there and never an owner option (`embed/src/panel/credit.ts`). The app's own widget
  does not carry it: it is already 00 Mini.
- Class names (both implementations): `.mini`, `.mini-launcher`, `.mini-panel[data-open]`,
  `.mini-header`, `.mini-face`, `.mini-title`, `.mini-sub`, `.mini-actions`, `.mini-body`,
  `.mini-row.me|.them|.status|.tool|.error|.owner`, `.mini-md` (rendered markdown), `.mini-composer`,
  `.mini-input`, `.mini-send`, `.mini-footer`, `.mini-credit`, `.mini-offer`, `.mini-ask`,
  `.mini-hit`, `.mini-setup`.

## The landing (split) — `/`, and the widget is NOT on it

**The floating widget left this page.** It used to be here, live, because a widget in the corner was
the honest way to advertise a widget. The right half is now the widget's showcase, and a real one
moving over a movie of one is two things moving and no message — so `/` boots **no agent**, takes no
page tools and opens no vault, and the place where the widget is real is `/demo`.

**The two palettes.** Each half scopes `--half-ground`, `--half-ink`, `--half-accent` and nothing
inside it names a colour, so a scene reads correctly in whichever half it was mounted in.

| | Code | Websites |
|---|---|---|
| ground | `#0f0f10` near-black (both themes) | `#fbf7f2` warm paper · dark `#1a1614` |
| ink | `#ededef` | `#1a1614` · dark `#f3ede6` |
| accent | signal orange `#ff6a2a` | coral `#f0555f`, with amber `#ecc36b` as `--half-warm` |
| on the accent | `#0f0f10` | `#1a1614` |
| accent as TEXT | `#ff6a2a` | `#b5323c` · dark `#f0555f` |

**An accent is three decisions, not one** (phase D's contrast pass). `--half-accent` is the colour of
a pill, a rule and a dot. `--half-on-accent` is the ink that goes ON it — never `--half-ground`,
which was right on the Code half at 11:1 and 3.19:1 on the Websites half's primary call, and which
would have flipped that same button to a passing colour in dark by accident. `--half-accent-text` is
the accent at small sizes, where coral on paper is 3.19:1 and a darkened coral is the same hue at
4.5:1. A rule that overrides one of the three overrides all three.

**Dark is declared twice**, the way `src/style.css` declares light twice: once under
`prefers-color-scheme` guarded by `:not([data-theme="light"])`, once for the explicit
`html[data-theme="dark"]` the app's toggle writes. Until phase D the landing had only the media query,
so a reader who had chosen dark in the app on a light system got a light landing.

Mint stays the PRODUCT's status colour inside the app; the landing's Code half has its own heat.

**Under 900 px the Code half is 66 svh and the Websites half is 100 svh**, so the second product
PEEKS above the fold — a third of a screen of warm paper and coral under the first half's calls.
Stacked at a viewport each, the first screen of this page was one product and nothing else, and
"split" was a word only the desktop knew. `svh` and never `dvh`: the dynamic unit changes as a
phone's address bar hides, which is a hero that changes height under a moving thumb. The Code half's
scenes are told about the shorter box through `--sc-base` (12.5 px there), because every size in
those drawings is an `em` off that one number.

**The wordmark's "00" is the face** (`landing/WordFace.vue`): the seam's mark, both half titles, the
tour's header and `/features`' back button read *[face] Mini …*. It is an inline `<svg>` at 0.95 em —
the plate is 10.5 grid units around an 8-unit face, so that puts the FACE at the cap height of the
type beside it — with `aria-label="00"`, so a screen reader still reads "00 Mini Code". Below about
14 px the `em` rule gives an eight-pixel face and a smudge, so the two caption-sized marks (the tour,
`/features`) set it in pixels and centre it instead. Calls to action keep their words: a mark inside
"Open 00 Mini Code →" is a sticker, not a wordmark. The cells come from `brand.ts`'s `IDLE_00` — the
drawing is imported, never retyped — but not `pixelFaceSvg` itself, whose `aria-label` is baked in
and whose module the 60 KB embed carries.

**The reel rhythm.** Seven scenes a half, 4 s each, 600 ms cross-fade — one loop ≈ 28 s. The clock is
`sceneAt(t)` in `src/landing/reel.ts`, pure and tested; `Reel.vue` runs it on rAF. It pauses on
`document.hidden` and on hover, and under `prefers-reduced-motion` it STOPS on scene one with dots to
step (the dots are real buttons for everybody, and ← → work). A scene takes `{ progress, active }`
and holds no state and no timer of its own.

**A scene's clock starts when it starts fading in, not when it takes the stage** (`ReelFrame.play`).
The incoming layer used to be mounted at `progress: 0` for the whole 600 ms, which for scenes keyed
to a clock is an empty stage arriving over a finished picture — a cut wearing a fade. Each scene now
runs its own four seconds from the moment it begins to appear, so the outgoing tail and the incoming
opening overlap and the dissolve has two moving pictures in it. It is continuous across the turn
boundary by construction, and a scene holds its finished frame through its own fade-out.

**The drawing is `aria-hidden`; the group's one sentence is not.** Every scene is mock furniture — a
fake `ls` listing, invented commit hashes, a line of shop copy that is transparent until the beat
that lights it — and the reel, the story band and the tour each wrap it in a labelled `role="group"`
carrying the scene's own `aria` sentence. One label, and nothing under it.

**The hand-off.** `splitProgress(scrollY, vh)` ramps 0..1 over the first viewport: the seam slides
left, the Code half compresses to a rail with its title turned vertical, and at 0.92 it is HIDDEN —
`visibility: hidden` plus `inert` plus `aria-hidden`, which takes the pointer and the reading order
without taking the layout. Two CSS traps are load-bearing here and are commented at the rule: `fr`
may not appear inside `calc()` (it silently invalidates the whole track list), and the 160 ms rides
on two `@property`-registered numbers rather than on `grid-template-columns`, which does not
interpolate from a custom-property change.

**THE DOCUMENT'S HEIGHT MUST NEVER CHANGE DURING THE HAND-OFF** — the scroll-jitter rule, and the
reason the half above is hidden rather than removed. It was a `v-if` until 2026-09-12, and stacked
under 900 px that removal took a whole viewport of markup out of the flow ABOVE the reader: the
document lost 737 px, the browser moved the scroll to keep the picture still, the shorter position
was back under the threshold, the half returned, and the page bounced between two heights (measured
live at 599 px and at 375 px). Three rules keep it still. The half keeps its box. The hand-off does
not run at all while the halves are stacked (`stacked` in `LandingPage.vue` holds `--split` at 0; a
page with no seam has nothing to hand over). And both of the hand-off's booleans have
**hysteresis** — `codeHalfRailed` at 0.45/0.40 and `codeHalfShown` at 0.92/0.86 — so a reader parked
on a threshold cannot make either of them flip every frame. Scroll snapping belongs to the stacked
layout only, and `scroll-snap-type: none` is declared for the desktop rather than merely absent: a
snap point inside a transition pulls a reader back to a frame they were deliberately scrolling
through.

**The registry footnote asks rather than assumes.** `#owner`, `#journey` and `#leads` travel through
a worker that is dark on every build this repo makes, and they say so. That admission used to be a
constant, which meant the day the worker is switched on the page would keep apologising until
somebody edited a file. `landing/registry-live.ts` probes the public card route once, after the
first paint, with a well-formed ref that belongs to nobody (it must not mint an identity just by
being looked at); the module counts as ON only when the answer is JSON the worker would write — a
static site's own 404 page is not the registry answering — and a network error, a CORS refusal or
the `.invalid` placeholder are all "no". `footnoteFor(band, live)` is the whole rule, and when the
worker is enabled the three footnotes disappear on their own.

**The Code scenes** (`src/landing/scenes/code/`) are seven drawings in HTML, CSS and inline SVG, no
images and no library. Each one is keyed to `progress` alone — a prompt types, a listing prints, a
commit graph draws itself with `stroke-dashoffset`, a download bar fills — through one shared piece of
arithmetic (`beats.ts`: `beat`, `ease`, `entrance`, `stagger`, `stepAt`, `typed`), so the whole reel
rides ONE curve: 160 ms cubic ease-out for every entrance, four seconds a scene. Every window clamps
at both ends, which is the rule that stops a scene ending on an empty frame. Two things in them are
the product rather than a picture of it: the **real** `PixelFace` on its plate (scenes 1, 4, 5, 7,
with `mood` ids out of `avatars/mood.ts`) and a **real** QR code from `lib/qr.ts` that a camera can
scan. `SceneFrame.vue` carries the headline, the mono line and the stage, and every size inside a
scene is in `em` off one `--sc-base` — which is the whole of "the same scenes at a larger size".

A scene the reader is DRIVING — reduced motion, or the dots — is handed `progress: 1`, its finished
frame, not `0`. It was `0` while the scenes were placeholders and it read the same either way; with
seven scenes keyed to the clock it means an empty stage for exactly the people who cannot have the
animation.

The landing's marketing copy is English this round. What is **interactive** is keyed — the `/demo`
bar, and the tour and owner view when they land — because that is the product speaking.

## The Code tour — `/app?tour`

Five slides over the app **while it boots** (the boot is part of the show): the reel's own scenes 1,
2, 3, 5 and 6 at `--sc-base: 20px`, one keyed sentence each, dots, ← →, Escape or Skip, and a last
slide with **Start** (closes and focuses the composer) and **See all features**. It walks itself to
the last slide and stops there; an arrow or a dot takes it off auto for good. Reduced motion holds
every scene at `progress: 1` and advances nothing. Under 560 px it is a full-screen sheet.

Shown ONCE per browser — `00.infinite.tourSeen` in `localStorage`, set however it was closed — and
replayed from ⌘K ("Show the tour"). `?tour` is read in `App.vue`'s `onMounted` and stripped with
`replaceState`, exactly as `?claim` is. The decisions are pure and live in `src/tour/tour.ts`, which
imports NO component: it is reached from the app's top level, so anything it imported would land in
the entry chunk.

`/features` is the Code palette too, in both themes: the list is the Code half's own story (the
tour's last slide and the hero's secondary link are its two doors), and the hero's secondary link
shows the first three rows of `features.ts` on hover rather than a `title` tooltip.
