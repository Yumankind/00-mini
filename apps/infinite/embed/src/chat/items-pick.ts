/**
 * The door answers the WHOLE list, and the card used to show its first four rows whatever was asked. The items are
 * now the ones the ANSWER names, in the order it names them; failing that, the ones the visitor's question is about;
 * failing both, the top of the list. Names are compared as words, without case or accents, and a word may carry a
 * short ending ("pens" is "Brass pen"). A longer name wins its words: "Coffee with milk" is not also "Coffee".
 */

export interface Named {
  name: string;
}

const LETTER = "[\\p{L}\\p{N}]";
/** Scripts that write no space between words: a name is found wherever it stands. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;
/** The longest ending a word of a name may carry in a sentence; a short word only a plural ("tea" is not "team"). */
const ENDING = 2;
const ending = (word: string): string => (word.length > 3 ? `${LETTER}{0,${ENDING}}` : "(?:e?s)?");

export const plain = (s: string): string => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (s: string): string[] => plain(s).match(new RegExp(`${LETTER}+`, "gu")) ?? [];
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The words that say which item it is: a word of two letters ("A4", "de") never decides, unless there is no other. */
function telling(name: string): string[] {
  const all = wordsOf(name);
  const long = all.filter((w) => w.length > 2);
  return long.length ? long : all;
}

/** Every item the text names whole, where it stands in the text. */
function namedIn<T extends Named>(items: T[], text: string): T[] {
  let left = plain(text);
  if (!left.trim()) return [];
  const found: Array<{ item: T; at: number }> = [];
  const rest: T[] = [];
  for (const item of [...items].sort((a, b) => plain(b.name).length - plain(a.name).length)) {
    const name = plain(item.name).trim();
    if (!name) continue;
    const re = NO_SPACES.test(name) ? new RegExp(escaped(name), "u") : new RegExp(`(?<!${LETTER})${escaped(name)}${ending(wordsOf(name).at(-1) ?? "")}(?!${LETTER})`, "u");
    const hit = re.exec(left);
    if (!hit) {
      rest.push(item);
      continue;
    }
    found.push({ item, at: hit.index });
    // Its words are taken: a shorter name inside them is not a second item. Said twice is still one.
    left = left.replace(new RegExp(re.source, "gu"), (m) => " ".repeat(m.length));
  }
  // …and the ones said a little differently: "Cotton paper" for "Cotton paper, A4".
  for (const item of rest) {
    const at = telling(item.name).map((w) => new RegExp(`(?<!${LETTER})${escaped(w)}${ending(w)}(?!${LETTER})`, "u").exec(left)?.index ?? -1);
    if (at.length > 1 && at.every((i) => i >= 0)) found.push({ item, at: Math.min(...at) });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.item);
}

/** Items the question touches with at least one telling word ("what paper do you have?"), the closest first. */
function touchedBy<T extends Named>(items: T[], question: string): T[] {
  const asked = wordsOf(question).filter((w) => w.length > 3);
  if (!asked.length) return [];
  const score = (item: T): number => {
    const words = telling(item.name).filter((w) => w.length > 3);
    const hits = words.filter((w) => asked.some((a) => a === w || (a.startsWith(w) && a.length <= w.length + ENDING) || (w.startsWith(a) && w.length <= a.length + ENDING)));
    return words.length ? hits.length / words.length : 0;
  };
  return items
    .map((item, i) => ({ item, i, s: score(item) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}

/** `about` is false when neither text names anything and this is only the list from its top. */
export function pickItems<T extends Named>(items: T[], question: string, answer: string): { items: T[]; about: boolean } {
  for (const some of [namedIn(items, answer), namedIn(items, question), touchedBy(items, question)]) {
    if (some.length) return { items: some, about: true };
  }
  return { items, about: false };
}
