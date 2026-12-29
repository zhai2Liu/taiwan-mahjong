// 唯讀核對：目前磁碟上的策略模型檔與報告，是否與可信參考提交中的同路徑原文一致（僅容忍 CRLF/LF）。
// 用法：node outputs/taiwan-mahjong/docs/check-model.mjs [完整40位hex commit]
// 一致僅代表「與該提交內容相同」，不證明報告由此程式碼生成。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = join(dirname(fileURLToPath(import.meta.url)), '..');
const sha = process.argv[2] ?? 'c8443f58b06bcd5d87e237e9fb26ae66fcca138a';
const files = ['src/strategy.ts', 'src/strategy-weights.ts', 'scripts/strategy-lab.mjs', 'src/strategy-duel.ts', 'STRATEGY-CALIBRATION.json', 'STRATEGY-DUEL.json'];
const reports = { 'STRATEGY-CALIBRATION.json': 'metrics', 'STRATEGY-DUEL.json': 'styles' };
const lacking = (m) => { console.error(`資料不足：${m}`); process.exit(2); };
const git = (...a) => execFileSync('git', ['--no-lazy-fetch', '--no-replace-objects', '-C', base, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
const norm = (s) => s.replace(/\r\n/g, '\n');

if (!/^[0-9a-f]{40}$/.test(sha)) lacking(`參數須為完整40位小寫hex commit：${sha}`);
try { git('cat-file', '-e', `${sha}^{commit}`); } catch { lacking(`基準提交不可用：${sha}`); }
console.log(`基準 SHA：${sha}`);
const read = (f) => { try { return norm(readFileSync(join(base, f), 'utf8')); } catch { lacking(`無法讀取磁碟檔 ${f}`); } };
const show = (f) => { try { return norm(git('show', `${sha}:./${f}`)); } catch { lacking(`基準提交中缺少 ${f}`); } };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const parse = (f, s, where) => {
  let v; try { v = JSON.parse(s); } catch { lacking(`${where} ${f} 不是有效 JSON`); }
  if (!isObj(v)) lacking(`${where} ${f} 必須是非 null、非陣列的 JSON 物件`);
  return v;
};

const ver = /export const STRATEGY_VERSION = '([^']+)';/.exec(read('src/strategy.ts'))?.[1];
if (!ver) lacking('src/strategy.ts 找不到 STRATEGY_VERSION 字串常數');
const diffs = [];
for (const f of files) {
  const now = read(f), ref = show(f);
  if (!(f in reports)) { if (now !== ref) diffs.push(`${f}：內容與基準不同`); continue; }
  const r = parse(f, now, '磁碟'), b = parse(f, ref, '基準'), key = reports[f];
  if (typeof r.version !== 'string' || !r.version) lacking(`${f} 缺 version`);
  if (!Number.isInteger(r.hands) || r.hands <= 0) lacking(`${f} hands 必須是正整數`);
  if (!Number.isSafeInteger(r.firstSeed) || r.firstSeed < 0) lacking(`${f} firstSeed 必須是非負安全整數`);
  if (!isObj(r[key]) || !Object.keys(r[key]).length) lacking(`${f} ${key} 必須是非空、非陣列的物件`);
  console.log(`${f}：version=${r.version} hands=${r.hands} firstSeed=${r.firstSeed}`);
  if (r.version !== ver) diffs.push(`${f}：version ${r.version} ≠ strategy.ts ${ver}`);
  for (const k of ['version', 'hands', 'firstSeed']) if (r[k] !== b[k]) diffs.push(`${f}：${k} 磁碟 ${r[k]} ≠ 基準 ${b[k]}`);
  if (now !== ref) diffs.push(`${f}：內容與基準不同`);
}
if (diffs.length) { console.error('有差異：\n- ' + diffs.join('\n- ')); process.exit(1); }
console.log(`6 個檔案與提交 ${sha} 一致（僅容忍 CRLF/LF；不代表證明報告生成來源）。`);
