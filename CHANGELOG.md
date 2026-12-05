# 版本变更记录

> 上半部分是「当前版本对照表」，每次版本变更同步更新；下半部分是变更记录，只追加、旧记录不删改。

## 当前版本对照表

| 文件         | 当前版本 | 最后更新       | 上一版快照 |
| ---------- | ---- | ---------- | ----- |
| 01-需求确认清单.md | v0.1 | 2026-11-29 | —（首版，无快照） |
| 02-产品形态说明书.md | v0.1 | 2026-11-29 | —（首版，无快照） |
| 03-竞品分析报告.md | v0.1 | 2026-11-29 | —（首版，无快照） |
| 04-PRD.md | v0.3 | 2026-11-29 | versions/04-PRD_v0.2_1129.md |
| prototype.html | v0.2 | 2026-11-29 | versions/prototype_v0.1_1129.html |
| 05-试用脚本.md | v0.2 | 2026-11-29 | versions/05-试用脚本_v0.1_1129.md |
| 06-开发计划.md | v0.2 | 2026-11-29 | versions/06-开发计划_v0.1_1129.md |
| 07-试用记录.md | v0.1 | 2026-12-04 | —（首版，无快照） |
| .gitignore | v0.1 | 2026-12-05 | —（首版，无快照） |
| index.html | v0.1 | 2026-12-05 | —（首版，无快照；GitHub Pages 跳转页） |
| mvp/package.json | v0.2 | 2026-11-29 | versions/package_v0.1_1129.json |
| mvp/server.js | v0.2 | 2026-11-29 | versions/server_v0.1_1129.js |
| mvp/src/config.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/store.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/auth.js | v0.2 | 2026-11-29 | versions/auth_v0.1_1129.js |
| mvp/src/pdf.js | v0.2 | 2026-11-29 | versions/pdf_v0.1_1129.js |
| mvp/src/text.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/evidence.js | v0.2 | 2026-11-29 | versions/evidence_v0.1_1129.js |
| mvp/src/gaps.js | v0.2 | 2026-11-29 | versions/gaps_v0.1_1129.js |
| mvp/src/topics.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/analyze.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/llm.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/src/export.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/public/index.html | v0.2 | 2026-11-29 | versions/index_v0.1_1129.html |
| mvp/public/styles.css | v0.2 | 2026-11-29 | versions/styles_v0.1_1129.css |
| mvp/public/app.js | v0.2 | 2026-11-29 | versions/app_v0.1_1129.js |
| mvp/sample/paper-01..06.txt | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/unit.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/api.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/e2e.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/perf.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/regression.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/password.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/pdf.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/ui.test.js | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/tests/fixtures/sample-paper.pdf | v0.1 | 2026-11-29 | —（首版，无快照） |
| mvp/README.md | v0.2 | 2026-11-29 | versions/README_v0.1_1129.md |
| tests/report.md | v0.3 | 2026-11-29 | versions/report_v0.2_1129.md |
| tests/acceptance.md | v0.3 | 2026-11-29 | versions/acceptance_v0.2_1129.md |

## 变更记录格式

## v<号> — YYYY-MM-DD HH:MM

- 变更文件：
- 变更原因：
- 对应 dialog.md 记录：
- 回滚方法：从 versions/ 复制 <文件名>*v<上一版本号>*<MMDD> 回项目根，去掉版本与日期后缀

## 记录区

（新记录追加在下方）  

## v0.1 — 2026-11-29 13:40

- 变更文件：01-需求确认清单.md（新建，首版）
- 变更原因：3 轮需求访谈完成，固化需求确认结论（项目定位、目标用户、文献获取、证据标准、输出形态、MVP 范围、使用范围、验收权重、规模、预算、交付节奏、可延期项）
- 对应 dialog.md 记录：[2026-11-29 13:40] 01-需求确认清单 v0.1 版本发布
- 回滚方法：首版无历史快照，无需回滚；如需废弃则删除工作区文件并在 dialog.md 留痕（禁止 rm -rf）

## v0.1（02-产品形态说明书）— 2026-11-29 13:48

- 变更文件：02-产品形态说明书.md（新建，首版）
- 变更原因：用户在 4 种产品形态（A 向导式工作台 / B 画布式 / C 对话式 / D 一键报告）中选定 A 为主形态，按选定结果编写产品形态说明书
- 对应 dialog.md 记录：[2026-11-29 13:48] 02-产品形态说明书 v0.1 版本发布
- 回滚方法：首版无历史快照，无需回滚；如需废弃则删除工作区文件并在 dialog.md 留痕（禁止 rm -rf）

## v0.1（03-竞品分析报告）— 2026-11-29 13:54

- 变更文件：03-竞品分析报告.md（新建，首版）
- 变更原因：完成全网竞品检索（31 个产品/项目，含 9 个直接竞品、5 个证据/引文工具、5 个阅读/综述/筛选工具、8 个开源原型、4 个细分缺口/文献计量工具），并据报告完成定位图、行业基线能力与 8 项机会分析
- 对应 dialog.md 记录：[2026-11-29 13:54] 03-竞品分析报告 v0.1 版本发布
- 回滚方法：首版无历史快照，无需回滚；如需废弃则删除工作区文件并在 dialog.md 留痕（禁止 rm -rf）

## v0.1（04-PRD）— 2026-11-29 13:58

- 变更文件：04-PRD.md（新建，首版）
- 变更原因：按用户要求基于 01/02/03 编写 PRD v0.1，含开发目标、用户故事、分级待办、DoD、质量验收、主要流程、所需数据、风险与依赖；保留 20 项待确认项等待独立评审与修订
- 对应 dialog.md 记录：[2026-11-29 13:58] 04-PRD v0.1 版本发布
- 回滚方法：首版无历史快照，无需回滚；如需废弃则删除工作区文件并在 dialog.md 留痕（禁止 rm -rf）

## v0.2（04-PRD）— 2026-11-29 14:07

- 变更文件：04-PRD.md（修订，v0.2）
- 变更原因：独立评审 Agent 提出 30 项问题（阻断 8、重要 19、次要 3）；逐项修订，并将 v0.1 全部待确认项转为 D-01～D-26 决策；补齐证据三态、选题证据、操作定义、M0 切片、E1–E20、NFR-01–10、数据模型、状态机、验收三列与评审问题对照
- 上一版快照：versions/04-PRD_v0.1_1129.md
- 对应 dialog.md 记录：[2026-11-29 14:07] 04-PRD v0.2 版本发布
- 回滚方法：从 versions/ 复制 04-PRD_v0.1_1129.md 回项目根并重命名为 04-PRD.md，在 dialog.md 登记原因与目标版本

## v0.3（04-PRD）— 2026-11-29 14:14

- 变更文件：04-PRD.md（修订，当前版本 v0.3）
- 变更原因：复评补充三点实质内容——部署与运行架构（§7.6）、Gap 核查审计字段（核查人/时间）、导入专项验收 AC-F1；同步补 DEP-12 与部署 DoD；其余保持 v0.2
- 上一版快照：versions/04-PRD_v0.2_1129.md
- 对应 dialog.md 记录：[2026-11-29 14:14] 04-PRD v0.3 版本发布
- 回滚方法：从 versions/ 复制 04-PRD_v0.2_1129.md 回项目根并重命名为 04-PRD.md，在 dialog.md 登记原因与目标版本

## v0.1（prototype.html）— 2026-11-29 14:25

- 变更文件：prototype.html（新建，首版）
- 变更原因：按 04-PRD.md v0.3 的完整模式主流程制作可交互 HTML 原型；覆盖导入/解析/引文扩展/地图/缺口/证据核查/选题查新/导出审阅包，并支持本机文件选择（只登记清单，不读取正文）
- 对应 dialog.md 记录：[2026-11-29 14:25] prototype.html v0.1 版本发布
- 回滚方法：首版无历史快照；如需废弃，需在 dialog.md 登记并按版本纪律处理，禁止 rm -rf

## v0.1（05-试用脚本.md）— 2026-11-29 14:25

- 变更文件：05-试用脚本.md（新建，首版）
- 变更原因：为原型试用编写脚本，含日常任务、逐任务观察点、试用后访谈问题、一页式问题记录表与严重度/归属规则
- 对应 dialog.md 记录：[2026-11-29 14:25] 05-试用脚本.md v0.1 版本发布
- 回滚方法：首版无历史快照；如需废弃，需在 dialog.md 登记并按版本纪律处理，禁止 rm -rf

## v0.2（prototype.html）— 2026-11-29 15:08

- 变更文件：prototype.html（修订，当前 v0.2）
- 变更原因：修复阻断性语法错误——模板字符串内使用未转义反引号（如 `anchored`），导致整段 JS 无法解析、所有按钮无响应；同步增加 Enter/Space 键盘激活以覆盖地图 SVG 节点；修复后通过 `node --check`、静态交互审计与 Edge headless 主流程/扩展点击冒烟
- 上一版快照：versions/prototype_v0.1_1129.html
- 对应 dialog.md 记录：[2026-11-29 15:08] prototype.html v0.2 版本发布
- 回滚方法：从 versions/ 复制 prototype_v0.1_1129.html 回项目根并重命名为 prototype.html，在 dialog.md 登记原因与目标版本

## v0.2（05-试用脚本.md）— 2026-11-29 15:08

- 变更文件：05-试用脚本.md（修订，当前 v0.2）
- 变更原因：同步被测原型版本至 v0.2；新增「原型自检记录」（静态检查、无头浏览器点击冒烟、已知修复、试用前建议）
- 上一版快照：versions/05-试用脚本_v0.1_1129.md
- 对应 dialog.md 记录：[2026-11-29 15:08] 05-试用脚本.md v0.2 版本发布
- 回滚方法：从 versions/ 复制 05-试用脚本_v0.1_1129.md 回项目根并重命名为 05-试用脚本.md，在 dialog.md 登记原因与目标版本

## v0.1（06-开发计划.md）— 2026-11-29 15:19

- 变更文件：06-开发计划.md（新建，首版）
- 变更原因：按用户要求编制 M1 核心路线 MVP 开发计划，明确范围矩阵（F3/F4/F8/OCR 等本轮未实现）、架构、数据模型、API、分析管线、里程碑、三权分立与测试策略
- 对应 dialog.md 记录：[2026-11-29 15:19] 06-开发计划 v0.1 方案选型
- 回滚方法：首版无历史快照；如需废弃，需在 dialog.md 登记并按版本纪律处理，禁止 rm -rf

## v0.1（mvp M1 代码包 + 测试/验收）— 2026-11-29 16:17

- 变更文件：`mvp/`（package.json、server.js、src/*.js、public/*、sample/*、tests/*、README.md）、`tests/report.md`、`tests/acceptance.md`
- 变更原因：Dev 实现 M1 核心路线；Test 独立设计 39 个用例并由主会话代执行（39/39 PASS）；Accept 只读判定 M1 有条件 PASS、04-PRD 全量 FAIL；补登版本台账
- 对应 dialog.md 记录：[2026-11-29 15:19] 06-开发计划、[2026-11-29 15:55] Dev 实现与失败、[2026-11-29 16:10] Test 执行、[2026-11-29 16:17] Accept 验收
- 回滚方法：全部为新建首版，无历史快照；如需废弃，删除对应文件并在 dialog.md 登记（禁止 rm -rf）。`mvp/data/` 与 `mvp/node_modules/` 为运行时/依赖目录，不纳入成果版本
- 验收状态：M1 有条件 PASS；04-PRD 全量 FAIL；用户终裁前不得宣布完成

## v0.2（mvp 阻断项修复 + 测试资产）— 2026-11-29 16:42

- 变更文件：`mvp/src/evidence.js`、`gaps.js`、`auth.js`、`pdf.js`、`server.js`、`public/index.html`、`public/styles.css`、`public/app.js`、`README.md`、`package.json`；新增 `mvp/tests/regression.test.js`、`password.test.js`、`pdf.test.js`、`ui.test.js`、`tests/fixtures/sample-paper.pdf`；`tests/report.md` 升 v0.2
- 变更原因：关闭 Accept 第一轮阻断项——Q1 计数可复现（paperName 稳定排序）、真实 PDF 资源释放（loadingTask.destroy）、改密后全会话失效（POST /api/password）、浏览器 UI 冒烟（puppeteer-core + Edge）；Test 补 8 个用例并全量回归 47/47
- 上一版快照：`versions/evidence_v0.1_1129.js`、`gaps_v0.1_1129.js`、`auth_v0.1_1129.js`、`pdf_v0.1_1129.js`、`server_v0.1_1129.js`、`index_v0.1_1129.html`、`app_v0.1_1129.js`、`styles_v0.1_1129.css`、`README_v0.1_1129.md`、`package_v0.1_1129.json`、`report_v0.1_1129.md`
- 对应 dialog.md 记录：[2026-11-29 16:18] 用户选择修复阻断项、[16:36] Dev 修复 Q1/改密、[16:41] 新用例首轮（PDF FAIL）、[16:42] 全量 47/47
- 回滚方法：按文件从 versions/ 复制对应 v0.1 快照回 `mvp/` 原路径，并在 dialog.md 登记原因与目标版本；新增测试文件为 v0.1，无历史快照
- 备注：应用包内 `package.json` 的 `version` 仍为 `0.1.0`，文件级版本为 v0.2；`versions/styles_v0.2_1129.css` 为 Dev 操作产生的非引用副本，保留不删

## v0.3（tests/report.md）— 2026-11-29 16:47

- 变更文件：tests/report.md
- 变更原因：修正第二轮 Accept 指出的文档滞后——§8 交付三问仍写 v0.1；补「报告版本 v0.3」说明；测试结果 47/47 不变
- 上一版快照：versions/report_v0.2_1129.md
- 对应 dialog.md 记录：[2026-11-29 16:47] 47/47 全量复跑与第二轮 Accept
- 回滚方法：从 versions/ 复制 report_v0.2_1129.md 回 tests/report.md，并在 dialog.md 登记

## v0.2（tests/acceptance.md）— 2026-11-29 16:47

- 变更文件：tests/acceptance.md
- 变更原因：第二轮 Accept 只读复验：Q1 原计数缺陷关闭、PDF 路径基本关闭、浏览器 UI 冒烟关闭、运行时改密关闭；Test 独立性仍开放；M1 仍有条件 PASS，04-PRD 全量 FAIL；主会话代录
- 上一版快照：versions/acceptance_v0.1_1129.md
- 对应 dialog.md 记录：[2026-11-29 16:47] Accept 第二轮复验
- 回滚方法：从 versions/ 复制 acceptance_v0.1_1129.md 回 tests/acceptance.md，并在 dialog.md 登记

## v0.3（tests/acceptance.md）— 2026-11-29 16:48

- 变更文件：tests/acceptance.md
- 变更原因：用户终裁：接受 M1 有条件 PASS 的条件，进入受控试用；新增 §7「用户终裁」，明确试用边界、接受的范围/流程偏差与不进入 M2
- 上一版快照：versions/acceptance_v0.2_1129.md
- 对应 dialog.md 记录：[2026-11-29 16:48] 用户接受 M1 条件，进入受控试用
- 回滚方法：从 versions/ 复制 acceptance_v0.2_1129.md 回 tests/acceptance.md，并在 dialog.md 登记

## v0.2（06-开发计划.md）— 2026-11-29 16:48

- 变更文件：06-开发计划.md
- 变更原因：同步用户终裁后的状态：M1 有条件通过、受控试用中、04-PRD 全量未通过、不进入 M2；补充试用边界说明
- 上一版快照：versions/06-开发计划_v0.1_1129.md
- 对应 dialog.md 记录：[2026-11-29 16:48] 用户接受 M1 条件，进入受控试用
- 回滚方法：从 versions/ 复制 06-开发计划_v0.1_1129.md 回项目根并重命名为 06-开发计划.md，并在 dialog.md 登记

## v0.1（07-试用记录.md）— 2026-12-04 10:40

- 变更文件：07-试用记录.md（新建，首版）
- 变更原因：用户作为被试完成交互原型试用（角色：赶时间的研究生），由主会话主持快速访谈；主流程可走通性由 AI 浏览器代理截图 11 页佐证；访谈 9 问中 2 问作答，其余如实标「未表态」，未编造反馈；记录表 P-001～P-008 无被试报告问题
- 对应 dialog.md 记录：[2026-12-04 10:40] 试用执行与记录
- 回滚方法：首版无历史快照；如需废弃，删除对应文件并在 dialog.md 登记（禁止 rm -rf）

## v0.1（git 公网仓库）— 2026-12-05 15:00

- 变更文件：.gitignore（新建，首版）、index.html（新建，首版，GitHub Pages 跳转页）、GitHub 公开仓库 https://github.com/OneZ1998/litgap、GitHub Pages 在线演示（https://onez1998.github.io/litgap/）
- 变更原因：用户要求公网代码仓库链接（讲义 06-MVP 交付项）。经用户拍板：公开仓库 + 推送整个项目；git init 后排除 node_modules/、data/、*.log 及本地私密文件（.claude.json/.gitconfig/.npmrc/localData.json），首提交 67 文件（567ba49，作者 Oliver Yi <yijuntong1998@163.com>）；直连推送被重置，改走本地代理 127.0.0.1:7897 推送成功；06-MVP 提交说明已写入仓库链接；经用户确认启用 GitHub Pages：根目录 index.html 自动跳转 prototype.html，老师点根链接即可在线体验原型；本变更不取代 versions/ 快照纪律（文件级版本仍以快照为准）
- 对应 dialog.md 记录：[2026-12-05 15:00] git 公网仓库建立与推送；[2026-12-05 16:00] GitHub Pages 部署
- 回滚方法：git 仓库可删除重建；工作区文件未改动（仅新增 .gitignore、index.html 与 .git/）；Pages 可在仓库 Settings 中关闭

## v0.1（作业打包）— 2026-12-04 11:00

- 变更文件：E:\paper\学号-姓名-缺口挖掘助手\（打包目录，含 01/02/03、04-PRD（含所有版本）.md、05-原型/（prototype.html+截图11张+脚本+记录）、06-MVP/（README+测试报告+验收清单+提交说明+mvp源码）、过程证据/（dialog.md+CHANGELOG.md））
- 变更原因：用户要求按《AI缺口挖掘助手开发讲义》附录 A 作业结构打包提交材料；GitHub 公网链接经用户确认「源码打包+注明待补」；原型截图由 AI 浏览器代理自动截取（视口受限，紧凑桌面布局）；打包目录为副本，工作区源文件未改动
- 对应 dialog.md 记录：[2026-12-04 11:00] 作业打包
- 回滚方法：打包目录为一次性交付物副本，无版本纪律回滚要求；如需重建，从工作区源文件重新复制

