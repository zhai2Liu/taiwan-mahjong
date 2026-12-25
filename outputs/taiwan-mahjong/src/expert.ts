import { CLAIM } from './strategy-claim.js';
import { EXPERT } from './expert-data.js';
import { PUSH } from './strategy-push.js';

/** 「老手數據」的內容，不碰 DOM。結論是人寫的，數字改了測試會核對還成不成立。 */
export type Row = { label: string; count: number; value: number; margin: number };
/** percent＝比例；points＝平均分；gap＝兩種選擇相差幾分，才談得上誰較好，sides 是這兩種選擇的名字。 */
export type Chart = { caption: string; unit: 'percent' | 'points' | 'gap'; first: string; sides?: [string, string]; groups: { name: string; rows: Row[] }[] };
export type Heat = { caption: string; first: string; columns: string[]; rows: { label: string; cells: (Row | null)[] }[] };
export type Section = { id: string; title: string; lesson: string; charts: (Chart | Heat)[]; notes: string[] };

export const HANDS = EXPERT.hands;
const ENOUGH = 200; // 樣本更少的格子不列，免得把運氣當結論。
export const cellOf = (key: string, label = key): Row | null => { const c = EXPERT.cells[key]; return c && c[0] >= ENOUGH ? { label, count: c[0], value: c[1], margin: c[2] } : null; };
const rows = (labels: string[], key: (i: number) => string): Row[] => labels.flatMap((label, i) => cellOf(key(i), label) ?? []);
const groups = (list: { name: string; rows: Row[] }[]) => list.filter(g => g.rows.length > 1); // 只剩一列就沒得比。
/** 區間整段在 0 的同一邊，才說哪個較好。 */
export const verdict = ({ value, margin }: Row): 'is-better' | 'is-worse' | 'is-even' => value - margin > 0 ? 'is-better' : value + margin < 0 ? 'is-worse' : 'is-even';
/** 橫軸一定包含 0。 */
export const span = (list: Row[]): [number, number] => [Math.min(0, ...list.map(r => r.value - r.margin)), Math.max(0, ...list.map(r => r.value + r.margin))];

const LIVE = ['1～2 張', '3～4 張', '5～6 張', '7～8 張', '9～12 張', '13 張以上'], TURN = ['第 4 手以前', '第 5～6 手', '第 7～8 手', '第 9～10 手', '第 11～12 手', '第 13 手以後'];
const MELDS = ['0～1 組', '2 組', '3 組', '4 組以上'], AWAY = ['聽牌', '差一張聽牌', '差兩張以上'], RISK = ['2～5%', '5～10%', '10～20%', '20% 以上'], SLOWER = ['10 個百分點以內', '10～15 個', '15～20 個', '20 個以上'];
const DANGER: [keyof typeof PUSH.danger, string][] = [['ownDiscard', '他自己打過的牌'], ['fewLeft', '字牌，外面最多剩一張'], ['liveHonor', '字牌，外面還有兩張以上'], ['edge', '一、九'], ['suji', '筋牌'], ['plain', '二、八'], ['middle', '三～七'], ['sameSuit', '他亮兩組以上的同花色']];
const gapRow = (label: string, c: { count: number; gain: number; margin: number }): Row => ({ label, count: c.count, value: c.gain, margin: c.margin });
const wins = Object.entries(EXPERT.cells).filter(([k]) => k.startsWith('tai|')).reduce((a, [, c]) => a + c[0], 0);
const share = (label: string, key: string): Row => { const count = EXPERT.cells[key]?.[0] ?? 0, value = count / wins; return { label, count, value, margin: 1.96 * Math.sqrt(value * (1 - value) / wins) }; };

// 文字裡的數字都從資料帶入；「較好」「分不出」這類判斷由 expert 測試核對。
const rate = (key: string) => `${Math.round(EXPERT.cells[key]![1] * 100)}%`, points = (key: string) => Math.abs(EXPERT.cells[key]![1]).toFixed(0), whole = (n: number) => n.toLocaleString('en-US');
const part = (from: number, to: number) => { let n = 0; for (let i = from; i <= to; i++) n += EXPERT.cells[`tai|${i}`]?.[0] ?? 0; return `${Math.round(n / wins * 100)}%`; };

export const SECTIONS: Section[] = [
  { id: 'waits', title: '聽口', lesson: `看還剩幾張，不用管聽幾種。還剩 3～4 張胡 ${rate('live|1')}，7～8 張胡 ${rate('live|3')}。`, notes: ['「還剩」是扣掉自己手上和桌面看得到的牌，不是牌牆裡真正的張數。', '剩下的張數一樣時，多聽一種的胡牌率分不出差別。', '只聽一種、剩 3 張以上時，聽二、八比聽三～七多胡約 3 個百分點；剩 2 張時分不出。'], charts: [
    { caption: '聽牌那一刻，外面還剩幾張能胡，最後自己胡了幾成', unit: 'percent', first: '還剩', groups: [{ name: '', rows: rows(LIVE, i => `live|${i}`) }] },
    { caption: '剩下的張數一樣時，聽幾種差多少', unit: 'percent', first: '聽幾種', groups: groups(LIVE.map((name, i) => ({ name: `還剩 ${name}`, rows: rows(['聽一種', '聽兩種', '聽三種以上'], k => `kinds|${k + 1}|${i}`) }))) },
    { caption: '只聽一種牌時，聽哪種牌比較好胡', unit: 'percent', first: '聽什麼', groups: groups(['只剩 1 張', '剩 2 張', '剩 3 張以上'].map((name, i) => ({ name, rows: rows(['字牌', '一、九', '二、八', '三～七'], k => `single|${k}|${i + 1}`) }))) },
  ] },
  { id: 'speed', title: '第幾巡聽牌', lesson: `越早聽牌越好：第 4 手以前聽牌胡 ${rate('ready|0|win')}，第 13 手以後只剩 ${rate('ready|5|win')}，平均不賺不賠。`, notes: [`有 ${Math.round(EXPERT.cells.never![0] / HANDS * 100)}% 的局整局都沒聽牌，平均輸 ${points('never')} 分。`, '早聽牌的手通常本來就比較好，所以這張圖不代表硬拚早聽就能拿到同樣的分數。'], charts: [
    { caption: '打出第幾張牌時聽牌，最後自己胡了幾成', unit: 'percent', first: '聽牌時間', groups: [{ name: '', rows: rows(TURN, i => `ready|${i}|win`) }] },
    { caption: '同一批牌局，平均每局得幾分', unit: 'points', first: '聽牌時間', groups: [{ name: '', rows: [...rows(TURN, i => `ready|${i}|score`), ...rows(['整局沒聽牌'], () => 'never')] }] },
  ] },
  { id: 'push', title: '衝或退', lesson: '聽牌了就衝。差一張聽牌，放槍率 10% 以下才衝。差兩張以上，放槍率 10% 以下衝也只多一兩分，20% 以上就虧。', notes: [`「衝」是打進攻最好的那張，「退」是打最安全的那張，之後都照均衡打法。${whole(PUSH.hands)} 局裡遇到要冒險的一手，就用同一副牌兩種各打到底。`, '放槍率可以用「各種牌的危險度」估：三家各查一次再加起來。'], charts: [
    { caption: '衝比退平均多幾分（橫列是衝的那張放槍率）', unit: 'gap', sides: ['衝', '退'], first: '放槍率', groups: AWAY.map((name, i) => ({ name: `打完${name}`, rows: PUSH.cells[i].map((c, j) => gapRow(RISK[j], c)) })) },
  ] },
  { id: 'tenpai', title: '對手聽牌了沒', lesson: `對手亮兩組又打過 9 張，有 ${rate('tenpai|1|2')} 已經聽牌；亮到四組，打過 5 張就有 ${rate('tenpai|3|1')}。`, notes: [`只亮 0～1 組的對手慢很多，打過 13 張以上也才 ${rate('tenpai|0|3')}。`, '有沒有聽牌，是統計時看四家的牌算出來的；牌室裡的電腦和建議都看不到。'], charts: [
    { caption: '對手亮出幾組、打過幾張牌時，真的已經聽牌的比例', first: '他打過', columns: MELDS.map(m => `亮 ${m}`), rows: ['1～4 張', '5～8 張', '9～12 張', '13 張以上'].map((label, r) => ({ label, cells: MELDS.map((_, m) => cellOf(`tenpai|${m}|${r}`)) })) },
  ] },
  { id: 'danger', title: '各種牌的危險度', lesson: `他打過的牌和快打完的字牌最安全。三～七最危險，他亮四組以上時，一張就有 ${Math.round(PUSH.danger.middle[3]!.rate! * 100)}% 會放槍給他。`, notes: ['筋牌是他打過同花色差三號的牌，例如他打過四萬，一萬和七萬就是筋牌。筋牌比二、八和三～七安全，但離「安全」還很遠。', '他亮兩組以上的那門花色，沒有比其他花色危險。對手是電腦才這樣；真人刻意收同花色時可能不同。', '本站桌規沒有振聽，所以他打過的牌還是可能放槍，只是很少。'], charts: [
    { caption: '對手打過 8 張以後，這種牌真的會放槍給他的比例', first: '這張牌', columns: MELDS.map(m => `亮 ${m}`), rows: DANGER.map(([key, label]) => ({ label, cells: PUSH.danger[key].map(c => c.rate === null ? null : { label, count: c.count, value: c.rate, margin: 0 }) })) },
  ] },
  { id: 'claims', title: '吃碰或門清', lesson: '吃碰後更近聽牌一步才值得。還門清時也值得，只是比已經亮過牌時少賺 3～4 分。', notes: [`第一張圖另外打了 ${whole(CLAIM.hands)} 局，共 ${whole(CLAIM.count)} 次比較。`, '沒有更近、只是換一組牌的吃碰，每一種都是放過比較好。', '還沒亮牌時賺得比較少，可能是因為吃碰會失去門清的台數，也少了換牌的空間（推論）。'], charts: [
    { caption: '吃碰比過平均多幾分（橫列是吃碰後離聽牌多遠）', unit: 'gap', sides: ['吃碰', '過'], first: '吃碰後', groups: ['比過更近聽牌一步', '沒有更近'].map((name, j) => ({ name, rows: ['就聽牌', '差一張', '差兩張', '差三張以上'].map((label, i) => gapRow(label, CLAIM.cells[i][j])) })) },
    { caption: '只看吃碰會更近聽牌的情況：還門清和已經亮牌，差在哪', unit: 'gap', sides: ['吃碰', '過'], first: '時間', groups: groups(['還沒亮牌', '已經亮過牌'].map((name, o) => ({ name, rows: rows(['前 4 手', '第 5～8 手', '第 9 手以後'], t => `claim|${o}|${t}`) }))) },
  ] },
  { id: 'value', title: '為大牌放慢', lesson: `別為了多一台放慢太多：胡牌率少 10 個百分點以上就虧，少 20 個以上平均少 ${points('big|3')} 分。少不到 10 個，分不出哪個好。`, notes: ['「大牌」是預估至少多 1 台、放槍率又和打最快那張差不多的選擇；胡牌率是當下的估計。', '同一副牌兩種各打到底，之後都照均衡打法。多 2 台以上的機會太少，沒有另外分。'], charts: [
    { caption: '打大牌比打最快平均多幾分（橫列是大牌的胡牌率低多少）', unit: 'gap', sides: ['大牌', '最快'], first: '胡牌率低', groups: [{ name: '', rows: rows(SLOWER, i => `big|${i}`) }] },
    { caption: '兩種打法實際各胡了幾成', unit: 'percent', first: '打法', groups: groups(SLOWER.map((name, i) => ({ name: `胡牌率低 ${name}`, rows: rows(['打大牌', '打最快'], k => `big|${i}|${'ab'[k]}`) }))) },
  ] },
  { id: 'dealer', title: '莊家與連莊', lesson: `當莊平均 ${EXPERT.cells['role|1|score']![1].toFixed(1)} 分，當閒 ${EXPERT.cells['role|0|score']![1].toFixed(1)} 分。連莊越多，同一副牌得分越高，連三平均多 ${points('streakGain|3')} 分。`, notes: ['當莊胡牌率高一點，放槍率分不出差別。', '只算當下這一局。胡了可以繼續當莊的好處沒有算進去，所以莊家真正的好處應該更大（推論）。'], charts: [
    { caption: '當莊和當閒，平均每局得幾分', unit: 'points', first: '身分', groups: [{ name: '', rows: rows(['莊家', '閒家'], i => `role|${1 - i}|score`) }] },
    { caption: '胡牌率與放槍率', unit: 'percent', first: '身分', groups: [['win', '自己胡'], ['dealIn', '自己放槍']].map(([k, name]) => ({ name, rows: rows(['莊家', '閒家'], i => `role|${1 - i}|${k}`) })) },
    { caption: '同一副牌都當莊，連莊比沒連莊平均多幾分', unit: 'gap', sides: ['連莊', '沒連莊'], first: '連莊', groups: [{ name: '', rows: rows(['連一', '連二', '連三'], i => `streakGain|${i + 1}`) }] },
  ] },
  { id: 'tai', title: '胡牌都是幾台', lesson: `${part(0, 2)} 的胡牌只有 0～2 台，4 台以上只占 ${part(4, 8)}。`, notes: [`胡牌平均得分：0 台 ${points('tai|0')} 分、2 台 ${points('tai|2')} 分、4 台 ${points('tai|4')} 分。自己胡的牌有 ${rate('selfDraw')} 是自摸。`, '這是均衡打法對三家電腦的分布；刻意做大牌的人會不一樣。'], charts: [
    { caption: '自己胡的牌，各台數占幾成', unit: 'percent', first: '台數', groups: [{ name: '', rows: ['0 台', '1 台', '2 台', '3 台', '4 台', '5 台', '6 台', '7 台', '8 台以上'].map((label, i) => share(label, `tai|${i}`)) }] },
  ] },
];
