# Test 测试报告（LitGap M1）

> 由 Test 角色独立设计用例与断言；因 Test 子代理的 Bash 被环境拒绝，测试由主会话按 Test 给出的命令原样执行并回填实际输出。**未修改任何测试断言或实现代码。**
> 仅记录实际执行结果，不推测、不伪造。

- 报告版本：v0.3（v0.2 修正交付三问版本滞后；测试结果未变）
- 对应版本：`mvp` v0.2（部分文件修订；`package.json` 0.1.0）
- 需求基线：04-PRD v0.3；执行计划：06-开发计划 v0.1
- 测试时间：2026-11-29（第一轮 v0.1 + 第二轮复验）
- 测试设计：Test（独立子代理）
- 执行环境：主会话（Git Bash / Node 24.19.0 / Edge headless）
- 执行结论：**M1 测试套件 47/47 通过**（第一轮 39 + 新增 8）；这不等于 04-PRD 全量验收通过，最终由 Accept 判定、用户终裁。

---

## 0. 结论摘要

1. 已实际执行 47 个用例：第一轮 39（单元 16、API 20、E2E 2、性能 1）+ 第二轮 8（Q1 回归 1、改密 4、真实 PDF 1、浏览器 UI 2）；**PASS 47 / FAIL 0 / 未执行 0**。
2. 关键实测：6 篇 sample → 56 条 evidence 全部 `anchored`、`anchorFailedCount=0`、9 个缺口、16 个选题；两个全新项目相同输入 counts/缺口签名/选题序列完全一致；真实文本 PDF 可解析并产出证据/缺口/选题；改密后 A/B 旧会话均 401、旧口令 401、新口令 200；Edge 浏览器全链路通过。
3. M1 明确未实现/未验证项（F3/F4/F8/OCR/AC7 规范引用/LLM/F12/AC2/AC3/AC4 等）不得计为 PASS；详见 §6。
4. 第一轮观察项「同一样本跨项目计数波动」已在 v0.2 修复并由 REG-01 覆盖：稳定键排序后两项目 counts/gaps/topics 完全一致（9 gaps / 16 topics）。其余风险见 §5.2。

---

## 1. 测试环境

| 项目 | 实际值 | 采集方式 |
|---|---|---|
| OS | Windows 11 Home China 10.0.26300 | 会话环境 |
| Shell | Git Bash（win32） | 会话环境 |
| Node.js | v24.19.0 | `node --version` |
| npm | 11.17.0 | `npm --version` |
| 工作目录 | `C:\Users\Myqian\mvp` | `pwd` |
| 依赖 | `pdfjs-dist@6.5.438` 已安装 | `npm install` |
| LLM | 未配置（`LLM_*` 显式置空） | 命令环境变量 |
| sample | `paper-01.txt`～`paper-06.txt`（6 篇） | `ls sample` |
| 端口 | 单元/API 随机；E2E 3101；PERF 3102 | 测试脚本 |

---

## 2. 测试代码清单（Test 新建，未修改实现）

| 文件 | 内容 | 命令 |
|---|---|---|
| `mvp/tests/unit.test.js` | U-01～U-16：文本规范化/分页与偏移/句子切分/关键词与 Jaccard/锚点/线索/证据/类型/置信度/聚类/缺口/选题/导出辅助/PDF 后处理 | `node --test tests/unit.test.js` |
| `mvp/tests/api.test.js` | API-01～API-20：健康、401/200、锁定、Cookie/登出、CRUD、sample、analyze、gaps/topics、导出、上传校验、损坏 PDF、路径穿越、静态白名单、上限 | `node --test --test-concurrency=1 tests/api.test.js` |
| `mvp/tests/e2e.test.js` | E2E-01～02：独立子进程启动 + 全链路 | `E2E_PORT=3101 node --test --test-concurrency=1 tests/e2e.test.js` |
| `mvp/tests/perf.test.js` | PERF-01：6/20/50 篇耗时记录（不判 AC6） | `PERF_PORT=3102 node --test --test-concurrency=1 tests/perf.test.js` |

---

## 3. 执行命令（原样）

```bash
cd /c/Users/Myqian/mvp

LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
  node --test tests/unit.test.js

LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
  node --test --test-concurrency=1 tests/api.test.js

LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo E2E_PORT=3101 \
  node --test --test-concurrency=1 tests/e2e.test.js

LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo PERF_PORT=3102 \
  node --test --test-concurrency=1 tests/perf.test.js
```

日志：
- `C:\Users\Myqian\AppData\Local\Temp\claude\test-unit.log`
- `C:\Users\Myqian\AppData\Local\Temp\claude\test-api.log`
- `C:\Users\Myqian\AppData\Local\Temp\claude\test-e2e.log`
- `C:\Users\Myqian\AppData\Local\Temp\claude\test-perf.log`

---

## 4. 执行结果

### 4.1 单元测试（16/16 PASS）

| 用例 | 验证点 | 结果 |
|---|---|---|
| U-01 | 文本规范化 / 哈希 / 文件名与截断 | PASS |
| U-02 | 分页文本构建：字符偏移与页边界 | PASS |
| U-03 | 段落切分：偏移可回指原文 | PASS |
| U-04 | 句子切分：终止符、缩写、小数点、中文标点与偏移 | PASS |
| U-05 | 文献句子遍历：页码、段落索引与空输入 | PASS |
| U-06 | 关键词、Jaccard、top 关键词与偏移取页 | PASS |
| U-07 | 锚点校验：anchored 与 anchor_failed | PASS |
| U-08 | 证据线索识别：四类线索、优先级与中英文 | PASS |
| U-09 | 证据抽取：短标题跳过、偏移/原句/锚点/哈希 | PASS |
| U-10 | 缺口类型映射：limitation/future_work/contrast/practice | PASS |
| U-11 | 置信度规则：高/中/低与理由 | PASS |
| U-12 | 缺口聚类：相似关键词、阈值、异类分簇 | PASS |
| U-13 | 缺口生成：种子过滤、证据绑定、置信度 | PASS |
| U-14 | 选题生成：缺口关联、证据映射、事实/建议、数量上限 | PASS |
| U-15 | 导出辅助：耗时格式、安全文件名 | PASS |
| U-16 | PDF 文本后处理：标题、页眉页脚、行重组 | PASS |

统计：`tests 16 / pass 16 / fail 0 / duration_ms 205.0153`。

### 4.2 API / 集成测试（20/20 PASS）

| 用例 | 验证点 | 结果 |
|---|---|---|
| API-01 | 健康检查公开、版本/模式可见、不泄露 Key | PASS |
| API-02 | 未登录访问 11 个受保护 API 一律 401 | PASS |
| API-03 | 错误口令 401；正确口令 200；HttpOnly/SameSite Cookie | PASS |
| API-04 | 登录方法限制、非法 JSON、数组体、70KB body 413 | PASS |
| API-05 | 项目 CRUD、创建校验、重复删除 | PASS |
| API-06 | API 路径穿越与非法项目 ID 不泄露文件 | PASS |
| API-07 | 载入 6 篇 sample；数量/来源/pending；二次载入幂等 | PASS |
| API-08 | 空项目 analyze 422 NO_PAPERS，不破坏项目 | PASS |
| API-09 | sample 分析计数、锚点复核、缺口/选题不变量 | PASS |
| API-10 | gaps/topics 证据快照、选题 gapIds/evidenceIds/事实建议 | PASS |
| API-11 | 未分析 409；Markdown/JSON 与项目一致且不含全文 | PASS |
| API-12 | 重复分析新 run；新增上传标记 stale；旧结果保留 | PASS |
| API-13 | 上传 TXT/MD 后分析；证据抽取与锚点可回指 | PASS |
| API-14 | 类型/base64/空文件/伪 PDF/二进制/文件名穿越；重复上传不去重 | PASS |
| API-15 | 损坏 PDF 与非法 UTF-8：明确失败、失败隔离、其余继续 | PASS |
| API-16 | 静态白名单、安全响应头、数据文件直链 404、静态路径穿越 404 | PASS |
| API-17 | 请求体上限、单文件 30MB、单项目 100 篇 | PASS |
| API-18 | 连续错误口令 → 429 LOGIN_LOCKED；已有会话仍有效 | PASS |
| API-19 | 登出后旧 Cookie 401；其他会话不受影响 | PASS |
| API-20 | 已登录下 404/405 路由行为 | PASS |

实测标记：`# RESULT sample evidence=56 anchored=56 gaps=9 topics=16 runDurationMs=15`。
统计：`tests 20 / pass 20 / fail 0 / duration_ms 2397.7331`。

### 4.3 E2E（2/2 PASS）

| 用例 | 验证点 | 结果 |
|---|---|---|
| E2E-01 | 独立进程启动、健康检查、静态首页、deterministic 模式 | PASS |
| E2E-02 | 登录→建项目→sample→analyze→gaps→topics→export.md/json→删除；独立锚点复核 | PASS |

实测标记：`# PERF e2e papers=6 analyzeWallMs=27 runDurationMs=15 evidence=56 gaps=10 topics=17`。
统计：`tests 2 / pass 2 / fail 0 / duration_ms 5715.7269`。

### 4.4 性能记录（1/1 PASS，仅记录不判 AC6）

| papers | uploadWallMs | analyzeWallMs | runDurationMs | evidence | gaps | topics |
|---:|---:|---:|---:|---:|---:|---:|
| 6 | 30 | 52 | 38 | 56 | 8 | 15 |
| 20 | 46 | 47 | 23 | 186 | 8 | 16 |
| 50 | 97 | 72 | 42 | 466 | 8 | 16 |

统计：`tests 1 / pass 1 / fail 0 / duration_ms 5989.2843`。
说明：这是重复 TXT 的记录，不是 50 篇真实 PDF×3 次参考机冷缓存中位数，不构成 AC6 结论。

### 4.5 第二轮新增用例（8/8 PASS）

| 用例 | 验证点 | 实际结果 | 结果 |
|---|---|---|---|
| REG-01 | 同进程两个全新项目、同 6 篇 sample：counts/gaps/topics 完全一致；evidence.paperName 落盘 | 两项目均 6 篇/56 evidence/56 anchored/9 gaps/16 topics；缺口签名与选题标题序列一致 | PASS |
| PW-01 | 未登录改密 401；登录后 GET 405；A/B 两个会话可访问 | 401 / 405 / A/B 200 | PASS |
| PW-02 | 错误当前口令 401，A/B 会话保持 | 401；A/B 200 | PASS |
| PW-03 | 新口令 3 字符 400，A/B 会话保持 | 400；A/B 200 | PASS |
| PW-04 | 正确改密 200 + 清除 Cookie；A/B 401；旧口令 401；新口令 200 | 全部符合 | PASS |
| PDF-01 | 真实 fixture `sample-paper.pdf` 上传→解析→证据→缺口→选题 | 首跑 FAIL（`pdf.destroy is not a function`），Dev 修复 `src/pdf.js` 后复跑 PASS：parsed、pageCount≥1、anchored 证据、≥1 gap、≥1 topic 含 evidenceIds | PASS（修复后） |
| UI-01 | Edge headless：登录→建项目→示例→分析→缺口→证据→选题→导出 | 全链路可见文本与交互通过 | PASS |
| UI-02 | 设置→访问与口令：`#currentPassword`/`#newPassword`/改密按钮存在 | 全部存在 | PASS |

统计：`tests 8 / pass 8 / fail 0`（单元/API/E2E/perf 另计 39，合计 47）。

---

## 5. 观察项与风险（非测试失败）

### 5.1 同一样本跨项目计数波动（v0.2 已修复）

- 第一轮现象：API-09 9 gaps/16 topics、E2E-02 10/17、PERF-01 8/15；根因是 `src/gaps.js` 以随机 `paperId` 排序种子。
- v0.2 修复：`evidence` 增加 `paperName`；种子排序改为 `paperName/page/start/end/quote` 稳定键。
- 复验：REG-01 两个全新项目同 6 篇 sample → counts 全等、缺口签名全等、选题标题序列全等（均 9 gaps/16 topics）。
- 结论：该风险已关闭；若后续改动排序逻辑，REG-01 必须保留。

### 5.2 其他静态观察

| 项 | 观察 | 影响 |
|---|---|---|
| 改口令会话 | v0.2 已实现运行时改密：`POST /api/password` 成功后清空全部会话并使旧 Cookie 失效；重启后以 `MVP_PASSWORD` 为准 | AC8/E18 的运行时会话失效已满足；无持久 AuditLog |
| 登录审计 | 有 5 次/5 分钟内存锁定，无持久 AuditLog | NFR-10 部分实现 |
| 上传上限 | M1 单文件 30MB，PRD BL-01 为 50MB | 与 PRD 差异 |
| 去重 | M1 明确不去重 | E8/AC-F1 未满足 |
| 锚点语义 | `paper.text.slice(start,end) === quote` 只保证与解析文本一致，不保证版式原文 | AC1 的真实语料核查仍未测 |
| 静态资源 | 仅白名单 4 个静态文件；数据 JSON/上传目录不经 HTTP 暴露 | 已测 |
| LLM | 未配置、未验证 | LLM 路径无结论 |

---

## 6. 未实现 / 未测项（不得计 PASS）

| 项 | 状态 | 原因 |
|---|---|---|
| F3 引文扩展 / AC-F3 | 未实现 | M1 范围外 |
| F4 文献地图 / AC-F4 | 未实现 | M1 范围外 |
| F8 查新 / AC4 | 未实现 | M1 范围外 |
| OCR | 未实现 | 无 OCR；扫描件报 NO_TEXT_PDF |
| AC7 GB/T/APA/BibTeX/Word | 未实现 | 仅 Markdown/JSON |
| F12 追问 | 未实现 | P1 |
| AC2 缺口合理率 | 未测 | 需用户真实主题与 5 级评分 |
| AC3 选题可用性 | 未测 | 需用户评分 |
| AC-RP 审阅包 | 未测/部分未实现 | 需导师或独立同行 |
| AC-DATA 备份恢复 | 未实现 | M1 无自动备份 |
| NFR-02/04/06/07/08/09/10 | 部分/未测 | 见 04-PRD 与 06 范围矩阵 |
| E4/E5/E7/E12/E13/E14/E15/E16/E17/E19/E20 等 | 多数未适用 | 涉及外部 API、成本、备份、并发、LLM、索引等 |

---

## 7. 证据与结论

- 所有命令均实际执行，日志见 §3；未修改实现代码、测试断言或验收标准。
- **M1 测试套件结论：47/47 PASS**（第一轮 39 + 新增 8；PDF-01 首跑失败后由 Dev 修复并复跑通过），可提交 Accept 复验；但 Accept 必须按 04-PRD 与 06 范围矩阵逐条判定，M1 未实现项不得放行。
- 观察项 §5.1（跨项目计数波动）建议 Accept 作为「需修复/需说明」项处理，而不是由 Test 擅自判 FAIL 或由 Dev 擅自解释。

## 8. 交付三问（本报告）

- 当前版本：Test 报告 v0.3；被测试实现 `mvp` v0.2（部分文件修订；`package.json` 0.1.0）。
- 上一版快照：`versions/report_v0.2_1129.md`（v0.2）；更早 `versions/report_v0.1_1129.md`。
- 如何回滚：复制对应快照回 `tests/report.md`；实现回滚按 `versions/` 与 `CHANGELOG.md` 执行。

## 9. 第二轮复验记录（v0.2，2026-11-29）

- 新增 8 个用例：REG-01、PW-01～04、PDF-01、UI-01～02；均按 Test 设计断言，主会话原样执行。
- PDF-01 首跑失败 `pdf.destroy is not a function`；Dev 修复 `src/pdf.js`（v0.2，快照 `versions/pdf_v0.1_1129.js`）后复跑通过。
- 全量 8 个文件：unit 16、api 20、regression 1、password 4、pdf 1、e2e 2、perf 1、ui 2，合计 **47/47 PASS**。
- 关键实测：两项目同输入 9 gaps/16 topics 完全一致；改密后 A/B 401、旧口令 401、新口令 200；真实 PDF parsed + anchored 证据 + 缺口 + 选题；Edge UI 全链路通过。
- 仍未覆盖：AC2/AC3 的用户真实语料评分、AC6 的 50 篇真实 PDF×3 中位数、LLM 路径、F3/F4/F8/OCR/规范引用/审阅包/备份/审计等（见 §6）。
