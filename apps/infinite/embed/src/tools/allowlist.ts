/**
 * EVERY TOOL NAME 00 MINI FOR WEBSITES MAY HAND A MODEL, in one list.
 *
 * The embed is the LIGHT agent on a stranger's website. Its tools come from three
 * places, and until 2026-09-23 each had its own filter and nothing held all three together:
 *
 *   1. the site table (`tools/index.ts::buildSiteTools`): retrieval over the site's own pages, the
 *      page tools that point but never press, `read_public`, `send_to_owner`; and, where the owner
 *      turned `tools.fill` on, `page_fill`, which fills fields and still never presses;
 *   2. the runtime's light table (`@00/agent-runtime/light`), and only with `capabilities.documents`;
 *   3. the linked workspace's tools, whose NAMES arrive from the worker at
 *      `GET /infinite/apps/:id/overblast/tools` (§OB3, §OB3b). Nothing checked those names, so a
 *      worker that published a new tool would have reached every visitor's page unreviewed.
 *
 * `allowEmbedTools` is applied to the union in `brain-impl.ts`, after every other filter and right
 * before the runtime is built, and `overblast/tools.ts` applies it to what the worker publishes. A
 * name not on this list is DROPPED. Adding one is a decision about what strangers' pages can do, so
 * it happens here, and `test/embed/tool-allowlist.test.ts` fails if a new tool reaches the embed
 * without it.
 *
 * `EMBED_FORBIDDEN_TOOLS` is the other half: the owned agent's tools (00 Mini Code), which must
 * never be on the allow-list. The test holds the two lists apart, and
 * `scripts/check-embed-bundle.mjs` greps the BUILT bundle for them.
 *
 * IMPORT-FREE on purpose. `e.js` must not grow, and a list is all this is.
 */

/** The site table: retrieval, pointing, public knowledge and a message to the owner. */
export const EMBED_SITE_TOOLS = [
  "site_pages",
  "site_search",
  "site_grep",
  "site_crawl",
  "page_current",
  "page_open",
  "page_scroll_to",
  "page_describe",
  "page_highlight",
  // FORM FILLING: types into the host page's fields and points at the
  // Save or Send button; it never presses it, and refuses passwords and payment fields. Off unless the
  // owner turns it on, and built only in `m/brain.js` (`page-fill.ts`), so `e.js` carries its name here
  // and nothing else.
  "page_fill",
  "read_public",
  "send_to_owner",
  // PROBLEM REPORTS (2026-10-15): offers a report as a card the visitor sends or cancels (`report/tool.ts`). It
  // exists only while a report can be made on the page, and it is `m/report.js`'s, handed to the brain through
  // `report/meet.ts` rather than built in `tools/index.ts`; it is listed with the site's tools because it is
  // about this page, and `scripts/check-embed-bundle.mjs` reads this list.
  "report_problem",
] as const;

/** The runtime's light table, reachable only with `capabilities.documents`, inside one thread folder. */
export const EMBED_RUNTIME_TOOLS = ["read", "ls", "grep", "find"] as const;

/**
 * The linked workspace's tools, with the VISITOR's trust (§OB3, §OB3b). The worker publishes some of
 * these today; `find_available_slots` and `request_task_edit` are the contract's names for doors it
 * may publish next.
 */
export const EMBED_WORKSPACE_TOOLS = [
  "read_business_info",
  "search_kb_folders",
  "list_task_templates",
  "get_task_template",
  "list_menu_items",
  "create_todo",
  "get_tasks",
  "get_task",
  "edit_task",
  "request_task_edit",
  "find_available_slots",
] as const;

/** The whole allow-list. Nothing else reaches a model in the embed. */
export const EMBED_TOOL_ALLOWLIST: readonly string[] = [
  ...EMBED_SITE_TOOLS,
  ...EMBED_RUNTIME_TOOLS,
  ...EMBED_WORKSPACE_TOOLS,
];

/**
 * 00 Mini Code's tools, which the embed must never carry. The file writers, the shell, git, the
 * network, the vault's names, memory, the inbox and its sends, the public agent's knowledge editor,
 * cloud sessions, the Mac companion and publishing. `test/embed/tool-allowlist.test.ts` asserts
 * this list and the allow-list never meet, and the post-build check fails on any of these in the
 * built bundle.
 */
export const EMBED_FORBIDDEN_TOOLS = [
  "write",
  "edit",
  "delete",
  "move",
  "copy",
  "stat",
  "bash",
  "remember",
  "search_workspace",
  "list_secrets",
  "http_get",
  "http_post",
  "finish_onboarding",
  "overblast_task",
  "git_status",
  "git_log",
  "git_diff",
  "git_add",
  "git_commit",
  "git_branch",
  "git_checkout",
  "inbox_list",
  "inbox_read",
  "inbox_reply",
  "inbox_draft",
  "outgoing_message",
  "auto_reply_status",
  "public_knowledge_read",
  "public_knowledge_edit",
  "cloud_session_start",
  "cloud_session_status",
  "mac_run",
  "publish_site",
  // Collaborative artifacts (00 Mini Code only, while a workspace offers them): the website embed
  // never shares, reads or answers artifacts — the owner's rule that it does not get the Mini's tools.
  "artifact_share",
  "artifact_update",
  "artifact_comments",
  "artifact_reply",
  "artifact_pull",
] as const;

const ALLOWED = new Set<string>(EMBED_TOOL_ALLOWLIST);

/** True when `name` may reach a model in the embed. */
export function isEmbedTool(name: string): boolean {
  return ALLOWED.has(name);
}

/** The tools whose names are on the allow-list, in their order. Everything else is dropped. */
export function allowEmbedTools<T extends { schema: { name: string } }>(tools: readonly T[]): T[] {
  return tools.filter((tool) => ALLOWED.has(tool.schema.name));
}
