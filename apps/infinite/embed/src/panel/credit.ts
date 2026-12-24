/**
 * NOT AN OWNER OPTION, and deliberately not one this round. The widget is free, it runs on somebody
 * else's website at nobody's cost, and this line is the whole of what it asks in return — a setting
 * that removed it would make the price of the product a checkbox in a wizard. If that ever becomes a
 * paid tier it becomes a capability like every other; today it is a sentence that is always there.
 *
 * TEXT, NOT THE MARK. The face would be a third picture in a footer that is already a button, a
 * sentence and a sponsor slot, and on a 375 px phone it is what pushes the credit onto a line of its
 * own. Two words and a name fit; a logo beside them does not.
 *
 * KEYED WHOLE, WITH THE NAME AS A PLACEHOLDER. `t("Powered by {product}")` rather than a translated
 * "Powered by" glued to a name, because the word ORDER is the translator's business (Japanese puts
 * the name first) and the product's name is never translated.
 */

import { t } from "../../../src/i18n/i18n.js";
import { MINI_NAME } from "../../../src/mini/brand.js";

export interface FooterCredit {
  /** What the link says, in the language in force. */
  text: string;
  /** The product's landing page: the origin `e.js` came from, and its root. */
  href: string;
}

/**
 * The credit the panel's footer opens with. Called again on every `paintStrings`, so a language that
 * lands after the panel was built lands on this line too.
 */
/**
 * THE CREDIT FOLLOWS THE OWNER (decision D8, website chat phase 3): a workspace's website chat is an
 * Overblast product the workspace pays for, so it says "Powered by Overblast" and links there; a 00 Mini
 * agent keeps its own credit. The product's name is still a placeholder, never a key.
 */
export const OVERBLAST_NAME = "Overblast";
export const OVERBLAST_HOME = "https://overblast.app/";

export function footerCredit(productHost: string, owner: "mini" | "workspace" = "mini"): FooterCredit {
  if (owner === "workspace") return { text: t("Powered by {product}", { product: OVERBLAST_NAME }), href: OVERBLAST_HOME };
  return {
    text: t("Powered by {product}", { product: MINI_NAME }),
    href: new URL("/", productHost).href,
  };
}
