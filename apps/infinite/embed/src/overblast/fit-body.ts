/**
 * ONE REQUEST, MADE TO FIT (2026-12-25).
 *
 * The workspace brain takes 48 KB and 64 messages in one request and
 * refuses a larger one whole. Two readings of the business's text plus a search in ONE question could pass that, and
 * the visitor then got page links instead of the answer. So a request is cut to size before it is signed: the oldest
 * turns of the conversation go first, then the oldest tool results are shortened. The question, the instructions
 * and the tool table are never touched, and a tool call always keeps its result (shortened, never gone).
 */
export const FIT_MAX_BYTES = 46 * 1024;
export const FIT_MAX_MESSAGES = 60;
/** What a shortened result keeps at least: enough for the model to know what it had read. */
const KEEP_CHARS = 1200;
export const SHORTENED = "\n[shortened: read it again if you need the rest]";

interface Msg {
  role?: string;
  content?: unknown;
}

const bytes = (s: string): number => new TextEncoder().encode(s).byteLength;

export function fitBody(body: string, maxBytes = FIT_MAX_BYTES, maxMessages = FIT_MAX_MESSAGES): string {
  let size = bytes(body);
  if (size <= maxBytes && !body.includes('"messages"')) return body;
  let req: { messages?: Msg[] };
  try {
    req = JSON.parse(body) as { messages?: Msg[] };
  } catch {
    return body;
  }
  const messages = req.messages;
  if (!Array.isArray(messages) || (size <= maxBytes && messages.length <= maxMessages)) return body;

  const weigh = (): number => (size = bytes(JSON.stringify(req)));
  const over = (): boolean => size > maxBytes || messages.length > maxMessages;
  // 1 · The conversation before the question being answered, oldest first.
  const first = messages.findIndex((m) => m.role !== "system" && m.role !== "developer");
  const question = messages.map((m) => m.role).lastIndexOf("user");
  for (let left = question - first; left > 0 && over(); left--) {
    messages.splice(first, 1);
    weigh();
  }
  // 2 · What this question's tools answered, oldest first; the newest is what the model is about to use.
  for (const m of messages) {
    if (!over()) break;
    if (m.role !== "tool" || typeof m.content !== "string" || m.content.length <= KEEP_CHARS) continue;
    const spare = m.content.length - (size - maxBytes) - SHORTENED.length - 64;
    m.content = m.content.slice(0, Math.max(KEEP_CHARS, spare)) + SHORTENED;
    weigh();
  }
  return JSON.stringify(req);
}
