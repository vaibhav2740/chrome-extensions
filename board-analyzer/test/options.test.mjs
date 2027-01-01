// The settings and welcome page (options.html): every plan state, the choices it saves, and what it promises.
// Offline: jsdom, a fake chrome and a fake shop.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { Chess } from "../lib/chess.js";
import { FREE_LIMITS, PREMIUM_LIMITS, THEMES } from "../plan.js";
import { PREMIUM_CONFIG } from "../premium-config.js";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fail = 0, opened = 0;
const check = (n, c, x = "") => { console.log(`  ${c ? "✓" : "✗"} ${n} ${c ? "" : x}`); if (!c) fail++; };
const html = fs.readFileSync(`${SRC}/options.html`, "utf8"), css = fs.readFileSync(`${SRC}/options.css`, "utf8");

async function open({ hash = "", store = {}, pinned = false, unpacked = false, shortcut = "⌥⇧A", shop = null } = {}) {
  const w = new JSDOM(html, { url: "chrome-extension://abc/options.html" + hash, pretendToBeVisual: true }).window;
  const p = { w, d: w.document, store: { ...store }, scrolled: [], tabs: [], asked: [], errors: [], $: (id) => w.document.getElementById(id) };
  w.Element.prototype.scrollIntoView = function () { p.scrolled.push(this.id); };
  Object.assign(globalThis, { window: w, document: w.document, location: w.location });
  globalThis.fetch = async (url) => { p.asked.push(String(url)); return { ok: true, status: 200, json: async () => shop, text: async () => JSON.stringify(shop) }; };
  globalThis.chrome = {
    runtime: { id: "abc", getManifest: () => ({ version: "9.8.7", ...(unpacked ? {} : { update_url: "https://clients2.google.com/service/update2/crx" }) }) },
    commands: { getAll: async () => [{ name: "_execute_action", shortcut }] },
    action: { getUserSettings: async () => ({ isOnToolbar: pinned }) },
    permissions: { request: async () => true },
    tabs: { create: (o) => p.tabs.push(o.url) },
    storage: { local: { get: async () => ({ ...p.store }), set: async (o) => { Object.assign(p.store, o); }, remove: async (k) => { delete p.store[k]; } }, onChanged: { addListener: (f) => { p.changed = f; } } },
  };
  p.mod = await import(`../options.js?${++opened}`);
  await sleep(30);
  p.pick = (box, v) => p.d.querySelector(`#${box} input[value="${v}"]`);
  p.picked = (box) => p.d.querySelector(`#${box} input:checked`)?.value;
  return p;
}
const now = Date.now();
const active = { status: "active", provider: PREMIUM_CONFIG.provider, key: "TEST-KEY", email: "buyer@example.com", checkedAt: now, okAt: now };

console.log("1. free plan");
{
  const p = await open();
  check("settings, not the welcome", p.$("welcome").hidden && p.$("title").textContent === "Settings" && p.d.querySelectorAll("h1").length === 2);
  const order = [...p.d.querySelectorAll("main > section:not([hidden])")].map((s) => s.id);
  const navigation = [...p.d.querySelectorAll("nav a")].slice(0, 3).map((a) => a.hash.slice(1));
  check("Appearance and Analysis come before Plan in Settings and its navigation", order.join() === "look,analysis,premium" && navigation.join() === order.join() && p.$("look").querySelector("h2").textContent === "Appearance");
  check("the plan is on offer: price, button, key field", p.$("planBadge").textContent === "Free" && !p.$("buyBox").hidden && p.$("activeBox").hidden && p.$("price").textContent.replace(/\s/g, "") === PREMIUM_CONFIG.priceLabel.replace(/\s/g, "") && p.$("buyBtn").href === PREMIUM_CONFIG.checkoutUrl && !p.$("keyForm").hidden);
  check("no developer switch in a store copy", p.$("devBox").hidden);
  check("depth stops at the free limit", +p.$("depth").max === FREE_LIMITS.maxDepth && +p.$("depthOut").textContent <= FREE_LIMITS.maxDepth);
  check("Premium colours and lines are shown but locked", Object.keys(THEMES).every((t) => p.pick("themes", t).disabled === !THEMES[t].free) && [1, 2, 3, 4, 5].every((n) => p.pick("lines", n).disabled === n > FREE_LIMITS.maxLines));
  p.pick("themes", "coral").closest("label").querySelector(".mini").click();
  check("a click on a locked colour leads to the plan and changes nothing", p.scrolled.join() === "premium" && p.picked("themes") === "classic" && !("boardTheme" in p.store));
  check("...in Chrome too: the invisible disabled input lets the click through to its label", /input:disabled[^{]*\{[^}]*pointer-events: none/.test(css));
  p.pick("themes", "green").click(); p.pick("lines", 2).click(); p.pick("glass", "off").click(); p.$("compact").click();
  p.$("depth").value = "14"; p.$("depth").oninput(); p.$("depth").onchange();
  await sleep(5);
  check("choices are saved", p.store.boardTheme === "green" && p.store.engineLines === 2 && p.store.glassMode === "off" && p.store.compactMode === true && p.store.engineDepth === 14, JSON.stringify(p.store));
  check("...and shown", p.picked("themes") === "green" && p.picked("lines") === "2" && p.picked("glass") === "off" && p.$("depthOut").textContent === "14");
  p.$("shortcutBtn").click();
  check("the shortcut is the real one, and can be changed", p.$("shortcut2").textContent === "⌥⇧A" && p.tabs[0] === "chrome://extensions/shortcuts");
  check("the version is shown", p.$("version").textContent.includes("9.8.7"));
}

console.log("2. after the install");
{
  const p = await open({ hash: "#welcome" });
  check("the welcome shows, with one h1", !p.$("welcome").hidden && [...p.d.querySelectorAll("h1")].map((h) => h.textContent).join() === "Pawnshot is ready");
  check("the first step is open until the icon is pinned", !p.$("pinStep").classList.contains("done"));
  const { rows, fen } = p.mod.SAMPLE;
  check("the picture is the position the button opens", rows.map((r) => r.replace(/\.+/g, (m) => m.length)).join("/") === fen.split(" ")[0] && p.$("tryBtn").href.includes(fen.split(" ")[0]) && p.$("sample").querySelectorAll("img").length === rows.join("").replace(/\./g, "").length);
  const g = new Chess(fen), mates = () => { g.move("Qb8+"); const ok = g.moves().every((m) => { g.move(m); const mate = g.moves().some((n) => { g.move(n); const e = g.isCheckmate ? g.isCheckmate() : g.in_checkmate(); g.undo(); return e; }); g.undo(); return mate; }); return ok; };
  check("Qb8+ really mates in 2", mates());
  const q = await open({ hash: "#welcome", pinned: true });
  check("pinned: the first step is ticked", q.$("pinStep").classList.contains("done"));
  const r = await open({ hash: "#welcome", shortcut: "" });
  check("no shortcut set: none is promised", !r.$("welcome").querySelector("kbd") && r.$("shortcut2").textContent === "Not set");
}

console.log("3. Premium");
{
  const p = await open({ store: { license: active, boardTheme: "purple", engineDepth: 26, engineLines: 5 } });
  check("on: no price, no key field, the buyer is thanked", p.$("planBadge").textContent === "Premium" && p.$("buyBox").hidden && !p.$("activeBox").hidden && p.$("activeText").textContent.includes("buyer@example.com"));
  check("the saved Premium choices are back", p.picked("themes") === "purple" && p.$("depthOut").textContent === "26" && p.picked("lines") === "5" && !p.d.querySelector("#themes input:disabled, #lines input:disabled"));
  p.changed({ license: { newValue: null } }, "local");
  check("the key goes away in another tab: free limits at once, choices kept for later", p.$("planBadge").textContent === "Free" && p.$("depthOut").textContent === "20" && p.picked("lines") === "3" && p.picked("themes") === "classic" && p.store.engineDepth === 26 && p.store.boardTheme === "purple");
  p.changed({ license: { newValue: active } }, "local");
  check("...and they are back with the key", p.$("depthOut").textContent === "26" && p.picked("lines") === "5" && p.picked("themes") === "purple");
  const q = await open({ store: { license: { ...active, status: "invalid", message: "The key was refunded." } } });
  check("a key that stopped working says why", q.$("planBadge").textContent === "Free" && q.$("keyMsg").textContent.includes("refunded") && q.$("keyMsg").classList.contains("err"));
  const r = await open({ hash: "#premium" });
  check("the ★ in the panel lands on the plan", r.scrolled.includes("premium"));
  const dev = await open({ unpacked: true });
  check("an unpacked copy has the developer switch", !dev.$("devBox").hidden);
}

console.log("4. entering a key");
{
  const shop = { success: true, uses: 1, purchase: { product_id: PREMIUM_CONFIG.gumroad.productId, email: "buyer@example.com", refunded: false, chargebacked: false, disputed: false } };
  const p = await open({ shop });
  const send = async (k) => { p.$("keyInput").value = k; await p.$("keyForm").onsubmit({ preventDefault() {} }); };
  await send("  ");
  check("nothing pasted: says so, asks nobody", p.$("keyMsg").classList.contains("err") && !p.asked.length);
  await send("NOT-A-REAL-KEY");
  check("a good key turns Premium on and is kept", p.$("planBadge").textContent === "Premium" && !p.$("activeBox").hidden && p.store.license?.status === "active" && p.$("keyMsg").classList.contains("ok"), p.$("keyMsg").textContent);
  await p.$("deactivateBtn").onclick();
  check("...and can be removed again", p.$("planBadge").textContent === "Free" && !p.$("buyBox").hidden && !p.store.license);
  const q = await open({ shop: { success: false, message: "That license does not exist for the provided product." } });
  q.$("keyInput").value = "NOT-A-REAL-KEY"; await q.$("keyForm").onsubmit({ preventDefault() {} });
  check("a wrong key is refused", q.$("planBadge").textContent === "Free" && q.$("keyMsg").classList.contains("err") && !q.$("activateBtn").disabled && !q.store.license);
}

console.log("5. what the page says and loads");
{
  const d = new JSDOM(html).window.document;
  const row = (t) => { const r = [...d.querySelectorAll("tbody tr")].find((x) => x.firstElementChild.textContent.startsWith(t)); return [...r.querySelectorAll("td")].map((c) => c.textContent).join("|"); };
  const themes = Object.values(THEMES);
  check("the table says what the plans really give", row("Follow a video") === `${FREE_LIMITS.followMinutes} min a day|No limit` && row("Search depth") === `${FREE_LIMITS.maxDepth}|${PREMIUM_LIMITS.maxDepth}` && row("Best lines") === `${FREE_LIMITS.maxLines}|${PREMIUM_LIMITS.maxLines}` && row("Board colours") === `${themes.filter((t) => t.free).length}|${themes.length}` && FREE_LIMITS.scansPerDay === Infinity);
  const used = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g), ...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
  check("everything it loads is in the package", used.length >= 5 && used.every((f) => fs.existsSync(`${SRC}/${f}`)), used.join());
  check("nothing is loaded from the network", !/(?:src|@import|url\()[^;\n]{0,12}https?:/.test(html + css) && !/<link[^>]+https?:/.test(html));
  check("the font comes with its licence", fs.existsSync(`${SRC}/fonts/OFL.txt`));
  check("every link inside the page goes somewhere", [...d.querySelectorAll('a[href^="#"]')].every((a) => a.getAttribute("href") === "#" || d.querySelector(a.getAttribute("href"))));
}

console.log(fail ? `\n${fail} OPTIONS CHECK(S) FAILED` : "\nOPTIONS CHECKS PASSED");
process.exit(fail ? 1 : 0);
