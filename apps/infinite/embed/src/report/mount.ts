/**
 * PROBLEM REPORTS IN THE CHAT, PUT TOGETHER.
 *
 * `m/report.js` is fetched in idle time on a site whose app this browser knows (`loader.ts`), and this
 * is the one function the loader calls in it. Everything follows from the loader's own objects, handed
 * over positionally (`e.js` is at its byte ceiling, and a position costs nothing a property name does):
 *
 *   · `window.InfiniteAgent.feedback`, the page API the feedback library borrows the device through
 *     (`report/api.ts`), and `infinite:ready` once the device is registered;
 *   · the capabilities in force (the library's, else the embed's own pointer's), the prompt line and
 *     the `report_problem` tool, handed to the brain through `report/meet.ts`;
 *   · the embed's own pointer filing a report as well as its inbox message (`report/own.ts`);
 *   · the transcript turn that opened a report carrying its id (`report/meet.ts::takeFiledReport`).
 *
 * "FORGET ME" ends all of it for the page: the registry client marks the state `forgotten`, `device()`
 * answers null, `sign` throws `forgotten`, the embed's own reports stop, and the library goes back to
 * its own device. The next visit is a new visitor with a new device, as everywhere else.
 */

import type { PanelHandle } from "../panel/panel.js";
import type { PageBridge } from "../page/bridge.js";
import type { RegistryGate } from "../registry/gate.js";
import type { OwnerOutbox } from "../registry/send.js";
import type { SiteConfig } from "../site-config.js";
import { applyTranslations, currentLanguage, t } from "../../../src/i18n/i18n.js";
import { allowedCategories, categoryFor, ownCapabilities, readPageFacts, reportDraftKey, reportPromptLine } from "./caps.js";
import { createFeedbackApi, readyAnnouncer, toOpenResult, type FeedbackOpenOptions, type FeedbackOpenResult, type FeedbackPageApi } from "./api.js";
import { createNudger, mountEntry } from "./nudge.js";
import type { OwnInput, SendFeedback } from "./own.js";
import { decorateFeedback } from "./decorate.js";
import { fileFromCard, reportProblemTool } from "./tool.js";
import type { CardRequest } from "./tool.js";
import { setPageReporter } from "./meet.js";
import type { DoorDeps } from "./door.js";

/** The shape `m/report.js` exposes. */
export interface ReportModule {
  mount: typeof mount;
}

/** `window.InfiniteAgent`, as far as this module writes it. */
interface Global {
  InfiniteAgent?: { feedback?: FeedbackPageApi };
}

export function mount(
  panel: PanelHandle,
  registry: RegistryGate,
  outbox: OwnerOutbox,
  config: SiteConfig,
  page: PageBridge,
  language: () => string | null,
  translations: () => Record<string, string>,
): FeedbackPageApi {
  const facts = readPageFacts();
  /** The report filed since the last transcript turn, spent by the joiner. */
  let filed: string | null = null;
  const remember = (r: FeedbackOpenResult): void => {
    if (r.filed && r.reportId) filed = r.reportId;
  };

  /** The panel's own `feedbackOn()`, plus a registry and a device not forgotten. */
  const ownOn = (): boolean =>
    registry.configured() && config.capabilities.feedback && config.capabilities.messages && !registry.state().forgotten;

  /** The door's fixed parts, registering the device first when there is none (the shared background promise). */
  const door = async (): Promise<Omit<DoorDeps, "page" | "log"> | null> => {
    if (registry.state().forgotten) return null;
    if (!registry.state().deviceId && !(await registry.prewarm()).ok) return null;
    const s = registry.state();
    if (!s.appId || !s.deviceId) return null;
    return { base: registry.apiBase(), appId: s.appId, deviceId: s.deviceId, sign: (input) => registry.signFor(input) };
  };

  let inbox: SendFeedback = (input) => outbox.sendFeedback(input);
  // The filing and the door are a chunk of their own, fetched on the first report (`report/own.ts`).
  const filing = async (input: OwnInput) => {
    const own = await import("./own.js");
    return { own, done: await own.fileOwnReport(input, { door, inbox }) };
  };
  const fileOwn = async (input: OwnInput): Promise<FeedbackOpenResult> => {
    const { own, done } = await filing(input);
    return own.ownOpenResult(done);
  };

  // The card's drawing is a chunk of its own, fetched when the agent first offers a report.
  const draftKey = (): string | null => {
    const { appId } = registry.state();
    return appId ? reportDraftKey(appId) : null;
  };
  const card = async (request: CardRequest) =>
    (await import("./card.js")).showReportCard({ surface: panel.visitorSurface(), page, language, translations, draftKey: draftKey() }, request);
  /** Filed with no model there to say so: the reference is the line that stays in the conversation. */
  const sayFiled = (r: FeedbackOpenResult): void => {
    if (r.filed) panel.visitorSurface().note(r.reference ? `${t("Problem reported")} · ${t("Reference")}: ${r.reference}` : t("Problem reported"));
  };

  /** The tools row's "Report a problem", repainted whenever the answer may have changed. */
  let entry: { paint(): void } | null = null;
  const handle = createFeedbackApi({
    changed: () => {
      entry?.paint();
      redraw();
    },
    state: () => registry.state(),
    sign: (canonical) => registry.signFeedback(canonical),
    own: () => ownCapabilities(ownOn(), facts),
    // A page's own `open()` with no library: the same card, then the same filing, and a line saying so.
    openOwn: async (opts) => {
      const openedAt = Date.now();
      const kinds = allowedCategories(handle.capabilities());
      const result = await fileFromCard(card, {
        summary: opts.message ?? "",
        picker: ownCapabilities(ownOn(), facts).picker,
        handOff: false,
        pickFirst: !!opts.pick,
        categories: kinds,
        category: categoryFor(opts.category, kinds),
      }, (answer) =>
        fileOwn({
          message: answer.message,
          category: categoryFor(answer.category ?? opts.category, kinds),
          element: answer.element,
          openedAt,
          trigger: opts.trigger ?? "api",
        }),
      );
      sayFiled(result);
      return result;
    },
  });

  // The pointer's bubble files a report too, when the embed is the one filing (no library on the page).
  inbox = decorateFeedback(
    outbox,
    () => ownOn() && !handle.library(),
    // `openedAt` is the press of Send: the bubble does not say when it opened.
    async (input) => (await filing({ message: input.text, element: input.element ?? null, openedAt: Date.now(), trigger: "button" })).done,
    (id) => {
      filed = id;
    },
  );

  const tool = reportProblemTool({
    capabilities: handle.capabilities,
    library: handle.library,
    card,
    fileOwn: (input) => fileOwn({ ...input, trigger: "agent" }),
    onFiled: remember,
  });

  const api: FeedbackPageApi = {
    ...handle.api,
    nudge: (req) => nudge(req),
    // A report filed through the library at the page's request is still this conversation's report.
    open: async (opts) => {
      const result = await handle.api.open(opts);
      remember(result);
      return result;
    },
  };

  /**
   * THE CHAT'S OWN WAYS IN: the entry and a tapped nudge open the SAME card `report_problem` draws, with no
   * agent; Send goes to the library's sheet when one is announced and can report, else the embed files it. The
   * visitor is told the reference in the transcript, since no model is there to say it.
   */
  const cardReport = async (trigger: "button" | "error_prompt", draft = ""): Promise<FeedbackOpenResult> => {
    const caps = handle.capabilities();
    if (!caps.available) return { filed: false, reason: "unavailable" };
    const lib = caps.source === "library" ? handle.library() : null;
    const kinds = allowedCategories(caps);
    const openedAt = Date.now();
    const result = await fileFromCard(
      card,
      { summary: draft, picker: caps.picker, handOff: !!lib, pickFirst: false, categories: kinds, category: categoryFor(undefined, kinds), quiet: !!draft },
      async (answer) => {
        const category = categoryFor(answer.category, kinds);
        if (!lib) return fileOwn({ message: answer.message, category, element: answer.element, openedAt, trigger });
        const opts: FeedbackOpenOptions = { message: answer.message, category, pick: answer.pick, trigger };
        return lib(opts).then(toOpenResult, () => ({ filed: false, reason: "library_failed" }));
      },
    );
    remember(result);
    sayFiled(result);
    return result;
  };
  /** A report half written on the page before: put back once, as soon as one can be made here. */
  let drawn = false;
  const redraw = (): void => {
    if (drawn || !handle.capabilities().available) return;
    drawn = true;
    let draft: string | null = null;
    try {
      const key = draftKey();
      draft = key && sessionStorage.getItem(key);
    } catch {
      /* storage refused */
    }
    if (draft) void cardReport("button", draft);
  };
  const surface = panel.visitorSurface();
  const speak = (): void => {
    if (language() !== currentLanguage()) applyTranslations(translations(), language());
  };
  entry = mountEntry({
    speak, tools: surface.tools, shadow: surface.shadow, available: () => handle.capabilities().available, open: () => void cardReport("button") });
  entry.paint();
  redraw();
  const nudge = createNudger({
    speak,
    shadow: surface.shadow,
    available: () => handle.capabilities().available,
    isOpen: () => panel.isOpen(),
    // A tapped error prompt is the library's sheet when it is there (it opens its own, with `bug`), else the card.
    report: () => {
      const lib = handle.capabilities().source === "library" ? handle.library() : null;
      if (lib) void lib({ trigger: "error_prompt", category: categoryFor("bug", allowedCategories(handle.capabilities())) }).then(toOpenResult, () => null).then((r) => r && remember(r));
      else void cardReport("error_prompt");
    },
  });

  const ready = readyAnnouncer((detail) => window.dispatchEvent(new CustomEvent("infinite:ready", { detail })));
  const announce = (): void => {
    ready(api.device()?.deviceId ?? null);
  };

  setPageReporter({
    tool: () => (handle.capabilities().available ? tool : null),
    line: () => {
      // Read before every run: a device registered since the last look (a first message) is announced here.
      announce();
      return reportPromptLine(handle.capabilities());
    },
    takeFiled: () => {
      const id = filed;
      filed = null;
      return id ? { reportId: id } : null;
    },
  });

  const g = globalThis as Global;
  (g.InfiniteAgent ??= {}).feedback = api;

  // The device now, or as soon as the background registration (already under way, `loader.ts`) lands.
  if (api.device()) announce();
  else if (registry.state().appId && !registry.state().forgotten) void registry.prewarm().then((r) => r.ok && announce());
  return api;
}
