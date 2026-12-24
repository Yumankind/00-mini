/**
 * DOCUMENTS TO SIGN, DRAWN — the chat links' signing strip and sheet
 * (`overblast-site/public/chat/index.html`, "Signing (phase C)"), reached through the embed's visitor door.
 *
 *  · THE STRIP: "To sign", under the requests strip, one card per document this visitor's conversation
 *    was handed; a card is a BUTTON (the keyboard and a switch reach it) that opens the sheet.
 *  · THE SHEET: the document in an EMPTY-SANDBOX frame from a string (`srcdoc`, `sandbox=""`: no script,
 *    no form, no navigation, no origin); under it, the stage `signing.ts` decides — read, wait, agree,
 *    or sign by drawing, typing, or with their own tool (download, sign, upload).
 *
 * The server decides everything: the modes, whose turn, the consent sentence and the guidance come down
 * with the document, and a capture the round does not accept is refused whatever this draws. The panel
 * re-reads after every act and draws from the answer, never from a tick of its own.
 */
import { t } from "../../../src/i18n/i18n.js";
import type { VisitorSurface } from "../panel/panel.js";
import { ok, sentenceOf, type VisitorDoorClient } from "./door.js";
import { svg } from "./icons.js";
import {
  externalRefusal,
  reopenAfter,
  signChainIsExternal,
  signGuidanceRows,
  signModeFor,
  signModesOf,
  signStage,
  signingCta,
  signingDocs,
  signingStateLine,
  turnWords,
  type SignMode,
  type SigningDoc,
} from "./signing.js";

export interface SheetLike {
  body: HTMLElement;
  foot: HTMLElement;
  close(): void;
}

export interface SigningViewDeps {
  door: VisitorDoorClient;
  surface: VisitorSurface;
  openSheet(title: string, onClose?: () => void): SheetLike;
  locale?: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
};

/** The signing strip and sheet, mounted once. `refresh` re-reads the list (on open, and with the strip's poll). */
export function mountSigning(deps: SigningViewDeps): { refresh(): Promise<void> } {
  const { door, surface } = deps;
  const strip = el("div", { className: "mini-strip mv-signing" });
  strip.hidden = true;
  strip.setAttribute("role", "region");
  surface.strip.after(strip);
  let docs: SigningDoc[] = [];

  const refresh = async (): Promise<void> => {
    const answer = await door.signingList();
    if (!ok(answer)) return;
    docs = signingDocs(answer.body);
    draw();
  };

  const draw = (): void => {
    strip.hidden = !docs.length;
    strip.setAttribute("aria-label", t("To sign"));
    // A redraw keeps a keyboard visitor on the card they were on.
    const had = (surface.shadow.activeElement as HTMLElement | null)?.dataset?.doc ?? null;
    strip.replaceChildren(el("div", { className: "mv-bar" }, [el("span", { className: "mv-bar-label", textContent: t("To sign") })]));
    for (const d of docs) {
      const done = !!d.completedAt;
      const icon = el("span", { className: "mv-doc-icon", innerHTML: svg("file-text", 15) });
      const name = el("span", { className: "mv-doc-name", textContent: d.name || t("Document") });
      name.dir = "auto";
      const card = el("button", { type: "button", className: "mv-doc" }, [
        icon,
        el("span", { className: "mv-doc-text" }, [name, el("span", { className: "mv-doc-state", textContent: signingStateLine(d, deps.locale) })]),
        el("span", { className: done ? "mv-doc-cta done" : "mv-doc-cta", textContent: signingCta(d) }),
      ]);
      card.dataset.doc = d.documentId;
      card.setAttribute("aria-haspopup", "dialog");
      card.addEventListener("click", () => void open(d.documentId));
      strip.append(card);
      if (had === d.documentId) card.focus({ preventScroll: true });
    }
  };

  // ── the sheet ────────────────────────────────────────────────────────────────────────────────
  const open = async (documentId: string): Promise<void> => {
    const sheet = deps.openSheet(t("Document"), () => void refresh());
    sheet.foot.hidden = false;
    sheet.foot.classList.add("mv-sign-foot");
    sheet.body.classList.add("mv-sign-body");
    const frame = el("iframe", { className: "mv-sign-doc", title: t("Document") });
    // EMPTY SANDBOX: workspace-authored HTML, drawn as paper and nothing else.
    frame.setAttribute("sandbox", "");
    sheet.body.replaceChildren(frame);
    sheet.foot.replaceChildren(el("div", { className: "mv-sign-wait", textContent: t("Opening…") }));

    let d: SigningDoc | null = null;
    let mode: SignMode = "drawn";
    let typed = "";
    let adopted = false;
    let strokes = 0;
    let busy = false;
    let downloadedHash = "";
    let uploadName = "";
    let uploadBase64 = "";
    let pad: HTMLCanvasElement | null = null;

    const read = async (): Promise<void> => {
      const answer = await door.signingRead(documentId);
      if (!ok(answer)) {
        sheet.foot.replaceChildren(el("div", { className: "mv-err", textContent: sentenceOf(answer) }));
        return;
      }
      d = answer.body as unknown as SigningDoc;
      mode = signModesOf(d)[0]!;
      const head = surface.sheet.querySelector(".mv-sheet-head b");
      if (head) head.textContent = d.name || t("Document");
      frame.title = d.name || t("Document");
      frame.srcdoc = d.html ?? "";
      foot();
    };

    const say = (className: string, text: string): HTMLElement => el("div", { className, textContent: text });

    const guidance = (): HTMLElement | null => {
      if (!d?.guidance) return null;
      const list = el("ul");
      for (const row of signGuidanceRows(d)) list.append(el("li", {}, [el("strong", { textContent: row.tier }), ` · ${row.guidance}`]));
      return el("details", { className: "mv-sign-guidance" }, [
        el("summary", { textContent: t("What signing here means") }),
        list,
        el("p", { textContent: d.guidance.boundary ?? "" }),
        el("p", { className: "mv-note", textContent: d.guidance.note ?? "" }),
      ]);
    };

    const button = (text: string, primary: boolean, onClick: () => void, disabled = false): HTMLButtonElement => {
      const b = el("button", { type: "button", className: primary ? "mv-btn mv-primary" : "mv-btn", textContent: text, disabled });
      b.addEventListener("click", onClick);
      return b;
    };

    /** Everything below the document, for the stage `signStage` names. */
    const foot = (error?: string): void => {
      if (!d) return;
      const parts: HTMLElement[] = [];
      const err = error ? say("mv-err", error) : null;
      const stage = signStage(d);
      const who = turnWords(d, deps.locale);
      if (stage === "complete") parts.push(say("mv-sign-wait done", t("Everyone signed")));
      else if (stage === "read_only") parts.push(say("mv-sign-wait", t("This copy is yours to read.")));
      else if (stage === "signed_waiting") parts.push(say("mv-sign-wait", who ? t("You signed this. Waiting for {who}.", { who }) : t("You signed this.")));
      else if (stage === "waiting") parts.push(say("mv-sign-wait", who ? t("Waiting for {who} to sign first", { who }) : t("Waiting")));
      else {
        const as = el("div", { className: "mv-note" }, [t("Signing as {name}.", { name: d.signerName ?? "" })]);
        parts.push(as);
        if (stage === "consent") {
          // CONSENT FIRST, AND NOTHING ELSE UNTIL IT IS GIVEN: a separate act, with its own answer.
          const box = el("input", { type: "checkbox" });
          const go = button(busy ? t("One moment…") : t("Continue"), true, () => void consent(), true);
          box.addEventListener("change", () => (go.disabled = !box.checked || busy));
          parts.push(el("label", { className: "mv-check mv-sign-adopt" }, [box, `${d.consentStatement ?? t("I agree to sign this document electronically")}.`]));
          const g = guidance();
          if (g) parts.push(g);
          if (err) parts.push(err);
          parts.push(el("div", { className: "mv-sign-acts" }, [go]));
          sheet.foot.replaceChildren(...parts);
          return;
        }
        mode = signModeFor(d, mode);
        const modes = signModesOf(d);
        if (signChainIsExternal(d)) {
          parts.push(say("mv-note", t("An earlier party signed with their own tool: download, sign and upload to continue. This page can no longer sign it, because re-rendering it would remove their signature.")));
        }
        if (modes.length > 1) {
          const words: Record<SignMode, string> = { drawn: t("Draw"), typed: t("Type"), external: t("Sign elsewhere") };
          const tabs = el("div", { className: "mv-sign-tabs" });
          tabs.setAttribute("role", "group");
          for (const m of modes) {
            const b = button(words[m], false, () => {
              mode = m;
              foot();
            });
            b.setAttribute("aria-pressed", String(m === mode));
            tabs.append(b);
          }
          parts.push(tabs);
        }
        if (mode === "drawn") {
          pad = el("canvas", { className: "mv-sign-pad" });
          pad.setAttribute("role", "img");
          pad.setAttribute("aria-label", t("Signature pad"));
          const hint = el("div", { className: "mv-sign-hint", textContent: t("Sign here") });
          hint.hidden = strokes > 0;
          parts.push(el("div", { className: "mv-sign-padwrap" }, [pad, hint]));
          queueMicrotask(() => wirePad(pad!, hint));
        } else if (mode === "typed") {
          const input = el("input", { type: "text", maxLength: 120, value: typed, placeholder: t("Type your name"), autocomplete: "off" });
          input.addEventListener("input", () => (typed = input.value));
          const adopt = el("input", { type: "checkbox", checked: adopted });
          adopt.addEventListener("change", () => (adopted = adopt.checked));
          parts.push(el("label", { className: "mv-field" }, [input]), el("label", { className: "mv-check mv-sign-adopt" }, [adopt, t("I adopt this as my signature.")]));
        } else {
          const steps = el("ol", { className: "mv-sign-steps" }, [
            el("li", { textContent: t("Download this document.") }),
            el("li", { textContent: t("Sign it in your own tool.") }),
            el("li", { textContent: t("Upload the signed PDF here.") }),
          ]);
          const dl = button(downloadedHash ? t("Downloaded. Download again") : t("Download the document"), false, () => void download());
          const file = el("input", { type: "file", accept: "application/pdf", disabled: !downloadedHash });
          file.addEventListener("change", () => void pick(file));
          const up = el("label", { className: "mv-field" }, [el("span", { textContent: uploadName || t("Choose the signed PDF") }), file]);
          parts.push(steps, dl, up);
        }
        const g = guidance();
        if (g) parts.push(g);
        if (err) parts.push(err);
        parts.push(
          el("div", { className: "mv-sign-acts" }, [
            button(mode === "drawn" ? t("Clear") : t("Cancel"), false, () => {
              if (mode === "drawn") strokes = 0;
              else if (mode === "typed") (typed = ""), (adopted = false);
              else (uploadName = ""), (uploadBase64 = "");
              foot();
            }),
            button(busy ? t("Signing…") : mode === "external" ? t("Upload signed PDF") : t("Sign"), true, () => void submit(), busy),
          ]),
        );
      }
      if (err && stage !== "sign") parts.push(err);
      sheet.foot.replaceChildren(...parts);
    };

    /** The pad, backed at the device's pixel ratio so a signature is not a blurry rectangle on a phone. */
    const wirePad = (canvas: HTMLCanvasElement, hint: HTMLElement): void => {
      const ratio = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * ratio));
      canvas.height = Math.max(1, Math.round(rect.height * ratio));
      const cx = canvas.getContext("2d");
      if (!cx) return;
      cx.scale(ratio, ratio);
      cx.lineWidth = 2.2;
      cx.lineCap = "round";
      cx.lineJoin = "round";
      // The pad is paper in both themes; its ink is paper ink.
      cx.strokeStyle = "#111111";
      let drawing = false;
      const at = (e: PointerEvent): { x: number; y: number } => {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      canvas.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        drawing = true;
        strokes++;
        hint.hidden = true;
        const p = at(e);
        cx.beginPath();
        cx.moveTo(p.x, p.y);
      });
      canvas.addEventListener("pointermove", (e) => {
        if (!drawing) return;
        e.preventDefault();
        const p = at(e);
        cx.lineTo(p.x, p.y);
        cx.stroke();
      });
      for (const end of ["pointerup", "pointerleave", "pointercancel"]) canvas.addEventListener(end, () => (drawing = false));
    };

    const consent = async (): Promise<void> => {
      if (!d || busy) return;
      busy = true;
      foot();
      const answer = await door.signingConsent(d.documentId);
      busy = false;
      if (!ok(answer)) return foot(sentenceOf(answer));
      d = { ...d, ...(answer.body as Partial<SigningDoc>) };
      foot();
    };

    const download = async (): Promise<void> => {
      if (!d || busy) return;
      busy = true;
      const got = await door.signingArtifact(d.documentId);
      busy = false;
      if (!got.ok) return foot(sentenceOf(got.answer));
      // The hash of THIS copy, as the server recorded it against this visitor. The upload names it back.
      downloadedHash = got.hash;
      const url = URL.createObjectURL(got.blob);
      const a = el("a", { href: url, download: `${(d.name || "document").replace(/[^\w.-]+/g, "-")}.pdf` });
      surface.sheet.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      foot();
    };

    /** Read the chosen PDF, refused here for size and type first so a phone does not upload twenty megabytes. */
    const pick = async (input: HTMLInputElement): Promise<void> => {
      const file = input.files?.[0];
      uploadName = "";
      uploadBase64 = "";
      if (!file) return foot();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const refusal = externalRefusal({ size: file.size, head: String.fromCharCode(...bytes.subarray(0, 5)) }, d?.externalMaxBytes);
        if (refusal) return foot(refusal);
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        uploadBase64 = btoa(bin);
        uploadName = file.name;
        foot();
      } catch {
        foot(t("That file could not be read. Try choosing it again."));
      }
    };

    const submit = async (): Promise<void> => {
      if (!d || busy) return;
      const id = d.documentId;
      let answer;
      if (mode === "drawn") {
        if (!strokes || !pad) return foot(t("Draw your signature first."));
        busy = true;
        foot();
        answer = await door.signingSign(id, { docHash: d.docHash, imageDataUrl: pad.toDataURL("image/png") });
      } else if (mode === "typed") {
        if (!typed.trim()) return foot(t("Type the name you are signing with."));
        if (!adopted) return foot(t("Tick the box to adopt this as your signature."));
        busy = true;
        foot();
        answer = await door.signingSign(id, { docHash: d.docHash, typedName: typed.trim(), adopt: true });
      } else {
        if (!downloadedHash) return foot(t("Download the document first, then upload the signed copy."));
        if (!uploadBase64) return foot(t("Choose the signed PDF to upload."));
        busy = true;
        foot();
        answer = await door.signingExternal(id, { downloadedHash, pdfBase64: uploadBase64 });
      }
      busy = false;
      if (!ok(answer)) {
        foot(sentenceOf(answer));
        // The paper moved under them: re-opening is the fix.
        if (reopenAfter(answer.body.code)) setTimeout(() => void read(), 1200);
        return;
      }
      d = { ...d, ...(answer.body as Partial<SigningDoc>) };
      strokes = 0;
      uploadName = "";
      uploadBase64 = "";
      foot();
      void refresh();
    };

    await read();
  };

  return { refresh };
}
