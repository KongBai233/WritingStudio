# 真实小说六阶段编排设计

## 目标

把连载页“默认长篇主链”从技能分组展示升级为可执行、可确认、可恢复的服务端流水线：立项、架构、章纲三个阶段逐阶段生成并等待用户确认；确认章纲后，自动完成写章、审修和沉淀。

成功标准：

1. 每个阶段只加载该阶段需要的真实本地 `SKILL.md`。
2. 后一阶段必须读取已经确认的前置阶段产物。
3. 立项、架构、章纲生成后分别停止，未经确认不得进入下一阶段。
4. 章纲确认后自动执行初稿、字数补写、审查、返修和沉淀。
5. 状态与产物保存在服务端，刷新页面后可以恢复。
6. 阶段失败后停在原阶段，可重试且不重做已经确认的阶段。
7. 最终正文进入现有保存确认，不自动覆盖小说项目文件。

## 方案选择

采用“服务端状态机 + 前端阶段执行器”。服务端拥有阶段状态、转移规则和持久化产物；前端只负责发起当前允许的动作、展示状态，以及在章纲确认后顺序调用自动尾段。

不采用纯前端串联，因为刷新会丢失执行上下文，前端也无法可靠约束非法阶段跳转。不采用服务端单请求跑完，因为前三阶段需要人工确认，长请求失败后也无法从中间恢复。

## 阶段模型

固定阶段顺序：

```text
init -> architecture -> outline -> draft -> review -> revision -> settle
```

界面仍显示六个主阶段。“审修”内部包含 `review` 与 `revision` 两个服务端步骤：先生成结构化审查意见，再基于意见输出完整返修稿。

阶段状态：

```text
pending | running | awaiting_confirmation | confirmed | failed | completed
```

确认规则：

- `init`、`architecture`、`outline` 完成后状态为 `awaiting_confirmation`。
- 用户确认后，该阶段变为 `confirmed`，服务端开放下一阶段。
- `draft`、`review`、`revision`、`settle` 不要求人工确认，由前端按服务端返回的 `nextStage` 自动执行。
- `settle` 完成后流水线状态为 `completed`。

## 持久化状态

流水线状态保存在：

```text
~/.hermes/writing-studio/pipelines/<pipeline-id>.json
```

单条流水线包含：

```js
{
  id,
  createdAt,
  updatedAt,
  projectPath,
  title,
  chapterNumber,
  targetLength,
  status,
  currentStage,
  nextStage,
  awaitingConfirmation,
  inputSnapshot,
  stages: {
    init: { status, attempts, output, error, createdAt, confirmedAt },
    architecture: { status, attempts, output, error, createdAt, confirmedAt },
    outline: { status, attempts, output, error, createdAt, confirmedAt },
    draft: { status, attempts, output, error, createdAt },
    review: { status, attempts, output, error, createdAt },
    revision: { status, attempts, output, error, createdAt },
    settle: { status, attempts, output, error, createdAt }
  }
}
```

`inputSnapshot` 固定保存启动流水线时的故事设定、用户要求、语气、读者、项目路径和章节信息，避免后续阶段因表单被修改而读到不一致输入。阶段输出不得写回 `inputSnapshot`，只能通过 `stages` 传递。

## 阶段契约

### 立项

输入：故事设定、用户 Brief、作品标题、目标读者和语气。

技能：`webnovel-init`。

输出：作品定位、核心冲突、主角目标、世界规则、长线约束、缺失信息与不可违背项。不得生成正文。

### 架构

输入：设定快照、已确认立项产物。

技能：`long-novel-architect`。

输出：整书主线、分卷目标、角色弧光、力量成长边界、主要伏笔及回收区间。不得生成章节正文。

### 章纲

输入：设定快照、已确认立项、已确认架构、当前章节号与章节目标。

技能：`webnovel-plan`、`webnovel-query`。

输出：当前章场景顺序、场景目标、冲突升级点、人物选择、信息揭示、伏笔操作、章末钩子和目标字符数。不得概括后续多章正文。

### 写章

输入：全部已确认规划产物和当前章纲。

技能：`continuity-guardian`、`chapter-writer-cinematic`、`webnovel-pacing-doctor`、`style-humanizer-fiction`。

输出：完整章节初稿。继续使用现有目标字符校验；低于目标 90% 时最多补写三次。

### 审修

审查输入：初稿、设定、章纲和目标字符数。

审查技能：`continuity-guardian`、`webnovel-pacing-doctor`、`webnovel-review`。

审查输出：结构化问题清单，限连续性、剧情覆盖、人物动机、节奏、文风和字数，不输出改写正文。

返修输入：完整初稿和审查意见。

返修技能：`chapter-revision-editor`、`story-deslop`、`style-humanizer-fiction`。

返修输出：完整最终正文，不附带审查说明。返修后再次执行目标字符校验。

### 沉淀

输入：设定、章纲、审查意见和最终正文。

技能：`webnovel-learn`。

输出：本章摘要、角色状态变化、关系变化、已埋/已回收伏笔、世界状态变化、下一章必须继承的事实。该产物保存在流水线状态中，并可挂载到下一章上下文。

## 服务端接口

```text
POST /api/novel-pipelines
GET  /api/novel-pipelines/:id
POST /api/novel-pipelines/:id/execute
POST /api/novel-pipelines/:id/confirm
POST /api/novel-pipelines/:id/retry
```

`POST /api/novel-pipelines` 创建流水线并返回 `init` 为可执行阶段，不自动调用模型。

`execute` 只执行服务端判定的 `nextStage`。请求体不得自行指定任意阶段，防止跳过确认。运行阶段开始前先持久化 `running`；成功后持久化输出和下一状态；失败时持久化 `failed` 与安全错误信息。

`confirm` 仅接受当前 `awaiting_confirmation` 的阶段。确认后写入 `confirmedAt` 并开放下一阶段。

`retry` 仅接受当前 `failed` 的阶段，增加 `attempts` 并重新执行同一阶段，不清除已确认产物。

## 前端行为

默认长篇主链的六张卡显示真实阶段状态，并使用服务端返回状态作为唯一事实来源。

主动作规则：

- 没有流水线：显示“开始真实编排”。
- 阶段可执行：显示“生成立项 / 生成架构 / 生成章纲”。
- 等待确认：显示“查看产物”和“确认进入下一阶段”。
- 阶段失败：显示错误摘要和“重试当前阶段”。
- 章纲确认：前端自动依次调用 `draft`、`review`、`revision`、`settle`，每步完成后刷新状态。
- 全部完成：输出框显示最终返修正文，保存确认区域启用；沉淀产物可追加到下一章上下文。

页面刷新后，如果存在当前项目、标题和章节对应的未完成流水线，前端读取并恢复，不创建重复流水线。

## 错误与恢复

- 模型调用失败：保留当前阶段之前的所有产物，当前阶段标记 `failed`。
- 写入状态失败：阶段不得报告成功。
- 补写失败：保留已有正文，并在阶段状态中记录未达标警告。
- 审查失败：不进入返修。
- 返修失败：保留初稿与审查产物，不进入沉淀。
- 页面关闭：服务端当前请求完成后仍保存结果；重新打开页面读取最新状态。
- 服务重启时发现 `running`：转换为 `failed`，错误原因标记为“执行中断，可重试”，不自动重复收费调用。

## 安全与成本边界

- 只允许读取技能发现结果中已安装的 `SKILL.md`，不接受客户端传入任意文件路径。
- 每个阶段使用固定技能白名单和稳定顺序。
- 阶段提示词由稳定技能规则前缀与动态项目上下文后缀组成。
- 每次 `execute` 只调用当前阶段；自动尾段最多包含初稿、三次补写、审查、返修、返修补写和沉淀。
- 失败重试必须由用户主动触发，服务端不无限重试。

## 测试

1. 状态机单元测试覆盖合法转移、非法跳转、确认门禁、失败与重试。
2. 持久化测试覆盖创建、读取、服务重启恢复和 `running` 中断处理。
3. 阶段提示词测试验证每阶段只包含对应技能规则与已确认前置产物。
4. API 测试验证客户端不能指定并跳过阶段。
5. 自动尾段测试使用假模型依次返回初稿、审查、返修和沉淀，验证最终正文及产物完整。
6. 真实模型验证使用较小目标字符数，避免为测试消耗完整 8000 字章节费用。
7. 浏览器测试覆盖刷新恢复、前三阶段确认、失败重试、自动尾段状态和最终保存入口。

## 非目标

- 不实现多个流水线并发队列。
- 不自动覆盖用户项目中的设定、大纲、章纲或章节文件。
- 不新增 WebSocket；阶段完成后通过现有请求响应和状态刷新更新界面。
- 不改模型池、API 配置、历史记录或 Obsidian 桥接逻辑。
- 不把兼容的 `long-novel-writer` / `long-novel-generator` 工作流删除；默认真实主链与兼容工作流并存。
