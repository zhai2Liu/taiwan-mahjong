import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { encodeSession } from '../../dist/session.js';

// 夜竹深色模式：跟隨系統／淺色／深色、記憶、不閃白、儲存被禁、鍵盤與窄螢幕，以及深色下的對比與淺色牌面。
const THEME_KEY = 'tw16:theme:v1';
const SAVE_KEY = 'tw16:TW16-CLASSIC-v1:save';
const PAGES = [
  ['/', '.home-card'], ['/learn.html', '#lesson h2'], ['/middle.html', '#lesson h2'],
  ['/training.html', '.trial-question'], ['/strategy.html', '#drill .trial-question'], ['/expert.html', '#expert .trial-question'],
];
const lateHand = JSON.parse(await readFile(new URL('../layout-fixtures.json', import.meta.url), 'utf8')).find(s => s.name === 'lateHand').session;

const theme = page => page.evaluate(() => document.documentElement.dataset.theme);
const control = page => page.getByRole('combobox', { name: '外觀', exact: true });
async function open(page, path, ready) {
  await page.goto(path);
  await expect(page.locator(ready).first()).toBeVisible();
  await expect(control(page)).toBeVisible();
  // 首頁入場動畫從透明開始；等它跑完，對比掃描才看得到卡片文字。
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)));
}

/** 瀏覽器內量測：背景取最近一層不透明底色（沒有底色才取漸層各色平均亮度），文字依 WCAG 算對比。 */
function audit({ selector, skip, root }) {
  const parse = s => [...s.matchAll(/rgba?\(([^)]+)\)/g)].map(m => m[1].split(/[\s,/]+/).filter(Boolean).map(Number)).filter(c => c.length < 4 || c[3] >= 0.5);
  const lum = ([r, g, b]) => { const f = v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const surface = el => {
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e), [fill] = parse(s.backgroundColor), colors = fill ? [fill] : parse(s.backgroundImage);
      if (colors.length) return colors.reduce((sum, c) => sum + lum(c), 0) / colors.length;
    }
    return lum([255, 255, 255]);
  };
  if (selector) return [...document.querySelectorAll(selector)].filter(e => e.getBoundingClientRect().width > 0).map(surface);
  const failures = [];
  for (const el of (root ? document.querySelector(root) : document).querySelectorAll('h1,h2,h3,h4,p,li,a,button,label,summary,td,th,strong,span,dt,dd,legend,caption,figcaption,option')) {
    if (el.closest(skip) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.getBoundingClientRect().width < 2) continue;
    let opacity = 1; for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    if (opacity < 0.9 || el.closest(':disabled')) continue;
    const s = getComputedStyle(el), size = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
    const text = lum(parse(s.color)[0]), back = surface(el);
    const ratio = (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05), need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) failures.push(`${el.tagName.toLowerCase()}.${el.className} 「${el.textContent.trim().slice(0, 16)}」 ${ratio.toFixed(2)}`);
  }
  return failures;
}
// 本來就是深色的標題橫幅、牌面與熱度格（淺底深字，深色模式刻意不改）不納入掃描。
const SKIP = '.learn-intro,.trial-intro,.welcome-hero,.tile,.learn-tile,.question-tile,.avatar,.expert-heat,.sr-only,.expert-hidden,noscript';

test('預設跟隨系統：六頁首屏即套用，系統切換時不重整也跟著換，頁頂都有切換', async ({ browser }) => {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ colorScheme, viewport: test.info().project.use.viewport });
    const page = await context.newPage();
    for (const [path, ready] of PAGES) {
      await open(page, path, ready);
      expect(await theme(page), `${colorScheme} ${path}`).toBe(colorScheme);
      await expect(control(page)).toHaveValue('system');
      const box = await control(page).boundingBox();
      expect(box.y, `${path} 切換在頁頂`).toBeLessThan(160);
      expect(box.height, `${path} 觸控高度`).toBeGreaterThanOrEqual(36);
      expect(box.x + box.width, `${path} 不超出右緣`).toBeLessThanOrEqual(page.viewportSize().width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} 無橫向捲動`).toBe(true);
    }
    // 首頁頁頭不因外觀選單多一行（390 寬手機仍把三個入口留在首屏）。
    await open(page, '/', '.home-card');
    const [withSwitch, without] = await page.locator('.home-shell .site-header').evaluate(head => {
      const item = head.querySelector('.theme-switch'), next = item.nextSibling, a = head.getBoundingClientRect().height;
      item.remove(); const b = head.getBoundingClientRect().height; next.before(item); return [a, b];
    });
    expect(withSwitch, `首頁頁頭高度（原 ${without}）`).toBeLessThanOrEqual(without + 1);
    const other = colorScheme === 'light' ? 'dark' : 'light';
    await page.emulateMedia({ colorScheme: other });
    await expect.poll(() => theme(page)).toBe(other);
    await context.close();
  }
});

test('明確選擇會記住：跨頁、重整、其他分頁同步；選回跟隨系統即清除', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'light', viewport: test.info().project.use.viewport });
  const page = await context.newPage();
  await open(page, '/', '.home-card');
  await control(page).selectOption('dark');
  expect(await theme(page)).toBe('dark');
  expect(await page.evaluate(key => localStorage.getItem(key), THEME_KEY)).toBe('dark');
  for (const [path, ready] of PAGES.slice(1)) {
    await open(page, path, ready);
    expect(await theme(page), path).toBe('dark');
    await expect(control(page)).toHaveValue('dark');
  }
  await page.reload(); await expect(control(page)).toHaveValue('dark');
  expect(await theme(page)).toBe('dark');

  const second = await context.newPage();
  await open(second, '/learn.html', '#lesson h2');
  await control(page).selectOption('light');
  await expect.poll(() => theme(second)).toBe('light');
  await expect(control(second)).toHaveValue('light');

  // 明確選淺色時，系統改深色也不跟。
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await theme(page)).toBe('light');
  await control(page).selectOption('system');
  expect(await theme(page)).toBe('dark');
  expect(await page.evaluate(key => localStorage.getItem(key), THEME_KEY)).toBeNull();
  await context.close();
});

test('不閃白：內嵌腳本在樣式前，主程式還沒載入（或載入失敗）時已是深色底', async ({ browser, request }) => {
  for (const [path] of PAGES) {
    const html = await (await request.get(path)).text();
    const inline = html.indexOf('dataset.theme'), sheet = html.search(/<link[^>]+rel="stylesheet"/);
    expect(inline, path).toBeGreaterThan(0);
    expect(inline, `${path} 內嵌腳本在第一個樣式表之前`).toBeLessThan(sheet);
  }
  const context = await browser.newContext({ colorScheme: 'light' });
  await context.addInitScript(key => { try { localStorage.setItem(key, 'dark'); } catch { /* 無 */ } }, THEME_KEY);
  const page = await context.newPage();
  await page.route(/\.js(\?|$)/, route => route.abort());
  for (const [path] of PAGES) {
    await page.goto(path);
    expect(await theme(page), path).toBe('dark');
    const [back] = await page.evaluate(audit, { selector: 'body' });
    expect(back, `${path} 底色是深色`).toBeLessThan(0.08);
  }
  await context.close();
});

test('儲存被禁：仍可切換、不報錯，牌室與課程照常顯示', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'light', viewport: test.info().project.use.viewport });
  await context.addInitScript(() => {
    for (const name of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) Storage.prototype[name] = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [path, ready] of [PAGES[0], PAGES[1], PAGES[3]]) {
    await open(page, path, ready);
    expect(await theme(page), path).toBe('light');
    await control(page).selectOption('dark'); expect(await theme(page), path).toBe('dark');
    await control(page).selectOption('light'); expect(await theme(page), path).toBe('light');
    await control(page).selectOption('system'); expect(await theme(page), path).toBe('light');
  }
  expect(errors).toEqual([]);
  await context.close();
});

test('鍵盤：Tab 到外觀選單、方向鍵切換、焦點框清楚；名稱是「外觀」', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const [path, ready] of [PAGES[1], PAGES[4]]) {
    await open(page, path, ready);
    await control(page).selectOption('system');
    await page.reload(); await expect(page.locator(ready).first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(control(page), `${path} 頁面第一個 Tab 停點`).toBeFocused();
    expect(await control(page).evaluate(el => { const s = getComputedStyle(el); return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 3; })).toBe(true);
    await page.keyboard.press('ArrowDown');
    await expect(control(page)).toHaveValue('light'); expect(await theme(page)).toBe('light');
    await page.keyboard.press('ArrowDown');
    await expect(control(page)).toHaveValue('dark'); expect(await theme(page)).toBe('dark');
    await page.keyboard.press('Tab');
    await expect(page.locator('header a').first(), `${path} 下一站回到頁頭連結`).toBeFocused();
  }
  await open(page, '/', '.home-card');
  await page.getByRole('button', { name: '操作說明', exact: true }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(control(page)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(control(page)).toHaveValue('light'); expect(await theme(page)).toBe('light');
});

test('夜竹配色：六頁深底、文字對比足夠、牌面維持淺色；淺色模式保持原樣', async ({ browser }) => {
  const dark = await browser.newContext({ colorScheme: 'dark', viewport: test.info().project.use.viewport });
  const page = await dark.newPage();
  for (const [path, ready] of [...PAGES, ['/learn.html#1-3', '.hand .learn-tile']]) {
    await open(page, path, ready);
    const [back] = await page.evaluate(audit, { selector: 'body' });
    expect(back, `${path} 墨綠底`).toBeLessThan(0.08);
    const cards = await page.evaluate(audit, { selector: '.home-card:not(.home-card-play),#lesson,.trial-question,#learning-progress,.trial-storage' });
    expect(cards.length, path).toBeGreaterThan(0);
    for (const l of cards) expect(l, `${path} 深松綠卡`).toBeLessThan(0.08);
    const tiles = await page.evaluate(audit, { selector: '.tile:not(.tile-back),.learn-tile:not(.back),.question-tile' });
    for (const l of tiles) expect(l, `${path} 牌面淺色`).toBeGreaterThan(0.6);
    expect(await page.evaluate(audit, { skip: SKIP }), `${path} 文字對比`).toEqual([]);
  }
  await dark.close();

  const light = await browser.newContext({ colorScheme: 'light', viewport: test.info().project.use.viewport });
  const paper = await light.newPage();
  await open(paper, '/', '.home-card');
  expect(await paper.evaluate(() => getComputedStyle(document.body).backgroundImage)).toContain('rgb(239, 227, 196)');
  await open(paper, '/learn.html', '#lesson h2');
  expect(await paper.evaluate(() => getComputedStyle(document.querySelector('#lesson')).backgroundImage)).toContain('rgb(255, 253, 246)');
  await open(paper, '/training.html', '.trial-question');
  expect(await paper.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(246, 241, 228)');
  await light.close();
});

test('對戰、練習、操作說明在深色下：深綠桌、淺色牌、切換不移動版面、對比足夠', async ({ browser }) => {
  const viewport = test.info().project.use.viewport;
  const context = await browser.newContext({ colorScheme: 'light', viewport });
  await context.addInitScript(({ key, raw }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, raw); },
    { key: SAVE_KEY, raw: encodeSession({ schemaVersion: 1, game: lateHand.game, aiRandom: [17, 29, 43] }) });
  const page = await context.newPage();
  await page.goto('/');
  await page.clock.install({ time: new Date('2026-12-26T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-26T00:00:01Z'));
  await page.getByRole('button', { name: '繼續上次牌局', exact: true }).click();
  await expect(page.getByRole('group', { name: '選擇要打出的手牌', exact: true })).toBeVisible();
  const layout = () => page.evaluate(() => [...document.querySelectorAll('.site-header, .table-grid, .hand .hand-tile')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }));
  const before = await layout();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => theme(page)).toBe('dark');
  expect(await layout(), '切換深淺不移動牌桌與手牌').toEqual(before);
  const [table] = await page.evaluate(audit, { selector: '.table-grid' });
  expect(table, '深綠桌').toBeLessThan(0.08);
  for (const l of await page.evaluate(audit, { selector: '.hand .tile, .river .tile:not(.tile-back)' })) expect(l, '牌面淺色').toBeGreaterThan(0.6);
  expect(await page.evaluate(audit, { skip: SKIP }), '牌桌文字對比').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '牌桌無橫向捲動').toBe(true);
  for (const width of viewport.width > 1000 ? [1024, 1100, 1199, 1200, 1280, 1366, 1440] : [320, 390, 760]) {
    await page.setViewportSize({ width, height: 768 });
    // 同一畫面暫時拿掉外觀選單與說明角標量一次，當作原本頁頭與牌桌；量完放回。
    const [withSwitch, without] = await page.evaluate(() => {
      const box = () => ['.in-game .site-header', '.table-grid'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().height));
      const a = box(), off = document.createElement('style');
      off.textContent = '.in-game .site-header .theme-switch{display:none!important}.in-game [data-focus="tutorial"]::after{content:none!important}';
      document.head.append(off); const b = box(); off.remove(); return [a, b];
    });
    expect(withSwitch, `${width} 寬頁頭與牌桌高度不因外觀切換改變（原 ${without}）`).toEqual(without);
  }
  await page.setViewportSize(viewport);

  // 每個寬度都要實際操作得到外觀切換：1200 以上在頁頭，以下在「操作說明」對話框頂端（入口有角標與說明）。
  const help = page.getByRole('banner').getByRole('button', { name: '操作說明', exact: true });
  for (const width of viewport.width > 1000 ? [1024, 1199, viewport.width] : [320, viewport.width]) {
    await page.setViewportSize({ width, height: viewport.height });
    const header = page.getByRole('banner').getByRole('combobox', { name: '外觀', exact: true });
    if (width >= 1200) await expect(header, `${width} 頁頭可切換`).toBeVisible();
    else {
      await expect(header, `${width} 頁頭不放`).toBeHidden();
      expect(await help.evaluate(el => getComputedStyle(el, '::after').content), `${width} 入口角標`).toContain('◐');
    }
    await expect(help).toHaveAttribute('aria-description', /外觀/);
    await help.click();
    const dialog = page.getByRole('dialog', { name: '認識台灣十六張', exact: true });
    await expect(dialog).toBeVisible();
    const inside = dialog.getByRole('combobox', { name: '外觀', exact: true });
    await expect(inside).toBeVisible();
    const [box, frame] = [await inside.boundingBox(), await dialog.boundingBox()];
    expect(box.x >= frame.x && box.x + box.width <= frame.x + frame.width && box.y + box.height <= viewport.height, `${width} 選單在對話框與畫面內`).toBe(true);
    expect(box.height, `${width} 觸控高度`).toBeGreaterThanOrEqual(44);
    await inside.click({ trial: true }); // 確認點得到、沒被遮住（不打開原生選單）。
    await inside.selectOption('light'); expect(await theme(page), `${width} 對話框內切淺色`).toBe('light');
    await inside.focus(); await page.keyboard.press('ArrowDown');
    await expect(inside).toHaveValue('dark'); expect(await theme(page), `${width} 鍵盤切深色`).toBe('dark');
    const [panel] = await page.evaluate(audit, { selector: 'dialog[open]' });
    expect(panel, '操作說明深底').toBeLessThan(0.08);
    expect(await page.evaluate(audit, { skip: SKIP, root: 'dialog[open]' }), '操作說明文字對比').toEqual([]);
    await dialog.getByRole('button', { name: '關閉操作說明', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(help).toBeFocused();
  }
  await page.setViewportSize(viewport);
  // 開操作說明會暫停牌局（暫停時不顯示即時輔助）；恢復成同一狀態再比較位置。
  const resume = page.getByRole('banner').getByRole('button', { name: '繼續牌局', exact: true });
  if (await resume.isVisible()) await resume.click();
  await expect(page.getByRole('banner').getByRole('button', { name: '暫停', exact: true })).toBeVisible();
  expect(await layout(), '在說明內切換後牌桌與手牌位置不變').toEqual(before);

  await page.getByRole('banner').getByRole('button', { name: '練習', exact: true }).click();
  await page.getByRole('button', { name: '開始隨機練習', exact: true }).click();
  await expect(page.locator('.practice-hand .tile').first()).toBeVisible();
  const practiceSwitch = page.getByRole('banner').getByRole('combobox', { name: '外觀', exact: true });
  await expect(practiceSwitch).toBeVisible();
  await practiceSwitch.selectOption('light'); expect(await theme(page)).toBe('light');
  await practiceSwitch.selectOption('dark'); expect(await theme(page)).toBe('dark');
  for (const l of await page.evaluate(audit, { selector: '.practice-hand .tile' })) expect(l, '練習牌面淺色').toBeGreaterThan(0.6);
  expect(await page.evaluate(audit, { skip: SKIP }), '練習文字對比').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '練習無橫向捲動').toBe(true);
  await context.close();
});
