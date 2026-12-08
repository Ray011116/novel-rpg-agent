# 桌面客户端技术方案

本文是实现提案。基线为 [NovelRPG Skill e377e3e](https://github.com/Ray011116/novel-rpg-skill/tree/e377e3ea92570ccc3feaeb493248ba30b242f25a)。其中已有 Python 标准库引擎、SQLite 分支存档、Markdown 场景和章节、公开素材包、骰点重放与 stdio MCP。下文的客户端服务、工具名和事件协议均为拟建。交互与版本范围见[产品设计](product.md)。

## 部署与组件

建议首版采用 Electron + TypeScript/React，桌面主进程启动本机 CLI 和一个打包的 Python 服务。选择 Electron 的主要理由是首版工作量集中在跨平台子进程、流式 I/O、原生窗口与文件操作；保留现有 Python 裁定逻辑可直接复用存档与回归测试。先打通 macOS，打包 Windows 时专测路径、UTF-8、命名管道和子进程树退出。前端只经类型化 preload IPC 工作，关闭 Node 集成，开启 context isolation。运行目录与用户的作品目录分离。发布时固定引擎版本，开发时允许显式选择本地检出用于兼容测试。

```mermaid
flowchart LR
  UI[作品工作台] -->|命令 / 增量订阅| Main[主进程与运行调度]
  Main -->|结构化进程协议| CLI[宿主适配器与 CLI]
  CLI -->|stdio MCP| Bridge[每个运行独立的桥接进程]
  Bridge -->|本机私有 IPC| Service[作品服务与权限检查]
  Main -->|相同领域命令| Service
  Service --> Engine[现有 Python 故事引擎]
  Engine --> Work[作品 SQLite 与 Markdown]
  Service --> Desk[客户端记录与媒体资产]
  Service -->|已提交事件| Main
  Main -->|已批准的图像任务| Image[可选媒体提供方]
```

CLI 是推理和工具调用的提供方。MCP 让 CLI 请求作品操作；实时界面订阅、进程生命周期和流式文本走桌面 IPC 与适配器。MCP 桥接器通过一次性运行凭据连接作品服务，服务端绑定 work、branch、run、角色和权限。默认使用 Unix socket 或 Windows named pipe 与当前用户访问控制；不同 CLI 可以分别用 stdio 启动桥，底层仍共用同一写入队列。保留原 Skill 的独立使用方式。[现有 MCP 入口](https://github.com/Ray011116/novel-rpg-skill/blob/e377e3ea92570ccc3feaeb493248ba30b242f25a/novel-rpg/scripts/session_tools.py) · [MCP 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

## 哪一层说了算

| 数据 | 权威位置 | 读取方式 |
|---|---|---|
| 事实、已确认行动、骰点、分支 head、pending、场景、有效选项、章稿出处 | 现有作品引擎及它管理的文件 | 服务调用既有 resume、role、history、material、index、read 等操作，按受众生成视图 |
| 对话请求与回执、草稿、公开消息、收藏、私人备忘、阶段模板版本、媒体任务、供应商会话映射 | 客户端每作品数据库 desk.sqlite | 工作台从此库读交互历史；故事事实回到引擎核实 |
| 角色数值与装备 | 带稳定键和 audience 的故事 facts | 题材模板声明字段的名称、单位与展示顺序，缺项显示未知；装备换手由行动或纠错提交 |
| 图片文件、缩略图、引用、采用记录 | 媒体目录 + desk.sqlite 索引 | 原图按散列去重，接受记录绑定人物版本或章节锚点 |
| CLI 密钥、模型登录 | 各 CLI 自己的凭据存储；单独图像服务凭据存系统钥匙串 | 诊断只显示已配置/需登录、可用模型及错误类别 |

客户端数据建议放在作品目录旁的伴随目录，以独立 library ID 绑定作品和规范化路径，避免旧脚本打包工作区数据库的活动 WAL。移动作品时可重新绑定并比对历史根节点；复制出的作品由用户决定注册副本或恢复同一 library ID。首次打开先检查格式、分支及外部编辑情况。现有文本和存档保留原格式；新字段或数据库迁移前在独立位置作可还原备份。

## CLI 适配与能力协商

统一接口包含 probe、start、send、events、interrupt、resume、stop。probe 记录可执行文件、版本、协议、MCP 配置方式、流式文本、授权往返、子任务可见性和恢复方式。能力取“文档有描述／本机发现／冒烟通过／不可用”四态，设置页区分。运行时用参数数组启动程序，限定工作目录、环境变量及资源额度。stdout 作协议流，stderr 作限长诊断；按帧增量解码 UTF-8，处理半包、超长行、未知事件、退出码和关闭超时。逐级停止任务与其子进程，回收桥接凭据。

| 宿主 | 候选接法与本次核对 | 上线前验证与降级 |
|---|---|---|
| Codex | 使用 app-server stdio。初始化后建立 thread、发 turn、订阅 item、处理工具与审批请求。本机 codex-cli 0.172.0 有 app-server，协议可从本机导出 schema。 | 固定测试版本及协议夹具，保留未知字段。重连优先从作品恢复并核实 provider thread。宿主原生子任务展示按实际事件启用。[官方协议](https://developers.openai.com/codex/app-server/) |
| Claude Code | 本机 2.1.221 的 CLI 帮助包含 print、stream-json 输入输出、partial messages、resume、mcp-config 和 agents。先验证 headless 流及独立 stdio MCP。 | 启动参数按版本拼装；需要时加 verbose。验证真实权限请求与父子事件归属；对应界面只在通过后打开。也可改用官方 Agent SDK 适配同一接口。[CLI 参考](https://code.claude.com/docs/en/cli-reference) |
| Antigravity CLI | 官方 headless 文档给出 agy 的 stream-json 输入输出、事件边界与 result。本机 PATH 没有发现 agy。 | 单列待真机验收。双向流、MCP 注册、权限往返、子任务及续会话分别探测。只有文本通道时可作草稿助手；无法建立受控工具通路时禁用正式回合写入。[官方 headless 说明](https://antigravity.google/docs/cli/headless/) |

账号登录沿用用户已安装的 CLI。连接向导显示版本、登录与一次无写入的测试，再在临时作品中测试工具回调、断线及取消。UI 捕获宿主明确支持的公开进度、工具事件、父子关系和统计字段；无父子信息就显示该执行器自身的任务。不抓取终端渲染来猜测属性、骰值或子 Agent。切换 CLI 时固定当前分支与阶段，结束或挂起旧 run；新会话从已公开场景、状态和待答问题重建上下文。宿主 session ID 仅供恢复同一账号和同一权限范围的进程。

### 适配器实现约定

每次启动先生成 run 专属的工作目录和工具配置。例如 Codex 走 initialize → thread/start 或 thread/resume → turn/start，接收 item 与完成通知；Claude 以本机探测通过的 `claude -p --verbose --input-format stream-json --output-format stream-json --include-partial-messages` 方式运行，另传本次运行的 MCP 配置；Antigravity 的候选命令为 `agy --input-format stream-json --output-format stream-json`。三个实现各自维护请求编码、回执解码与版本夹具。若宿主只能按轮启动，就在一轮结束后保存会话映射，下一轮恢复或重建；持久选项由客户端保存。

同一份 Skill 分发两种执行配置。独立模式继续使用 story.py 和原 MCP；桌面模式注入阶段规则与当前能力清单，把“提交行动、完成现场、读取素材、定稿”映射到受控领域工具。能力未注册时不得让 CLI 改走 shell 写库。首版固定一组兼容的 Skill 与引擎提交，注册工具时校验协议大版本；未知版本优先只读打开。桌面权限弹窗展示请求者、动作、作用域与影响，可允许本次或拒绝，仅在宿主实际支持的范围转发其原生审批。需要登录的动作由用户在本机 CLI 的官方流程完成。

## 一个回合如何完成

示例时序同时适用于点选和自由对白：

1. UI 提交 commandId、work、branch、menuId、expectedHead 和答案。menuId 对应生成该菜单的节点和选项顺序。手写内容保存原话；选择编号在提交时解析为当时的完整选项。私人草稿先留本机。
2. 服务保存请求，检查命令重复、最新有效菜单、分支写权限及 head。已有另一窗口作答则返回冲突与新现场，保留未提交文字。用户答复本身不提前宣布结算结果。
3. 调度器选择主持模板，注入已授权上下文。主持提出意图、可预见赌注和技能修正。需要玩家接受新代价时创建新的持久待答事项。普通无风险行动可直接结算。
4. 自动掷或点击“掷骰”均消费同一个 rollTicket。服务将已批准的参数交给现有 act，骰值由引擎产生并同事实变化一起提交；同一 request 重试重用回执。动画播放已存结果。暗骰的原始点数只在主持域。需要纠错时走 correct，重新试运气走显式新分支。
5. 主持根据裁定拟写现场和下一菜单，服务以 record 完成 pending。UI 原子展示“已记录”、状态差异和新的可点击菜单。新菜单按序持久化，CLI 是否在线不影响回看。旧菜单只读，已选项可追溯。
6. 暂停或崩溃时区分阶段：act 前保留提议；act 后从 resume.pending 回到已结算现场；record 后从已提交节点重放。成稿和图像任务有独立状态机，不驱动游戏时钟。

```text
玩家发出意图 → 已接收 → 待确认风险/待掷（可跳过）
                         ↓
                    行动已入账 → 待完成现场 → 现场已入账 → 等玩家选择
```

**流式显示。** 临时文字标“正在讲述”，正式操作只对已提交的回合开放。主持私有工具参数、原始 stdout、推理片段及子角色密谈始终留在对应执行域。涉及秘密的主持调用默认仅显示“正在裁定”，由作品服务从已公开事实、已观察行动、已批准揭示项生成输入，再交给独立的公开叙述上下文写场景。私密主持只能提出事实引用、裁定或待揭示项，无权将自己的任意文本标成公开正文；新增秘密揭示须满足该事实预先约定的揭示条件，无法核实则保留待处理。公开叙述器即使用同一 CLI 也新建不继承历史的会话，工具只能取公开投影。可选逐字预览来自这条通路。订阅以递增 seq 重连，发现缺口重新拉公开快照。

## MCP 与事件的最小契约

以下是产品域工具。首版仅公开已实现且有相应权限的工具，已有宽权限 story(request) 保留给独立 Skill 兼容使用。受限角色不会获得该入口。

| 接口建议 | 调用者 | 服务端行为 |
|---|---|---|
| scene.context、choice.offer | 主持；只读者限可见快照 | 映射 resume/lookup，保存问题、稳定菜单与受众；随现场落地的选择和 record 同次提交 |
| action.propose、action.resolve | 主持提案；服务验证玩家选择或授权后执行 | 绑定目标、风险和 rollTicket，封装 act/effects；宿主不能指定随机值或越过手动等待 |
| scene.commit | 公开叙述运行；无秘密素材的单主持可兼任 | 绑定公开输入快照，校验 pending、expected 与授权，调用 record。私密主持不能直写公开场景。回复包含新节点和公开变化 |
| role.observe、role.intent | 绑定的角色运行 | 按绑定角色发脱敏资料；意图进入本回合收集区，主持决定结算顺序 |
| journal.quote、journal.note | 已授权角色或主持 | 仅访问本次受众可用的引文；玩家私人收藏和未分享备忘没有查询工具 |
| manuscript.material、manuscript.publish | 编辑 | 分页读当前分支素材；核对章节引用的 slot、revision，出版只写章节 |
| art.propose | 主持或编辑 | 生成待玩家确认的简报；UI 提交后才可消费图像配额、采用或导出 |

写工具由服务分配或验证 request，固定 run/branch，服务持有租约、权限及有效期。调用者自报的 work 路径、viewer、actor 或 spoiler 标志不能扩大权限。工具成功响应含 commandId、status、head、eventSeq；错误区分 STALE_HEAD、CHOICE_CLOSED、WAIT_PLAYER、PERMISSION_DENIED、UNSUPPORTED、RETRYABLE。进一步行为分别为刷新、显示赢家、等待、停止、降级和重试原命令。

```json
{"type":"choice.offered","seq":148,"work":"w1","branch":"main","node":"n52","audience":"player","runId":"r9","payload":{"menuId":"m52","question":"你打算怎么办？","items":[{"id":"a","label":"留下守灯"},{"id":"b","label":"把票给她"},{"id":"custom","label":"都不满意，自行输入"}]}}
```

事件类型至少包含 run.started/stopped、text.delta、role.intent.received、approval.required、dice.committed、scene.committed、choice.offered/answered、chapter.published、asset.ready/failed。公开事件只携带可展示的投影；工具明细按授权另取。消息跨语言时保留原始发言，解析失败标为诊断并暂停本次写入。

## 子 Agent、提示词与素材边界

中央调度器保存角色 ID、逻辑职责、实际 provider/run、父 run 和可见范围。玩家、主持、配角、编辑、试读与图像任务有不同输入。配角只拿该角色记得和此刻能看见的事；编辑仅得当前分支的可出版素材；首次试读只读试稿；图像服务仅得确认过的简报与选中参考图。收集并行意图时冻结同一时刻的角色快照，设最大并发与超时，收齐或玩家选择托管后由主持统一推进。

子 Agent 与玩家身份分离。角色在不同场景可以换模型，主角临时授权代演须标出范围。宿主内建的子 Agent 只有在上下文、工作目录和工具均能有效隔离且可验证时才可充当秘密角色；否则用受限的新进程或由主持代演。运行隔离须限制读取完整作品、全局记忆、终端、其他 MCP 和网络的实际能力。只做界面过滤或只写一句系统提示不能兑现隔离。首版可仅交付主持代演，再逐宿主开启独立配角。

提示词注册表按阶段和职责加载：Skill 规则版本 → 阶段模板 → 作品风格/约定 → 角色可见快照 → 当前玩家输入。保存 templateId、版本、作品覆盖、启用时间、样段引用和所用素材版本；预览以执行身份脱敏。冲突时硬权限由服务判定。长团保留眼前场景、有效菜单、相关人物与未兑现承诺，再按地点和人物检索实录；达到窗口预算时压缩历史并保留出处。测试模板使用临时分支或模拟数据，显式启用才影响正式作品。

## 数据一致性、恢复与运维

客户端表建议含 works、provider_sessions、runs、messages、commands、events、choices、favorites、memos、template_versions、asset_jobs、assets、asset_links。按作品、分支、节点建索引；消息另存作者、受众和版本。收藏定位 messageId + revision + 引文范围与原始摘录。全文检索只索引对应受众能见的内容，查询和计数也按分支与受众过滤。主存档的 facts、正文及骰点继续以引擎为准。

客户端库和故事库之间使用可恢复的命令日志。先写 commands（唯一 commandId、完整规范请求和原 expected），执行引擎，再在客户端库的同一事务中保存结果、事件、投影游标并标完成。崩溃后以原 request 和完全相同的载荷回查/重试支持回执的操作；引擎已提交则复用原节点。只读操作重读即可。fork、mark、导出等未统一支持回执的操作须按目标节点、名称或文件散列核对；不能判明时提示核对结果，不自动重复。单分支写串行，长时间生成期间释放锁，以 expected 检查父节点。外部 CLI 可以继续使用旧存档；重获焦点、文件变化或 head 冲突时重取 head 和对应资料。外部写入缺少客户端消息时显示“外部已记录现场”，不伪造聊天。

备份时短暂冻结本客户端写入，协调引擎一致备份、客户端 SQLite backup、媒体散列清单及共同 head。检测外部引擎写入而无法取得一致点时重新尝试。恢复到新目录后校验版本、散列、分支、引用与消息投影。旧作品没有客户端消息或头像时，从现有 index/resume/material 构造“已有实录”视图；历史未留存的聊天不可还原。原始调试日志默认关闭；诊断导出遮盖令牌、原始提示词和私有剧情。CLI 登录过期、路径丢失、磁盘满和备份中断均保留最后可靠节点。

## 图像流水线

由独立 ImageProvider 接口处理 generate/edit/import、轮询或回调、取消与资产下载。生成可接明确支持图像输出的模型 API；文本 CLI 的登录与订阅不能直接推定为可用图像额度。本地只保存 provider 引用和任务状态。API 或 CLI 未提供可靠费用时标“费用未知”。选定外观版本和版权可用的用户参考图后，UI 展示即将提交的素材，用户可删减后生成。[OpenAI 图像生成与编辑](https://developers.openai.com/api/docs/guides/image-generation)

任务引用 work、branch、source slot/revision、角色造型版本、简报版本和生成参数。生成成功先落临时文件，校验解码、格式与散列再原子发布，随后建立待选记录；收到重复通知按 jobId 去重。提供方无法确认是否已收费时禁止静默重新提交。章节修订使锚点失效时保留图片并提示重新定位；采纳前的图片不会随阅读版输出。导出复制获准资产并重写相对路径，可同时生成纯文字版本。

## 研发切片与验收

1. **连接试验**：同一虚构选择在三个适配器上分别记录支持矩阵；验证不调用模型也能浏览，未装 CLI 有明确引导，失败保留诊断。固定一组脱敏协议夹具，覆盖半行 JSON、未知事件、同一回合断线、超时与退出清理。
2. **最小成环**：从旧作品副本恢复，显示一个可持久回答的决定，点击一次、掷一次、更新一次角色状态，再关窗重开。模拟两个窗口同时作答以及引擎成功、客户端未收回执时强杀；背包、骰点与 head 均不能重复变化。
3. **跨宿主与日记**：主线从 Codex 交给 Claude，由当时的分支继续；分别验证原话收藏、私人备忘不进模型、无关角色看不到秘密条目或搜索命中。切换阶段不生成行动。
4. **卷末编写**：读取两幕，提交带来源的一章，修订原实录仍能回查旧版；关闭编辑视图再继续玩，故事时间与有效选择一致。验收 Markdown 导出无菜单、无私密笔记。
5. **扩展验证**：角色 Agent 掉线时接演；在换装前后两时点各试配一图，撤销采用后纯文字版与图文版均可读。任意单个图像任务失败不阻塞游玩或出版纯文字。

首个工程原型只需一页游玩视图、一种真 CLI、一项询问和一项存档命令。通过恢复和幂等用例后接第二种 CLI；若宿主不开放可用的批准通道或角色隔离，能力表精确降级到已验证范围，再安排下一阶段。
