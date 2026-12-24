/**
 * THE HUMAN CHECK'S FRAME, `/human/` on the embed's own origin.
 *
 * The page runs Turnstile with the site key in `?k=` (only in Turnstile's shape), posts the token or an
 * error to its parent and nothing else, and is served by the site Worker with none of the shell's
 * isolation headers (the embedder policy would block Turnstile's own frame) — and the service worker
 * never answers it with the shell or keeps it as one.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HUMAN_PATH, humanCheckHeaders, humanCheckPage } from "../../infinite-site/src/human-check.js";

describe("/human/", () => {
  it("loads Turnstile explicitly, accepts only a key in its shape, and posts the token or an error to the parent", () => {
    const page = humanCheckPage();
    expect(HUMAN_PATH).toBe("/human/");
    expect(page).toContain('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ready&render=explicit" async defer></script>');
    expect(page).toContain("if(!/^[A-Za-z0-9_-]{4,100}$/.test(k)){send({type:\"00mini.human.error\"});return}");
    expect(page).toContain('callback:function(t){send({type:"00mini.human",token:t})}');
    // No other script, and nothing stored.
    expect(page.match(/<script/g)).toHaveLength(2);
    expect(page).not.toMatch(/localStorage|document\.cookie|indexedDB/);
  });

  it("is framable and never isolated", () => {
    const h = humanCheckHeaders();
    expect(h["cross-origin-embedder-policy"]).toBeUndefined();
    expect(h["cross-origin-opener-policy"]).toBeUndefined();
    expect(h["x-frame-options"]).toBeUndefined();
    expect(h["cross-origin-resource-policy"]).toBe("cross-origin");
  });

  it("is answered before the asset layer, and the service worker leaves it alone", () => {
    const index = readFileSync(new URL("../../infinite-site/src/index.ts", import.meta.url), "utf8");
    const route = index.indexOf("if (url.pathname === HUMAN_PATH");
    expect(route).toBeGreaterThan(0);
    expect(route).toBeLessThan(index.indexOf("const asset = await env.ASSETS.fetch(request);"));
    const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
    expect(sw.indexOf('if (url.pathname === "/human/") return;')).toBeLessThan(sw.indexOf("if (isShellNavigation(request)) {"));
  });
});
