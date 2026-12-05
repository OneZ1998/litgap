# LitGap M1 · 文献缺口与选题工作台

面向研究生的本机 Web 应用：上传文本型文献，抽取可定位证据，聚类研究缺口，生成带证据映射的选题建议，并导出 Markdown/JSON。

本目录只实现 **M1 核心路线**：输入文献 → 解析与证据 → 缺口 → 选题 → 导出。它是可真实运行的原型/自用 MVP，不是 04-PRD 全量 P0，也不是演示数据的静态页面。

- 当前文件修订：v0.2（Dev 修复轮：可复现种子排序、运行中改密后全部会话失效、PDF 资源释放修复）；应用包版本仍为 `0.1.0`
- 上一版快照：项目根 `versions/` 下对应的 `*_v0.1_1129.*`
- 运行时：Node.js 24
- 唯一运行依赖：`pdfjs-dist@6.5.438`
- 无构建步骤、无 Express、无数据库、无外部 CDN

## 1. 安装与启动

在 `C:\Users\Myqian\mvp` 目录执行：

```powershell
npm install
npm start
```

默认地址：`http://127.0.0.1:3000`

开发/演示口令默认是：

```text
demo
```

启动后浏览器打开上述地址，输入口令进入。也可用环境变量覆盖端口和绑定地址：

```powershell
$env:PORT="3000"
$env:HOST="127.0.0.1"
npm start
```

不要默认把服务暴露到公网。M1 只使用 HTTP 和内存会话，适合本机或可信局域网。

## 2. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MVP_PASSWORD` | `demo` | 启动口令。默认 `demo`；环境变量变更需重启生效。运行中可在“设置 → 访问与口令”改密，成功后立即清空全部会话，但仅保存在内存，重启后恢复为环境变量口令 |
| `PORT` | `3000` | HTTP 端口 |
| `HOST` | `127.0.0.1` | 绑定地址；局域网访问需显式改为 `0.0.0.0` 并自行评估风险 |
| `LLM_BASE_URL` | 未设置 | OpenAI-compatible API 基础地址，例如 `https://api.example.com/v1` |
| `LLM_API_KEY` | 未设置 | API Key；只放在服务端请求头中，不写入前端/日志/导出 |
| `LLM_MODEL` | 未设置 | 模型名 |
| `LLM_TIMEOUT_MS` | `60000` | LLM 请求超时毫秒数 |

修改口令示例（PowerShell）：

```powershell
$env:MVP_PASSWORD="请换成你自己的口令"
npm start
```

修改口令示例（cmd）：

```bat
set MVP_PASSWORD=请换成你自己的口令
npm start
```

修改口令示例（Git Bash）：

```bash
MVP_PASSWORD='请换成你自己的口令' npm start
```

### 运行中修改访问口令（全部会话立即失效）

登录后点击顶栏 **设置 → 访问与口令**，填写：

- 当前口令
- 新口令（至少 4 个字符）

提交成功后：

- 服务端立即清空内存中的全部会话，包括当前浏览器会话；页面回到登录页，需要使用新口令重新登录。
- 响应会清除 `litgap_session` Cookie。
- 运行时修改只保存在服务进程内存，**不写入文件**；重启服务后以 `MVP_PASSWORD` 环境变量为准。

API：`POST /api/password`，请求体 `{ "currentPassword": "...", "newPassword": "..." }`。当前口令错误返回 401 `INVALID_PASSWORD`；新口令不足 4 个字符返回 400 `NEW_PASSWORD_TOO_SHORT`；成功返回 `{ "ok": true }` 并清除 Cookie。

### 可选 LLM

`LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` 三者同时配置后，服务会尝试调用 `${LLM_BASE_URL}/chat/completions`。接口需兼容 OpenAI Chat Completions，并支持 `response_format: { "type": "json_object" }`。

- 没有配置：`/api/health` 返回 `mode: "deterministic"`，分析完全不发起外部网络请求。
- 配置后：LLM 只润色缺口标题/描述与选题字段；证据 ID、锚点、缺口类型、置信度和证据映射保持确定性结果不变。
- LLM 返回非 JSON、字段缺失、超时或 HTTP 错误：回退确定性结果，并在运行记录中显示回退原因。
- **本轮 LLM 路径未做真实 Key 验证**。不要把 README 或界面中的“已配置”理解为“已验证模型质量”。

## 3. 演示路径

1. 打开 `http://127.0.0.1:3000`，输入口令 `demo`。
2. 新建项目，例如“AI 辅助文献综述的引用核查”，主题可留空。
3. 在“导入文献”点击 **载入 6 篇示例文献**。示例是 `sample/paper-01.txt` 至 `paper-06.txt` 的合成英文文献，只作为输入文本，不是预置分析结果。
4. 点击“继续：解析与证据”，再点击 **开始解析与分析**。
5. 查看解析状态、证据原句、页码和字符区间。每条证据都通过 `paper.text.slice(start, end) === quote` 校验。
6. 进入“研究缺口”，点击任意缺口的 **查看证据**，打开原文证据抽屉。
7. 进入“选题建议”，查看题目、RQ、创新点、研究设计、可行性和证据映射。所有题目类字段标注为“研究建议”，引句与关键文献标注为“文献事实”。
8. 进入“导出”，下载 Markdown 报告或 JSON 结果。下载内容来自当前服务端项目状态。

也可以上传自己的文本型 PDF、TXT 或 MD：

- 单文件 ≤ 30MB
- 单项目 ≤ 100 篇
- PDF 由 `pdfjs-dist` 逐页取文本；TXT/MD 作为单页文本
- 不做 OCR；扫描件/纯图片 PDF、加密或损坏 PDF 会明确报错
- 重复文件名不做去重；M1 不导入 DOI/arXiv ID

## 4. 处理规则

### 证据

1. 清洗并分页文本。
2. 按句切分，保留页码、段落、全局字符区间和原句。
3. 线索识别：
   - `limitation`：limitation/limited/lack/did not/only 等
   - `future_work`：future work/research/studies、further work、未来工作等
   - `contrast`：however/in contrast/conflict/inconsistency 等
   - `claim`：we show/find/demonstrate、results indicate/suggest 等
4. 锚点状态：
   - `anchored`：`paper.text.slice(start, end) === quote`
   - `anchor_failed`：校验失败，隔离，不进入缺口，不计入置信度

### 缺口

- 种子只取 anchored 的 limitation / future_work / contrast 证据。
- 类型映射：`limitation → method`、`future_work → knowledge`、`contrast → evidence`；原文含 deployment / real-world / field / longitudinal / clinical / workflow / verification cost 等实践线索时归为 `practice`。
- 同一类型内按关键词 Jaccard 相似度（阈值 0.18）贪心聚类。
- 每个缺口至少 1 条 anchored 证据，否则不出卡。
- 置信度：
  - 高：≥2 篇文献且 ≥2 条 anchored 证据
  - 中：1 篇文献但 ≥2 条 anchored 证据
  - 低：其余
- 置信度理由会引用证据 ID；缺口是规则推断的待核查线索，不是自动成立的文献结论。

### 选题

- 每个缺口生成 1 个主建议；高置信度缺口额外生成 1 个验证型建议，最多 2 个/缺口。
- 字段包括 `title`、`rq`、`innovation`、`design`、`feasibility`、`keyRefs`、`gapIds`、`evidenceIds`、`factVsSuggestion`。
- `factVsSuggestion` 明确区分文献事实（原文证据）与研究建议（题目、RQ、设计等）。
- 没有 anchored 证据支持的缺口不会生成选题。

## 5. API 摘要

所有 `/api/*`（除 `/api/login`、`/api/health`）都需要会话 Cookie，未授权返回 401。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/login` | `{ "password": "..." }` 换取 HttpOnly 会话 Cookie |
| POST | `/api/logout` | 清除当前会话 |
| POST | `/api/password` | 修改访问口令；清除全部会话与 Cookie |
| GET | `/api/health` | 模式、版本、是否配置 LLM（不返回 Key） |
| GET | `/api/projects` | 项目摘要列表 |
| POST | `/api/projects` | `{ name, topic }` 新建 |
| GET | `/api/projects/:id` | 项目详情（不含文献全文，仅摘要/证据/缺口/选题） |
| DELETE | `/api/projects/:id` | 删除项目及上传原文件 |
| POST | `/api/projects/:id/files` | JSON base64 上传；`{ name, data }` 或 `{ files: [...] }` |
| POST | `/api/projects/:id/sample` | 载入 `sample/` 文本 |
| POST | `/api/projects/:id/analyze` | 同步解析、证据、缺口、选题 |
| GET | `/api/projects/:id/gaps` | 缺口列表（含证据快照） |
| GET | `/api/projects/:id/topics` | 选题列表（含证据快照） |
| GET | `/api/projects/:id/export.md` | Markdown 报告下载 |
| GET | `/api/projects/:id/export.json` | JSON 结果下载 |

示例登录和流程（curl，需自行保存 Cookie）：

```bash
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"password":"demo"}' http://127.0.0.1:3000/api/login

curl -b cookies.txt http://127.0.0.1:3000/api/health

curl -b cookies.txt -H "Content-Type: application/json" \
  -d '{"name":"演示项目","topic":"citation verification"}' \
  http://127.0.0.1:3000/api/projects
```

## 6. 数据存储与隐私

- 项目 JSON：`data/projects/<project-id>.json`
- 上传原文件：`data/uploads/<project-id>/`
- `data/` 为运行目录，首次启动自动创建。
- 项目 JSON 包含解析后的文献全文、证据、缺口、选题与运行记录；接口响应和导出不返回文献全文。
- 所有分析默认在本机完成。配置 LLM 后，只把缺口/选题文本与有限条 evidence 引句片段发送给配置的第三方接口，不发送原始文件全文；调用前仍请自行确认未发表文稿和供应商条款。
- 删除项目会删除项目 JSON 和该项目上传原文件，无法恢复；M1 无自动备份。

## 7. 已知限制（必须阅读）

- **无 OCR**：扫描件、纯图片 PDF、无文本层 PDF 会报 `NO_TEXT_PDF`，不自动识别。
- **未实现完整 P0**：无引文扩展、文献地图、查新、对话追问、账号体系；无 GB/T 7714、APA、BibTeX、Word/PDF 规范引用导出，只有 Markdown/JSON。
- **LLM 未验证**：没有 API Key 时只使用确定性规则；真实 LLM 质量、限流、拒答与成本未验证。
- **质量未验证**：缺口合理率、选题可用性、证据核查通过率需要真实主题语料和人工评分；M1 不承诺达到 AC1–AC4 指标。
- **JSON 同步存储**：没有后台队列；分析期间页面同步等待。文献很多或 PDF 很大时耗时明显；项目 JSON 会随文献全文变大。
- **会话在内存中**：服务重启后所有登录会话失效；改密会立即清空全部会话；没有账号、权限分层或多用户隔离，单口令下项目彼此可见可改。
- **口令不持久化**：运行中改密只保存在内存，重启后以 `MVP_PASSWORD` 为准；无 DPAPI 或持久口令配置。
- **仅 HTTP/localhost**：Cookie 未设置 Secure；不适合直接暴露公网。
- **PDF 文本质量**：双栏、公式、表格、页眉页脚清洗可能产生错序或缺词；锚点校验保证引句与解析文本一致，但不保证解析文本等于版式原文。
- **无去重**：同一文件重复上传会生成重复文献；DOI/arXiv 直接导入未实现。
- **示例语料为合成输入**：`sample/` 六篇英文文献用于演示真实管线，不是真实出版物，也不是预先写入的结果。

## 8. 版本与回滚

- 当前文件修订：v0.2（修复可复现性、运行中改密与 PDF 资源释放）；应用包版本仍为 `0.1.0`。
- 上一版快照（项目根 `versions/`）：
  - `evidence_v0.1_1129.js`、`gaps_v0.1_1129.js`、`auth_v0.1_1129.js`
  - `server_v0.1_1129.js`、`pdf_v0.1_1129.js`、`index_v0.1_1129.html`、`app_v0.1_1129.js`
  - `README_v0.1_1129.md`、`styles_v0.1_1129.css`
- 回滚：把目标文件对应的 `_v0.1_1129` 快照复制回 `mvp/` 原路径并恢复原文件名，然后按项目根 `CLAUDE.md` 在 `dialog.md` 登记原因与目标版本；不要删除历史快照。
- 本轮修改文件的版本台账由主会话同步到根 `CHANGELOG.md`。

## 9. 目录

```text
mvp/
  package.json
  server.js
  src/
    config.js
    store.js
    auth.js
    pdf.js
    text.js
    evidence.js
    gaps.js
    topics.js
    analyze.js
    llm.js
    export.js
  public/
    index.html
    styles.css
    app.js
  sample/
    paper-01.txt ... paper-06.txt
  data/                # 首次启动自动创建
  README.md
```
