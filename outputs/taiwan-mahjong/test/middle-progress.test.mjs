import test from 'node:test';
import assert from 'node:assert/strict';
import { MIDDLE_KEY, decodeMiddle, emptyMiddle, encodeMiddle, saveMiddle } from '../dist/middle-progress.js';
import { encodeLearningProgress, emptyProgress } from '../dist/learning-progress.js';

const locks = { request: async (name, options, run) => { assert.deepEqual([name, options.mode, options.ifAvailable], [MIDDLE_KEY, 'exclusive', true]); return run({}); } };
const store = value => { const data = new Map(value === undefined ? [] : [[MIDDLE_KEY, value]]); return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };

test('中手進度往返一致；壞檔、新手進度、筆數不對、未讀先完成都拒絕', () => {
  const p = emptyMiddle(); p[2] = { read: true, guided: false, independent: true };
  assert.deepEqual(decodeMiddle(encodeMiddle(p)), p); assert.deepEqual(decodeMiddle(null), emptyMiddle());
  for (const bad of ['{broken', 'null', encodeLearningProgress(emptyProgress()), encodeMiddle(p).replace('middle-9-18-v1', 'x')]) assert.throws(() => decodeMiddle(bad));
  assert.throws(() => encodeMiddle(p.slice(1))); assert.throws(() => encodeMiddle(p.map(() => ({ read: false, guided: true, independent: false }))));
});
test('保存只在原文未變時寫入；衝突、鎖忙、無鎖都不動原檔', async () => {
  const old = encodeMiddle(emptyMiddle()), next = emptyMiddle(); next[0].read = true;
  const ok = store(old); assert.equal(await saveMiddle(ok, old, next, locks), encodeMiddle(next)); assert.deepEqual([...ok.data.keys()], [MIDDLE_KEY]);
  const changed = store(encodeMiddle(next)); await assert.rejects(saveMiddle(changed, old, next, locks), /CONFLICT/); assert.equal(changed.data.get(MIDDLE_KEY), encodeMiddle(next));
  const busy = store(old); await assert.rejects(saveMiddle(busy, old, next, { request: async (n, o, run) => run(null) }), /BUSY/);
  await assert.rejects(saveMiddle(busy, old, next, null), /LOCK_UNAVAILABLE/); assert.equal(busy.data.get(MIDDLE_KEY), old);
});
