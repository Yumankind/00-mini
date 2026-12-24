import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { powSearch, solveChallenge } from "../../embed/src/registry/pow.js";

const zeros = (hex: string): number => {
  const word = Number.parseInt(hex.slice(0, 8), 16);
  return Math.clz32(word);
};
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

describe("the proof of work", () => {
  it("finds the first nonce whose digest has the leading zero bits the worker checks", () => {
    const salt = "0123456789abcdef0123456789abcdef";
    const n = powSearch(salt, 12, 0, 1 << 20);
    expect(n).toBeGreaterThanOrEqual(0);
    expect(zeros(digest(`${salt}:${n}`))).toBeGreaterThanOrEqual(12);
    for (let m = 0; m < n; m++) expect(zeros(digest(`${salt}:${m}`))).toBeLessThan(12);
  });

  it("answers -1 when the range holds none, and starts where it is told", () => {
    const salt = "ffffffffffffffffffffffffffffffff";
    const first = powSearch(salt, 10, 0, 1 << 20);
    expect(powSearch(salt, 10, 0, first)).toBe(-1);
    expect(powSearch(salt, 10, first, 1)).toBe(first);
  });

  it("solves on the page's own thread where there is no Worker, and says so", async () => {
    const solved = await solveChallenge({ salt: "00112233445566778899aabbccddeeff", difficulty: 10 });
    expect(solved.inWorker).toBe(false);
    expect(zeros(digest(`00112233445566778899aabbccddeeff:${solved.nonce}`))).toBeGreaterThanOrEqual(10);
    expect(solved.ms).toBeGreaterThanOrEqual(0);
  });

  it("keeps its source self-contained, because the worker thread runs that text", () => {
    const src = powSearch.toString();
    const fn = new Function(`return (${src})`)() as typeof powSearch;
    expect(fn("0123456789abcdef0123456789abcdef", 8, 0, 1 << 16)).toBe(powSearch("0123456789abcdef0123456789abcdef", 8, 0, 1 << 16));
  });
});
