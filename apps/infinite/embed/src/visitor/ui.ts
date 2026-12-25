/**
 * `m/visitor.js` — THE WEBSITE CHAT'S VISITOR SIDE, DRAWN.
 *
 * Feature parity with the chat links, on the workspace's own website, inside the panel's closed shadow
 * root and nowhere else on the host page:
 *
 * NOTHING HERE CLICKS, FILLS OR SUBMITS ANYTHING ON THE HOST PAGE, and nothing here opens a link by
 * itself: a payment link is an anchor the visitor presses. The one
 * tab this module opens is the visitor's OWN request on its own page, on their press of "Open":
 * the worker's view-link door answers an `overblast.app/share/…` URL (`taskViewUrl` accepts nothing else),
 * opened with `noopener,noreferrer`, and the card keeps it as an anchor from then on — so a blocked
 * pop-up costs one more press, never a second mint.
 */

import { applyTranslations, currentLanguage, t } from "../../../src/i18n/i18n.js";
import { taxName } from "../tax-name.js";
import type { VisitorSurface } from "../panel/panel.js";
import type { HumanCheckOptions, MountVisitorOptions, VisitorHandle } from "./seam.js";
import { readHeaderEnvelope, resolveHeader, wordmarkFont } from "../header-identity.js";
import { draftKey, escapeAction, navStep, type NavAction } from "./nav-model.js";
import { fileToUpload, ok, sentenceOf, visitorDoor, type VisitorDoorClient } from "./door.js";
import { idbHistoryStore, loadCachedHistory, mergeHistory, saveCachedHistory, type CachedHistory } from "./history-cache.js";
import {
  addToCart,
  asksForTimes,
  bookingOf,
  filedSentence,
  slotQuery,
  closedInBasket,
  closedPartsOf,
  itemNotes,
  listPrice,
  localWhen,
  unavailableSentence,
  moneyMinorUnits,
  menuItemPricing,
  estimateSentence,
  firstMissing,
  formFields,
  rangeAnswer,
  formatMoney,
  localEstimate,
  localInputValue,
  menuSections,
  newHistory,
  normalizeCart,
  orderBody,
  logoOf,
  paymentSentence,
  pictureNote,
  pictureRefusal,
  pictureType,
  PICTURE_TYPES,
  pricingItemsOf,
  readEstimate,
  estimateRefusal,
  readMenu,
  selectionRefusal,
  setQuantity,
  slotField,
  tuckedFields,
  stripRows,
  taskViewUrl,
  weekRows,
  type BasketEstimate,
  type CartLine,
  type FormField,
  type MenuItem,
  type Selection,
  type StripRow,
  inSentence,
} from "./model.js";
import { clampTile, tileFromScroll, tileIndicator, tileKey, tileRestore } from "./tile.js";
import { FOCUSABLE, trapTarget } from "./a11y.js";
import { brandFor } from "./brand.js";
import { wearBrand } from "../panel/brand-wear.js";
import { markDot, mountMenu, photoStage, type MenuHandle } from "./menu-view.js";
import { photosOf, plainQuantity } from "./menu.js";
import { wholePrice } from "../price-per.js";
import { receiptOf, receiptText, type Receipt } from "./receipt.js";
import { mountSigning } from "./signing-view.js";
import { cleanEmail, emailedLine, redeemLine, RECOVER_MODULE, takeRecoverToken } from "./recover-model.js";
import type { EmailRow } from "./recover.js";
import { VOICE_MODULE, voiceRefusal, voiceSupported } from "./voice-model.js";
import { loadModule } from "../modules.js";
import { svg } from "./icons.js";
import { footerCredit } from "../panel/credit.js";
import { mapsLink } from "./maps-link.js";
import { codeField, colorField, durationField, filledRow, groupField, measureField, MORE_FIELDS_CSS, repeatField } from "./fields-more.js";
import { feel } from "../chat/feel.js";
import { emailField, FIELDS_CSS, grow, moreDetails, phoneField, placeField, withSuffix, type FieldBox } from "./fields-view.js";

/** How often the strip is re-read while the panel is open — the chat links' own task cadence. */
export const STRIP_POLL_MS = 30_000;
/** How long the human check may take before the question falls back to the site's own pages. */
export const HUMAN_CHECK_TIMEOUT_MS = 90_000;

export const VISITOR_CSS = `
.mini { --mv-ink-accent: var(--mini-accent-ink, color-mix(in srgb, var(--mini-accent) 70%, var(--mini-ink))); --mv-ink-red: color-mix(in srgb, var(--mini-red) 85%, var(--mini-ink)); }
/* Money states in fixed colours no brand repaints: paid is green, partially paid is amber (2026-09-26). */
.mini { --mv-ok: #0e7a55; --mv-warn: #8a5300; --mv-warn-bg: #fdf1d6; }
@media (prefers-color-scheme: dark) { .mini { --mv-ok: #34d399; --mv-warn: #fbbf24; --mv-warn-bg: rgb(251 191 36 / .14); } }
[data-theme="dark"] .mini, .mini[data-theme="dark"] { --mv-ok: #34d399; --mv-warn: #fbbf24; --mv-warn-bg: rgb(251 191 36 / .14); }
[data-theme="light"] .mini, .mini[data-theme="light"] { --mv-ok: #0e7a55; --mv-warn: #8a5300; --mv-warn-bg: #fdf1d6; }
.mini-strip { border-bottom: 1px solid var(--mini-line); background: var(--mini-card); padding: 5px 0 6px; display: flex; flex-direction: column; gap: 4px; position: relative; }
.mini-strip[hidden], .mini-tools[hidden], .mini-sheet[hidden] { display: none; }
.mv-bar { display: flex; align-items: center; gap: 4px; padding: 0 12px; min-height: 20px; min-width: 0; }
.mv-bar-label { font: 600 10.5px/1.2 var(--mini-font); color: var(--mini-dim); text-transform: uppercase; letter-spacing: .04em; margin-inline-end: 4px; white-space: nowrap; }
.mv-spacer { flex: 1; }
.mv-ind { display: flex; align-items: center; }
.mv-dotbtn { width: 18px; height: 18px; padding: 0; border: 0; background: transparent; cursor: pointer; display: inline-grid; place-items: center; border-radius: 50%; }
.mv-dotbtn::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--mini-line); box-shadow: inset 0 0 0 1px var(--mini-dim); }
.mv-dotbtn[aria-current="true"]::before { background: var(--mini-ink); box-shadow: none; }
.mv-count { font: 600 11px/1.2 var(--mini-font); color: var(--mini-dim); padding: 0 4px; white-space: nowrap; }
.mv-nav { display: none; width: 20px; height: 20px; padding: 0; border: 1px solid var(--mini-line); border-radius: 50%; background: transparent; color: var(--mini-ink); font: 600 13px/1 var(--mini-font); cursor: pointer; place-items: center; }
.mv-nav[disabled] { opacity: .35; cursor: default; }
@media (hover: hover) and (pointer: fine) { .mv-nav { display: inline-grid; } }
.mv-track { display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; scroll-behavior: smooth; overscroll-behavior-x: contain; scrollbar-width: none; align-items: flex-start; outline: none; }
.mv-track::-webkit-scrollbar { display: none; }
.mv-track:focus-visible { box-shadow: inset 0 0 0 2px var(--mini-accent); }
.mv-slide { flex: 0 0 100%; min-width: 0; box-sizing: border-box; padding: 2px 12px; scroll-snap-align: start; scroll-snap-stop: always; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.mv-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; }
.mv-acts { flex: none; display: inline-flex; align-items: center; gap: 6px; margin-inline-start: auto; }
.mv-chip { flex: none; font: 600 10px/1.5 var(--mini-font); padding: 0 7px; border-radius: 999px; color: var(--mini-dim); border: 1px solid currentColor; white-space: nowrap; }
.mv-chip[data-s="in_progress"] { color: var(--mv-warn); }
.mv-chip[data-s="completed"] { color: var(--mv-ink-accent); }
.mv-chip[data-s="draft"] { color: var(--mv-warn); }
.mv-livenow { flex: none; display: inline-flex; align-items: center; gap: 5px; color: var(--mv-ok); font: 600 11px/1.4 var(--mini-font); }
.mv-livenow::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
/* What a request holds, a name and its value on each line: the opened tile and the request's own screen. */
.mv-facts { display: grid; grid-template-columns: auto 1fr; gap: 5px 14px; margin: 0; font-size: 12px; }
.mv-facts dt { color: var(--mini-dim); }
.mv-facts dd { margin: 0; text-align: end; font-weight: 600; overflow-wrap: anywhere; }
.mv-facts a { color: var(--mv-ink-accent); }
.mv-slide .mv-facts { padding: 4px 0 2px; }
.mv-sheet-body > .mv-facts { font-size: 13.5px; gap: 9px 14px; }
.mv-title { flex: 1 1 8em; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--mini-ink); font: 600 12.5px/1.35 var(--mini-font); text-align: start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.mv-slide[data-done="1"] .mv-title { color: var(--mini-dim); }
.mv-slide[data-expanded="1"] .mv-title, .mv-slide[data-expanded="1"] .mv-sub { white-space: normal; }
.mv-sub { color: var(--mini-dim); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv-local { font-size: 11px; opacity: .8; }
.mv-renew { display: flex; align-items: center; gap: 8px; }
.mv-urgent { flex: none; font: 600 10px/1.4 var(--mini-font); padding: 0 6px; border-radius: 999px; color: var(--mv-ink-red); border: 1px solid currentColor; }
.mv-act, .mv-open-row a, .mv-open-row button { flex: none; font: 600 11.5px/1.2 var(--mini-font); padding: 3px 9px; border-radius: var(--mini-r-sm); border: 1px solid var(--mini-line); color: var(--mini-ink); background: transparent; text-decoration: none; cursor: pointer; white-space: nowrap; }
.mv-act-pay, .mini-paylink { border-color: var(--mv-ink-accent); color: var(--mv-ink-accent); }
.mini-paylink { font: 600 12px/1.2 var(--mini-font); padding: 4px 10px; border-radius: var(--mini-r-sm); border: 1px solid var(--mini-accent); background: transparent; text-decoration: none; cursor: pointer; }
.mv-open-row { flex: none; display: inline-flex; }
.mv-open-row button[disabled] { opacity: .5; cursor: default; }
.mv-paid { flex: none; color: var(--mv-ok); font-weight: 600; font-size: 11.5px; }
.mv-partial { color: var(--mv-warn); font-weight: 600; }
.mv-partial > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; padding: 1px 7px; border-radius: 999px; background: var(--mv-warn-bg); }
.mv-history-toggle { flex: none; border: 0; background: transparent; color: var(--mini-dim); font: 600 11px/1.2 var(--mini-font); text-decoration: underline; cursor: pointer; padding: 2px 0; white-space: nowrap; }
.mv-bar .mv-note { font-size: 11px; margin-inline-end: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.mv-live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .mv-track { scroll-behavior: auto; } }
/* A finger: every press is 40 px (2026-12-25). Dots that near each other cannot be, so the arrows and
   "2 of 3" stand in for them; the bar takes the strip's own padding back, so it grows by little. */
.mv-ind .mv-touch { display: none; }
@media (pointer: coarse) {
  .mv-dotbtn { display: none; }
  .mv-ind .mv-touch { display: inline; }
  .mv-bar[data-many] .mv-nav { display: inline-grid; width: 40px; height: 40px; border: 0; font-size: 20px; }
  .mv-history-toggle { min-height: 40px; }
  .mini-strip .mv-bar { margin-block: -5px -4px; }
  .mv-act, .mv-open-row a, .mv-open-row button, .mini-paylink { display: inline-flex; align-items: center; min-height: 40px; padding: 3px 12px; }
  .mv-title { min-height: 40px; }
  .mv-detail-open > a, .mv-detail-open > button, .mv-detail-acts .mv-btn { min-height: 40px; }
}
/* "+ New request" and its row: 8 px clear of the composer below, and the same 12 px inset as the composer's
   own edge, so the button starts where the text box does (2026-10-01). */
.mini-tools { display: flex; flex-wrap: wrap; gap: 6px; padding: 7px 12px 8px; background: var(--mini-card); border-top: 1px solid var(--mini-line); }
.mv-tool { border: 1px solid var(--mini-line); border-radius: 999px; padding: 5px 11px; background: transparent; color: var(--mini-ink); font: 600 12px/1.2 var(--mini-font); cursor: pointer; }
.mv-tool:hover { border-color: var(--mini-accent); }
.mini-sheet { position: absolute; inset: 0; z-index: 5; overflow: hidden; }
/* One screen per page; a screen opened from another slides in over it, and Back slides it off to the
   right (to the left in a right-to-left panel). Reduced motion: no slide at all (nav-model.ts). */
.mv-page { position: absolute; inset: 0; background: var(--mini-void); display: flex; flex-direction: column; }
@media (prefers-reduced-motion: no-preference) {
  .mv-page[data-enter] { animation: mv-in .22s cubic-bezier(.2, .8, .2, 1); }
  .mv-page[data-leave] { animation: mv-out .2s ease-in forwards; z-index: 1; }
  [dir="rtl"] .mv-page[data-enter] { animation-name: mv-in-rtl; }
  [dir="rtl"] .mv-page[data-leave] { animation-name: mv-out-rtl; }
}
@keyframes mv-in { from { transform: translateX(100%); } }
@keyframes mv-out { to { transform: translateX(100%); } }
@keyframes mv-in-rtl { from { transform: translateX(-100%); } }
@keyframes mv-out-rtl { to { transform: translateX(-100%); } }
.mv-sheet-head { display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 4px; border-bottom: 1px solid var(--mini-line); background: var(--mini-card); }
.mv-sheet-head b { flex: 1; min-width: 0; font: 600 14px/1.2 var(--mini-font); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mv-back { flex: none; display: inline-flex; align-items: center; gap: 2px; border: 0; background: transparent; color: var(--mini-accent-ink, var(--mini-ink)); font: 600 13px/1 var(--mini-font); padding: 8px 8px; border-radius: 8px; cursor: pointer; }
.mv-back:hover { background: var(--mini-panel-2); }
.mv-back-chev { font-size: 20px; line-height: 14px; margin-top: -2px; }
[dir="rtl"] .mv-back-chev { transform: scaleX(-1); }
/* On a phone the chat's own ✕ is thumb-sized (chat/css.ts); a screen's ✕ and Back are the same targets. */
@media (max-width: 480px) { .mv-sheet-head .mini-icon { width: 44px; height: 44px; font-size: 18px; } .mv-back { min-height: 44px; font-size: 15px; } }
/* The About sheet (2026-10-01): a card, rows that are whole targets, groups with a heading. */
.mv-about-card { display: flex; gap: 12px; align-items: center; }
.mv-about-card .mv-card-logo { width: 52px; height: 52px; border-radius: 12px; object-fit: contain; flex: none; }
.mv-card-face { width: 52px; height: 52px; flex: none; display: flex; }
.mv-card-face .mini-face { width: 52px; height: 52px; }
.mv-card-who { min-width: 0; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.mv-card-name { font: 700 16px/1.25 var(--mini-font); }
.mv-card-line { margin: 0; }
/* In the sheet's scrolling column nothing here shrinks: a long About sheet scrolls, it never squashes a group. */
.mv-about-card, .mv-hours, .mv-group, .mv-group-rows, .mv-row { flex-shrink: 0; }
.mv-group { display: flex; flex-direction: column; gap: 6px; }
.mv-group-rows > .mv-note { margin: 0; padding: 12px; }
.mv-group-rows { display: flex; flex-direction: column; border: 1px solid var(--mini-line); border-radius: var(--mini-r-md, 10px); overflow: hidden; background: var(--mini-card); }
.mv-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 9px 12px; border: 0; border-top: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink); text-align: start; text-decoration: none; font: 400 13px/1.3 var(--mini-font); cursor: pointer; }
.mv-row:first-child { border-top: 0; }
.mv-row:hover { background: var(--mini-panel-2); }
.mv-row[data-confirm] b { color: var(--mv-ink-red); }
.mv-row-icon { flex: none; display: flex; color: var(--mini-dim); }
.mv-row-words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mv-row-words b { font-weight: 600; overflow-wrap: anywhere; }
.mv-row-words span { font-size: 12px; color: var(--mini-dim); }
.mv-row-count { flex: none; min-width: 22px; padding: 2px 7px; border-radius: 999px; background: var(--mini-panel-2); color: var(--mini-ink); font: 600 12px/1.3 var(--mini-font); text-align: center; }
.mv-row-chev { flex: none; display: flex; color: var(--mini-faint); }
[dir="rtl"] .mv-row-chev { transform: scaleX(-1); }
.mv-about-credit { align-self: center; margin-top: 4px; font-size: 11px; color: var(--mini-faint); text-decoration: none; }
.mv-about-credit:hover { text-decoration: underline; }
.mv-detail { margin: 0; font-size: 13px; }
.mv-detail-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.mv-detail-open > a, .mv-detail-open > button { display: inline-flex; align-items: center; min-height: 34px; padding: 7px 14px; border: 1px solid var(--mini-line); border-radius: 999px; background: transparent; color: var(--mini-ink); font: 600 13px/1.2 var(--mini-font); text-decoration: none; cursor: pointer; }
.mv-sheet-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.mv-sheet-foot { padding: 10px 12px; border-top: 1px solid var(--mini-line); display: flex; gap: 8px; align-items: center; background: var(--mini-card); }
.mv-sheet-foot .mv-grow { flex: 1; font-size: 12px; color: var(--mini-dim); }
.mv-section { font: 600 11px/1.2 var(--mini-font); color: var(--mini-dim); text-transform: uppercase; letter-spacing: .04em; margin-top: 4px; }
.mv-item { border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); padding: 9px 11px; display: flex; gap: 10px; align-items: flex-start; }
.mv-item img { width: 52px; height: 52px; object-fit: cover; border-radius: 8px; flex: none; }
.mv-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; }
.mv-item-text b { font-weight: 600; }
.mv-item-text span { color: var(--mini-dim); font-size: 11.5px; }
.mv-btn { border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink); border-radius: var(--mini-r-sm); padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font); }
.mv-btn.mv-primary { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mv-btn[disabled] { opacity: .5; cursor: default; }
.mv-qty { display: inline-flex; align-items: center; gap: 6px; }
.mv-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.mv-field > span { font-weight: 600; }
.mv-field input, .mv-field select, .mv-field textarea { box-sizing: border-box; min-height: 34px; padding: 7px 9px; border-radius: var(--mini-r-sm); border: 1px solid var(--mini-line); background: var(--mini-void); color: var(--mini-ink); font: 400 13px/1.4 var(--mini-font); }
/* ONE HEIGHT (the input standard, 2026-09-29): text, select, date and time boxes alike; a date box drawn by
   Safari is otherwise shorter, and a finger gets a taller box with 16px text so iOS does not zoom. */
.mv-field input[type="date"], .mv-field input[type="time"], .mv-field input[type="datetime-local"] { -webkit-appearance: none; appearance: none; }
.mv-field input::-webkit-datetime-edit, .mv-field input::-webkit-datetime-edit-fields-wrapper { padding: 0; }
.mv-field input[type="checkbox"], .mv-field input[type="radio"] { min-height: 0; }
@media (pointer: coarse) { .mv-field input, .mv-field select, .mv-field textarea { font-size: 16px; } }
@media (pointer: coarse) { .mv-field input, .mv-field select, .mv-field textarea { min-height: 40px; } }
.mv-field textarea { min-height: 70px; resize: vertical; }
.mv-field textarea.mv-grow { min-height: 34px; resize: none; }
@media (pointer: coarse) { .mv-field textarea.mv-grow { min-height: 40px; } }
.mini-sheet ::placeholder { color: var(--mini-dim); opacity: 1; }
.mv-check { display: flex; gap: 6px; align-items: center; font-weight: 400 !important; }
.mv-range { display: flex; gap: 6px; align-items: center; }
.mv-range input { flex: 1; min-width: 0; }
.mv-note { color: var(--mini-dim); font-size: 11.5px; }
.mv-err { color: var(--mv-ink-red); font-size: 12px; margin: 0; }
.mv-slots { display: flex; flex-wrap: wrap; gap: 6px; }
.mv-slot { border: 1px solid var(--mini-line); border-radius: 999px; padding: 4px 10px; background: transparent; color: var(--mini-ink); cursor: pointer; font: 500 12px/1.2 var(--mini-font); }
.mv-slot[data-on="1"] { border-color: var(--mv-ink-accent); color: var(--mv-ink-accent); }
.mv-card-logo { width: 56px; height: 56px; border-radius: 12px; object-fit: cover; }
.mv-open { font: 600 12px/1.3 var(--mini-font); }
.mv-open[data-open="1"] { color: var(--mv-ink-accent); }
.mv-open[data-open="0"] { color: var(--mini-dim); }
.mv-hours { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; font-size: 12px; }
.mv-human iframe { width: 100%; height: 80px; border: 0; }
.mini-pic { display: block; max-width: min(220px, 100%); max-height: 220px; margin-top: 6px; border-radius: var(--mini-r-md); object-fit: cover; }
.mv-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; font-size: 12px; color: var(--mini-dim); }
.mv-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv-chip[hidden], .mini-attach[hidden] { display: none; }

/* ── the visual menu, one plate at a time (menu-view.ts; the chat links' chat-menu.js) ────────── */
.mv-sheet-body.mm-body { padding: 0; gap: 0; overflow: hidden; }
.mm-chips { flex: none; display: flex; gap: 6px; overflow-x: auto; padding: 8px 12px; border-bottom: 1px solid var(--mini-line); background: var(--mini-card); scrollbar-width: none; position: sticky; top: 0; z-index: 2; }
.mm-chips::-webkit-scrollbar { display: none; }
.mm-chip { flex: none; min-height: 32px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--mini-line); background: var(--mini-void); color: var(--mini-ink); font: 500 12.5px/1.2 var(--mini-font); white-space: nowrap; cursor: pointer; }
.mm-chip[aria-current="true"] { background: var(--mini-brand, var(--mini-ink)); border-color: var(--mini-brand, var(--mini-ink)); color: var(--mini-on-brand, var(--mini-void)); font-weight: 600; }
.mm-scroll { flex: 1; min-height: 0; position: relative; overflow-y: auto; overscroll-behavior: contain; scroll-snap-type: y mandatory; scroll-behavior: smooth; scrollbar-width: none; outline: none; }
.mm-scroll::-webkit-scrollbar { display: none; }
.mm-scroll:focus-visible { box-shadow: inset 0 0 0 2px var(--mv-ink-accent); }
.mm-slide { position: relative; height: 100%; overflow: hidden; scroll-snap-align: start; scroll-snap-stop: always; background: #16161a; }
.mm-wrap, .mm-gallery { position: absolute; inset: 0; background: #1c1c21; }
.mm-media { width: 100%; height: 100%; object-fit: cover; display: block; opacity: 0; transition: opacity .25s ease; }
.mm-media.on { opacity: 1; }
.mm-gallery { display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; scroll-behavior: smooth; overscroll-behavior-x: contain; scrollbar-width: none; outline: none; }
.mm-gallery::-webkit-scrollbar { display: none; }
.mm-gallery:focus-visible { box-shadow: inset 0 0 0 3px #ffffff; }
.mm-frame { flex: 0 0 100%; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; }
/* The words over the picture, on a scrim dark enough to read in either theme: a photo is a photo in both. */
.mm-scrim { position: absolute; inset: auto 0 0 0; padding: 64px 14px 14px; display: flex; flex-direction: column; gap: 3px; color: #ffffff; background: linear-gradient(to top, rgba(10,10,12,.88) 55%, transparent); }
.mm-scrim h4 { margin: 0; font: 700 19px/1.2 var(--mini-font); }
/* An item's page from a card in the conversation: the pictures on top, then the words on the page's own ground. */
.mm-stage { position: relative; flex: none; aspect-ratio: 4 / 3; max-height: 46vh; border-radius: var(--mini-r-md); overflow: hidden; background: #1c1c21; }
.mm-stage > .mm-dots { position: absolute; inset: auto 0 10px 0; margin: 0; justify-content: center; pointer-events: none; }
.mm-item-price { margin: 0; font: 700 17px/1.3 var(--mini-font); color: var(--mini-ink); }
.mm-item-desc { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--mini-ink); white-space: pre-line; overflow-wrap: anywhere; }
.mm-price { margin: 0; font: 600 14px/1.3 var(--mini-font); }
.mm-desc { margin: 0; font-size: 13px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.mm-dots { display: flex; gap: 5px; margin-bottom: 4px; }
.mm-dots span { width: 6px; height: 6px; border-radius: 3px; background: rgba(255,255,255,.45); transition: width .2s; }
.mm-dots span.on { width: 16px; background: #ffffff; }
.mm-ctl { margin-top: 8px; display: flex; }
.mm-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px; border-radius: 999px; font-size: 14px; }
.mm-scrim .mv-btn.mv-primary { box-shadow: inset 0 0 0 1px rgba(255,255,255,.45); }
.mm-stepper { display: inline-flex; align-items: center; gap: 4px; padding: 3px; border-radius: 999px; background: var(--mini-void); color: var(--mini-ink); border: 1px solid var(--mini-line); }
.mm-stepper button { width: 36px; height: 36px; border-radius: 50%; border: 0; background: var(--mini-panel); color: var(--mini-ink); display: grid; place-items: center; cursor: pointer; }
.mm-count { min-width: 24px; text-align: center; font-weight: 700; }
.mm-list { background: var(--mini-void); padding: 14px; display: flex; flex-direction: column; }
.mm-list h4 { margin: 0 0 6px; font: 700 17px/1.25 var(--mini-font); color: var(--mini-ink); }
.mm-part { color: var(--mini-dim); font-weight: 500; }
.mm-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.mm-row { display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 6px 0; border-bottom: 1px solid var(--mini-line); }
.mm-row:last-child { border-bottom: 0; }
.mm-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mm-row-name { font: 600 13.5px/1.3 var(--mini-font); color: var(--mini-ink); }
.mm-row-desc { font-size: 12px; color: var(--mini-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-note { margin: 0; font-size: 12px; line-height: 1.4; opacity: .9; }
.mm-list .mm-note { color: var(--mini-dim); }
.mm-row-price { font: 600 13px/1.2 var(--mini-font); color: var(--mv-ink-accent); white-space: nowrap; }
.mm-list .mm-ctl { margin: 0; flex: none; }
.mm-list .mm-btn { min-height: 36px; padding: 0 12px; font-size: 13px; }

/* ── the receipt (chat links' P1-7) ─────────────────────────────────────────────────────────── */
.mv-receipt { align-self: stretch; background: var(--mini-void); border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); overflow: hidden; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
.mv-receipt-head { display: flex; gap: 10px; align-items: center; padding: 11px 12px; border-bottom: 1px solid var(--mini-line); }
.mv-receipt-tick { width: 30px; height: 30px; flex: none; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--mini-accent) 16%, transparent); color: var(--mv-ink-accent); }
.mv-receipt-tick[data-wait] { background: var(--mv-warn-bg); color: var(--mv-warn); }
.mv-receipt-head:last-child { border-bottom: 0; }
.mv-receipt-head + .mv-receipt-acts { padding-top: 11px; }
@media (prefers-reduced-motion: no-preference) {
  .mv-receipt-tick:not([data-wait]) { animation: mv-pop .32s cubic-bezier(.2, 1.1, .3, 1) .06s backwards; }
  .mv-receipt-tick:not([data-wait]) path { stroke-dasharray: 24; animation: mv-tick .3s ease-out .2s backwards; }
  @keyframes mv-pop { from { transform: scale(.6); opacity: 0 } }
  @keyframes mv-tick { from { stroke-dashoffset: 24 } }
}
.mv-receipt-title { font: 600 13.5px/1.3 var(--mini-font); }
.mv-receipt-sub { margin: 0; font-size: 12px; color: var(--mini-dim); }
.mv-receipt-lines { padding: 9px 12px 11px; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
.mv-receipt-line, .mv-receipt-total { display: flex; justify-content: space-between; gap: 10px; }
.mv-receipt-line span:last-child, .mv-receipt-total span:last-child { flex: none; white-space: nowrap; }
.mv-receipt-total { padding-top: 8px; margin-top: 3px; border-top: 1px dashed var(--mini-line); font-weight: 600; }
.mv-receipt-acts { display: flex; flex-direction: column; gap: 7px; padding: 0 12px 12px; }
.mv-pay { display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 42px; border-radius: var(--mini-r-sm); background: var(--mini-ink); color: var(--mini-void); text-decoration: none; font: 600 14px/1 var(--mini-font); }
.mv-receipt-acts .mv-btn { min-height: 40px; }
.mv-receipt-fine { font-size: 11.5px; color: var(--mini-dim); text-align: center; }

/* ── documents to sign (signing-view.ts; the chat links' signing strip and sheet) ────────────── */
.mv-doc { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 12px; border: 0; background: transparent; color: var(--mini-ink); text-align: start; cursor: pointer; font: inherit; }
.mv-doc:hover { background: var(--mini-panel); }
.mv-doc-icon { width: 28px; height: 28px; flex: none; border-radius: 8px; display: grid; place-items: center; background: var(--mini-panel-2); color: var(--mini-dim); }
.mv-doc-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mv-doc-name { font: 600 12.5px/1.3 var(--mini-font); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mv-doc-state { font-size: 11.5px; color: var(--mini-dim); }
.mv-doc-cta { flex: none; font: 600 12px/1 var(--mini-font); color: var(--mv-ink-accent); }
.mv-doc-cta.done { color: var(--mini-dim); }
.mv-sheet-body.mv-sign-body { padding: 0; overflow: hidden; }
/* The document is paper in both themes, in a frame that can run nothing. */
.mv-sign-doc { flex: 1; min-height: 120px; width: 100%; border: 0; background: #ffffff; }
.mv-sheet-foot.mv-sign-foot { flex-direction: column; align-items: stretch; max-height: 58%; overflow-y: auto; }
.mv-sign-wait { text-align: center; font-size: 13px; color: var(--mini-dim); padding: 4px 0; }
.mv-sign-wait.done { color: var(--mv-ink-accent); font-weight: 600; }
.mv-sign-tabs { display: flex; gap: 6px; }
.mv-sign-tabs .mv-btn[aria-pressed="true"] { border-color: var(--mv-ink-accent); font-weight: 700; }
.mv-sign-padwrap { position: relative; }
.mv-sign-pad { width: 100%; height: 120px; display: block; border: 1px dashed var(--mini-dim); border-radius: 10px; background: #ffffff; touch-action: none; cursor: crosshair; }
.mv-sign-hint { position: absolute; inset: 0; display: grid; place-items: center; color: #6b6b74; font-size: 13px; pointer-events: none; }
.mv-sign-adopt { font-size: 12.5px; line-height: 1.4; align-items: flex-start !important; }
.mv-sign-steps { margin: 0; padding-inline-start: 18px; font-size: 12.5px; line-height: 1.5; }
.mv-sign-guidance { font-size: 12px; color: var(--mini-dim); }
.mv-sign-guidance summary { cursor: pointer; color: var(--mini-ink); }
.mv-sign-guidance ul { margin: 6px 0; padding-inline-start: 18px; }
.mv-sign-guidance p { margin: 4px 0 0; }
.mv-sign-acts { display: flex; gap: 8px; justify-content: flex-end; }
@media (prefers-reduced-motion: reduce) { .mm-scroll, .mm-gallery { scroll-behavior: auto; } .mm-media, .mm-dots span { transition: none; } }
`;

/**
 * THE PAPERCLIP, copied verbatim from @tabler/icons' `icons/outline/paperclip.svg` (fetched with `curl -L`
 * from jsdelivr on 2026-09-25; CLAUDE.md: path data is fetched, never written from memory).
 */
/** Tabler's `microphone` (outline), fetched with `curl -L` from @tabler/icons 3.48.0. */
export const MIC_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M9 5a3 3 0 0 1 3 -3a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3l0 -5" /><path d="M5 10a7 7 0 0 0 14 0" />' +
  '<path d="M8 21l8 0" /><path d="M12 17l0 4" /></svg>';

export const PAPERCLIP_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5" />' +
  "</svg>";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* a browser that refuses storage keeps the basket for this page only */
  }
}

function injectCss(shadow: ShadowRoot): void {
  if (shadow.querySelector("style[data-mini-visitor]")) return;
  const style = el("style", { textContent: VISITOR_CSS + FIELDS_CSS + MORE_FIELDS_CSS });
  style.setAttribute("data-mini-visitor", "1");
  // BEFORE A BRAND ALREADY WORN (2026-10-15, `panel/brand-wear.ts`): the brand's fills must stay the last word,
  // and since the panel wears its brand from the first frame, this sheet can arrive after it.
  const brand = shadow.querySelector("style[data-mini-brand]");
  if (brand) brand.before(style);
  else shadow.append(style);
}

/** The panel is the sheet's containing block: a floating panel is static, and a sheet must sit over it. */
function anchorSheet(surface: VisitorSurface): void {
  const panelEl = surface.sheet.parentElement;
  if (panelEl && getComputedStyle(panelEl).position === "static") panelEl.style.position = "relative";
}

interface Sheet {
  body: HTMLElement;
  foot: HTMLElement;
  /** The screen is DONE (a form sent, an order placed): back to the chat, its draft forgotten. */
  close(): void;
  /** Up one level, exactly as "‹ Back" and Escape: to the parent screen, or the chat when there is none. */
  back(): void;
}

interface SheetOptions {
  /** The screen one level up: what Back (and Escape) opens again. Absent: the chat. */
  back?: () => void;
  /** Runs however the screen ends: Back, Escape, ×, or done. */
  onClose?: () => void;
  /** Keep what was typed when Back leaves this screen, for the next time it opens under the same key. */
  draft?: string;
}

/** Per panel: the screen on top, and the one leaving while its parent is drawn underneath. */
interface Screen {
  page: HTMLElement;
  end: (action: NavAction) => void;
  /** A newer screen took its place (opened from it): its own later calls navigate nowhere. */
  replaced: boolean;
}
interface Nav {
  current: Screen | null;
  leaving: HTMLElement | null;
  /** What had focus in the chat before the first screen opened: focus goes back there. */
  opener: HTMLElement | null;
  listening: boolean;
}
const navs = new WeakMap<VisitorSurface, Nav>();
/** What Back or × left typed, per draft key, for this page load. A finished screen forgets it. */
const drafts = new Map<string, Map<string, string>>();

let sheetSeq = 0;

const motionReduced = (): boolean => {
  try {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
};

/** Animate a page in from the right (`data-enter`), or out to the right and then away (`data-leave`). */
function slide(page: HTMLElement, way: "enter" | "leave", after?: () => void): void {
  if (motionReduced()) {
    if (way === "leave") page.remove();
    after?.();
    return;
  }
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    page.removeAttribute(`data-${way}`);
    if (way === "leave") page.remove();
    after?.();
  };
  page.setAttribute(`data-${way}`, "");
  page.addEventListener("animationend", finish, { once: true });
  setTimeout(finish, 320); // an animation that never ran (a hidden panel) still ends
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
function draftFields(root: HTMLElement): Array<{ key: string; field: Field }> {
  const counts = new Map<string, number>();
  return [...root.querySelectorAll<Field>("input, textarea, select")]
    .filter((f) => !(f instanceof HTMLInputElement && (f.type === "file" || f.type === "hidden")))
    .map((field) => {
      const label = field.closest(".mv-field")?.querySelector("span")?.textContent ?? "";
      const type = field instanceof HTMLInputElement ? field.type : "";
      // A name made new at every draw (a colour's choices) says what it is in `data-draft`.
      const name = field.dataset.draft ?? field.name ?? "";
      const base = draftKey(label, field.tagName, type, name, 0).slice(0, -2);
      const nth = counts.get(base) ?? 0;
      counts.set(base, nth + 1);
      return { key: draftKey(label, field.tagName, type, name, nth), field };
    });
}
function snapshotDraft(root: HTMLElement): Map<string, string> {
  const out = new Map<string, string>();
  for (const { key, field } of draftFields(root)) {
    if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) out.set(key, field.checked ? "1" : "");
    else if (field.value) out.set(key, field.value);
  }
  return out;
}
/** Put a draft back, once per field, and tell the screen as typing would (its own listeners keep its answers). */
function restoreDraft(root: HTMLElement, draft: Map<string, string>, restored: Set<string>): void {
  for (const { key, field } of draftFields(root)) {
    if (restored.has(key) || !draft.has(key)) continue;
    restored.add(key);
    const v = draft.get(key)!;
    if (field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")) field.checked = v === "1";
    else field.value = v;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function openSheet(surface: VisitorSurface, title: string, options: SheetOptions | (() => void) = {}): Sheet {
  const opts: SheetOptions = typeof options === "function" ? { onClose: options } : options;
  let nav = navs.get(surface);
  if (!nav) {
    nav = { current: null, leaving: null, opener: null, listening: false };
    navs.set(surface, nav);
  }
  const state = nav;
  const container = surface.sheet;
  if (!state.current && !state.leaving) state.opener = surface.shadow.activeElement as HTMLElement | null;

  const back = el("button", { className: "mv-back", type: "button" }, [el("span", { className: "mv-back-chev", textContent: "‹" }), el("span", { textContent: t("Back") })]);
  const x = el("button", { className: "mini-icon mv-x", type: "button", textContent: "✕", title: t("Close") });
  x.setAttribute("aria-label", t("Close"));
  const heading = el("b", { textContent: title, id: `mv-sheet-${++sheetSeq}` });
  heading.dir = "auto";
  const body = el("div", { className: "mv-sheet-body" });
  const foot = el("div", { className: "mv-sheet-foot" });
  foot.hidden = true;
  const page = el("div", { className: "mv-page" }, [el("div", { className: "mv-sheet-head" }, [back, heading, x]), body, foot]);
  page.setAttribute("role", "dialog");
  page.setAttribute("aria-modal", "true");
  page.setAttribute("aria-labelledby", heading.id);

  // In: over the screen it replaces (which goes once this one has arrived), or under the one Back is
  // taking away (drawn first, so the parent is there as the child slides off it).
  const previous = state.current;
  container.hidden = false;
  if (state.leaving?.isConnected) {
    container.insertBefore(page, state.leaving);
    state.leaving = null;
  } else if (previous) {
    container.append(page);
    slide(page, "enter", () => previous.page.remove());
  } else {
    container.replaceChildren(page);
    slide(page, "enter");
  }

  // The draft this screen left on Back, put back as its fields are drawn (some arrive later: a form read
  // from the worker, the email row once its module loads).
  const kept = opts.draft ? drafts.get(opts.draft) : undefined;
  const restored = new Set<string>();
  let watcher: MutationObserver | null = null;
  if (kept?.size) {
    restoreDraft(body, kept, restored);
    if (typeof MutationObserver !== "undefined") {
      watcher = new MutationObserver(() => restoreDraft(body, kept, restored));
      watcher.observe(body, { childList: true, subtree: true });
    }
  }

  let open = true;
  const me: Screen = { page, end: () => {}, replaced: false };
  const end = (action: NavAction): void => {
    if (!open) return;
    open = false;
    watcher?.disconnect();
    // Replaced by a screen opened from it: that one is the visitor's now, and this one only goes quiet.
    if (me.replaced) return;
    const step = navStep(action, !!opts.back);
    if (opts.draft) {
      if (step.draft === "keep") drafts.set(opts.draft, snapshotDraft(body));
      else drafts.delete(opts.draft);
    }
    if (state.current?.page === page) state.current = null;
    opts.onClose?.();
    const toChat = (): void => {
      slide(page, "leave", () => {
        if (state.current) return;
        container.hidden = true;
        container.replaceChildren();
      });
      if (!state.current && state.opener?.isConnected) state.opener.focus({ preventScroll: true });
    };
    if (step.to === "parent") {
      // The parent is drawn underneath first (openSheet sees `leaving`), then this one slides off it.
      state.leaving = page;
      opts.back!();
      state.leaving = null;
      toChat(); // the same slide; it hides the layer only if the parent drew no screen after all
      return;
    }
    if (step.to === "closed") {
      page.remove();
      container.hidden = true;
      container.replaceChildren();
      surface.closePanel();
      return;
    }
    toChat();
  };
  me.end = end;
  if (previous) previous.replaced = true;
  state.current = me;

  back.addEventListener("click", () => end("back"));
  x.addEventListener("click", () => end("dismiss"));
  if (!state.listening) {
    state.listening = true;
    // CAPTURE, on the shadow root: Escape on a screen goes back one level, and never reaches the panel's
    // own Escape (which closes the chat, as it should from the chat itself).
    surface.shadow.addEventListener(
      "keydown",
      (ev) => {
        const e = ev as KeyboardEvent;
        const top = state.current;
        if (!top) return;
        if (e.key === "Escape" && escapeAction(true) === "back") {
          e.preventDefault();
          e.stopPropagation();
          top.end("back");
          return;
        }
        if (e.key !== "Tab") return;
        const list = [...top.page.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === surface.shadow.activeElement);
        const to = trapTarget(list.indexOf(surface.shadow.activeElement as HTMLElement), list.length, e.shiftKey);
        if (to === null) return;
        e.preventDefault();
        list[to]?.focus();
      },
      true,
    );
  }
  // After the opener has drawn the content: a screen's controls are appended just after this returns.
  setTimeout(() => {
    if (!open || page.contains(surface.shadow.activeElement)) return;
    const first = page.querySelector<HTMLElement>("[data-autofocus]") ?? [...body.querySelectorAll<HTMLElement>(FOCUSABLE)][0] ?? back;
    first.focus({ preventScroll: true });
  }, 60);
  return { body, foot, close: () => end("done"), back: () => end("back") };
}

export function mountVisitor(o: MountVisitorOptions): VisitorHandle {
  // Another bundle, another copy of the i18n table: speak the language the panel already speaks.
  applyTranslations(o.translations, o.language);
  const surface = o.surface;
  injectCss(surface.shadow);
  anchorSheet(surface);
  const door: VisitorDoorClient = visitorDoor(o.fetchImpl ? { ...o.door, fetchImpl: o.fetchImpl } : o.door);
  const locale = currentLanguage() ?? undefined;
  const appKey = o.door.appId;

  let info: Record<string, unknown> | null = null;
  let menu: { items: MenuItem[]; currency: string; ordering: boolean } = { items: [], currency: "EUR", ordering: false };
  let forms: { templates: Array<{ id: string; name: string; description?: string }>; simple: boolean } = { templates: [], simple: false };
  let basicsDone = false;
  let historyDrawn = false;
  const historyStore = idbHistoryStore();
  let stripTimer: ReturnType<typeof setInterval> | undefined;
  /** The view links minted this page load, by task: drawn as anchors, never minted twice. */
  const viewUrls = new Map<string, string>();
  /** The strip's last list, redrawn when the history opens or closes. */
  let stripTasks: unknown = [];
  /** "Show previous": open or not, and the done requests once read (`null` until then). */
  let historyOpen = false;
  let historyRows: StripRow[] | null = null;
  let historyLoading = false;
  /** The slider: which slide shows, the requests on it in order, and the cards opened in place. */
  let tileIndex = 0;
  let tileIds: string[] = [];
  const tileExpanded = new Set<string>();
  /** Finished while the panel is open: said once, as a done tile, until the next open. */
  let finished: StripRow[] = [];
  /** The refresh asked last: an older answer that arrives after a newer one says nothing. */
  let stripAsk = 0;
  /** "Forget me" passed: an answer asked for before it is somebody else's. */
  let era = 0;
  const cartKey = `infinite-agent:cart:${appKey}`;
  let cart: CartLine[] = [];

  const saveCart = (): void => storageSet(cartKey, cart.length ? JSON.stringify(cart) : null);
  const tasksAllowed = o.card.tasks && o.config.capabilities.tasks;
  // THE WORKSPACE'S OWN WORDS for the four buttons (`labels`, phase 5), else the neutral localised default.
  const catalogWord = o.config.labels?.catalog ?? t("Menu");
  const basketWord = o.config.labels?.basket ?? t("Basket");
  const newRequestWord = o.config.labels?.newRequest ?? t("New request");
  const submitWord = (fallback: string): string => o.config.labels?.submit ?? fallback;
  const uploadsAllowed = (): boolean => o.config.capabilities.attachments && info?.attachments === true;

  /** A create answer, as a card with a small tick: what became of it, the number to quote, and Pay when something is owed. */
  const reportCreated = (body: Record<string, unknown>): void => {
    const filed = filedSentence(body);
    const pay = paymentSentence(body.payment);
    const ref = filed.reference ? `${t("Reference")}: ${filed.reference}` : "";
    const tick = el("span", { className: "mv-receipt-tick", innerHTML: svg(filed.state === "draft" ? "list-details" : "check", 18) });
    if (filed.state === "draft") tick.dataset.wait = "1";
    const card = el("div", { className: "mv-receipt" }, [
      el("div", { className: "mv-receipt-head" }, [tick, el("div", {}, [el("div", { className: "mv-receipt-title", textContent: filed.text }), ...(ref ? [el("div", { className: "mv-receipt-sub", textContent: ref })] : [])])]),
      ...(pay ? [payActs(pay)] : []),
    ]);
    surface.card(card, [filed.text, ref, ...(pay ? [`${pay.label}: ${pay.url}`] : [])].filter(Boolean).join("\n"));
    feel("done");
    noteEmailed(body);
  };

  // THE HEADER'S ONE PICTURE, AT ONCE when the worker resolved it: drawn as this module mounts,
  // before the business card is read; the card only adds the wordmark's font. Other carriers wait for it.
  const fromWorker = readHeaderEnvelope(o.header);
  if (fromWorker) surface.identity(fromWorker);

  // ── the header's ⓘ and the tools row ───────────────────────────────────────────────────────
  const infoBtn = el("button", { className: "mini-icon", type: "button", textContent: "ⓘ" });
  infoBtn.title = t("About this business");
  infoBtn.setAttribute("aria-label", infoBtn.title);
  infoBtn.hidden = true;
  surface.headerExtra.append(infoBtn);
  infoBtn.addEventListener("click", () => openCard());

  const menuBtn = el("button", { className: "mv-tool", type: "button", textContent: catalogWord });
  menuBtn.hidden = true;
  const newBtn = el("button", { className: "mv-tool", type: "button", textContent: `+ ${newRequestWord}` });
  newBtn.hidden = true;
  surface.tools.append(menuBtn, newBtn);
  menuBtn.addEventListener("click", () => openMenu());
  newBtn.addEventListener("click", () => openForms());
  // ── a picture in the chat (phase 5) ──────────────────────────────────────────────────────────
  // The chip says which picture rides the next line (or why one did not), in the tools row above the box.
  const chip = el("span", { className: "mv-chip" });
  chip.hidden = true;
  surface.tools.append(chip);
  const clip = el("button", { className: "mini-attach", type: "button", innerHTML: PAPERCLIP_SVG });
  clip.title = t("Attach a picture");
  clip.setAttribute("aria-label", clip.title);
  clip.hidden = true;
  // The microphone: tap to record, tap again to send; `m/voice.js` does the rest on the first press.
  const mic = el("button", { className: "mini-attach", type: "button", innerHTML: MIC_SVG });
  mic.title = t("Record a voice note");
  mic.setAttribute("aria-label", mic.title);
  mic.setAttribute("aria-pressed", "false");
  mic.hidden = true;
  const voiceSlot = el("span");
  voiceSlot.hidden = true;
  surface.tools.append(voiceSlot);
  const picker = el("input", { type: "file", accept: PICTURE_TYPES.join(",") });
  picker.hidden = true;
  const box = surface.composer.querySelector(".mini-input");
  surface.composer.insertBefore(clip, box ? box.nextSibling : surface.composer.firstChild);
  surface.composer.insertBefore(mic, clip.nextSibling);
  surface.composer.append(picker);
  const showChip = (text: string | null, removable: boolean): void => {
    chip.hidden = text === null;
    chip.replaceChildren();
    if (text !== null) {
      chip.append(el("span", { textContent: text, title: text }));
      if (removable) {
        const x = el("button", { className: "mini-icon", type: "button", textContent: "✕", title: t("Remove the picture") });
        x.setAttribute("aria-label", x.title);
        x.addEventListener("click", () => {
          surface.attach(null);
          showChip(null, false);
        });
        chip.append(x);
      }
    }
    paintTools();
  };
  clip.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    // REFUSED HERE FIRST, by the upload door's own rules: never an SVG, never a dot-file, at most
    // 5 MB — so five megabytes of base64 never leave the browser for a refusal.
    const refusal = pictureRefusal(file);
    if (refusal) {
      surface.attach(null);
      showChip(refusal === "too_large" ? t("That picture is larger than 5 MB.") : t("That file cannot be sent."), true);
      return;
    }
    clip.disabled = true;
    showChip(t("Loading…"), false);
    const sent = await door.upload(await fileToUpload({ name: file.name, type: pictureType(file), arrayBuffer: () => file.arrayBuffer() }));
    clip.disabled = false;
    if (!ok(sent)) {
      surface.attach(null);
      showChip(sentenceOf(sent), true);
      return;
    }
    const stored = sent.body.file as { url: string; filename: string };
    showChip(stored.filename, true);
    surface.attach({ url: stored.url, note: pictureNote(stored.filename), sent: () => showChip(null, false) });
  });

  type VoiceModule = typeof import("../entries/voice.js");
  let voiceModule: Promise<VoiceModule | null> | null = null;
  const voiceMod = (): Promise<VoiceModule | null> => {
    voiceModule ??= loadModule<VoiceModule>(o.productHost, VOICE_MODULE).then((m) => {
      if (m) m.injectVoiceCss(surface.shadow);
      else voiceModule = null;
      return m;
    });
    return voiceModule;
  };
  let voiceCtl: ReturnType<VoiceModule["voiceController"]> | null = null;
  /** Refused (or missing) on this visit: the microphone stays away. */
  let voiceOff = false;
  /** Once per browser and site: this browser cannot record, said where pictures are allowed. */
  let voiceUnsupportedSaid = false;
  const sayVoiceUnsupported = (): void => {
    const key = `infinite-agent:voice-unsupported:${appKey}`;
    // The flag in memory too: a browser whose storage is blocked still hears it once, and only once.
    if (voiceUnsupportedSaid || storageGet(key)) return;
    voiceUnsupportedSaid = true;
    storageSet(key, "1");
    showChip(voiceRefusal({ name: "unsupported" }).text, true);
  };
  mic.addEventListener("click", () => {
    if (voiceCtl) return voiceCtl.toggle();
    mic.disabled = true;
    void voiceMod().then((m) => {
      mic.disabled = false;
      if (!m) return showChip(voiceRefusal(null).text, true);
      voiceCtl ??= m.voiceController({
        surface,
        mic,
        slot: voiceSlot,
        upload: (file) => door.upload(file),
        say: (text) => showChip(text, text !== null),
        paint: () => paintTools(),
        off: () => {
          voiceOff = true;
          paintTools();
        },
      });
      voiceCtl.toggle();
    });
  });
  /** The rows `surface.history` just drew, paired with their lines; the voice notes get their player. */
  const playHistory = (lines: ReturnType<typeof newHistory>): void => {
    if (!lines.length || !lines.some((l) => l.attachments?.some((a) => a.type === "audio"))) return;
    const drawn = [...surface.shadow.querySelectorAll("[data-history]")].slice(-lines.length);
    const rows = lines.map((line, i) => ({ node: drawn[i]!, attachments: line.attachments })).filter((r) => r.node);
    void voiceMod().then((m) => m?.decorateHistory(rows));
  };

  const paintTools = (): void => {
    menuBtn.hidden = !(menu.ordering && menu.items.length && tasksAllowed);
    newBtn.hidden = !(tasksAllowed && (forms.templates.length || forms.simple));
    // The paperclip: the owner's `capabilities.attachments` AND the workspace's own switch (`info`).
    clip.hidden = !uploadsAllowed();
    // The microphone: the same switch, a browser that can record, and not refused on this visit.
    const canRecord = voiceSupported(window as unknown as Parameters<typeof voiceSupported>[0]);
    if (!voiceCtl?.recording()) mic.hidden = !uploadsAllowed() || voiceOff || !canRecord;
    if (uploadsAllowed() && !canRecord) sayVoiceUnsupported();
    // The row shows while anything in it does: the report entry (`m/report.js`) lives here too (2026-10-15).
    surface.tools.hidden = ![...surface.tools.children].some((c) => !(c as HTMLElement).hidden);
    const count = cart.reduce((n, l) => n + l.quantity, 0);
    menuBtn.textContent = count ? `${catalogWord} · ${count}` : catalogWord;
  };

  // ── the workspace's brand ────────────────────────────────────────
  // The site's own theme and accent first, the workspace's pin and colour after; never its font.
  // THE RECONCILE (2026-10-15): the panel already wears the brand the worker named or this browser kept
  // (`panel/brand-wear.ts`); this writes only what `/info` says differently, and keeps the answer for next time.
  const paintBrand = (): void => {
    const business = (info?.business ?? {}) as Record<string, unknown>;
    const brand = brandFor(o.config.appearance, business.branding);
    wearBrand(surface.shadow, brand, o.config.appearance.theme);
    o.keepBrand?.(brand);
  };

  // ── documents to sign ───────────────────────────────────
  const signing = tasksAllowed ? mountSigning({ door, surface, openSheet: (title, onClose) => openSheet(surface, title, onClose), ...(locale ? { locale } : {}) }) : null;

  // ── the basics, once per mount ──────────────────────────────────────────────────────────────
  let basicsP: Promise<void> | null = null;
  const loadBasics = (): Promise<void> => (basicsP ??= readBasics());
  const readBasics = async (): Promise<void> => {
    const [i, m, f] = await Promise.all([door.info(), tasksAllowed ? door.pricingItems() : Promise.resolve(null), tasksAllowed ? door.templates() : Promise.resolve(null)]);
    if (ok(i)) {
      info = i.body;
      infoBtn.hidden = false;
      // THE HEADER'S ONE PICTURE: the worker's answer where it gave one, else this document's own
      // choice resolved against the card's branding by the same rule. `branding.lockup` no longer drives it.
      const business = (info.business ?? {}) as { name?: unknown; branding?: { fontFamily?: unknown } };
      surface.identity(fromWorker ?? resolveHeader(o.config.header?.identity, { logoUrl: logoOf(info), name: business.name }), wordmarkFont(business.branding?.fontFamily));
      if (typeof business.name === "string") surface.business(business.name);
      paintBrand();
    }
    if (m && ok(m)) {
      menu = readMenu(m.body);
      let stored: unknown = null;
      try {
        stored = JSON.parse(storageGet(cartKey) ?? "null");
      } catch {
        stored = null;
      }
      cart = normalizeCart(stored, menu.items);
    }
    if (f && ok(f)) {
      const list = Array.isArray(f.body.templates) ? (f.body.templates as Array<Record<string, unknown>>) : [];
      forms = {
        templates: list.filter((x) => typeof x.id === "string" && typeof x.name === "string").map((x) => ({ id: x.id as string, name: x.name as string, ...(typeof x.description === "string" && x.description ? { description: x.description } : {}) })),
        simple: f.body.simpleRequestAllowed === true,
      };
    }
    paintTools();
    basicsDone = true;
    drawStarters();
  };

  /** The business's starters, once BOTH the card and the history are in, where the settings carry none. */
  const drawStarters = (): void => {
    if (!basicsDone || !historyDrawn || (o.config.intro.starters ?? []).length) return;
    surface.starters(Array.isArray(info?.starters) ? (info!.starters as string[]) : []);
  };

  // ── history ─────────────────────────────────────────────────────────────────────────────────
  // THIS DEVICE'S COPY FIRST (`history-cache.ts`, phase 5): drawn at once, then the door is asked only for
  // what came since its cursor, the new lines (deduped by id) drawn after it, and the union kept, bounded.
  // A blocked store is a miss, and a miss is phase 3's read of the whole thread.
  //
  // TWO HALVES SINCE 2026-10-15. The copy on this device is drawn as early as the module can (`warm`, in idle time
  // before the first open), so a returning visitor opens a panel that already holds their conversation. The door is
  // asked only on an OPEN: `GET visitor/messages` is also the read receipt the team's digest reads, and a page
  // load is not the visitor reading anything.
  let cachedP: Promise<CachedHistory | null> | null = null;
  const drawCached = (): Promise<CachedHistory | null> =>
    (cachedP ??= (async () => {
      // Only on a tab that has said nothing: the same tab's own transcript is already on screen.
      if (!surface.empty()) return null;
      const cached = await loadCachedHistory(historyStore, appKey);
      if (cached && surface.empty()) {
        const lines = newHistory(cached.lines, o.teamShown);
        surface.history(lines);
        playHistory(lines);
      }
      return cached;
    })());
  let historyP: Promise<void> | null = null;
  const loadHistory = (): Promise<void> => (historyP ??= readHistory());
  const readHistory = async (): Promise<void> => {
    try {
      if (!surface.empty()) return;
      const cached = await drawCached();
      const answer = await door.messages(cached?.cursor ?? null);
      if (!ok(answer)) return;
      const merged = mergeHistory(cached?.lines ?? [], newHistory(answer.body.lines, new Set()));
      const added = newHistory(merged.added, o.teamShown);
      surface.history(added);
      playHistory(added);
      const cursor = typeof answer.body.cursor === "string" && answer.body.cursor ? answer.body.cursor : (cached?.cursor ?? null);
      // Not awaited: a store that never answers must not hold the starters back.
      void saveCachedHistory(historyStore, appKey, { lines: merged.lines, cursor });
    } finally {
      historyDrawn = true;
      drawStarters();
    }
  };

  // ── who they are ────────────────────────────────────────────────────────────────────────────
  const whoKey = `infinite-agent:who:${appKey}`;
  const sendIdentity = async (claim = o.identity()): Promise<void> => {
    if (!claim.name && !claim.email && !claim.meta) return;
    const stamp = JSON.stringify(claim);
    if (storageGet(whoKey) === stamp) return;
    const answer = await door.identity(claim);
    if (ok(answer)) storageSet(whoKey, stamp);
  };

  const maybeAskName = (): void => {
    if (!o.config.intro.askName || o.identity().name || storageGet(whoKey) || storageGet(`${whoKey}:asked`)) return;
    storageSet(`${whoKey}:asked`, "1");
    const sheet = openSheet(surface, t("Your name"));
    const name = el("input", { type: "text", autocomplete: "name", maxLength: 100 });
    const email = el("input", { type: "email", autocomplete: "email", maxLength: 200 });
    sheet.body.append(
      el("label", { className: "mv-field" }, [el("span", { textContent: t("Your name") }), name]),
      el("label", { className: "mv-field" }, [el("span", { textContent: t("Your email (optional)") }), email]),
    );
    const start = el("button", { className: "mv-btn mv-primary", type: "button", textContent: t("Start") });
    const skip = el("button", { className: "mv-btn", type: "button", textContent: t("Not now") });
    sheet.foot.hidden = false;
    sheet.foot.append(el("span", { className: "mv-grow" }), skip, start);
    skip.addEventListener("click", () => sheet.close());
    start.addEventListener("click", () => {
      const claim = { ...(name.value.trim() ? { name: name.value.trim() } : {}), ...(email.value.trim() ? { email: email.value.trim() } : {}) };
      sheet.close();
      void sendIdentity(claim);
    });
    name.focus();
  };

  // ── a visitor's email, to get a request back ──
  //
  // The emailed link's token is read off the page and taken off its address the moment this module mounts
  // (`e.js` opened the panel for it), and spent as this device on the first open. The field on the forms
  // and the basket and "Find my requests" are `m/recover.js`, fetched the first time one is drawn; a form
  // whose field has not arrived (or never does) files exactly as before, without one.
  const emailKey = `infinite-agent:email:${appKey}`;
  const recoverToken = tasksAllowed ? takeRecoverToken(location, history) : null;
  let recoverSpent = false;
  /** The address on file for this browser: the host page's claim, the name prompt's, the last one emailed. */
  const knownEmail = (): string | null => {
    let stamped: unknown = null;
    try {
      stamped = (JSON.parse(storageGet(whoKey) ?? "null") as { email?: unknown } | null)?.email;
    } catch {
      stamped = null;
    }
    return cleanEmail(o.identity().email) ?? cleanEmail(stamped) ?? cleanEmail(storageGet(emailKey));
  };
  type RecoverModule = typeof import("../entries/recover.js");
  let recoverModule: Promise<RecoverModule | null> | null = null;
  const recover = (): Promise<RecoverModule | null> => {
    recoverModule ??= loadModule<RecoverModule>(o.productHost, RECOVER_MODULE).then((m) => {
      if (m) m.injectRecoverCss(surface.shadow);
      else recoverModule = null;
      return m;
    });
    return recoverModule;
  };
  /** The optional field in `into`, once `m/recover.js` is here; until then (or without it) no email. */
  const attachEmailRow = (into: HTMLElement, noun: "request" | "order"): { read(): { email?: string } | { error: string } } => {
    let row: EmailRow | null = null;
    void recover().then((m) => {
      if (!m || !into.isConnected) return;
      row = m.emailRow({ known: knownEmail(), noun });
      into.append(row.el);
    });
    return { read: () => (row ? row.read() : {}) };
  };
  /** A create body with the address and the page the link should open, when one was typed. */
  const withEmail = (body: Record<string, unknown>, given: { email?: string }): Record<string, unknown> =>
    given.email ? { ...body, email: given.email, page: location.pathname } : body;
  /** "We've emailed …", and that address becomes the one on file. */
  const noteEmailed = (body: Record<string, unknown>): void => {
    const line = emailedLine(body);
    if (!line) return;
    storageSet(emailKey, String(body.emailedTo));
    surface.note(line);
  };
  const openFind = (parent?: () => void): void => {
    const sheet = openSheet(surface, t("Find my requests"), parent ? { back: parent } : {});
    sheet.body.dataset.mine = "1";
    void recover().then((m) => {
      if (!m) {
        sheet.body.append(el("p", { className: "mv-err", textContent: t("That did not go through. Try again.") }));
        return;
      }
      m.drawFind({ body: sheet.body, foot: sheet.foot, known: knownEmail(), send: (email) => door.recover(email, location.pathname) });
    });
  };
  const redeemOnce = async (): Promise<void> => {
    if (!recoverToken || recoverSpent) return;
    recoverSpent = true;
    const answer = await door.redeem(recoverToken);
    surface.note(redeemLine(answer));
    if (ok(answer)) void refreshStrip();
  };

  // ── the pinned strip: a slider, one request per slide (part 6) ──────────────────────────────
  //
  // Anchored under the header (the panel places `surface.strip` there, outside the scrolling thread).
  // A horizontal scroll-snap track, one compact card per slide; prev/next on a pointer device; dots (or
  // "2 of 9") that are buttons; ←/→/Home/End on the focused track; a polite live region saying which
  // slide shows. Hidden entirely while nothing is active. The decisions are `tile.ts`'s, tested there.
  const renderStrip = (tasks: unknown): void => {
    stripTasks = tasks;
    const strip = surface.strip;
    // The pinned strip is what is NOT done; a done one lives in the history ("Show previous").
    const active = stripRows(tasks, locale).filter((r) => !r.done);
    active.push(...finished.filter((f) => !active.some((r) => r.id === f.id)));
    if (!active.length) {
      strip.hidden = true;
      strip.replaceChildren();
      tileIds = [];
      return;
    }
    const activeIds = new Set(active.map((r) => r.id));
    const previous = historyOpen && historyRows ? historyRows.filter((r) => !activeIds.has(r.id)) : [];
    const rows = [...active, ...previous];
    const count = rows.length;
    const shownId = tileIds[tileIndex];
    tileIds = rows.map((r) => r.id);
    tileIndex = tileRestore(shownId, tileIds, tileIndex);

    strip.setAttribute("role", "region");
    strip.setAttribute("aria-roledescription", t("carousel"));
    strip.setAttribute("aria-label", t("Your requests"));
    const slideLabel = (i: number): string => t("Task {n} of {count}", { n: String(i + 1), count: String(count) });

    const track = el("div", { className: "mv-track" });
    track.tabIndex = 0;
    rows.forEach((r, i) => {
      const slide = tileCard(r);
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-roledescription", t("slide"));
      slide.setAttribute("aria-label", slideLabel(i));
      track.append(slide);
    });

    const live = el("div", { className: "mv-live" });
    live.setAttribute("aria-live", "polite");
    const indicator = el("div", { className: "mv-ind" });
    const prev = el("button", { className: "mv-nav", type: "button", textContent: "‹" });
    prev.setAttribute("aria-label", t("Previous task"));
    const next = el("button", { className: "mv-nav", type: "button", textContent: "›" });
    next.setAttribute("aria-label", t("Next task"));

    const drawIndicator = (announce: boolean): void => {
      const ind = tileIndicator(tileIndex, count);
      if (ind.kind === "dots") {
        indicator.replaceChildren(
          ...rows.map((_, i) => {
            const dot = el("button", { className: "mv-dotbtn", type: "button" });
            dot.setAttribute("aria-label", slideLabel(i));
            if (i === ind.active) dot.setAttribute("aria-current", "true");
            dot.addEventListener("click", () => goTo(i));
            return dot;
          }),
          ...(count > 1 ? [el("span", { className: "mv-count mv-touch", textContent: t("{n} of {count}", { n: String(tileIndex + 1), count: String(count) }) })] : []),
        );
      } else {
        indicator.replaceChildren(el("span", { className: "mv-count", textContent: t("{n} of {count}", { n: String(ind.n), count: String(ind.count) }) }));
      }
      prev.disabled = tileIndex <= 0;
      next.disabled = tileIndex >= count - 1;
      if (announce) live.textContent = slideLabel(tileIndex);
      fitHeight();
    };
    // The track is as tall as the slide showing, not the tallest one (a slide with a renew row would
    // otherwise leave a gap under every other).
    const fitHeight = (): void => {
      const shown = track.children[tileIndex] as HTMLElement | undefined;
      if (shown && shown.offsetHeight) track.style.height = `${shown.offsetHeight}px`;
    };

    // Where a slide sits: its index times the track's width, negative in a right-to-left page.
    const offsetOf = (i: number): number => i * track.clientWidth * (getComputedStyle(track).direction === "rtl" ? -1 : 1);
    /** A slide the code scrolled to, so the scroll events on the way do not announce the slides passed. */
    let heading: number | null = null;
    let headingTimer: ReturnType<typeof setTimeout> | undefined;
    const goTo = (i: number): void => {
      tileIndex = clampTile(i, count);
      heading = tileIndex;
      clearTimeout(headingTimer);
      headingTimer = setTimeout(() => (heading = null), 700);
      track.scrollTo({ left: offsetOf(tileIndex), behavior: reducedMotion() ? "auto" : "smooth" });
      drawIndicator(true);
    };
    let frame = 0;
    track.addEventListener("scroll", () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const at = tileFromScroll(track.scrollLeft, track.clientWidth, count);
        if (heading !== null) {
          if (at === heading) heading = null;
          return;
        }
        if (at !== tileIndex) {
          tileIndex = at;
          drawIndicator(true);
        }
      });
    });
    track.addEventListener("keydown", (ev) => {
      if (ev.target !== track) return;
      const to = tileKey(ev.key, tileIndex, count);
      if (to === null) return;
      ev.preventDefault();
      goTo(to);
    });
    prev.addEventListener("click", () => goTo(tileIndex - 1));
    next.addEventListener("click", () => goTo(tileIndex + 1));

    const toggle = el("button", { className: "mv-history-toggle", type: "button", textContent: historyOpen ? t("Hide previous") : t("Show previous") });
    toggle.setAttribute("aria-expanded", historyOpen ? "true" : "false");
    toggle.addEventListener("click", () => void toggleHistory());
    const bar = el("div", { className: "mv-bar" }, [el("span", { className: "mv-bar-label", textContent: t("Your requests") }), prev, indicator, next, el("span", { className: "mv-spacer" })]);
    if (count > 1) bar.dataset.many = "1";
    if (historyOpen && historyRows === null) bar.append(el("span", { className: "mv-note", textContent: historyLoading ? t("Loading…") : t("Could not load previous requests.") }));
    else if (historyOpen && historyRows && !previous.length) bar.append(el("span", { className: "mv-note", textContent: t("No previous requests.") }));
    bar.append(toggle);

    drawIndicator(false);
    // A keyboard visitor on the track keeps it across the 30-second redraw.
    const trackHadFocus = surface.shadow.activeElement?.classList.contains("mv-track") === true;
    strip.replaceChildren(bar, track, live);
    strip.hidden = false;
    // Back on the slide that was showing before the redraw, at once: the track's own smooth scroll would glide there from
    // the first one at every refresh, and read out the slides it passed.
    track.style.scrollBehavior = "auto";
    track.scrollLeft = offsetOf(tileIndex);
    track.style.scrollBehavior = "";
    fitHeight();
    if (trackHadFocus) track.focus({ preventScroll: true });
  };

  /** One request as a compact slide: status, title, Pay and Open on one line; due and progress below. */
  const tileCard = (r: StripRow): HTMLElement => {
    const slide = el("div", { className: "mv-slide" });
    if (r.done) slide.dataset.done = "1";
    if (tileExpanded.has(r.id)) slide.dataset.expanded = "1";
    const chip = el("span", { className: "mv-chip", textContent: statusWord(r) });
    chip.dataset.s = r.done ? "completed" : r.status;
    const opened = tileExpanded.has(r.id);
    const title = el("button", { className: "mv-title", type: "button", textContent: r.title, title: r.title });
    title.setAttribute("aria-expanded", tileExpanded.has(r.id) ? "true" : "false");
    title.addEventListener("click", () => {
      if (tileExpanded.has(r.id)) tileExpanded.delete(r.id);
      else tileExpanded.add(r.id);
      renderStrip(stripTasks);
    });
    const line = el("div", { className: "mv-line" }, [chip, title]);
    if (!r.done && r.urgent) line.append(el("span", { className: "mv-urgent", textContent: t("Urgent") }));
    if (r.live) line.append(el("span", { className: "mv-livenow", textContent: t("Live") }));
    // Pay and Open travel together: on a narrow panel they wrap under the title as one group, right-aligned.
    const acts = el("span", { className: "mv-acts" });
    const link = r.pay?.kind === "link" ? r.pay : r.pay?.kind === "partial" ? r.pay.link : null;
    if (link) acts.append(el("a", { className: "mv-act mv-act-pay", href: link.url, target: "_blank", rel: "noopener noreferrer", textContent: link.label }));
    else if (r.pay?.kind === "paid") acts.append(el("span", { className: "mv-paid", textContent: t("Paid") }));
    if (r.viewable) acts.append(openRow(r.id));
    if (acts.childElementCount) line.append(acts);
    slide.append(line);
    // The second line: when it is due and what happened last (the next step), only when there is one.
    const sub: string[] = [];
    if (!r.done && r.dueShort) sub.push(t("Due {date}", { date: tileExpanded.has(r.id) ? (r.due ?? r.dueShort) : r.dueShort }));
    if (!r.done && r.progress) sub.push(r.progress);
    if (sub.length) slide.append(el("div", { className: "mv-sub", textContent: sub.join(" · "), title: sub.join(" · ") }));
    // The visitor's own clock, quieter, only when theirs reads differently from the business's at that time.
    if (!r.done && r.dueShort && r.dueLocal) slide.append(el("div", { className: "mv-sub mv-local", textContent: r.dueLocal }));
    if (!r.done && r.pay?.kind === "renew") {
      const renew = el("button", { className: "mv-act", type: "button", textContent: t("Get a new link") });
      renew.addEventListener("click", () => void renewPayment(r.id, renew));
      slide.append(el("div", { className: "mv-sub mv-renew" }, [el("span", { textContent: t("The payment link expired.") }), renew]));
    }
    // Partly paid, in amber, with what is in and what is left; "Pay the rest" when no live link is (the
    // renew door issues the balance). Done or not: a finished job can still owe its balance.
    if (r.pay?.kind === "partial") {
      const row = el("div", { className: "mv-sub mv-renew mv-partial" }, [el("span", { textContent: r.pay.text, title: r.pay.text })]);
      if (r.pay.rest) {
        const rest = el("button", { className: "mv-act mv-act-pay", type: "button", textContent: t("Pay the rest") });
        rest.addEventListener("click", () => void renewPayment(r.id, rest));
        row.append(rest);
      }
      slide.append(row);
    }
    if (opened && !r.done && r.assignee) slide.append(el("div", { className: "mv-sub", textContent: t("With {name}", { name: r.assignee }) }));
    const facts = opened ? factsOf(r) : null;
    if (facts) slide.append(facts);
    return slide;
  };

  /** The number to quote, what it costs, and what is shared live: a name and its value, only what the worker sent. */
  const factsOf = (r: StripRow): HTMLElement | null => {
    const list = el("dl", { className: "mv-facts" });
    const add = (name: string, value: string | HTMLElement | null | undefined): void => {
      if (value) list.append(el("dt", { textContent: name }), el("dd", {}, [value]));
    };
    add(t("Reference"), r.reference);
    if (r.price?.tax) add(t("Tax"), r.price.tax);
    if (r.price) add(r.price.tax ? t("Total") : t("Price"), r.price.total);
    add(t("Time so far"), r.live?.time);
    add(t("Distance so far"), r.live?.distance);
    // A link the visitor presses, never a map drawn by itself: a map in the page would tell a third party they looked.
    if (r.live?.at) add(t("Where it is now"), el("a", { href: mapsLink(`${r.live.at.lat},${r.live.at.lng}`), target: "_blank", rel: "noopener noreferrer", textContent: t("Open the map") }));
    return list.childElementCount ? list : null;
  };

  const statusWord = (r: StripRow): string => {
    if (r.status === "canceled" || r.status === "cancelled") return t("Cancelled");
    if (r.done) return t("Done");
    if (r.status === "in_progress") return t("In progress");
    // Not with the team yet as a request: an answer is missing, and the team will ask for it.
    if (r.status === "draft") return t("Draft");
    return t("Received");
  };

  const reducedMotion = (): boolean => {
    try {
      return matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  };

  const toggleHistory = async (): Promise<void> => {
    historyOpen = !historyOpen;
    renderStrip(stripTasks);
    if (!historyOpen || historyLoading) return;
    const reading = readPrevious(true);
    renderStrip(stripTasks);
    await reading;
    const firstPrevious = historyRows?.find((r) => !tileIds.includes(r.id));
    renderStrip(stripTasks);
    // Straight to the first previous request, so "Show previous" visibly shows something.
    if (firstPrevious) {
      const i = tileIds.indexOf(firstPrevious.id);
      if (i >= 0) {
        tileIndex = i;
        renderStrip(stripTasks);
      }
    }
  };

  /** "Open": the request on its own page (map, pictures, progress), in a new tab. */
  const openRow = (taskId: string): HTMLElement => {
    const known = viewUrls.get(taskId);
    const row = el("span", { className: "mv-open-row" });
    if (known) {
      row.append(el("a", { href: known, target: "_blank", rel: "noopener noreferrer", textContent: t("Open") }));
      return row;
    }
    const open = el("button", { type: "button", textContent: t("Open") });
    open.addEventListener("click", () => void openTaskView(taskId, open));
    row.append(open);
    return row;
  };

  const openTaskView = async (taskId: string, button: HTMLButtonElement): Promise<void> => {
    button.disabled = true;
    const answer = await door.viewLink(taskId);
    button.disabled = false;
    if (!ok(answer)) {
      surface.note(sentenceOf(answer));
      return;
    }
    // Only the visitor's own page on overblast.app is ever opened; any other answer opens nothing.
    const url = taskViewUrl(answer.body.url);
    if (!url) return;
    viewUrls.set(taskId, url);
    // Swapped for an anchor before the tab opens, so a pop-up the browser blocked is one press away.
    button.parentElement?.replaceWith(openRow(taskId));
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const refreshStrip = async (): Promise<void> => {
    if (!tasksAllowed) return;
    const ask = ++stripAsk;
    const answer = await door.tasks("open");
    if (ask !== stripAsk) return;
    if (ok(answer)) {
      const before = stripRows(stripTasks, locale).filter((r) => !r.done);
      const now = new Set(stripRows(answer.body.tasks, locale).map((r) => r.id));
      const left = before.filter((r) => !now.has(r.id));
      renderStrip(answer.body.tasks);
      if (left.length) await sayFinished(new Set(left.map((r) => r.id)));
    }
    // The papers to sign ride the same cadence: a thing the visitor owes somebody does not wait for a reload.
    void signing?.refresh();
  };

  /**
   * A REQUEST THAT LEFT THE STRIP IS SAID ONCE. It used to be simply gone. The done list says how it ended (Done, Cancelled,
   * and a balance still owed), and its tile stays until the next open. One that is in neither list was put away: nothing is said.
   */
  const sayFinished = async (gone: Set<string>): Promise<void> => {
    await readPrevious(true);
    const ended = (historyRows ?? []).filter((r) => gone.has(r.id) && r.done);
    if (!ended.length) return;
    finished = [...ended, ...finished.filter((f) => !gone.has(f.id))];
    tileIndex = 0;
    tileIds = [ended[0]!.id];
    renderStrip(stripTasks);
    // Into the live region once the strip has settled on that tile: a region that arrives with its words already in it is
    // often not read, and the scroll there would write "Task 3 of 3" over them.
    setTimeout(() => {
      const live = surface.strip.querySelector(".mv-live");
      if (live) live.textContent = ended.map((r) => `${r.title}: ${statusWord(r)}`).join(". ");
    }, 800);
  };

  const renewPayment = async (taskId: string, button: HTMLButtonElement): Promise<void> => {
    button.disabled = true;
    const answer = await door.paymentLink(taskId);
    button.disabled = false;
    if (!ok(answer)) {
      surface.note(sentenceOf(answer));
      return;
    }
    const pay = paymentSentence(answer.body.payment);
    if (pay) surface.link(pay.text, pay.url, pay.label);
    void refreshStrip();
  };

  // ── the logo in the header (phase 5) ──────────────────────────────────────────────────────────
  // ── About (the ⓘ sheet), Find my requests, a request's details (2026-10-01) ─────────────────
  //
  // One tidy "About" sheet: the business card, its contact rows, "Your requests", "Privacy", and the
  // credit. Each sub-screen goes back exactly one level (`openSheet`): details → Find my requests →
  // About → the chat. Find my requests shows only what THIS browser already sees: its own requests, the
  // pinned strip's and the done ones behind "Show previous", plus any an email link brought back.
  const row = (icon: Parameters<typeof svg>[0], text: string, opts: { href?: string; sub?: string; onClick?: () => void; count?: number } = {}): HTMLElement => {
    const parts: Array<HTMLElement | string> = [el("span", { className: "mv-row-icon", innerHTML: svg(icon, 18) })];
    const words = el("span", { className: "mv-row-words" }, [el("b", { textContent: text })]);
    words.firstElementChild!.setAttribute("dir", "auto");
    if (opts.sub) words.append(el("span", { textContent: opts.sub }));
    parts.push(words);
    if (opts.count !== undefined) parts.push(el("span", { className: "mv-row-count", textContent: String(opts.count) }));
    if (opts.onClick) parts.push(el("span", { className: "mv-row-chev", innerHTML: svg("chevron-right", 16) }));
    if (opts.href) {
      const a = el("a", { className: "mv-row", href: opts.href }, parts);
      if (/^https?:/.test(opts.href)) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      return a;
    }
    const b = el("button", { className: "mv-row", type: "button" }, parts);
    if (opts.onClick) b.addEventListener("click", opts.onClick);
    return b;
  };
  const group = (title: string, rows: HTMLElement[]): HTMLElement =>
    el("div", { className: "mv-group" }, [el("div", { className: "mv-section", textContent: title }), el("div", { className: "mv-group-rows" }, rows)]);

  /** This browser's requests: the strip's active ones first, then the done ones once read. */
  const myRequests = (): StripRow[] => {
    const active = stripRows(stripTasks, locale).filter((r) => !r.done);
    const seen = new Set(active.map((r) => r.id));
    return [...active, ...(historyRows ?? []).filter((r) => !seen.has(r.id))];
  };
  /**
   * The done ones, read on a visitor's press only (opening "Show previous", About or Find my requests),
   * never by the strip's 30-second refresh. `fresh` re-reads: "Show previous" asks again each time.
   */
  const readPrevious = async (fresh = false): Promise<void> => {
    if ((historyRows !== null && !fresh) || historyLoading) return;
    historyLoading = true;
    const asked = era;
    const answer = await door.tasks("closed");
    if (asked !== era) return;
    historyLoading = false;
    if (ok(answer)) historyRows = stripRows(answer.body.tasks, locale);
  };

  const openCard = (): void => {
    const business = (info?.business ?? {}) as Record<string, unknown>;
    const sheet = openSheet(surface, t("About"));
    const branding = (business.branding ?? {}) as Record<string, unknown>;
    const name = typeof business.name === "string" && business.name.trim() ? business.name.trim() : "";

    // THE BUSINESS CARD: its logo (or the agent's face, as the header draws it), its name, one line
    // about it, and whether it is open now with the week's hours.
    const card = el("div", { className: "mv-about-card" });
    const logo = logoOf(info);
    if (logo) {
      const img = el("img", { className: "mv-card-logo", src: logo, alt: "" });
      img.onerror = () => img.remove();
      card.append(img);
    } else {
      const face = surface.shadow.querySelector(".mini-header .mini-face");
      if (face) card.append(el("span", { className: "mv-card-face" }, [face.cloneNode(true) as HTMLElement]));
    }
    const who = el("div", { className: "mv-card-who" });
    if (name) who.append(el("b", { className: "mv-card-name", textContent: name }));
    const line = [branding.tagline, business.shortDescription].find((x) => typeof x === "string" && x) as string | undefined;
    if (line) who.append(el("span", { className: "mv-note mv-card-line", textContent: line }));
    if (info?.openNow === true || info?.openNow === false) {
      const open = el("span", { className: "mv-open", textContent: info.openNow ? t("Open now") : t("Closed now") });
      open.dataset.open = info.openNow ? "1" : "0";
      who.append(open);
    }
    card.append(who);
    sheet.body.append(card);
    for (const el2 of [...card.querySelectorAll("b, span")]) (el2 as HTMLElement).dir = "auto";
    const week = weekRows(info?.hours, locale);
    if (week.length) {
      sheet.body.append(el("div", { className: "mv-hours" }, week.flatMap((r) => [el("span", { textContent: r.day }), el("span", { textContent: r.times })])));
    }

    // CONTACT ROWS: each a whole tappable row with its icon.
    const contacts: HTMLElement[] = [];
    for (const w of Array.isArray(business.websites) ? business.websites : []) {
      const url = typeof w === "string" ? w : typeof (w as { url?: unknown })?.url === "string" ? (w as { url: string }).url : "";
      if (/^https?:\/\//.test(url)) contacts.push(row("world", url.replace(/^https?:\/\//, "").replace(/\/$/, ""), { href: url }));
    }
    if (typeof business.email === "string" && business.email) contacts.push(row("mail", business.email, { href: `mailto:${business.email}` }));
    if (typeof business.phone === "string" && business.phone) contacts.push(row("phone", business.phone, { href: `tel:${business.phone.replace(/[^\d+]/g, "")}` }));
    const address = business.address as Record<string, unknown> | string | null;
    const addressText = typeof address === "string" ? address : address && typeof address.formatted === "string" ? address.formatted : address && typeof address.address === "string" ? address.address : "";
    if (addressText) contacts.push(row("map-pin", addressText, { href: mapsLink(addressText) }));
    if (contacts.length) sheet.body.append(el("div", { className: "mv-group-rows" }, contacts));

    // YOUR REQUESTS: this browser's, with how many there are.
    if (tasksAllowed) {
      const findRow = row("list-details", t("Find my requests"), { onClick: () => openRequests(openCard), count: myRequests().length });
      void readPrevious().then(() => {
        const badge = findRow.querySelector(".mv-row-count");
        if (badge) badge.textContent = String(myRequests().length);
      });
      sheet.body.append(group(t("Your requests"), [findRow]));
    }

    // PRIVACY: what each one does, in a line under it. Forget me asks once more before it goes.
    const clearRow = row("eraser", t("Clear memory"), { sub: t("Clears this conversation and what this chat keeps on this device."), onClick: () => {
      sheet.close();
      drafts.clear();
      void surface.clearMemory();
    } });
    const forgetRow = row("user-off", t("Forget me on this device"), { sub: t("Also forgets your name, email and this browser. Your requests come back only by email."), onClick: () => {
      if (!forgetRow.hasAttribute("data-confirm")) {
        forgetRow.setAttribute("data-confirm", "");
        forgetRow.querySelector(".mv-row-words b")!.textContent = t("Tap again to forget me");
        return;
      }
      sheet.close();
      void surface.forgetMe(t("This browser has forgotten you. To see your requests here again, use Find my requests."));
    } });
    sheet.body.append(group(t("Privacy"), [clearRow, forgetRow]));

    // The credit, small, last.
    const credit = footerCredit(o.productHost, "workspace");
    sheet.body.append(el("a", { className: "mv-about-credit", href: credit.href, target: "_blank", rel: "noopener", textContent: credit.text }));
  };

  /** Find my requests: this browser's, newest active first; each opens its details. */
  const openRequests = (parent?: () => void): void => {
    const sheet = openSheet(surface, t("Find my requests"), parent ? { back: parent } : {});
    sheet.body.dataset.mine = "1";
    const list = el("div", { className: "mv-group-rows" });
    const draw = (): void => {
      const rows = myRequests();
      list.replaceChildren(
        ...rows.map((r) => {
          const sub = [statusWord(r), r.dueShort && !r.done ? t("Due {date}", { date: r.dueShort }) : ""].filter(Boolean).join(" · ");
          return row("list-details", r.title, { sub, onClick: () => openRequest(r.id, () => openRequests(parent)) });
        }),
      );
      if (!rows.length) list.replaceChildren(el("p", { className: "mv-note", textContent: historyLoading ? t("Loading…") : t("No requests in this browser yet.") }));
    };
    draw();
    sheet.body.append(list);
    void readPrevious().then(() => {
      if (list.isConnected) draw();
    });
    // Made somewhere else: the emailed link brings them here.
    sheet.body.append(group(t("Made in another browser?"), [row("mail", t("Get a link by email"), { onClick: () => openFind(() => openRequests(parent)) })]));
  };

  /** One request, in full: where it stands, when it is due, who has it, what is owed, and its own page. */
  const openRequest = (taskId: string, parent: () => void): void => {
    const r = myRequests().find((x) => x.id === taskId);
    const sheet = openSheet(surface, r?.title ?? t("Your request"), { back: parent });
    sheet.body.dataset.mine = "1";
    if (!r) {
      sheet.body.append(el("p", { className: "mv-note", textContent: t("This request is no longer in this browser.") }));
      return;
    }
    const chip = el("span", { className: "mv-chip", textContent: statusWord(r) });
    chip.dataset.s = r.done ? "completed" : r.status;
    const head = el("div", { className: "mv-line" }, [chip]);
    if (!r.done && r.urgent) head.append(el("span", { className: "mv-urgent", textContent: t("Urgent") }));
    if (r.live) head.append(el("span", { className: "mv-livenow", textContent: t("Live") }));
    sheet.body.append(head);
    const facts: string[] = [];
    if (!r.done && (r.due ?? r.dueShort)) facts.push(t("Due {date}", { date: (r.due ?? r.dueShort)! }));
    if (!r.done && r.dueLocal) facts.push(r.dueLocal);
    if (!r.done && r.progress) facts.push(r.progress);
    if (!r.done && r.assignee) facts.push(t("With {name}", { name: r.assignee }));
    for (const f of facts) sheet.body.append(el("p", { className: "mv-detail", textContent: f }));
    const more = factsOf(r);
    if (more) sheet.body.append(more);
    // What is owed: the same actions the strip's card has.
    const link = r.pay?.kind === "link" ? r.pay : r.pay?.kind === "partial" ? r.pay.link : null;
    const acts = el("div", { className: "mv-detail-acts" });
    if (r.pay?.kind === "partial") sheet.body.append(el("p", { className: "mv-detail mv-partial", textContent: r.pay.text }));
    if (link) acts.append(el("a", { className: "mv-btn mv-primary", href: link.url, target: "_blank", rel: "noopener noreferrer", textContent: link.label }));
    else if (r.pay?.kind === "paid") acts.append(el("span", { className: "mv-paid", textContent: t("Paid") }));
    if (r.pay?.kind === "renew" || (r.pay?.kind === "partial" && r.pay.rest)) {
      const renew = el("button", { className: "mv-btn", type: "button", textContent: r.pay.kind === "renew" ? t("Get a new link") : t("Pay the rest") });
      renew.addEventListener("click", () => void renewPayment(r.id, renew));
      acts.append(renew);
    }
    if (r.viewable) {
      const page = openRow(r.id);
      page.classList.add("mv-detail-open");
      acts.append(page);
    }
    if (acts.childElementCount) sheet.body.append(acts);
  };

  // ── what the basket costs: the worker's estimate door ───────────────────────────────────────
  //
  // The worker's pricing engine is the only authority on a total, and it adds tax, which the local sum
  // never did (a basket said €25.00 and billed €30.75). So the bar, the basket and the receipt show the
  // estimate door's answer, remembered per basket so a redraw does not ask again. While it is on its way
  // the total is blank rather than a local figure that the worker's then contradicts. A worker without the
  // door (404) is not asked again this session, and the local sum stands in, labelled with its tax basis.
  const estimates = new Map<string, BasketEstimate>();
  const asking = new Map<string, Promise<BasketEstimate>>();
  let estimateDoorMissing = false;
  const basketKey = (): string => JSON.stringify(pricingItemsOf(cart));
  /** The estimate for the basket as it is now, when known; null while the worker is being asked. */
  const knownEstimate = (): BasketEstimate | null => {
    if (!cart.length || estimateDoorMissing) return localEstimate(menu.items, cart, menu.currency);
    return estimates.get(basketKey()) ?? null;
  };
  /** The estimate for the basket as it is now, asked once per basket however many views want it. */
  const askEstimate = (): Promise<BasketEstimate> => {
    const known = knownEstimate();
    if (known) return Promise.resolve(known);
    const key = basketKey();
    const lines = cart.map((l) => ({ ...l, options: l.options.map((o) => ({ ...o, optionIds: [...o.optionIds] })) }));
    const inFlight = asking.get(key);
    if (inFlight) return inFlight;
    const ask = door.pricingEstimate({ pricingItems: pricingItemsOf(lines) }).then((answer) => {
      if (answer.status === 404) estimateDoorMissing = true;
      // Any other refusal (a line the catalogue no longer holds, an outage) is the local sum for THIS basket.
      // A basket the worker refuses to price at all (two currencies, none) has no figure, not the local one.
      const value =
        (ok(answer) ? readEstimate(answer.body, lines, menu.currency) : estimateRefusal(answer.body, lines, menu.currency)) ??
        localEstimate(menu.items, lines, menu.currency);
      if (estimates.size > 32) estimates.clear();
      estimates.set(key, value);
      asking.delete(key);
      return value;
    });
    asking.set(key, ask);
    return ask;
  };
  /** Paint what is known now, and ask for the rest once the basket has stopped changing for a moment. */
  const whenEstimated = (paint: (e: BasketEstimate | null) => void): void => {
    const known = knownEstimate();
    paint(known);
    if (known) return;
    const key = basketKey();
    setTimeout(() => {
      if (basketKey() !== key) return; // the basket moved on, and its own paint asks
      void askEstimate().then((e) => {
        if (knownEstimate() === e) paint(e);
      });
    }, 250);
  };

  const itemPrice = (item: MenuItem): string => {
    const priced = listPrice(item, menu.currency);
    if (!priced) return item.pricingNote ?? "";
    const pricing = menuItemPricing(item);
    // A pack sold only whole ("12 eggs") is its own total; anything else is said part by part.
    const pack = pricing.per_unit?.manualQuantity === false && (pricing.per_unit.quantity ?? 0) > 1;
    const money = (m: unknown): string => {
      const minor = moneyMinorUnits(m, priced.currency);
      return minor === null ? "" : formatMoney(minor, priced.currency, locale);
    };
    const said = (pack ? "" : wholePrice({ pricing, price: item.price, pricingType: item.pricingType }, money, locale)) || formatMoney(priced.amount, priced.currency, locale);
    return said + (item.pricingNote ? ` · ${item.pricingNote}` : "");
  };

  /** The visual menu on screen (`menu-view.ts`), and the slide it was on when an options sheet took over. */
  let menuView: MenuHandle | null = null;
  let menuAt = 0;
  const photoWords = {
    photo: (name: string, k: number, n: number) => t("{name}, photo {k} of {n}", { name, k: String(k), n: String(n) }),
    photosOf: (name: string) => t("Photos of {name}", { name }),
  };

  const openMenu = (): void => {
    const sheet = openSheet(surface, catalogWord, () => {
      menuView?.destroy();
      menuView = null;
      paintTools();
    });
    sheet.body.classList.add("mm-body");
    const basketBtn = el("button", { className: "mv-btn mv-primary", type: "button" });
    const totalLine = el("span", { className: "mv-grow" });
    // THE BASKET BAR, ALWAYS IN REACH: outside the scroller, so no slide ever scrolls it away.
    const paintFoot = (): void => {
      const count = menu.ordering ? cart.reduce((n, l) => n + l.quantity, 0) : 0;
      sheet.foot.hidden = count === 0;
      whenEstimated((e) => (totalLine.textContent = e ? estimateSentence(e, locale) : ""));
      basketBtn.textContent = `${basketWord} · ${count}`;
    };
    sheet.foot.append(totalLine, basketBtn);
    basketBtn.addEventListener("click", () => openBasket(openMenu));
    const step = (item: MenuItem, delta: 1 | -1): void => {
      if (delta > 0) cart = addToCart(cart, { catalogItemId: item.id, quantity: 1, options: [] });
      else {
        const at = cart.findIndex((l) => l.catalogItemId === item.id && !l.options.length);
        if (at >= 0) cart = setQuantity(cart, at, cart[at]!.quantity - 1);
      }
      saveCart();
      paintFoot();
      menuView?.repaint(item.id);
    };
    menuView = mountMenu(sheet.body, {
      items: menu.items,
      fallbackSection: catalogWord,
      price: itemPrice,
      canOrder: menu.ordering,
      notes: (item) => itemNotes(item, menu.currency, locale),
      qty: (item) => plainQuantity(cart, item.id),
      step,
      choose: (item) => {
        menuAt = menuView?.at() ?? 0;
        menuView?.destroy();
        menuView = null;
        openOptions(item, () => {});
      },
      words: {
        add: t("Add"),
        choose: t("Choose"),
        unavailable: t("Not available now"),
        sections: t("Sections"),
        menu: catalogWord,
        addOne: (name) => t("Add {name}", { name }),
        oneMore: (name) => t("One more {name}", { name }),
        oneFewer: (name) => t("One fewer {name}", { name }),
        chooseFor: (name) => t("Choose options for {name}", { name }),
        inBasket: (n) => t("{n} in the basket", { n: String(n) }),
        ...photoWords,
      },
      reduced: reducedMotion,
    });
    if (menuAt) {
      menuView.goTo(menuAt);
      menuAt = 0;
    }
    paintFoot();
  };

  /**
   * AN ITEM'S OWN PAGE. From the menu it asks for the options and goes back there; from a card in the conversation
   * it is the whole item (pictures, price, what it is) and Add shows the basket. Where
   * the business takes no orders in the chat it is a page to read.
   */
  const openOptions = (item: MenuItem, after: () => void, fromChat = false): void => {
    const picks = new Map<string, Set<string>>();
    const sheet = openSheet(surface, item.name, fromChat ? {} : { back: openMenu });
    const error = errorSlot();
    if (fromChat) {
      const photos = photosOf(item);
      if (photos.length) {
        const { stage, dots } = photoStage(photos, item.name, photoWords, true);
        const frame = el("div", { className: "mm-stage" }, [stage, ...(dots ? [dots] : [])]);
        if (dots) stage.addEventListener("scroll", () => markDot(stage, dots), { passive: true });
        sheet.body.append(frame);
        for (const v of stage.querySelectorAll("video")) v.controls = true;
      }
      const price = itemPrice(item);
      if (price) sheet.body.append(el("p", { className: "mm-item-price", textContent: price }));
      if (item.description) {
        const about = el("p", { className: "mm-item-desc", textContent: item.description });
        about.dir = "auto";
        sheet.body.append(about);
      }
    }
    // Its window while closed, its minimum and its automatic extras: said, never offered as a pick.
    for (const n of itemNotes(item, menu.currency, locale)) sheet.body.append(el("p", { className: "mm-note", textContent: n }));
    for (const group of item.modifierGroups ?? []) {
      if (!menu.ordering) break;
      const chosen = new Set(group.options.filter((opt) => opt.isDefault).map((opt) => opt.id));
      picks.set(group.id, chosen);
      // A closed group asks nothing (its minimum does not bind), and says so.
      const box = el("div", { className: "mv-field" }, [el("span", { textContent: group.availableNow === false ? `${group.name} · ${t("Not available now")}` : group.name })]);
      const single = group.maxSelect <= 1;
      for (const opt of group.options) {
        const closed = opt.availableNow === false;
        const input = el("input", { type: single ? "radio" : "checkbox", name: `mv-${group.id}`, checked: chosen.has(opt.id), disabled: closed });
        input.addEventListener("change", () => {
          if (single) chosen.clear();
          if (input.checked) chosen.add(opt.id);
          else chosen.delete(opt.id);
        });
        // The option's own extra, in its own currency; a closed option says when it can be had instead.
        const cur = opt.extraPrice?.currency || opt.extraPrice?.currencyCode || menu.currency;
        const extra = moneyMinorUnits(opt.extraPrice, cur);
        const tail = closed
          ? ` · ${opt.availabilityText ? t("Available {when}", { when: localWhen(opt.availabilityText, locale) }) : t("Not available now")}`
          : extra ? ` (+${formatMoney(extra, cur, locale)})` : "";
        box.append(el("label", { className: "mv-check" }, [input, opt.name + tail]));
      }
      sheet.body.append(box);
    }
    if (!menu.ordering) return;
    const add = el("button", { className: "mv-btn mv-primary", type: "button", textContent: item.availableNow === false ? t("Not available now") : t("Add"), disabled: item.availableNow === false });
    sheet.foot.hidden = false;
    sheet.foot.append(error, el("span", { className: "mv-grow" }), add);
    add.addEventListener("click", () => {
      const options: Selection[] = [];
      for (const group of item.modifierGroups ?? []) {
        const ids = [...(picks.get(group.id) ?? [])];
        const refusal = selectionRefusal(group, ids);
        if (refusal) {
          error.textContent = refusal;
          return;
        }
        if (ids.length) options.push({ groupId: group.id, optionIds: ids });
      }
      cart = addToCart(cart, { catalogItemId: item.id, quantity: 1, options });
      saveCart();
      after();
      if (fromChat) return openBasket();
      sheet.back(); // added: back to the menu it was chosen from
    });
  };

  // A CARD IN THE CONVERSATION ASKS FOR AN ITEM'S PAGE, or for the whole list (`chat/mount.ts::opener`, the other
  // bundle). `look` only asks whether it can be shown; answering is `preventDefault`.
  surface.shadow.addEventListener("mini-item", (ev) => {
    const { id, look } = ((ev as CustomEvent).detail ?? {}) as { id?: string; look?: boolean };
    const item = id === undefined ? undefined : menu.items.find((i) => i.id === id);
    if (!tasksAllowed || !menu.items.length || (id !== undefined && !item)) return;
    ev.preventDefault();
    if (look) return;
    if (item) openOptions(item, paintTools, true);
    else openMenu();
  });

  /** Pay (an https link the visitor presses) with its sentence, and Pay later. */
  const payActs = (p: { text: string; url: string; label: string }): HTMLElement => {
    const pay = el("a", { className: "mv-pay", href: p.url, target: "_blank", rel: "noopener noreferrer", innerHTML: svg("lock", 16) });
    pay.append(p.label);
    const later = el("button", { className: "mv-btn", type: "button", textContent: t("Pay later") });
    const acts = el("div", { className: "mv-receipt-acts" }, [
      el("p", { className: "mv-receipt-sub", textContent: p.text }),
      pay,
      later,
      el("div", { className: "mv-receipt-fine", textContent: t("Secure payment, in a new tab.") }),
    ]);
    later.addEventListener("click", () => acts.replaceChildren(el("div", { className: "mv-receipt-fine", textContent: t("You can pay any time from Your requests.") })));
    return acts;
  };

  /** An order's receipt card: the lines, the estimate, and a real Pay button (https only) with Pay later. */
  const receiptCard = (r: Receipt): HTMLElement => {
    const id = `mv-receipt-${++sheetSeq}`;
    const title = el("div", { className: "mv-receipt-title", id, textContent: r.title });
    title.dir = "auto";
    const card = el("div", { className: "mv-receipt" }, [
      el("div", { className: "mv-receipt-head" }, [
        el("span", { className: "mv-receipt-tick", innerHTML: svg("check", 18) }),
        el("div", {}, [title, el("div", { className: "mv-receipt-sub", textContent: r.sub }), ...(r.reference ? [el("div", { className: "mv-receipt-sub", textContent: r.reference })] : [])]),
      ]),
    ]);
    card.setAttribute("role", "group");
    card.setAttribute("aria-labelledby", id);
    const lines = el("div", { className: "mv-receipt-lines" });
    for (const l of r.lines) {
      const label = el("span", { textContent: l.label });
      label.dir = "auto";
      lines.append(el("div", { className: "mv-receipt-line" }, [label, el("span", { textContent: l.amount })]));
    }
    if (r.tax) lines.append(el("div", { className: "mv-receipt-line" }, [el("span", { textContent: r.tax.label }), el("span", { textContent: r.tax.amount })]));
    lines.append(el("div", { className: "mv-receipt-total" }, [el("span", { textContent: r.total.label }), el("span", { textContent: r.total.amount })]));
    card.append(lines);
    if (r.pay) card.append(payActs(r.pay));
    return card;
  };

  /**
   * An order refused because an item or a pick is outside its window (`PRICING` with `pricing:
   * item_unavailable`, or the estimate door's own `item_unavailable`), as a sentence naming it: the
   * worker's `unavailable[]` when it sends one, else the parts of this basket that have a window.
   */
  const unavailableRefusal = (body: Record<string, unknown>): string | null => {
    const entities = (body.entities && typeof body.entities === "object" ? body.entities : {}) as Record<string, unknown>;
    const reason = body.code === "PRICING" ? body.pricing ?? entities.pricing : body.code;
    if (reason !== "item_unavailable") return null;
    const named = closedPartsOf(body.unavailable ?? entities.unavailable);
    return unavailableSentence(named.length ? named : closedInBasket(cart, menu.items, true), locale);
  };

  const openBasket = (parent?: () => void): void => {
    const sheet = openSheet(surface, basketWord, { onClose: paintTools, ...(parent ? { back: parent } : {}) });
    const error = errorSlot();
    const send = el("button", { className: "mv-btn mv-primary", type: "button", textContent: submitWord(t("Send order")) });
    const total = el("span", { className: "mv-grow" });
    // The email row outlives every redraw of the lines: the same node, moved back under them.
    const emailHolder = el("div");
    const email = attachEmailRow(emailHolder, "order");
    const taxRow = el("div", { className: "mv-receipt-line" });
    const draw = (): void => {
      sheet.body.replaceChildren();
      const byId = new Map(menu.items.map((i) => [i.id, i]));
      // Each line's price, filled from the estimate once it is known (the worker's) or at once (local).
      const prices: Array<{ index: number; node: HTMLElement }> = [];
      cart.forEach((line, index) => {
        const item = byId.get(line.catalogItemId);
        if (!item) return;
        const opts = line.options.flatMap((sel) => (item.modifierGroups ?? []).find((g) => g.id === sel.groupId)?.options.filter((x) => sel.optionIds.includes(x.id)).map((x) => x.name) ?? []);
        const minus = el("button", { className: "mv-btn", type: "button", textContent: "−" });
        const plus = el("button", { className: "mv-btn", type: "button", textContent: "+" });
        minus.setAttribute("aria-label", t("Remove"));
        minus.addEventListener("click", () => {
          cart = setQuantity(cart, index, line.quantity - 1);
          saveCart();
          draw();
        });
        plus.addEventListener("click", () => {
          cart = setQuantity(cart, index, line.quantity + 1);
          saveCart();
          draw();
        });
        const price = el("span");
        prices.push({ index, node: price });
        sheet.body.append(
          el("div", { className: "mv-item" }, [
            el("div", { className: "mv-item-text" }, [
              el("b", { textContent: item.name }),
              ...(opts.length ? [el("span", { textContent: opts.join(", ") })] : []),
              price,
            ]),
            el("span", { className: "mv-qty" }, [minus, String(line.quantity), plus]),
          ]),
        );
      });
      taxRow.hidden = true;
      sheet.body.append(taxRow);
      whenEstimated((e) => {
        for (const p of prices) {
          const l = e?.lines[p.index];
          p.node.textContent = e && l && l.amount != null ? formatMoney(l.amount, e.currency, locale) : "";
        }
        taxRow.hidden = !e?.tax;
        if (e?.tax) taxRow.replaceChildren(el("span", { textContent: taxName(e.lines.map((l) => l.amount), e.total) }), el("span", { textContent: formatMoney(e.tax, e.currency, locale) }));
        total.textContent = e ? estimateSentence(e, locale) : "";
        // The estimate door refused a closed item or pick: named here, before Send.
        if (e?.unavailable) error.textContent = unavailableSentence(e.unavailable.length ? e.unavailable : closedInBasket(cart, menu.items, true), locale);
      });
      send.disabled = cart.length === 0;
      sheet.body.append(emailHolder);
      sheet.foot.hidden = false;
    };
    sheet.foot.append(error, total, send);
    send.addEventListener("click", async () => {
      error.textContent = "";
      const given = email.read();
      if ("error" in given) {
        error.textContent = given.error;
        return;
      }
      // What the menu already says is closed is named now, rather than refused by the worker after Send.
      const closed = closedInBasket(cart, menu.items);
      if (closed.length) {
        error.textContent = unavailableSentence(closed, locale);
        return;
      }
      send.disabled = true;
      // FILED BY THE WORKER, NEVER BY THE MODEL: item ids, quantities and options, and nothing else —
      // the price is the business's engine's, the upfront share its terms.
      const answer = await door.createTask(withEmail(orderBody(menu.items, cart), given));
      if (!ok(answer)) {
        error.textContent = unavailableRefusal(answer.body) ?? sentenceOf(answer);
        feel("problem");
        send.disabled = false;
        return;
      }
      // THE RECEIPT (chat links' P1-7), read from the basket BEFORE it is emptied, with the worker's
      // estimate for it (already known from the basket in the usual case, so no second call).
      const business = (info?.business ?? {}) as Record<string, unknown>;
      // The order is filed already: a failed estimate must not lose its receipt (the local sum stands in).
      // What was really filed first: the request's own price is the one its payment is a part of.
      const stored = (answer.body.todo as { taskPricing?: { needsQuote?: unknown } } | undefined)?.taskPricing;
      const estimate = readEstimate({ pricing: stored, exact: stored?.needsQuote !== true }, cart, menu.currency) ?? (await askEstimate().catch(() => null));
      const receipt = receiptOf({
        items: menu.items,
        cart,
        currency: menu.currency,
        ...(locale ? { locale } : {}),
        businessName: typeof business.name === "string" ? business.name : null,
        payment: answer.body.payment,
        reference: filedSentence(answer.body).reference,
        estimate,
      });
      cart = [];
      saveCart();
      sheet.close();
      paintTools();
      surface.card(receiptCard(receipt), receiptText(receipt));
      feel("done");
      noteEmailed(answer.body);
      void refreshStrip();
    });
    draw();
  };

  // ── the forms ───────────────────────────────────────────────────────────────────────────────
  const openForms = (): void => {
    const sheet = openSheet(surface, newRequestWord);
    void recover(); // the field and "Find my requests" below it, with their stylesheet
    for (const tpl of forms.templates) {
      const pick = el("button", { className: "mini-hit", type: "button" }, [el("b", { textContent: tpl.name }), ...(tpl.description ? [el("span", { textContent: tpl.description })] : [])]);
      pick.addEventListener("click", () => void openForm(tpl.id, tpl.name));
      sheet.body.append(pick);
    }
    if (forms.simple) {
      const simple = el("button", { className: "mini-hit", type: "button" }, [el("b", { textContent: t("Something else") })]);
      simple.addEventListener("click", () => openSimple());
      sheet.body.append(simple);
    }
    const find = el("button", { className: "mv-textbtn mv-find", type: "button", textContent: t("Asked us before? Find my requests") });
    find.addEventListener("click", () => openRequests(openForms));
    sheet.body.append(find);
  };

  /** Where a form says what stops it: read aloud as it appears. */
  const errorSlot = (): HTMLElement => {
    const slot = el("p", { className: "mv-err" });
    slot.setAttribute("role", "alert");
    return slot;
  };

  const openSimple = (): void => {
    const sheet = openSheet(surface, newRequestWord, { back: openForms, draft: "simple" });
    const title = el("input", { type: "text", maxLength: 200 });
    const details = el("textarea", { maxLength: 4000 });
    sheet.body.append(
      el("label", { className: "mv-field" }, [el("span", { textContent: t("Title") }), title]),
      el("label", { className: "mv-field" }, [el("span", { textContent: t("What do you need?") }), details]),
    );
    const email = attachEmailRow(sheet.body, "request");
    const error = errorSlot();
    const send = el("button", { className: "mv-btn mv-primary", type: "button", textContent: submitWord(t("Send")) });
    sheet.foot.hidden = false;
    sheet.foot.append(error, el("span", { className: "mv-grow" }), send);
    sheet.body.addEventListener("input", () => (error.textContent = ""));
    send.addEventListener("click", async () => {
      // Both, as the worker asks: a title to find it by, and what it is about.
      const empty = [title, details].find((f) => !f.value.trim());
      if (empty) {
        error.textContent = t("Please fill in {label}.", { label: inSentence(empty === title ? t("Title") : t("What do you need?")) });
        empty.focus();
        return;
      }
      const given = email.read();
      if ("error" in given) {
        error.textContent = given.error;
        return;
      }
      send.disabled = true;
      const answer = await door.createTask(withEmail({ title: title.value.trim(), description: details.value.trim() }, given));
      send.disabled = false;
      if (!ok(answer)) {
        error.textContent = sentenceOf(answer);
        feel("problem");
        return;
      }
      sheet.close();
      reportCreated(answer.body);
      void refreshStrip();
    });
    title.focus();
  };

  const openForm = async (templateId: string, name: string): Promise<void> => {
    const sheet = openSheet(surface, name, { back: openForms, draft: `form:${templateId}` });
    const answer = await door.template(templateId);
    if (!ok(answer)) {
      sheet.body.append(el("p", { className: "mv-err", textContent: sentenceOf(answer) }));
      return;
    }
    const fields = formFields(answer.body.template, uploadsAllowed());
    const answers: Record<string, unknown> = {};
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    /** The fields whose answer is read at the send (a phone, an email, a place): each may refuse with a sentence. */
    const readers = new Map<string, () => unknown>();
    // Its advanced questions (or, with no flag, a long form's optional rest) go under one "More details".
    const tucked = new Set(tuckedFields(fields));
    const more = tucked.size ? moreDetails() : null;
    for (const f of fields) {
      const box = fieldBox(f, answers, inputs, readers);
      (more && tucked.has(f.id) ? more.body : sheet.body).append(box);
    }
    if (more) sheet.body.append(more.el);
    // FREE TIMES: a form with a date question and a resource question gets a picker.
    // Only where there is something to look up: a form that books, or one with a resource question.
    const booking = bookingOf(answer.body.template);
    const when = asksForTimes(fields, booking) ? slotField(fields) : null;
    if (when) {
      const slots = el("div", { className: "mv-slots" });
      // Free times and hints belong to the answers they were asked with: another party size takes them away (2026-12-25).
      let askedWith = "";
      sheet.body.addEventListener("input", () => {
        if (askedWith && JSON.stringify(slotQuery(fields, answers, booking)) !== askedWith) {
          askedWith = "";
          slots.replaceChildren();
        }
      });
      const find = el("button", { className: "mv-btn", type: "button", textContent: t("Pick a time") });
      find.addEventListener("click", async () => {
        const asked = slotQuery(fields, answers, booking);
        askedWith = JSON.stringify(asked) ?? "null";
        if (!asked || "missing" in asked) {
          slots.replaceChildren(el("span", { className: "mv-note", textContent: asked ? t("Please fill in {label}.", { label: inSentence(asked.missing) }) : t("Choose what to book first.") }));
          return;
        }
        find.disabled = true;
        const found = await door.slots({ templateId, from: new Date().toISOString(), ...asked.query });
        find.disabled = false;
        if (!ok(found)) {
          slots.replaceChildren(el("span", { className: "mv-note", textContent: sentenceOf(found) }));
          return;
        }
        const list = Array.isArray(found.body.slots) ? (found.body.slots as Array<{ start: string; firstDay?: string }>) : [];
        if (!list.length) {
          slots.replaceChildren(el("span", { className: "mv-note", textContent: t("No free times found.") }));
          return;
        }
        slots.replaceChildren(
          ...list.map((s) => {
            // Whole days and nights are the business's own days: the day it named, never an hour read in another zone.
            const day = when.kind === "date" ? s.firstDay : undefined;
            const at = new Date(day ? `${day}T00:00:00Z` : s.start);
            let label = day ?? s.start;
            try {
              label = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", ...(day ? { timeZone: "UTC" } : { hour: "2-digit", minute: "2-digit" }) }).format(at);
            } catch {
              /* the ISO string */
            }
            const chip = el("button", { className: "mv-slot", type: "button", textContent: label });
            chip.addEventListener("click", () => {
              for (const other of slots.querySelectorAll(".mv-slot")) (other as HTMLElement).dataset.on = "0";
              chip.dataset.on = "1";
              const value = day ?? localInputValue(s.start, when.kind === "date" ? "date" : "datetime");
              const input = inputs.get(when.id);
              if (input) input.value = value;
              answers[when.id] = when.kind === "date" ? value : s.start;
            });
            return chip;
          }),
        );
      });
      sheet.body.append(el("div", { className: "mv-field" }, [find, slots]));
    }
    const email = attachEmailRow(sheet.body, "request");
    const error = errorSlot();
    const send = el("button", { className: "mv-btn mv-primary", type: "button", textContent: submitWord(t("Send")) });
    sheet.foot.hidden = false;
    sheet.foot.append(error, el("span", { className: "mv-grow" }), send);
    sheet.body.addEventListener("input", () => (error.textContent = ""));
    send.addEventListener("click", async () => {
      for (const [id, read] of readers) {
        try {
          answers[id] = read();
        } catch (refusal) {
          error.textContent = (refusal as Error).message;
          // A refused answer inside a closed "More details" is shown, not left to be found.
          if (more && tucked.has(id)) more.el.open = true;
          return;
        }
      }
      const missing = firstMissing(fields, answers);
      if (missing) {
        error.textContent = t("Please fill in {label}.", { label: inSentence(missing) });
        return;
      }
      const given = email.read();
      if ("error" in given) {
        error.textContent = given.error;
        return;
      }
      send.disabled = true;
      const templateData: Record<string, unknown> = {};
      Object.assign(templateData, answered(fields, answers));
      const created = await door.createTask(withEmail({ templateId, templateData }, given));
      send.disabled = false;
      if (!ok(created)) {
        error.textContent = sentenceOf(created);
        feel("problem");
        return;
      }
      sheet.close();
      reportCreated(created.body);
      void refreshStrip();
    });
  };

  /** What goes to the worker: the answered questions, and "no" for a required yes/no left alone. */
  const answered = (fields: FormField[], answers: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.kind === "note" || f.kind === "fixed") continue;
      const v = answers[f.id] ?? (f.kind === "toggle" && f.required ? false : undefined);
      if (v !== undefined && v !== "") out[f.id] = v;
    }
    return out;
  };

  /** One question: its words, its help, and its control. */
  const fieldBox = (f: FormField, answers: Record<string, unknown>, inputs: Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>, readers: Map<string, () => unknown>): HTMLElement => {
    // A field drawn from several boxes is a group, not a <label>, so a tap on its words does not jump.
    const composite = ["place", "tel", "duration", "measure", "color", "group"].includes(f.kind);
    const box = el(composite ? "div" : "label", { className: "mv-field" }, [el("span", { textContent: f.label + (f.required ? " *" : "") })]);
    if (composite) {
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", f.label);
    }
    if (f.help) box.append(el("span", { className: "mv-note", textContent: f.help }));
    drawField(f, box, answers, inputs, readers);
    return box;
  };

  const drawField = (
    f: FormField,
    box: HTMLElement,
    answers: Record<string, unknown>,
    inputs: Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
    readers: Map<string, () => unknown>,
  ): void => {
    const set = (v: unknown): void => {
      answers[f.id] = v;
    };
    /** A phone, an email or a place (`fields-view.ts`): its answer is read, and may be refused, at the send. */
    const mount = (field: FieldBox<unknown>): void => {
      inputs.set(f.id, field.input);
      readers.set(f.id, field.read);
      box.append(field.el);
    };
    switch (f.kind) {
      case "tel": {
        // The business's own country prefills the code: the card states it.
        const address = (info?.business as { address?: unknown } | undefined)?.address;
        const country = address && typeof address === "object" ? (address as Record<string, unknown>).country : undefined;
        mount(phoneField({ value: f.value, country: typeof country === "string" ? country : null, locale }));
        return;
      }
      case "email":
        mount(emailField({ value: f.value, ...(f.placeholder ? { placeholder: f.placeholder } : {}) }));
        return;
      case "place":
        mount(placeField({ value: f.value, ...(f.placeholder ? { placeholder: f.placeholder } : {}) }));
        return;
      case "duration":
        mount(durationField(f, locale));
        return;
      case "repeat":
        mount(repeatField(f));
        return;
      case "measure":
        mount(measureField(f));
        return;
      case "color":
        mount(colorField(f));
        return;
      case "code":
        mount(codeField(f));
        return;
      case "group": {
        const nested = f.fields ?? [];
        mount(
          groupField(f, (into) => {
            const own: Record<string, unknown> = {};
            const reads = new Map<string, () => unknown>();
            const boxes = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
            for (const n of nested) into.append(fieldBox(n, own, boxes, reads));
            return () => {
              for (const [id, read] of reads) own[id] = read();
              const row = answered(nested, own);
              const missing = firstMissing(nested, own);
              if (missing && filledRow(row)) throw new Error(t("Please fill in {label}.", { label: `${inSentence(f.label)}: ${inSentence(missing)}` }));
              return row;
            };
          }),
        );
        return;
      }
      case "number": {
        // The right keyboard, and the unit inside the box.
        const input = el("input", { type: "number", inputMode: f.type === "number" ? "numeric" : "decimal", step: f.type === "number" ? "1" : "any", placeholder: f.placeholder ?? "" });
        input.addEventListener("input", () => set(input.value === "" ? undefined : Number(input.value)));
        if (typeof f.value === "number") set(Number((input.value = String(f.value))));
        inputs.set(f.id, input);
        box.append(withSuffix(input, f.suffix));
        return;
      }
      case "note":
        box.append(el("span", { className: "mv-note", textContent: f.required ? t("The team will ask you for this. Until then your request is kept as a draft.") : t("The team will ask you for this.") }));
        return;
      case "fixed":
        box.append(el("span", { textContent: f.options?.find((opt) => opt.value === f.value)?.label ?? (f.value == null ? "" : String(f.value)) }));
        return;
      case "textarea": {
        const input = grow(el("textarea", { placeholder: f.placeholder ?? "" }));
        input.addEventListener("input", () => set(input.value));
        if (typeof f.value === "string" && f.value) set((input.value = f.value));
        inputs.set(f.id, input);
        box.append(input);
        return;
      }
      case "select": {
        const select = el("select");
        select.append(el("option", { value: "", textContent: "—" }), ...(f.options ?? []).map((opt) => el("option", { value: opt.value, textContent: opt.label })));
        select.addEventListener("change", () => set(select.value || undefined));
        // The form's own answer is the one shown, and the one sent.
        if (f.options?.some((opt) => opt.value === f.value)) set((select.value = String(f.value)));
        inputs.set(f.id, select);
        box.append(select);
        return;
      }
      case "multi": {
        const chosen = new Set<string>();
        for (const opt of f.options ?? []) {
          const input = el("input", { type: "checkbox" });
          input.addEventListener("change", () => {
            if (input.checked) chosen.add(opt.value);
            else chosen.delete(opt.value);
            set([...chosen]);
          });
          box.append(el("label", { className: "mv-check" }, [input, opt.label]));
        }
        return;
      }
      case "range": {
        // Time pickers when the business asks for times (`withTime`), day pickers otherwise.
        const type = f.withTime ? "datetime-local" : "date";
        const from = el("input", { type });
        const to = el("input", { type });
        from.setAttribute("aria-label", f.label);
        to.setAttribute("aria-label", f.label);
        const update = (): void => set(rangeAnswer(from.value, to.value, !!f.withTime));
        from.addEventListener("input", update);
        to.addEventListener("input", update);
        box.append(el("div", { className: "mv-range" }, [from, el("span", { textContent: "→" }), to]));
        return;
      }
      case "toggle": {
        const input = el("input", { type: "checkbox", checked: f.value === true });
        if (f.value === true) set(true);
        input.addEventListener("change", () => set(input.checked));
        box.append(el("label", { className: "mv-check" }, [input, f.label]));
        return;
      }
      case "upload": {
        const input = el("input", { type: "file", accept: PICTURE_TYPES.join(",") });
        const status = el("span", { className: "mv-note" });
        input.addEventListener("change", async () => {
          const file = input.files?.[0];
          if (!file) return;
          const refusal = pictureRefusal(file);
          if (refusal) {
            status.textContent = refusal === "too_large" ? t("That picture is larger than 5 MB.") : t("That file cannot be sent.");
            set(undefined);
            return;
          }
          status.textContent = t("Loading…");
          const sent = await door.upload(await fileToUpload({ name: file.name, type: pictureType(file), arrayBuffer: () => file.arrayBuffer() }));
          if (!ok(sent)) {
            status.textContent = sentenceOf(sent);
            set(undefined);
            return;
          }
          const stored = sent.body.file as { url: string; filename: string; contentType: string; size: number };
          set([stored]);
          status.textContent = stored.filename;
        });
        box.append(input, status);
        return;
      }
      default: {
        const type = f.kind === "datetime" ? "datetime-local" : f.kind;
        const input = el("input", { type, placeholder: f.placeholder ?? "" });
        input.addEventListener("input", () => {
          if (f.kind === "datetime") set(input.value ? new Date(input.value).toISOString() : undefined);
          else if (f.type === "tags") set(input.value.split(",").map((x) => x.trim()).filter(Boolean));
          else set(input.value);
        });
        if (typeof f.value === "string" && f.value) {
          input.value = f.kind === "datetime" ? localInputValue(f.value, "datetime") : f.value;
          if (input.value) set(f.kind === "datetime" ? new Date(input.value).toISOString() : input.value);
        } else if (f.type === "tags" && Array.isArray(f.value) && f.value.length) {
          input.value = f.value.join(", ");
          set(f.value);
        }
        inputs.set(f.id, input);
        box.append(input);
      }
    }
  };

  // ── the handle ──────────────────────────────────────────────────────────────────────────────
  return {
    identify: () => void sendIdentity(),
    // BEFORE THE FIRST OPEN (2026-10-15, the loader's prefetch): the card, the brand and this device's copy of the
    // history, into the closed panel. Reads only, and none of them a read receipt.
    warm: () => {
      void loadBasics();
      void drawCached();
    },
    // What an open waits on before its panel is drawn: the basics and this device's copy of the history, both warmed
    // before the click. The door's read of what came since is the open's own and is not waited for: a device with
    // a conversation has the copy (it is written after every read), so the door only ever adds the newest lines.
    ready: () => Promise.all([loadBasics(), drawCached()]).then(() => undefined),
    opened: () => {
      // Side by side: the cached history must not wait on the card's round trip.
      void loadBasics();
      void loadHistory();
      void sendIdentity();
      maybeAskName();
      finished = []; // said on the last open; what ended since is found by this refresh and said now
      void refreshStrip();
      void redeemOnce();
      clearInterval(stripTimer);
      stripTimer = setInterval(() => void refreshStrip(), STRIP_POLL_MS);
    },
    refreshRequests: () => void refreshStrip(),
    forgotten: () => {
      era++;
      stripAsk++;
      historyRows = null;
      historyLoading = historyOpen = false;
      finished = [];
      tileExpanded.clear();
      viewUrls.clear();
      tileIndex = 0;
      drafts.clear();
      renderStrip([]);
      const screen = navs.get(surface)?.current;
      if (screen?.page.querySelector("[data-mine]")) screen.end("done");
    },
    closed: () => {
      clearInterval(stripTimer);
      stripTimer = undefined;
    },
  };
}

/**
 * THE HUMAN CHECK: the Turnstile widget on OUR origin (`<productHost>/human/`), in a frame the
 * panel shows over itself, posting the token back. Answers the token, or null when the visitor closed
 * it, the frame failed, or it took longer than `HUMAN_CHECK_TIMEOUT_MS`.
 */
export function runHumanCheck(o: HumanCheckOptions): Promise<string | null> {
  const surface = o.surface;
  injectCss(surface.shadow);
  anchorSheet(surface);
  return new Promise((resolve) => {
    let settled = false;
    const origin = new URL(o.productHost).origin;
    const frame = el("iframe", { src: `${origin}/human/?k=${encodeURIComponent(o.siteKey)}`, title: t("A quick check") });
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    const finish = (token: string | null): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      sheet.close();
      resolve(token);
    };
    const sheet = openSheet(surface, t("A quick check"), () => finish(null));
    sheet.body.append(el("p", { className: "mv-note", textContent: t("One moment: this browser is being checked before the workspace answers.") }), el("div", { className: "mv-human" }, [frame]));
    const onMessage = (event: MessageEvent): void => {
      // Only OUR frame, from OUR origin: a message from the host page or anything else is not a token.
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      const data = event.data as { type?: unknown; token?: unknown } | null;
      if (data?.type === "00mini.human" && typeof data.token === "string" && data.token) finish(data.token);
      else if (data?.type === "00mini.human.error") finish(null);
    };
    window.addEventListener("message", onMessage);
    const timer = setTimeout(() => finish(null), HUMAN_CHECK_TIMEOUT_MS);
  });
}
