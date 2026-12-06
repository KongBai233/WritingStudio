<div align="center">

# Hermes Writing Studio

**面向长篇小说与中文深度写作的本地工程化创作工作台**

*七阶段受控流水线 · 证据绑定双审闭环 · 状态账本与跨章记忆 · Obsidian 项目隔离同步*

![Release](https://img.shields.io/badge/Release-v1.0.3-ff7675?style=flat-square&logo=github&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D23-339933?style=flat-square&logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/Runtime_Deps-Zero-00b894?style=flat-square)
![Tests](https://img.shields.io/badge/Node_Tests-834_Cases-0984e3?style=flat-square)
![API](https://img.shields.io/badge/LLM_API-OpenAI_Compatible-6c5ce7?style=flat-square)
![Obsidian](https://img.shields.io/badge/Obsidian-Vault_Sync-7c3aed?style=flat-square&logo=obsidian&logoColor=white)

[快速开始](#快速开始) · [架构与质量闭环](#架构与质量闭环) · [核心能力](#核心能力) · [Obsidian 同步](#obsidian-vault-同步) · [目录结构](#目录结构) · [测试与评测](#测试与评测)

</div>

---

## 为什么做 Hermes Writing Studio？

大多数 AI 写作工具停留在「单轮对话 + 自由生成」阶段，在长篇连载中很容易出现**设定漂移、角色提前知情、前后动作矛盾、AI 腔泛滥、返修越改越短**等系统性失真。

**Hermes Writing Studio** 将长篇创作拆解为一套**可校验、可溯源、可恢复、零运行时依赖**的本地工程系统：

- **零外部 npm 运行时依赖**：后端完全基于原生 Node.js ESM（`node:http` / `node:test`），前端采用原生 HTML/CSS/ESM，无需打包构建，开箱即用。
- **证据驱动而非“模型自评通过”**：终审、盲读、场景验收与沉淀全部要求**逐字可定位的原文证据**，严格区分“自动检查通过（附剩余建议数）”与人工审稿认可。
- **本地优先与安全隔离**：模型配置、API Key 与项目产物全部保存在本机；跨项目归属、路径边界与符号链接逃逸均有服务端强制拦截。

---

## 架构与质量闭环

默认长篇小说引擎按七阶段受控推进，并在返修环节引入**并发语义终审 + 独立读者盲读**的双审闭环与**局部场景锚点返修**：

```mermaid
flowchart LR
    A["1. 立项 init"] --> B["2. 架构 architecture"]
    B --> C["3. 章纲 outline<br/>(结构化场景计划)"]
    C --> D["4. 写章 draft<br/>(上下文清单 + 历史记忆)"]
    D --> E["5. 审查 review<br/>(逐字原文证据账本)"]
    E --> F["6. 返修 revision<br/>(首轮返修 / 局部锚点返修)"]
    F --> G{"并发双审闭环"}
    G --> G1["语义终审<br/>(逐场验收 + 评分)"]
    G --> G2["独立读者盲读<br/>(纯正文视角 B 问题)"]
    G1 --> H{"自动门槛<br/>(篇幅/节奏/证据/场景)"}
    G2 --> H
    H -- "未通过且仍有返修预算" --> F
    H -- "通过" --> I["7. 沉淀 settle<br/>(世界状态 + 角色知情账本)"]
    I --> J["本地记忆库 / Obsidian Vault"]
    J -. "跨章检索注入" .-> D
```

---

## 核心能力

### 1. 七阶段长篇小说引擎与 API-Safe 技能适配
- **受控技能注入**：从 `novel-skill-adapters/` 加载裁剪后的 13 份 API-safe 核心写作、审查、返修与沉淀规则，隔离完整技能中的 Agent、Shell 与文件操作指令，避免污染纯文本模型调用。
- **单章与连载编排**：支持自动编排、断点恢复、保存失败保留阶段产物与安全重试，以及跨项目归属隔离（`projectPath` + 持久化 `projectId`）。
- **项目文风与样章锚点**：自动读取项目内 `设定/文风.md` 与 `设定/样章锚点.md`，在写作、续写、审查与返修阶段统一校准叙事距离、动作感知衔接与角色声音。

### 2. 可信质量验证与防退化护栏
- **并发双审（语义终审 + 独立读者盲读）**：盲读仅传入当前正文与固定阅读标准，不接触章纲、旧稿、记忆与评分，专注揪出重复解释、主语断链、动作顺序矛盾与模板化停顿；问题以 `B` 编号进入统一账本。
- **关联引文与局部锚点返修**：支持 `relatedEvidence` 前后对照定位重复描写与重复动作；第二轮定向返修对可唯一定位的问题切出局部场景窗口精确拼接，片段外正文一字不动，并受**篇幅退步保护**。
- **连贯叙事节奏统计（`measurementVersion: 5`）**：分开识别对白、叙述与显式韵文，结合段落结构与句长联合判定，同时对微短句与连续短段设独立上限，给出问题原文行号。
- **逐场场景验收**：章纲输出结构化场景目标、阻力、选择与结果，终审逐场提供正文证据；缺场或验收无效时正文仍可保存，但阻断进入沉淀与下一章。

### 3. 状态账本、上下文清单与历史记忆检索
- **状态变化账本**：将**世界状态（`worldStates`）**与**角色知情边界（`knowledgeStates`）**分开建账，记录发生/获知章节、逐字引文来源与替代关系，防止角色“未获告知却提前知道”。
- **本章上下文清单**：自动索引写章、审查、返修实际载入的目标、前置产物、知情约束与文风来源，支持在页面直接展开核查，不新增模型调用。
- **本地词面记忆检索**：在项目 `.writing-studio/memory` 的历史沉淀中按章纲与需求检索相关片段（扫描上限 500 份 / 8 MiB，最多注入 6 段 × 700 字符），严格排除未知、当前及未来章节。

### 4. 多工作区与通用写作台
- **全场景写作**：覆盖从零创作、润色改写、评审诊断、只评分、扩写续写、大纲策划，自动发现 `~/.hermes/skills` 中的公众号、小红书、SEO、Newsletter、去 AI 味、深度研究等技能。
- **项目记忆与知识图谱**：内嵌 `webnovel-writer/` 桥接能力（预检、上下文、知识查询、章节审查、React + Vite 可视化看板）以及 Obsidian 人物关系页与全书总览导出。
- **大模型池与高可靠传输**：仅使用 OpenAI 兼容 API，支持多配置管理、主备自动故障转移、`/models` 自动发现、连接测试与完整性校验的 SSE 流式传输。

---

## Obsidian Vault 同步

在工作台 **「设置 → Obsidian Vault 自动同步」** 中即可完成全部可视化配置：支持原生「选文件夹」（留空时自动回退环境变量 `WRITING_STUDIO_OBSIDIAN_VAULT`）、启用开关、即时无副作用状态探测，以及一键「初始化 Vault」。

- **按项目自动隔离**：带项目上下文时自动归档至独立命名空间，多本小说同名章节与设定互不覆盖；独立文章则回落至 `WritingStudio/{正文,沉淀,设定,评审}`。
- **工程级写入保障**：YAML Frontmatter 自动转义冒号、井号、引号、换行与保留词；全链路校验 Vault 与源项目路径及符号链接逃逸；采用随机后缀临时文件原子写入，避免 Obsidian 实时索引读到半截文件。

```text
<Obsidian Vault>/
├── .obsidian/
└── WritingStudio/
    └── <项目名>/
        ├── 正文/   第001章-标题.md
        ├── 沉淀/   第001章-沉淀.md
        ├── 设定/   文风.md / 世界观.md ...
        └── 评审/   第001章-评分.md
```

---

## 快速开始

### 方式一：Windows 独立可执行文件（推荐，免安装 Node.js）
前往 [GitHub Releases](https://github.com/KongBai233/WritingStudio/releases/tag/v1.0.3) 下载 `HermesWritingStudio-v1.0.3-win-x64.exe`，双击即可自动启动本地服务并打开浏览器（支持 `--port <端口>`、`--no-browser`、`--version` 参数；也可通过 `npm run build:exe` 自行构建）。

### 方式二：从源码运行

#### 环境要求
- **Node.js**：`>= 23.0.0`（主服务零运行时 npm 依赖，无需 `npm install`）
- **Python**（可选，用于 `webnovel-writer` 桥接与 Python 测试）：`>= 3.10`，Windows 首次使用前执行 `./setup-python.ps1` 安装锁定依赖。

### 启动服务

<table>
<tr>
<th>Windows</th>
<th>Linux / WSL</th>
</tr>
<tr>
<td>

```bat
writing-studio.cmd start
:: 或直接运行
npm start
```

</td>
<td>

```bash
./writing-studio start
# 或直接运行
npm start
```

</td>
</tr>
</table>

启动后在浏览器打开：<http://127.0.0.1:8664>

> **运维命令（Windows）**：`writing-studio.cmd status` · `restart` · `stop` · `logs`
> **自定义监听**：可通过项目 `.env` 或环境变量 `WRITING_STUDIO_HOST`、`WRITING_STUDIO_PORT` 覆盖默认地址与端口。

### 本机配置与安全
- 模型配置与 API Key 仅保存于本机 `~/.hermes/writing-studio/config.json`，服务端会自动收紧文件访问权限（仅当前用户与系统可读），绝不回传明文密钥。
- 服务默认仅绑定回环地址 `127.0.0.1`，并启用 Origin/Host 校验、反嵌套响应头与内容安全策略（CSP）。

---

## 目录结构

| 模块 / 目录 | 职责说明 |
|---|---|
| `server.mjs` / `server-security.mjs` | 本地 HTTP 服务、全量 API 路由、Origin/Host 与静态文件安全边界 |
| `lib.mjs` / `project-ownership.mjs` / `history-store.mjs` / `writing-scoring.mjs` | 核心写作工具库、项目路径归属与安全校验、历史任务存储、篇幅/续写/评分纯函数 |
| `llm-client.mjs` / `openai-stream.mjs` | 多模型配置池、主备故障转移、`/models` 自动发现与完整性校验 SSE 流式客户端 |
| `novel-pipeline.mjs` / `novel-pipeline-runner.mjs` / `novel-pipeline-jobs.mjs` | 七阶段小说流水线、自动编排、断点恢复与持久化任务控制 |
| `novel-quality-verification.mjs` / `novel-prose-quality.mjs` / `novel-scene-acceptance.mjs` | 并发语义终审与读者盲读、关联引文定位、局部场景返修、节奏检测与逐场验收 |
| `novel-character-state.mjs` / `novel-chapter-context.mjs` / `novel-memory-retrieval.mjs` | 世界状态与角色知情账本、本章上下文清单、项目本地历史记忆检索 |
| `novel-skill-adapters.mjs` / `novel-skill-adapters/` | 13 份 API-safe 写作、审查、返修与沉淀核心规则适配器 |
| `obsidian-sync.mjs` | Obsidian Vault 项目隔离同步、YAML 安全转义与原子写入层 |
| `novel-writing-benchmark.mjs` / `novel-sequential-check.mjs` / `scripts/` / `evals/` | 原创中文样章匿名 A/B 评测与隔离连续三章诊断工具 |
| `public/` | 原生前端工作台（含 `obsidian-ui.mjs`、`novel-execution-state.mjs`、`particle-background.mjs`） |
| `webnovel-writer/` | 内嵌长篇网文插件、Python 工具链与 React 19 + Vite + ECharts 可视化看板 |
| `test/` | Node 自动化测试套件（106 个测试文件，834 项用例） |
| `docs/` / `openspec/` | 架构说明、验证边界文档与 OpenSpec 变更规格 |

---

## 测试与评测

```bash
# 运行全量 Node 回归测试（834 项用例，零外部依赖）
npm test

# 查看样章对照基准计划（不调用模型；显式追加 --live 才调用当前配置的模型）
npm run benchmark:novel -- --dry-run

# 查看连续性回归 A/B 基准计划
node scripts/novel-writing-benchmark.mjs --dry-run --suite continuity

# 查看隔离连续三章验证计划
node scripts/novel-sequential-check.mjs --dry-run
```

---

## 专题文档

| 文档 | 内容 |
|---|---|
| [状态变化账本](docs/novel-state-ledger.md) | 世界状态与角色知情分开建账、章节溯源与替代关系 |
| [角色知情边界](docs/character-knowledge-state.md) | 跨章知情边界校验、证据要求与历史兼容规则 |
| [本章上下文清单](docs/novel-chapter-context.md) | 写章/审查/返修载入来源索引与预算边界 |
| [去重与人物表达复审](docs/novel-editorial-evidence.md) | 关联引文对照、局部返修窗口与角色声音校验 |
| [样章基准测试](docs/novel-writing-benchmark.md) | 原创中文样章对照方案、匿名人工盲评与测量边界 |
| [连续章节验证](docs/novel-sequential-check.md) | 隔离三章实跑诊断流程、预算限制与断点恢复 |
| [小说接口与流式传输](docs/novel-api-transport.md) | SSE 完整性校验、连接测试、超时行为与 524 诊断 |
| [人工盲读验收标准](docs/novel-human-acceptance.md) | 五维评分表、五项必查硬项与跨章专项核对规范 |

---

## 开源协议

本项目主体代码基于 **[MIT License](LICENSE)** 开源，欢迎自由使用、修改与分发。

> 注：内嵌的第三方插件子目录 `webnovel-writer/` 保留其原项目的 [GPL-3.0 协议](webnovel-writer/LICENSE)。
