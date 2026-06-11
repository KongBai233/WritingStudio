# WebCuddy Writing

本地运行的网文写作工作台 V1。目标是跑通一条可控的创作闭环：

设定 -> 参考学习 -> 章节规划 -> 大模型起草 -> 多 agent 审稿 -> 修订回归 -> Obsidian 兼容记忆沉淀。

## 运行

```bash
npm install
npm run dev
```

默认地址：

```text
http://localhost:3000
```

## 模型 API

平台支持 OpenAI 兼容接口。真实 API key 不在页面里输入，只放在 `.env.local`：

```text
WRITING_VAULT_ROOT=./vault
OPENAI_API_KEY=sk-...
```

页面中的“模型 API”区域填写：

- `baseUrl`：例如 `https://api.openai.com/v1`
- `model`：例如 `gpt-4.1`
- `apiKeyRef`：例如 `OPENAI_API_KEY`

勾选“画像、起草、审稿、修订使用 OpenAI 兼容接口”后，参考画像、章节起草、多 agent 审稿增强和修订回归都会使用该 provider。未勾选时，平台使用本地 fallback，方便无 key 时跑通流程。

模型调用日志写入每本书的 `Model Calls.jsonl`，只记录操作、耗时和脱敏 provider，不写入 API key 或生成正文。

模型 API 面板提供“测试连接”，会用当前 provider 发起一次短请求，只返回脱敏状态和耗时，不写入 Obsidian。

## Obsidian 仓库

默认写入 `./vault`，可通过 `WRITING_VAULT_ROOT` 指定其他目录。目录结构：

```text
vault/
  Common/
    Writing Principles.md
    Anti AI Checklist.md
    Common Mistakes.md
    Lessons.jsonl
    Skill Versions.md
  Novels/
    <novel-slug>/
      project.json
      Canon/
      References/
      Chapters/
      Reviews/
      Retrospectives/
```

`vault/` 已加入 `.gitignore`，避免把创作内容误提交。

工作台的“记忆仓库”会读取 Common 与当前作品分区，集中显示共同错误、题材经验、作品技能记忆、参考画像、正典事实和最近模型调用。审稿被 BLOCKED 时，必修问题会写入该书 `Skill Memory.md`，后续起草会把这些失败模式带入提示词。

完本复盘会同时写入 Markdown 和 `Common/Lessons.jsonl`。JSONL 记录保留 `scope`、`genre`、`novelSlug`、`title`、`lesson`、`createdAt`，后续章节规划和起草会读取最新结构化经验。

## API 端点

- `GET /api/novels`：读取作品列表。
- `POST /api/novels`：创建作品并初始化 Obsidian 分区。
- `POST /api/references/import`：导入本地文件或合法 URL 摘要。
- `POST /api/references/search`：搜索合法参考候选。
- `POST /api/references/:id/profile`：生成参考结构画像，可选 provider。
- `POST /api/chapters/plan`：生成章节规格，读取正典、记忆和参考画像。
- `POST /api/chapters/confirm-plan`：确认人工审阅后的章节规格，确认后才允许起草。
- `POST /api/chapters/draft`：按确认规划起草正文，可选 provider。
- `POST /api/chapters/:id/review`：多 agent 审稿，可选 provider 增强。
- `POST /api/chapters/:id/revise`：按上一轮审稿修订并回归评分。
- `POST /api/chapters/:id/accept`：审稿通过后推进章节。
- `POST /api/novels/:id/canon/facts`：写入正典事实和禁写项。
- `GET /api/novels/:id/memory`：读取工作台记忆快照。
- `POST /api/novels/:id/complete`：标记完本。
- `POST /api/novels/:id/retrospective`：写入完本复盘和结构化经验。
- `POST /api/model/test`：测试 OpenAI 兼容 provider，返回脱敏连接状态。
- `GET|POST /api/skills`：读取或同步内置写作技能库。

## 当前 V1 边界

- 单用户本地应用，不做账号系统。
- 支持本地参考文件导入和合法来源记录，不自动下载来源不明小说全文。
- 参考学习生成风格/结构画像，不复刻原文情节；若参考中出现专名或标志性短语，会写入 copy guard，审稿时阻止正文复用。
- 每章默认通过人审关卡推进：规划、起草、审稿、修订、复盘。
- 启用模型时，审稿会增加一个模型编辑 agent；本地 canon、copy guard、反 AI 味硬闸仍然保留。
- 修订会读取上一轮审稿必修项；启用模型时由 provider 重写正文，再做回归评分。
- `novel-to-audiobook`、封面生成、发布平台对接属于后续能力。

## 验证

```bash
npm run test
npm run verify:workflow
npm run lint
npm run build
npm audit --audit-level=moderate
```
