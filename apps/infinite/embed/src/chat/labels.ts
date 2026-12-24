/**
 * The panel used to write `looking (list_menu_items)…` into the waiting bubble. A tool's id is a word
 * for the model and for us, never for somebody asking a café whether it has oat milk, so every tool the
 * embed may carry (`tools/allowlist.ts`) has a line here, keyed literally so `scripts/i18n-keys.mjs`
 * hands each one to a translator, and anything else — a tool a worker publishes tomorrow — gets
 * "Working…". NO PATH RETURNS THE NAME IT WAS GIVEN; `test/embed/chat-labels.test.ts` walks the whole
 * allow-list and a set of made-up names to hold that.
 *
 * `create_todo` is the one line that reads its arguments: a basket (`pricing_items`) is an order, and
 * anything else filed through a form is a booking or a request, which "your booking" covers well enough
 * for the second it is on screen.
 */

import { t } from "../../../src/i18n/i18n.js";

/** Every line, as a function so the table is translated when it is READ, in the language then in force. */
const LINES: Record<string, () => string> = {
  site_pages: () => t("Looking through the site…"),
  site_search: () => t("Searching the site…"),
  site_grep: () => t("Searching the site…"),
  site_crawl: () => t("Reading more of the site…"),
  page_current: () => t("Looking at this page…"),
  page_describe: () => t("Looking at this page…"),
  page_open: () => t("Opening the page…"),
  page_scroll_to: () => t("Finding it on the page…"),
  page_highlight: () => t("Showing you on the page…"),
  page_fill: () => t("Filling in the form…"),
  read_public: () => t("Reading the details…"),
  send_to_owner: () => t("Asking the team…"),
  read: () => t("Reading the documents…"),
  ls: () => t("Reading the documents…"),
  grep: () => t("Reading the documents…"),
  find: () => t("Reading the documents…"),
  read_business_info: () => t("Checking the business details…"),
  search_kb_folders: () => t("Looking it up…"),
  list_task_templates: () => t("Looking at what you can book…"),
  get_task_template: () => t("Opening the form…"),
  list_menu_items: () => t("Looking at the price list…"),
  get_tasks: () => t("Checking your requests…"),
  get_task: () => t("Checking your requests…"),
  edit_task: () => t("Updating your request…"),
  request_task_edit: () => t("Updating your request…"),
  find_available_slots: () => t("Checking availability…"),
  report_problem: () => t("Preparing a problem report…"),
};

/** The human line for a tool at work. Never the tool's own name, whatever it is called. */
export function toolLine(name: string, args: Record<string, unknown> = {}): string {
  if (name === "create_todo") {
    return Array.isArray(args.pricing_items) && args.pricing_items.length ? t("Placing your order…") : t("Creating your booking…");
  }
  const line = Object.prototype.hasOwnProperty.call(LINES, name) ? LINES[name] : undefined;
  return line ? line() : t("Working…");
}

/** The tools with a line of their own — for the test that holds this table to the allow-list. */
export function labelledTools(): string[] {
  return [...Object.keys(LINES), "create_todo"];
}
