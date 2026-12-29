import { expect, test } from '@playwright/test';

test('數據分析：首屏試算隨打牌數與組數更新，手機不左右捲動，不留下存檔', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const [width, height] of [[1280, 900], [390, 844]]) {
    await page.setViewportSize({ width, height }); await page.goto('/analytics.html');
    await expect(page.getByRole('heading', { name: '麻將數據分析', level: 1 })).toBeVisible();
    const nav = page.getByRole('navigation', { name: '學習導覽', exact: true });
    for (const [name, href] of [['返回牌室', './'], ['老手數據', './expert.html'], ['每手推敲', './strategy.html']]) await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
    const hero = page.locator('#tenpai'), big = hero.locator('.analytics-big'), before = await big.textContent();
    await expect(big).toHaveText(/^約 \d+%$/);
    await hero.getByLabel('他打過幾張牌').fill('20'); await expect(big).not.toHaveText(before);
    expect(await hero.locator('svg path.is-current').count()).toBeGreaterThanOrEqual(1);
    await expect(hero.locator('svg text.an-tag')).toHaveCount(5);
    // 新版格、回退格與外推都要寫清楚；自己設定線索時新版格的數字會跟著變。
    const which = hero.locator('.analytics-which'), river = hero.getByLabel('他打過幾張牌');
    await hero.getByText('0 組', { exact: true }).first().click();
    await river.fill('6'); await expect(which).toContainText('沿用舊版');
    await river.fill('10'); await expect(which).toContainText('用新版'); await expect(which).not.toContainText('外推');
    await river.fill('20'); await expect(which).toContainText('外推');
    await river.fill('10'); await hero.getByText('自己設定（整張圖都用這組）').click();
    const middle = hero.getByLabel('最近三張裡有幾張三～七的數牌');
    await expect(middle).toBeEnabled(); await middle.fill('0'); const low = await big.textContent(); await middle.fill('3'); await expect(big).not.toHaveText(low);
    await hero.getByText('用實測平均（隨組數、張數變）').click(); await expect(middle).toBeDisabled();
    await hero.getByText('5 組', { exact: true }).click(); await expect(big).toHaveText('一定聽牌');
    await expect(hero.locator('svg path.is-current')).toHaveCount(0); await expect(hero.locator('svg line.an-line.is-current')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  for (const id of ['shanten', 'draws', 'ready', 'dealin', 'stake', 'check']) await expect(page.locator(`#${id} .analytics-formula summary`)).toHaveText('公式與限制');
  await page.locator('#shanten .analytics-tile').first().click(); await expect(page.locator('#shanten .analytics-say')).toContainText('向聽');
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k !== 'tw16:theme:v1'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('數據中心：首屏錨點導覽、版本卡與比較圖可用鍵盤操作，窄螢幕不左右捲動', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const [width, height] of [[1280, 900], [320, 700]]) {
    await page.setViewportSize({ width, height }); await page.goto('/analytics.html');
    const toc = page.getByRole('navigation', { name: '本頁內容' });
    for (const id of ['versions', 'errors', 'outcomes', 'tenpai', 'check']) await expect(toc.locator(`a[href="#${id}"]`)).toHaveCount(1);
    const versions = page.locator('#versions'), detail = versions.locator('.center-detail');
    await expect(versions.locator('.center-verdict')).toContainText('本輪結論');
    await expect(detail).toContainText('本輪候選 R3');
    await versions.getByText('read1 未採用').click(); await expect(detail).toContainText('沒有 read1 的獨立報告檔');
    await versions.locator('input[name="an-version"][value="read1"]').focus(); await page.keyboard.press('ArrowDown');
    await expect(detail).toContainText('read2 待審');
    const chart = versions.locator('.center-plot svg');
    await expect(chart.locator('rect.center-bar')).toHaveCount(3);
    await versions.getByLabel('樣本').selectOption('report'); await expect(chart.locator('rect.center-bar')).toHaveCount(3);
    await versions.getByText('目標格', { exact: true }).click(); await expect(versions.locator('.center-plot figcaption')).toContainText('這批樣本沒有這個數字');
    await versions.getByLabel('樣本').selectOption('holdout'); await expect(versions.locator('#center-paired-t')).toHaveCount(1);
    await expect(page.locator('#errors .center-plot svg rect.an-dot').first()).toBeVisible();
    await page.locator('#outcomes').getByLabel('看哪個差值').selectOption('dealIn'); await expect(page.locator('#outcomes .center-plot svg rect.an-dot')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
});

test('數據分析：深色模式載入無錯，首頁與老手數據、每手推敲都有入口', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'dark' }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/analytics.html'); expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await expect(page.locator('#check .analytics-table tbody tr').first()).toBeVisible();
  for (const path of ['/expert.html', '/strategy.html']) { await page.goto(path); await expect(page.getByRole('link', { name: '數據分析', exact: true })).toHaveAttribute('href', './analytics.html'); }
  await page.goto('/'); await expect(page.getByRole('link', { name: '數據分析', exact: true })).toHaveAttribute('href', './analytics.html');
  expect(errors).toEqual([]); await context.close();
});
