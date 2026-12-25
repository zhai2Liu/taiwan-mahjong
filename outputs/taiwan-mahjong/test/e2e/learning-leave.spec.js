import { test, expect } from '@playwright/test';
import { createPractice, PRACTICE_KEY } from '../../dist/practice.js';
import { LEARN_KEY } from '../../dist/learning-progress.js';
import { ROUND_KEY, roundSave, encodeRoundSave } from '../../dist/learning-round-store.js';
import { roundCheckpoint } from '../../dist/learning-round.js';

// Local Chromium checks of leaving an unfinished lesson 1–6 task: native confirm on lesson switch/resume, native beforeunload on reload.
const otherSaves = { 'tw16:TW16-CLASSIC-v1:save': 'private-game-sentinel', [PRACTICE_KEY]: JSON.stringify(createPractice(20261025)), 'tw16:review:v2': '{"schemaVersion":2,"records":[]}', 'tw16:trial:v1': 'trial-sentinel' };
const LEAVE = n => `離開第${n}課會放棄本課未完成的操作，已保存完成紀錄保留。確定？`;
const RESTART = '重新開始或換例會放棄本次未完成的操作，已保存完成紀錄保留。確定？';
const saved = (course, mode, lesson, point, assisted) => encodeRoundSave(roundSave(course, mode, roundCheckpoint({ lesson, point, chi: null, outcome: null, assisted })));
const read = (page, key) => page.evaluate(k => localStorage.getItem(k), key);
const course = async page => JSON.parse(await read(page, LEARN_KEY));
const storage = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
const others = page => page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(otherSaves));
const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const click = (page, name) => button(page, name).click();
const lesson = page => page.locator('#lesson');
const note = page => page.locator('#lesson-feedback');
const panel = page => page.getByRole('region', { name: '第7–8課續學點', exact: true });
const tile = (page, id) => page.locator(`#lesson [data-tile="${id}"]`);
async function select(page, ids) { for (const id of ids) await tile(page, id).click(); }
async function seeded(page, extra = {}) {
  await page.addInitScript(data => { for (const [k, v] of Object.entries(data)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, { ...otherSaves, ...extra });
  await page.goto('/learn.html');
}
async function openTools(page, scope) { const s = page.locator(`${scope} .learn-tools > summary`); if (!await s.evaluate(e => e.parentElement.open)) await s.click(); }
// A re-render replaces the task section; the tag tells whether the page was rebuilt.
const tag = page => page.locator('#lesson section').evaluate(s => { s.dataset.kept = 'yes'; });
const kept = page => expect(page.locator('#lesson section[data-kept="yes"]')).toHaveCount(1);
/** Answers the one expected confirm; any other dialog fails the message check. */
function answer(page, message, accept) {
  page.once('dialog', d => { expect(d.type()).toBe('confirm'); expect(d.message()).toBe(message); return accept ? d.accept() : d.dismiss(); });
}
async function cancelReload(page) {
  const pending = page.waitForEvent('dialog'), reload = page.evaluate(() => location.reload());
  const dialog = await pending; expect(dialog.type()).toBe('beforeunload'); await dialog.dismiss(); await reload;
}
/** Reloads for real; any beforeunload prompt is recorded (and accepted so the reload still finishes). */
async function reloadWithoutWarning(page) {
  const dialogs = [], record = d => { dialogs.push(d.type()); return d.accept(); };
  page.on('dialog', record);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => { setTimeout(() => location.reload()); })]);
  page.off('dialog', record);
  expect(dialogs).toEqual([]);
}
const saveDone = page => expect(page.locator('#learning-progress')).toContainText('已保存新手進度');

test('第2課換例摸花後：取消跨課與重載都保留原任務，重讀紀錄後仍受保護，補花完成仍列自行完成；完成保存後重載不提醒', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await seeded(page);
  const l2 = button(page, '2. 摸牌、補花與打牌');
  await l2.click(); await click(page, '換例自己試');
  await click(page, '上家'); await click(page, '摸一張');
  await expect(lesson(page)).toContainText('一般手牌 16 張 · 花 1 張');
  // The read flag is saved; the unfinished task itself is not, so leaving must still ask.
  await expect.poll(async () => (await course(page))?.lessons[1].read).toBe(true); await saveDone(page);
  const before = await storage(page);
  await tag(page);
  answer(page, LEAVE(2), false); await click(page, '3. 五組牌加一對眼睛');
  await kept(page); await expect(l2).toHaveAttribute('aria-current', 'step');
  await expect(lesson(page)).toContainText('一般手牌 16 張 · 花 1 張');
  expect(await storage(page)).toEqual(before);
  await cancelReload(page);
  await kept(page); await expect(lesson(page)).toContainText('一般手牌 16 張 · 花 1 張');
  // Rereading the saved record (nothing unsaved, so no confirm) keeps the task and its leave guard.
  await openTools(page, '#learning-progress'); await click(page, '重新讀取保存紀錄');
  await expect(page.locator('#learning-progress')).toContainText('已讀取此瀏覽器的學習進度');
  await kept(page); await cancelReload(page); await kept(page);
  expect(await storage(page)).toEqual(before);
  await click(page, '補花'); await expect(lesson(page)).toContainText('一般手牌 17 張');
  await page.getByRole('group', { name: '教學手牌' }).getByRole('button').first().focus(); await page.keyboard.press('Enter');
  await expect(lesson(page)).toContainText('一般手牌 16 張'); await click(page, '下家');
  await expect.poll(async () => (await course(page))?.lessons[1]).toEqual({ read: true, guided: false, independent: true });
  await saveDone(page);
  await reloadWithoutWarning(page);
  expect((await course(page)).lessons[1]).toEqual({ read: true, guided: false, independent: true });
  expect(errors).toEqual([]);
  expect(await others(page)).toEqual(otherSaves);
});

test('第3課已收牌組、眼睛與未確認選牌：鍵盤取消跨課保留；確認後切課無殘留、讀取頁不提醒；重新開始確認後只問一次', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await seeded(page);
  await click(page, '3. 五組牌加一對眼睛'); await click(page, '換例自己試');
  await select(page, ['1s#0', '1s#1', '1s#2', '1s#3']); await click(page, '收成一組');
  await select(page, ['9m#0', '9m#1']); await click(page, '留作眼睛');
  await select(page, ['2m#0', '3m#0']);
  await expect.poll(async () => (await course(page))?.lessons[2].read).toBe(true); await saveDone(page);
  const before = await storage(page);
  await tag(page);
  const l4 = button(page, '4. 別人打牌後，我能做什麼？');
  answer(page, LEAVE(3), false); await l4.focus(); await page.keyboard.press('Enter');
  await kept(page); await expect(l4).toBeFocused();
  await expect(lesson(page)).toContainText('已收 1／5 組 · 眼睛 已留');
  for (const id of ['2m#0', '3m#0']) await expect(tile(page, id)).toHaveAttribute('aria-pressed', 'true');
  expect(await storage(page)).toEqual(before);
  answer(page, LEAVE(3), true); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: /^第4課/ })).toBeVisible();
  await expect(page.locator('#lesson section')).toHaveCount(0);
  await expect(note(page)).toContainText('可跳課；本頁未完成的操作不續存');
  expect(await storage(page)).toEqual(before);
  // Reading another lesson is not unfinished work: switching back and reloading ask nothing.
  const dialogs = [], record = d => { dialogs.push(d.message()); return d.dismiss(); };
  page.on('dialog', record);
  await click(page, '3. 五組牌加一對眼睛');
  await expect(button(page, '我讀完了，開始示範')).toBeVisible(); await expect(page.locator('#lesson section')).toHaveCount(0);
  page.off('dialog', record); expect(dialogs).toEqual([]);
  await reloadWithoutWarning(page);
  await click(page, '3. 五組牌加一對眼睛'); await click(page, '換例自己試');
  await expect(lesson(page)).toContainText('已收 0／5 組 · 眼睛 未留');
  await expect(page.locator('#lesson [data-tile][aria-pressed="true"]')).toHaveCount(0);
  await select(page, ['1s#0']);
  answer(page, RESTART, true); await click(page, '重新開始／換例');
  await expect(button(page, '換例自己試')).toBeVisible();
  await reloadWithoutWarning(page);
  expect(JSON.parse(before[LEARN_KEY]).lessons).toEqual((await course(page)).lessons);
  expect(errors).toEqual([]);
  expect(await others(page)).toEqual(otherSaves);
});

test('第3課進行中接續第7–8課續學點：取消保留；壞檔或他頁剛改走原驗證不放棄；確認才接續', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const first = saved(8, 'transfer', 8, 'opening', false);
  await seeded(page, { [ROUND_KEY]: first });
  await click(page, '3. 五組牌加一對眼睛'); await click(page, '換例自己試');
  await select(page, ['1s#0', '1s#1', '1s#2', '1s#3']); await click(page, '收成一組');
  await select(page, ['2m#0']);
  await expect.poll(async () => (await course(page))?.lessons[2].read).toBe(true); await saveDone(page);
  const before = await storage(page);
  await tag(page);
  answer(page, LEAVE(3), false); await click(page, '接續已存教學');
  await kept(page); await expect(lesson(page)).toContainText('已收 1／5 組');
  await expect(tile(page, '2m#0')).toHaveAttribute('aria-pressed', 'true');
  expect(await storage(page)).toEqual(before);

  const dialogs = [], record = d => { dialogs.push(d.message()); return d.dismiss(); };
  page.on('dialog', record);
  await page.evaluate(k => localStorage.setItem(k, 'broken'), ROUND_KEY);
  await click(page, '接續已存教學');
  await expect(panel(page)).toContainText('續學點內容無法使用');
  await kept(page); expect(await read(page, ROUND_KEY)).toBe('broken');
  const second = saved(7, 'guided', 7, 'flower', true), third = saved(7, 'transfer', 8, 'opening', true);
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [ROUND_KEY, second]);
  await openTools(page, '#learning-round-save'); await click(page, '重新讀取續學點');
  await expect(panel(page)).toContainText('此瀏覽器有第7課');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [ROUND_KEY, third]);
  await click(page, '接續已存教學');
  await expect(panel(page)).toContainText('續學點剛被其他頁更新');
  await kept(page); await expect(lesson(page)).toContainText('已收 1／5 組');
  page.off('dialog', record); expect(dialogs).toEqual([]);

  answer(page, LEAVE(3), true); await click(page, '接續已存教學');
  await expect(page.getByRole('heading', { level: 2, name: /^第7課/ })).toBeVisible();
  await expect(note(page)).toContainText('已接續第7課');
  expect(await read(page, ROUND_KEY)).toBe(third);
  expect(JSON.parse(await read(page, LEARN_KEY)).lessons).toEqual(JSON.parse(before[LEARN_KEY]).lessons);
  expect(errors).toEqual([]);
  expect(await others(page)).toEqual(otherSaves);
});

test('第7課：未存段落仍提醒；保存並暫停後重載與切到第3課都不再詢問', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await seeded(page);
  await click(page, '7. 帶你打一局'); await click(page, '換例自己試');
  await click(page, '你');
  await page.getByRole('group', { name: '選牌打出', exact: true }).getByRole('button', { name: '打出九條', exact: true }).first().dblclick();
  await expect(lesson(page)).toContainText('你打出九條 → 下家打出中 → 對家打出發 → 上家打出二筒');
  await cancelReload(page);
  await click(page, '保存並暫停');
  await expect.poll(() => read(page, ROUND_KEY)).not.toBeNull(); await expect(panel(page)).not.toContainText('本段尚未保存');
  await expect.poll(async () => (await course(page))?.lessons[6].read).toBe(true); await saveDone(page);
  const dialogs = [], record = d => { dialogs.push(d.message()); return d.dismiss(); };
  page.on('dialog', record);
  await click(page, '3. 五組牌加一對眼睛');
  await expect(page.getByRole('heading', { level: 2, name: /^第3課/ })).toBeVisible();
  page.off('dialog', record); expect(dialogs).toEqual([]);
  await reloadWithoutWarning(page);
  expect(errors).toEqual([]);
  expect(await others(page)).toEqual(otherSaves);
});
