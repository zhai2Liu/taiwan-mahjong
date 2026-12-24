// 精選實戰的製作流程。先跑 npm run check 產生 dist，再依序：
//   mine <資料夾> [局數=30000]  大量對局，遇到代表性抉擇就用同一副牌改打另一個選擇、同樣照均衡打完，記下兩邊得分（9 個程序約 6 分鐘）
//   stats <資料夾>              依 RULES 統計各類實際差距、依固定規則挑例子，寫入 STRATEGY-SHOWCASE.json
//   build                       依 STRATEGY-SHOWCASE.json 把牌局存成固定牌譜 src/strategy-showcase.ts
// 牌譜存好後不必跟著模型更新；重跑會換掉內容，TEXTS 的說明也要重寫。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { settle, startHand, play, turnOf, optionOf } from '../dist/strategy-drill.js';
import { explain, watchHand } from '../dist/strategy-watch.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { kindOf } from '../dist/tiles.js';
import { TEXTS } from './strategy-showcase-texts.mjs';

const SUMMARY = new URL('../STRATEGY-SHOWCASE.json', import.meta.url), MIN_GAP = 3, CLEAR_GAP = 8;
const run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
const faster = (a, b) => a.shanten < b.shanten || a.shanten === b.shanten && a.improving > b.improving;

/** 每一類的條件。b＝示範家的選擇，a＝對照的選擇；統計母體與挑例子用同一組條件，都只看當下的報告。 */
const RULES = {
  efficiency: ['牌效選擇', (b, a) => b.improving - a.improving >= 8],
  waitWide: ['選聽口', (b, a) => b.improving >= 2 * a.improving],
  callFaster: ['吃碰加速', (b, a) => b.net - a.net >= CLEAR_GAP],
  callTenpai: ['吃碰搶聽牌', (b, a) => b.net - a.net >= CLEAR_GAP],
  hold: ['忍住不吃碰', (b, a) => a.shanten > b.shanten || a.improving * 2 <= b.improving],
  holdTenpai: ['聽牌後不換聽', (b, a) => a.shanten === 0 && a.improving < b.improving],
  dodge: ['避開危險牌', (b, a) => a.dealIn >= 0.1 && b.dealIn <= 0.02],
  retreat: ['退一步防守', (b, a) => a.dealIn >= 0.1 && b.dealIn <= 0.02],
  pushTenpai: ['聽牌值得冒險', (b, a) => b.net - a.net >= CLEAR_GAP],
};
/** 回傳 [類型, 對照的選擇]；不在 RULES 裡的類型也記錄，統計後分不出高下所以沒有收錄。 */
function themes({ balanced: b, defender: d, options }) {
  const pass = options.find(x => x.type === 'PASS'), found = [];
  if (pass) {
    const alt = b === pass ? options.find(x => x !== pass) : pass;
    if (b !== pass) found.push([b.shanten >= pass.shanten ? 'callSame' : b.shanten === 0 ? 'callTenpai' : 'callFaster', alt]);
    else found.push([alt.shanten < pass.shanten ? 'holdFaster' : pass.shanten === 0 ? 'holdTenpai' : 'hold', alt]);
  } else {
    const fast = options.reduce((x, y) => faster(y, x) ? y : x);
    if (faster(fast, b)) found.push([fast.dealIn - b.dealIn >= 0.05 ? fast.shanten < b.shanten ? 'retreat' : 'dodge' : b.winPoints - fast.winPoints >= 8 ? 'bigger' : 'otherSlow', fast]);
    else {
      const second = options.filter(x => x.shanten === b.shanten && faster(b, x)).reduce((x, y) => !x || faster(y, x) ? y : x, undefined);
      if (second && b.improving - second.improving >= 4 && b.shanten <= 2) found.push([b.shanten === 0 ? 'waitWide' : 'efficiency', second]);
    }
    if (d !== b && b.dealIn >= 0.1 && d.dealIn <= b.dealIn / 3) found.push([b.shanten === 0 ? 'pushTenpai' : 'pushEarly', d]);
  }
  return found.filter(([, alt]) => b.net - alt.net >= MIN_GAP);
}
/** 換成 intent 之後照均衡打完，回傳結算。 */
function finish(session, intent) {
  session = run(play(session, intent));
  for (let turn = turnOf(session); ; turn = turnOf(session)) {
    if (turn.kind === 'over') return turn.observation.settlement;
    session = run(play(session, chooseBalanced(turn.observation, undefined, turn.report)));
  }
}
/** 照均衡打完一局，每個決定都交給 visit。 */
function playHand(seed, visit) {
  let session = run(settle(startHand(seed))), claimed = false, number = 0;
  for (;;) {
    const turn = turnOf(session); if (turn.kind === 'over') return { settlement: turn.observation.settlement, decisions: number };
    const intent = chooseBalanced(turn.observation, undefined, turn.report); number++;
    // 剛吃碰完的打牌已在吃碰時比較過；槓不在模型內。
    if (turn.report && !claimed && optionOf(turn.report, intent) === turn.report.balanced) visit(turn, number, session);
    claimed = intent.type === 'CHI' || intent.type === 'PON'; session = run(play(session, intent));
  }
}

function mineShard(from, to, out) {
  const lines = [], brief = ({ shanten, improving, dealIn, net }) => ({ shanten, improving, dealIn, net });
  for (let seed = from; seed < to; seed++) {
    const hits = [], { settlement, decisions } = playHand(seed, ({ report }, number, session) => {
      for (const [theme, alt] of themes(report)) hits.push({ seed, number, theme, id: alt.id, b: brief(report.balanced), a: brief(alt), other: finish(session, alt.intent).delta[0] });
    });
    lines.push(JSON.stringify({ hand: seed, decisions }), ...hits.map(hit => JSON.stringify({ ...hit, got: settlement.delta[0] })));
  }
  writeFileSync(out, lines.join('\n') + '\n');
}
async function mine(dir, hands = 30_000) {
  mkdirSync(dir, { recursive: true }); const parts = Math.max(1, Math.min(9, availableParallelism() - 3)), edge = i => 1 + Math.round(i * hands / parts);
  await Promise.all(Array.from({ length: parts }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), ['shard', edge(i), edge(i + 1), `${dir}/part-${i}.jsonl`]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
}
function stats(dir) {
  const rows = readdirSync(dir).filter(f => /^part-\d+\.jsonl$/.test(f)).flatMap(f => readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n').map(line => JSON.parse(line)));
  const hands = rows.filter(r => r.hand), used = new Set(), result = { hands: hands.length, decisions: hands.reduce((n, r) => n + r.decisions, 0), themes: {}, picks: [] };
  for (const [theme, [name, fits]] of Object.entries(RULES)) {
    const hits = rows.filter(r => r.theme === theme && fits(r.b, r.a)).sort((x, y) => x.seed - y.seed || x.number - y.number), gain = hits.reduce((n, h) => n + h.got - h.other, 0) / hits.length, groups = {};
    // 同一局的多次命中彼此相關，誤差以局為單位計算。
    for (const h of hits) groups[h.seed] = (groups[h.seed] ?? 0) + h.got - h.other - gain;
    const margin = 1.96 * Math.sqrt(Object.values(groups).reduce((n, x) => n + x * x, 0)) / hits.length, share = f => +(hits.filter(f).length / hits.length).toFixed(3);
    result.themes[theme] = { name, count: hits.length, gain: +gain.toFixed(2), margin: +margin.toFixed(2), better: share(h => h.got > h.other), same: share(h => h.got === h.other) };
    // 挑例子：從種子 1 往後，差 8 分以上、兩種打法在這副牌結局不同（不管哪邊好）、整局有 3–5 個關鍵抉擇；攻守類各取兩局，其他各一局。
    let want = ['dodge', 'retreat', 'pushTenpai'].includes(theme) ? 2 : 1;
    for (const h of hits) {
      if (!want) break;
      if (used.has(h.seed) || h.b.net - h.a.net < CLEAR_GAP || h.got === h.other || h.number < 3) continue;
      const { frames } = run(watchHand(h.seed, h.number)), keys = frames.filter(f => f.key), main = frames.find(f => f.decision?.number === h.number);
      if (!main.key || keys.length < 3 || keys.length > 5 || !explain(main).candidates.some(c => c.option.id === h.id)) continue;
      used.add(h.seed); want--; result.picks.push({ theme, seed: h.seed, main: h.number, other: h.id });
    }
  }
  console.table(result.themes); console.table(result.picks); writeFileSync(SUMMARY, JSON.stringify(result, null, 1) + '\n');
}
function build() {
  const { picks, ...summary } = JSON.parse(readFileSync(SUMMARY, 'utf8')), short = (_, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(6) : v;
  const exhibits = picks.map(({ theme, seed, main, other }) => {
    const text = TEXTS[seed]; if (!text) throw new Error(`種子 ${seed} 沒有說明文字`);
    const { frames, steps } = run(watchHand(seed, main)), keys = frames.filter(f => f.key).map(({ key, decision: { number, report } }) => ({ number, kind: key, report: { ...report, balanced: report.balanced.id, attacker: report.attacker.id, defender: report.defender.id } }));
    let result; playHand(seed, ({ report }, number, session) => { if (number === main) result = finish(session, report.options.find(o => o.id === other).intent); });
    const { self: { concealed } } = frames.find(f => f.decision?.number === main).observation, mine = frames.at(-1).observation.settlement;
    const ending = s => `${s.delta[0]}（${s.winner === null ? '流局' : `${s.winner} ${s.source}`}${s.externalTile ? ` ${kindOf(s.externalTile)}` : ''}）`;
    console.log(seed, theme, `第${main}手`, '示範家', ending(mine), '改打', other, ending(result));
    return { seed, theme, ...text, main, hand: concealed, steps, keys, other: { id: other, result } };
  });
  const body = exhibits.map(e => ` ${JSON.stringify(e, short)}`).join(',\n');
  writeFileSync(new URL('../src/strategy-showcase.ts', import.meta.url), `// 由 scripts/strategy-showcase.mjs build 產生的固定牌譜，請勿手改。\nimport type { Exhibit, ShowcaseTheme } from './strategy-watch.js';\nexport const SHOWCASE: { hands: number; decisions: number; themes: Record<string, ShowcaseTheme>; exhibits: Exhibit[] } = { ${JSON.stringify(summary).slice(1, -1)}, "exhibits": [\n${body}\n] };\n`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'shard') mineShard(+args[0], +args[1], args[2]);
else if (command === 'mine') await mine(args[0], args[1] && +args[1]);
else if (command === 'stats') stats(args[0]);
else if (command === 'build') build();
else throw new Error('用法：mine <資料夾> [局數]｜stats <資料夾>｜build');
