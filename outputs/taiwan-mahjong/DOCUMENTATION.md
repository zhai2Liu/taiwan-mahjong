# 文件索引

七頁候選新增「麻將數據分析」。[實驗紀錄](STRATEGY-MODEL.md)列出版本、來源、重跑方式與停止條件。

[v1.0.0](https://github.com/zhai2Liu/taiwan-mahjong/releases/tag/v1.0.0)已發布並進入維護模式；現行入口說明已交付功能與維護規則。歷史驗收、研究、提案及舊排程集中歸檔；其中測試數、下一步與分工只代表當時版本，不構成目前工作授權。

## 現行入口

| 文件 | 用途 |
|---|---|
| [README.md](README.md) | 使用與本機開發 |
| [鍵盤選牌與提示延遲](docs/coach-evidence.md) | 短視窗問題、前後畫面與可重跑的本機量測 |
| [HANDOFF.md](HANDOFF.md) | 現況及接手順序 |
| [ROADMAP.md](ROADMAP.md) | v1.0完成條件與未來方向 |
| [BACKLOG.md](BACKLOG.md) | 只有使用者能啟動的候選 |
| [MAINTENANCE.md](MAINTENANCE.md) | 模組、規則及保存契約 |
| [STRATEGY-MODEL.md](STRATEGY-MODEL.md) | 模型版本、調校比較、樣本條件、重現方式與限制 |
| [DEPLOYMENT.md](DEPLOYMENT.md) | 部署與回復 |

[作品介紹](../../README.md) · [工作規範](../../AGENTS.md)

## 固定規則與既有展示來源

- [M0 資料與操作契約](../taiwan-mahjong-m0/CONTRACTS.md)
- [M0歷史交接（早期階段）](../taiwan-mahjong-m0/HANDOFF.md)
- [第一階段 M0：台灣麻將規格與案例](../taiwan-mahjong-m0/README.md)
- [TW16-CLASSIC-v1 固定桌規](../taiwan-mahjong-m0/RULES.md)
- [M0 資料一致性驗證](../taiwan-mahjong-m0/VALIDATION.md)
- [從零到一百的麻將路：操作展示與畫面](../taiwan-mahjong-showcase/README.md)

## 歷史、階段驗收、研究與提案

原文與連結保留；需要追溯時才查閱。歸檔不改變仍由程式採用的既有規則或資料契約。

- [AFTER-DISCARD-VALIDATION.md｜出牌後解釋：操作與驗收](docs/archive/AFTER-DISCARD-VALIDATION.md)
- [AI-CLAIM-TUNING-20261020.md｜電腦吃碰門檻與引擎可讀性調整：變更與驗收說明](docs/archive/AI-CLAIM-TUNING-20261020.md)
- [AI-EXPERIENCE-ASSESSMENT-20261020.md｜人性化 AI 與遊玩體驗：追加評估](docs/archive/AI-EXPERIENCE-ASSESSMENT-20261020.md)
- [AI-STYLE-DESIGN.md｜台灣十六張牌風研究與實作提案](docs/archive/AI-STYLE-DESIGN.md)
- [AUDIT-2026-10-07.md｜全專案檢視與維護](docs/archive/AUDIT-2026-10-07.md)
- [BEGINNER-LEARNING-PROPOSAL.md｜台灣麻將新手學習路線與用語調整提案](docs/archive/BEGINNER-LEARNING-PROPOSAL.md)
- [BEGINNER-LEARNING.md｜新手課程：內容與保存契約](docs/archive/BEGINNER-LEARNING.md)
- [BEGINNER-TRIAL.md｜歷史新手試用：維護驗證參考](docs/archive/BEGINNER-TRIAL.md)
- [COACH-FLOW-VALIDATION.md｜對戰選牌提示流程修正](docs/archive/COACH-FLOW-VALIDATION.md)
- [DEALER-STRATEGY-VALIDATION.md｜對莊權重與阻止續莊：離線比較](docs/archive/DEALER-STRATEGY-VALIDATION.md)
- [DOCUMENTATION-HISTORY-20261025.md｜專案文件總索引](docs/archive/DOCUMENTATION-HISTORY-20261025.md)
- [HANDOFF-20261008.md｜2026-10-08交接快照](docs/archive/HANDOFF-20261008.md)
- [HANDOFF-HISTORY-20261017.md｜交接歷史彙整](docs/archive/HANDOFF-HISTORY-20261017.md)
- [HANDOFF-HISTORY-20261025.md｜現行交接入口](docs/archive/HANDOFF-HISTORY-20261025.md)
- [HOME-REDESIGN-20261018.md｜首頁重設計與入口整理](docs/archive/HOME-REDESIGN-20261018.md)
- [HUMAN-AI-DECISION-SPEC.md｜人性化 AI：決策與保存規格](docs/archive/HUMAN-AI-DECISION-SPEC.md)
- [HUMAN-AI-DESIGN.md｜人性化 AI 玩家：設計主文件](docs/archive/HUMAN-AI-DESIGN.md)
- [HUMAN-AI-TACTICS-RESEARCH.md｜人性化AI：牌風、牌效與保留安全張](docs/archive/HUMAN-AI-TACTICS-RESEARCH.md)
- [HUMAN-AI-VALIDATION.md｜人性化 AI：證據、驗證與調校方案](docs/archive/HUMAN-AI-VALIDATION.md)
- [HUMAN-FEEDBACK-CHECKLIST.md｜維護者人工驗證與本人決定事項](docs/archive/HUMAN-FEEDBACK-CHECKLIST.md)
- [L0-L1-PLAN.md｜L0基準查核與L1最小技術方案](docs/archive/L0-L1-PLAN.md)
- [L1A-EVIDENCE-VALIDATION.md｜L1-A：核心證據獨立驗收](docs/archive/L1A-EVIDENCE-VALIDATION.md)
- [L1B-EVIDENCE-CONTRACT.md｜L1-B：決策證據格式與驗收](docs/archive/L1B-EVIDENCE-CONTRACT.md)
- [L2A1-REVIEW-STORE.md｜L2-A1：最小捨牌資料與獨立保存](docs/archive/L2A1-REVIEW-STORE.md)
- [L2A2-DECISION-SNAPSHOT.md｜L2-A2：公開決策快照與互斥保存](docs/archive/L2A2-DECISION-SNAPSHOT.md)
- [L2A3-RECORDING-VALIDATION.md｜L2-A3：真人記錄接線與故障隔離](docs/archive/L2A3-RECORDING-VALIDATION.md)
- [L2B-RELEASE-20261010.md｜L2-B發布驗證｜2026-10-10](docs/archive/L2B-RELEASE-20261010.md)
- [L2B1-HAND-REVIEW.md｜L2-B1：局後少量比較資料層](docs/archive/L2B1-HAND-REVIEW.md)
- [L2B2-REVIEW-UI-VALIDATION.md｜L2-B2：本局決策檢討畫面與驗收](docs/archive/L2B2-REVIEW-UI-VALIDATION.md)
- [L3A1-QUESTION-DRAFTS.md｜L3-A1：首批題庫草案與審核工作包](docs/archive/L3A1-QUESTION-DRAFTS.md)
- [L3A2-CONTENT-REVIEW.md｜L3-A2：內容複核與保留候選](docs/archive/L3A2-CONTENT-REVIEW.md)
- [L3A3-MODEL-REVIEW.md｜L3-A3：分開模型複核與四能力候選](docs/archive/L3A3-MODEL-REVIEW.md)
- [L3B0-TRIAL-VALIDATION.md｜L3-B0：九題內容試讀](docs/archive/L3B0-TRIAL-VALIDATION.md)
- [LEARNING-LAYOUT-20261018.md｜前三課任務與學習進度排版](docs/archive/LEARNING-LAYOUT-20261018.md)
- [LOCAL-TERMS.md｜玩家用語：台灣牌桌俗稱優先](docs/archive/LOCAL-TERMS.md)
- [M1-HANDOFF.md｜M1 已完成：下一次啟動先讀](docs/archive/M1-HANDOFF.md)
- [M2-HANDOFF.md｜M2 已完成：下次啟動入口](docs/archive/M2-HANDOFF.md)
- [M2-VALIDATION.md｜M2 驗收報告](docs/archive/M2-VALIDATION.md)
- [M3-HANDOFF.md｜M3 已完成：下次啟動入口](docs/archive/M3-HANDOFF.md)
- [M3-VALIDATION.md｜M3 驗收報告](docs/archive/M3-VALIDATION.md)
- [M3.1-CHI-VALIDATION.md｜M3.1 吃牌選項回歸紀錄](docs/archive/M3.1-CHI-VALIDATION.md)
- [M3.1-HANDOFF.md｜M3.1 已完成：下次啟動入口](docs/archive/M3.1-HANDOFF.md)
- [M3.1-VALIDATION.md｜M3.1 操作與美術驗收](docs/archive/M3.1-VALIDATION.md)
- [M5.1-VALIDATION.md｜M5.1共用牌效分析驗收](docs/archive/M5.1-VALIDATION.md)
- [M5.2-UX-VALIDATION.md｜M5.2練習易用性調整](docs/archive/M5.2-UX-VALIDATION.md)
- [M5.2-VALIDATION.md｜M5.2純練習模式驗收](docs/archive/M5.2-VALIDATION.md)
- [M5.3-VALIDATION.md｜M5.3 對戰教練驗收](docs/archive/M5.3-VALIDATION.md)
- [MAINTENANCE-2026-10-06.md｜2026-10-06 維護驗證](docs/archive/MAINTENANCE-2026-10-06.md)
- [MASTER-IMPROVEMENT-PLAN.md｜從零到一百的麻將路｜全面強化企畫書](docs/archive/MASTER-IMPROVEMENT-PLAN.md)
- [PANEL-STATE-VALIDATION.md｜提示展開狀態維護](docs/archive/PANEL-STATE-VALIDATION.md)
- [PORTFOLIO-READINESS-REVIEW.md｜履歷作品集準備度檢視](docs/archive/PORTFOLIO-READINESS-REVIEW.md)
- [PORTFOLIO-README-HISTORY-20261025.md｜從零到一百的麻將路｜台灣十六張麻將學習與決策練習](docs/archive/PORTFOLIO-README-HISTORY-20261025.md)
- [POSITIVE-FEEDBACK-VALIDATION.md｜正向遊玩回饋](docs/archive/POSITIVE-FEEDBACK-VALIDATION.md)
- [PRODUCT-DIRECTION.md｜產品方向與範圍決議](docs/archive/PRODUCT-DIRECTION.md)
- [PROJECT-REVIEW.md｜台灣16張麻將：專案完整現況與目標重整底稿](docs/archive/PROJECT-REVIEW.md)
- [RISK-EVIDENCE-VALIDATION.md｜M6.1：對手別公開風險證據](docs/archive/RISK-EVIDENCE-VALIDATION.md)
- [ROADMAP-HISTORY-20261008.md｜後續階段與完成條件](docs/archive/ROADMAP-HISTORY-20261008.md)
- [ROADMAP-HISTORY-20261025.md｜學習與決策練習：工作包與完成條件](docs/archive/ROADMAP-HISTORY-20261025.md)
- [S01-S11-VALIDATION.md｜S0.1–S1.1：方向、作品入口與試讀防護](docs/archive/S01-S11-VALIDATION.md)
- [S12A-VALIDATION.md｜S1.2a：PR 檢查與 Pages 發布隔離](docs/archive/S12A-VALIDATION.md)
- [S12B-VALIDATION.md｜S1.2b：核心瀏覽器回歸](docs/archive/S12B-VALIDATION.md)
- [S13-VALIDATION.md｜S1.3：操作焦點修正、支援範圍與效能基準](docs/archive/S13-VALIDATION.md)
- [S21-VALIDATION.md｜S2.1：前三課入門試用版](docs/archive/S21-VALIDATION.md)
- [S23-INTEGRATION-VALIDATION.md｜S2.3第4–6課互動整合與驗收](docs/archive/S23-INTEGRATION-VALIDATION.md)
- [S23-LESSON-PREPARATION.md｜第4–6課：教材與引擎牌例準備](docs/archive/S23-LESSON-PREPARATION.md)
- [S23-PROGRESS-COMPATIBILITY.md｜S2.3進度相容：實裝前候選規格](docs/archive/S23-PROGRESS-COMPATIBILITY.md)
- [S24-LESSON-PREPARATION.md｜第7–8課：整局教學、續學契約與實桌附錄](docs/archive/S24-LESSON-PREPARATION.md)
- [S31-VALIDATION.md｜S3.1：九題修訂與四能力導引](docs/archive/S31-VALIDATION.md)
- [S32-VALIDATION.md｜S3.2：局後下一步與吃碰回應後解釋](docs/archive/S32-VALIDATION.md)
- [S33-VALIDATION.md｜S3.3：手動續答、曝光與版本](docs/archive/S33-VALIDATION.md)
- [S34-ASSESSMENT-PREPARATION.md｜S3.4：評量候選審核與人工理由規準](docs/archive/S34-ASSESSMENT-PREPARATION.md)
- [S42-ACCESSIBILITY.md｜S4.2：可及性與操作可靠性修正](docs/archive/S42-ACCESSIBILITY.md)
- [S51-DEMO-VALIDATION.md｜S5.1：目前版本的展示素材與核對](docs/archive/S51-DEMO-VALIDATION.md)
- [S52-RELEASE-PREPARATION.md｜S5.2：發布草稿、來源盤點與版本回復演練](docs/archive/S52-RELEASE-PREPARATION.md)
- [TABLE-LAYOUT-VALIDATION.md｜桌規展開擠壓牌桌修正](docs/archive/TABLE-LAYOUT-VALIDATION.md)
- [TAIWAN-MAHJONG-PRODUCT-REALIGNMENT-REPORT.md｜台灣 16 張麻將｜產品定位與技術調整方向報告](docs/archive/TAIWAN-MAHJONG-PRODUCT-REALIGNMENT-REPORT.md)
- [TRAINING-DESIGN.md｜進階玩家決策訓練設計](docs/archive/TRAINING-DESIGN.md)
- [TRIAL-REVIEW.md｜舊決策題紀錄的格式與維護者審閱](docs/archive/TRIAL-REVIEW.md)
- [TRIAL-WORKSPACE-20261018.md｜試讀頁的牌例、作答與保存位置](docs/archive/TRIAL-WORKSPACE-20261018.md)
- [TUTORIAL-VALIDATION.md｜新手操作教學驗證](docs/archive/TUTORIAL-VALIDATION.md)
- [VALIDATION.md｜M1 驗收紀錄](docs/archive/VALIDATION.md)

維護截圖在[images](docs/archive/images/)，已取消的影片與字幕在[media](docs/archive/media/)；根README使用的[牌桌截圖](../taiwan-mahjong-showcase/01-table.jpg)保留原位。
