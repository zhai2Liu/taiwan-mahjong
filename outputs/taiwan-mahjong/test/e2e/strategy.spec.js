import { test, expect } from '@playwright/test';
import { BANK } from '../../dist/strategy-bank.js';

const hand = '/strategy.html?seed=20261224&from=start';
const title = page => page.locator('#drill h2');
const stance = (page, name) => page.getByRole('group', { name: '一、先判斷態勢', exact: true }).getByRole('radio', { name });
const choices = page => page.locator('input[name="choice"]:enabled');
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const tileNames = page => page.locator('.drill-hand .tile').evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label')));
/** 選好並確定，回傳揭曉前後都要檢查的揭曉區。 */
async function decide(page, index = 0) {
  await stance(page, /^攻守兼顧/).check();
  await choices(page).nth(index).check();
  await page.getByRole('button', { name: '確定', exact: true }).click();
  await expect(page.getByRole('heading', { name: '量化結果', exact: true })).toBeFocused();
}

test('首頁可前往每手推敲，兩種開始方式都能進到一手牌', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: '每手推敲', exact: true }).click();
  await expect(page).toHaveURL(/\/strategy\.html$/);
  await expect(page.getByRole('heading', { level: 1, name: '每手推敲', exact: true })).toBeVisible();
  const nav = page.getByRole('navigation', { name: '學習導覽', exact: true });
  for (const [name, href] of [['返回牌室', './'], ['八課入門', './learn.html'], ['決策練習', './training.html']]) await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
  await page.getByRole('button', { name: '從關鍵手開始', exact: true }).click();
  await expect(title(page)).toHaveText(/^第 \d+ 手：/); await expect(title(page)).toBeFocused();
  await expect(page).toHaveURL(/\?seed=\d+&from=(key|start)$/);
  await page.getByRole('button', { name: '放下這局，重新選擇', exact: true }).click();
  await expect(title(page)).toHaveText('怎麼開始？'); await expect(page).toHaveURL(/\/strategy\.html$/);
  await page.getByRole('button', { name: '從第一手開始', exact: true }).click();
  await expect(title(page)).toHaveText(/^第 1 手：/); await expect(page).toHaveURL(/&from=start$/);
});

test('先選態勢與牌才揭曉，揭曉後鎖定選擇並可進到下一手', async ({ page }) => {
  await page.goto(hand);
  await expect(title(page)).toHaveText(/^第 1 手：/);
  for (const name of ['右席（下家）', '對席（對家）', '左席（上家）', '你・']) await expect(page.getByRole('region', { name })).toBeVisible();
  const confirm = page.getByRole('button', { name: '確定', exact: true }), alert = page.getByRole('alert');
  await confirm.click(); await expect(alert).toContainText('先選一個態勢'); await expect(stance(page, /^進攻/)).toBeFocused();
  await stance(page, /^防守/).check();
  await confirm.click(); await expect(alert).toContainText('再選一個動作'); await expect(choices(page).first()).toBeFocused();
  await expect(page.locator('.drill-reveal')).toHaveCount(0);
  await choices(page).first().check(); await confirm.click();
  const reveal = page.locator('.drill-reveal');
  await expect(reveal.getByRole('heading', { name: '量化結果', exact: true })).toBeFocused();
  await expect(reveal).toContainText('均衡建議'); await expect(reveal).toContainText('態勢：');
  await expect(confirm).toHaveCount(0); await expect(choices(page)).toHaveCount(0);
  await page.getByRole('button', { name: '照我的選擇繼續', exact: true }).click();
  await expect(title(page)).toHaveText(/^(第 2 手：|.*可以胡牌了|本局結束)/); await expect(title(page)).toBeFocused();
  await expect(reveal).toHaveCount(0);
});

test('只用鍵盤完成一手', async ({ page }) => {
  await page.goto(hand); await expect(title(page)).toHaveText(/^第 1 手：/);
  await page.getByRole('link', { name: '老手數據', exact: true }).focus();
  await page.keyboard.press('Tab'); await expect(stance(page, /^進攻/)).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(stance(page, /^攻守兼顧/)).toBeChecked();
  await page.keyboard.press('Tab'); await expect(choices(page).first()).toBeFocused();
  await page.keyboard.press('Space'); await page.keyboard.press('ArrowRight'); await expect(choices(page).nth(1)).toBeChecked();
  expect(await choices(page).nth(1).evaluate(input => { const style = getComputedStyle(input.nextElementSibling); return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 3; })).toBe(true);
  await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: '確定', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '量化結果', exact: true })).toBeFocused();
  const mine = page.getByRole('button', { name: '照我的選擇繼續', exact: true });
  for (let i = 0; i < 40 && !await mine.evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab');
  await expect(mine).toBeFocused(); await page.keyboard.press('Enter');
  await expect(title(page)).toHaveText(/^(第 2 手：|.*可以胡牌了|本局結束)/); await expect(title(page)).toBeFocused();
});

test('重新整理回到同一局；非法參數換成隨機新局；不寫入本機存檔', async ({ page }) => {
  await page.goto('/strategy.html?seed=20261224&from=key');
  await expect(title(page)).toHaveText(/^第 \d+ 手：/);
  const url = page.url(), before = [await title(page).textContent(), await tileNames(page)];
  await decide(page); await page.getByRole('button', { name: '照我的選擇繼續', exact: true }).click();
  await expect(page.locator('.drill-reveal')).toHaveCount(0); expect(page.url()).toBe(url);
  await page.reload(); await expect(title(page)).toHaveText(before[0]);
  expect(await tileNames(page)).toEqual(before[1]); expect(page.url()).toBe(url);
  await page.goto('/strategy.html?seed=%3Cscript%3E&from=start');
  await expect(page.locator('#drill-status')).toContainText('已換成隨機新局');
  await expect(title(page)).toHaveText(/^第 1 手：/); await expect(page).toHaveURL(/\?seed=[1-9]\d*&from=start$/);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('實際牌局案例：決定前不透露結局，之後可直接看對照，再到下一個案例', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize().width < 700 ? 320 : page.viewportSize().width, height: page.viewportSize().height });
  await page.goto('/strategy.html');
  await expect(page.locator('.drill-cases button')).toHaveCount(5);
  await page.getByRole('button', { name: /^1\. / }).click();
  await expect(title(page)).toHaveText(/^第 19 手：/); await expect(page).toHaveURL(/\?seed=16039&from=key$/);
  await expect(page.locator('#drill-status')).toContainText('案例：已經聽牌，一萬和三萬要丟一張');
  const ending = page.locator('.drill-ending'), skip = page.getByRole('button', { name: '直接看案例結局', exact: true });
  await expect(ending).toHaveCount(0); await expect(skip).toHaveCount(0);
  await stance(page, /^進攻/).check(); await page.getByRole('radio', { name: '一萬', exact: true }).first().check();
  await page.getByRole('button', { name: '確定', exact: true }).click(); await expect(ending).toHaveCount(0);
  await skip.click();
  await expect(title(page)).toHaveText(/^案例結局：/); await expect(title(page)).toBeFocused(); expect(await fits(page)).toBe(true);
  await expect(page.locator('.drill-proof')).toContainText('重洗 1,000 次'); await expect(page.locator('.drill-proof tbody tr').first()).toContainText('打一萬（均衡）【你的選擇】');
  await expect(ending.locator('tbody tr')).toHaveText([/均衡：打一萬【你的選擇】\+50你胡牌（.*二條）$/, /最攻：打三萬-40對席胡牌（你放槍三萬）/, /最守：打一筒0流局/]);
  await expect(ending).toContainText('單局結果看牌運');
  await page.getByRole('button', { name: '下一個案例', exact: true }).click();
  await expect(page).toHaveURL(/\?seed=496&from=key$/); await expect(title(page)).toHaveText(/^第 9 手：左席打出七萬/); await expect(ending).toHaveCount(0);
  // 照建議打完整局，結束畫面也要有同一份對照。
  for (let i = 0; !/^本局結束/.test(await title(page).textContent()); i++) {
    expect(i).toBeLessThan(40); const before = await title(page).textContent(), win = page.getByRole('button', { name: '胡牌', exact: true });
    if (await win.count()) await win.click();
    else { await decide(page); const balanced = page.getByRole('button', { name: '改照均衡建議繼續', exact: true }); await (await balanced.count() ? balanced : page.getByRole('button', { name: '照我的選擇繼續', exact: true })).click(); }
    await expect(title(page)).not.toHaveText(before);
  }
  await expect(title(page)).toHaveText('本局結束：你胡牌'); await expect(ending).toContainText(/吃後打一筒.*\+60/); expect(await fits(page)).toBe(true);
  // 一般牌局沒有案例對照。
  await page.goto(hand); await decide(page); await expect(skip).toHaveCount(0);
});

test('關鍵手題庫：揭曉後列出重洗實測與答題統計，可直接換下一題', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize().width < 700 ? 320 : page.viewportSize().width, height: page.viewportSize().height });
  await page.goto('/strategy.html'); await page.getByRole('button', { name: '從關鍵手開始', exact: true }).click();
  const measured = page.locator('.drill-reveal .drill-proof').first(), seen = new Set();
  for (const done of [1, 2]) {
    await expect(title(page)).toHaveText(/^第 \d+ 手：/); await expect(measured).toHaveCount(0); await expect(page.locator('.drill-reveal')).toHaveCount(0); seen.add(page.url());
    await decide(page); await expect(measured).toContainText(/均衡比.+平均多 \d+\.\d 分（誤差約 ±\d+\.\d）|每次都放槍：這局真的有人在等這張/); await expect(measured).toContainText('重洗 1,000 次');
    expect(await measured.locator('tbody tr').count()).toBeGreaterThanOrEqual(2); await expect(measured.locator('tbody tr').first()).toContainText('（均衡）');
    await expect(page.locator('.drill-reveal')).toContainText(`這次練了 ${done} 題`); expect(await fits(page)).toBe(true);
    // 判決寫出偏向時，統計也要列出來。
    if (/太拚|太保守|兩頭吃虧/.test(await page.locator('.drill-verdict').textContent())) await expect(page.locator('.drill-reveal')).toContainText(/有差距的 \d 題：/);
    await page.getByRole('button', { name: '下一題', exact: true }).click(); await expect(page.locator('.drill-reveal')).toHaveCount(0);
  }
  expect(seen.size).toBe(2);
});

test('題庫選了沒列入實測的牌，可以當場重洗自己的選擇', async ({ page }) => {
  await page.goto('/strategy.html?seed=25646&from=key'); await expect(title(page)).toHaveText(/^第 \d+ 手：/);
  await stance(page, /^防守/).check(); await page.getByRole('radio', { name: '五筒', exact: true }).first().check(); await page.getByRole('button', { name: '確定', exact: true }).click();
  await page.getByRole('button', { name: '重洗 200 次，實測我的選擇', exact: true }).click();
  await expect(page.locator('.drill-proof').nth(1).locator('tbody tr')).toHaveText([/（均衡）/, /打五筒【你的選擇】/], { timeout: 20_000 }); expect(await fits(page)).toBe(true);
});

test('精選實戰 26496 選打一條，揭曉後列出自己的重洗數據和原局結局', async ({ page }) => {
  await page.goto('/strategy.html?seed=26496&from=watch');
  await page.getByRole('button', { name: '直接看主題那一手', exact: true }).click();
  const proof = page.locator('.drill-proof');
  await expect(proof).toHaveCount(0);
  await page.getByRole('button', { name: '打一條', exact: true }).click();
  await expect(proof.locator('tbody tr')).toHaveText(['打四條0%0%-8.9', '打二筒0%100%-40.0', '打一條【你的選擇】0%0%-8.9']);
  await expect(proof).toContainText('打一條，流局，0 分');
  await expect(proof).toContainText('打一條是 18.2%');
  expect(await fits(page)).toBe(true);
});

test('精選實戰選完後，成效緊接在作答結果下面，不必滑過整段解說', async ({ page }) => {
  await page.goto('/strategy.html?seed=1144&from=watch'); await page.getByRole('button', { name: '直接看主題那一手', exact: true }).click();
  await page.locator('.drill-key .drill-actions button').first().click();
  const order = await page.locator('.drill-key').evaluate(key => [...key.children].map(e => e.className || e.textContent));
  expect(order.indexOf('drill-proof')).toBe(order.indexOf('drill-verdict') + 2); expect(order.indexOf('drill-proof')).toBeLessThan(order.indexOf('牌效怎麼看'));
});

test('選錯的題目每五題重出一次，並標明剛才選錯過', async ({ page }) => {
  await page.addInitScript(() => { const real = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1 ? a.fill(8) : real(a); });
  await page.goto('/strategy.html'); await page.getByRole('button', { name: '從關鍵手開始', exact: true }).click();
  const missed = [], seedOf = () => new URL(page.url()).searchParams.get('seed');
  for (let i = 0; i < 5; i++) {
    await expect(title(page)).toHaveText(/^第 \d+ 手：/); await expect(page.locator('#drill-status')).not.toContainText('剛才選錯過'); const seed = seedOf();
    await decide(page); if (/算(太拚|太保守|兩頭吃虧)/.test(await page.locator('.drill-verdict').textContent())) missed.push(seed);
    await page.getByRole('button', { name: '下一題', exact: true }).click(); await expect(page.locator('.drill-reveal')).toHaveCount(0);
  }
  expect(missed.length).toBeGreaterThan(0); await expect(title(page)).toHaveText(/^第 \d+ 手：/);
  await expect(page.locator('#drill-status')).toContainText('這題剛才選錯過，再想一次。'); expect(seedOf()).toBe(missed[0]);
});

test('題庫抽到案例的牌局仍當題目，從案例清單進去才是案例', async ({ page }) => {
  // 固定亂數，第一題必定抽到種子 16039，也就是案例 1。
  const draw = BANK.findIndex(b => b.seed === 16039) + BANK.length - 1;
  await page.addInitScript(n => { const real = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = a => a instanceof Uint32Array && a.length === 1 ? a.fill(n) : real(a); }, draw);
  await page.goto('/strategy.html'); await page.getByRole('button', { name: '從關鍵手開始', exact: true }).click();
  await expect(title(page)).toHaveText(/^第 \d+ 手：/); expect(page.url()).toContain('seed=16039&from=key'); await decide(page);
  const skip = page.getByRole('button', { name: '下一題', exact: true }), ending = page.getByRole('button', { name: '直接看案例結局', exact: true });
  await expect(skip).toBeVisible(); await expect(ending).toHaveCount(0);
  await skip.click(); await expect(page.locator('.drill-reveal')).toHaveCount(0); await expect(title(page)).toHaveText(/^第 \d+ 手：/); expect(page.url()).not.toContain('seed=16039&');
  await page.goto('/strategy.html'); await page.getByRole('button', { name: /已經聽牌，一萬和三萬要丟一張/ }).click();
  await expect(title(page)).toHaveText(/^第 \d+ 手：/); expect(page.url()).toContain('seed=16039&from=key'); await decide(page);
  await expect(ending).toBeVisible(); await expect(skip).toHaveCount(0);
});

test('整局走到結束可看小計、重看與重練，全程不左右捲動', async ({ page }) => {
  test.setTimeout(120_000);
  const original = page.viewportSize();
  await page.setViewportSize({ width: original.width < 700 ? 320 : original.width, height: original.height });
  await page.goto(hand); expect(await fits(page)).toBe(true);
  await expect(title(page)).toHaveText(/^第 1 手：/); const first = await tileNames(page);
  let hands = 0;
  for (; !/^本局結束/.test(await title(page).textContent()); hands++) {
    expect(hands).toBeLessThan(80);
    const before = await title(page).textContent(), win = page.getByRole('button', { name: '胡牌', exact: true });
    if (await win.count()) await win.click();
    else {
      for (const box of await page.locator('.drill-tile, .drill-option, #drill button').evaluateAll(all => all.map(el => { const r = el.getBoundingClientRect(); return [r.width, r.height]; })))
        expect(Math.min(...box)).toBeGreaterThanOrEqual(40);
      // 前三手刻意選第一個選項，確保小計裡有自己的選擇；之後照均衡建議走。
      await decide(page); expect(await fits(page)).toBe(true);
      const balanced = page.getByRole('button', { name: '改照均衡建議繼續', exact: true });
      await (hands >= 3 && await balanced.count() ? balanced : page.getByRole('button', { name: '照我的選擇繼續', exact: true })).click();
    }
    await expect(title(page)).not.toHaveText(before);
  }
  expect(hands).toBeGreaterThan(3); await expect(title(page)).toBeFocused(); expect(await fits(page)).toBe(true);
  await expect(page.locator('#drill')).toContainText(/合計比均衡少 \d+\.\d 分/);
  await expect(page.locator('.drill-replay summary').first()).toHaveText(/^第 \d+ 手：你選.+，差 \d+\.\d 分（(太拚|太保守|兩頭吃虧)）$/);
  const details = page.locator('.drill-replay');
  for (let i = 0; i < await details.count(); i++) { await details.nth(i).locator('summary').click(); expect(await fits(page)).toBe(true); }
  // 本局結束後，可以當場重洗實測自己選過的手。
  await page.getByRole('button', { name: '重洗 200 次，實測我的選擇', exact: true }).first().click();
  await expect(details.first().locator('.drill-proof tbody tr')).toHaveText([/（均衡）/, /【你的選擇】/], { timeout: 60_000 }); await expect(details.first().locator('.drill-proof .drill-verdict')).toContainText(/分/); expect(await fits(page)).toBe(true);
  await expect(page.locator('.drill-ledger tbody tr')).not.toHaveCount(0);
  await page.getByRole('button', { name: '同一局重練', exact: true }).click();
  await expect(title(page)).toHaveText(/^第 1 手：/); expect(await tileNames(page)).toEqual(first);
});

test('精選實戰：清單列出固定牌局，播放停在關鍵抉擇，可前後逐步看與跳到主題', async ({ page }) => {
  test.setTimeout(60_000);
  const original = page.viewportSize();
  await page.setViewportSize({ width: original.width < 700 ? 320 : original.width, height: original.height });
  const control = name => page.locator('.drill-watch-bar').getByRole('button', { name, exact: true }), caption = page.locator('.drill-caption'), key = page.locator('.drill-key'), heading = key.getByRole('heading', { level: 3 }).first();
  await page.goto('/strategy.html'); await page.getByRole('button', { name: '看精選實戰', exact: true }).click();
  await expect(title(page)).toHaveText('精選實戰'); await expect(title(page)).toBeFocused(); expect(await fits(page)).toBe(true);
  const cards = page.locator('.drill-gallery > li'); await expect(cards).toHaveCount(25);
  // 還沒看過的局不能從標籤或防守數字看出答案。
  for (const tag of await page.locator('.drill-tag').allTextContents()) expect(tag).toMatch(/^(要丟哪一張|要不要吃碰|冒險還是避開)$/);
  await expect(page.locator('.drill-gallery')).not.toContainText('危險牌當場放槍');
  await expect(cards.filter({ hasText: '右席打出八條，手上正好一對' })).toContainText(/選對這一手，平均多 69\.5 分（誤差約 ±7\.1）.*30,000 局裡有 [\d,]+ 次類似情況.*平均多 \d+\.\d 分/);
  await page.getByRole('button', { name: '看這一局：右席打出八條，手上正好一對', exact: true }).click();
  await expect(title(page)).toHaveText('右席打出八條，手上正好一對'); await expect(title(page)).toBeFocused(); await expect(page).toHaveURL(/\?seed=54&from=watch$/);
  await expect(control('上一步')).toBeDisabled(); await expect(key).toHaveCount(0); await expect(page.getByRole('region', { name: /^示範家・/ })).toBeVisible();
  // 只公開示範家的手牌，其他三家只有張數；結局與說明要到主題那一手才出現。
  await expect(page.locator('.drill-shown')).toHaveCount(1); await expect(page.locator('.drill-player', { hasText: '暗牌' })).toHaveCount(3); await expect(page.locator('#drill')).not.toContainText('先聽比較快');
  const first = await caption.textContent();
  await control('播放').click(); await expect(caption).not.toHaveText(first); await control('暫停').click();
  const paused = await caption.textContent(); await page.waitForTimeout(1500); await expect(caption).toHaveText(paused);
  await control('上一步').click(); await expect(caption).not.toHaveText(paused); await control('下一步').click(); await expect(caption).toHaveText(paused);
  // 播到關鍵抉擇會自己停，焦點留在播放鍵。
  await control('下一個關鍵抉擇').click(); await expect(key).toHaveCount(1); await control('上一步').click(); await expect(key).toHaveCount(0);
  await control('播放').click(); await expect(key).toHaveCount(1); await expect(control('播放')).toBeFocused(); await expect(heading).toBeInViewport();
  await expect(caption).toHaveText(/^關鍵抉擇 1／1・/); const stopped = await caption.textContent(); await page.waitForTimeout(1500); await expect(caption).toHaveText(stopped);
  await expect(page.locator('.drill-proof')).toHaveCount(0);
  await page.getByRole('button', { name: '直接看主題那一手', exact: true }).press('Enter');
  // 主題那一手先選再看：選之前不透露示範家的決定與成效。
  await expect(heading).toHaveText('關鍵抉擇 1／1：換你選'); await expect(heading).toBeFocused(); await expect(control('下一個關鍵抉擇')).toBeDisabled(); await expect(caption).toHaveText(/先選你的打法$/);
  await expect(page.locator('.drill-proof, .drill-verdict')).toHaveCount(0); await expect(page.locator('#drill')).not.toContainText('示範家決定'); expect(await fits(page)).toBe(true);
  await key.getByRole('button', { name: '過', exact: true }).press('Enter');
  await expect(heading).toHaveText('關鍵抉擇 1／1：吃碰還是放過'); await expect(heading).toBeFocused(); await expect(key).toContainText('你選的是過，看看下面差在哪裡。');
  await expect(key.locator('.drill-verdict')).toHaveText(/^示範家決定：碰/);
  await expect(key.locator('.drill-candidate')).toHaveText([/碰後打九筒（示範家的選擇）.*聽牌，有效牌 2 種 5 張/, /過（另一個選擇）.*有效牌 6 種 15 張/]);
  await expect(page.locator('.drill-proof tbody tr')).toHaveText(['碰後打九筒70%8%+70.7', '過【你的選擇】31%9%+1.2']); await expect(page.locator('.drill-proof')).toContainText(/這局實際結局：碰後打九筒，示範家自摸，\+190 分；過，右席胡牌（.*六萬），0 分。/); await expect(page.locator('.drill-proof')).toContainText('胡牌率估計從 32.8% 升到 57.6%');
  await expect(key.locator('.strategy-section')).toContainText('三家威脅'); expect(await fits(page)).toBe(true);
  for (const box of await page.locator('#drill button').evaluateAll(all => all.map(el => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); }))) expect(box).toBeGreaterThanOrEqual(40);
  for (let i = 0; !await control('下一步').isDisabled(); i++) { expect(i).toBeLessThan(80); await control('下一步').press('Enter'); }
  await expect(control('上一步')).toBeFocused(); await expect(caption).toHaveText('本局結束：示範家自摸'); expect(await fits(page)).toBe(true);
  await page.reload(); await expect(caption).toHaveText(first); await expect(title(page)).toHaveText('右席打出八條，手上正好一對');
  await page.getByRole('button', { name: '回精選清單', exact: true }).click(); await expect(title(page)).toHaveText('精選實戰'); await expect(page).toHaveURL(/\/strategy\.html$/);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('該衝還是該退：開頭有實測通則，作答後標出這一手落在哪一格', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 }); await page.goto('/strategy.html');
  const section = page.locator('.drill-proof', { has: page.getByRole('heading', { name: '該衝還是該退？', exact: true }) }), rows = section.locator('table').first().locator('tbody tr');
  await expect(rows.first()).toBeHidden(); await expect(section.locator('summary')).toContainText('聽牌了就衝'); await section.locator('summary').focus(); await page.keyboard.press('Enter'); await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveText([/^2～5%衝 \+\d+衝 \+\d+衝 \+\d+$/, /^5～10%衝 \+\d+衝 \+\d+差不多$/, /^10～20%衝 \+\d+衝 \+\d+退 \+\d+$/, /^20% 以上衝 \+\d+退 \+\d+退 \+\d+$/]); expect(await section.locator('.strategy-scroll').first().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const claim = page.locator('.drill-proof', { has: page.getByRole('heading', { name: '該不該吃碰？', exact: true }) }); await expect(claim.locator('tbody tr')).toHaveText(['就聽牌', '差一張', '差兩張', '差三張以上'].map(name => new RegExp(`^${name}吃碰 \\+\\d+過 \\+\\d+$`)));
  await expect(section.locator('table').nth(1).locator('tbody tr')).toHaveCount(7); await expect(section).not.toContainText('NaN'); expect(await fits(page)).toBe(true);
  // 固定題目：衝或退、吃碰、兩者都不適用各一題；從題庫隨機抽會抽到不同的說明。
  for (const [seed, rule] of [[194, /衝還是退：衝是.+（放槍率 .+），退是.+同類情況實測 [\d,]+ 次/], [34433, /該不該吃碰：.+聽牌.+同類情況實測 [\d,]+ 次/], [55957, null]]) {
    await page.goto(`/strategy.html?seed=${seed}&from=key`); const form = page.locator('#drill form'), reveal = page.locator('.drill-reveal');
    await form.locator('input[name=stance]').first().check({ force: true }); await form.locator('button[aria-pressed], input[type=radio]:not([name=stance])').first().click({ force: true }); await page.getByRole('button', { name: '確定', exact: true }).click();
    await expect(reveal).toContainText('量化結果'); if (rule) await expect(reveal).toContainText(rule); else await expect(reveal).not.toContainText('同類情況實測'); expect(await fits(page)).toBe(true);
  }
});

test('精選實戰：主題以外的每次停下都列出重洗成效，示範家選差了也照實寫', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 }); const heading = page.locator('.drill-key h3').first(), proof = page.locator('.drill-proof'), next = page.getByRole('button', { name: '下一個關鍵抉擇', exact: true });
  await page.goto('/strategy.html?seed=1144&from=watch');
  for (const order of ['1／3', '2／3']) {
    await next.press('Enter'); await expect(heading).toHaveText(new RegExp(`^關鍵抉擇 ${order}：`)); await expect(heading).toBeFocused();
    await expect(proof).toContainText(/均衡比.+平均多 \d+\.\d 分（誤差約 ±\d+\.\d）/); await expect(proof).toContainText('重洗 1,000 次'); await expect(proof.locator('tbody tr')).toHaveCount(2); expect(await fits(page)).toBe(true);
  }
  await next.press('Enter'); await expect(heading).toHaveText('關鍵抉擇 3／3：換你選'); await expect(proof).toHaveCount(0);
  await page.goto('/strategy.html?seed=253&from=watch'); await next.click();
  await expect(proof).toContainText(/事後看，打六萬比較好：重洗後平均多 \d+\.\d 分/); await expect(proof).not.toContainText('均衡比'); expect(await fits(page)).toBe(true);
});

test('精選實戰：每一局都打得開主題那一手；清單外的局號回到清單；離開後自己打仍稱「你」', async ({ page }) => {
  test.setTimeout(90000); // 連開 25 局，單獨跑就要 20 秒以上，預設 30 秒在忙碌時不夠。
  await page.setViewportSize({ width: 320, height: 800 }); await page.goto('/strategy.html?seed=1&from=watch');
  await expect(title(page)).toHaveText('精選實戰'); await expect(page.locator('#drill-status')).toContainText('不在精選清單裡');
  const names = await page.locator('.drill-gallery h3').allTextContents();
  for (const [i, name] of names.entries()) {
    if (!i) await page.getByRole('button', { name: `看這一局：${name}`, exact: true }).click(); else { await page.locator('.drill-cases button').last().click(); while (!await page.getByRole('button', { name: '下一局精選', exact: true }).count()) await page.getByRole('button', { name: '下一步', exact: true }).click(); await page.getByRole('button', { name: '下一局精選', exact: true }).click(); }
    await expect(title(page)).toHaveText(name); await page.getByRole('button', { name: '直接看主題那一手', exact: true }).click();
    const picks = page.locator('.drill-key .drill-actions button'), labels = await picks.allTextContents();
    await picks.first().click();
    const rows = await page.locator('.drill-proof tbody th').allTextContents();
    expect(rows.filter(s => s.includes('【你的選擇】'))).toEqual([labels[0] + '【你的選擇】']);
    expect(rows.map(s => s.replace('【你的選擇】', '')).sort()).toEqual(labels.sort());
    expect(await fits(page)).toBe(true);
  }
  await page.getByRole('button', { name: '回精選清單', exact: true }).click(); await expect(page.locator('#drill .drill-verdict')).toContainText('這次看過 25 局');
  const cards = page.locator('.drill-gallery > li');
  // 防守類改看危險牌當場放槍的比例，不拿灌水的平均分差當成效。
  await expect(cards.filter({ hasText: '避開危險牌' }).first()).toContainText('危險牌當場放槍 17%，示範家的選法只有 0%'); await expect(cards.filter({ hasText: '避開危險牌' }).first()).not.toContainText('選對這一手');
  await expect(page.locator('.drill-tag', { hasText: /・看過，選(一樣|不同)$/ })).toHaveCount(25); expect(await fits(page)).toBe(true); await page.getByRole('button', { name: '換開始方式', exact: true }).click(); await expect(title(page)).toHaveText('怎麼開始？');
  await page.getByRole('button', { name: '從第一手開始', exact: true }).click(); await expect(title(page)).toHaveText(/^第 1 手：/);
  await expect(page.getByRole('region', { name: /^你・/ })).toBeVisible(); await expect(page.locator('#drill')).not.toContainText('示範家');
});
