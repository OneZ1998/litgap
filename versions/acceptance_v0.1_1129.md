# 验收清单（LitGap M1）

> 由 Accept 角色（只读 Explore 代理）签发；因 Accept 角色只读、不能写文件，本文件由主会话逐字代录，未改变判定。
> 验收对象：`04-PRD.md` v0.3（状态：待用户确认）与 `06-开发计划.md` v0.1（状态：待用户终裁）
> 本轮边界：**M1 核心路线 MVP**，不是 04-PRD 全量 P0。
> 时间：2026-11-29
> 最终验收权归用户；Accept 结论只是建议。

---

## 0. 总体判断

1. M1 功能链路有真实实现证据：文件输入/上传 → 解析 → 证据锚点 → 缺口 → 带证据选题 → Markdown/JSON 导出；401、错误路径、导出均有代码与测试报告支撑。
2. **M1 判：有条件 PASS**。S1–S6 基本成立，但不能宣布 M1 完成：跨项目计数不可复现、真实文本 PDF 端到端未测、浏览器 UI 未测、改密旧会话失效未实现。
3. **04-PRD 全量判：FAIL**。F3/F4/F8/OCR/AC4/AC7/AC-RP/AC-DATA/NFR-05/09/10 等 P0 未实现或未测；F12 未实现；AC1/2/3/6 未按 PRD 条件测；P0 不得判通过。
4. Test 39/39 PASS 与日志存在，但由主会话按 Test 命令执行并代录，Test 子代理 Bash 被环境拒绝；Accept 只读，未复跑测试、未启动服务。
5. 结论仅为验收建议，最终验收权归用户。

---

## 1. M1 核心路线验收清单（06 §0/§2、M1-S1～S6）

| 条目 | M1 要求 | 实现证据 | 测试证据 | 判定 | 理由/缺口 |
|---|---|---|---|---|---|
| M1-S1 | 真实文件输入→解析→证据→缺口→带证据选题→导出；不读预置结果 | `mvp/server.js:381-497`；`mvp/src/analyze.js:69-229`；`mvp/src/export.js:153-312`；`mvp/sample/paper-01.txt:1` | 报告 §4.2 API-07/09/13、§4.3 E2E-02；日志 test-api.log:9-12、test-e2e.log:1-3 | PASS（sample/TXT/MD 链路） | 管线真实执行、无预置结果；端到端仅合成 sample 与上传 TXT/MD，未用用户真实 PDF |
| M1-S2 | 每缺口≥1条 anchored；失败证据隔离 | `mvp/src/evidence.js:70-76`、`:78-113`；`mvp/src/gaps.js:132-134`、`:149-171` | API-09；`mvp/tests/api.test.js:171-187`；`mvp/tests/e2e.test.js:242-251`；U-07 | PASS | 56/56 anchored，anchor_failed 不入缺口；锚点只保证与解析文本一致，不等于版式原文 |
| M1-S3 | 选题含 gapIds/evidenceIds/factVsSuggestion，事实与建议分开 | `mvp/src/topics.js:91-115`、`:118-146`；`mvp/src/export.js:75-82` | API-10；`mvp/tests/api.test.js:540-552`；U-14 | PASS | 结构完整；选题质量与内容正确性未做人工核查 |
| M1-S4 | 导出与界面一致；Markdown+JSON | `mvp/src/export.js:120-129`、`:153-312`；`mvp/server.js:528-553` | API-11；E2E-02 | PASS（API 导出） | 导出与项目状态一致；浏览器下载按钮未做浏览器测试 |
| M1-S5 | 口令保护；未授权 401 | `mvp/src/auth.js:15-19`、`:28-79`、`:104-130`；`mvp/server.js:568-573` | API-02/03/18/19、API-16 | PASS（401/登录/锁定/登出） | 改密后旧会话失效未实现，见 AC8；默认口令 demo，需用户设置强口令 |
| M1-S6 | `node --test` + API 集成测试通过 | `mvp/tests/unit.test.js`、`api.test.js`、`e2e.test.js`、`perf.test.js` | 报告 §3/§4 共 39/39 PASS；日志存在 | PASS（报告+日志） | Test 子代理未能执行，主会话代执行代录；Accept 只读未独立复跑，证据链独立性不足 |
| M1-F1 | PDF/TXT/MD 导入；无 DOI/arXiv | `mvp/server.js:174-180`、`:220-263`、`:381-408`；`mvp/src/config.js:43-44` | API-13/14/15/17 | PASS（M1 部分范围） | 30MB、无去重、无 DOI/arXiv；与 PRD 50MB/去重有偏差，需用户拍板 |
| M1-F2a | TXT/MD/文本 PDF 解析 | `mvp/src/pdf.js:155-221`；`mvp/src/analyze.js:24-57`；`mvp/src/text.js:103-265` | U-16、API-13、API-15 | PASS（TXT/MD） | TXT/MD 已验证；PDF 只有错误路径与后处理单测 |
| M1-F2b | M1.2 退出条件：1 份真实 PDF 可解析 | PDF 代码路径存在 | 报告无成功 PDF 用例 | 未测 | 报告只覆盖 sample TXT、假 PDF、损坏 PDF；无真实文本 PDF 端到端结果 |
| M1-F2c | OCR | 未实现；`mvp/src/pdf.js:197-202` 返回 NO_TEXT_PDF | 报告 §6 | 未实现（M1 明示） | PRD F2/BL-02A 的 OCR P0 不满足 |
| M1-F5 | 4 类缺口、确定性规则、可选 LLM | `mvp/src/gaps.js:7-43`、`:128-188` | U-10～U-14、API-09 | PASS（4 类规则） | 六类中的人群/理论缺口未实现；LLM 未验证 |
| M1-F6 | 选题模板、证据映射、事实/建议 | `mvp/src/topics.js:5-31`、`:68-146` | U-14、API-10 | PASS（结构） | 无用户勾选缺口；无英文题目；质量/可用性未测 |
| M1-F7 | 页码/段落/字符偏移/原句/锚点状态 | `mvp/src/evidence.js:97-109`；`mvp/src/text.js:184-265` | U-07/U-09、API-09、E2E | PASS（M1 定义） | 无章节/section 字段、无 bbox；章节是 PRD F7 要求 |
| M1-F9 | 5 步工作台、证据抽屉、状态保持 | `mvp/public/app.js:3-9`、`:740-780`、`:797-851` | E2E-01 仅静态首页；无浏览器交互 | 未测（浏览器交互） | 代码结构存在；无 Edge/Chrome 冒烟；收藏/批注/勾选未实现 |
| M1-F10 | Markdown+JSON 导出 | `mvp/src/export.js:120-312`；`mvp/server.js:528-553` | API-11、E2E-02 | PASS（MD/JSON） | 无 PDF、GB/T 7714、APA、BibTeX、Word、审阅包 |
| M1-F11 | 单口令、无账号体系 | `mvp/src/auth.js`；`mvp/server.js:308-327` | API-02/03/18/19 | PASS（M1） | 无持久 AuditLog、无运行时改密、改密后旧会话不主动失效 |
| F3/F4/F8/F12 | M1 明确不做 | 无对应实现；README:179 自述未实现 | 报告 §6 | 未实现（M1 范围外） | 不纳入 M1；PRD P0 中 F3/F4/F8 据此 FAIL，F12 P1 未实现 |
| 错误路径 | 明确失败、可跳过、不静默 | `mvp/server.js:27-46`、`:660-680`；`mvp/src/analyze.js:84-141`；`mvp/src/export.js:114-118` | API-04/05/06/08/14/15/17/20 | PASS（已测错误路径） | 磁盘满、网络中断、重启续跑、并发等未测 |
| LLM | 可选、不伪造测试 | `mvp/src/llm.js:173-227`；`mvp/README.md:78` 明示未真实验证 | 无 LLM 用例 | 未验证 | 无 API Key；仅确定性路径有结论；E7/E16/E17 不完整 |
| 质量 Q1 | 同输入结果可复现/可信 | `mvp/src/gaps.js:134` 以 `paperId:start` 排序；`mvp/server.js:442` 每次载入生成随机 UUID | 报告 §5.1；日志 gaps 8/9/10、topics 15/16/17 | FAIL（质量缺陷） | 贪心聚类对种子顺序敏感；同一 6 篇 sample 跨项目计数波动，影响可复现性与可信度 |

---

## 2. 04-PRD 全量验收清单

### 2.1 F1–F12

| 条目 | PRD 要求 | 实现/测试证据 | 判定 | 理由/缺口 |
|---|---|---|---|---|
| F1 导入 | PDF/DOI/arXiv、10–100、去重、50MB、部分导入 | `mvp/server.js:381-408`；API-13/14/17；README:97/186 | FAIL | 无 DOI/arXiv、无去重、单文件 30MB；AC-F1 不满足 |
| F2 解析/元数据/OCR | 文本 PDF 结构化、元数据补全、OCR 兜底、失败恢复 | `mvp/src/pdf.js:155-221`；API-15；无成功 PDF 测试 | FAIL | 无 OCR；元数据仅标题/页数；真实 PDF 未测 |
| F3 引文扩展 | 参考文献+被引各 1 层、≤100、可跳过 | 无实现；README:179 | 未实现 | M1 范围外 |
| F4 文献地图 | 聚类+引用网络、Top 缺口、降级列表 | 无实现；README:179 | 未实现 | M1 范围外 |
| F5 缺口识别 | 六类、每类最低证据、置信度、无证据不出卡 | `mvp/src/gaps.js:7-43` 仅 4 类；U-10～14 | FAIL | 人群/理论缺口缺失；类型最低证据规则未落实；LLM 未验证 |
| F6 选题生成 | 题目中/英、RQ、创新点、设计、可行性、关键文献、勾选缺口 | `mvp/src/topics.js:68-146`；U-14/API-10 | FAIL | 只有中文题目；无用户勾选；质量/AC3 未测 |
| F7 证据溯源 | 页码/章节/段落/偏移/哈希/高亮/失败单列 | `mvp/src/evidence.js:97-109`；U-07/09 | FAIL | 无章节字段；无版式原文核验；锚点只对解析文本自洽 |
| F8 查新 | 相似研究列表、重合度、调整建议 | 无实现 | 未实现 | AC4 无依据 |
| F9 工作台 | 步骤导航、收藏/批注/勾选、状态保持、低置信度隔离 | `mvp/public/app.js:3-9`；E2E-01 静态页 | FAIL | 无收藏/批注/勾选；无低置信度折叠；浏览器交互未测 |
| F10 导出/审阅包 | Markdown/PDF、GB/T 7714/APA/BibTeX、审阅包 | `mvp/src/export.js:120-312`；API-11/E2E | FAIL | 只有 MD/JSON；无 PDF/规范引用/审阅包 |
| F11 口令 | 登录、可更换、会话与 API Key 安全 | `mvp/src/auth.js`；API-02/03/18/19/16 | FAIL | 无运行时改密；旧会话不主动失效；无 AuditLog；Cookie 无 Secure |
| F12 对话追问 | P1；引用原文、无证据拒答 | 无实现 | 未实现 | P1 未交付 |

### 2.2 AC1–AC9

| 条目 | PRD 判定条件 | 测试/实现证据 | 判定 | 理由/缺口 |
|---|---|---|---|---|
| AC1 | ≥20 条（不足全检）每条≥1 anchored；通过率≥90%；无证据=0 | `mvp/src/evidence.js:70-76`；sample 56/56 | 未测 | 仅合成 sample，无用户真实语料/分层抽检/人工核查；anchored 是解析文本自洽 |
| AC2 | ≥3 真实主题×20–50 篇；每主题≥5 缺口；≥70% 评分≥4 | 无用户评分 | 未测 | 06 §1.3 明确不宣称 |
| AC3 | 每主题≥1、≤3 选题被认可（≥4） | U-14 仅结构；无用户评分 | 未测 | 同上 |
| AC4 | 3 重复全识别、3 新颖误报≤1、附相似文献 | 无 F8 | 未实现 | 无查新 |
| AC5 | 完整模式全流程；失败可恢复；不丢结果 | 核心链路 API/E2E；扩展/地图/查新缺失 | FAIL | 只完成 M1 核心链路；完整模式不成立 |
| AC6 | 50 篇 PDF、参考机、冷缓存、3 次中位数；核心≤15min/完整≤25min | `mvp/tests/perf.test.js:182-230` 6/20/50 重复 TXT，单次 | 未测 | 非 50 篇真实 PDF×3、无参考机/冷缓存/中位数，不构成 AC6 |
| AC7 | GB/T 7714/APA/BibTeX 各抽 10 条；报告/审阅包字段 | 只有 MD/JSON | FAIL | 规范引用与审阅包未实现 |
| AC8 | 未授权拒绝；限速；改密旧会话失效；Key 不泄露；文件直链不可绕过 | API-02/03/16/18/19 通过；`mvp/src/auth.js:9` 口令摘要启动时固定 | FAIL | 改密旧会话失效未实现；无 AuditLog；其余控制部分通过 |
| AC9 | 选题文献事实有 TopicEvidence；建议明确标注；不得冒充结论 | `mvp/src/topics.js:101-113`；API-10/U-14 | 未测（结构 PASS） | 字段与标签存在；逐条人工核查/评分未做 |

### 2.3 专项 AC

| 条目 | 判定 | 理由/证据 |
|---|---|---|
| AC-F1 导入 | FAIL | 无 DOI/arXiv；API-14 明确断言重复上传产生 2 条记录；30MB |
| AC-F3 引文扩展 | 未实现 | 无 OpenAlex/S2 |
| AC-F4 文献地图 | 未实现 | 无地图视图/聚类 |
| AC-F9 工作台 | FAIL | 无收藏/批注/勾选；低置信度不折叠；浏览器未测 |
| AC-F12 追问 | 未实现 | P1 未交付 |
| AC-RP 审阅包 | 未实现 | 只有报告/JSON；无证据核查表/低置信度单列/生成说明/导师核查 |
| AC-DATA 删除/备份 | FAIL | 无备份/恢复；删除先删上传目录后删 JSON，失败可能部分删除（`mvp/src/store.js:168-182`） |
| AC-QM 快速模式 | 未实现 | P1 未交付 |

### 2.4 NFR（关键项）

| 条目 | 判定 | 理由/证据 |
|---|---|---|
| NFR-01 性能 | 未测 | 无 AC6 口径测量；perf 仅记录重复 TXT |
| NFR-02 成本 | 未实现（P1） | 无 CostLog/预估/软硬上限 |
| NFR-03 安全 | FAIL | 401/限速/白名单通过；但无 DPAPI、无 Secure Cookie、无 CSRF token、无审计 |
| NFR-04 隐私 | FAIL | 本机存储与 README 披露有；无上传同意页/字段清单/供应商条款审计 |
| NFR-05 可靠性 | FAIL | 有失败隔离/回退；无 TaskRun/AuditLog/断点续跑 |
| NFR-06 易用性 | 未测 | 有步骤说明/sample；无 3 名新手 30 分钟测试，无引导/重置 |
| NFR-07 兼容性 | 未测 | 无 Chrome/Edge 浏览器测试；E2E 为 HTTP 级 |
| NFR-08 并发 | 未测 | 无并发测试；仅进程内项目锁 `mvp/server.js:153-164` |
| NFR-09 数据完整性 | FAIL | 无备份/恢复演练；删除非原子 |
| NFR-10 审计 | FAIL | 无 AuditLog；仅有内存登录锁定 |

### 2.5 E1–E20（分组）

| 条目 | 判定 | 理由/证据 |
|---|---|---|
| E1/E2/E3 | E1 PASS（损坏/非法文本已测，加密未测）；E2 FAIL（无 >20% 阈值提示，仅任意失败警告 `mvp/src/analyze.js:131-135`）；E3 PASS（0 缺口有解释/建议 `:151-155`） | API-15；U-13/14 |
| E4/E5/E6/E7 | E4 未实现（无外部引文/查新 API）；E5 未实现（无成本硬上限）；E6 PASS（anchor_failed 隔离）；E7 FAIL（无 3 次重试，直接回退确定性 `mvp/src/llm.js:220-226`） | `mvp/src/gaps.js:132-134`；llm.js |
| E8/E9/E10/E11/E12/E13 | E8 FAIL（无去重，API-14）；E9 部分 PASS（锁定已测，无审计）；E10 FAIL（同步分析，无断点续跑/TaskRun）；E11 FAIL（无磁盘空间检查）；E12 FAIL（无备份，仅 JSON 损坏报错）；E13 部分/未测（项目锁，无并发测试/提示） | api.test.js、store.js、analyze.js |
| E14/E15/E16/E17/E18/E19/E20 | E14 未测（无外部网络）；E15 未实现（无 DOI/arXiv）；E16 部分/未测（仅回退，无拒答测试）；E17 部分/未测（无 Key 预校验）；E18 FAIL（登出/过期通过，改密失效缺失）；E19 FAIL（删除非原子、无审计/备份）；E20 未实现（无向量索引） | auth.js、store.js、report §6 |

### 2.6 DoD、数据与部署

| 条目 | 判定 | 理由/证据 |
|---|---|---|
| M0/BL-00 可行性切片 | 未实现/未测 | `tests/feasibility.md` 不存在；PRD §4.1 要求开发前完成 |
| P0 版本级 DoD | FAIL | P0 多项未实现；AC1/2/3/6 未测；AC4/AC7/AC-RP/AC-DATA FAIL |
| 50 篇完整模式端到端 | 未测 | perf 为重复 TXT 单次记录，不是 50 篇真实 PDF×3 |
| 审阅包 + 导师 10 条核查 | 未实现/未测 | 无审阅包，无导师/同行记录 |
| 干净机器安装/备份/恢复/回滚 | 未实现/未测 | 无安装脚本/备份/恢复演练；`mvp/README.md` 仅 npm start |
| 证据链文档 | FAIL（部分） | `tests/report.md` 有；`tests/acceptance.md` 曾缺失（本文件已补）；`CHANGELOG.md` 未列 mvp 文件变更（已补，见 §2.7） |
| 数据模型 7.1 | FAIL（部分） | JSON 仅实现 Project/Paper/Evidence/Gap/Topic/Run；无 AuditLog/TaskRun/CostLog/BackupRecord/AppConfig/持久 AccessSession；无 SQLite/向量索引 |
| 部署 7.6 / D-02 | FAIL（部分） | 默认 localhost、`/api/health` 有；无 Python/GROBID/OCR/DPAPI/一键脚本/备份；Node+JSON+pdfjs 与 PRD D-02 技术栈不同，已由 06 记录但未升版 |
| 批量边界 D-22 | PASS（部分） | 接受 1–100、<10 警告、>100 拒绝；单文件 30MB 与 PRD 50MB 不符 |

> 注：§2.6 中「CHANGELOG 未列 mvp」为 Accept 验收时状态；主会话已在验收后补登 mvp v0.1 台账（见 CHANGELOG「mvp M1 代码包」记录），不改变 Accept 当时判定。

---

## 3. 重点风险核查（对应 Test §5）

1. **跨项目计数波动（已确认根因）**：`mvp/src/gaps.js:134` 以 `paperId:start` 排序种子，而 `mvp/server.js:442` 每次载入 sample 都生成随机 UUID；贪心聚类顺序敏感，导致同一 6 篇输入跨项目 gaps 8–10、topics 15–17。Test 报告 §5.1 与四份日志均可复现。**判定 FAIL（质量缺陷）**。
2. **改密旧会话失效（未实现）**：`mvp/src/auth.js:9` 口令摘要在模块加载时计算；README:184 明示需重启。AC8/E18 不满足。
3. **30MB vs PRD 50MB（偏差）**：`mvp/src/config.js:43` 为 30MB；PRD BL-01 要求 ≤50MB。属 06 计划内偏差，需用户认可或修改。
4. **重复上传不去重（未实现）**：README:97/186；API-14 明确断言重复上传生成 2 条。E8/AC-F1 不满足。
5. **无 AuditLog、备份、OCR、地图/查新/引文扩展（未实现）**：README:178-179 自述；PRD P0/阻断项不满足。
6. **锚点语义（部分）**：`mvp/src/evidence.js:70-76` 只校验与解析文本一致，不保证版式原文/章节。AC1 的真实语料人工核查未测。
7. **LLM 路径（未验证）**：`mvp/src/llm.js:173-227` 有可选适配与回退；README:78 明示无真实 Key 验证；质量、拒答、限流、成本无结论。
8. **真实 PDF 与浏览器 UI（未测）**：无成功 PDF 用例；E2E 为 HTTP 级，无 Chrome/Edge 五步操作。
9. **Test 独立性受限**：Test 子代理 Bash 被拒、主会话代执行代录；日志存在，但三权分立未完全实现；正式验收前应由用户决定是否补独立复跑。

---

## 4. 结论与签发建议

### 4.1 M1 结论

**有条件 PASS（仅 M1 核心路线，不构成 04-PRD 全量验收）。**

- 通过项：M1-S1（sample/TXT/MD 全链路）、S2（每缺口≥1 anchored）、S3（选题证据映射）、S4（MD/JSON 导出）、S5（401/登录/锁定）、S6（测试报告 39/39 与日志）；F1（M1 部分）、F2（TXT/MD）、F5（4 类）、F6（结构）、F7（M1 定义）、F10（MD/JSON）、F11（M1）有实现与测试证据。
- 条件/未覆盖：
  1. Q1 跨项目计数不可复现：必须修复种子排序（改用稳定键，如文献名/上传顺序）并补回归测试，或由用户书面接受。
  2. 真实文本 PDF 端到端未测：需补至少 1 份真实 PDF 的解析→锚点→缺口→选题→导出用例。
  3. 浏览器 UI 未测：需补 Chrome/Edge 五步冒烟。
  4. 改密旧会话失效未实现：需实现或明确仅在重启后失效并取得用户认可。
  5. 30MB/无去重/无 DOI/arXiv 是 M1 计划内偏差，需用户拍板。
  6. Test 独立性不足：正式验收前建议独立 Test 复跑或用户接受主会话代录。
- M1 未覆盖项：F3、F4、F8、F12、OCR、六类中的两类、DOI/arXiv、去重、50MB、GB/T 7714/APA/BibTeX/Word/PDF、审阅包、AuditLog、备份、LLM 质量、AC2/AC3/AC4/AC6/AC7、NFR-06/07/08/10。

### 4.2 04-PRD 全量结论

**FAIL，P0 不得判通过。**

- P0 未实现/未测：F3、F4、F8、OCR、AC4、AC7、AC-RP、AC-DATA、NFR-03/04/05/09/10；F5 仅 4 类；F6 无英文题目/用户勾选；F7 无章节；F9 无收藏/批注/低置信度隔离；F11/AC8 改密失效与审计缺失。
- 未按 PRD 条件测：AC1（真实语料抽检）、AC2（3 主题评分）、AC3（用户认可）、AC6（50 篇 PDF×3 参考机中位数）。
- 过程缺口：M0 `tests/feasibility.md` 不存在；原 `tests/acceptance.md` 未产出（本文件已补）；CHANGELOG 原未列 mvp（已补）；PRD v0.3 与 06 计划仍待用户终裁。

### 4.3 签发建议

**允许进入「受控用户试用」，但不允许宣布 M1 完成或进入 M2 全量开发。** 试用前必须满足：设置强口令、仅本机/可信局域网、明确告知 sample 为合成语料且 PDF/浏览器未验证；建议先完成 Q1 修复、真实 PDF 用例、浏览器冒烟、改密失效决策。

---

## 5. 阻断项

- **M1 试用阻断**：Q1 计数不可复现；真实 PDF 端到端未测；浏览器 UI 未测；改密旧会话失效未实现；Test 独立性不足。若试用只限 sample/TXT、本机单人，可临时豁免 PDF/浏览器项，但须用户书面确认。
- **PRD 全量阻断**：F3/F4/F8/OCR/AC4/AC7/AC-RP/AC-DATA/NFR-03/04/05/09/10 未实现或未测；M0 未完成；AC1/2/3/6 未测。
- **流程/文档阻断**：原 `tests/acceptance.md` 缺失（已补）、CHANGELOG 原未列 mvp（已补）、PRD/06 待用户终裁。

---

## 6. 用户需拍板

1. 是否接受 M1 本轮不做 F3/F4/F8/OCR/规范引用/F12/LLM 质量/AC2/3/4/6 的范围。
2. 是否接受 30MB（而非 PRD 50MB）、无去重、无 DOI/arXiv。
3. Q1 是「先修复再试用」还是「作为已知限制接受」。
4. 改密旧会话失效：实现运行时失效，还是接受「重启后失效」。
5. 是否接受主会话代执行/代录 Test；是否要求独立 Test 复跑。
6. 是否豁免 M0 可行性切片；如不豁免，先补 `tests/feasibility.md`。
7. 是否现在开放用户试用，还是等上述条件闭合。

---

## 7. 建议下一步

1. Dev 修复 `mvp/src/gaps.js:134` 种子排序，改用稳定键；补跨项目相同输入计数一致性回归测试。
2. Test 补 1 份真实文本 PDF 全链路、Chrome/Edge 五步浏览器冒烟、真实 PDF 错误/大文件用例；复跑全部测试。
3. Dev 实现改密旧会话失效（或明确重启语义并经用户书面接受）；补最小 AuditLog。
4. 用户/Dev 决定 50MB 与去重：修实现或走范围变更并更新 PRD/06。
5. 主会话补 `tests/acceptance.md`、CHANGELOG mvp 条目、dialog 验收记录；用户终裁后再决定是否进入 M2。
6. 用户试用阶段按 `05-试用脚本.md` 收集 AC1/AC2/AC3 的抽检与评分证据，不把 sample 结果当作 AC 通过。

**最终意见：M1 有条件 PASS；04-PRD 全量 FAIL；是否放行用户试用由用户终裁。**
