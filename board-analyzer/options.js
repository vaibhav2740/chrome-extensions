// Settings page: plan and license key, look, analysis defaults. Opened from the panel's gear, the ★ button, the
// extension's "Options" menu, and once after install (#welcome).
import { PREMIUM_CONFIG } from './premium-config.js';
import { PROVIDER_ORIGINS, activateKey, deactivateKey, isPremium, isUnpacked, loadLicense, saveLicense } from './license.js';
import { FREE_LIMITS, PREMIUM_LIMITS, THEMES, themeAllowed } from './plan.js';
import {
  loadCompact, loadDepth, loadGlassMode, loadLines, loadTheme, onSettingsChange,
  saveCompact, saveDepth, saveGlassMode, saveLines, saveTheme,
} from './settings.js';
import { lichessUrl } from './links.js';

const $ = (id) => document.getElementById(id);
const unpacked = isUnpacked();
let license = null;
let premium = false;

function msg(text, kind = '') {
  $('keyMsg').textContent = text;
  $('keyMsg').className = 'msg' + (kind ? ' ' + kind : '');
}

function renderPlan() {
  premium = isPremium(license, { unpacked });
  $('planBadge').textContent = premium ? 'Premium' : 'Free';
  $('planBadge').className = 'badge' + (premium ? ' premium' : '');
  const selling = PREMIUM_CONFIG.provider !== 'none';
  const active = premium && license && license.status === 'active';
  $('buyBox').hidden = active;
  $('activeBox').hidden = !active;
  if (active) $('activeText').textContent = `${license.email ? `Bought by ${license.email}. ` : ''}Thank you for supporting Pawnshot.`;
  $('saleNote').textContent = selling
    ? 'Follow videos for as long as you like, with deeper analysis. After paying you get a license key by email.'
    : 'Premium is coming soon. Every free feature works now.';
  const [amount, ...terms] = (PREMIUM_CONFIG.priceLabel || '').split(' '); // '$6.99 one-time'
  $('price').hidden = !selling || !amount;
  $('price').children[0].textContent = amount;
  $('price').children[1].textContent = terms.join(' ');
  $('buyBtn').hidden = !selling || !PREMIUM_CONFIG.checkoutUrl;
  if (PREMIUM_CONFIG.checkoutUrl) $('buyBtn').href = PREMIUM_CONFIG.checkoutUrl;
  $('keyForm').hidden = !selling;
  if (license && license.status === 'invalid' && license.message) msg(`Your key stopped working: ${license.message}`, 'err');
  $('devBox').hidden = !unpacked;
  $('devPremium').checked = !!(license && license.status === 'dev');
  const lim = premium ? PREMIUM_LIMITS : FREE_LIMITS;
  $('depth').max = String(lim.maxDepth);
  $('depth').value = String(Math.min(depth, lim.maxDepth));
  $('depthHint').textContent = `Deeper is stronger and slower.${premium ? '' : ` Up to ${FREE_LIMITS.maxDepth}, or ${PREMIUM_LIMITS.maxDepth} with Premium.`}`;
  $('linesHint').textContent = premium ? '' : `Up to ${FREE_LIMITS.maxLines}, or ${PREMIUM_LIMITS.maxLines} with Premium.`;
  renderDepth();
  renderLines();
  renderThemes();
}

// ---------- choices: native radio buttons, so the arrow keys and screen readers work ----------
// items: [{ value, label, locked }]. A locked one (Premium) cannot be chosen; clicking it shows the plan.
function choices(box, items, value, onPick, picture = null) {
  const had = box.contains(document.activeElement);
  box.textContent = '';
  for (const { value: v, label, locked } of items) {
    const l = document.createElement('label'), input = document.createElement('input'), text = document.createElement('span');
    Object.assign(input, { type: 'radio', name: box.id, value: String(v), checked: String(v) === String(value), disabled: !!locked });
    input.setAttribute('aria-label', locked ? `${label} (Premium)` : label);
    input.onchange = () => onPick(v);
    text.className = 'name';
    text.textContent = label;
    if (locked) {
      const star = document.createElement('span');
      star.className = 'star';
      star.textContent = '★';
      text.appendChild(star);
      l.title = 'Premium';
      l.onclick = () => $('premium').scrollIntoView();
    }
    l.append(input, ...(picture ? [picture(v)] : []), text);
    box.appendChild(l);
    if (had && input.checked) input.focus();
  }
}

const GLASS = {
  auto: ['Auto', 'Auto switches to Basic on slower devices.'],
  on: ['Glass', 'Blurred and see-through.'],
  off: ['Basic', 'Solid. The lightest on the computer.'],
};
let glass = 'auto';
function renderGlass() {
  if (!GLASS[glass]) glass = 'auto';
  $('glassHint').textContent = GLASS[glass][1];
  choices($('glass'), Object.entries(GLASS).map(([value, [label]]) => ({ value, label })), glass, (v) => { glass = v; saveGlassMode(v); renderGlass(); });
}

let lines = 3;
function renderLines() {
  const max = (premium ? PREMIUM_LIMITS : FREE_LIMITS).maxLines;
  const all = Array.from({ length: PREMIUM_LIMITS.maxLines }, (_, i) => ({ value: i + 1, label: String(i + 1), locked: i + 1 > max }));
  choices($('lines'), all, Math.min(lines, max), (v) => { lines = v; saveLines(v); renderLines(); });
}

let depth = 20; // as saved: more than the free plan allows, perhaps
function renderDepth() {
  const d = $('depth');
  $('depthOut').textContent = d.value;
  d.style.setProperty('--at', `${(100 * (d.value - d.min)) / (d.max - d.min)}%`);
}

// ---------- boards ----------
const piece = (p) => { const i = document.createElement('img'); i.src = `pieces/${p === p.toUpperCase() ? 'w' : 'b'}${p.toUpperCase()}.svg`; i.alt = ''; return i; };
function squares(rows, colours = null) {
  const box = document.createElement('span');
  [...rows.join('')].forEach((p, i) => {
    const sq = document.createElement('i'), dark = (Math.floor(i / rows.length) + i % rows.length) % 2 === 1;
    if (dark) sq.className = 'd';
    if (colours) sq.style.background = dark ? colours.dark : colours.light;
    if (p !== '.') sq.appendChild(piece(p));
    box.appendChild(sq);
  });
  return box;
}

let theme = 'classic';
function renderThemes() {
  const items = Object.entries(THEMES).map(([value, t]) => ({ value, label: t.label, locked: !themeAllowed(value, premium) }));
  const shown = themeAllowed(theme, premium) ? theme : 'classic';
  choices($('themes'), items, shown, (v) => { theme = v; saveTheme(v); renderThemes(); }, (v) => {
    const b = squares(['.n.', 'p..', '.Q.'], THEMES[v]);
    b.className = 'mini';
    return b;
  });
  document.documentElement.style.setProperty('--light', THEMES[shown].light);
  document.documentElement.style.setProperty('--dark', THEMES[shown].dark);
}

// The welcome page shows the end of Morphy's Opera Game: 1.Qb8+ Nxb8 2.Rd8#. The button opens the same position on
// lichess, so the first press of the icon gives the answer that is in the picture.
export const SAMPLE = { rows: ['....kb.r', 'p..n.ppp', '....q...', '....p.B.', '....P...', '.Q......', 'PPP..PPP', '..KR....'], fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16' };
function renderSample() {
  const b = squares(SAMPLE.rows);
  b.className = 'squares';
  $('sample').innerHTML = `<svg viewBox="0 0 8 8">
    <path class="corner" d="M-.22 .8V-.05Q-.22 -.22 -.05 -.22H.8M7.2 -.22H8.05Q8.22 -.22 8.22 -.05V.8M8.22 7.2V8.05Q8.22 8.22 8.05 8.22H7.2M.8 8.22H-.05Q-.22 8.22 -.22 8.05V7.2"/>
    <path class="best" d="M1.5 5.1V.75"/><path class="head" d="M1.5 .2 1.82 .82H1.18Z"/></svg>`;
  $('sample').prepend(b);
  $('tryBtn').href = lichessUrl(SAMPLE.fen);
}

// Is the icon in the toolbar? Then the first step is done.
async function checkPinned() {
  try { $('pinStep').classList.toggle('done', !!(await chrome.action.getUserSettings()).isOnToolbar); } catch (e) { /* cannot tell */ }
}

$('keyForm').onsubmit = async (e) => {
  e.preventDefault();
  const key = $('keyInput').value.trim();
  if (!key) { msg('Paste the license key from your receipt email.', 'err'); return; }
  const origin = PROVIDER_ORIGINS[PREMIUM_CONFIG.provider];
  // Chrome asks once to let Pawnshot talk to the shop that sold the key; nothing else is ever sent there.
  try {
    if (origin && !(await chrome.permissions.request({ origins: [origin] }))) {
      msg('Pawnshot needs permission to check the key with the shop. Nothing else is sent.', 'err');
      return;
    }
  } catch (err) { /* older Chrome: try anyway */ }
  $('activateBtn').disabled = true;
  msg('Checking the key…');
  const r = await activateKey(key);
  $('activateBtn').disabled = false;
  if (!r.ok) { msg(r.message, 'err'); return; }
  license = r.record;
  await saveLicense(license);
  $('keyInput').value = '';
  msg('The key works. Enjoy!', 'ok');
  renderPlan();
};

$('deactivateBtn').onclick = async () => {
  if (!license) return;
  $('deactivateBtn').disabled = true;
  await deactivateKey(license);
  $('deactivateBtn').disabled = false;
  license = null;
  await saveLicense(null);
  msg('The key was removed from this browser. You can use it on another one.', 'ok');
  renderPlan();
};

$('devPremium').onchange = async () => {
  license = $('devPremium').checked ? { status: 'dev', provider: 'dev', key: 'dev', checkedAt: Date.now(), okAt: Date.now() } : null;
  await saveLicense(license);
  renderPlan();
};

$('compact').onchange = () => saveCompact($('compact').checked);
$('depth').oninput = renderDepth;
$('depth').onchange = () => {
  const lim = premium ? PREMIUM_LIMITS : FREE_LIMITS;
  const d = Math.max(8, Math.min(lim.maxDepth, Math.round(+$('depth').value || 20)));
  depth = d;
  $('depth').value = String(d);
  saveDepth(d);
  renderDepth();
};
$('shortcutBtn').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

onSettingsChange((ch) => {
  if ('license' in ch) { license = ch.license || null; renderPlan(); }
});

const onScroll = () => document.querySelector('.top').classList.toggle('stuck', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

(async () => {
  try { $('version').textContent = `Pawnshot ${chrome.runtime.getManifest().version}. `; } catch (e) { /* not in the extension */ }
  try {
    const cmds = await chrome.commands.getAll();
    const c = cmds.find((x) => x.name === '_execute_action');
    if (c && c.shortcut) $('shortcut').textContent = $('shortcut2').textContent = c.shortcut;
    else if (c) { $('shortcut').parentNode.textContent = 'A video, chess.com, lichess or a picture. Click the Pawnshot icon.'; $('shortcut2').textContent = 'Not set'; }
  } catch (e) { /* default shown */ }
  if (location.hash === '#welcome') {
    $('welcome').hidden = false;
    $('title').outerHTML = '<h2 id="title" class="page-title">Your plan and settings</h2>'; // one h1 on the page
    document.body.classList.add('greet');
    renderSample();
    checkPinned();
    setInterval(() => { if (!document.hidden) checkPinned(); }, 1500);
  }
  license = await loadLicense();
  const [g, c, t, d, l] = await Promise.all([loadGlassMode(), loadCompact(), loadTheme(), loadDepth(), loadLines()]);
  glass = g;
  renderGlass();
  $('compact').checked = c;
  theme = t;
  depth = d;
  lines = l;
  renderPlan();
  if (location.hash === '#premium') $('premium').scrollIntoView();
})();
