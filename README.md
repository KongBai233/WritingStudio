# Hermes Writing Studio

面向中文文章与长篇小说创作的本地 Web 工作台（零运行时 npm 依赖），集成 OpenAI 兼容大模型 API、Hermes/OpenClaw 写作技能、七阶段小说创作与可信质量闭环，以及按项目隔离的 Obsidian Vault 自动同步。

## 环境要求与启动

- **Node.js**：`>= 23.0.0`（主服务使用原生 ESM 与内置 `node:http` / `node:test`，无需 `npm install`）
- **Python**（可选，用于 `webnovel-writer` 桥接与 Python 测试）：`>= 3.10`。Windows 上使用 Python 桥接功能或运行完整 Python 测试前，先在本目录执行 `./setup-python.ps1` 安装锁定依赖。

### Windows

```bat
writing-studio.cmd start
```

或直接运行：

```bat
npm start
```

常用运维命令：

```bat
writing-studio.cmd status
writing-studio.cmd restart
writing-studio.cmd stop
writing-studio.cmd logs
```

### Linux / WSL

```bash
./writing-studio start
```

启动后访问：<http://127.0.0.1:8664>（支持通过 `.env` 或环境变量 `WRITING_STUDIO_HOST`、`WRITING_STUDIO_PORT` 覆盖监听地址与端口）。

---

## 核心功能

### 1. 多工作区创作台
- **单篇创作**：支持从零创作、润色改写、评审诊断、只评分、扩写续写、大纲策划，自动发现 `~/.hermes/skills` 中的文章、公众号、小红书、SEO、Newsletter、小说、去 AI 味、深度研究等技能，并提供多维自动评分与历史任务继续优化。
- **项目记忆与知识图谱**：支持本地小说项目导入、归属识别与隔离，集成 `webnovel-writer/` 预检、上下文提取、知识查询、章节审查，以及 Obsidian 人物关系页与全书总览导出。
- **交互粒子背景**：星尘背景随鼠标扰动、空白处按住散开/松开聚拢，顶部开关可暂停；尊重系统“减少动态效果”偏好，后台标签自动暂停且不拦截点击与编辑。

### 2. 七阶段长篇小说引擎
默认七阶段流水线按顺序执行：**立项（`init`）→ 架构（`architecture`）→ 章纲（`outline`）→ 写章（`draft`）→ 审查（`review`）→ 返修（`revision`）→ 沉淀（`settle`）**。
- 校验真实技能已安装后，从 `novel-skill-adapters/` 加载裁剪后的 API-safe 规则进入提示词，完整技能中的 Agent、脚本与文件操作指令不会进入纯文本模型调用。
- 支持单章与连载自动编排、断点恢复、跨项目归属隔离、保存失败保留产物与重试。
- 支持在当前小说项目的 `设定/文风.md` 配置文风规则、在 `设定/样章锚点.md` 放入认可样例，由引擎在写作、续写、审查与返修中自动校准。

### 3. 可信质量验证与盲读闭环
- **语义复审 + 独立读者盲读**：每轮返修复审和手动重新复审会并发调用语义终审与独立读者盲读（盲读仅传入当前正文和固定阅读标准，不传章纲、旧稿、记忆或评分）。盲读问题使用 `B` 编号进入统一问题账本；所有引文必须能在正文中逐字定位，无法定位或格式无效时按 fail-closed 标记待复审，不自动覆盖正文。
- **关联引文与局部场景返修**：支持前后对照的关联引文（`relatedEvidence`）定位重复描写、重复动作与人物表达问题。第二轮定向返修对可唯一定位的局部问题建立场景片段窗口并由程序精确拼接，片段外正文保持不变；篇幅不合格或全章问题则回退整章返修，并受篇幅退步保护。
- **连贯叙事节奏判定（`measurementVersion: 5`）**：分开统计对白、叙述与显式韵文，联合段落结构与句长进行判定，同时保留微短句占比与连续短段独立上限，并在质量面板展示参与拦截比例、原始比例及问题原文行号。历史报告保留原有统计，不自动重算。
- **逐场场景验收**：新执行的章纲输出按顺序编号的场景计划（目标、动机、阻力、选择、结果），终审逐场核对正文证据与实际变化；缺场或验收无效时仍允许保存正文，但暂停进入沉淀与下一章。
- **诚实状态标注**：质量面板使用“自动检查通过”并明确列出剩余建议数，不把模型门槛等同于人工审稿认可。

### 4. 状态账本、上下文清单与历史记忆检索
- **状态变化账本**：分开记录世界状态与角色知情边界，展示记录/发生/获知章节、逐字引文出处与替代关系，详见 [状态账本说明](docs/novel-state-ledger.md) 与 [角色知情状态说明](docs/character-knowledge-state.md)。
- **本章上下文清单**：写章、审查和返修自动记录实际载入的目标、前置产物、人物知情边界与文风来源，可在阶段产物下展开查看，不新增模型调用，详见 [上下文清单说明](docs/novel-chapter-context.md)。
- **项目本地相关记忆检索**：按当前章纲和需求在 `.writing-studio/memory` 的历史沉淀中做本地词面检索（上限 500 份 / 8 MiB，单份 128 KiB，最多注入 6 段 × 700 字符），严格排除未知、当前与未来章节，不新增模型调用。

### 5. Obsidian Vault 自动同步（按项目隔离）
- **设置页可视化配置**：在「设置 → Obsidian Vault 自动同步」中可配置 Vault 路径（支持原生“选文件夹”，留空时回退环境变量 `WRITING_STUDIO_OBSIDIAN_VAULT`）、启用开关、即时状态探测与一键“初始化 Vault”（自动创建 `.obsidian/` 与 `WritingStudio/`）。
- **多项目目录隔离**：保存章节、评分、阶段沉淀或点击连载区「同步到 Obsidian」时，带项目上下文的内容自动写入 `<Vault>/WritingStudio/<项目名>/{正文,沉淀,设定,评审}`，不同小说项目互不覆盖；无项目上下文的独立文章写入 `<Vault>/WritingStudio/{正文,沉淀,设定,评审}`。
- **安全与可靠写入**：自动对 YAML frontmatter 特殊字符与保留字做规范转义，校验 Vault 与源项目路径及符号链接边界，采用临时文件原子写入，并保留前端同步状态徽章与最近 50 条同步历史。

### 6. 大模型池与流式传输
- 模型调用仅走 OpenAI 兼容 API，支持多组配置管理、主/备 API 自动故障转移、`/models` 自动发现、连接测试与完整性校验的 SSE 流式接收，详见 [小说接口与传输说明](docs/novel-api-transport.md)。
- 配置与 API Key 仅保存于本机 `~/.hermes/writing-studio/config.json`（严格限制为当前用户与系统访问权限）。

---

## 目录结构

| 路径 | 说明 |
|---|---|
| `server.mjs` / `server-security.mjs` | 本地 HTTP 服务、路由、Origin/Host 与路径安全边界 |
| `lib.mjs` / `project-ownership.mjs` / `history-store.mjs` / `writing-scoring.mjs` | 核心写作工具库、项目路径归属与安全校验、历史任务存储、篇幅/续写/评分纯函数 |
| `llm-client.mjs` / `openai-stream.mjs` | 模型配置池、主备轮询、OpenAI 兼容流式客户端与 Hermes CLI 兜底 |
| `novel-pipeline.mjs` / `novel-pipeline-runner.mjs` / `novel-pipeline-jobs.mjs` | 七阶段小说流水线、自动编排与持久化任务控制 |
| `novel-quality-verification.mjs` / `novel-prose-quality.mjs` / `novel-scene-acceptance.mjs` | 语义复审、独立读者盲读、局部场景返修、节奏检测与逐场验收 |
| `novel-character-state.mjs` / `novel-chapter-context.mjs` / `novel-memory-retrieval.mjs` | 角色知情与世界状态账本、本章上下文清单、本地记忆检索 |
| `novel-skill-adapters.mjs` / `novel-skill-adapters/` | 13 份 API-safe 写作、审查、返修与沉淀技能规则适配器 |
| `obsidian-sync.mjs` | Obsidian Vault 项目隔离同步、YAML 转义与原子写入模块 |
| `novel-writing-benchmark.mjs` / `novel-sequential-check.mjs` / `scripts/` / `evals/` | 样章匿名 A/B 基准测试与隔离连续三章诊断工具 |
| `public/` | 原生 HTML/CSS/ESM 前端工作台（无前端构建步骤） |
| `webnovel-writer/` | 内嵌长篇网文插件、Python 脚本与 React + Vite 可视化看板 |
| `test/` | Node 自动化测试套件（106 个测试文件） |
| `docs/` / `openspec/` | 设计说明、验证边界文档与 OpenSpec 规格 |

---

## 测试与评测

```bat
:: 运行全量 Node 回归测试
npm test

:: 查看样章对照基准计划（不调用模型；显式 --live 才调用当前配置模型）
npm run benchmark:novel -- --dry-run

:: 查看连续性回归基准计划
node scripts/novel-writing-benchmark.mjs --dry-run --suite continuity

:: 查看隔离连续三章验证计划
node scripts/novel-sequential-check.mjs --dry-run
```

---

## 相关文档

- [状态变化账本说明](docs/novel-state-ledger.md)
- [角色知情边界说明](docs/character-knowledge-state.md)
- [本章上下文清单说明](docs/novel-chapter-context.md)
- [去重与人物表达复审说明](docs/novel-editorial-evidence.md)
- [样章基准测试说明](docs/novel-writing-benchmark.md)
- [连续章节验证说明](docs/novel-sequential-check.md)
- [小说接口与传输说明](docs/novel-api-transport.md)
- [人工盲读验收标准](docs/novel-human-acceptance.md)
