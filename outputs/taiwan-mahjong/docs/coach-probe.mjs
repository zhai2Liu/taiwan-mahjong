// 即時輔助鍵盤巡覽驗收：node docs/coach-probe.mjs [樣本數，預設 5]（從 outputs/taiwan-mahjong 執行，需先建置）。
// 每個尺寸×樣本輸出一行 JSON；任何一張牌或一個樣本失敗時以非 0 結束，但會跑完全部。
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import { preview } from 'vite';
import { chromium } from '@playwright/test';
import { fixture } from '../test/fixtures.mjs';
import { encodeSession } from '../dist/session.js';

const arg = process.argv[2] ?? '5';
if (!/^[1-9]\d*$/.test(arg)) { console.error('用法：node docs/coach-probe.mjs [正整數樣本數]'); process.exit(2); }
const SAMPLES = Number(arg), PORT = 4287, ORIGIN = `http://127.0.0.1:${PORT}`;
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 375, height: 667 }, { width: 320, height: 568 }];
const SAVE_KEY = 'tw16:TW16-CLASSIC-v1:save', MAX_TABS = 80;
const COMPARE = '.hand-panel > .coach-hint .coach-hint-compare';
const TIMING = {
  keydown: 'Tab keydown 於 window capture 監聽器內的 performance.now()',
  mutation: 'MutationObserver 回呼（同步更新後的 microtask）中比較列首次含「你選打<牌名>」的 performance.now()',
  raf2: 'mutation 後第二個 requestAnimationFrame 回呼，近似畫面呈現',
  kinds: 'enter-hand＝首次 Tab 進手牌；first-to-second＝第一張到第二張，同牌面略過不計時',
};

/** 頁內計時：只在瀏覽器內記錄時點，不經 Node 往返。 */
function installProbe() {
  const P = window.__coachProbe = { samples: [], pending: null, entered: false, pairDone: false };
  const name = el => (el?.getAttribute('aria-label') ?? '').split('，')[0];
  const isTile = el => !!el?.matches?.('.hand .hand-tile');
  const mo = new MutationObserver(() => {
    const p = P.pending, el = document.activeElement;
    if (!p || !isTile(el)) return;
    p.to = name(el);
    if (p.kind === 'first-to-second' && p.to === p.from) { p.skipped = 'same-face'; done(p); P.samples.push(p); return; }
    if (!document.querySelector('.hand-panel > .coach-hint .coach-hint-compare')?.textContent.includes(`你選打${p.to}`)) return;
    p.mutation = performance.now(); done(p);
    requestAnimationFrame(() => requestAnimationFrame(() => { p.raf2 = performance.now(); P.samples.push(p); }));
  });
  const done = p => { mo.disconnect(); P.pending = null; if (p.kind === 'enter-hand') P.entered = true; else P.pairDone = true; };
  addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    const from = document.activeElement, first = document.querySelector('.hand .hand-tile:not(:disabled)');
    const kind = isTile(from) ? (from === first && !P.pairDone ? 'first-to-second' : null) : (!P.entered && first ? 'enter-hand' : null);
    mo.disconnect();
    P.pending = kind ? { kind, from: isTile(from) ? name(from) : null, keydown: performance.now(), eventTimeStamp: e.timeStamp } : null;
    if (kind) mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  }, true);
}

/** 檢查目前焦點牌；回傳失敗原因清單而非丟例外。 */
function inspectFocus(selector) {
  const el = document.activeElement, c = document.querySelector(selector), failures = [];
  const inView = b => b.width > 0 && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1;
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el), label = el.getAttribute('aria-label') ?? '', name = label.split('，')[0];
  if (!el.matches('.hand .hand-tile')) failures.push('not-hand-tile');
  if (!inView(r)) failures.push('tile-out-of-viewport');
  if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) failures.push('center-not-hit');
  if (!el.matches(':focus-visible')) failures.push('no-focus-visible');
  if (cs.outlineStyle === 'none' || !(parseFloat(cs.outlineWidth) > 0)) failures.push('no-outline');
  if (!name) failures.push('no-aria-label');
  if (el.getAttribute('aria-pressed') !== 'true') failures.push('aria-pressed-not-true');
  if (document.querySelectorAll('.hand .hand-tile[aria-pressed="true"]').length !== 1) failures.push('aria-pressed-not-unique');
  let compare = null;
  if (!c) failures.push('no-compare');
  else {
    const range = document.createRange(); range.selectNodeContents(c);
    const lines = new Set([...range.getClientRects()].map(x => Math.round(x.top))).size;
    compare = { text: c.textContent, lines, ariaLive: c.getAttribute('aria-live') };
    if (compare.ariaLive !== 'polite') failures.push('compare-aria-live');
    if (!c.textContent.startsWith(`你選打${name}`)) failures.push('compare-wrong-tile');
    if (!c.classList.contains('is-choice')) failures.push('compare-not-choice');
    if (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1) failures.push('compare-overflow');
    if (!inView(c.getBoundingClientRect())) failures.push('compare-out-of-viewport');
  }
  return { focus: el.dataset.focus ?? null, label, failures, compare };
}

const active = page => page.evaluate(() => {
  const e = document.activeElement;
  return { text: e?.textContent?.trim() ?? '', tile: !!e?.matches('.hand .hand-tile'), focus: e?.dataset?.focus ?? null };
});
const savedState = page => page.evaluate(({ key }) => ({
  version: JSON.parse(localStorage.getItem(key) ?? 'null')?.game?.version ?? null,
  tiles: document.querySelectorAll('.hand .hand-tile').length,
}), { key: SAVE_KEY });

async function runSample(browser, viewport, sample) {
  const out = { probe: 'coach-probe', viewport: `${viewport.width}x${viewport.height}`, sample, timingDefinitions: TIMING, ok: false, failures: [] };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce' });
  try {
    const raw = encodeSession({ schemaVersion: 1, game: fixture(), aiRandom: [17, 29, 43] });
    await context.addInitScript(({ raw, key }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, raw); }, { raw, key: SAVE_KEY });
    await context.addInitScript(installProbe);
    const page = await context.newPage();
    await page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0, null, { timeout: 5000 }).catch(() => {});
    out.env = await page.evaluate(() => ({
      userAgent: navigator.userAgent, dpr: devicePixelRatio,
      light: matchMedia('(prefers-color-scheme: light)').matches, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    }));
    Object.assign(out.env, { browser: browser.version(), node: process.version, os: `${os.platform()} ${os.release()}` });
    out.navigation = await page.evaluate(() => ({
      loadEventEnd: performance.getEntriesByType('navigation')[0]?.loadEventEnd ?? null,
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    }));
    if (!(out.navigation.loadEventEnd > 0)) out.failures.push('no-load-event-end');
    if (!(out.navigation.fcp > 0)) out.failures.push('no-fcp');

    let found = false;
    for (let i = 0; i < MAX_TABS && !found; i++) { await page.keyboard.press('Tab'); found = (await active(page)).text === '繼續上次牌局'; }
    if (!found) { out.failures.push('resume-not-reachable-by-tab'); return out; }
    await page.keyboard.press('Enter');
    await page.locator('.hand .hand-tile:not([disabled])').first().waitFor({ timeout: 5000 });
    const before = await savedState(page);
    const playable = await page.locator('.hand .hand-tile:not([disabled])').count();

    let cur = await active(page);
    for (let i = 0; i < MAX_TABS && !cur.tile; i++) { await page.keyboard.press('Tab'); cur = await active(page); }
    if (!cur.tile) { out.failures.push('hand-not-reachable-by-tab'); return out; }
    out.tiles = [];
    while (cur.tile && out.tiles.length < MAX_TABS) {
      await page.waitForFunction(sel => {
        const n = (document.activeElement?.getAttribute('aria-label') ?? '').split('，')[0];
        return document.querySelector(sel)?.textContent.includes(`你選打${n}`);
      }, COMPARE, { timeout: 2000 }).catch(() => {});
      // 前兩張：等該次 Tab 的雙 rAF 記錄完成才檢查、截圖或按下一個 Tab，避免算到下一張的畫面。
      const timed = ['enter-hand', 'first-to-second'][out.tiles.length];
      if (timed) await page.waitForFunction(k => window.__coachProbe.samples.some(s => s.kind === k), timed, { timeout: 2000 }).catch(() => {});
      const check = await page.evaluate(inspectFocus, COMPARE);
      out.tiles.push({ index: out.tiles.length, ...check, ok: check.failures.length === 0 });
      if (out.tiles.length === 1 && sample === 0) {
        mkdirSync('test-results', { recursive: true });
        await page.screenshot({ path: `test-results/coach-probe-${out.viewport}.png`, fullPage: true });
      }
      await page.keyboard.press('Tab'); cur = await active(page);
    }
    if (out.tiles.length !== playable) out.failures.push(`visited-${out.tiles.length}-of-${playable}`);
    await page.keyboard.press('Shift+Tab');
    const back = await active(page), last = out.tiles.at(-1);
    out.shiftTab = { expected: last.focus, actual: back.focus, ok: back.focus === last.focus };
    if (!out.shiftTab.ok) out.failures.push('shift-tab-not-previous');

    await page.waitForFunction(() => !window.__coachProbe.pending, null, { timeout: 1000 }).catch(() => {});
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    out.latency = (await page.evaluate(() => window.__coachProbe.samples)).map(s => ({
      ...s, mutationMs: s.mutation == null ? null : s.mutation - s.keydown, raf2Ms: s.raf2 == null ? null : s.raf2 - s.keydown,
    }));
    if (!out.latency.some(s => s.kind === 'enter-hand' && s.raf2 != null)) out.failures.push('no-enter-hand-latency');
    if (!out.latency.some(s => s.kind === 'first-to-second' && s.from === '一萬' && s.to === '三萬' && s.raf2 != null)) out.failures.push('no-一萬-to-三萬-latency');

    const after = await savedState(page);
    out.discarded = after.version !== before.version || after.tiles !== before.tiles;
    if (out.discarded) out.failures.push('tile-discarded');
    for (const t of out.tiles) if (!t.ok) out.failures.push(`tile#${t.index}(${t.label}):${t.failures.join('|')}`);
  } catch (error) {
    out.failures.push(`error:${error?.message?.split('\n')[0] ?? error}`);
  } finally {
    out.ok = out.failures.length === 0;
    await context.close().catch(() => {});
  }
  return out;
}

const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true, open: false } });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let failed = false;
try {
  for (const viewport of VIEWPORTS) for (let i = 0; i < SAMPLES; i++) {
    const result = await runSample(browser, viewport, i);
    failed ||= !result.ok;
    console.log(JSON.stringify(result));
  }
} finally {
  await browser.close();
  await (server.close?.() ?? new Promise(r => server.httpServer.close(r)));
}
process.exitCode = failed ? 1 : 0;
