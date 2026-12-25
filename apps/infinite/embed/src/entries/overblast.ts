/**
 * `dist/embed/m/overblast.js` — the linked workspace, fetched only where there IS one (2026-09-17).
 *
 * THE EIGHTH LAZY MODULE, and the one with the plainest reason to be one: a link is two owners
 * agreeing in a fixed order, and the overwhelming majority of sites running this embed have
 * no workspace at all. Every byte in here would be a byte those sites downloaded to decide that
 * nothing applied to them, in a script whose whole budget is 60 KB gz.
 *
 * What is in here: the workspace brain provider over `…/overblast/v1/chat/completions` (§OB2), the
 * knowledge and visitor task tools over `…/overblast/tools/:name` (§OB3, §OB3b), and the transcript
 * poster over `…/overblast/transcript` (§OB4), with the one rule about what a turn IS.
 *
 * WHAT IS *NOT* IN HERE: the device key. The five canonical headers are minted in `m/registry.js`
 * (`registry/device.ts`), and this module is HANDED a `sign` function rather than a key, for the
 * same reason `m/telemetry.js` is handed a wire. One key, one signer, one place a body is built.
 */

export { openWorkspace } from "../overblast/session.js";
export { createOverblastEmbedProvider, OVERBLAST_PROVIDER_ID, WORKSPACE_MODEL, refusalIsFinal } from "../overblast/provider.js";
export { buildWorkspaceTools, fetchWorkspaceTools, workspacePromptLine, CONFIRM_WORKSPACE_TOOLS } from "../overblast/tools.js";
export { createTranscriptPoster, createTurnJoiner, newTurnId, TRANSCRIPT_MAX_TEXT } from "../overblast/transcript.js";
export { asRefusal, callDoor, doorUrl, readDoor, refusalSentence, workspaceRefusalLine } from "../overblast/wire.js";
export type { OpenWorkspaceOptions, WorkspaceSession } from "../overblast/session.js";
export type { WorkspaceDoor, WorkspaceRefusal } from "../overblast/wire.js";
export type { TranscriptTurn, TurnJoiner } from "../overblast/transcript.js";
/** The language, handed over by the loader (`modules.ts`). */
export { applyTranslations as speak } from "../../../src/i18n/i18n.js";
