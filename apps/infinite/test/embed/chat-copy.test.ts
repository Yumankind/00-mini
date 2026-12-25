/**
 * CODE AND LINKS IN AN ANSWER (`embed/src/chat/copy.ts`, 2026-12-25): the Copy button was drawn and did nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { copyButtons, siteLinks } from "../../embed/src/chat/copy.js";
import { CHAT_CSS } from "../../embed/src/chat/css.js";
import { renderMarkdownPlain } from "../../src/lib/markdown-lite.js";

(globalThis as { MutationObserver?: unknown }).MutationObserver ??= class { observe(): void {} };

function transcript() {
  const listeners: Array<(e: unknown) => void> = [];
  const button = { dataset: {} as Record<string, string>, textContent: "Copy", closest: (s: string) => (s === ".md-copy" ? button : { querySelector: () => ({ textContent: "npm i overblast\n" }) }) };
  const body = { addEventListener: (_: string, l: (e: unknown) => void) => listeners.push(l), querySelectorAll: () => (button.dataset.named === undefined ? [button] : []) };
  return { body: body as unknown as HTMLElement, button, press: (e: unknown) => listeners.forEach((l) => l(e)) };
}

describe("the Copy button", () => {
  it("the renderer writes the pieces this module and its styles answer to", () => {
    const html = renderMarkdownPlain("```bash\nnpm i overblast\n```");
    for (const name of ["md-code", "md-code-head", "md-lang", "md-copy"]) {
      expect(html).toContain(name);
      expect(CHAT_CSS).toContain(`.${name}`);
    }
  });

  it("copies the block, says so in the panel's language, and goes back", async () => {
    const { body, button, press } = transcript();
    const wrote: string[] = [];
    let later = (): void => {};
    const win = { navigator: { clipboard: { writeText: async (s: string) => void wrote.push(s) } }, setTimeout: (f: () => void) => { later = f; } };
    copyButtons(body, win as unknown as Window, () => "Copiar");
    expect(button.textContent).toBe("Copiar");
    press({ target: button });
    await new Promise((r) => setTimeout(r, 0));
    expect(wrote).toEqual(["npm i overblast"]);
    expect(button.textContent).toBe("Copied");
    later();
    expect(button.textContent).toBe("Copiar");
  });

  it("is mounted with the chat", () => {
    const mount = readFileSync(new URL("../../embed/src/chat/mount.ts", import.meta.url), "utf8");
    expect(mount).toContain("copyButtons(host.body, win");
    expect(mount).toContain("siteLinks(host.body, win");
  });
});

describe("a link in an answer", () => {
  const press = (href: string, phone = false, more: Record<string, unknown> = {}) => {
    const { body, press: click } = transcript();
    const opened: string[] = [];
    siteLinks(body, { location: { origin: "https://shop.example" } } as unknown as Window, (h) => opened.push(h), () => phone);
    let kept = true;
    click({ button: 0, target: { closest: () => ({ origin: new URL(href).origin, href }) }, preventDefault: () => { kept = false; }, ...more });
    return { opened, browsers: kept };
  };
  it("to this site opens in this tab, with the conversation", () => {
    expect(press("https://shop.example/pricing")).toEqual({ opened: ["https://shop.example/pricing"], browsers: false });
  });
  it("to another site, on a phone, or with a key held is the browser's own", () => {
    expect(press("https://other.example/")).toEqual({ opened: [], browsers: true });
    expect(press("https://shop.example/pricing", true).browsers).toBe(true);
    expect(press("https://shop.example/pricing", false, { metaKey: true }).browsers).toBe(true);
  });
});

describe("what a visitor reads", () => {
  it("has no long dash in the chat's own lines, in any language", () => {
    const keys = ["The owner is away. Leave your details and they will get back to you", 'It is on this page: "{name}". I have outlined it.', "Thanks. The team will see your note."];
    const dir = new URL("../../public/i18n/", import.meta.url);
    const codes = JSON.parse(readFileSync(new URL("keys.json", dir), "utf8")) as string[];
    for (const key of keys) expect(codes).toContain(key);
    for (const code of ["pt", "pt-BR", "es", "fr", "de", "ja", "zh-CN", "zh-TW", "ar", "hi", "ru"]) {
      const words = JSON.parse(readFileSync(new URL(`${code}.json`, dir), "utf8")) as Record<string, string>;
      for (const key of keys) {
        expect(words[key], `${code}: ${key}`).toBeTruthy();
        expect(words[key]).not.toMatch(/[—–]/);
      }
    }
  });
});
