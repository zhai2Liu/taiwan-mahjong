import { test, expect } from '@playwright/test';
import { middleStory } from '../../dist/middle-story.js';
import { MIDDLE_KEY, emptyMiddle, encodeMiddle } from '../../dist/middle-progress.js';

const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.lessons, MIDDLE_KEY);
const raw = page => page.evaluate(key => localStorage.getItem(key), MIDDLE_KEY);
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function play(page, inView = false) {
  for (let i = 0; i < 150; i++) {
    if (await page.locator('.finish').count()) return;
    const glow = page.locator('.beat .glow'), b = await glow.count() ? glow.first() : page.locator('[data-focus="story-next"]');
    if (inView && await page.locator('[data-focus="story-back"]').count()) await expect(b).toBeInViewport({ ratio: 1 });
    await b.click();
  }
  throw new Error('走不完');
}
test('中手十課只點發亮的地方就能走完，集滿大四喜；進度重載仍在，不動其他存檔', async ({ page }) => {
  test.setTimeout(90_000); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 320, height: 844 });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('tw16:learn:v2', 'beginner-sentinel')); await page.goto('/middle.html');
  await expect(page.locator('#lesson-nav button')).toHaveCount(10); await expect(page.locator('.collection .back')).toHaveCount(17);
  for (const [i, lesson] of middleStory.entries()) {
    await expect(page.locator('#lesson h2')).toHaveText(`第${i + 9}課：${lesson.title}`); await play(page, true); expect(await fits(page), `第${i + 9}課`).toBe(true);
    await expect.poll(async () => (await saved(page))?.[i]).toEqual({ read: true, guided: true, independent: false });
    if (i < 9) await page.getByRole('button', { name: `下一課：${middleStory[i + 1].title}`, exact: true }).click();
  }
  await expect(page.locator('.finish h3')).toHaveText('大四喜，胡啦！'); await expect(page.locator('.collection .back')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /每手推敲/ })).toHaveAttribute('href', './strategy.html'); await expect(page.getByRole('link', { name: /老手數據：/ })).toHaveAttribute('href', './expert.html');
  await page.reload(); await expect(page.locator('#learning-progress')).toContainText('17 張全部到齊'); expect(await page.evaluate(() => localStorage.getItem('tw16:learn:v2'))).toBe('beginner-sentinel'); expect(errors).toEqual([]);
});
test('每一步在 320 像素都不溢出、按鈕夠大、沒有考題字樣；小抄對得上課次', async ({ page }) => {
  test.setTimeout(60_000); await page.setViewportSize({ width: 320, height: 844 }); await page.goto('/middle.html');
  for (const [i, lesson] of middleStory.entries()) for (const j of lesson.beats.keys()) {
    await page.evaluate(h => { location.hash = h; }, `#${i + 9}-${j + 1}`); const name = `第${i + 9}課第${j + 1}步`;
    await expect(page.locator('#lesson h2')).toContainText(`第${i + 9}課`); await expect(page.locator('.beat')).toHaveAttribute('aria-label', `第 ${j + 1} 步`);
    // 全部點開後最寬，也要放得下。
    while (await page.locator('.beat .glow').count()) await page.locator('.beat .glow').first().click();
    expect(await fits(page), name).toBe(true); expect(await page.locator('#lesson button:visible').evaluateAll(bs => bs.filter(b => b.getBoundingClientRect().height < 44).length), name).toBe(0);
    await expect(page.locator('.beat')).not.toContainText(/答對|答錯|再想想|第 \d+ 題/);
  }
  await page.getByText('這一課的小抄（想查細節再打開）').click(); await expect(page.locator('.lesson-section h3').first()).toContainText('自己要打牌時');
});
test('舊的「自己試」紀錄照算並保留；壞檔不覆寫，重新收集要確認；別頁更新不蓋掉', async ({ page, context }) => {
  const old = emptyMiddle(); old[0] = { read: true, guided: false, independent: true }; old[1] = { read: true, guided: false, independent: false };
  await page.goto('/middle.html'); await page.evaluate(([k, v]) => localStorage.setItem(k, v), [MIDDLE_KEY, encodeMiddle(old)]); await page.reload();
  await expect(page.locator('#lesson h2')).toContainText('第10課'); await expect(page.locator('#learning-progress')).toContainText('已完成 1／10 課');
  await play(page); await expect.poll(async () => (await saved(page))[1].guided).toBe(true); expect((await saved(page))[0]).toEqual(old[0]);
  const other = await context.newPage(), newer = encodeMiddle(old.map((p, i) => i === 5 ? { read: true, guided: true, independent: false } : p)); await other.goto('/'); await other.evaluate(([k, v]) => localStorage.setItem(k, v), [MIDDLE_KEY, newer]); await page.bringToFront(); // 玩家會切回這頁才操作；留在背景分頁點擊，偶爾會卡到逾時。
  await expect(page.locator('#save-notice')).toContainText('另一個分頁'); await page.evaluate(() => { location.hash = '#11-1'; }); await play(page); expect(await raw(page)).toBe(newer);
  page.on('dialog', d => d.accept()); await page.evaluate(k => localStorage.setItem(k, '{broken'), MIDDLE_KEY); await page.reload();
  await expect(page.locator('#save-notice')).toContainText('原本的內容沒有動'); await play(page); expect(await raw(page)).toBe('{broken');
  await page.getByRole('button', { name: '重新開始收集', exact: true }).click(); await expect.poll(() => raw(page)).toBe(encodeMiddle(emptyMiddle()));
});
test('新手與中手課程互相連得到，首頁也有入口', async ({ page }) => {
  await page.goto('/'); await page.getByRole('link', { name: '中手課程（第9–18課）', exact: true }).click(); await expect(page).toHaveURL(/middle\.html/);
  await page.getByRole('link', { name: '新手課程（第1–8課）', exact: true }).click(); await expect(page).toHaveURL(/learn\.html/); expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: '中手課程（第9–18課）', exact: true }).click(); await expect(page).toHaveURL(/middle\.html/);
  await page.getByRole('link', { name: '老手數據', exact: true }).click(); await expect(page).toHaveURL(/expert\.html$/);
  await page.getByRole('link', { name: '中手課程', exact: true }).click(); await expect(page).toHaveURL(/middle\.html/);
  await page.goto('/'); await page.getByRole('link', { name: '老手數據', exact: true }).click(); await expect(page).toHaveURL(/expert\.html$/);
});
