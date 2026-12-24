/**
 * THE OWNER PANEL'S WORKSPACE SECTION, READ AS SOURCE.
 *
 * A source test and not a render, deliberately: what is being pinned here is that a TEXT BOX IS GONE.
 * Rendering proves what a component draws in one state; reading the file proves that the field which
 * used to write an unconsented `overblastCid` cannot come back unnoticed — a re-render in some other
 * state, a `v-if` nobody took, a copy pasted back from an older branch. The deployed worker answers
 * `409 link_needs_workspace` to anything that field could have sent, so its return would be a control
 * whose only possible outcome is a refusal.
 *
 * The three states it must draw instead are the three the worker exposes: no link, an offer pending
 * with the workspace's name, and a link that is active.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../src/components/OwnerPanel.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"));

describe("the owner panel's workspace section", () => {
  it("has no workspace id field, and nothing that writes one", () => {
    expect(template).not.toContain("Overblast workspace id");
    expect(template).not.toContain("overblastCid");
    expect(source).not.toContain('const overblastCid');
    // The purse keeps its one field; `saveLink` now takes that one argument and no second.
    expect(template).toContain("saveLink(stAppId)");
    expect(template).not.toContain("saveLink(stAppId, ");
  });

  it("draws the three states the worker exposes, and the offer that has run out", () => {
    expect(template).toContain('t("No workspace linked.")');
    expect(template).toContain("link.state === 'offered'");
    expect(template).toContain("link.state === 'linked'");
    expect(template).toContain("link.state === 'expired'");
  });

  it("puts Accept, Decline and Unlink on the states they belong to", () => {
    expect(template).toContain("acceptWorkspaceOffer()");
    expect(template).toContain("withdrawWorkspaceLink()");
    expect(template).toContain('t("Accept")');
    expect(template).toContain('t("Decline")');
    expect(template).toContain('t("Unlink")');
  });

  it("shows the workspace's name and the minutes an offer has left", () => {
    // The name is the defence against an offer from a stranger's workspace; the countdown is why a
    // person knows to hurry or to ask for another one.
    expect(template).toContain("linkName");
    expect(template).toContain('"{n} minute left to accept"');
    expect(template).toContain('"{n} minutes left to accept"');
  });

  it("never writes the console's address into a component", () => {
    // "whose URL comes from the app's config and is never a literal in a component": the button reads
    // `workspaceOfferUrl`, which is built in `registry/overblast-link.ts` from a constant and an env var.
    expect(source).not.toContain("console.overblast");
    expect(source).not.toContain("https://");
    expect(template).toContain("workspaceOfferUrl");
    expect(template).toContain('t("Connect an Overblast workspace")');
  });

  it("asks the worker what is offered when the panel opens", () => {
    expect(source).toContain("refreshWorkspaceLink()");
  });
});
