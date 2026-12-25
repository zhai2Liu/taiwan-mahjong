// 精選實戰的製作流程。先跑 npm run check 產生 dist，再依序：
//   mine <資料夾> [局數=30000]  大量對局，遇到代表性抉擇就用同一副牌改打另一個選擇、同樣照均衡打完，記下兩邊得分（9 個程序約 6 分鐘）
//   stats <資料夾>              依 RULES 統計各類實際差距，再重洗牌山挑出成效清楚的例子，寫入 STRATEGY-SHOWCASE.json（約 9 分鐘）
//   stops                       主題以外的關鍵抉擇也重洗比較，只留差距清楚的，寫回 STRATEGY-SHOWCASE.json（約 6 分鐘）
//   build                       依 STRATEGY-SHOWCASE.json 把牌局存成固定牌譜 src/strategy-showcase.ts
//   bank <資料夾> [局數=80000]  另做關鍵手題庫：找第一個關鍵手，重洗牌山確認選對選錯真的有差，寫入 src/strategy-bank.ts（約 45 分鐘）；改了模型、規則或電腦打法就要重做
// 牌譜存好後不必跟著模型更新；重跑會換掉內容，TEXTS 的說明也要重寫。
import { fork } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { findKey, finishHand, rehearse, settle, startHand, play, turnOf, optionOf } from '../dist/strategy-drill.js';
import { explain, watchHand } from '../dist/strategy-watch.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { SAME_SCORE } from '../dist/strategy.js';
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
const finish = (session, intent) => run(finishHand(session, intent));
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
const PARTS = Math.max(1, Math.min(9, availableParallelism() - 3));
/** 分給多個程序同時算；argsOf 給出每一份的指令參數。 */
const spawn = argsOf => Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), argsOf(i).map(String)).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
async function mine(dir, hands = 30_000) {
  mkdirSync(dir, { recursive: true }); const edge = i => 1 + Math.round(i * hands / PARTS);
  await spawn(i => ['shard', edge(i), edge(i + 1), `${dir}/part-${i}.jsonl`]);
}

const reach = (seed, main) => { let start; playHand(seed, ({ report }, number, session) => { if (number === main) start = { session, report }; }); return start; };
/** 練習頁「從關鍵手開始」會停下來的那一手。 */
const keyOf = seed => { const found = run(findKey(seed, 1)); return found && { session: found.session, report: turnOf(found.session).report }; };
/** 示範家的選擇與對照的選擇，打出去是否當場放槍。 */
function struck({ seed, main, other }) {
  const { session, report } = reach(seed, main);
  return [report.balanced, report.options.find(o => o.id === other)].map(({ intent }) => { const { settlement: s } = turnOf(run(play(session, intent))).observation; return s?.source === 'ron' && s.delta[0] < 0; });
}
/** 停在那一手，示範家的選擇對上另一個選擇。 */
function trialOf({ seed, main = 0, other, rounds, salt }) {
  const { session, report } = main ? reach(seed, main) : keyOf(seed);
  return run(rehearse(session, report.balanced.intent, report.options.find(o => o.id === other).intent, rounds, Math.imul(seed * 64 + main, 2654435761) ^ Math.imul(salt, 0x9e3779b1)));
}
async function rehearseAll(tasks) {
  const dir = mkdtempSync(`${tmpdir()}/showcase-`); writeFileSync(`${dir}/tasks.json`, JSON.stringify(tasks));
  await spawn(i => ['rehearse', dir, i, PARTS]);
  return Array.from({ length: PARTS }, (_, i) => JSON.parse(readFileSync(`${dir}/done-${i}.json`, 'utf8'))).flat().sort((a, b) => a.at - b.at).map(({ trial }, at) => ({ ...tasks[at], trial }));
}
function rehearseShard(dir, part, parts) {
  const tasks = JSON.parse(readFileSync(`${dir}/tasks.json`, 'utf8'));
  writeFileSync(`${dir}/done-${part}.json`, JSON.stringify(tasks.flatMap((task, at) => at % parts === part ? [{ at, trial: task.rounds ? trialOf(task) : struck(task) }] : [])));
}
/** 例子要讓人看得懂為什麼，所以挑實際結局也說得通的：進攻類是示範家胡牌、另一種打法沒得分；防守類是示範家沒失分、另一種打法失分。 */
const DEFENSE = ['dodge', 'retreat'], EACH = 3, SHORTLIST = 36;
/** 重洗時各家手牌固定，另一張牌若剛好是對手等的牌就會次次放槍，那是事後才知道的事。進攻類要靠胡牌率拉開差距，不收這種例子。 */
const fair = (theme, { own, other }) => DEFENSE.includes(theme) || other.dealIn < 0.5 && own.win < 0.9 && own.win - other.win >= 0.1;
const telling = (theme, { got, other }) => DEFENSE.includes(theme) ? got >= 0 && other < 0 : got > 0 && other <= 0;
/** 關鍵手題庫：同一種子第一個關鍵手，均衡與另外兩種打法的淨期望分都差 KEY_NEAR 以上才進候選，再重洗牌山確認真的有差。 */
const KEY_NEAR = 2, KEY_LIMIT = { attack: 240, balance: 1400, defend: 200 }, KEY_KEEP = { attack: 24, balance: 30, defend: 16 };
/** 頁面讓人當場重洗任何一張牌，所以其餘候選（淨期望分差在誤差外的）也不能平均多出 RIVAL 分以上。 */
const RIVAL = 3;
const rivalsOf = ({ balanced, options }, known) => options.filter(x => x !== balanced && !known.includes(x.id) && balanced.net - x.net >= SAME_SCORE).map(x => x.id);
/** 有任何一個其餘候選平均多出 worst 分以上的，回傳它的種子。 */
const beaten = async (list, rounds, salt, worst = RIVAL) => new Set((await rehearseAll(list.flatMap(({ seed, main, rivals }) => rivals.map(other => ({ seed, main, other, rounds, salt }))))).filter(x => x.trial.gain < -worst).map(x => x.seed));
function keyShard(dir, from, to, part) {
  const found = [];
  for (let seed = from; seed < to; seed++) {
    const start = keyOf(seed); if (!start) continue;
    const { session, report: { balanced: b, attacker, defender, stance } } = start, others = [attacker, defender].filter(x => x !== b);
    if (turnOf(session).observation.available && others.every(x => b.net - x.net >= KEY_NEAR)) found.push({ seed, stance, others: others.map(x => ({ id: x.id, bold: x === attacker })),
      rivals: rivalsOf(start.report, others.map(x => x.id)) });
  }
  writeFileSync(`${dir}/key-${part}.json`, JSON.stringify(found));
}
/** 差距要來自這一手的理由：比最攻少放槍，比最守多胡牌（而且最守的那張不能剛好常放槍）。否則多半是對手手上剛好握著那些牌，學不到東西。 */
const explained = ({ bold, trial: { own, other } }) => bold ? other.dealIn - own.dealIn >= 0.1 : own.win - other.win >= 0.1 && other.dealIn < 0.5;
async function bank(dir, hands = 80_000) {
  mkdirSync(dir, { recursive: true }); const edge = i => 1 + Math.round(i * hands / PARTS);
  await spawn(i => ['keys', dir, edge(i), edge(i + 1), i]);
  const first = (list, limit) => Object.keys(limit).flatMap(stance => list.filter(x => x.stance === stance).slice(0, limit[stance])), count = list => list.reduce((n, x) => ({ ...n, [x.stance]: (n[x.stance] ?? 0) + 1 }), {});
  let list = Array.from({ length: PARTS }, (_, i) => JSON.parse(readFileSync(`${dir}/key-${i}.json`, 'utf8'))).flat(); console.log('候選', count(list)); list = first(list, KEY_LIMIT);
  // 每一輪換一批牌山：60 次粗篩、300 次確認，最後 1,000 次才是頁面上的數字；差距都要超過誤差。
  for (const [rounds, salt, least] of [[60, 1, 8], [300, 2, 6], [1000, 3, 5]]) {
    const done = await rehearseAll(list.flatMap(({ seed, others }) => others.map(({ id }) => ({ seed, other: id, rounds, salt }))));
    list = list.map(x => ({ ...x, others: x.others.map(o => ({ ...o, trial: done.find(d => d.seed === x.seed && d.other === o.id).trial })) })).filter(x => x.others.every(o => o.trial.gain >= least && (rounds < 300 || o.trial.gain > o.trial.margin && explained(o))));
    if (rounds === 300) {
      list = first(list, Object.fromEntries(Object.entries(KEY_KEEP).map(([k, n]) => [k, n * 2])));
      for (const [tries, mix, worst] of [[100, 4, 8], [300, 5, RIVAL]]) {
        const worse = await beaten(list, tries, mix, worst); list = list.filter(x => !worse.has(x.seed)); console.log('其他候選', tries, count(list));
      }
      list = first(list, KEY_KEEP);
    }
    console.log(rounds, count(list)); writeFileSync(`${dir}/bank-${rounds}.json`, JSON.stringify(list));
  }
  writeFileSync(new URL('../src/strategy-bank.ts', import.meta.url), `// 由 scripts/strategy-showcase.mjs bank 產生，請勿手改。\nimport type { BankHand } from './strategy-drill.js';\nexport const BANK: readonly BankHand[] = [\n${list.sort((a, b) => a.seed - b.seed).map(({ seed, others }) => `  ${JSON.stringify({ seed, others: others.map(({ id, trial }) => ({ id, trial })) })}`).join(',\n')}\n];\n`);
}
async function stats(dir) {
  const rows = readdirSync(dir).filter(f => /^part-\d+\.jsonl$/.test(f)).flatMap(f => readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n').map(line => JSON.parse(line)));
  const hands = rows.filter(r => r.hand), shortlist = [], result = { hands: hands.length, decisions: hands.reduce((n, r) => n + r.decisions, 0), themes: {}, picks: [] };
  for (const [theme, [name, fits]] of Object.entries(RULES)) {
    const hits = rows.filter(r => r.theme === theme && fits(r.b, r.a)).sort((x, y) => x.seed - y.seed || x.number - y.number), gain = hits.reduce((n, h) => n + h.got - h.other, 0) / hits.length, groups = {};
    // 同一局的多次命中彼此相關，誤差以局為單位計算。
    for (const h of hits) groups[h.seed] = (groups[h.seed] ?? 0) + h.got - h.other - gain;
    const margin = 1.96 * Math.sqrt(Object.values(groups).reduce((n, x) => n + x * x, 0)) / hits.length, share = f => +(hits.filter(f).length / hits.length).toFixed(3);
    result.themes[theme] = { name, count: hits.length, gain: +gain.toFixed(2), margin: +margin.toFixed(2), better: share(h => h.got > h.other), same: share(h => h.got === h.other) };
    // 防守類的成效看那張牌會不會當場放槍。
    if (DEFENSE.includes(theme)) { const all = await rehearseAll(hits.map(h => ({ seed: h.seed, main: h.number, other: h.id }))); result.themes[theme].struck = [0, 1].map(side => +(all.filter(x => x.trial[side]).length / all.length).toFixed(3)); }
    // 從種子 1 往後收進候選：淨期望分差 8 分以上、第 3 手以後、還有牌可摸、結局說得通、整局有 3–5 個關鍵抉擇。
    let room = SHORTLIST;
    for (const h of hits) {
      if (!room) break;
      if (h.b.net - h.a.net < CLEAR_GAP || h.number < 3 || !telling(theme, h)) continue;
      const { frames } = run(watchHand(h.seed, h.number)), keys = frames.filter(f => f.key), main = frames.find(f => f.decision?.number === h.number);
      if (!main.key || !main.observation.available || keys.length < 3 || keys.length > 5 || !explain(main).candidates.some(c => c.option.id === h.id)) continue;
      room--; shortlist.push({ theme, seed: h.seed, main: h.number, other: h.id, rivals: rivalsOf(main.decision.report, [h.id]) });
    }
  }
  // 各重洗 60 次，每類留下差距最大的 7 局再洗 400 次決定人選，最後換一批牌山洗 1,000 次；頁面只用最後這批，避免挑到剛好運氣好的數字。
  const ranked = async (list, rounds, salt) => (await rehearseAll(list.map(x => ({ ...x, rounds, salt })))).filter(x => fair(x.theme, x.trial)).sort((x, y) => y.trial.gain - x.trial.gain);
  const wide = await ranked(shortlist, 60, 1), screened = await ranked(Object.keys(RULES).flatMap(theme => wide.filter(x => x.theme === theme).slice(0, 7)), 400, 2), used = await beaten(screened, 300, 5), chosen = [];
  for (const theme of Object.keys(RULES).sort((x, y) => result.themes[y].gain - result.themes[x].gain)) {
    let want = EACH;
    for (const x of screened) if (want && x.theme === theme && !used.has(x.seed)) { used.add(x.seed); want--; chosen.push(x); }
  }
  result.picks = (await rehearseAll(chosen.map(x => ({ ...x, rounds: 1000, salt: 3 })))).filter(({ theme, trial }) => fair(theme, trial) && trial.gain - trial.margin >= 10).map(({ theme, seed, main, other, trial }) => ({ theme, seed, main, other, trial }));
  for (const theme of Object.keys(RULES)) console.log(theme, shortlist.filter(x => x.theme === theme).length, screened.filter(x => x.theme === theme).slice(0, 5).map(x => `${x.seed}/${x.main} ${x.trial.gain}±${x.trial.margin}`).join('  '));
  console.table(result.themes); console.table(result.picks.map(({ trial: { own, other: alt, gain, margin }, ...x }) => ({ ...x, gain, margin, own: Object.values(own).join(' '), alt: Object.values(alt).join(' ') }))); writeFileSync(SUMMARY, JSON.stringify(result, null, 1) + '\n');
}
/** 主題以外的關鍵抉擇也要看得出成效：和解說裡的另一個選擇重洗比較，分不出高下的就不停下來講。300 次篩選，頁面用另一批 1,000 次。 */
async function stops() {
  const summary = JSON.parse(readFileSync(SUMMARY, 'utf8')), clear = ({ trial: { gain, margin } }) => Math.abs(gain) > margin;
  let list = summary.picks.flatMap(({ seed, main }) => run(watchHand(seed, main)).frames.filter(f => f.key && f.decision.number !== main).flatMap(f => {
    const own = f.decision.report.balanced, other = explain(f).candidates.find(c => c.option.id !== own.id); return other ? [{ seed, main: f.decision.number, other: other.option.id }] : []; }));
  console.log('其他關鍵抉擇', list.length);
  for (const [rounds, salt] of [[300, 6], [1000, 7]]) { list = (await rehearseAll(list.map(x => ({ ...x, rounds, salt })))).filter(clear); console.log(rounds, list.length); }
  for (const p of summary.picks) p.stops = list.filter(x => x.seed === p.seed).map(({ main, other, trial }) => ({ number: main, other, trial }));
  writeFileSync(SUMMARY, JSON.stringify(summary, null, 1) + '\n');
}
function build() {
  const { picks, ...summary } = JSON.parse(readFileSync(SUMMARY, 'utf8')), short = (_, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(6) : v;
  // 各類輪流排：同類連著放，看完一局就猜得到下一局的答案。
  const nth = p => picks.filter(x => x.theme === p.theme).indexOf(p);
  const exhibits = [...picks].sort((a, b) => nth(a) - nth(b)).map(({ theme, seed, main, other, trial, stops }) => {
    const text = TEXTS[seed]; if (!text) throw new Error(`種子 ${seed} 沒有說明文字`);
    const { frames, steps } = run(watchHand(seed, main)), effects = new Map(stops.map(({ number, ...effect }) => [number, effect])),
      keys = frames.filter(f => f.key && (f.decision.number === main || effects.has(f.decision.number))).map(({ key, decision: { number, report } }) => ({ number, kind: key, report: { ...report, balanced: report.balanced.id, attacker: report.attacker.id, defender: report.defender.id }, effect: effects.get(number) }));
    const frame = frames.find(f => f.decision?.number === main), { session, report } = reach(seed, main);
    const result = finish(session, report.options.find(o => o.id === other).intent);
    const extra = explain(frame).candidates.filter(({ option }) => option.id !== report.balanced.id && option.id !== other).map(({ option }) => {
      const sample = trialOf({ seed, main, other: option.id, rounds: trial.rounds, salt: 3 });
      return { id: option.id, side: sample.other, result: finish(session, option.intent) };
    });
    const { self: { concealed } } = frame.observation, mine = frames.at(-1).observation.settlement;
    const ending = s => `${s.delta[0]}（${s.winner === null ? '流局' : `${s.winner} ${s.source}`}${s.externalTile ? ` ${kindOf(s.externalTile)}` : ''}）`;
    console.log(seed, theme, `第${main}手`, '示範家', ending(mine), '改打', other, ending(result));
    return { seed, theme, ...text, main, hand: concealed, steps, keys, other: { id: other, result }, trial, extra: extra.length ? extra : undefined };
  });
  const body = exhibits.map(e => ` ${JSON.stringify(e, short)}`).join(',\n');
  writeFileSync(new URL('../src/strategy-showcase.ts', import.meta.url), `// 由 scripts/strategy-showcase.mjs build 產生的固定牌譜，請勿手改。\nimport type { Exhibit, ShowcaseTheme } from './strategy-watch.js';\nexport const SHOWCASE: { hands: number; decisions: number; themes: Record<string, ShowcaseTheme>; exhibits: Exhibit[] } = { ${JSON.stringify(summary).slice(1, -1)}, "exhibits": [\n${body}\n] };\n`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'shard') mineShard(+args[0], +args[1], args[2]);
else if (command === 'mine') await mine(args[0], args[1] && +args[1]);
else if (command === 'keys') keyShard(args[0], +args[1], +args[2], +args[3]);
else if (command === 'bank') await bank(args[0], args[1] && +args[1]);
else if (command === 'rehearse') rehearseShard(args[0], +args[1], +args[2]);
else if (command === 'stats') await stats(args[0]);
else if (command === 'stops') await stops();
else if (command === 'build') build();
else throw new Error('用法：mine <資料夾> [局數]｜stats <資料夾>｜stops｜build｜bank <資料夾> [局數]');
