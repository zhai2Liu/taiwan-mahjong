# 維護待選清單

本表是候選紀錄，不是開工排程。只有使用者明確指定或勾選後才能執行；代理不得自行勾選或從查核產生下一包。以下均不阻擋 v1.0。

P0 定義：存檔遺失或損壞、遊戲卡死無法繼續、規則判定或計台錯誤、README 兩分鐘體驗路徑任一步失敗、安全性問題；先回報使用者決定。此清單目前沒有已確認的 P0。

- [ ] B01／非 P0（2026-12-25 已依使用者「修正缺陷」要求實作，尚未發布）：第1–6課做到一半切課、接續續學點或重載，會先提醒；仍不保存中途進度；位置：src/learning.ts 的 go／resumeStored／syncLeaveGuard。
- [ ] B02／非 P0：作答備份可下載但不支援匯入，復原流程仍屬候選；位置：src/training.ts、[保存契約](docs/archive/S33-VALIDATION.md)。
- [ ] B03／非 P0（2026-12-25 已由代理重編並加中手十課，人工編審仍待）：八課用詞、先備知識、順序、牌例及錯答說明可由人工重編；位置：[課程編審範圍](docs/archive/BEGINNER-LEARNING.md#快速操作修整與後續人工編審)。
- [ ] B04／非 P0：正式能力評量的題族、難度與理由規準尚無獨立驗證；位置：[S3.4候選](docs/archive/S34-ASSESSMENT-PREPARATION.md)。
- [ ] B05／非 P0：新手理解、陌生題改善與實戰遷移未經真人驗證；位置：[S4人工清單](docs/archive/HUMAN-FEEDBACK-CHECKLIST.md)。
- [ ] B06／非 P0：手機實機與 Safari 尚未正式驗證；位置：[可及性及支援記錄](docs/archive/S42-ACCESSIBILITY.md)。
- [ ] B07／非 P0：真人輔具操作尚無驗證紀錄；位置：[可及性及支援記錄](docs/archive/S42-ACCESSIBILITY.md)。
- [ ] B08／非 P0：學習者用的攻守量化已由使用者於 2026-12-24 指定實作，見[模型說明](STRATEGY-MODEL.md)；電腦對手仍用原本的牌效打法，人格、阻莊與讓電腦改用均衡打法仍是候選；位置：[S6設計](docs/archive/HUMAN-AI-DECISION-SPEC.md)、[體驗候選](docs/archive/AI-EXPERIENCE-ASSESSMENT-20261020.md)。
- [ ] B09／非 P0：另擬履歷摘要需本人依實際參與選用，已確認分工可沿用；位置：[S5.2](docs/archive/S52-RELEASE-PREPARATION.md)。
