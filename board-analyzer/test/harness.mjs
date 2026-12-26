// Shared by the tests that run the real panel.js or content.js in jsdom, with a stand-in engine and host.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function checker() {
  const c = { fail: 0 };
  c.check = (n, ok, x = "") => { console.log(`  ${ok ? "✓" : "✗"} ${n} ${ok ? "" : x}`); if (!ok) c.fail++; };
  c.done = (what) => { console.log(c.fail ? `\n${c.fail} ${what} CHECK(S) FAILED` : `\n${what} CHECKS PASSED`); process.exit(c.fail ? 1 : 0); };
  return c;
}

export class FakeEngine {
  constructor(url) {
    this.url = String(url); this.sent = []; FakeEngine.all.push(this);
    if (/stockfish/.test(this.url)) FakeEngine.last = this;
    if (/scanner/.test(this.url)) { FakeEngine.reader = this; setTimeout(() => this.onmessage && this.onmessage({ data: { type: "ready" } }), 0); }
  }
  postMessage(m) {
    this.sent.push(m);
    if (m && m.type) { // the board reader: FakeEngine.read(m) says what it sees, FakeEngine.readMs how long it takes
      setTimeout(() => this.onmessage({ data: { type: "result", id: m.id, result: m.type === "scan" ? FakeEngine.read(m) : { boards: [], imageSize: [1280, 720] } } }), FakeEngine.readMs);
      return;
    }
    if (/^position fen /.test(m)) this.fen = m.slice(13);
    if (/^go /.test(m) && FakeEngine.think) queueMicrotask(() => { for (const l of FakeEngine.think(this.fen, m) || []) this.onmessage({ data: l }); });
    queueMicrotask(() => {
      if (m === "uci") this.onmessage({ data: "uciok" });
      if (m === "isready") this.onmessage({ data: "readyok" });
    });
  }
  say(line) { this.onmessage({ data: line }); }
  terminate() {}
}
FakeEngine.all = [];
FakeEngine.read = () => null;
FakeEngine.readMs = 5;
FakeEngine.think = null; // (fen, go command) -> the lines the engine prints

// The panel on its own page. -> { w, $, posted, tell(msg from the host), store, last(type), count(type) }
export async function bootPanel({ store = {}, page = null } = {}) {
  const html = fs.readFileSync(`${ROOT}/panel.html`, "utf8").replace(/<script[^>]*><\/script>/, "").replace(/<link[^>]*>/, "");
  const w = new JSDOM(html, { url: "chrome-extension://abc/panel.html", pretendToBeVisual: true }).window;
  const posted = [];
  Object.assign(globalThis, { window: w, document: w.document, parent: { postMessage: (m) => posted.push(m) }, Worker: FakeEngine });
  Object.defineProperty(globalThis, "navigator", { value: { deviceMemory: 8, hardwareConcurrency: 8 }, configurable: true, writable: true });
  globalThis.chrome = { storage: { local: { get: async () => ({ ...store }), set: async (o) => { Object.assign(store, o); } }, onChanged: { addListener: () => {} } } };
  await import(`file://${ROOT}/panel.js?t=${Date.now()}${Math.random()}`);
  await sleep(40);
  const tell = (data) => w.dispatchEvent(new w.MessageEvent("message", { data }));
  if (page) tell({ type: "page", site: null, locked: false, board: false, video: false, ...page });
  return {
    w, posted, store, tell, $: (id) => w.document.getElementById(id),
    last: (type) => posted.filter((m) => m.type === type).at(-1), count: (type) => posted.filter((m) => m.type === type).length,
  };
}

// content.js on a page. -> { w, host, frame, toPanel, fromPanel(msg), rect(el, x, y, w, h) }
export function bootHost({ html = "<p>page</p>", url = "https://www.youtube.com/watch?v=x", mainFen = () => null, storage = null, before = () => {} } = {}) {
  const w = new JSDOM(`<!doctype html><body>${html}</body>`, { url, runScripts: "outside-only", pretendToBeVisual: true }).window;
  w.chrome = {
    runtime: { getURL: (p) => `chrome-extension://abc/${p}`, lastError: undefined, sendMessage: (m, cb) => cb && cb(m.type === "mainFen" ? mainFen() : null) },
    ...(storage ? { storage: { local: { get: (k, cb) => { const v = { ...storage }; if (cb) cb(v); return Promise.resolve(v); }, set: (o) => { Object.assign(storage, o); return Promise.resolve(); } } } } : {}),
  };
  const rect = (el, x, y, width, height) => { el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }); };
  before(w, rect);
  w.eval(fs.readFileSync(`${ROOT}/fairplay.js`, "utf8"));
  w.eval(fs.readFileSync(`${ROOT}/evalbar.js`, "utf8"));
  const run = () => w.eval(fs.readFileSync(`${ROOT}/content.js`, "utf8"));
  run();
  const host = w.document.querySelector("[data-pawnshot-host]");
  const frame = host.shadowRoot.querySelector("iframe");
  const toPanel = [];
  // jsdom gives no window to an iframe inside a shadow root (Chrome does), so stand one in for the panel
  Object.defineProperty(frame, "contentWindow", { value: { postMessage: (m) => toPanel.push(m) }, configurable: true });
  const origin = new w.URL(frame.src).origin;
  const fromPanel = (data) => w.dispatchEvent(new w.MessageEvent("message", { data, origin, source: frame.contentWindow }));
  return { w, host, frame, toPanel, fromPanel, rect, run, last: (type) => toPanel.filter((m) => m.type === type).at(-1) };
}
