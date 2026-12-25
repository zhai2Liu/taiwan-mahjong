import { test, expect } from '@playwright/test';
import { middleLessons } from '../../dist/middle-content.js';
import { tilesOf } from '../../dist/lesson-sections.js';
import { tileName } from '../../dist/view.js';
import { MIDDLE_KEY, emptyMiddle, encodeMiddle } from '../../dist/middle-progress.js';

const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.lessons, MIDDLE_KEY);
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
async function answer(page, q) {
  if (q.choices) await click(page, q.choices[q.answer]);
  else if (q.discard) await page.getByRole('button', { name: `打出${tileName(tilesOf(q.discard)[0])}`, exact: true }).first().click();
  else { for (const k of tilesOf(q.picks)) await click(page, tileName(k)); await click(page, '確認'); }
  await expect(page.locator('#lesson-feedback')).toContainText('答對了');
}
test('中手十課：圖解、兩輪練習都走得完，進度保存後重載仍在', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', e => errors.push(e.message)); await page.goto('/middle.html');
  for (const [i, lesson] of middleLessons.entries()) {
    await expect(page.getByRole('heading', { level: 2, name: `第${i + 9}課：${lesson.title}`, exact: true })).toBeVisible();
    await expect(page.locator('.lesson-section')).toHaveCount(lesson.sections.length); expect(await fits(page)).toBe(true);
    for (const [start, round] of [['一起做三題', lesson.demo], ['自己試三題', lesson.again]]) {
      await click(page, start);
      for (const [n, q] of round.entries()) { expect(await fits(page)).toBe(true); await answer(page, q); await click(page, n < 2 ? '下一題' : '完成這一輪'); }
    }
    await expect.poll(async () => (await saved(page))?.[i]).toEqual({ read: true, guided: true, independent: true });
    if (i < 9) await click(page, `下一課：${middleLessons[i + 1].title}`);
  }
  await expect(page.getByRole('link', { name: /每手推敲/ })).toBeVisible(); await expect(page.getByRole('link', { name: /看「老手數據」/ })).toHaveAttribute('href', './expert.html');
  await page.reload(); await expect(page.locator('.progress-list li')).toHaveText(middleLessons.map((_, i) => `第${i + 9}課：自己試，完成 ✓`));
  expect(errors).toEqual([]);
});
test('答錯會說明並改記為一起做；壞檔不覆寫，重新建立要確認', async ({ page }) => {
  await page.goto('/middle.html'); await click(page, '自己試三題');
  const [q] = middleLessons[0].again; await click(page, q.choices[0]); await expect(page.locator('#lesson-feedback')).toContainText('不是這個');
  for (const [n, item] of middleLessons[0].again.entries()) { await answer(page, item); await click(page, n < 2 ? '下一題' : '完成這一輪'); }
  await expect.poll(async () => (await saved(page))[0]).toEqual({ read: true, guided: true, independent: false });
  await page.evaluate(key => localStorage.setItem(key, '{broken'), MIDDLE_KEY); await page.reload();
  await expect(page.locator('#save-notice')).toContainText('原本的內容沒有動'); await click(page, '一起做三題');
  expect(await page.evaluate(key => localStorage.getItem(key), MIDDLE_KEY)).toBe('{broken');
  page.on('dialog', d => d.accept()); await click(page, '重新建立進度'); await expect(page.locator('#save-notice')).toContainText('已重新建立');
  expect(await page.evaluate(key => localStorage.getItem(key), MIDDLE_KEY)).toBe(encodeMiddle(emptyMiddle()));
});
test('新手與中手課程互相連得到，首頁也有入口', async ({ page }) => {
  await page.goto('/'); await page.getByRole('link', { name: '中手課程（第9–18課）', exact: true }).click(); await expect(page).toHaveURL(/middle\.html$/);
  await page.getByRole('link', { name: '新手課程（第1–8課）', exact: true }).click(); await expect(page).toHaveURL(/learn\.html$/);
  await expect(page.locator('.lesson-section')).toHaveCount(6); expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: '中手課程（第9–18課）', exact: true }).click(); await expect(page).toHaveURL(/middle\.html$/);
  await page.getByRole('link', { name: '老手數據', exact: true }).click(); await expect(page).toHaveURL(/expert\.html$/);
  await page.getByRole('link', { name: '中手課程', exact: true }).click(); await expect(page).toHaveURL(/middle\.html$/);
  await page.goto('/'); await page.getByRole('link', { name: '老手數據', exact: true }).click(); await expect(page).toHaveURL(/expert\.html$/);
});
