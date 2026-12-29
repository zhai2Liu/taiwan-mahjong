// 核對根 README 的正式遊戲網址與已建置 site 根目錄 .html 完全一致（需先 npm run build）。
// ponytail: 以正規式只解析行內連結 [文字](網址)，不認參考式、<自動連結>、HTML <a>，也不排除程式碼區塊；
// README 改用上述寫法或網址含括號／標題時，改用 Markdown 解析器。
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const base = 'https://zhai2liu.github.io/taiwan-mahjong/';
const fail = (msg) => { console.error(`check-pages: ${msg}`); process.exit(1); };

let pages;
try { pages = readdirSync(`${root}outputs/taiwan-mahjong/site`).filter((f) => f.endsWith('.html')); }
catch (e) { fail(`讀不到建置結果，請先 npm run build（${e.code}）`); }
if (!pages.includes('index.html')) fail('建置結果缺 index.html');

const expected = new Set(pages.map((f) => base + (f === 'index.html' ? '' : f)));
const actual = new Set([...readFileSync(`${root}README.md`, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)]
  .map((m) => m[1]).filter((u) => /^https?:\/\/zhai2liu\.github\.io\/taiwan-mahjong/i.test(u)));

const missing = [...expected].filter((u) => !actual.has(u));
const extra = [...actual].filter((u) => !expected.has(u));
if (missing.length || extra.length) fail(`README 缺少：${missing.join(' ') || '無'}；多出或拼錯：${extra.join(' ') || '無'}`);
console.log(`check-pages: README 與建置的 ${pages.length} 頁一致`);
