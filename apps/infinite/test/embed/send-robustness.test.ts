/**
 *   · the rule (`panel/send-state.ts`): a 429 is "not sent" with a countdown from its Retry-After; a failed
 *     turn while offline is "not sent: offline"; a request that never arrived is "not sent" with Retry; a
 *     spent cap or a model's own error is NOT a send failure and keeps its sentence;
 *   · the brain door says a thrown fetch as `network` and carries a 429's wait (header or body);
 *   · the loader keeps the workspace brain on a 429 or a network failure and hands the panel the fact;
 *   · the panel keeps the words (and the picture), marks them, offers Retry, resends offline lines when the
 *     browser is back, and keeps Send off while the countdown runs.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { notSentLine, turnFailure, waitLine, waitSeconds } from "../../embed/src/panel/send-state.js";
import { signingFetch } from "../../embed/src/overblast/provider.js";
import type { WorkspaceDoor, WorkspaceRefusal } from "../../embed/src/overblast/wire.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");

describe("why a turn did not go", () => {
  const T = 1_000;
  it("reads a 429 heard during the turn as a countdown, whatever the run did", () => {
    expect(turnFailure({ online: true, failed: false, refusal: { code: "rate_limited", retryAfter: 12, at: T + 5 }, startedAt: T })).toEqual({ kind: "rate", wait: 12 });
    expect(turnFailure({ online: true, failed: true, refusal: { code: "rate_limited", at: T }, startedAt: T })).toEqual({ kind: "rate", wait: 30 });
  });

  it("ignores a refusal heard before the turn began", () => {
    expect(turnFailure({ online: true, failed: false, refusal: { code: "rate_limited", retryAfter: 9, at: T - 1 }, startedAt: T })).toBeNull();
  });

  it("says offline before anything else once a turn failed with no network", () => {
    expect(turnFailure({ online: false, failed: true, refusal: null, startedAt: T })).toEqual({ kind: "offline", wait: 0 });
    expect(turnFailure({ online: false, failed: true, refusal: { code: "network", at: T }, startedAt: T })).toEqual({ kind: "offline", wait: 0 });
  });

  it("keeps a request that never arrived, and leaves every other failure to its own sentence", () => {
    expect(turnFailure({ online: true, failed: true, refusal: { code: "network", at: T + 1 }, startedAt: T })).toEqual({ kind: "network", wait: 0 });
    expect(turnFailure({ online: true, failed: true, refusal: { code: "credits_exhausted", at: T + 1 }, startedAt: T })).toBeNull();
    expect(turnFailure({ online: true, failed: true, refusal: null, startedAt: T })).toBeNull();
    expect(turnFailure({ online: true, failed: false, refusal: null, startedAt: T })).toBeNull();
  });

  it("clamps the wait and says each state in its own words", () => {
    expect(waitSeconds("45")).toBe(45);
    expect(waitSeconds(9999)).toBe(300);
    expect(waitSeconds(undefined)).toBe(30);
    expect(waitSeconds(-3)).toBe(30);
    expect(notSentLine("offline")).toBe("Not sent: you are offline");
    expect(notSentLine("rate")).toBe("Not sent: too many messages at once");
    expect(notSentLine("network")).toBe("Not sent");
    expect(waitLine(7)).toBe("Too many messages at once. You can send again in 7 s.");
  });
});

describe("the brain door says what happened", () => {
  const door = (fetchImpl: typeof fetch): WorkspaceDoor => ({ base: "https://r.test/infinite", appId: "iaa_1", fetchImpl, sign: async () => ({ "X-Infinite-Signature": "s" }) });

  it("hears a thrown fetch as `network`, and still throws", async () => {
    const heard: WorkspaceRefusal[] = [];
    const f = signingFetch({ door: door((async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch), brainReady: () => true, onRefusal: (r) => heard.push(r) });
    await expect(f("https://r.test/infinite/apps/iaa_1/overblast/v1/chat/completions", { method: "POST", body: "{}" })).rejects.toThrow("Failed to fetch");
    expect(heard).toEqual([expect.objectContaining({ door: "brain", code: "network" })]);
  });

  it("carries a 429's wait, from the body or the Retry-After header", async () => {
    const heard: WorkspaceRefusal[] = [];
    const answer = (body: unknown, headers: Record<string, string>) => async () => new Response(JSON.stringify(body), { status: 429, headers });
    await signingFetch({ door: door(answer({ code: "rate_limited", retryAfter: 17 }, {}) as unknown as typeof fetch), brainReady: () => true, onRefusal: (r) => heard.push(r) })("https://r.test/x", { method: "POST", body: "{}" });
    await signingFetch({ door: door(answer({ code: "rate_limited" }, { "Retry-After": "40" }) as unknown as typeof fetch), brainReady: () => true, onRefusal: (r) => heard.push(r) })("https://r.test/x", { method: "POST", body: "{}" });
    expect(heard.map((r) => [r.code, r.retryAfter])).toEqual([
      ["rate_limited", 17],
      ["rate_limited", 40],
    ]);
  });
});

describe("the loader and the panel (source pins)", () => {
  const loader = read("loader.ts");
  const panel = read("panel/panel.ts");

  it("keeps the workspace brain on a 429 or a network failure and hands the panel the fact", () => {
    const refused = loader.slice(loader.indexOf("const workspaceRefused"), loader.indexOf("const openWorkspace = async"));
    expect(refused).toContain('if (refusal.code === "rate_limited" || refusal.code === "network") {');
    expect(refused.indexOf("heardRefusal = {")).toBeLessThan(refused.indexOf("panel?.useBrain(fallbackBrain()"));
    expect(loader).toContain("lastRefusal: () => heardRefusal,");
  });

  it("asks nothing of a network brain while offline, and keeps the line as not sent", () => {
    expect(panel).toContain('if (!ready.ready && ready.reason === "offline") return { kind: "offline", wait: 0 };');
    expect(panel).toContain("if (failed && !left) keepUnsent(mine, question, pic, failed);"); // a load-cut turn is not unsent (page-open.test.ts)
    // The waiting bubble goes: nobody answered, so nothing is drawn as an answer.
    expect(panel.match(/bubble\.remove\(\);\n\s+return failure;/g)).toHaveLength(2);
  });

  it("marks the line, says why, and offers Retry with the same words and picture", () => {
    const keep = panel.slice(panel.indexOf("const keepUnsent"), panel.indexOf("const ask = async"));
    expect(keep).toContain("row.dataset.unsent = f.kind;");
    expect(keep).toContain('t("Retry")');
    expect(keep).toContain("notSentLine(f.kind)");
    expect(keep).toContain("picture = entry.pic;");
    expect(keep).toContain("await ask(entry.q, null, true);");
    // Out of the remembered transcript: a parked panel must not redraw an unsent line as said.
    expect(keep).toContain("transcript.splice(at, 1);");
  });

  it("shows the offline bar, and sends what could not go when the browser is back, oldest first", () => {
    expect(panel).toContain('window.addEventListener("offline", () => showOffline(true));');
    const online = panel.slice(panel.indexOf('window.addEventListener("online"'), panel.indexOf("const ask = async"));
    expect(online).toContain("showOffline(false);");
    expect(online).toContain('for (const entry of unsent.filter((u) => u.kind !== "rate")) await resend(entry);');
    expect(panel).toContain('t("You’re offline. We’ll send when you’re back.")');
  });

  it("counts a 429 down above the composer, with Send and Retry off until it ends", () => {
    const tick = panel.slice(panel.indexOf("const tickWait"), panel.indexOf("const keepUnsent"));
    expect(tick).toContain("sendBtn.disabled = left > 0;");
    expect(tick).toContain('for (const u of unsent) u.line.querySelector("button")!.disabled = left > 0;');
    expect(tick).toContain("waitHint.textContent = waitLine(left);");
    expect(panel).toContain("if (busy || Date.now() < waitUntil || (!question.trim() && !pic)) return;");
    expect(panel).toContain("if (busy || Date.now() < waitUntil || !unsent.includes(entry)) return;");
  });

  it("does not report a retried question twice to the team's record", () => {
    expect(panel).toContain("const repeat = retry && lastQuestion === question;");
    expect(panel).toContain('if (!repeat) deps.onChat?.("visitor", question, pic ? [pic] : undefined);');
  });
});

describe("a refusal falls back to the site search, never to the brain that refused (2026-09-27)", () => {
  const loader = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
  it("keeps the workspace brain apart from a brain the visitor loaded", () => {
    expect(loader).toContain("localBrain = workspaceBrain = brain;");
    expect(loader).toContain("const fallbackBrain = (): Brain | null => (localBrain === workspaceBrain ? null : localBrain);");
    expect(loader).toContain("panel?.useBrain(fallbackBrain(), said ? undefined : refusal.sentence);");
  });
  it("puts the question that hit the refusal to what answers now, and draws no 'did not go through' for it", () => {
    expect(panel).toContain("if (brain !== active) {\n        bubble.remove();\n        return null;\n      }");
    expect(panel).toContain("else if (brain !== used) {\n          if (brain) await answerWithBrain(question, brain);\n          else if (question.trim()) await answerWithoutBrain(question);");
  });
});
