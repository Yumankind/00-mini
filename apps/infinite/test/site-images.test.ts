/**
 *   · the SOURCE: every root-absolute image the landing, the demo, the shell and the manifest name is
 *     a file in `public/`, and so is every portrait the demo's data builds a path for;
 *   · the BUILD: `scripts/check-site-images.mjs`, which `build-site.sh` runs on the finished site
 *     folder with `set -e`, finds a missing file and a file left behind — tried here on a fixture,
 *     and on the real `apps/infinite-site/public` when a build is present and current;
 *   · the WORKER: each of those paths is answered as a FILE with an image type, never as the SPA
 *     shell, with the resource policy the path's audience needs.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PORTRAITS, portraitFullSrc, portraitThumbSrc } from "../src/demo/portraits.js";
import {
  DEFAULT_SITE,
  SOURCE_PUBLIC,
  filesUnder,
  problemsIn,
  referencedImagePaths,
} from "../../../scripts/check-site-images.mjs";
import worker from "../../infinite-site/src/index.js";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(APP, "public");

/** Every file under `dir` whose name passes `keep`, as absolute paths. */
function walk(dir: string, keep: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full, keep));
    else if (keep(full)) out.push(full);
  }
  return out;
}

/** The files a visitor to `/`, `/features` and `/demo/*` is drawn from, plus the shell and manifest. */
const SOURCES = [
  ...walk(join(APP, "src/landing"), (f) => /\.(vue|ts)$/.test(f)),
  ...walk(join(APP, "src/demo"), (f) => /\.(vue|ts)$/.test(f)),
  join(APP, "src/Root.vue"),
  join(APP, "index.html"),
  join(PUBLIC, "manifest.webmanifest"),
];

describe("finding image references in text", () => {
  it("reads quoted, url() and attribute paths, and product-origin URLs", () => {
    const text = [
      'const SHOT = "/demo/portraits/mariana-320.jpg";',
      "background:url(/icons/a.svg)",
      "<img src=/x/y.webp>",
      '<meta property="og:image" content="https://mini.0-0.chat/og.png" />',
      "srcset=\"/a-320.jpg 320w, /a.jpg 720w\"",
    ].join("\n");
    expect(referencedImagePaths(text).sort()).toEqual(
      ["/a-320.jpg", "/a.jpg", "/demo/portraits/mariana-320.jpg", "/icons/a.svg", "/og.png", "/x/y.webp"].sort(),
    );
  });

  it("leaves alone what is not the site's own file", () => {
    const text = [
      '"logo.png"', // relative: an agent's workspace file
      '"//cdn.example/a.png"', // protocol-relative: somebody else's host
      '"https://example.com/a.png"',
      '"/~/3000/shot.png"', // served by a script in the app's tab
      '"/p/ia_x/site/hero.jpg"', // a published folder, from R2
      '"/litert/model.png"', // the R2 mirror
      '"/demo/portraits"', // a directory, not an image
    ].join(" ");
    expect(referencedImagePaths(text)).toEqual([]);
  });
});

describe("the landing and the demo, in source", () => {
  it("name only images that are files in public/", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const file of SOURCES) {
      for (const path of referencedImagePaths(readFileSync(file, "utf8"))) {
        seen++;
        if (!existsSync(join(PUBLIC, path))) missing.push(`${relative(APP, file)} → ${path}`);
      }
    }
    expect(missing).toEqual([]);
    // The scan is not vacuous: the corner scene's shop shot, the icons and the share card at least.
    expect(seen).toBeGreaterThanOrEqual(5);
  });

  it("build every portrait path onto a file that exists, at both sizes", () => {
    for (const p of PORTRAITS) {
      for (const src of [portraitFullSrc(p), portraitThumbSrc(p)]) {
        expect(existsSync(join(PUBLIC, src)), src).toBe(true);
      }
    }
  });
});

describe("the post-build check (scripts/check-site-images.mjs)", () => {
  /** A built site folder, made under the OS temp dir (the house rule). */
  function site(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "mini-site-images-"));
    for (const [path, body] of Object.entries(files)) {
      const full = join(dir, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
    return dir;
  }
  const emptySource = () => mkdtempSync(join(tmpdir(), "mini-site-source-"));

  it("passes a site whose pages name only files it has", () => {
    const dir = site({
      "index.html": '<link rel="icon" href="/icon.svg"><meta property="og:image" content="https://mini.0-0.chat/og.png">',
      "assets/scenes-abc.js": 'const s="/demo/portraits/mariana-320.jpg";',
      "icon.svg": "<svg/>",
      "og.png": "png",
      "demo/portraits/mariana-320.jpg": "jpg",
    });
    expect(problemsIn(dir, emptySource())).toEqual([]);
  });

  it("names the page and the path when a referenced image is not in the build", () => {
    const dir = site({
      "index.html": '<meta property="og:image" content="https://mini.0-0.chat/og.png">',
      "assets/scenes-abc.js": 'const s="/demo/portraits/gone-320.jpg";',
    });
    expect(problemsIn(dir, emptySource()).sort()).toEqual([
      "/assets/scenes-abc.js names /demo/portraits/gone-320.jpg, which is not in the built site",
      "/index.html names /og.png, which is not in the built site",
    ]);
  });

  it("fails a site that left a file of the app's public/ behind", () => {
    const source = site({ "demo/portraits/yuki.jpg": "jpg", "og.png": "png" });
    const dir = site({ "index.html": "<title>x</title>", "og.png": "png" });
    expect(problemsIn(dir, source)).toEqual(["apps/infinite/public/demo/portraits/yuki.jpg was not copied into the built site"]);
  });

  it("reads the real public/ as its source by default", () => {
    expect(SOURCE_PUBLIC).toBe(PUBLIC);
    expect(filesUnder(PUBLIC)).toContain("/og.png");
    expect(filesUnder(PUBLIC)).toContain("/demo/portraits/mariana-320.jpg");
  });

  it("passes the real built site, when one is present and built after public/ last changed", () => {
    // Only a CURRENT build can be judged: a folder built before a new image was committed is stale,
    // not broken, and build-site.sh itself runs this check on every fresh build.
    const index = join(DEFAULT_SITE, "index.html");
    if (!existsSync(index)) return;
    const built = statSync(index).mtimeMs;
    const newest = Math.max(...walk(PUBLIC, () => true).map((f) => statSync(f).mtimeMs));
    if (built < newest) return;
    expect(problemsIn(DEFAULT_SITE)).toEqual([]);
  });

  it("is run by build-site.sh after the copy, so a missing image fails the build", () => {
    const script = readFileSync(join(APP, "../infinite-site/scripts/build-site.sh"), "utf8");
    const copy = script.indexOf('cp "$app/dist/embed/e.js" "$public/e.js"');
    const check = script.indexOf('scripts/check-site-images.mjs" "$public"');
    expect(copy).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(copy);
    expect(script).toMatch(/^set -eu$/m);
  });
});

describe("the site Worker serves each image as a file", () => {
  /** A stub asset layer backed by the real public/ folder. */
  const env = {
    ASSETS: {
      fetch: async (request: Request): Promise<Response> => {
        const path = decodeURI(new URL(request.url).pathname);
        const full = join(PUBLIC, path.split("/").join(sep));
        if (!path.includes("..") && existsSync(full) && statSync(full).isFile()) {
          const type = path.endsWith(".png") ? "image/png" : path.endsWith(".svg") ? "image/svg+xml" : "image/jpeg";
          return new Response(readFileSync(full), { status: 200, headers: { "content-type": type } });
        }
        return new Response("not found", { status: 404 });
      },
    },
    MODELS: {},
  } as unknown as Parameters<typeof worker.fetch>[1];

  /** What a browser sends for an `<img>` on the page. */
  const IMG = { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image", accept: "image/avif,image/webp,*/*" };

  it("answers the share card, the icons and every portrait with the bytes, never the shell", async () => {
    const paths = ["/og.png", "/icon.svg", "/icon-192.png", ...PORTRAITS.flatMap((p) => [portraitFullSrc(p), portraitThumbSrc(p)])];
    for (const path of paths) {
      const response = await worker.fetch(new Request(`https://mini.0-0.chat${path}`, { headers: IMG }), env);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("content-type"), path).toMatch(/^image\//);
    }
  });

  it("lets other origins draw the share card, and keeps the portraits this origin's own", async () => {
    const card = await worker.fetch(new Request("https://mini.0-0.chat/og.png", { headers: IMG }), env);
    expect(card.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    const face = await worker.fetch(new Request("https://mini.0-0.chat/demo/portraits/mariana-320.jpg", { headers: IMG }), env);
    expect(face.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  it("answers an image that is not there with a 404, not the page", async () => {
    const response = await worker.fetch(new Request("https://mini.0-0.chat/demo/portraits/nobody.jpg", { headers: IMG }), env);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("<!doctype");
  });
});
