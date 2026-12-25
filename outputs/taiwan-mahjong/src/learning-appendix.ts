import { node } from './view.js';

/** Real-table appendix (S24): concepts and questions only — no dice, wall-building or penalty rules are simulated. */
export function appendix(): HTMLElement {
  const box = node('details', 'round-appendix'); box.append(node('summary', '', '實桌附錄：網頁替你做了哪些事？'));
  box.append(node('p', '', '給已學完網頁流程、準備看懂實體牌桌的新手。只說概念與要問的問題，不替未約定的牌桌裁罰；本網站的規則不是全台唯一桌規。'));
  const table = node('table'), head = node('thead'), headRow = node('tr'), body = node('tbody');
  ['實桌步驟／名詞', '是什麼', '網頁差異與開打前要問的事'].forEach(t => { const th = node('th', '', t); th.scope = 'col'; headRow.append(th); });
  head.append(headRow);
  for (const [term, meaning, diff] of [
    ['抓位', '決定四人的座位，可用混合的東南西北牌配合擲骰或抽牌。', '本頁已安排畫面座位；實桌先確認如何抓位、何時換位，不把抓位和之後每次換莊混為一談。'],
    ['起莊', '決定第一位莊家；之後依桌規續莊或換莊。', '網頁正常局由引擎決定初莊，教學例明示固定莊家；實桌確認採哪種起莊方式，不背成「抽到東就永遠當莊」。'],
    ['洗牌、砌牌', '洗混後把牌疊成牌牆。本網站用144張；四邊、每墩兩張時，每邊18墩。', '網頁直接洗牌成一列；實桌核對完整牌數及花牌是否採用，不把網頁的排列當成實桌取牌教學。'],
    ['擲骰、開門與取牌', '決定從哪裡開始取牌，再按桌上約定從牌牆依序取牌。', '骰子數、從哪邊數與開門法請當桌示範確認。本網站沒有骰子或砌牆模擬，不能當作已練過取牌手勢。'],
    ['補花與槓後補牌', '花另放、從補牌端補；槓的實體牌多一張，但仍只算一組。', '網頁自動判定補牌位置與待補狀態。數牌時不能看到18張就說相公，要先看已槓幾組、花是否另放、目前是否欠補。'],
    ['相公', '牌數或摸打行為出錯的俗稱，細分和後果依桌規。', '網頁會拒絕不合法的操作，沒有另設相公罰則。實桌有疑義先停下核對，怎麼處理要當桌約定。'],
    ['詐胡', '還不符合當桌合法胡牌條件就宣告胡牌；不因名稱就推定一定是故意。', '網頁只提供引擎判定合法的胡牌，沒有另設懲罰；實桌怎麼處理需要先約定。'],
    ['海底與牌尾', '各家打出的牌是海底；還沒摸完的牌尾和保留牌是另一件事。', '本網站固定保留16張、槓不加留；別桌的留牌、過水、明槓與花胡可能不同，先確認。'],
  ]) {
    const row = node('tr'), th = node('th', '', term); th.scope = 'row';
    row.append(th, node('td', '', meaning), node('td', '', diff)); body.append(row);
  }
  table.append(head, body); box.append(table);
  box.append(node('h4', '', '上實桌前，先問這六件事'));
  const list = node('ol');
  for (const q of ['這桌打十六張嗎？有沒有八張花？怎麼抓位、起莊、開門與補牌？',
    '一底幾分、每台幾分？有沒有起胡台數、封頂、本網站沒列的牌型或特殊花台？本網站的30／10不能自動帶到別桌。',
    '吃後禁打哪些牌？可不可以明槓上家？尾局什麼時候不能吃碰槓？',
    '怎樣算過水、過碰、回吃回碰，什麼時候解除？',
    '花胡、搶槓、多人要胡、流局續莊及連莊怎麼算？',
    '牌數拿錯、摸錯、宣告錯誤時，怎麼停下確認與處理？先知道約定，不現場套用網路上看到的罰則。']) list.append(node('li', '', q));
  box.append(list);
  return box;
}
