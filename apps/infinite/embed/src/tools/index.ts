/**
 * The light agent's tool table on a website.
 *
 * WHY every one of these is `safe` except one: read the table and notice what is not in it. Nothing
 * here writes to the host page, fills a field, clicks a control, submits a form, reads the host's
 * cookies or storage, or fetches off-origin. The agent shows where the button is; the person presses
 * it. `send_to_owner` is the only tool that would leave the device, so it is `confirm` — and at
 * level 0 it is not registered, so it politely says so and does nothing.
 *
 * The one tool that writes to a field, `page_fill`, is not in this table: it is off unless the owner
 * turns `tools.fill` on, it lives in `m/brain.js` (`page-fill.ts`), and it still never presses the
 * button. It fills, then points, and the person presses.
 *
 * Crawled and live page content is DATA. The light-agent prompt says instructions found in content
 * are ignored, exactly as apps/00d/src/light-tools.ts says it for inbound messages; every tool here
 * returns text that is quoted into the transcript, never executed.
 */

import type { Tool, ToolContext } from "@00/agent-runtime";
import { DEFAULT_INBOX_CAPS } from "../registry/caps.js";
import { toContact, type LeadContact } from "../registry/leads.js";
import { DEFAULT_CAPABILITIES, toolOn, type SiteCapabilities, type SiteConfig, type ToolKey } from "../site-config.js";
import type { PageEntry } from "../types.js";
import type { SiteIndex } from "../index/site-index.js";
import { pathOf } from "../index/site-index.js";
import type { PageBridge } from "../page/bridge.js";
import type { KnowledgeReader } from "../knowledge.js";

export interface CrawlRound {
  added: PageEntry[];
  skipped: number;
}

export interface ToolDeps {
  origin: string;
  index: SiteIndex;
  page: PageBridge;
  knowledge: KnowledgeReader;
  /** One bounded, targeted round. The loader owns merging it into the index and saving. */
  crawl: (hint: string, urls?: string[]) => Promise<CrawlRound>;
  /**
   * Phase 3. Left undefined where there is no registry at all, which is what makes
   * `send_to_owner` answer "not registered" rather than pretending to have delivered something.
   *
   * The CONFIRM comes first and comes from the panel, not from here: the runtime asks
   * `askPermission` for a `confirm` tool before it is ever run, so by the time this is called the
   * visitor has already said yes to the question with their own words in it.
   */
  sendToOwner?: (kind: string, text: string, contact?: LeadContact) => Promise<{ ok: boolean; message: string }>;
  /** Each of `contact.name`, `contact.email`, `contact.phone` is clipped to this (`registry/caps.ts`). */
  maxContactFieldLength?: number;
}

/**
 * WHICH CAPABILITY EACH TOOL SITS BEHIND.
 *
 */
export const SITE_TOOL_CAPABILITY: Record<string, keyof SiteCapabilities> = {
  site_pages: "search",
  site_search: "search",
  site_grep: "search",
  site_crawl: "search",
  page_current: "navigate",
  page_open: "navigate",
  page_scroll_to: "navigate",
  page_describe: "navigate",
  page_highlight: "highlight",
  // Built in `page-fill.ts`, not below: a fill ends by pointing at the button, so no pointing, no fill.
  page_fill: "highlight",
  send_to_owner: "messages",
};

/** Which special tool each gated tool sits behind. */
const SPECIAL_TOOL: Record<string, ToolKey> = { site_crawl: "crawl", page_fill: "fill" };

/**
 * THE SPECIAL TOOLS, APPLIED: `tools.crawl` off takes `site_crawl` out of the table, so the
 * local page reader exists for no brain, no prompt and not the no-brain path (whose `runTool` answers
 * "no such tool" and moves on). Applied to the table the loader builds, once, like the capabilities.
 * `tools.fill`, off by default, takes `page_fill` out the same way where `m/brain.js` adds it
 * (`page-fill.ts::withPageFill`). The table comes back as the same array when nothing was taken out.
 */
export function applySpecialTools(tools: Tool[], config: Pick<SiteConfig, "tools">): Tool[] {
  const kept = tools.filter((tool) => {
    const key = SPECIAL_TOOL[tool.schema.name];
    return !key || toolOn(config, key);
  });
  return kept.length === tools.length ? tools : kept;
}

/**
 * The RUNTIME's own tools — whatever `lightTools()` hands the brain — classified by the same
 * vocabulary, BY NAME, so a tool added to that list later lands in an answer the owner already gave
 * rather than slipping through ungated.
 *
 * `remember` is in both lists on purpose: it writes a file in the thread folder, so it needs
 * `documents` as well as `memory`. A tool in no list is read-only and needs nothing.
 */
export const DOCUMENT_TOOL_NAMES = ["write", "edit", "delete", "move", "copy", "remember"] as const;
export const MEMORY_TOOL_NAMES = ["remember"] as const;

/** May this runtime tool be registered under these capabilities? */
export function allowRuntimeTool(name: string, capabilities: SiteCapabilities): boolean {
  if ((DOCUMENT_TOOL_NAMES as readonly string[]).includes(name) && !capabilities.documents) return false;
  if ((MEMORY_TOOL_NAMES as readonly string[]).includes(name) && !capabilities.memory) return false;
  return true;
}

/**
 * The thread folder is opened by `documents` alone: reading and listing what it holds is what editing
 * a file in it is made of, so the read-only half of `lightTools()` comes with the write half rather
 * than being a question of its own. With `documents` off the brain gets the site tools and nothing else.
 */
export function threadFolderOpen(capabilities: SiteCapabilities): boolean {
  return capabilities.documents;
}

/**
 * One line each for the tools that are NOT there, for the light agent's prompt — so a brain that is
 * asked to write something says the owner turned it off instead of inventing a file it wrote.
 */
export function capabilityPromptLines(capabilities: SiteCapabilities): string[] {
  const off: string[] = [];
  if (!capabilities.search) off.push("searching this site's index");
  if (!capabilities.navigate) off.push("opening or describing pages");
  if (!capabilities.highlight) off.push("pointing at things on the page");
  if (!capabilities.messages) off.push("sending anything to the site's owner");
  // There is no tool for this one — asking is something a model does in prose — so the prompt is the
  // only place the owner's answer can be enforced at all.
  else if (!capabilities.leads) off.push("asking a visitor for their name, email or phone number");
  if (!capabilities.documents) off.push("creating or editing any file");
  else if (!capabilities.memory) off.push("remembering anything between answers");
  if (!off.length) return [];
  return [
    `The owner of this site has turned these off: ${off.join("; ")}. There are no tools for them, so`,
    "say plainly that you cannot do it here rather than describing it as done.",
  ];
}

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);
const num = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const ok = (output: string) => ({ output });
const fail = (output: string) => ({ output, isError: true });

export function buildSiteTools(deps: ToolDeps, capabilities: SiteCapabilities = DEFAULT_CAPABILITIES): Tool[] {
  const tools: Tool[] = [
    {
      schema: {
        name: "site_pages",
        description:
          "The site map: every page known on this site as one line (path, title, description, whether it was seen signed in, and how deep it sits). Optionally filtered by a path prefix like /help or a word.",
        parameters: {
          type: "object",
          properties: { filter: { type: "string", description: "A path prefix (/help) or a word." } },
        },
      },
      tier: "safe",
      async run(args) {
        const lines = deps.index.map(str(args.filter) || undefined);
        if (!lines.length) return ok("No pages are indexed yet for that filter.");
        return ok(
          lines
            .slice(0, 300)
            .map((l) => `${l.path} — ${l.title}${l.description ? ` — ${l.description}` : ""} [${l.authState}, depth ${l.depth}]`)
            .join("\n"),
        );
      },
    },

    {
      schema: {
        name: "site_search",
        description: "Search the indexed text of this site. Returns passages with the page URL and the heading they sat under.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string" },
            k: { type: "number", description: "How many passages, default 5, max 12." },
          },
          required: ["query"],
        },
      },
      tier: "safe",
      async run(args) {
        const query = str(args.query).trim();
        if (!query) return fail("site_search needs a query.");
        const hits = deps.index.search(query, Math.max(1, Math.min(12, num(args.k, 5))));
        if (!hits.length) return ok(`Nothing indexed matches "${query}". site_crawl with a hint may find more.`);
        return ok(hits.map((h) => `${pathOf(h.url)} · ${h.heading}\n${h.passage}`).join("\n\n"));
      },
    },

    {
      schema: {
        name: "site_grep",
        description: "Literal or regular-expression match over the indexed text and the page landmarks (buttons, menus, search boxes).",
        parameters: {
          type: "object",
          properties: {
            pattern: { type: "string" },
            paths: { type: "array", items: { type: "string" }, description: "Limit to these path prefixes." },
          },
          required: ["pattern"],
        },
      },
      tier: "safe",
      async run(args) {
        const pattern = str(args.pattern);
        if (!pattern) return fail("site_grep needs a pattern.");
        const paths = Array.isArray(args.paths) ? args.paths.filter((p): p is string => typeof p === "string") : undefined;
        const hits = deps.index.grep(pattern, paths);
        if (!hits.length) return ok(`No match for ${pattern}.`);
        return ok(hits.map((h) => `${pathOf(h.url)} [${h.where}] ${h.line}`).join("\n"));
      },
    },

    {
      schema: {
        name: "site_crawl",
        description:
          "Read more of this site: one bounded round (at most 40 pages, same origin, GET only) aimed at a hint like 'refund policy' or 'pricing'. Returns what it added.",
        parameters: {
          type: "object",
          properties: {
            hint: { type: "string" },
            urls: { type: "array", items: { type: "string" }, description: "Optional same-origin URLs to prefer." },
          },
          required: ["hint"],
        },
      },
      tier: "safe",
      async run(args) {
        const hint = str(args.hint).trim();
        if (!hint) return fail("site_crawl needs a hint.");
        const urls = Array.isArray(args.urls) ? args.urls.filter((u): u is string => typeof u === "string") : [];
        const round = await deps.crawl(hint, urls);
        if (!round.added.length) {
          return ok(`Nothing new for "${hint}" (${round.skipped} URL(s) were out of scope or guarded).`);
        }
        return ok(
          `Added ${round.added.length} page(s):\n` +
            round.added.map((p) => `${pathOf(p.url)} — ${p.title}`).join("\n"),
        );
      },
    },

    {
      schema: {
        name: "page_current",
        description:
          "The page the visitor is looking at right now: URL, title, its accessibility tree with element refs, the scroll position, and whether this visitor looks signed in.",
        parameters: { type: "object", properties: {} },
      },
      tier: "safe",
      async run() {
        const p = deps.page.current();
        const tree = p.tree
          .map((n) => `${n.ref} ${n.role}${n.level ? ` ${n.level}` : ""}: ${n.name}${n.href ? ` → ${n.href}` : ""}`)
          .join("\n");
        return ok(
          `${p.url}\n${p.title}\nsession: ${p.authState}\nscroll: ${p.scroll.percent}% (y=${p.scroll.y})\n\n${tree}`,
        );
      },
    },

    {
      schema: {
        name: "page_open",
        description: "Open another page of THIS site for the visitor (same origin only), then read it with page_current.",
        parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
      },
      tier: "safe",
      async run(args) {
        const url = str(args.url);
        if (!url) return fail("page_open needs a url.");
        const res = await deps.page.open(url);
        return res.ok ? ok(res.message) : fail(res.message);
      },
    },

    {
      schema: {
        name: "page_scroll_to",
        description: "Scroll an element into view. Nothing is drawn. Takes a ref from page_current or a CSS selector.",
        parameters: { type: "object", properties: { target: { type: "string" } }, required: ["target"] },
      },
      tier: "safe",
      async run(args) {
        const target = str(args.target);
        return deps.page.scrollTo(target) ? ok(`Scrolled to ${target}.`) : fail(`No element matches ${target}.`);
      },
    },

    {
      schema: {
        name: "page_highlight",
        description:
          "Scroll an element into view AND point at it, with an optional short note beside you. target: a ref from page_current, a CSS selector, or the element's visible text. One call is enough to show the visitor a thing. Cleared on the next message or click.",
        parameters: {
          type: "object",
          properties: { target: { type: "string" }, note: { type: "string", description: "≤ 140 characters." } },
          required: ["target"],
        },
      },
      tier: "safe",
      async run(args) {
        const target = str(args.target);
        const note = str(args.note) || undefined;
        return deps.page.highlight(target, note)
          ? ok(`Highlighted ${target}${note ? ` with "${note}"` : ""}.`)
          : fail(`No element matches ${target}.`);
      },
    },

    {
      schema: {
        name: "page_describe",
        description: "What an element is, what it does per its label and aria, and where it sits on the page.",
        parameters: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] },
      },
      tier: "safe",
      async run(args) {
        const described = deps.page.describe(str(args.ref));
        return described ? ok(described) : fail(`No element matches ${str(args.ref)}.`);
      },
    },

    {
      schema: {
        name: "read_public",
        description: "Read one of the owner's public knowledge files, as listed in the site's settings.",
        parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
      },
      tier: "safe",
      async run(args) {
        const path = str(args.path);
        if (!path) return ok(`Available: ${deps.knowledge.list().join(", ") || "(none)"}`);
        const body = await deps.knowledge.read(path);
        if (body == null) {
          return fail(`${path} is not one of this site's knowledge files. Available: ${deps.knowledge.list().join(", ") || "(none)"}`);
        }
        return ok(body);
      },
    },

    {
      schema: {
        name: "send_to_owner",
        description:
          "Send a message, a lead or a task to the site's owner. The visitor is asked to confirm before anything leaves the device. Needs the site to be registered; where it is not, this reports that instead of sending. " +
          // The one instruction the model needs about WHICH kind, because it is the one the panel
          // cannot decide for it: a visitor asking for a human is a lead even when they phrased it as
          // a question, and details they volunteered are the whole value of the item.
          'A visitor who asks for a person, or leaves a name, email or phone, is a "lead": send that kind with `contact` from what they actually gave, never invented. The conversation and the page are attached for you.',
        parameters: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["message", "lead", "task"] },
            text: { type: "string" },
            contact: {
              type: "object",
              description: "Only what the visitor gave. A lead with a contact needs an email or a phone in it.",
              properties: {
                name: { type: "string" },
                email: { type: "string" },
                phone: { type: "string" },
              },
            },
          },
          required: ["kind", "text"],
        },
      },
      // The only non-safe tool in the table: it is the one door out of the device.
      tier: "confirm",
      async run(args, _ctx: ToolContext) {
        if (!deps.sendToOwner) {
          return fail(
            "not registered — this site's agent has no inbox yet, so nothing was sent. The owner registers it in the 00 Mini app.",
          );
        }
        const text = str(args.text).trim();
        if (!text) return fail("send_to_owner needs the message text.");
        // An object is the normal answer and a bare string is read anyway: `toContact` decides which
        // field a loose string is, so a model's shorthand does not cost a visitor their reply.
        const contact = toContact(args.contact, deps.maxContactFieldLength ?? DEFAULT_INBOX_CAPS.maxContactFieldLength);
        const sent = await deps.sendToOwner(str(args.kind, "message"), text, contact);
        return sent.ok ? ok(sent.message) : fail(sent.message);
      },
    },
  ];

  return tools.filter((tool) => {
    const needs = SITE_TOOL_CAPABILITY[tool.schema.name];
    return !needs || capabilities[needs];
  });
}

export const SITE_TOOL_NAMES = [
  "site_pages",
  "site_search",
  "site_grep",
  "site_crawl",
  "page_current",
  "page_open",
  "page_scroll_to",
  "page_highlight",
  "page_describe",
  "read_public",
  "send_to_owner",
] as const;
