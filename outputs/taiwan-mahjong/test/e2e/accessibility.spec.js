import { test, expect } from '@playwright/test';
import { fixture, discard } from '../fixtures.mjs';
import { encodeSession } from '../../dist/session.js';

test('靜態牌面有圖片名稱，海底可讀、暗槓不揭牌種，未更動局面', async ({ page }) => {
  const game = discard(fixture({ turn: 3, hands: { 0: '134m', 3: '2m' },
    melds: { 2: [{ kind: 'concealedKong', tiles: '5555p' }] } }), 3, '2m');
  const raw = encodeSession({ schemaVersion: 1, game, aiRandom: [17, 29, 43] });
  const key = 'tw16:TW16-CLASSIC-v1:save';
  await page.addInitScript(({ key, raw }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, raw); }, { key, raw });
  await page.goto('/');
  await expect(page.locator('.tile-fan').getByRole('img')).toHaveCount(0);
  await page.clock.install({ time: new Date('2026-10-17T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-10-17T00:00:01Z'));
  await page.getByRole('button', { name: '繼續上次牌局', exact: true }).click();
  const river = page.getByRole('region', { name: '左席的海底', exact: true });
  await expect(river.getByRole('img', { name: '二萬，剛打出的牌', exact: true })).toBeVisible();
  expect(await river.ariaSnapshot()).toContain('img "二萬，剛打出的牌"');
  await expect(page.locator('.latest-offer').getByRole('img', { name: '二萬', exact: true })).toBeVisible();
  const opponent = page.locator('.player-north');
  await expect(opponent.locator('.meld').getByRole('img', { name: '暗牌', exact: true })).toHaveCount(4);
  await expect(opponent.locator('.opponent-hand').getByRole('img')).toHaveCount(0);
  expect(await opponent.ariaSnapshot()).not.toContain('五筒');
  expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key), key)).game).toEqual(game);
});

for (const colorScheme of ['light', 'dark']) test(`強制色彩${colorScheme}下，發亮的牌與鍵盤焦點仍可分辨`, async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme });
  await page.goto('/learn.html#1-3');
  const tap = page.getByRole('button', { name: '點七萬', exact: true }), plain = page.locator('.hand .learn-tile').first();
  const cue = e => { const c = getComputedStyle(e); return { border: c.borderTopStyle, outline: c.outlineStyle }; };
  expect((await tap.evaluate(cue)).border).not.toBe((await plain.evaluate(cue)).border);
  await tap.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await expect(tap).toBeFocused();
  expect((await tap.evaluate(cue)).outline).not.toBe('none');
  await page.keyboard.press('Space'); await expect(page.getByRole('button', { name: '點四筒', exact: true })).toBeFocused(); await expect(page.locator('.board .grouped-tiles')).toContainText('七萬');
});
