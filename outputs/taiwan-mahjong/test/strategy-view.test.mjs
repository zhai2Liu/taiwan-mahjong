import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateStrategy, breakEvenDealIn } from '../dist/strategy.js';
import { strategySection, strategyReason, strategyActionName, strategyScore, strategyGapShort, choiceLoss, percent } from '../dist/strategy-view.js';
import { reviewStrategy, showHandReview } from '../dist/hand-review-view.js';
import { buildHandReview } from '../dist/hand-review.js';
import { captureDecision } from '../dist/decision-snapshot.js';
import { getObservation } from '../dist/engine.js';
import { render } from '../dist/view.js';
import { kindOf } from '../dist/tiles.js';
import { fixture, discard, WIN } from './fixtures.mjs';

// 只實作畫面程式會用到的 DOM；版面與真瀏覽器行為另以截圖及 e2e 檢查。
class Element {
  children = []; listeners = {}; attributes = {}; dataset = {}; style = {}; className = ''; own = ''; hidden = false; open = false;
  classList = { add: name => { this.className += ` ${name}`; }, toggle() {}, contains: name => this.className.split(' ').includes(name) };
  constructor(tag) { this.tag = tag; }
  get textContent() { return this.own + this.children.map(c => c.textContent ?? c).join(''); }
  set textContent(text) { this.own = text; this.children = []; }
  append(...items) { for (const item of items) { this.children.push(item); if (item instanceof Element) item.parent = this; } }
  replaceChildren(...items) { this.own = ''; this.children = []; this.append(...items); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  insertAdjacentElement() {} contains() { return false; } focus() {} showModal() {} matches() { return false; }
  all() { return [this, ...this.children.flatMap(c => c instanceof Element ? c.all() : [])]; }
  querySelectorAll(selector) {
    const [, tag, name, data] = /^([a-z0-9]*)(?:\.([\w-]+))?(?:\[data-([\w-]+).*\])?$/.exec(selector) ?? [];
    return this.all().slice(1).filter(e => (!tag || e.tag === tag) && (!name || e.classList.contains(name)) && (!data || data.replace(/-(.)/g, (_, c) => c.toUpperCase()) in e.dataset));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}
globalThis.document = { createElement: tag => new Element(tag), createElementNS: (_ns, tag) => new Element(tag), querySelector: () => null, activeElement: null, body: new Element('body') };

const risk = (seat, tag, dealIn = 0.05) => ({ seat, tag, proven: tag === 'passed' || tag === 'exhausted', wait: dealIn, dealIn });
/** 手造候選：net 由各欄算出，和引擎同一條公式，不依賴任何模型係數。 */
function option(id, { type = 'DISCARD', kind = id, winRate = 0.2, winPoints = 100, dealIn = 0.05, dealInLoss = 60, later = 0.1, tags = ['middle', 'middle', 'middle'], ...rest } = {}) {
  const attack = (1 - dealIn) * winRate * winPoints, defense = dealIn * dealInLoss + (1 - dealIn) * later * 60;
  return { id, type, kind, intent: type === 'DISCARD' ? { type, tileId: `${kind}#0` } : { type, windowId: 'w', ownTiles: [] }, shanten: 1, improving: 8, closed: true, winRate, winPoints, winTai: 2,
    dealIn, dealInLoss, laterDealIn: later, laterLoss: 60, oppSelfDraw: 0, oppSelfDrawLoss: 60, attack, defense, net: attack - defense, safeLeft: 3, risks: kind ? tags.map((tag, i) => risk(i + 1, tag, dealIn / 3)) : [], ...rest };
}
function reportOf(options, attacker, defender, stance = 'balance') {
  const sorted = [...options].sort((a, b) => b.net - a.net), by = id => sorted.find(o => o.id === id);
  return { version: 'test', turnsLeft: 8, options: sorted, balanced: sorted[0], attacker: by(attacker), defender: by(defender), stance,
    opponents: [1, 2, 3].map(seat => ({ seat, melds: 1, discards: 5, tenpai: 0.3, tai: 2, payment: 60, dealer: seat === 2 })) };
}
const sample = () => reportOf([option('5m', { winRate: 0.3, dealIn: 0.4 }), option('9p', { winRate: 0.25, dealIn: 0.02 }), option('1z', { winRate: 0.05, dealIn: 0, dealInLoss: 0, tags: ['exhausted', 'passed', 'exhausted'] })], '5m', '1z');
const observations = () => [getObservation(fixture(), 0), getObservation(fixture({ hands: { 0: '123m456m123p456p789s1z7z' } }), 0),
  getObservation(discard(fixture({ hands: { 0: '2m', 1: '1345m67m123p456p789s1z' } }), 0, '2m'), 1)];

test('分數格式：正數加號、一位小數、不出現負零', () => {
  assert.deepEqual([12.34, 0.04, 0, -0.04, -0, -3.25, 100].map(strategyScore), ['+12.3', '0.0', '0.0', '0.0', '0.0', (-3.25).toFixed(1), '+100.0']);
});

test('打法名稱涵蓋打牌、過、吃後與碰後', () => {
  assert.deepEqual([option('5m'), option('p', { type: 'PASS', kind: null }), option('c', { type: 'CHI', kind: '9p' }), option('k', { type: 'PON', kind: '1z' })].map(strategyActionName), ['打五萬', '過', '吃後打九筒', '碰後打東']);
});

test('選擇差距最小為零，找不到候選時丟錯，不默默當成零', () => {
  const r = sample();
  assert.equal(choiceLoss(r, r.balanced.id), 0);
  assert.ok(Math.abs(choiceLoss(r, '5m') - (r.balanced.net - r.attacker.net)) < 1e-9);
  assert.equal(choiceLoss({ ...r, balanced: { ...r.balanced, net: -999 } }, '5m'), 0);
  assert.throws(() => choiceLoss(r, '沒有這張'), /UNKNOWN_STRATEGY_OPTION/);
});

test('推理用門檻說明取捨；結論方向和引擎的門檻一致', () => {
  const r = sample(), gate = o => strategyReason(r, o, 0).find(s => s.includes('才比'));
  const limit = o => `${(breakEvenDealIn(o, r.defender) * 100).toFixed(1)}%`;
  assert.ok(r.balanced.dealIn < breakEvenDealIn(r.balanced, r.defender)); assert.match(gate(r.balanced), /^這張放槍率 2\.0%，低於 .*值得打。$/); assert.ok(gate(r.balanced).includes(limit(r.balanced)));
  assert.ok(r.attacker.dealIn > breakEvenDealIn(r.attacker, r.defender)); assert.match(gate(r.attacker), /不值得冒這個險。$/); assert.ok(gate(r.attacker).includes(limit(r.attacker)));
  assert.match(gate(r.defender), /^均衡建議的「打九筒」放槍率/); // 解釋最守的一張時，說明為什麼可以多冒一點險。
  const guard = reportOf([option('5m', { winRate: 0.1, dealIn: 0.4 }), option('1z', { winRate: 0.09, dealIn: 0, dealInLoss: 0 })], '5m', '1z', 'defend');
  assert.match(strategyReason(guard, guard.balanced, 0)[1], /^最攻的「打五萬」放槍率 40\.0%.*不值得冒這個險。$/);
  const hopeless = reportOf([option('1z', { winRate: 0.2, dealIn: 0, dealInLoss: 0 }), option('5m', { winRate: 0.01 })], '1z', '1z', 'attack');
  assert.match(strategyReason(hopeless, hopeless.options[1], 0)[1], /^就算這張完全不放槍/);
});

test('進攻差在哪：同樣遠比有效牌與進了之後，遠近不同就說距離；沒有胡牌機會時不比', () => {
  const say = (a, b) => { const r = reportOf([option('5m', { winRate: 0.3, dealIn: 0, ...a }), option('9p', { winRate: 0.2, dealIn: 0, ...b })], '5m', '5m'); return [r.options[0], r.options[1]].map(o => strategyReason(r, o, 0).find(s => /有效牌|有效進牌/.test(s)) ?? null); };
  const [best, other] = say({ improving: 8, next: 5.2 }, { improving: 12, next: 2.6 });
  assert.equal(best, '「打五萬」有效牌 8 張，聽牌後平均約剩 5.2 張能胡；「打九筒」有效牌 12 張，聽牌後平均約剩 2.6 張能胡。進得快和聽得好，這兩張不能兼得。');
  assert.match(other, /^「打九筒」有效牌 12 張.*；「打五萬」有效牌 8 張/);
  assert.doesNotMatch(say({ improving: 12, next: 5.2 }, { improving: 8, next: 2.6 })[0], /不能兼得/);
  assert.match(say({ shanten: 2, improving: 20, next: 9.4 }, { shanten: 2, improving: 18, next: 9 })[0], /再進一步後平均約剩 9 張有效牌/);
  assert.match(say({ shanten: 1 }, { shanten: 2 })[0], /^「打五萬」後.*，「打九筒」後.*。$/);
  assert.deepEqual(say({}, { winRate: 0 }), [null, null]); // 錄好的牌譜沒有 next 時只比有效牌，不會寫出 undefined。
  assert.doesNotMatch(say({}, {})[0], /undefined|NaN|進了之後|聽牌後/);
});

test('只有已證明的牌能說保證，其餘用機率語氣，並照相對座位稱呼', () => {
  const text = (tags, own = 0) => { const o = option('5m', { risks: tags.map((tag, i) => risk((own + i + 1) % 4, tag)) }); return strategyReason(reportOf([o], '5m', '5m'), o, own).find(s => s.includes('安全性')); };
  for (const tag of ['passed', 'exhausted']) assert.match(text([tag, tag, tag]), /保證胡不了/);
  for (const tag of ['ownDiscard', 'suji', 'fewLeft', 'liveHonor', 'middle', 'edge', 'sameSuit', 'plain']) assert.doesNotMatch(text([tag, tag, tag]).replaceAll('不是保證', ''), /保證|一定|絕對/, tag);
  assert.match(text(['ownDiscard', 'plain', 'plain']), /對下家，他自己打過這張.*沒有振聽，不是保證；對對家、上家，/);
  assert.match(text(['passed', 'plain', 'edge'], 3), /^打五萬的安全性：對下家，他上次打牌後.*；對對家，沒有特別.*；對上家，靠邊/);
});

test('真實局面的每個候選都有 2–5 句完整推理，且不洩漏非數值', () => {
  for (const o of observations()) {
    const r = evaluateStrategy(o); assert.ok(r);
    for (const choice of r.options) {
      const reasons = strategyReason(r, choice, o.seat);
      assert.ok(reasons.length >= 2 && reasons.length <= 5, `${choice.id} ${reasons.length}`);
      for (const s of reasons) { assert.match(s, /。$/); assert.doesNotMatch(s, /undefined|null|NaN|Infinity|-0\.0/); }
      if (!choice.risks.some(x => x.proven)) assert.doesNotMatch(reasons.join('').replaceAll('不是保證', ''), /保證/);
    }
  }
});

test('攻守區塊：結論、三欄對照、三家威脅、可聚焦的完整候選表與限制說明', () => {
  const r = sample(), section = strategySection(r, 0, '5m'), text = section.textContent;
  assert.match(section.querySelector('h4').textContent, /建議：打九筒.*攻守兼顧/);
  assert.match(section.querySelector('.strategy-gap').textContent, new RegExp(`少 ${choiceLoss(r, '5m').toFixed(1)} 分`));
  const compare = section.querySelector('.strategy-compare');
  assert.deepEqual(compare.querySelector('thead').querySelectorAll('.strategy-role').map(e => e.textContent), ['最攻', '均衡', '最守']);
  assert.deepEqual(compare.querySelector('tbody').querySelectorAll('th').map(e => e.textContent), ['離聽牌', '有效牌', ...(r.options.some(o => typeof o.next === 'number') && [r.attacker, r.balanced, r.defender].some(o => typeof o.next === 'number' && o.improving) ? ['進了之後'] : []), '胡牌率', '胡了約拿', '這張放槍率', '淨期望分']);
  assert.equal(section.querySelector('.strategy-threats').querySelectorAll('li').length, 3); assert.match(text, /對家（莊家）/);
  const detail = section.querySelector('.strategy-all'), scroll = detail.querySelector('.strategy-scroll'), table = scroll.querySelector('table');
  assert.equal(detail.open, false); assert.equal(scroll.tabIndex, 0); assert.ok(scroll.attributes['aria-label']); assert.ok(table.querySelector('caption').textContent);
  assert.ok(table.querySelector('thead').querySelectorAll('th').every(e => e.attributes.scope === 'col'));
  const rows = table.querySelector('tbody').querySelectorAll('tr'); assert.ok(rows.every(e => e.children[0].tag === 'th' && e.children[0].attributes.scope === 'row'));
  assert.deepEqual(rows.map(e => e.children[1].textContent), r.options.map(o => strategyScore(o.net)));
  assert.match(rows.at(-1).textContent + rows[0].textContent, /你的選擇/); assert.match(text, /電腦互打模擬校準.*不是真人統計.*不保證/);
  assert.equal(strategySection(r, 0).querySelector('.strategy-gap'), null); // 還沒出牌時不談差距。
});

test('同一選擇合併成一欄；差距在誤差內不判錯', () => {
  const close = reportOf([option('5m'), option('6m', { winPoints: 99 })], '5m', '5m', 'attack');
  assert.ok(choiceLoss(close, '6m') > 0 && choiceLoss(close, '6m') < 0.5);
  const section = strategySection(close, 0, '6m');
  assert.deepEqual(section.querySelectorAll('.strategy-role').map(e => e.textContent), ['最攻＝均衡＝最守']);
  assert.match(section.querySelector('.strategy-gap').textContent, /在模型誤差內，視為同樣好/); assert.equal(strategyGapShort(close, '6m'), '同樣好');
  assert.match(strategySection(close, 0, '5m').querySelector('.strategy-gap').textContent, /就是均衡建議/);
});

test('尾盤已無胡牌機會：不列最攻，改說只比誰賠得少', () => {
  const o = getObservation(fixture({ hands: { 0: '147m147p147s1234567z9m' }, available: 0 }), 0), r = evaluateStrategy(o), section = strategySection(r, 0);
  assert.equal(r.attacker.winRate, 0); assert.equal(r.stance, 'defend');
  assert.doesNotMatch(section.textContent, /最攻/); assert.match(section.textContent, /已經沒有胡牌機會，只比誰賠得少/);
});

test('三家威脅：新版讀牌生效時寫出新版數字並說明攻守用原估計；回退格說明沿用；沒係數時只寫攻守算式用的那個', () => {
  const threats = r => strategySection(r, 0).querySelector('.strategy-threats').textContent;
  const o = getObservation(fixture(), 0), plain = evaluateStrategy(o, undefined, null);
  assert.doesNotMatch(threats(plain), /新版|原估計/);
  for (const p of plain.opponents) assert.match(threats(plain), new RegExp(`聽牌機率約 ${percent(p.tenpai).replace('.', '\\.')}`));
  const expected = p => p.read === p.tenpai ? `聽牌機率約 ${percent(p.read)}（這種組數與張數新版沿用原估計，攻守算式也用這個數字）`
    : `聽牌機率約 ${percent(p.read)}（新版讀牌；攻守算式用原估計 ${percent(p.tenpai)}）`;
  // 預設係數（已通過驗收）與全零係數、兩種牌桌；新版格與回退格兩種寫法都要出現（最後一行檢查）。
  const mixed = getObservation(fixture({ melds: { 1: [{ tiles: '999m' }, { tiles: '111p' }], 2: [{ tiles: '999s' }, { tiles: '111s' }] } }), 0);
  const seen = new Set();
  for (const obs of [o, mixed]) for (const weights of [undefined, Array(29).fill(0)]) {
    const r = evaluateStrategy(obs, undefined, weights);
    for (const p of r.opponents) { assert.equal(typeof p.read, 'number'); assert.ok(threats(r).includes(expected(p)), expected(p)); seen.add(p.read === p.tenpai); }
  }
  assert.deepEqual([...seen].sort(), [false, true], '新版格與回退格的說法都要測到');
});

const model = (game, selectedTile = null) => ({ game, selectedTile, drawnTile: null, busy: false, paused: false, coachEnabled: true, speed: 'normal', status: '', notice: '', hasSave: true });
function rendered(game, selectedTile) { const root = new Element('div'); render(root, model(game, selectedTile), () => {}); return root; }
function coach(game, selectedTile) { return rendered(game, selectedTile).querySelector('.coach-panel'); }
const ADVANCED = '進階明細：完整候選表與推算';

test('建議卡直接列出均衡建議的數據與白話理由，不必展開', () => {
  const o = getObservation(fixture(), 0), r = evaluateStrategy(o), b = r.balanced;
  const card = rendered(o).querySelector('.coach-hint');
  assert.ok(card.querySelector('.coach-hint-title').textContent.startsWith(`建議${strategyActionName(b)}`));
  assert.ok(card.querySelector('.coach-hint-stance').textContent);
  const reason = card.querySelector('.coach-hint-reason').textContent;
  assert.match(reason, /。$/); assert.doesNotMatch(reason, /undefined|NaN|進攻期望|防守代價|保證/);
  const metrics = Object.fromEntries(card.querySelector('.coach-metrics').querySelectorAll('div').map(m => [m.children[0].textContent, m.children[1].textContent]));
  assert.deepEqual(Object.keys(metrics), ['離聽牌', '有效進牌', '估放槍率', '估胡牌率', '胡了約拿', '淨期望分']);
  assert.equal(metrics['離聽牌'], b.shanten === 0 ? '已聽牌' : `至少 ${b.shanten} 張`);
  assert.equal(metrics['有效進牌'], `${b.improving} 張`); assert.equal(metrics['估放槍率'], percent(b.dealIn));
  assert.equal(metrics['估胡牌率'], percent(b.winRate)); assert.equal(metrics['胡了約拿'], `${Math.round(b.winPoints)} 分`); assert.equal(metrics['淨期望分'], strategyScore(b.net));
  // 選別張：建議的數字不變，你選的數字只出現在以「你選」開頭的比較句。
  const other = r.options.find(x => x.id !== b.id && x.type === 'DISCARD'), picked = rendered(o, other.intent.tileId).querySelector('.coach-hint');
  assert.equal(picked.querySelector('.coach-metrics').textContent, card.querySelector('.coach-metrics').textContent);
  const compare = picked.querySelector('.coach-hint-compare').textContent;
  assert.ok(compare.startsWith(`你選${strategyActionName(other)}：`)); assert.ok(compare.includes(`胡牌率 ${percent(other.winRate)}`)); assert.ok(compare.includes(`進牌 ${other.improving} 張`));
  assert.ok(rendered(o, b.intent.tileId).querySelector('.coach-hint-compare').textContent.endsWith('就是建議。'));
  assert.equal(card.querySelector('.coach-hint-compare').textContent, '點選其他牌可比較');
});

test('多種吃法：理由不會出現「吃後打X比吃後打X多幾分」這種分不出的比較', () => {
  const o = getObservation(discard(fixture({ turn: 3, hands: { 3: '3m', 0: '1245m 789p 456s 99s 123z' } }), 3, '3m'), 0), r = evaluateStrategy(o);
  assert.ok(o.legalActions.filter(a => a.type === 'CHI').length > 1);
  const reason = rendered(o).querySelector('.coach-hint-reason').textContent, name = strategyActionName(r.balanced);
  assert.ok(reason.split(name).length - 1 <= 1, reason);
  assert.ok(reason.split('。').filter(Boolean).length <= 3, reason); // 前綴＋至多兩句。
  assert.doesNotMatch(reason, /undefined|NaN/);
});

test('教練面板帶出均衡建議與所選牌的差距；牌效收進細節', () => {
  const o = getObservation(fixture(), 0), r = evaluateStrategy(o), last = r.options.at(-1);
  const panel = coach(o, last.intent.tileId), summary = panel.children[0].textContent;
  // 收合時不給答案：逐張點選都不能從摘要看出差幾分或哪張是建議。
  for (const x of r.options) assert.equal(coach(o, x.intent.tileId).children[0].textContent, ADVANCED);
  assert.equal(summary, ADVANCED); assert.doesNotMatch(summary, /教練分析/); assert.ok(panel.textContent.includes(`建議：${strategyActionName(r.balanced)}`));
  assert.equal(panel.querySelector('.coach-key'), null); // 重點數據已移到建議卡，明細不重複。
  assert.ok(panel.querySelector('.strategy-section')); assert.equal(panel.querySelector('.strategy-gap'), null);
  for (const reason of strategyReason(r, last, 0)) assert.ok(panel.querySelector('.strategy-choice').textContent.includes(reason));
  assert.match(panel.querySelector('.strategy-efficiency').textContent, /牌效較佳候選.*攻守比較/);
});

test('攻守計算丟錯、沒有報告或此刻能胡時，教練照舊顯示牌效且牌局不壞', () => {
  const o = getObservation(fixture(), 0), broken = { ...o, self: { ...o.self, flowers: null } };
  assert.throws(() => evaluateStrategy(broken));
  const win = getObservation(fixture({ hands: { 0: WIN } }), 0); assert.ok(win.legalActions.some(a => a.type === 'WIN'));
  for (const game of [broken, win]) {
    const panel = coach(game);
    assert.equal(panel.querySelector('.strategy-section'), null); assert.equal(panel.querySelector('.strategy-efficiency'), null);
    assert.match(panel.textContent, /牌效較佳候選/); assert.match(panel.textContent, /這裡只看牌效/);
  }
  assert.equal(coach(win).children[0].textContent, ADVANCED); assert.match(coach(win).textContent, /此刻有合法胡牌/);
  // 攻守算不出來時，建議卡仍直接列出牌效數字，並標明放槍、胡牌率算不出。
  const fallback = rendered(broken).querySelector('.coach-hint');
  assert.match(fallback.querySelector('.coach-hint-title').textContent, /^牌效建議打/);
  assert.match(fallback.querySelector('.coach-metrics').textContent, /有效進牌.*張.*估放槍率算不出/);
  assert.match(rendered(win).querySelector('.coach-hint-reason').textContent, /過水/); assert.equal(rendered(win).querySelector('.coach-metrics'), null);
});

const cardOf = (o, chosen) => buildHandReview([captureDecision(o, chosen, 'TW16-CLASSIC-v1')], o.matchId, o.handId, o.seat).cards[0];

test('檢討把打牌、過與兩種吃法各自對到同牌種候選', () => {
  const [plain, , claim] = observations();
  for (const [o, intents] of [[plain, plain.legalActions.filter(a => a.type === 'DISCARD')], [claim, claim.legalActions]]) for (const intent of intents) {
    const result = reviewStrategy(cardOf(o, intent)); assert.ok('report' in result, intent.type);
    const matched = result.report.options.find(x => x.id === result.chosenId); assert.equal(matched.type, intent.type);
    if (intent.type === 'DISCARD') assert.equal(matched.kind, kindOf(intent.tileId));
    if (intent.type === 'CHI') assert.deepEqual(matched.intent.ownTiles.map(kindOf).sort(), intent.ownTiles.map(kindOf).sort());
  }
  assert.equal(claim.legalActions.filter(a => a.type === 'CHI').length, 2);
});

test('胡、放棄胡牌與槓不硬湊分數，改用一句說明並保留原限制', () => {
  const win = getObservation(fixture({ hands: { 0: WIN } }), 0), kong = getObservation(fixture({ hands: { 0: '1111m' } }), 0);
  const pick = (o, type) => o.legalActions.find(a => a.type === type);
  for (const [o, chosen, expected] of [[win, pick(win, 'WIN'), /能胡就先胡/], [win, pick(win, 'DISCARD'), /一律先胡/], [kong, pick(kong, 'KAN_CLOSED'), /槓還沒有攻守模型/]]) {
    const card = cardOf(o, chosen); assert.match(reviewStrategy(card).note, expected);
    document.body = new Element('body'); showHandReview(new Element('div'), { cards: [card], retainedForHand: 1, shown: 1, limitation: '' }, 0);
    const article = document.body.querySelector('.review-card');
    assert.equal(article.querySelector('.strategy-section'), null); assert.match(article.textContent, /無校準放槍率或完整收益模型/);
  }
});

test('多筆決策標出各自差距並預設先看差距最大的一筆，不與舊限制說明矛盾', () => {
  const o = getObservation(fixture(), 0), r = evaluateStrategy(o), worst = r.options.at(-1);
  assert.ok(choiceLoss(r, worst.id) > 0);
  const chosen = [r.balanced, worst, r.options[1]], review = { cards: chosen.map(x => cardOf(o, x.intent)), retainedForHand: 3, shown: 3, limitation: '' };
  document.body = new Element('body'); showHandReview(new Element('div'), review, 0);
  const dialog = document.body.querySelector('dialog'), articles = dialog.querySelectorAll('.review-card'), select = dialog.querySelector('select');
  assert.deepEqual(articles.map(a => a.hidden), [true, false, true]); assert.equal(select.value, '1');
  select.children.forEach((item, i) => assert.ok(item.textContent.endsWith(strategyGapShort(r, chosen[i].id))));
  assert.match(dialog.querySelector('.strategy-summary').textContent, /先看差距最大的決策 2/);
  for (const a of articles) { assert.ok(a.querySelector('.strategy-section')); assert.doesNotMatch(a.textContent, /無校準放槍率/); }
  select.value = '0'; select.listeners.change(); assert.deepEqual(articles.map(a => a.hidden), [false, true, true]);
});
