import { test, expect } from '@playwright/test';
import { LEARN_KEY, LEGACY_LEARN_KEY, LEGACY_COURSE_VERSION, emptyProgress, markLesson, encodeLearningProgress } from '../../dist/learning-progress.js';
import { storyLessons } from '../../dist/beginner-story.js';

const others = { 'tw16:TW16-CLASSIC-v1:save': 'game-sentinel', 'tw16:practice:v1': 'hand-sentinel', 'tw16:review:v2': 'review-sentinel', 'tw16:trial:v1': 'trial-sentinel', 'tw16:learn:round:v1': 'round-sentinel', 'tw16:learn:middle:v1': 'middle-sentinel' };
const seed = (page, data) => page.addInitScript(data => { for (const [k, v] of Object.entries(data)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, data);
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), LEARN_KEY);
const values = page => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** 只做一件事：有發亮的就點發亮的，沒有就按繼續。完全不看題目也能走完。 */
async function playLesson(page, lesson, act = b => b.click()) {
  for (let i = 0; i < 150; i++) {
    if (await page.locator('.finish').count()) return;
    const glow = page.locator('.beat .glow');
    await act(await glow.count() ? glow.first() : page.locator('[data-focus="story-next"]'));
  }
  throw new Error(`第${lesson}課走不完`);
}

test('只點發亮的地方就能連續走完八課，集滿大三元；不動其他存檔，窄畫面不溢出', async ({ page }) => {
  test.setTimeout(90_000); await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await seed(page, others); await page.setViewportSize({ width: 320, height: 844 }); await page.goto('/learn.html');
  await expect(page.locator('#lesson-nav button')).toHaveCount(8); await expect(page.locator('.collection .back')).toHaveCount(17);
  for (let i = 0; i < 8; i++) {
    await expect(page.locator('#lesson h2')).toHaveText(`第${i + 1}課：${storyLessons[i].title}`);
    await playLesson(page, i + 1, async b => { if (await page.locator('[data-focus="story-back"]').count()) await expect(b).toBeInViewport({ ratio: 1 }); await b.click(); }); expect(await fits(page), `第${i + 1}課`).toBe(true);
    await expect.poll(async () => (await stored(page))?.lessons[i].guided).toBe(true);
    if (i === 6) await expect(page.locator('.teaser')).toContainText('再收集 3 張');
    if (i < 7) await page.getByRole('button', { name: `下一課：${storyLessons[i + 1].title}`, exact: true }).click();
  }
  await expect(page.locator('.finish h3')).toHaveText('大三元，胡啦！'); await expect(page.locator('.collection .back')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '上桌打一場！', exact: true })).toHaveAttribute('href', './');
  const after = await values(page); expect(Object.fromEntries(Object.keys(others).map(k => [k, after[k]]))).toEqual(others);
  expect(Object.keys(after).sort()).toEqual([...Object.keys(others), LEARN_KEY].sort()); expect(errors).toEqual([]);
});
for (const [done, remaining] of [[[], 15], [[7], 12], [[0, 1, 2, 3, 4, 5, 7], 0]]) {
  test(`跳課完成第七課後再重玩，提示和未領的 ${remaining} 張牌一致`, async ({ page }) => {
    let p = emptyProgress();
    for (const i of done) p = markLesson(p, i, 'independent');
    await seed(page, { [LEARN_KEY]: encodeLearningProgress(p) });
    await page.goto('/learn.html#7-11');
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await page.reload();
      await playLesson(page, 7);
      await expect.poll(async () => (await stored(page)).lessons[6].guided).toBe(true);
      await expect(page.locator('.collection .back')).toHaveCount(remaining);
      await expect(page.locator('.teaser')).toContainText(remaining ? `再收集 ${remaining} 張` : '集滿 17 張');
      await expect(page.locator('.teaser')).not.toContainText('最後三張');
    }
  });
}
test('每一步在 320 像素都不溢出，按鈕夠大，沒有錯答字樣', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 }); await page.goto('/learn.html');
  for (const [i, lesson] of storyLessons.entries()) for (const j of lesson.beats.keys()) {
    await page.evaluate(h => { location.hash = h; }, `#${i + 1}-${j + 1}`);
    await expect(page.locator('.beat')).toHaveAttribute('aria-label', `第 ${j + 1} 步`); await expect(page.locator('#lesson h2')).toContainText(`第${i + 1}課`);
    expect(await fits(page), `第${i + 1}課第${j + 1}步`).toBe(true);
    expect(await page.locator('#lesson button:visible').evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().height < 44).length), `第${i + 1}課第${j + 1}步`).toBe(0);
    await expect(page.locator('.beat')).not.toContainText(/答對|答錯|再想想|第 \d+ 題/);
  }
});
test('全程鍵盤：焦點自動落在下一個該按的地方', async ({ page }) => {
  await page.goto('/learn.html'); await page.locator('[data-focus="story-next"]').focus();
  await playLesson(page, 1, async b => { await expect(b).toBeFocused(); await page.keyboard.press('Enter'); });
  await expect(page.locator('.finish h3')).toBeFocused();
});
test('重新整理回到同一步；壞網址不出錯；兩條路都點開看才往下；跳課不用確認', async ({ page }) => {
  await page.goto('/learn.html#8-6'); await page.reload(); await expect(page.locator('.beat')).toHaveAttribute('aria-label', '第 6 步');
  await page.getByRole('button', { name: '看「過」會發生什麼', exact: true }).click(); await expect(page.locator('.peek')).toContainText('50 分'); await expect(page.getByRole('button', { name: '繼續', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '看「自摸」怎麼收錢', exact: true }).click(); await page.getByRole('button', { name: '繼續', exact: true }).click(); await expect(page.locator('.beat')).toHaveAttribute('aria-label', '第 7 步');
  await page.getByRole('button', { name: /^第3課/ }).click(); await expect(page).toHaveURL(/#3-1$/);
  await page.goto('/learn.html#9-99'); await expect(page.locator('#lesson h2')).toContainText('第1課');
  await page.evaluate(() => { location.hash = '#2-99'; }); await expect(page.locator('.beat')).toHaveAttribute('aria-label', '第 6 步');
});
test('舊的完成紀錄照算並保留原值；跳著上時提醒還差哪一課；音效設定記得住', async ({ page }) => {
  let p = emptyProgress(); for (const i of [0, 1, 3, 4, 5, 6]) p = markLesson(p, i, 'independent');
  await seed(page, { [LEARN_KEY]: encodeLearningProgress(p) }); await page.goto('/learn.html');
  await expect(page.locator('#lesson h2')).toContainText('第3課'); await expect(page.locator('#learning-progress')).toContainText('已完成 6／8 課');
  await page.getByRole('button', { name: '音效：開', exact: true }).click(); await page.goto('/learn.html#8-8'); await expect(page.getByRole('button', { name: '音效：關', exact: true })).toBeVisible();
  await page.locator('[data-focus="story-next"]').click(); await expect(page.locator('.teaser')).toContainText('還差第3課');
  await expect.poll(async () => (await stored(page)).lessons[7]).toEqual({ read: true, guided: true, independent: false });
  expect((await stored(page)).lessons[0]).toEqual({ read: true, guided: false, independent: true });
  await page.getByRole('button', { name: '去第3課', exact: true }).click(); await expect(page.locator('#lesson h2')).toContainText('第3課');
});
test('舊三課紀錄可帶入，原檔不動', async ({ page }) => {
  const old = JSON.stringify({ schemaVersion: 1, courseVersion: LEGACY_COURSE_VERSION, rulesVersion: 'TW16-CLASSIC-v1', lessons: [{ read: true, guided: true, independent: false }, { read: true, guided: false, independent: false }, { read: false, guided: false, independent: false }] });
  await seed(page, { [LEGACY_LEARN_KEY]: old }); await page.goto('/learn.html');
  await page.getByRole('button', { name: '帶入舊進度', exact: true }).click(); await expect(page.locator('#learning-progress')).toContainText('已完成 1／8 課');
  expect((await values(page))[LEGACY_LEARN_KEY]).toBe(old); expect((await stored(page)).lessons[1]).toEqual({ read: true, guided: false, independent: false });
});
test('保存失敗可重試且離開前提醒；別頁更新與壞檔都不覆寫，重新收集要確認', async ({ page, context }) => {
  await page.goto('/learn.html#1-9');
  await page.evaluate(key => { const set = Storage.prototype.setItem; window.restore = () => { Storage.prototype.setItem = set; }; Storage.prototype.setItem = function (k, v) { if (k === key) throw new DOMException('quota', 'QuotaExceededError'); return set.call(this, k, v); }; }, LEARN_KEY);
  await playLesson(page, 1); await expect(page.locator('#save-notice')).toContainText('沒有保存成功');
  const guarded = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
  expect(await guarded()).toBe(true);
  await page.evaluate(() => window.restore()); await page.getByRole('button', { name: '再存一次', exact: true }).click();
  await expect(page.locator('#save-notice')).toHaveText('已保存。'); expect(await guarded()).toBe(false);
  const other = await context.newPage(); await other.goto('/'); const newer = encodeLearningProgress(markLesson(emptyProgress(), 4, 'guided'));
  await other.evaluate(({ key, newer }) => localStorage.setItem(key, newer), { key: LEARN_KEY, newer });
  await expect(page.locator('#save-notice')).toContainText('另一個分頁');
  await page.evaluate(() => { location.hash = '#2-6'; }); await page.getByRole('button', { name: '完成這一課！', exact: true }).click();
  await expect(page.locator('.finish')).toBeVisible(); expect((await values(page))[LEARN_KEY]).toBe(newer);
  await page.evaluate(key => localStorage.setItem(key, '{broken'), LEARN_KEY); page.on('dialog', d => d.accept()); await page.reload();
  await expect(page.locator('#save-notice')).toContainText('進度壞了'); expect((await values(page))[LEARN_KEY]).toBe('{broken');
  await page.getByRole('button', { name: '重新開始收集', exact: true }).click(); await expect.poll(async () => (await stored(page).catch(() => null))?.lessons.every(l => !l.guided)).toBe(true);
});
for (const kind of ['帶入舊進度', '重新開始收集']) test(`${kind}等待寫入時課程先停住，期間不會弄丟完課紀錄`, async ({ page }) => {
  const old = JSON.stringify({ schemaVersion: 1, courseVersion: LEGACY_COURSE_VERSION, rulesVersion: 'TW16-CLASSIC-v1', lessons: Array.from({ length: 3 }, () => ({ read: true, guided: true, independent: false })) });
  if (kind === '帶入舊進度') await seed(page, { [LEGACY_LEARN_KEY]: old });
  await page.addInitScript(() => { const request = LockManager.prototype.request, gate = new Promise(r => { window.release = r; }); LockManager.prototype.request = async function (...args) { await gate; return request.apply(this, args); }; });
  page.on('dialog', d => d.accept()); await page.goto('/learn.html#8-8');
  if (kind === '重新開始收集') await page.getByText('進度工具', { exact: true }).click();
  await page.getByRole('button', { name: kind, exact: true }).click();
  await expect(page.locator('#lesson')).toHaveJSProperty('inert', true);
  await page.locator('[data-focus="story-next"]').click({ force: true, timeout: 1000 }).catch(() => {}); await expect(page.locator('.beat')).toBeVisible();
  await page.evaluate(() => window.release()); await expect(page.locator('#lesson')).toHaveJSProperty('inert', false);
  await page.locator('[data-focus="story-next"]').click(); await expect.poll(async () => (await stored(page))?.lessons[7].guided).toBe(true);
  expect((await stored(page)).lessons.filter(l => l.guided).length).toBe(kind === '帶入舊進度' ? 4 : 1);
});
test('保存還沒寫完時按重新讀取，不會把完課紀錄換回舊的', async ({ page }) => {
  await page.addInitScript(() => { const request = LockManager.prototype.request, gate = new Promise(r => { window.release = r; }); LockManager.prototype.request = async function (...args) { await gate; return request.apply(this, args); }; });
  page.on('dialog', d => d.accept()); await page.goto('/learn.html#8-8'); await page.locator('[data-focus="story-next"]').click(); await expect(page.locator('.finish')).toBeVisible();
  await page.getByText('進度工具', { exact: true }).click(); await page.getByRole('button', { name: '重新讀取', exact: true }).click(); await expect(page.locator('#learning-progress')).toContainText('已完成 1／8 課');
  await page.evaluate(() => window.release()); await expect(page.locator('#save-notice')).toHaveText('已保存。'); expect((await stored(page)).lessons[7].guided).toBe(true);
});
