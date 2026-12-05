# 验收清单（LitGap M1）v0.3 — 第二轮复验 + 用户终裁

> 由 Accept 角色（只读 Explore 代理）第二轮签发；Accept 只读不能写文件，本文件由主会话逐字代录，未改变判定。
> 验收对象：`04-PRD.md` v0.3 与 `06-开发计划.md` v0.1；本轮边界为 **M1 核心路线**。
> 时间：2026-11-29
> 上一版：`versions/acceptance_v0.2_1129.md`（第二轮复验）；更早 `versions/acceptance_v0.1_1129.md`（第一轮完整清单）
> **用户终裁（2026-11-29）**：接受 M1 有条件 PASS 的条件，进入受控试用；不进入 M2。
> 最终验收权归用户；Accept 结论只是建议。

---

## 0. 总体判断

1. 本轮只读复验：未修改文件、未启动服务、未复跑测试；核验代码、`tests/report.md` v0.2、`tests/acceptance.md` v0.1 与 8 份 `final-*.log`。
2. 第一轮 5 个条件：Q1 原计数缺陷 **关闭**；PDF 路径 **基本关闭**（M1 PDF 解析 PASS，但缺导出步骤、fixture 非用户论文）；浏览器 UI **关闭**（Edge 五步冒烟，仅 sample）；改密运行时 **关闭**；Test 独立性 **仍开放**。
3. M1-S1～S6 均有实现与测试证据，最终日志 **47/47** 一致；未发现新功能回归。
4. 但按 06 §5 三权分立与范围纪律，M1 只能签 **有条件 PASS**：需用户接受主会话代执行/代录、接受 30MB/无去重/无 DOI 偏差、接受改密仅内存与 PDF/UI 覆盖边界。
5. **04-PRD 全量仍 FAIL**：F3/F4/F8/OCR/AC4/AC7/AC-RP/AC-DATA/NFR-03/04/05/09/10 等未实现或未测；AC1/2/3/6 未按 PRD 条件测；M0 与部署/数据模型未达。
6. 新风险：改密重启后恢复旧口令、UI/PDF 覆盖窄、Q1「完全一致」表述过度、验收/对话文档滞后。
7. 最终验收权归用户；以下为建议，不构成放行。

---

## 1. 第一轮 5 个条件逐条复验

| 条件 | 第一轮状态 | 新证据（文件/报告/日志） | 判定 | 理由 |
|---|---|---|---|---|
| Q1 跨项目计数不可复现 | FAIL：gaps 8–10、topics 15–17；随机 `paperId` 种子排序 | 代码 `mvp/src/gaps.js:128-150` 稳定键、`mvp/src/evidence.js:97-109` `paperName`；用例 `mvp/tests/regression.test.js:141-216`；日志 `final-regression.log:3`、`final-api.log:11`、`final-e2e.log:2`、`final-perf.log:2-3`；第一轮对照 `test-e2e.log:2`（10/17）、`test-perf.log:1-3`（8/15、8/16） | **关闭（原计数缺陷）**；「完全一致」仅部分成立 | 两新项目 counts 全等、缺口签名/选题标题序列一致；跨进程 final 日志统一 9 gaps/16 topics。限定：REG-01 未做 deepEqual，只比 counts/gap 签名/topic 标题；evidence/topic ID、`rationale`、`createdAt` 因随机 UUID/时间不同；改名/同名文件/跨 ICU 未证。 |
| 真实文本 PDF 端到端未测 | 未测：只有假 PDF/损坏 PDF | 代码 `mvp/src/pdf.js:214-229` 优先 `loadingTask.destroy`；旧版 `versions/pdf_v0.1_1129.js:214-219`；用例 `mvp/tests/pdf.test.js:129-237`；日志 `test-pdf.log:17` 首跑 FAIL `pdf.destroy is not a function`，`final-pdf.log:3`/`test-pdf-v2.log:3` PASS；fixture `mvp/tests/fixtures/sample-paper.pdf` | **部分（M1 PDF 路径 PASS）** | 上传→解析→anchored 证据→gap→topic 已验证；但只有 1 份 Chromium 合成 fixture，非用户真实论文；PDF-01 未调用 export.md/json，导出步骤未覆盖；AC1 真实语料仍不能判 PASS。 |
| 浏览器 UI 未测 | 未测：只有 HTTP 级 E2E | 用例 `mvp/tests/ui.test.js:152-273` UI-01、`:275-317` UI-02；日志 `final-ui.log:1-2`；实现 `public/index.html:142-170`、`public/app.js:1137-1181` | **关闭（M1 冒烟）** | Edge headless 登录→建项目→sample→analyze→缺口→证据抽屉→选题→导出页 PASS；设置页改密表单存在。限定：仅 sample/TXT，无浏览器 PDF 上传；未实际点击下载；UI-02 只查表单存在，未提交改密；Chrome/1366×768 未测。 |
| 改密旧会话失效未实现 | FAIL：口令摘要启动时固定 | 代码 `mvp/src/auth.js:9,21-46`、`mvp/server.js:586-599`、`public/app.js:1137-1181`；用例 `mvp/tests/password.test.js:101-185`；日志 `final-password.log:3-6`；文档 `README.md:72-85` | **关闭（运行时）** | PW-01～04 PASS：未登录 401、GET 405、错误当前口令 401 且 A/B 保持、新口令 3 字符 400 且 A/B 保持、正确改密后 A/B 均 401、旧口令 401、新口令 200、Cookie 清除。AC8/E18 运行时要求关闭。限定：口令仅内存，重启恢复 `MVP_PASSWORD`；无 AuditLog；8h 会话过期未测；AC8/E18 整体仍部分。 |
| Test 独立性不足 | 主会话按 Test 命令执行并代录 | `tests/report.md:3,9-11` 自述；`dialog.md` 记录；8 份 final 日志均主会话产出；无独立 Test 复跑日志 | **仍阻断（流程）** | 用例与断言由 Test 设计，但执行/回填仍由主会话；06 §5 要求记录阻塞并由用户决定，尚无书面豁免；因此不能判「无条件 M1 PASS/宣布完成」，但不否定 47/47 的功能结果。 |

---

## 2. 其余未关闭/未测项

| 项 | 现状 | 对 M1 | 对 04-PRD 全量 |
|---|---|---|---|
| 30MB vs PRD 50MB | `mvp/src/config.js:43` 为 30MB；API 测试按 30MB 断言；用户已把 30MB/去重/DOI 排除本轮修复 | 需用户书面接受偏差 | FAIL（BL-01/AC-F1） |
| 无去重 | API-14 断言重复上传生成 2 条；README 明示 | 需用户书面接受 | FAIL（E8/AC-F1） |
| 无 DOI/arXiv | README/06 明示 | 需用户书面接受 | FAIL（F1/AC-F1/E15） |
| AC2/AC3 | 无用户 5 级评分 | 未测；06 §1.3 不宣称 | FAIL/未测 |
| AC6/NFR-01 | perf 仅 6/20/50 重复 TXT 单次；无 50 篇真实 PDF×3 参考机中位数 | 仅记录，不判 AC6 | 未测/FAIL |
| AC1 真实语料 | sample/PDF fixture 证据 anchored；无用户真实语料/分层抽检/人工核查；锚点只保证与解析文本一致 | 部分/未测 | 未测/FAIL |
| LLM | README 明示未真实 Key 验证；无 LLM 用例 | 可选路径未验证 | 质量/拒答/限流/成本未验证 |
| F3/F4/F8/OCR/AC7/AC-RP/AC-DATA/审计/备份 | 无实现；README/报告自述 | 06 范围外 | FAIL/未实现（P0 阻断） |
| M0/部署/数据模型 | 无 `tests/feasibility.md`；无安装/备份脚本；JSON 存储，无 SQLite/向量/AuditLog/TaskRun/CostLog/BackupRecord | 流程偏差 | FAIL |
| AC8/E18 整体 | 运行时改密/登出失效已测；无 AuditLog/DPAPI/Secure Cookie；8h 过期未测 | 运行时要项关闭；整体部分 | 部分；NFR-03/10 FAIL |

---

## 3. 重新签发

### 3.1 M1 结论

**M1：有条件 PASS（仅 M1 核心路线，不构成 04-PRD 全量验收）。**

- 技术判据 S1–S6 均成立：sample/TXT/MD 与 1 份文本 PDF 全链路、每缺口至少 1 条 anchored、选题含证据映射、MD/JSON 导出与项目状态一致、口令 401/登录/锁定/改密失效、`node --test` 47/47 日志齐全。
- 第一轮 4 个技术条件：Q1 原缺陷关闭；PDF 路径基本关闭（缺导出步骤、fixture 非用户论文）；UI 冒烟关闭（仅 sample）；改密运行时关闭。
- 仍不能宣布 M1 完成：Test 独立性未获用户豁免；30MB/无去重/无 DOI 偏差未拍板；改密仅内存、PDF/UI 覆盖边界需用户知情接受。
- 若用户不接受上述流程/范围条件，则 M1 仍为有条件 PASS，不得进入 M2 或宣布完成。

### 3.2 04-PRD 全量结论

**FAIL。P0 不得判通过。**

- P0 未实现：F3 引文扩展、F4 文献地图、F8 查新、OCR、AC4、AC7 规范引用、AC-RP 审阅包、AC-DATA 备份恢复、NFR-03/04/05/09/10；F5 仅 4/6 类；F6 无英文题目/用户勾选；F7 无章节/bbox；F9 无收藏/批注/低置信度隔离；F10 仅 MD/JSON；F11 改密运行时已实现但无持久审计。
- 未按 PRD 条件测：AC1 真实语料抽检、AC2/AC3 用户评分、AC6 50 篇真实 PDF×3 参考机中位数、AC8/E18 完整安全项、AC9 人工逐条核查、NFR-06/07/08。
- 过程/交付缺口：M0 `tests/feasibility.md` 不存在；部署 §7.6 与数据模型 §7.1 未达；`package.json` 仍为 0.1.0（文件级 v0.2）；本文件 v0.1 已由本轮 v0.2 取代。
- AC8/E18 运行时项已关闭，但不足以改变全量 FAIL。

---

## 4. 新回归与新风险

1. **改密仅内存**：`src/auth.js:39-45` 更新内存摘要并清空会话；README 明示重启后恢复 `MVP_PASSWORD`。旧口令泄露后改密，重启会恢复旧口令；且无 AuditLog。
2. **浏览器 UI 覆盖窄**：只走 sample，不测浏览器内 PDF/TXT 上传；导出页只断言按钮存在，未实际点击下载；UI-02 只断言表单存在，未在 UI 内提交改密；NFR-07 只测 Edge/1440×900。
3. **PDF 覆盖窄**：仅 1 份 Chromium/Skia 合成文本 PDF；无多页/双栏/学术排版/用户真实论文；PDF-01 不含导出步骤。
4. **Q1「完全一致」表述过度**：REG-01 只比 counts、gap 签名、topic 标题；evidence/topic ID、`rationale`、`createdAt` 不同。原计数缺陷已关闭，但对象级/导出文本级完全一致不成立。稳定键以文件名开头，改名、同名文件、跨 ICU 未证。
5. **文档滞后**：`dialog.md` 曾写 PDF-01 FAIL 待重跑；`tests/report.md` §8 曾写 v0.1；本轮已补记/修正（见 §6）。
6. **未发现新功能回归**：最终 47/47 日志一致；v0.2 的原有 39 个用例也通过；PDF 修复未破坏 unit/API/E2E/perf。

---

## 5. 剩余阻断与用户需拍板

### 5.1 剩余阻断

- **M1 签发/试用阻断（流程与范围）**：Test 独立性未获用户豁免；30MB/无去重/无 DOI 未拍板；改密仅内存的重启语义未获接受；PDF/UI 覆盖边界未获知情接受。
- **M1 技术残余（不单独阻断，应记录）**：PDF-01 缺导出步骤；UI 未做真实 PDF 上传/实际下载/UI 内改密；Q1 对象级完全一致未证。
- **04-PRD 全量阻断**：F3/F4/F8/OCR/AC4/AC7/AC-RP/AC-DATA/NFR-03/04/05/09/10 未实现或未测；AC1/2/3/6 未按 PRD 条件测；M0、部署、数据模型未达；LLM 未验证。

### 5.2 用户需拍板

1. 是否接受主会话代执行/代录 Test（或要求独立 Test 子代理复跑）；这是 M1 无条件 PASS 的前提。
2. 是否接受 30MB（非 50MB）、无去重、无 DOI/arXiv 的 M1 范围偏差。
3. 是否接受改密仅内存、重启恢复 `MVP_PASSWORD`；还是要求持久化口令并补 AuditLog。
4. 是否接受 PDF 仅 1 份合成 fixture、UI 仅 sample 的 M1 证据边界；还是要求用户真实论文 + 浏览器 PDF 上传 + 实际导出下载。
5. 是否接受 Q1 以「counts/签名/标题序列一致」关闭；若要求对象级/导出文本级完全一致，需消除随机 ID/时间戳并改用内容哈希键。
6. 是否豁免 M0 可行性切片；如不豁免，PRD 全量不得推进。
7. 是否现在进入受控试用（限 sample/TXT、本机单人）或直接准备 M2；04-PRD 全量未通过，不建议进入全量 P0/M2。

---

## 6. 证据链与只读声明

- 关键日志：`final-unit.log` 16/16、`final-api.log` 20/20、`final-regression.log` 1/1、`final-password.log` 4/4、`final-pdf.log` 1/1、`final-e2e.log` 2/2、`final-perf.log` 1/1、`final-ui.log` 2/2，合计 **47/47**。
- 首跑 PDF 失败：`test-pdf.log:17`；修复后：`final-pdf.log:3`、`test-pdf-v2.log:3`。
- 版本快照：`versions/evidence_v0.1_1129.js`、`gaps_v0.1_1129.js`、`auth_v0.1_1129.js`、`pdf_v0.1_1129.js`、`server_v0.1_1129.js`、`index_v0.1_1129.html`、`app_v0.1_1129.js`、`README_v0.1_1129.md`、`package_v0.1_1129.json`、`acceptance_v0.1_1129.md` 均存在。
- 本轮 Accept 只读，未修改文件、未启动服务、未复跑测试；最终验收权归用户。

---

## 7. 用户终裁（2026-11-29）

- **用户选择**：接受 M1「有条件 PASS」的全部条件，进入受控试用。
- **试用边界**：仅 sample/TXT 与文本型 PDF；本机单人；不开放公网；不宣称 04-PRD 全量通过；不进入 M2。
- **接受的范围/流程偏差**：单文件 30MB（非 PRD 50MB）；无去重；无 DOI/arXiv 导入；改密仅内存、重启恢复 `MVP_PASSWORD`；PDF 仅 1 份合成 fixture、UI 仅 sample；Test 由主会话代执行代录。
- **未接受**：F3 引文扩展、F4 地图、F8 查新、OCR、AC7 规范引用、审阅包、备份/审计等 P0 进入 M1；M2 暂不启动。
- **依据**：用户 2026-11-29 对「M1 已条件通过，下一步」的选择；登记于 `dialog.md`。
