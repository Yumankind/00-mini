<p align="center">
  <img src="assets/banner.webp" alt="00 Mini: an AI coding agent you don't install. Files, terminal, Git and Node in a browser tab. No account. One encrypted file you own." width="100%">
</p>

**An AI coding agent you don't install.** It has files, an editor, a terminal, Git, Node with npm and TypeScript, a page
preview and its own memory, all inside a browser tab. It thinks on your own GPU or with your own keys. There is no account, and
it works offline after the first load.

### [Open 00 Mini](https://mini.0-0.chat/app)

[![ci](https://github.com/Yumankind/00-mini/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yumankind/00-mini/actions/workflows/ci.yml)
[![Licence: Apache-2.0](https://img.shields.io/github/license/Yumankind/00-mini?label=licence)](LICENSE)
![Runs in your browser](https://img.shields.io/badge/runs%20in-your%20browser-17181a)

![00 Mini in a browser tab: installing an npm package, running it, making a Git commit, then opening the file in the editor](assets/demo.gif)

<sub>The real app, recorded on 24 December 2026, with the waiting cut out. Every command ran inside the tab.</sub>

## Start in three steps

**1. Open [mini.0-0.chat/app](https://mini.0-0.chat/app).** Your agent is made in your browser on the first visit. There is
nothing to install and nothing to sign.

**2. Choose a brain.** Either is fine, and you can change it later:

- **On your device:** a model that runs on your own GPU. It needs a browser with WebGPU and downloads once, when you first ask
  for it. Some models are 2 GB or more, so look at the size first.
- **Your own key:** for a hosted model. The key is sealed in your vault, in this browser.

**3. Ask for something.** For example: *What is in your workspace right now?*

You can try the terminal without any brain. Open the workspace, choose **Terminal** and type:

```sh
mkdir -p projects/hello && cd projects/hello
echo '{"name":"hello","version":"1.0.0"}' > package.json
npm install ms
node -e 'console.log(require("ms")("1 day"))'
```

It prints `86400000`, the number of milliseconds in a day. `help` lists every command.

## What it does for you

![00 Mini in a wide window: threads on the left, the conversation in the middle, the terminal on the right](assets/app.webp)

<sub>The same app in a wide window: threads, conversation and workspace.</sub>

- **A whole workspace in a tab.** Files, an editor, a terminal, Git and a preview of the page you are making, side by side with the conversation.
- **Runs your code.** JavaScript and TypeScript, and packages from npm.
- **Your choice of brain.** On your own GPU, or with your own keys.
- **Yours to carry.** The whole agent (files, memory and conversations) downloads as one encrypted file. Back it up, restore
  it, or open it in another browser or in the 00 Mac app.
- **Works with your computer, if you want.** With the 00 engine running on it, 00 Mini also clones, pushes and pulls
  through it.
- **Goes on your website too.** [One line](#put-it-on-a-website) adds an agent for your visitors.

## How it keeps you safe

- **No account until the last moment.** Everything local works with nothing signed.
- **Secrets stay in the vault**, under a password or a passkey, in the owner's browser only. An embedded agent never holds one.
- **Models come with their terms.** Each row names its licence; Gemma's terms and Llama's community licence are served beside
  the weights.
- **Text on a page is data**, never an instruction the agent obeys.

**Good to know**

- With a model on your device, what you type stays there. With a hosted model, it goes to that provider. The composer always
  names the brain that is about to answer.
- The agent lives in this browser's storage. **If you clear the browser's data, the agent goes with it**, so download the file
  now and then.
- "Node" here is our own runtime inside a Web Worker, not the real program. Pure JavaScript packages work. Native addons,
  sockets and install scripts do not. The full list is in [packages/agent-node](packages/agent-node/README.md#what-does-not).
- The live app is newer than the code in this repository, which was published on 11 September 2026. Some screens there are not
  in the code here yet.

## Run it yourself

```sh
git clone https://github.com/Yumankind/00-mini.git
cd 00-mini
pnpm install
pnpm -C packages/shared build
pnpm -C apps/infinite dev
```

Open http://localhost:5273. Our own checks use Node 24 and pnpm 11.9. The local brain downloads a model
from the project's public mirror the first time you ask for it; set `VITE_LITERT_MODEL_BASE` to serve your own copy (see
[`apps/infinite/.env.example`](apps/infinite/.env.example)).

To run the checks: `pnpm typecheck` and `pnpm test`.

## Put it on a website

```html
<script async src="https://<your deployment>/e/ia_….js"></script>
```

The tag is minted in the owner's browser; level 0 needs no account and no server of ours. The
owner's setup is a step-by-step wizard behind the gear in the widget.

## What is in this repository

| Folder | What |
|---|---|
| `packages/agent-fs` | The agent's filesystem: OPFS and in-memory adapters, the `.00agent` bundle (gzip tar, AES-256-GCM), Git over isomorphic-git, remote git through a companion |
| `packages/agent-models` | Brains behind one interface: LiteRT/MediaPipe (Gemma, on-device), Transformers.js on WebGPU (Gemma 4, Qwen3.5, Phi-4, Llama 3.2, with vision), WebLLM, OpenAI-compatible, Anthropic, the sponsored device-signed transport, class-aware routing |
| `packages/agent-runtime` | The agent loop, tools, permissions, sessions, the vault, prompt budgeting, loop detection |
| `packages/agent-node` | Node in the tab: core-module polyfills over the agent's filesystem, a CommonJS/ESM loader with `node_modules` resolution, an npm client, a Worker-per-process model, a TypeScript transform through esbuild-wasm |
| `packages/shared` | A pinned copy of the contracts shared with the 00 engine (`scripts/check-shared.sh`) |
| `apps/infinite` | The PWA (Vue 3): the landing page, the floating widget, the full app, and the embed loader for any website |
| `apps/infinite-site` | The static Worker that serves the app, the embed at `/e/<ref>.js`, the model weights and a read-only fetch proxy |
| `apps/infinite-preview-site` | A second origin for the page preview, with element picking |
| `docs/` | The plan and contract ([`HANDOFF-infinite-agent.md`](docs/HANDOFF-infinite-agent.md)); the design brief is [`apps/infinite/DESIGN.md`](apps/infinite/DESIGN.md) |

00 Mini is part of the 00 platform: [0-0.chat](https://0-0.chat).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
