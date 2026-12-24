/**
 * `m/prompts.js`'s one entry: PAGE PROMPTS on a customer's website (2026-09-27).
 *
 * WHEN IT IS FETCHED (`loader.ts`): the page's own address carries `?obp=`, or the registry stamped
 * `pagePrompts: true` into the app's settings (its linked workspace has page rules). Every other site
 * downloads none of this and asks nobody anything, which is the level-0 promise.
 *
 * THE DOORS are the app's, on the registry, beside the other workspace doors (`overblast/wire.ts`):
 *
 *   · `GET  <base>/apps/:id/overblast/page-prompt?obp=&page=` — UNSIGNED, like the tool list: the bubble
 *     is due before the visitor has done anything, and signing would mean registering a device (a write)
 *     on a page load. What it answers is the workspace's own words for this page, which any visitor of
 *     that page is shown anyway.
 *   · `POST <base>/apps/:id/overblast/page-prompt/feedback` — DEVICE-SIGNED, `{ prompt, score, comment? }`.
 *     A device is registered on the first answer if this browser has none: the visitor pressed Send.
 *
 * Both are the worker's to add (the hosted chat's `/social/webchat/:cid/page-prompt[/feedback]` take a
 * workspace id the embed is never given). Until they exist the resolve answers 404 and nothing shows.
 */

import type { PanelHandle } from "../panel/panel.js";
import type { RegistryGate } from "../registry/gate.js";
import { applyTranslations } from "../../../src/i18n/i18n.js";
import { callDoor, readDoor, type WorkspaceDoor } from "../overblast/wire.js";
import { setPromptEngagement } from "./engage.js";
import { createPromptController, type PromptController } from "./controller.js";
import { pagePath, promptToken } from "./model.js";
import { createPromptView } from "./view.js";

export interface StartPagePromptsOptions {
  panel: PanelHandle;
  registry: RegistryGate;
  /**
   * Another bundle, another copy of the i18n table: the language the panel speaks, READ AT EACH DRAW. The
   * language file may land after this module does (`loadLanguage` is not awaited), and the bubble is drawn
   * seconds later, so a copy taken at start would be English on a visit that is not.
   */
  language: () => string | null;
  translations: () => Record<string, string>;
}

/**
 * What `loader.ts` calls. POSITIONAL, unlike every other module's options object, because `e.js` is at its
 * byte budget and each property name at the call site is bytes there; `startPagePrompts` is the named form.
 */
export interface PromptsModule {
  start(
    panel: StartPagePromptsOptions["panel"],
    registry: StartPagePromptsOptions["registry"],
    language: StartPagePromptsOptions["language"],
    translations: StartPagePromptsOptions["translations"],
  ): PromptController | null;
}

export const start: PromptsModule["start"] = (panel, registry, language, translations) =>
  startPagePrompts({ panel, registry, language, translations });

export function startPagePrompts(o: StartPagePromptsOptions): PromptController | null {
  const appId = o.registry.state().appId;
  if (!appId || typeof document === "undefined") return null;
  const speak = (): void => applyTranslations(o.translations(), o.language());
  const surface = o.panel.visitorSurface();
  const field = surface.composer.querySelector<HTMLInputElement>("input.mini-input, textarea");
  const door: WorkspaceDoor = {
    base: o.registry.apiBase(),
    appId,
    fetchImpl: fetch.bind(globalThis),
    sign: (input) => o.registry.signFor(input),
  };

  let ctl: PromptController;
  const view = createPromptView({ surface, isOpen: () => o.panel.isOpen(), controller: () => ctl });
  ctl = createPromptController({
    appId,
    token: promptToken(location.search),
    page: pagePath(location.pathname),
    resolve: (query) => readDoor(door, `/page-prompt${query}`),
    sendFeedback: async (body) => {
      if (!o.registry.state().deviceId) await o.registry.registerDevice();
      return callDoor(door, "POST", "/page-prompt/feedback", body);
    },
    // Hidden by `appearance.hideOn` means no launcher and a closed panel: nowhere to be read.
    visible: () => document.visibilityState !== "hidden" && (o.panel.isOpen() || !!surface.shadow.querySelector(".mini-launcher")),
    draft: () => !!field?.value.trim(),
    spoke: () => o.panel.hasChatted(),
    show: (prompt) => {
      speak();
      view.show(prompt);
    },
    update: () => {
      speak();
      view.update();
    },
  });
  field?.addEventListener("input", () => ctl.keyed());
  field?.addEventListener("keydown", () => ctl.keyed());
  document.addEventListener("visibilitychange", () => ctl.poke());
  setPromptEngagement(ctl);
  void ctl.start();
  return ctl;
}
