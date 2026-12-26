import { test, expect } from '@playwright/test';
import { createBrowserFixtures } from '../../scripts/browser-fixtures.mjs';
import { fixture, discard } from '../fixtures.mjs';
import { encodeSession } from '../../dist/session.js';
import { getObservation } from '../../dist/engine.js';
import { evaluateStrategy } from '../../dist/strategy.js';
import { percent, strategyActionName, strategyGapShort, strategyScore } from '../../dist/strategy-view.js';

const saveKey = 'tw16:TW16-CLASSIC-v1:save';
const scenarios = createBrowserFixtures();
const sessionOf = game => ({ schemaVersion: 1, game, aiRandom: [17, 29, 43] });
const savedVersion = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)).game.version, saveKey);
const hint = page => page.locator('.hand-panel > .coach-hint');

async function loadGame(page, session, coach) {
  const raw = encodeSession(session);
  await page.addInitScript(({ raw, saveKey, coach }) => {
    if (localStorage.getItem(saveKey) === null) {
      localStorage.setItem(saveKey, raw);
      if (coach) localStorage.setItem('tw16:coach:v1', coach);
    }
  }, { raw, saveKey, coach });
  await page.goto('/');
  await page.clock.install({ time: new Date('2026-12-26T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-26T00:00:01Z'));
  await page.getByRole('button', { name: '繼續上次牌局', exact: true }).click();
  await expect(page.getByRole('group', { name: '選擇要打出的手牌', exact: true })).toBeVisible();
}

/** 元素在可視範圍內，且中心點沒被別的東西蓋住。 */
const onScreen = locator => locator.evaluate(el => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
});
const handRects = page => page.locator('.hand .hand-tile').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }));

test('即時輔助：不展開就看到建議打哪張，建議牌與選中牌分開標示，選牌不移位且雙擊照常出牌', async ({ page }) => {
  const game = fixture();
  const report = evaluateStrategy(getObservation(game, 0));
  const best = report.balanced, other = report.options.find(o => o.id !== best.id);
  await loadGame(page, sessionOf(game));
  const box = hint(page);
  await expect(box).toBeVisible();
  await expect(box.locator('.coach-hint-title')).toContainText(`建議${strategyActionName(best)}`);
  // 建議下方直接看得到：白話立場、一句理由、建議的六項數據；不必展開明細。
  await expect(page.locator('details.coach-panel')).not.toHaveAttribute('open', '');
  await expect(box.locator('.coach-hint-stance')).toBeVisible();
  await expect(box.locator('.coach-hint-reason')).toBeVisible();
  await expect(box.locator('.coach-hint-reason')).not.toContainText(/進攻期望|防守代價/);
  const metric = label => box.locator('.coach-metric', { has: page.locator('dt', { hasText: label }) }).locator('dd');
  await expect(metric('離聽牌')).toHaveText(best.shanten === 0 ? '已聽牌' : `至少 ${best.shanten} 張`);
  await expect(metric('有效進牌')).toHaveText(`${best.improving} 張`);
  await expect(metric('估放槍率')).toHaveText(percent(best.dealIn));
  await expect(metric('估胡牌率')).toHaveText(percent(best.winRate));
  await expect(metric('淨期望分')).toHaveText(strategyScore(best.net));
  for (const cell of await box.locator('.coach-metric').all()) expect(await onScreen(cell)).toBe(true);
  // 數據在標題理由正下方；數字單行、不溢出格子。
  const [textBottom, metricsTop] = await Promise.all([box.locator('.coach-hint-text').evaluate(e => e.getBoundingClientRect().bottom), box.locator('.coach-metrics').evaluate(e => e.getBoundingClientRect().top)]);
  expect(metricsTop).toBeGreaterThanOrEqual(textBottom - 1);
  for (const dd of await box.locator('.coach-metric dd').all()) expect(await dd.evaluate(e => e.getClientRects().length === 1 && e.getBoundingClientRect().height < parseFloat(getComputedStyle(e).fontSize) * 2 && e.parentElement.scrollWidth <= e.parentElement.clientWidth + 1)).toBe(true);
  await expect(box.locator('.coach-hint-compare')).toHaveText('點選其他牌可比較');
  await expect(box.locator('.coach-hint-compare')).not.toHaveClass(/is-choice/);
  const compareHeight = () => box.locator('.coach-hint-compare').evaluate(e => Math.round(e.getBoundingClientRect().height));
  const [boxHeight, emptyCompare] = [await box.evaluate(e => Math.round(e.getBoundingClientRect().height)), await compareHeight()];
  await expect(page.locator('details.coach-panel > summary')).toHaveText('進階明細：完整候選表與推算');
  const metricsBefore = await box.locator('.coach-metrics').textContent();
  // 建議牌：只有一張、是合法牌、帶箭頭與描述，且不被遮住。
  const picked = page.locator('.hand .coach-pick');
  await expect(picked).toHaveCount(1);
  await expect(picked).toHaveAttribute('data-focus', `tile-${best.intent.tileId}`);
  await expect(picked).toHaveAttribute('aria-describedby', 'coach-hint-title');
  await expect(picked.locator('.coach-pick-arrow')).toBeVisible();
  expect(await onScreen(picked)).toBe(true);
  expect(await onScreen(box.locator('.coach-hint-title'))).toBe(true);
  await expect(page.locator('.action-buttons .coach-pick')).toHaveCount(0);
  // 單擊別張：比較出現、建議仍在、手牌位置不變。
  const before = await handRects(page), version = await savedVersion(page);
  const choice = page.locator(`[data-focus="tile-${other.intent.tileId}"]`);
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  const short = strategyGapShort(report, other.id);
  await expect(box.locator('.coach-hint-compare')).toContainText(`你選${strategyActionName(other)}：${short === '同樣好' ? '和建議差不多（誤差內）' : `比建議${short}`}`);
  await expect(box.locator('.coach-hint-compare')).toContainText(`胡牌率 ${percent(other.winRate)}`);
  await expect(box.locator('.coach-hint-compare')).toHaveClass(/is-choice/);
  // 比較列固定高度：換字後比較列與整張卡都不變高，文字也不溢出比較列。
  expect(await compareHeight()).toBe(emptyCompare);
  expect(await box.evaluate(e => Math.round(e.getBoundingClientRect().height))).toBe(boxHeight);
  expect(await box.locator('.coach-hint-compare').evaluate(e => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  expect(await box.locator('.coach-metrics').textContent()).toBe(metricsBefore); // 建議的數字不被你選的牌取代。
  await expect(page.locator('details.coach-panel > summary')).toHaveText('進階明細：完整候選表與推算'); // 選牌不改摘要。
  await expect(page.locator('.hand .coach-pick')).toHaveAttribute('data-focus', `tile-${best.intent.tileId}`);
  expect(await handRects(page)).toEqual(before);
  await picked.focus();
  await expect(box.locator('.coach-hint-compare')).toHaveText(`你選${strategyActionName(best)}：就是建議。`);
  expect(await handRects(page)).toEqual(before);
  expect(await savedVersion(page)).toBe(version); // 選牌只是預覽，不改存檔。
  await page.clock.runFor(451);
  await choice.dblclick();
  await expect.poll(() => savedVersion(page)).toBe(version + 1);
  // 電腦行牌（忙碌）時只留位置，不給任何建議。
  await expect(page.locator('.coach-pick')).toHaveCount(0);
  await expect(box).toHaveClass(/is-idle/);
  await expect(box).not.toContainText('建議打');
});

test('即時輔助：多種吃法時只精確標記建議的那個按鈕', async ({ page }) => {
  const game = discard(fixture({ turn: 3, hands: { 3: '3m', 0: '1245m 789p 456s 99s 123z' } }), 3, '3m');
  const observation = getObservation(game, 0), report = evaluateStrategy(observation);
  const choices = observation.legalActions.filter(a => ['WIN', 'PASS', 'CHI', 'PON', 'KAN_OPEN', 'KAN_CLOSED', 'KAN_ADDED'].includes(a.type))
    .sort((a, b) => Number(a.type === 'PASS') - Number(b.type === 'PASS') || Number(b.type === 'WIN') - Number(a.type === 'WIN'));
  expect(choices.filter(a => a.type === 'CHI').length).toBeGreaterThan(1);
  const index = choices.indexOf(report.balanced.intent);
  expect(index).toBeGreaterThanOrEqual(0);
  await loadGame(page, sessionOf(game));
  const marked = page.locator('.action-buttons .coach-pick');
  await expect(marked).toHaveCount(1);
  await expect(marked).toHaveAttribute('data-focus', `action-${report.balanced.intent.type}-${index}`);
  await expect(marked).toHaveAttribute('aria-describedby', 'coach-hint-title');
  await expect(marked.locator('.coach-pick-tag')).toBeVisible();
  await expect(page.locator('.hand .coach-pick')).toHaveCount(0);
  await expect(hint(page).locator('.coach-hint-title')).toContainText(report.balanced.type === 'PASS' ? '建議過' : '建議');
  if (report.balanced.type !== 'PASS') await expect(hint(page).locator('.coach-hint-reason')).toContainText(`${strategyActionName(report.balanced)}：`);
  await expect(hint(page).locator('.coach-metric', { has: page.locator('dt', { hasText: '有效進牌' }) }).locator('dd')).toHaveText(`${report.balanced.improving} 張`);
  await expect(hint(page).locator('.coach-hint-compare')).toHaveCount(0); // 吃碰回應時不能打牌，沒有選牌比較列。
  expect(await onScreen(marked)).toBe(true);
});

test('即時輔助：能胡、搶槓胡優先並提醒過水；可槓時明說未比較槓', async ({ page }) => {
  await loadGame(page, scenarios.find(s => s.name === 'awaitClaimsUnanswered').session);
  await expect(hint(page).locator('.coach-hint-title')).toContainText('建議胡牌');
  await expect(hint(page).locator('.coach-hint-reason')).toContainText('過水');
  await expect(page.locator('.action-buttons .coach-pick')).toHaveCount(1);
  await expect(page.locator('.action-buttons .coach-pick')).toHaveAttribute('data-focus', /^action-WIN-/);
  await expect(page.locator('.hand .coach-pick')).toHaveCount(0);
  await expect(page.locator('.hand-panel > .action-note', { hasText: '此刻可以胡牌' })).toHaveCount(0); // 不重複提示。
});

test('即時輔助：搶槓胡優先', async ({ page }) => {
  await loadGame(page, scenarios.find(s => s.name === 'awaitRobKong').session);
  await expect(hint(page).locator('.coach-hint-title')).toContainText('建議搶槓胡');
  await expect(page.locator('.action-buttons .coach-pick')).toHaveAttribute('data-focus', /^action-WIN-/);
});

test('即時輔助：可暗槓時建議只比較打牌，並明說槓沒有模型', async ({ page }) => {
  const game = fixture({ hands: { 0: '1111m 456p 789p 234s 567s 1z' } });
  expect(getObservation(game, 0).legalActions.some(a => a.type === 'KAN_CLOSED')).toBe(true);
  await loadGame(page, sessionOf(game));
  await expect(hint(page).locator('.coach-hint-note')).toContainText('槓未納入比較');
  await expect(page.locator('details.coach-panel')).toContainText('槓還沒有攻守模型');
  await expect(page.locator('.action-buttons [data-focus^="action-KAN"].coach-pick')).toHaveCount(0);
  await expect(page.locator('.hand .coach-pick')).toHaveCount(1);
});

test('不提示、事後解釋與暫停都不先洩漏建議', async ({ page }) => {
  for (const mode of ['off', 'after']) {
    const context = await page.context().browser().newContext({ viewport: page.viewportSize() });
    const other = await context.newPage();
    await loadGame(other, sessionOf(fixture()), mode);
    await expect(other.locator('.coach-hint')).toHaveCount(0);
    await expect(other.locator('.coach-pick')).toHaveCount(0);
    await context.close();
  }
  await loadGame(page, sessionOf(fixture()));
  await expect(page.locator('.hand .coach-pick')).toHaveCount(1);
  await page.getByRole('banner').getByRole('button', { name: '暫停', exact: true }).click();
  await expect(page.locator('.coach-pick')).toHaveCount(0);
  await expect(hint(page)).toHaveClass(/is-idle/);
  await expect(hint(page)).toContainText('牌局暫停中');
  await expect(hint(page)).not.toContainText('建議打');
});

test('首頁 390×844 無存檔：裝飾牌與新手、純練習、開始一將都在首屏', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const tiles = page.locator('.tile-fan .tile');
  await expect(tiles).toHaveCount(3);
  for (const tile of await tiles.all()) expect(await tile.evaluate(el => { const r = el.getBoundingClientRect(); return r.width > 20 && r.bottom <= innerHeight && r.right <= innerWidth; })).toBe(true);
  for (const control of [page.getByRole('link', { name: '新手課程（第1–8課）', exact: true }), page.getByRole('button', { name: '純練習模式', exact: true }), page.getByRole('button', { name: '開始一將', exact: true })]) {
    expect(await onScreen(control)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await tiles.first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});
