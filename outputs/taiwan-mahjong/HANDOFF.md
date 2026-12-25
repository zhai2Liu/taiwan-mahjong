# 目前狀態與維護交接

## 現況

從零到一百的麻將路已發布 [v1.0.0](https://github.com/zhai2Liu/taiwan-mahjong/releases/tag/v1.0.0) 作品集版本，現為維護模式。
正常對戰、三位公平電腦、逐條計台、本機續局、牌效練習與局後檢討可用。
十八課無題目引導課、老手數據、九題自動保存及單題重練為現行功能；最近功能交付為[PR #52](https://github.com/zhai2Liu/taiwan-mahjong/pull/52)。
玩家回饋收集及展示短片後續已取消。

## 無題目課程交接（2026-12-26）
改了什麼：第1–18課都拿掉題目，改成跟著發亮的牌一步一步點；加入翻牌、倒數、計分、對照卡、音效、完課動畫。新手八課集滿大三元，中手十課集滿大四喜。課綱和 Codex 討論後調整：槓移到第4課且只演一次、第6課拿掉座位花與連莊算式（移小抄與第17課）、第1課結尾湊成第一組、第18課改成連續一局；另修正小抄幾處過度絕對的說法。
PR：[PR #52](https://github.com/zhai2Liu/taiwan-mahjong/pull/52)，含先前未發布的課程重寫、推敲修正、老手數據與缺陷修正。
結果：牌例、張數、聽口、台數與收付由 test/beginner-story.test.mjs、test/middle-story.test.mjs 用正式引擎核對；Node、瀏覽器回歸（本機Chrome，桌面與窄版）、建置及文件連結通過；Codex 獨立驗收通過。
未驗證：真人是否覺得有趣、會不會回來；實體手機、Safari與音效實聽。攻守與安全牌的情境屬教學原則，沒有逐題模擬。中手舊的六十題已移除，可由 git 還原；舊進度照算。
下一步：維護模式，等候指定項目。

## 缺陷修正交接（2026-12-25）
改了什麼：寫入對戰／練習存檔前先核對原文，不再蓋掉別頁較新的進度；第1–6課做到一半離開先提醒（B01）；Vite 升 8.3.8 修掉嚴重公告；中文路徑重複建置不再崩潰；第16課、決策題保存說明改成與實測和現況一致；補網站圖示與推敲頁的中手課連結。
PR：分支 claude/defect-fix-20261225，接在 claude/merge-courses-expert-20261225 之後，已提交到本機分支，尚未推送或發布。
結果：Node 540項、瀏覽器202項（本機Chrome，桌面與窄版）、文件連結、建置及npm audit全過；Codex獨立驗收第一輪抓到「取消重新開始後仍會覆寫」兩項，修正後複驗通過。
未驗證：Safari／Firefox 與實體手機；GitHub Actions 尚未在這份變更上跑過。
下一步：使用者試用後決定是否發布；和量化對話尚未提交的修改合併時要再跑一次回歸。

## 課程重編交接（2026-12-25）
改了什麼：第1–8課圖解全部重寫成分段白話教材（任務、完成條件與保存鍵不變）；新增 middle.html 中手課程第9–18課，共十課六十題，進度存在新鍵 `tw16:learn:middle:v1`；首頁加入口。
PR：分支 claude/course-rewrite-20261225，已和老手數據在本機合併到 claude/merge-courses-expert-20261225，尚未推送或發布。
結果：可計算的答案由 test/course-content.test.mjs 用正式引擎核對；Node、建置及瀏覽器回歸通過。
未驗證：真人是否讀得懂、實體手機／Safari；攻守與安全牌的情境題屬教學原則，沒有逐題模擬。 Codex 已獨立驗收課程內容：第一輪指出第15課張數說明錯誤與第14課碰碰胡例子少一組，修正後複驗通過。
下一步：使用者試讀後決定是否發布。

## 每手推敲（攻守量化）交接
改了什麼：新增每手推敲頁（含重洗驗證過的關鍵手題庫、「該衝還是該退」「該不該吃碰」實測通則、五個實際牌局案例與25局精選實戰固定牌譜），對戰教練與局後檢討加入最攻／均衡／最守的淨期望分比較；電腦對手、桌規、計台與存檔格式不變。
PR：分支 claude/quant-strategy-20261224，合併與發布結果見該分支的PR。
結果：算法、另批牌局準度與同牌強度對照見[模型說明](STRATEGY-MODEL.md)。吃碰高估已修正（係數tw16-balance-2），題庫、案例與實測通則都已重做；精選實戰保留舊係數的牌譜。另新增老手數據頁expert.html，首頁、中手課程與推敲頁都有入口。
未驗證：精選實戰沒有另做Codex獨立驗收；真人學習成效、實體手機／Safari、真人輔具；數字只對本專案電腦成立。
下一步：使用者試用；讓電腦改用均衡打法列在[BACKLOG](BACKLOG.md) B08。

## v1.0 收尾交接
改了什麼：完成 v1.0.0 發布、文件狀態同步與 MIT 授權；功能凍結。
PR：[範圍 #44](https://github.com/zhai2Liu/taiwan-mahjong/pull/44)、[歸檔 #45](https://github.com/zhai2Liu/taiwan-mahjong/pull/45)、[README #46](https://github.com/zhai2Liu/taiwan-mahjong/pull/46)、[授權 #47](https://github.com/zhai2Liu/taiwan-mahjong/pull/47)及本發布文件PR；驗收結果記於PR描述。
結果：[Release](https://github.com/zhai2Liu/taiwan-mahjong/releases/tag/v1.0.0)與annotated tag已建立；app保留原位置。
未驗證：手機／Safari、真人輔具、理解與學習成效；均不屬v1.0放行門檻。
下一步：維護模式，等候指定項目。

## 已知限制

- 桌面優先；手機、Safari與真人輔具沒有正式支援驗證，學習成效沒有真人驗證。
- 資料保存在目前瀏覽器；第1–6課只存閱讀與完成紀錄，第7–8課段落需明確保存。
- 正式評量、人格AI與電腦改用攻守打法、人工教材編審屬未來方向，詳[BACKLOG](BACKLOG.md)。

## 維護模式規則

只做使用者指定或由使用者在BACKLOG勾選的項目。代理不得自行查核缺口來產生下一包。
P0先回報使用者決定；其他問題只記現象與位置。定義與驗證分級依[AGENTS](../../AGENTS.md)。
固定桌規、資料驗證與原檔保全沿既有契約；不得清資料掩蓋錯誤。
每包交接最多五行，不抄CI run ID、SHA或測試數，也不另開驗證紀錄commit。

## 接手順序

1. 讀使用者當次要求與[工作規範](../../AGENTS.md)。
2. 讀本頁及[ROADMAP](ROADMAP.md)，確認只處理已指定範圍。
3. 按任務查[MAINTENANCE](MAINTENANCE.md)、[DEPLOYMENT](DEPLOYMENT.md)及[文件索引](DOCUMENTATION.md)。

原始完整交接見[2026-10-25歷史](docs/archive/HANDOFF-HISTORY-20261025.md)；歷史待辦不自動恢復。
