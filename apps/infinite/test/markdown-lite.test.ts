import { describe, expect, it } from "vitest";
import {
  blocksOf,
  escapeHtml,
  imageSrc,
  listItems,
  renderInline,
  renderMarkdown,
  renderMarkdownPlain,
  safeHref,
  TOOL_ARG_MAX,
  toolArgText,
  toolCallSpans,
} from "../src/lib/markdown-lite.js";
import { highlight, normalizeLang } from "../src/lib/highlight.js";

/**
 * The renderer the thread reads answers through. The safety half is pinned in `power-panes.test.ts`
 * (it was written with the renderer and stays with the panes it was written for); this file is the
 * constructs the 2026-09-11 redesign added, and the rule that every one of them escapes first.
 */

describe("markdown-lite: the constructs an answer contains", () => {
  it("nests a list by its indentation", () => {
    const html = renderMarkdown("- one\n  - deep\n  - deeper\n- two\n");
    expect(html).toBe("<ul><li>one<ul><li>deep</li><li>deeper</li></ul></li><li>two</li></ul>");
  });

  it("reads an ordered list nested inside an unordered one", () => {
    const items = listItems(["- steps", "  1. first", "  2. second"]);
    expect(items).toHaveLength(1);
    expect(items[0]!.children.map((c) => c.ordered)).toEqual([true, true]);
    expect(renderMarkdown("- steps\n  1. first\n")).toContain("<ol>");
  });

  it("joins a continuation line onto the item above it", () => {
    const html = renderMarkdown("- one line\n  and its wrap\n");
    expect(html).toBe("<ul><li>one line and its wrap</li></ul>");
  });

  it("renders a task list with disabled boxes and a done class", () => {
    const html = renderMarkdown("- [x] done\n- [ ] not yet\n");
    expect(html).toContain('<ul class="md-tasks">');
    expect(html).toContain('<li class="md-task is-done"><input type="checkbox" disabled checked />');
    expect(html).toContain('<li class="md-task"><input type="checkbox" disabled />');
  });

  it("keeps a table's alignment row", () => {
    const html = renderMarkdown("| a | b |\n| :-- | --: |\n| 1 | 2 |\n");
    expect(html).toContain('<th style="text-align:left">a</th>');
    expect(html).toContain('<th style="text-align:right">b</th>');
    expect(html).toContain('<td style="text-align:right">2</td>');
  });

  it("renders blocks inside a quote, not one flat line", () => {
    const html = renderMarkdown("> a note\n> - with a list\n");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<ul><li>with a list</li></ul>");
  });

  it("draws a rule for each of the three spellings", () => {
    for (const rule of ["---", "***", "___"]) expect(renderMarkdown(rule)).toBe("<hr />");
  });

  it("opens links in a new tab and never trusts their scheme", () => {
    expect(renderMarkdown("[x](https://a.example)")).toContain('target="_blank" rel="noopener noreferrer"');
    expect(renderMarkdown("[x](javascript:alert(1))")).toContain('href="#"');
    expect(safeHref("mailto:a@b.c")).toBe("mailto:a@b.c");
  });

  it("links a bare URL without swallowing one it has already linked", () => {
    const once = renderMarkdown("see https://a.example/x for more");
    expect(once.match(/<a /g)).toHaveLength(1);
    const twice = renderMarkdown("[label](https://a.example/x)");
    expect(twice.match(/<a /g)).toHaveLength(1);
  });

  it("splits a web picture from a workspace path", () => {
    expect(imageSrc("https://a.example/x.png")).toEqual({ src: "https://a.example/x.png", path: null });
    expect(imageSrc("./shot.png")).toEqual({ src: null, path: "shot.png" });
    expect(imageSrc("workspace/p/logo.svg")).toEqual({ src: null, path: "workspace/p/logo.svg" });
    // Anything with another scheme is neither: no `src`, and nothing for the filesystem to look up.
    expect(imageSrc("javascript:alert(1)")).toEqual({ src: null, path: null });
  });

  it("emits a workspace picture with no src at all, so nothing is requested", () => {
    const html = renderMarkdown("![a shot](workspace/shot.png)");
    expect(html).toContain('<img data-md-src="workspace/shot.png" alt="a shot" loading="lazy" />');
    expect(html).not.toMatch(/\ssrc=/);
  });

  it("gives a fenced block its language, a copy button and coloured source", () => {
    const html = renderMarkdown("```ts\nconst x: string = \"hi\";\n```");
    expect(html).toContain('<div class="md-code" data-lang="ts">');
    expect(html).toContain('<button type="button" class="md-copy">Copy</button>');
    expect(html).toContain('<span class="tok-k">const</span>');
    expect(html).toContain('<span class="tok-s">&quot;hi&quot;</span>');
  });

  it("labels an unlabelled fence without inventing a language", () => {
    const html = renderMarkdown("```\nplain\n```");
    expect(html).toContain('<div class="md-code">');
    expect(html).toContain(">code</span>");
    expect(html).not.toContain("tok-");
  });

  it("still escapes before anything else, in every new construct", () => {
    expect(renderMarkdown("- <img src=x onerror=alert(1)>")).toContain("&lt;img");
    expect(renderMarkdown("| <b>a</b> |\n| --- |\n| x |")).toContain("&lt;b&gt;");
    expect(renderMarkdown("> <script>x</script>")).not.toContain("<script>");
    expect(renderMarkdown("```\n</code></pre><script>x</script>\n```")).not.toContain("<script>");
    expect(escapeHtml("a&b'c")).toBe("a&amp;b&#39;c");
  });

  it("keeps code spans out of the emphasis rules", () => {
    expect(renderInline(escapeHtml("`**not bold**` and **bold**"))).toBe(
      "<code>**not bold**</code> and <strong>bold</strong>",
    );
  });

  it("groups the blocks the way the renderer then walks them", () => {
    const kinds = blocksOf("# h\n\npara\n\n- a\n\n> q\n\n---\n\n1. x\n\n| a |\n| --- |\n| 1 |\n").map((b) => b.kind);
    expect(kinds).toEqual(["h", "p", "ul", "quote", "hr", "ol", "table"]);
  });
});

describe("the fenced block's highlighter", () => {
  it("folds a language's aliases into one", () => {
    expect(normalizeLang("Bash")).toBe("sh");
    expect(normalizeLang("TypeScript")).toBe("ts");
    expect(normalizeLang("brainfuck")).toBe("");
  });

  it("colours keywords, strings, comments and numbers in js", () => {
    const html = highlight('const n = 42; // why\nlet s = "x";', "js");
    expect(html).toContain('<span class="tok-k">const</span>');
    expect(html).toContain('<span class="tok-n">42</span>');
    expect(html).toContain('<span class="tok-c">// why</span>');
    expect(html).toContain('<span class="tok-s">&quot;x&quot;</span>');
  });

  it("reads a shell comment with # and a python keyword", () => {
    expect(highlight("# a note\nls -l", "bash")).toContain('<span class="tok-c"># a note</span>');
    expect(highlight("def f():\n    return 1", "python")).toContain('<span class="tok-k">def</span>');
  });

  it("marks json's three literals and nothing else", () => {
    const html = highlight('{"on": true, "n": 3}', "json");
    expect(html).toContain('<span class="tok-k">true</span>');
    expect(html).toContain('<span class="tok-s">&quot;on&quot;</span>');
  });

  it("treats an html tag as the keyword and its attribute value as a string", () => {
    const html = highlight('<a href="x">hi</a><!-- c -->', "html");
    expect(html).toContain('<span class="tok-k">&lt;a href=</span>');
    expect(html).toContain('<span class="tok-s">&quot;x&quot;</span>');
    expect(html).toContain('<span class="tok-c">&lt;!-- c --&gt;</span>');
  });

  it("marks a css property and a markdown heading", () => {
    expect(highlight("a { color: red; }", "css")).toContain('<span class="tok-k">color</span>');
    expect(highlight("# title\n> quote\nsome `code`", "md")).toContain('<span class="tok-k"># title</span>');
    expect(highlight("# title\n> quote\nsome `code`", "md")).toContain('<span class="tok-s">`code`</span>');
  });

  it("escapes everything it emits, including inside a string", () => {
    const html = highlight('const a = "</span><img onerror=x>";', "js");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("does not let one stray quote paint the rest of the block", () => {
    const html = highlight("it's fine\nconst a = 1;", "js");
    expect(html).toContain('<span class="tok-k">const</span>');
  });
});

/**
 * The highlighter is a PARAMETER now (2026-09-11), and the reason is the embed: `e.js` is one script
 * on a stranger's website with a 60 KB budget, and `lib/highlight.ts` is 9 KB of tokeniser for
 * something a site guide's answers about a returns policy never contain. The app's own callers are
 * untouched — `renderMarkdown` still colours — and the embed calls the plain one, which is what lets
 * the bundler drop the tokeniser as dead code (test/embed/bundle-budget.test.ts).
 */
describe("who colours a fenced block", () => {
  const fence = "```js\nconst a = 1;\n```";

  it("colours by default, so every existing caller renders exactly as it did", () => {
    expect(renderMarkdown(fence)).toContain('<span class="tok-k">const</span>');
  });

  it("takes one the caller hands in", () => {
    const html = renderMarkdown(fence, { highlight: (code, lang) => `[${lang}]${escapeHtml(code)}` });
    expect(html).toContain("[js]const a = 1;");
    expect(html).not.toContain("tok-k");
  });

  it("escapes and nothing else when there is none — the embed's path", () => {
    const html = renderMarkdownPlain(fence);
    expect(html).toContain('<div class="md-code" data-lang="js">');
    expect(html).toContain("<code>const a = 1;</code>");
    expect(html).not.toContain("tok-k");
  });

  it("still escapes every character of a plain block, markup included", () => {
    const html = renderMarkdownPlain("```\n</code></pre><script>x</script>\n```");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders everything else identically, nested blocks included", () => {
    const source = "> a note\n> - with a list\n\n| a | b |\n| :-- | --: |\n| 1 | 2 |\n";
    expect(renderMarkdownPlain(source)).toBe(renderMarkdown(source));
  });
});

/**
 * TOOL CALLS, MADE TO LOOK LIKE TOOL CALLS (2026-09-11).
 *
 */
describe("tool calls become chips, not prose", () => {
  const bare = '{"tool_call":{"name": "page_highlight", "arguments": {"target": "section#vault"}}}';

  it("finds a call in all four shapes", () => {
    expect(toolCallSpans(bare).map((s) => s.name)).toEqual(["page_highlight"]);
    expect(toolCallSpans(`<tool_call>\n{"name": "page_read", "arguments": {}}\n</tool_call>`).map((s) => s.name)).toEqual([
      "page_read",
    ]);
    expect(toolCallSpans("```json\n" + bare + "\n```").map((s) => s.name)).toEqual(["page_highlight"]);
    expect(toolCallSpans('```tool_call\n{"name": "fs_list", "arguments": {"path": "/"}}\n```').map((s) => s.name)).toEqual([
      "fs_list",
    ]);
    // An OpenAI-shaped root is the fourth spelling the fallback parser accepts.
    expect(toolCallSpans('{"function": {"name": "remember", "arguments": "{\\"text\\":\\"hi\\"}"}}')[0]).toMatchObject({
      name: "remember",
      args: { text: "hi" },
    });
  });

  it("takes the whole container, backticks and wrapper tags included", () => {
    const source = "```json\n" + bare + "\n```";
    const span = toolCallSpans(source)[0]!;
    expect([span.start, span.end]).toEqual([0, source.length]);
    expect(renderMarkdown(source)).not.toContain("md-code");
  });

  it("reads a call still being typed at the end of the text", () => {
    const span = toolCallSpans('Sure.\n{"tool_call":{"name": "page_hig')[0]!;
    expect(span).toMatchObject({ partial: true, name: "page_hig" });
    expect(renderMarkdown('{"tool_call":{"name": "page_highlight", "arguments": {"target"')).toContain(
      '<span class="md-toolcall md-toolcall-typing">page_highlight…</span>',
    );
    // Before the name has been typed at all it is still a call, just an unnamed one.
    expect(toolCallSpans('{"too')[0]).toMatchObject({ partial: true, name: "" });
    // And an opening brace that is going somewhere else is left alone.
    expect(toolCallSpans("the shape is {")).toEqual([]);
    expect(toolCallSpans('{"total')).toEqual([]);
  });

  it("stops a cut-off call at the blank line the model went back to prose on", () => {
    const source = '{"tool_call":{"name": "page_read"\n\nand then I said more';
    expect(toolCallSpans(source)[0]).toMatchObject({ start: 0, end: 33, partial: false, malformed: true, name: "page_read" });
    expect(renderMarkdown(source)).toContain("<p>and then I said more</p>");
  });

  it("folds identical consecutive calls into one chip with a count", () => {
    const html = renderMarkdown(`${bare}\n${bare}\n${bare}`);
    expect(html.match(/class="md-toolcall"/g)).toHaveLength(1);
    expect(html).toContain('<span class="md-toolcall-count">×3</span>');
    // Two DIFFERENT calls stay two chips.
    const two = renderMarkdown(`${bare}\n${bare.replace("section#vault", "section#pricing")}`);
    expect(two.match(/class="md-toolcall"/g)).toHaveLength(2);
  });

  it("draws a malformed call from what could be read, and never as raw JSON", () => {
    const broken = '{"tool_call":{"name": "page_highlight", "arguments": {"target": "section#vault",}}}';
    const span = toolCallSpans(broken)[0]!;
    expect(span).toMatchObject({ malformed: true, name: "page_highlight", args: { target: "section#vault" } });
    const html = renderMarkdown(broken);
    expect(html).toContain("page_highlight");
    expect(html).not.toContain("tool_call");
    expect(html).not.toContain("{&quot;");
  });

  it("emits the chip's shape, with the args as key: value pairs", () => {
    const html = renderMarkdown(
      '{"tool_call":{"name": "page_highlight", "arguments": {"target": "section#vault", "note": "Vault section description"}}}',
    );
    expect(html).toContain(
      '<span class="md-toolcall" data-tool="page_highlight">' +
        '<span class="md-toolcall-name">page_highlight</span>' +
        '<span class="md-toolcall-args">target: section#vault · note: Vault section description</span>' +
        "</span>",
    );
  });

  it("unquotes strings, compacts a nested value and clips a long one", () => {
    expect(toolArgText("hi")).toBe("hi");
    expect(toolArgText(7)).toBe("7");
    expect(toolArgText(true)).toBe("true");
    expect(toolArgText({ a: [1, 2] })).toBe('{"a":[1,2]}');
    const long = toolArgText("x".repeat(200));
    expect(long).toHaveLength(TOOL_ARG_MAX);
    expect(long.endsWith("…")).toBe(true);
  });

  it("escapes every character of a call, name and arguments alike", () => {
    const html = renderMarkdown('{"tool_call":{"name": "<img onerror=x>", "arguments": {"t": "</span><script>y</script>"}}}');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps the prose a call was written among", () => {
    const html = renderMarkdown(`Let me look.\n\n${bare}\n\nDone.`);
    expect(html).toContain("<p>Let me look.</p>");
    expect(html).toContain("<p>Done.</p>");
    expect(html).toContain('data-tool="page_highlight"');
  });

  it("leaves code that merely TALKS about tool calls exactly as it was", () => {
    const prose = "```js\n// a tool_call is what the model writes\nconst tool_call = 1;\n```";
    expect(toolCallSpans(prose)).toEqual([]);
    expect(renderMarkdown(prose)).toContain('<div class="md-code" data-lang="js">');
    expect(toolCallSpans('the shape is `{"tool_call": {"name": "x"}}` — see the docs')).toEqual([]);
    // Real data in a json fence is real data.
    expect(toolCallSpans('```json\n{"name": "00", "version": 2}\n```')).toEqual([]);
    expect(toolCallSpans("no braces here at all")).toEqual([]);
  });

  it("chips a call in BOTH renderers — the app's and the embed's", () => {
    for (const render of [renderMarkdown, renderMarkdownPlain]) {
      expect(render(bare)).toContain('<span class="md-toolcall" data-tool="page_highlight">');
    }
  });
});

/**
 * G8 of the QA pass: the scaffolded `IDENTITY.md` — the first file anybody opens in the editor, and
 * the one the rendered view opens by default — carries `_(to be set during the onboarding
 * interview)_`, and the underscores were showing raw.
 */
describe("underscore emphasis", () => {
  it("renders the line IDENTITY.md actually contains", () => {
    expect(renderMarkdown("**Vibe:** _(to be set during the onboarding interview)_")).toBe(
      "<p><strong>Vibe:</strong> <em>(to be set during the onboarding interview)</em></p>",
    );
  });

  it("handles `_x_` and `__x__` at the start of a line and inside one", () => {
    expect(renderInline("_quiet_")).toBe("<em>quiet</em>");
    expect(renderInline("__loud__")).toBe("<strong>loud</strong>");
    expect(renderInline("a _quiet_ word")).toBe("a <em>quiet</em> word");
    expect(renderInline("a __loud__ word")).toBe("a <strong>loud</strong> word");
    expect(renderInline("(_parenthesised_)")).toBe("(<em>parenthesised</em>)");
  });

  it("NEVER fires inside a snake_case identifier", () => {
    expect(renderInline("some_var_name")).toBe("some_var_name");
    expect(renderInline("read the some_long_var_name value")).toBe("read the some_long_var_name value");
    expect(renderInline("a_b and c_d")).toBe("a_b and c_d");
    // A trailing underscore with nothing to pair with stays a character.
    expect(renderInline("half_ open")).toBe("half_ open");
    // …and a code span was lifted out before any of this ran.
    expect(renderMarkdown("`snake_case_here` and _real_")).toBe(
      "<p><code>snake_case_here</code> and <em>real</em></p>",
    );
  });

  it("does not swallow a link through its own `target=\"_blank\"`", () => {
    // The link rule emits an underscore of its own; an emphasis rule that could see it would pair
    // that one with the next real `_` in the paragraph.
    expect(renderMarkdown("[docs](https://example.com) and _italic_")).toBe(
      '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">docs</a> and <em>italic</em></p>',
    );
    // And with no italics anywhere near it, the link is untouched.
    expect(renderMarkdown("[docs](https://example.com/a_b_c)")).toContain('href="https://example.com/a_b_c"');
  });

  it("lets emphasis span a link, and keeps `*` working as it did", () => {
    expect(renderMarkdown("_see [here](https://x.test) now_")).toBe(
      '<p><em>see <a href="https://x.test" target="_blank" rel="noopener noreferrer">here</a> now</em></p>',
    );
    expect(renderInline("*star* and **stars**")).toBe("<em>star</em> and <strong>stars</strong>");
  });
});

/**
 * B3 of the QA pass, in the exact characters that were on the screen: a tool-call object rendered as
 * prose beside a correct activity card for the call that had already run.
 */
describe("the tool-call pre-pass on what the QA actually saw", () => {
  const SEEN = '</start_of-turn>\n{"tool_call": {"name": "ls", "arguments": {}}}\n</start_of-turn>';

  it("turns that object into a chip and never leaves the JSON as prose", () => {
    const html = renderMarkdown(SEEN);
    expect(html).toContain('<span class="md-toolcall" data-tool="ls">');
    expect(html).toContain('<span class="md-toolcall-name">ls</span>');
    expect(html).not.toContain("tool_call");
    expect(html).not.toContain('"arguments"');
  });

  it("finds exactly one span in it, around the object and nothing else", () => {
    const spans = toolCallSpans(SEEN);
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ name: "ls", args: {}, partial: false, malformed: false, count: 1 });
    expect(SEEN.slice(spans[0].start, spans[0].end)).toBe('{"tool_call": {"name": "ls", "arguments": {}}}');
  });

  it("does the same for the call alone, which is what the bubble holds once the markers are cut", () => {
    // With the `</start_of_turn>` blocker fixed the provider cuts the markers off, so the text the
    // renderer is handed is the object by itself.
    const html = renderMarkdown('{"tool_call": {"name": "ls", "arguments": {}}}');
    expect(html).toContain('data-tool="ls"');
    expect(html).not.toContain("{");
  });
});
