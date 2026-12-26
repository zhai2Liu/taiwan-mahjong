import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture, discard } from '../fixtures.mjs';
import { encodeSession } from '../../dist/session.js';
import { assertState } from '../../dist/engine.js';
import { kindOf } from '../../dist/tiles.js';

const saveKey = 'tw16:TW16-CLASSIC-v1:save';
const sessionOf = game => ({ schemaVersion: 1, game, aiRandom: [17, 29, 43] });
const layoutScenes = JSON.parse(await readFile(new URL('../layout-fixtures.json', import.meta.url), 'utf8'));
const lateHand = layoutScenes.find(s => s.name === 'lateHand').session;

/** 使用者回報的局面：剩 35 張、四家各 5–6 張牌河，上家碰白＋4 花，對家、下家各 1 花，自己吃一二三萬。 */
function reportedTable() {
  const s = fixture({
    hands: { 0: '456m 789p 234s 5s' },
    melds: { 0: [{ kind: 'chi', tiles: '123m', fromSeat: 3 }], 3: [{ kind: 'pon', tiles: '777z', fromSeat: 2 }] },
    flowers: { 3: 'f1f2f3f4', 2: 'f5', 1: 'f6' }, tail: 'f7 f8', available: 35,
  });
  const loose = s.players[3].discardHistory.filter(d => d.claimedBy === null);
  s.players[3].discardHistory = s.players[3].discardHistory.filter(d => d.claimedBy !== null);
  loose.forEach((d, i) => s.players[i % 4].discardHistory.push(d));
  s.players.forEach((p, i) => {
    p.discardHistory.sort((a, b) => a.eventSeq - b.eventSeq);
    p.restrictions.lastDiscard = p.discardHistory.length ? kindOf(p.discardHistory.at(-1).tileId) : null;
    s.openingContext.discards[i] = p.discardHistory.length;
  });
  assertState(s);
  const rivers = s.players.map(p => p.discardHistory.filter(d => d.claimedBy === null).length);
  expect(Math.min(...rivers)).toBeGreaterThanOrEqual(5); expect(Math.max(...rivers)).toBeLessThanOrEqual(6);
  return s;
}

async function loadGame(page, game, coach = 'on') {
  const raw = encodeSession(sessionOf(game));
  await page.addInitScript(({ raw, saveKey, coach }) => {
    if (localStorage.getItem(saveKey) === null) { localStorage.setItem(saveKey, raw); localStorage.setItem('tw16:coach:v1', coach); }
  }, { raw, saveKey, coach });
  await page.goto('/');
  await page.clock.install({ time: new Date('2026-12-26T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-26T00:00:01Z'));
  await page.getByRole('button', { name: '繼續上次牌局', exact: true }).click();
  await expect(page.getByRole('group', { name: '選擇要打出的手牌', exact: true })).toBeVisible();
}

/** 牌桌幾何：玩家框、四條牌河與中央資訊互不重疊；任兩張牌不疊；每個區塊都在可捲到的範圍內。 */
const geometry = page => page.evaluate(() => {
  const grid = document.querySelector('.table-grid'), g = grid.getBoundingClientRect();
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const boxes = [...grid.querySelectorAll('.player, .river-area, .table-center')].map(e => ({ name: e.getAttribute('aria-label') ?? e.className, r: e.getBoundingClientRect() }));
  const overlaps = [];
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => { if (hit(a.r, b.r)) overlaps.push(`${a.name} × ${b.name}`); }));
  const tiles = [...grid.querySelectorAll('.tile')].map(t => t.getBoundingClientRect()).filter(r => r.width > 0);
  let tileOverlaps = 0;
  tiles.forEach((a, i) => tiles.slice(i + 1).forEach(b => { if (hit(a, b)) tileOverlaps++; }));
  // 牌必須落在自己的玩家框或牌河裡，不能溢出到別處。
  const strays = [...grid.querySelectorAll('.tile')].filter(t => {
    const box = t.closest('.player, .river-area, .table-center').getBoundingClientRect(), r = t.getBoundingClientRect();
    return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1);
  }).length;
  const origin = { left: g.left - grid.scrollLeft, top: g.top - grid.scrollTop };
  const unreachable = boxes.filter(b => b.r.left < origin.left - 1 || b.r.top < origin.top - 1).map(b => b.name);
  const outside = boxes.filter(b => b.r.left < g.left - 1 || b.r.right > g.right + 1 || b.r.top < g.top - 1 || b.r.bottom > g.bottom + 1).map(b => `${b.name} ${[b.r.left, b.r.top, b.r.right, b.r.bottom].map(Math.round)} 桌 ${[g.left, g.top, g.right, g.bottom].map(Math.round)}`);
  return { overlaps, tileOverlaps, strays, unreachable, outside, height: g.height, scrollY: grid.scrollHeight - grid.clientHeight, scrollX: grid.scrollWidth - grid.clientWidth,
    pageX: document.documentElement.scrollWidth - innerWidth, boxes: boxes.length };
});
const expectClean = (geo, label) => {
  expect(geo.boxes, label).toBe(9);
  expect(geo.overlaps, label).toEqual([]);
  expect(geo.tileOverlaps, label).toBe(0);
  expect(geo.strays, label).toBe(0);
  expect(geo.unreachable, label).toEqual([]);
  expect(geo.pageX, label).toBeLessThanOrEqual(0);
};

test('回報局面：1366×768、1280×720 等桌面，教練三種模式都完整看見四家與牌河，桌內不捲動', async ({ page }) => {
  const game = reportedTable();
  for (const coach of ['on', 'after', 'off']) for (const [width, height] of [[1366, 768], [1280, 720], [1440, 900], [1024, 768]]) {
    const context = await page.context().browser().newContext({ viewport: { width, height } });
    const view = await context.newPage();
    await loadGame(view, game, coach);
    const label = `${coach} ${width}×${height}`, geo = await geometry(view);
    expectClean(geo, label);
    expect(geo.outside, label).toEqual([]);
    expect(geo.scrollY, label).toBeLessThanOrEqual(1);
    expect(geo.scrollX, label).toBeLessThanOrEqual(1);
    await context.close();
  }
});

test('回報局面：選牌比較、展開教練、暫停後仍不疊不遮，手牌位置不動', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await loadGame(page, reportedTable());
  const rects = () => page.locator('.hand .hand-tile').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(); }));
  const before = await rects();
  const tiles = page.locator('.hand .hand-tile:not(:disabled)');
  await tiles.nth(1).click();
  expect(await rects()).toEqual(before);
  expectClean(await geometry(page), '選牌');
  await page.locator('details.coach-panel > summary').click();
  await expect(page.locator('details.coach-panel')).toHaveAttribute('open', '');
  const opened = await geometry(page);
  expectClean(opened, '展開教練');
  expect(opened.height).toBeGreaterThanOrEqual(300);
  await page.locator('details.coach-panel > summary').click();
  await page.getByRole('banner').getByRole('button', { name: '暫停', exact: true }).click();
  expectClean(await geometry(page), '暫停');
});

test('吃碰回應時操作按鈕可見，牌桌不疊', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await loadGame(page, discard(fixture({ turn: 3, hands: { 3: '3m', 0: '1245m 789p 456s 99s 123z' } }), 3, '3m'));
  expectClean(await geometry(page), '吃碰');
  for (const button of await page.locator('.action-buttons .button').all()) {
    expect(await button.evaluate(el => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  }
});

test('長牌河（lateHand）各斷點：不疊牌、不截斷，放不下時可捲到每一區', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1280, 720], [1100, 700], [900, 700], [800, 600], [760, 900], [390, 844], [320, 568], [844, 390], [1280, 500]]) {
    await page.setViewportSize({ width, height });
    if (width === 1440) await loadGame(page, lateHand.game);
    const label = `${width}×${height}`, geo = await geometry(page);
    expectClean(geo, label);
    expect(geo.height, label).toBeGreaterThanOrEqual(200); // 極矮視窗也不把牌桌壓扁。
    const hand = page.locator('.hand .hand-tile').first();
    await hand.evaluate(el => el.scrollIntoView({ block: 'center' }));
    expect(await hand.evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), label).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
});

/** 側席最寬的副露：右家明槓八筒＋碰，左家暗槓；兩家都有花。 */
const kongTable = () => fixture({
  melds: { 1: [{ kind: 'exposedKong', tiles: '8888p', fromSeat: 3 }, { tiles: '999s', fromSeat: 2 }], 3: [{ kind: 'concealedKong', tiles: '9999m' }, { kind: 'exposedKong', tiles: '7777s', fromSeat: 1 }] },
  flowers: { 1: 'f1f2', 3: 'f3' },
});
/** 側席比牌河高：右家兩碰三花，牌河幾乎是空的。 */
const tallSideTable = () => fixture({ melds: { 1: [{ tiles: '555p', fromSeat: 3 }, { tiles: '666z', fromSeat: 2 }] }, flowers: { 1: 'f1f2f3' } });

test('側席容得下槓牌：761–1100 及以上、窄版都不越出座位與桌身、無橫向捲動', async ({ page }) => {
  const game = kongTable();
  for (const [width, height] of [[761, 700], [900, 700], [1000, 700], [1001, 700], [1024, 768], [1100, 700], [1101, 700], [1280, 720], [1440, 900], [390, 844], [320, 568]]) {
    const context = await page.context().browser().newContext({ viewport: { width, height } });
    const view = await context.newPage();
    await loadGame(view, game);
    const label = `${width}×${height}`, geo = await geometry(view);
    expectClean(geo, label);
    expect(geo.scrollX, label).toBeLessThanOrEqual(1);
    // 槓牌四張都在座位框內（geometry 的 strays 已檢查），且側席框不超出桌身左右。
    expect(await view.evaluate(() => {
      const g = document.querySelector('.table-grid').getBoundingClientRect();
      return [...document.querySelectorAll('.player-east, .player-west')].every(e => { const r = e.getBoundingClientRect(); return r.left >= g.left - 1 && r.right <= g.right + 1; });
    }), label).toBe(true);
    expect(await view.locator('.player-east .meld').first().locator('.tile').count(), label).toBe(4);
    await context.close();
  }
});

test('側席高於牌河時從桌頂排起：1000–1100×700 右家兩碰三花捲得到最上方', async ({ page }) => {
  const game = tallSideTable();
  for (const width of [1000, 1001, 1024, 1100, 1280]) {
    const context = await page.context().browser().newContext({ viewport: { width, height: 700 } });
    const view = await context.newPage();
    await loadGame(view, game);
    const label = `${width}×700`, geo = await geometry(view);
    expectClean(geo, label); // unreachable 會抓到相對桌頂的負 y。
    expect(geo.scrollX, label).toBeLessThanOrEqual(1);
    const top = await view.evaluate(() => {
      const grid = document.querySelector('.table-grid'), g = grid.getBoundingClientRect();
      return Math.min(...[...grid.querySelectorAll('.player, .river-area, .table-center')].map(e => e.getBoundingClientRect().top - (g.top - grid.scrollTop)));
    });
    expect(top, label).toBeGreaterThanOrEqual(0);
    await context.close();
  }
});

test('窄版 320／390 與橫向手機：回報局面四家與牌河不疊、無橫向溢出', async ({ page }) => {
  const game = reportedTable();
  for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
    const context = await page.context().browser().newContext({ viewport: { width, height } });
    const view = await context.newPage();
    await loadGame(view, game);
    const geo = await geometry(view);
    expectClean(geo, `${width}×${height}`);
    expect(geo.scrollX, `${width}×${height}`).toBeLessThanOrEqual(1);
    await context.close();
  }
});
