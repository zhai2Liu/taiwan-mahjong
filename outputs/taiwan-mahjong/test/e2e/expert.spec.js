import { expect, test } from '@playwright/test';

test('老手數據：每個主題都有結論與附樣本數的圖表，手機不會左右捲動', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const [width, height] of [[1280, 900], [390, 844]]) {
    await page.setViewportSize({ width, height }); await page.goto('/expert.html');
    await expect(page.getByRole('heading', { name: '老手數據', level: 1 })).toBeVisible();
    const sections = page.locator('.expert-section'), links = page.locator('.expert-list a'); expect(await sections.count()).toBe(await links.count()); expect(await sections.count()).toBeGreaterThan(7);
    for (const section of await sections.all()) { await expect(section.locator('.expert-lesson')).not.toBeEmpty(); expect(await section.locator('table').count()).toBeGreaterThan(0); }
    for (const table of await page.locator('.expert-bars').all()) expect(await table.locator('.expert-plot').count()).toBeGreaterThan(0); // 沒有空圖表。
    await expect(page.locator('#push tbody').first().locator('tr').nth(1)).toHaveText(/2～5%.*[+−][\d.]+±[\d.]+.*[\d,]+/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.locator('.expert-chart').evaluateAll(all => all.filter(x => x.scrollWidth > x.clientWidth + 1).length)).toBe(0);
  }
  await page.locator('.expert-list a').last().click(); await expect(page.locator('.expert-section').last()).toBeInViewport();
  expect(errors).toEqual([]);
});

test('老手數據：圖表文字在底色上都看得清楚', async ({ page }) => {
  await page.goto('/expert.html');
  const low = await page.locator('.expert-heat td').evaluateAll(cells => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const light = color => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    return cells.map(c => { const s = getComputedStyle(c), [a, b] = [light(s.color), light(s.backgroundColor)].sort((x, y) => y - x); return { text: c.textContent, ratio: +((a + .05) / (b + .05)).toFixed(2) }; }).filter(x => x.ratio < 4.5);
  });
  expect(low).toEqual([]);
});

test('先猜再看：鍵盤也能答完一輪，每題看得到次數與誤差，不留下存檔', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/expert.html');
  const quiz = page.getByRole('region', { name: '先猜再看' }), before = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (let i = 1; i <= 10; i++) {
    await expect(quiz.getByText(`第 ${i}／10 題`)).toBeVisible(); const picks = quiz.getByRole('group', { name: '你會怎麼打' }).getByRole('button'); await expect(picks).toHaveCount(3);
    await picks.nth(i % 3).focus(); await page.keyboard.press('Enter');
    await expect(quiz).toContainText(/(答對了|答案是「.+」)。/); await expect(quiz).toContainText(/電腦打了 [\d,]+ 次：.+平均[多少] [\d.]+ 分（±[\d.]+）/);
    await quiz.getByRole('button', { name: i < 10 ? '下一題' : '看這輪結果' }).click();
  }
  await expect(quiz).toContainText(/10 題答對 \d+ 題。/); await quiz.getByRole('button', { name: '再來一輪' }).click(); await expect(quiz.getByText('第 1／10 題')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(before); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('牌桌速查：每格直接寫出衝、退或分不出，不只靠顏色', async ({ page }) => {
  await page.goto('/expert.html'); const cells = page.locator('#table .expert-grid td'); expect(await cells.count()).toBe(27);
  for (const text of await cells.allTextContents()) expect(text).toMatch(/^((衝|退|分不出)[+−]?[\d.]+ ±[\d.]+[\d,]+ 次|—樣本太少)$/);
});
