# 從零到一百的麻將路｜台灣十六張麻將學習與決策練習

2026-10-26：[v1.0.0](https://github.com/zhai2Liu/taiwan-mahjong/releases/tag/v1.0.0)作品集版本已發布，進入維護模式。完整對戰、純練習、六步操作導覽、局後檢討、八課互動與九題決策練習可用；現行範圍依[ROADMAP](ROADMAP.md)，只處理使用者指定或勾選的[BACKLOG](BACKLOG.md)。使用與開發方式在本文；第一次認識作品請讀[作品介紹](../../README.md)。

1真人＋3位本地公平電腦，採固定桌規TW16-CLASSIC-v1。[正式網站](https://zhai2liu.github.io/taiwan-mahjong/)已上線。對戰選牌可預覽離聽牌多遠、依可見牌計的有效進牌比例與拆法，吃碰各有合法捨牌後比較。

## 入口

- [完整文件分類索引](DOCUMENTATION.md)：全部正式Markdown依用途分類，含現行規格、候選研究及歷史證據。

- [目前交接與發布狀態](HANDOFF.md)：現況、已知限制與接手順序。
- [電腦吃碰門檻與引擎可讀性調整](docs/archive/AI-CLAIM-TUNING-20261020.md)：修正後統計、引擎等價驗證、舊檔續玩語意及建議處置；最新CI／發布依HANDOFF。
- [首頁三路入口](docs/archive/HOME-REDESIGN-20261018.md)、[試讀工作區](docs/archive/TRIAL-WORKSPACE-20261018.md)與[前三課畫面](docs/archive/LEARNING-LAYOUT-20261018.md)：最新分組、續玩位置與排版回歸契約；正式狀態依HANDOFF。
- [人工驗證與本人決定事項](docs/archive/HUMAN-FEEDBACK-CHECKLIST.md)：維護者的理解／實機驗證界線與後續決定；玩家回饋收集流程已撤下。
- [操作示範與三張畫面](../taiwan-mahjong-showcase/README.md)：正式版本的合成牌例、文字導覽與支援界線；不是學習成效證據。
- [評量候選審核準備](docs/archive/S34-ASSESSMENT-PREPARATION.md)：四候選缺口、人工理由規準、流程及空模板；真人審核與正式放行仍待。
- [局後下一步與吃碰回應後解釋](docs/archive/S32-VALIDATION.md)：仲裁後才顯示取得／未取得，關閉保持暫停；同類練習另開分頁，發布狀態依HANDOFF。
- [產品方向](docs/archive/PRODUCT-DIRECTION.md)、[全面強化企畫](docs/archive/MASTER-IMPROVEMENT-PLAN.md)、[工作包路線](ROADMAP.md)：已採納範圍、依賴與完成條件。
- [維護指南](MAINTENANCE.md)、[發布與回復](DEPLOYMENT.md)：資料流、修改位置及驗證。
- [發布草稿／來源盤點／回復演練](docs/archive/S52-RELEASE-PREPARATION.md)：五種本機資料的指定版本回退與前進證據，MIT v1.0.0已發布；歷史盤點與演練保留。
- [固定桌規](../taiwan-mahjong-m0/RULES.md)、[台灣用詞](docs/archive/LOCAL-TERMS.md)：規則與玩家文字的權威。

- [決策題試讀](https://zhai2liu.github.io/taiwan-mahjong/training.html)：9題草案，牌效／吃碰取捨／安全牌／莊家連莊四類導引；作答與位置自動保存在此瀏覽器，下次同版續答，先作答再看推導，可單題重練，不計牌技總分；備份與原檔復原放在本機保存工具內，不要求交回。歷史[續答格式](docs/archive/S33-VALIDATION.md)、[內容版本](docs/archive/S31-VALIDATION.md)、[最初驗收](docs/archive/L3B0-TRIAL-VALIDATION.md)。
- [每手推敲](https://zhai2liu.github.io/taiwan-mahjong/strategy.html)：每一手先判斷態勢、選動作，再看最攻／均衡／最守的胡牌率、放槍率與淨期望分；可從關鍵手題庫（67題，每題重洗牌山1,000次確認選對選錯有差）或五個實際牌局案例開始，案例能對照同一副牌換打法的結局；打完一局可當場重洗200次實測自己的選擇；開頭附「該衝還是該退」「該不該吃碰」兩條實測通則；也可看精選實戰：從30,000局挑出25局存成固定牌譜，四家都由電腦打，公開其中一家的手牌，停在關鍵抉擇解說牌效與攻守，主題那一手先選再看，並比較兩種打法重洗牌山1,000次的胡牌率、放槍率與得失；也可用同一副牌重練，不讀寫任何存檔。對戰教練與局後檢討共用同一套數字；算法、準度與限制見[攻守量化模型](STRATEGY-MODEL.md)。
- [老手數據](https://zhai2liu.github.io/taiwan-mahjong/expert.html)：電腦互打 6 萬局的統計圖表，涵蓋牌桌速查（衝或退）、聽口、聽牌時間、還能摸幾次牌、對手聽牌機率、危險牌、吃碰、大牌、莊家與台數；每個數字附樣本數，比較附 95% 區間。「先猜再看」每輪十題，答案取自同一份統計；另以會防守、只進攻兩種對手各打 3 萬局，核對結論換了對手還成不成立。
- [歷史新手試用任務](docs/archive/BEGINNER-TRIAL.md)：供維護者查閱先前驗證設計，不再要求玩家填寫或提交；真人理解仍待驗。

全部工程證據、研究與歷史交接統一收錄在[完整文件分類索引](DOCUMENTATION.md)。階段驗收保留當時版本；最新進度以HANDOFF／ROADMAP為準。

## 新手入門試用版

[從零學台灣麻將（第1–8課）](https://zhai2liu.github.io/taiwan-mahjong/learn.html)：從認牌、摸打補花、五組加眼睛，到吃碰槓、聽胡過水、逐項結算與完整示例；每課示範與換例，可跳課／回看／重練。第7–8課可暫停、回圖解再繼續，或按「保存並暫停」另存一個牌局段落與提示紀錄；未提交選項與結算小題不保存，接續時重問。選過與其他合法打法不判成規則錯誤，偏離固定後續時由玩家明確重試。

閱讀／提示下完成／換例自行完成旗標與續學點分開保存，清除各有確認、只動自己的鍵。舊三課原文保留，明確選擇才帶入新版；舊六課v2原值保持。第8課含實桌附錄，先確認當桌抓位、開門、台數與處理錯誤的約定；網站不模擬實體骰法或自訂罰則。正常對戰始終可用，由牌室繼續原局或確認新開，不帶入教學牌序。真人理解與成效仍待驗，保存契約見[新手課規格](docs/archive/BEGINNER-LEARNING.md)，整合與發布依[HANDOFF](HANDOFF.md)。原六步操作導覽仍在牌室。

學習頁與決策題已撤下回饋表單、回饋TXT及自行交回專案的引導，沒有上傳或回饋蒐集功能。答題解析、遊戲內正向回饋與本機學習進度保留；維護者的歷史T0–T8驗證參考仍見[新手試用紀錄](docs/archive/BEGINNER-TRIAL.md)，不要求玩家填寫提交。

## 安裝與遊玩

在此資料夾開啟終端機，使用Node.js與npm。前次驗證環境為Node 24.12.0、npm 11.6.2；安裝版本以package-lock.json為準，無執行時套件。

```powershell
npm ci
npm run build
npm run preview -- --port 4173
```

開啟[本機牌桌](http://127.0.0.1:4173/)。單擊選牌、快速連點同張兩次出牌；鍵盤Tab選牌、Enter或空白鍵出牌。合法吃碰槓胡直接選操作。結算彈窗可看明細、返回牌桌或進下一局；重載可選「繼續上次牌局」。本機伺服器是否仍在執行須當次確認。

存檔屬於目前網站來源及瀏覽器；換網址、連接埠、瀏覽器或清除網站資料，可能讀不到同一存檔。網站部署不會自動搬移本機牌局。

胡牌結算預設逐條列牌型與台數，紅中／發財／白板分列、正花按實際得台張數呈現，上方可直接看牌型組合。

儲存失敗時請保持頁面，儲存恢復後可按「重試儲存」，不用再出牌或摸牌；跨分頁衝突則依提醒重載最新進度。

對戰／練習未存妥或檢討仍待存時，離頁與重載會請瀏覽器提醒；成功保存後解除。這是額外保護，無法保證攔住手機關頁或瀏覽器崩潰，仍請先處理畫面的儲存提醒。

## 操作說明與新手課程

會打之後可接著上[中手課程](https://zhai2liu.github.io/taiwan-mahjong/middle.html)（第9–18課）：數進張、選搭子與聽口、吃碰、安全牌、攻守與尾局。每課有圖解及兩輪各三題。

六步「操作說明」及完整八課「新手課程」皆可使用；最新發布證據見[現行交接](HANDOFF.md)。

首頁、對戰或練習上方選「操作說明」。六步從認牌、16→17→16，到獨立出牌示範、134遇2的兩種吃法、吃碰槓胡限制及看懂提示。示範不改牌局或練習進度；可隨時關閉／Escape，對戰開說明會暫停，關閉後自行繼續。對戰與帶有原牌局的練習可按「選擇玩法」回首頁，再續原局或進「新手課程（第1–8課）」；保存失敗時仍保留離頁提醒。規則以本案TW16-CLASSIC-v1及合法操作按鈕為準，完整桌規可按需展開。

## 純練習模式

首頁選「純練習模式」，或對戰上方選「練習」。隨機給16張再摸1張；單擊／Tab預覽，雙擊／Enter／空白鍵捨牌。看過回饋後按「摸下一張」。手牌下方可看距離聽牌與改善機率；展開較佳候選後可點牌只預覽，拆法與棄牌按需展開。換題／重練在「換題、重練與練習說明」；完成／耗盡時直接顯示。同題重練用原始牌序，換題需確認。採136張一般牌、不放回牌池，沒有對手、花牌、計台或吃碰槓。

機率是下一張改善比例，聽牌距離是結構下限，不代表還要摸幾次。練習獨立續存，重載後回練習入口選「繼續上次練習」。切入會暫停對戰，返回後按「繼續牌局」。儲存失敗時請保持頁面開啟，模式切換會暫時受阻。

## 打牌／吃碰後解釋

對戰上方「提示」選「打牌／吃碰後解釋」，先自行選擇再比較。打牌成功後暫停；有吃碰機會時，吃、碰、過會等正常仲裁完成才暫停解釋。視窗分開說明原選擇、實際是否取得牌、決策前候選差異與門清代價；關閉後自行按「繼續牌局」，已結算則回結算。純過不另彈窗，同類練習另開分頁。詳見[S3.2契約與驗收](docs/archive/S32-VALIDATION.md)及[最初打牌解釋](docs/archive/AFTER-DISCARD-VALIDATION.md)。玩家文字以台灣牌桌說法為主，維護對照見[用語規範](docs/archive/LOCAL-TERMS.md)。

## 開發與驗證

舊決策題紀錄的格式檢查與維護工具見 [試讀紀錄審閱](docs/archive/TRIAL-REVIEW.md)，僅保留歷史相容與資料復原用途；不再提供回饋交回流程，也不將理由判分。

試讀選項、揭示答案、切題與分類會自動保存，理由於停止輸入400ms後保存；單純開頁或快取返回不寫入。下次自動載入同版作答與位置，另有「保存作答到此瀏覽器」供立即保存／重試，以及收起的本機保存／備份工具。未存修改仍啟用離頁提醒，下載本身不解除；讀取失敗或跨頁衝突會停寫，需明確復原。確認清除後本頁內容保留，單純切題不重建存檔；再次修改作答或按保存才恢復。已看答案的題目可按「重練本題」，確認後只清本題選項、理由並收起答案，焦點回到第一個選項；其他題、目前分類及舊欄位保留。重練沿用自存與失敗保護，只保留目前作答，不保留歷次嘗試，也不視為首次測驗。舊意見與曝光欄位原值保留作相容，不再提供填寫控制；新作答沿用空值與未知。有類別導引，不是無提示評量。清除瀏覽器資料或換來源無法保證找回。格式沿[S3.3](docs/archive/S33-VALIDATION.md)及[舊檔審閱](docs/archive/TRIAL-REVIEW.md)；歷史離頁設計見[S1.1](docs/archive/S01-S11-VALIDATION.md)。

```powershell
npm run dev -- --port 4183
npm run check:docs
npm test
npm run build
```

`npm test`編譯後執行Node內建測試；`npm run build`先編譯再產生正式site/。dist/供測試匯入，test/頁面與fixture不屬正式遊玩入口。依改動選擇驗證範圍，詳見維護指南，不為文件或CSS細節重跑長模擬。

`npm run check:docs`檢查Git追蹤文件中的本機行內連結及圖片路徑，包含大小寫與目標是否追蹤；新增文件／圖片先加入Git索引再執行。需在Git checkout中使用，不影響下載原始碼後的遊戲建置。CI亦執行；範圍與限制見[維護指南](MAINTENANCE.md)。

任務明確要求資源比對時，可用`npm run verify:release -- https://zhai2liu.github.io/taiwan-mahjong/`比對同一來源建置的site/與正式三頁HTML、全部引用JS／CSS的SHA-256。只讀取公開網站，不操作存檔；失敗會非零退出。先確認指定提交的Actions／部署成功，這項核對不取代受影響操作驗收；步驟見[發布指南](DEPLOYMENT.md)。

有已安裝Chrome／Edge時，可跑`npm run test:history -- chrome`或`msedge`，另驗四種保存的真正快取返回與跨頁更新；不是一般CI的重載檢查。方法、結果與限制見[S4.2](docs/archive/S42-ACCESSIBILITY.md)。

瀏覽器核心回歸：首次 `npx playwright install chromium`，再執行 `npm run test:browser`。目前test/e2e案例在桌面／390px各驗一次，結算、練習、分類與檢討另驗320px，使用正式建置、隔離本機4226來源與合成資料；不取代手機／Safari實機或真人試用。CI亦執行，失敗證據機制見[S1.2b](docs/archive/S12B-VALIDATION.md)；範圍見[S2.1](docs/archive/S21-VALIDATION.md)、[S3.1](docs/archive/S31-VALIDATION.md)、[S3.2](docs/archive/S32-VALIDATION.md)、[S3.3](docs/archive/S33-VALIDATION.md)及[S4.2可及性／重讀保留](docs/archive/S42-ACCESSIBILITY.md)，最新項目數及指定提交結果記於對應PR描述，不在此重複維護計數；歷史效能基準見[S1.3](docs/archive/S13-VALIDATION.md)。

歷史[練習易用性驗收](docs/archive/M5.2-UX-VALIDATION.md)：集中手牌與預覽、清楚指標、候選點選及窄畫面流程。

## 歷史證據

[M0驗收](../taiwan-mahjong-m0/VALIDATION.md)、[M1驗收](docs/archive/VALIDATION.md)、[M2驗收](docs/archive/M2-VALIDATION.md)、[M3驗收](docs/archive/M3-VALIDATION.md)、[吃牌專項](docs/archive/M3.1-CHI-VALIDATION.md)保留原始結果。歷史交接只用來查背景；目前狀態以HANDOFF及ROADMAP為準。

- [阻止莊家續莊的離線策略比較](docs/archive/DEALER-STRATEGY-VALIDATION.md)：安全權重與牌效代價；未接正式AI。
