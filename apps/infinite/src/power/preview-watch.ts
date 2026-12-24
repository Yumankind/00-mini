/**
 * KEEPING AN OPEN PREVIEW IN STEP WITH THE FILES BEHIND IT.
 *
 * TWO KINDS OF NEWS. The agent's file tools name the path they wrote (`file_changed`). Its shell does
 * not: `sed -i`, `cp` or a build script end in a `command_completed` that says nothing about files. So
 * this does not trust the news to say WHAT changed. Any news is only a reason to look again: the
 * files on the page are listed, compared with the last listing by size and time, and the difference is
 * what gets applied. A command that touched nothing on the page is a listing and no refresh.
 *
 * A NAMED PATH ALWAYS COUNTS, when it is on the page: a filesystem adapter may answer `mtime: 0`
 * (`FsStat`), and an edit that keeps the length would otherwise go unseen.
 *
 * ONE REFRESH PER BURST. News waits `delayMs` for more, and a look never overlaps the one before it.
 *
 * Framework-free and without a DOM, like everything in `src/power/`, so a node test drives it.
 */

/** One file on the page, as a listing sees it. */
export interface SeenFile {
  path: string;
  size: number;
  mtime: number;
}

export interface Change {
  path: string;
  /** No longer there, or no longer part of the page. */
  gone: boolean;
}

/** The files the page is made of right now, or `null` when they cannot be followed any more. */
export type Look = () => Promise<SeenFile[] | null>;
/** What to do about a difference. `null` is passed on from `Look`. */
export type Apply = (changes: Change[] | null, isCurrent: () => boolean) => void | Promise<void>;

export interface PreviewWatch {
  /** Start following a page. `seen` is the listing it was built from, so nothing written since is missed. */
  follow(seen: SeenFile[], look: Look, apply: Apply): void;
  /** Something may have changed: a named path, or no path for "a command ended". */
  touch(path?: string): void;
  /** Stop following. News that arrives before the next `follow` is kept for it. */
  stop(): void;
}

const stampsOf = (files: SeenFile[]): Map<string, string> =>
  new Map(files.map((file) => [file.path, `${file.size}:${file.mtime}`]));

function difference(before: Map<string, string>, now: Map<string, string>, named: Set<string>): Change[] {
  const changes: Change[] = [];
  for (const [path, stamp] of now) {
    if (before.get(path) !== stamp || named.has(path)) changes.push({ path, gone: false });
  }
  for (const path of before.keys()) if (!now.has(path)) changes.push({ path, gone: true });
  return changes;
}

export function createPreviewWatch(opts: { delayMs?: number } = {}): PreviewWatch {
  const delayMs = opts.delayMs ?? 200;
  let page: { stamps: Map<string, string>; look: Look; apply: Apply } | null = null;
  let named = new Set<string>();
  let news = false;
  let looking = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void lookAgain(), delayMs);
  }

  async function lookAgain(): Promise<void> {
    timer = null;
    // Under way already: `finally` below looks again, because `news` is still set.
    if (!page || !news || looking) return;
    const mine = page;
    const isCurrent = (): boolean => page === mine;
    const paths = named;
    named = new Set();
    news = false;
    looking = true;
    try {
      const files = await mine.look();
      if (!isCurrent()) return;
      if (!files) {
        await mine.apply(null, isCurrent);
        return;
      }
      const now = stampsOf(files);
      const changes = difference(mine.stamps, now, paths);
      mine.stamps = now;
      if (changes.length) await mine.apply(changes, isCurrent);
    } catch {
      // A file that vanished between the listing and the read. The next news looks again.
    } finally {
      looking = false;
      if (page && news) schedule();
    }
  }

  return {
    follow(seen, look, apply) {
      page = { stamps: stampsOf(seen), look, apply };
      if (news) schedule();
    },
    touch(path) {
      if (path) named.add(path);
      news = true;
      if (page) schedule();
    },
    stop() {
      page = null;
      named = new Set();
      news = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
