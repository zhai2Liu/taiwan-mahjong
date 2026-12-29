# 從零到一百的麻將路

**七頁候選，尚未發布。** 正式站為 #59（b323e968）六頁。候選版從首頁「數據分析」進入，能比較聽牌機率、歷次調校及同牌對戰。教練和每手推敲另外顯示 read2 估計，攻守與題庫仍用 tw16-balance-3。[實驗紀錄](outputs/taiwan-mahjong/STRATEGY-MODEL.md)說明未採用的調整與限制。

**[立即遊玩](https://zhai2liu.github.io/taiwan-mahjong/) · [每手推敲](https://zhai2liu.github.io/taiwan-mahjong/strategy.html) · [新手八課](https://zhai2liu.github.io/taiwan-mahjong/learn.html)**

一款免登入的台灣十六張麻將學習網站。跟三位電腦打一局，試著解釋自己為什麼打這張牌，再回看當時還有哪些選擇。

**打發還是打白？** 以 #58 的畫面為例，教練建議打發，但打白的淨期望分只差不到 0.5 分。單點另一張牌就能比較有效進牌和放槍風險，雙擊才會打出。

![東圈第一局的即時教練建議打發，顯示有效進牌 26 張和估計胡牌率 27.1%](outputs/taiwan-mahjong-showcase/table.png)

## 正式版

### 兩分鐘體驗路徑

1. 在「每手推敲」先判斷該攻還是該守，選牌後按「確定」，比較三種打法的得失。
2. 回到牌室，開啟對戰的「即時輔助」，點一張教練沒選的牌。想想你會為了降低風險，放棄多少進牌機會。

想練吃碰與聽口，接著上[中手十課](https://zhai2liu.github.io/taiwan-mahjong/middle.html)。想練習解釋選擇，試試[九道決策題](https://zhai2liu.github.io/taiwan-mahjong/training.html)。想知道換對手會不會改變結論，看看[老手數據](https://zhai2liu.github.io/taiwan-mahjong/expert.html)。

### 三個工程案例

| 玩家遇到的問題 | 設計與驗證 |
| --- | --- |
| 教練怎麼知道對手會不會胡？ | 只傳入該座位可見的資訊。保持公開牌面不變，換掉對手暗手，即使實際能胡的牌變了，分析也不能洩漏差異。[決策證據](outputs/taiwan-mahjong/src/decision-evidence.ts) · [反例測試](outputs/taiwan-mahjong/test/evidence-boundaries.test.mjs) |
| 兩個分頁同時續玩，誰的進度會留下？ | 寫入前檢查存檔是否已變動。另一頁先存檔時，舊頁停止寫入，連重試都不能覆蓋較新的進度。[寫入保護](outputs/taiwan-mahjong/src/main.ts) · [衝突測試](outputs/taiwan-mahjong/test/controller.test.mjs) |
| 手上有一、三、四，上家打二，能怎麼吃？ | 一三與三四都要保留。用三種花色、四個座位核對引擎、玩家可見選項與續局結果，再分別驗證吃完的禁打限制。[規則引擎](outputs/taiwan-mahjong/src/engine.ts) · [吃牌測試](outputs/taiwan-mahjong/test/chi.test.mjs) |

[用 Tab 選牌時能讀到教練的建議嗎？](outputs/taiwan-mahjong/docs/coach-evidence.md) 比較公開版與本機候選在四個視窗的鍵盤巡覽、畫面及延遲。

<details>
<summary>看架構與重現步驟</summary>

TypeScript 與 Vite 建置成靜態網站，部署於 GitHub Pages。牌局、策略與進度都在瀏覽器處理。

~~~text
玩家操作 → 回合控制器 → 桌規引擎 → 合法動作與計台
               ↓            ↓
         存檔驗證與保存   各座位可見資訊
                            ├─ 電腦決策
                            └─ 玩家提示與局後檢討
~~~

在乾淨副本的根目錄使用 Node.js 24.12.0。以下指令只跑上面三組案例，並檢查文件和建置入口。

~~~sh
cd outputs/taiwan-mahjong
npm ci --ignore-scripts
npm run build
node --test test/evidence-boundaries.test.mjs test/controller.test.mjs test/chi.test.mjs
npm run check:docs
node ../taiwan-mahjong-showcase/check-pages.mjs
~~~

想直接操作可執行 `npm run dev`。若已安裝 Chrome，在同一目錄用 PowerShell 重現桌面與窄版的鍵盤檢查。

~~~powershell
$env:TW16_BROWSER_CHANNEL = 'chrome'
npx --no-install playwright test home.spec.js strategy.spec.js -g '首頁三條路線|只用鍵盤完成一手|首頁可前往每手推敲'
~~~

[開發指南](outputs/taiwan-mahjong/README.md) · [維護與架構](outputs/taiwan-mahjong/MAINTENANCE.md) · [固定桌規](outputs/taiwan-mahjong-m0/RULES.md)

</details>

## 草稿／進行中

網站會持續增修。已上線與試作中的功能分列在[版本與發布紀錄](outputs/taiwan-mahjong/HANDOFF.md)。桌面與窄視窗的檢查未涵蓋手機實機、Safari、真人輔具或學習成效。

## 素材與附件

[文件索引](outputs/taiwan-mahjong/DOCUMENTATION.md) · [初版發行紀錄](https://github.com/zhai2Liu/taiwan-mahjong/releases/tag/v1.0.0) · [MIT 授權](LICENSE)

**模型換了，建議一定更準嗎？** [模型版本與實驗結果](outputs/taiwan-mahjong/STRATEGY-MODEL.md)分開看選牌得分、預測誤差與歷史牌譜，並列出沒有改善的指標。數據來自電腦模擬，無法直接推論真人勝率。

## 最後更新

2026-12-29，Codex 補上模型版本、調校結果與重現條件的閱讀方式。

2026-12-29，Codex 與 Claude Code 整理作品入口與驗證工具。以 [#58 的公開版本](https://github.com/zhai2Liu/taiwan-mahjong/commit/c8443f58b06bcd5d87e237e9fb26ae66fcca138a) 為基準，本機通過 66 項案例測試與 6 項 Chrome 操作測試。[驗收範圍](outputs/taiwan-mahjong/HANDOFF.md)
