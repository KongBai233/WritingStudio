# 中文网文样章基准

这是一组最小的真实生成对照实验，不是自动文学评分，也不代表完整七阶段工作流的效果。它比较两个固定提示词：`baseline-v1` 为直接写作指导，`scene-guidance-v1` 在相同指导前缀后增加目标、动机、阻力、选择、结果和场景自查。不能把候选提示词胜出直接解释为网站全部功能已经更好。

## 运行

```powershell
node scripts/novel-writing-benchmark.mjs --dry-run
node scripts/novel-writing-benchmark.mjs --live --out ./local-validation/novel-benchmark-01 --seed round-01
```

不传 `--live` 时只输出计划，不读取 API 配置、不发送请求、不写生成文件。实际运行读取用户目录下 `.hermes/writing-studio/config.json`，锁定当前选中的一个 API 配置，禁止备用模型接替。两个案例各生成两版，共四次调用，不自动重试、不续写、不返修；请求模型、temperature、max_tokens 一致。输出目录必须不存在，父目录必须存在；已有文件不会被覆盖。未指定 `--out` 时在当前目录新建带时间和随机后缀的目录。

案例均为原创固定章纲，要求 600—1000 个汉字：玄幻案例侧重选择代价、人物知情与因果；都市案例侧重人物声音、边界与安静的关系变化。API 调用顺序在两组间反转，A/B 展示顺序由 seed 和案例编号决定，可重复分配，但这不保证模型再次输出相同文字。单组单次采样只用于发现问题，不足以作统计显著性结论。

## 盲评

只把 `blind-review.html` 提供给评阅者。HTML 不包含模型名称、提示词版本、种子或身份映射，不请求网络，正文经过转义。网页可直接本地打开，分别按五个维度打 1—5 分，再填写偏好及原文理由，点击“导出评价 JSON”。没有自动保存，关闭前必须导出。若某版生成失败，选择“无法比较”，该组不能用于优劣结论。

五维为因果与连贯、人物与声音、节奏与冗余、设定与知情、阅读吸引力。评阅者应先读共同章纲与限制。短句不单独扣分，应看其是否破坏阅读连续性；安静场景不因没有打斗或反转而扣分。阅读后再通过 `private-mapping.json` 解盲，以 `reviewId` 和 `caseId` 对齐评价。不要提前发映射文件或 `private-run.json` 给评阅者。

`private-run.json` 保存提示词原文、案例及提示词 SHA-256、模型参数、正文、每次耗时、调用和返修次数、汉字数及是否达到范围。缺少 API 用量与成本时明确为 `null`，不能按零计费；当前公共 API 调用函数只返回正文，因此 CLI 的 token/cost 通常不可用。失败调用计入调用次数，仅记录 `failure.category`（timeout/http_error/network_error/empty_output/invalid_response/unknown）和合法数字 HTTP 状态，不保存可能含密钥、地址或服务端细节的错误正文。命令行逐次显示成功/失败及安全分类。旧记录没有失败详情时不能追溯推断具体原因。字数检查只属于客观记录，不作为文学质量得分。

## 离线回归

2026-10-19 起真实 CLI 复用生产流式适配器：请求 stream:true，每次最多等待 600 秒、最多 4096 输出 token，不重试或切换模型。private-run.json 增加 requestPolicy 及每条记录的 telemetry（响应头、首批数据、首段正文、总耗时和完整结束状态），失败也保留可获得的安全测量值，未测量字段为 null。截断或中途断流不会当成完整样章。两版采用相同请求策略；旧记录不回填。诊断与实测结论见 [本轮验证](novel-benchmark-stream-verification-20261019.md)。

```powershell
node --test test/novel-writing-benchmark.test.mjs
```

测试注入本地 `modelCall`，不访问真实 API。对照工具的结论需要真实生成并由人完成盲评；通过软件测试本身不证明小说质量提升。

## 连贯性回归集与上下文清单对照（2026-10-19）

新增独立的 `evals/novel-continuity/` 案例集，默认样章集不变。它沿用同一模型、参数、无隐藏重试与匿名 A/B 页面，比较 `scene-guidance-v1` 和 `context-checklist-v1`：两侧都有相同场景指导、章纲、设定及经过当前规则处理的固定历史，候选侧只增加与网站共用的上下文清单。每次保存案例和提示词哈希，不能用变更后的案例冒充相同条件。

```powershell
# 三例计划，共 6 次请求；不读模型凭据、不调用 API
node scripts/novel-writing-benchmark.mjs --dry-run --suite continuity

# 单例计划，共 2 次请求
node scripts/novel-writing-benchmark.mjs --dry-run --suite continuity --case silence-knowledge-v1

# 真实单例对照，输出目录必须不存在
node scripts/novel-writing-benchmark.mjs --live --suite continuity --case silence-knowledge-v1 --out ./local-validation/novel-context-new-run
```

三个案例分别检查：

- `silence-knowledge-v1`：已经知道的原因不能因“不再追问”变回未知；兼顾对白差异与重复解释。
- `transfer-knowledge-v1`：柜号沿用较新已知状态，钥匙必须交接后再开柜，照片带来的推测不变成确定事实。
- `future-boundary-v1`：未来章节和内部章号错位材料不得进入提示词；正文保持未拆封的信息边界。

页面提供各例专属人工检查项，需要评阅者在原有理由框中引用正文判断，不自动给文学质量打分。固定历史中的错误行是回归夹具，不是项目正史。它们是三组独立的单章对照，**不是连续生成三章**；真实跨章运行仍使用 `scripts/novel-sequential-check.mjs`。盲评页面不会带入历史测试污染数据，只有第三例的人工检查项向评阅者列出应当隔离的信息。

只运行一个案例不能证明其余两个通过。真实调用失败时保持失败记录、不切换模型、不扩大调用预算；不得将离线测试或另一版本的历史实测当成本轮写作质量结论。
