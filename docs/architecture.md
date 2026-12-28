# 架构

这份文档讲 DVS 内部怎么组织的：分层、模块职责、关键流程、数据模型、HTTP 契约、并发策略。读完应该能直接改代码。

## 一、分层

```
src/
├── index.ts                 Node 端插件入口，只挂载 LearningService
├── core/                    领域层：业务实体、落盘、状态迁移
├── the-so-called-backend/   HTTP 层：工件页、Run 动作、面板 API、SSE
├── tool/                    工具层：20 个模型的工具，按会话角色声明
├── command/                 命令层：/learn
├── skill/                   技能层：course-authoring 的正文内联注册
├── frontend/                浏览器端：slot 贡献点、组件、状态源
├── shared/                  前后端共享的模型、常量、契约
└── util/                    纯函数：FSRS 封装、标识符生成
```

依赖方向是单向的：`frontend` 与 `tool`、`the-so-called-backend`、`command` 都依赖 `core` 与 `shared`，反向不成立。`core` 不认识 HTTP，也不认识工具。

**入口极薄**。`src/index.ts` 只有十几行：声明 `name`、`inject`、`Config`，然后 `ctx.plugin(LearningService, config)`。所有生命周期归 `LearningService` 一处拥有，它自己再 `ctx.inject` 各个外围服务去装配。

## 二、核心服务

`LearningService`（`src/core/index.ts`）是整个插件的门面与装配器：

- **装配**：在 `installEssentialCapabilities` 里按需注入 `commands`、`skills`、`agents`+`webServer`、`tools`，分别装 `/learn`、course-authoring 技能、HTTP 路由、21 个工具
- **会话角色判定**：`audienceOf(agent)` 返回 `root` / `author` / `tutor` / `none`
- **系统提示词分档**：按角色注入 `FULL_GUIDE` / `AUTHOR_GUIDE` / `TUTOR_GUIDE`；未进入学习且不是子代理时注入轻量的 `BOOT_LINE`；无归属的子代理注入空串，完全不打扰
- **每轮快照**：在 `system-prompt/assemble` 里把工作区事实（大纲、当前课、到期复习、大纲是否被别处改过）渲染成一段文本注入，模型因此不需要靠对话历史猜进度
- **领域能力工厂**：`filesFor(cwd)` / `outlinesFor(cwd)` / `reviewPlansFor(cwd)` / `artifactsFor(cwd)`，每次都按 cwd 新建，不缓存跨工作区状态

领域对象本身是独立的：

| 模块 | 职责 |
|---|---|
| `core/files.ts` | 路径拼装与原子文件操作，不承载业务状态机 |
| `core/outline.ts` | 大纲树、节点归一化、分支拓扑（`lessonExits`）、修订冲突 |
| `core/artifact.ts` | 工件目录、标题提取、列表与删除 |
| `core/run.ts` | Run 创建、冻结副本、终局落盘、跨进程失效、批改载荷解析 |
| `core/review-plan.ts` | FSRS 计划与期次认领、临时期次 |
| `core/notes.ts` | 全局笔记库，串行写入 |
| `core/presentation.ts` | In-band 呈现占用注册表 |
| `core/interaction.ts` | 工具向用户提问的挂起队列与 SSE 广播 |
| `core/projection.ts` | 会话投影：进入、激活大纲、子代理与答疑归属 |
| `core/prompt.ts` | 三档提示词正文与快照渲染 |
| `core/snapshot.ts` | 每轮注入的事实快照：大纲、当前课、到期复习、小测时机 |
| `core/present.ts` | In-band 呈现的取得、等待、释放与超时裁剪 |
| `core/preview.ts` | 只读预览钥与工件 URL 的签发与校验 |
| `core/panel-intent.ts` | 面板发起呈现时，判定工件归属与给模型的情境文本 |
| `core/data-change-bus.ts` | 数据变更频道，驱动前端失效 |

## 三、会话角色

角色的判定顺序（`audienceOf`）：

1. 有 `tutoredFrom` → `tutor`（答疑子会话，只读只答）
2. 旧版 better-sidebar 的 sidechat 线程（`origin === 'subagent'` 且 `subagent/descriptor.provider === 'sidechat'`）→ `tutor`（仅兼容存量旧线程）
3. 有 `delegatedFrom` 或从父会话推得出学习根 → `author`（创作子代理）
4. 本会话自身有 `entered` 记录 → `root`
5. 其余 → `none`

投影只认每条记录的第一条，且只认 `ignorable` 的本插件事件；进入是单向的，不会因为后续事件被撤销。对于 `isSeeded` 的分叉会话（如官方 `remote.sidechat.fork` 切出的 `origin: 'side'` 子会话），折叠器在 `init(header, inheritedEventCount)` 中记录继承前缀长度 `inheritedRemaining`，在 `apply` 中跳过前 `inheritedEventCount` 条继承事件里的 `enter` / `delegate` / `tutor` 归属记录（只同步父会话激活大纲作上下文）：否则官方侧边答疑会话会把父会话的 `enter` 继承成 `entered: true` 从而拿到写工具，反过来从 tutor 再分叉的普通会话也不该继承 `tutoredFrom`。按计数跳过而不是遇到第一个 `session/end-seed` 就停止，是因为多代分叉的继承前缀里可能包含祖先的 `end-seed` 标记。官方侧边答疑的只读身份由前端 `fork` 成功后调用 `/learning/api/tutor/mark`（`markTutorSession`）写入的 `plugin:dsh-vibe-study/tutor` 事件建立。

### 跨 DSH 0.3 / 0.4 兼容约定

- `MessageSourceMap` 统一声明在 `@deepseek-ai/dsh-llm/types` 子入口（0.3 与 0.4 同源），函数 `createUserMessage` 仍从 `@deepseek-ai/dsh-llm` 导入。
- 读取 Host `workspaceRegistry` 主目录时优先取旧字段 `workspace.path`，缺省（DSH 0.4 移除实体 `Workspace.path`）时回退 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)`，再回退环境 `resources` 中第一个 `kind === 'dir'` 的路径；全程做非空字符串与异常保护。前端线上 `WorkspaceView.path` 两版均保留，无需改动。
- 读取官方侧边对话 Remote 服务时按完整服务键依次尝试 `remote:sidechat`（DSH 0.4 标准键）与 `remote.sidechat`（DSH 0.3 旧键），兼容 DSH 0.4.0-rc.1 的临时点号兼容层移除后的未来版本。
- `engines.dsh` 使用 `">=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0"`，配合宿主插件管理器的 `{ includePrerelease: true }` 匹配规则，精确放行所有 `0.3.x` 与 `0.4.0-rc.1+` 的预发布和正式版本，同时拒绝 `0.4.0-alpha.*` 与 `0.5.0`。

### 侧边答疑的打开链路

课件「有问题」按钮与右键「引用到右侧追问」统一调用前端 `openOrFocusTutorSession(ctx, sessionId, quoteText?)`（`src/frontend/sidechat-tutor.ts`）：

1. 读取完整服务名 `remote:sidechat` / `remote.sidechat`（官方 `@deepseek-ai/dsh-client-ui-sidechat` 挂载）与 `sidebarRight`（宿主右侧栏）；
2. 复用顺序：DVS 自有 localStorage 键 `dvs:sidechat-thread:v1`（校验会话仍在客户端列表且未归档，已静默归档则尝试 `uiWorkspace.unarchiveSession` 恢复，失败则清缓存）→ 后端 `/learning/api/tutor`（`findTutorSession` 查活跃与未归档历史答疑会话）→ `remote.sidechat.fork({sessionId, titlePrefix})` 新建；
3. 新建后调用 `markTutorSession(childId, rootSessionId)` 写入 `tutoredFrom`（失败则直接报错，不放行未收紧工具的会话）；
4. 等待子会话进入客户端 `sessions.list` 后调用 `sidebarRight.openResourceIn(mounted ?? rootSessionId, 'dsh-resource://sidechat/session/' + encodeURIComponent(childId), {kind: 'sidechat'})`；
5. 带 `quoteText` 时通过 `sessions.retain(childId, {source: 'sidechat', facets: {conversation: true}})` 等 `reference.ready`，再用 `conversation.input.for(reference.binding.ctx).insertQuote(text)` 写入引用块（失败回退 `setDraft` 引用块文本），完成后立即 `reference.release()`。

该链路不调用 better-sidebar 的 `sidebar/api/sidechat.start` 与 `betterSidebar.openTab`，不装 `dsh-better-sidebar` 也可正常使用。

## 四、工具矩阵

21 个工具，按角色声明。`when` 条件决定模型能否看见，不是靠提示词劝阻。

| 工具 | root | author | tutor | 说明 |
|---|:-:|:-:|:-:|---|
| `allocate_artifact` | ✓ | ✓ | | 分配 16 位 hex ID 与落盘路径，只建目录 |
| `get_review_plan` | ✓ | ✓ | | 读复习计划 |
| `present_artifact` | ✓ | | | 呈现并等待 Run 终局 |
| `save_feedback` | ✓ | | | 存批改载荷 |
| `update_outline` | ✓ | | | 落盘大纲树，直接写，不弹确认 |
| `update_outline_artifact_binding` | ✓ | | | 绑定或解绑课时工件 |
| `update_outline_workflow` | ✓ | | | 迁移根级 Workflow，弹确认 |
| `mark_group_quizzed` | ✓ | | | 记下已提议过小测的分组，同一分组只提议一次 |
| `activate_outline` | ✓ | | | 只改本会话的激活大纲 |
| `ask_next_step` | ✓ | | | 按大纲实况生成选项，问用户往哪走 |
| `update_review_plan` | ✓ | | | 建计划或结算期次，弹确认 |
| `claim_review_plan_round` | ✓ | | | 认领到期期次 |
| `claim_temporary_review_plan_round` | ✓ | | | 认领临时期次 |
| `update_review_plan_round_artifact_binding` | ✓ | | | 期次绑定工件 |
| `update_temporary_review_plan_round_artifact_binding` | ✓ | | | 临时期次绑定工件 |
| `adopt_temporary_review_plan_round` | ✓ | | | 临时期次转正 |
| `update_note` | ✓ | | | 改笔记，弹确认 |
| `get_run_outcome` | ✓ | ✓ | ✓ | 读终局，不创建也不终结 |
| `get_outline` | ✓ | ✓ | ✓ | 读完整大纲 |
| `filter_notes` | ✓ | ✓ | ✓ | 按标签筛笔记，private 永不出现 |
| `get_note` | ✓ | ✓ | ✓ | 读单篇笔记，private 当不存在 |

所有工具的返回值都是**密封结果**，用 `oneOf` schema 穷举：`succeeded`、`found`、`not-found`、`completed`、`aborted`、`timed-out`、`interrupted`、`confirmed`、`cancelled`、`active`、`error`。只有 `error` 表示机制失败，其余都是正常语义。参数校验失败抛 `ToolArgsError`，与机制错误分开。

派工工具（`subagent` 等）在 `tools/pre-execute` 里对 `author` 角色直接拒绝，保证只允许一级子代理。

## 五、数据模型与落盘

### 大纲

```ts
interface Outline {
  id, title
  tree: OutlineNode[]            // group 或 lesson，均可嵌套
  artifactBindings: Record<lessonId, artifactId>
  workflow: {phase, currentLessonId, completedLessonIds}
  revision: number               // 每次写入递增
  lastWriterSessionId: string | null
}
```

**树的语义是这个项目里最容易被误读的地方**：课程节点的 `children` 不是「下一课」，而是「从这一课岔出去的分支」，每一个孩子都是一条独立分支的第一课。主线的先后顺序由同一分组里的兄弟节点决定。`lessonExits` 据此算出三个出口：`next`（主线跨分组续接，或支线内部续接）、`branches`（本课分出的支线）、`backToMain`（在支线上时回主线要去的那一课）。

### 复习计划

```ts
interface ReviewPlan {
  id, outlineId, lessonId
  card: FsrsCard                 // ts-fsrs 卡片，只由模型给出的评级推进
  rounds: ReviewPlanRound[]      // 每轮一个工件、一个终局
}
```

临时复习期次不进计划，存在 `artifacts/reviews/man.json`，可以同时有多个；转正时由 `adopt` 校验已绑定工件确有 completed Run 与 feedback，再写成正式 completed 期次。

FSRS 参数：`enable_fuzz: true`，学习步默认 `30m/1h`，重学步 `30m`。默认值刻意避开 ts-fsrs 自带的 `1m/10m`，否则刚学完的课几分钟后就到期，复习提醒会变成骚扰。

### 工件与 Run

```
artifacts/<类别>/<工件 ID>/index.html
                          /runs/<Run ID>/index.html     创建时冻结的副本
                                        /boot.json     创建进程的 bootId
                                        /outcome.json  终局
                                        /feedback.json 批改
```

工件 ID 是随机的 16 位小写 hex，与内容无关——所以工件可以就地编辑，改完 `artifact_id` 不变，已开始的 Run 也不受影响（它跑的是冻结副本）。标题从 HTML 的 `<title>` 里提取，提取不到就用 ID 兜底。

Run 的语义很克制：**目录存在即创建，`outcome.json` 存在即终结**，没有需要维护的内存状态。创建时写入本进程的 `BOOT_ID`；读取终局时若发现 `boot.json` 不是本进程的，就惰性写一份 `aborted`，理由写「进程已重启，本次 Run 随之失效」。

## 六、关键流程

### 进入学习

`/learn` → `enterVibeLearning` → 检查会话有 cwd → 建 `.dsh/learning` → 广播工作区变更 → 往会话日志写一条 `enter` 事件 → `agent.steer` 推一条消息（带 boot 指令，或用户随命令附带的意图）。投影因此知道本会话已进入，工具与提示词随之开启。

### 呈现与批改

`present_artifact` 是唯一会阻塞的工具，它同时做三件事：取得 In-band 占用、等待 Run 终局、释放占用。等价于「这次呈现拥有这个 Run」。

- 超时（默认 25 分钟，硬上限 25 分钟）只结束**本次等待**，不终结 Run
- 调用被中断同理，Run 仍在进程内可继续
- 模型无权 Abort；只有用户能从 Tool View 或学习 Tab 放弃
- `completed` 返回不透明 payload；`aborted` 表示用户放弃或进程重启使 Run 失效

批改由 `save_feedback` 存成不透明 JSON。界面只从里面挑两样东西展示：`score`（0–100 的整数，越界会被夹紧取整）与 `comment`（一句话评语）。载荷形状坏了就当没给，绝不因为一个字段读不出整份批改。

### 面板发起呈现

学习 Tab 里点「呈现」不是走工具，而是 POST `/learning/api/inband-present`，由后端向目标会话投递一条指令。这里要处理三件事：

1. **目标会话可能还没上线**（刚新建或刚恢复），`deliverPanelIntent` 会最多等 5 秒
2. **新建的会话没有用户消息**，DSH 不会自动命名，由 `freshTitle` 代为命名
3. **目标会话要不要切换激活大纲**，由 `outlineMode` 决定：`auto` 仅在没有激活大纲时激活、`switch` 切换为工件所属大纲、`keep` 保持不变

`resolveArtifactOwner` 先判定工件归属（某课、某复习期次、某临时期次、小测、游离），再由 `panel-intent` 拼出给模型的情境文本——告诉它这是什么、进度到哪、该走哪种流程。

### 分组结业与小测

小测没有状态机，只有一条「别重复问」的记账：

1. 一个分组下的主线课时全部学完，快照里出现 `groupQuizCues`，提示模型该提议一次覆盖整组的小测
2. 模型先问用户要不要做，用户同意才 `allocate_artifact('quiz')` 创作、`present_artifact` 呈现、批改、`save_feedback`
3. 无论用户接受还是拒绝，最后都调 `mark_group_quizzed` 把分组写进 `workflow.quizzedGroupIds`，同一分组不再重复提议
4. 刚学完的那节课还停在本组时不提醒：批改正文与 `ask_next_step` 正在走，两个选择不该挤在同一回合

支线课时不影响分组结业——支线是用户自己岔出去的加餐，不该因为没学支线就让分组永远结不了业。

### 答疑子会话

从课件侧边开出的会话，带父会话上下文，只读只答。`TUTOR_GUIDE` 明确它不能推进任何状态；它拿到的工具只有四个只读工具（`get_outline`、`get_run_outcome`、`filter_notes`、`get_note`）。用户若在里面提「给我加个支线课时」，它必须回主会话处理。

它刻意建成普通会话而不是子智能体：`origin: 'subagent'` 会让宿主按只读子智能体渲染，连输入框都不给，用户根本没法提问。故只写 `parentSession` 记谱系，不设 `origin`、不挂 live parent，工具权限改由投影里的 `tutoredFrom` 单独收紧。开出时由主会话把「当前激活大纲、正在学第几课」作为一条 notice 投递给它——它只拿得到 `TUTOR_GUIDE`，这些事实只能由此告知。

## 七、HTTP 与鉴权

所有路由挂在 DSH webServer 的 `/learning` 前缀下，同源相对路径访问。

### 工件页

| 路径 | 用途 |
|---|---|
| `GET /learning/:ws/:类别/:工件/index.html` | 只读预览，需 `?k=` 预览钥 |
| `GET /learning/:ws/:类别/:工件/runs/:run/index.html` | 可提交的 Run 页 |
| `POST …/runs/:run/submit`、`…/abort` | 提交与放弃，CORS 对不透明源开放 |
| `GET /learning/theme.css`、`/learning/bridge.js` | 注入的基础主题与 `window.DVS` 提交桥 |

工件页一律带 `Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals allow-popups`，被隔离成不透明源——即使被直接打开，也读不到宿主的 cookie、存储和同源接口。这是刻意用「课件拿不到浏览器存储」换「课件无法越权」。

### 面板 API

| 端点 | 用途 |
|---|---|
| `GET /learning/api/state` | 学习域全量数据 |
| `GET /learning/api/changes` | 变更流（SSE），频道为 workspace / learning / notes / reset |
| `GET /learning/api/workspace` | 当前工作区解析结果 |
| `GET /learning/api/present/live` | 正在等待作答的呈现 |
| `POST /learning/api/runs`、`/runs/abort` | 直接运行与放弃 |
| `POST /learning/api/inband-present` | 面板发起会话内呈现 |
| `POST /learning/api/delete` | 删除大纲、复习计划或工件 |
| `GET/POST /learning/api/notes` | 笔记读写 |
| `GET /learning/api/interactions/stream`、`POST …/interactions/:id/respond` | 交互问答（SSE 下发，POST 作答） |
| `GET/POST /learning/api/tutor`、`POST /tutor/mark` | 开答疑子会话、标记归属 |

### 四道关

1. **来源**：有官方 `connection` 服务时用 `requestRejection`；没有时退回 `fallbackRejection`，只放行回环 Host，并拒绝浏览器标明的跨站请求
2. **写请求**：POST 必须带 `x-dvl: 1` 自定义头，跨站表单伪造不了
3. **预览钥**：只读预览地址带 HMAC 签名，每进程一份随机密钥，比对走 `timingSafeEqual`
4. **体积**：请求正文上限 10 MB，超了直接断开

## 八、并发与一致性

同一个大纲可能同时被多个会话学习，所以并发不是理论问题。

- **大纲读改写**：文件级串行锁 `withOutlineLock` 把同一文件的读改写排队；再叠 `revision` / `expectedRevision` 乐观并发，冲突时抛 `OutlineConflictError`，报错文案直接告诉模型「你看到的是修订 3，当前是修订 5，请先 get_outline」
- **原子写**：所有 JSON 走 tmp + rename；`writeJsonOnce` 用硬链接的 `EEXIST` 做「只写一次」，终局的惰性补写靠它保证幂等
- **笔记**：`tail` 队列把所有落盘操作串起来，前端并发点击不会互相覆盖
- **会话已读修订**：`seenOutlineRevisions` / `readOutlineRevisions` 是进程内 Map，用于判断「这个会话是不是看过最新版本」。重启后基线重置，这是已知取舍——为它做持久化不值得

## 九、前端

浏览器端是一个独立的 Cordis 插件（`lib/client.js`），由 Web Shell 的模块加载器加载。它注入四个 slot：

| Slot | 贡献 |
|---|---|
| `conversation.view` | 学习 Tab：大纲树画布、复习与课件列表、工具栏 |
| `conversation.session.header.utilities` | 大纲卡、呈现卡、笔记卡 |
| `conversation.input.dock` | 交互卡 |
| `tool.call.toolview` | `present_artifact` 的专用视图 |

交互卡挂在 `input.dock` 而不是 `turnTail`，这是有原因的：`turnTail` 只在回合结束后才渲染，而交互恰恰是工具在回合内阻塞等待用户的，两者会互相等到天荒地老，界面就此卡死。

数据流是「SSE 推失效 → 前端重拉 → 写入共享 store → 组件订阅」。两个 EventSource：`/api/changes` 管数据变更，`/api/interactions/stream` 管待回答的交互（重连时服务端会把仍待回答的全量重放一遍，前端先清空再收）。

组件不直接碰业务 API，只通过注入的 `api` 与 `hooks` 访问，契约在 `frontend/contract.ts`。

## 十、改代码时要注意

- **别让插件替模型做教学决定**。新功能若涉及「下一步该干什么」，优先做成工具让模型显式调用，而不是在快照里偷偷改状态
- **快照可以「软性引导」，但不得代劳**。`lessonAwaitingChoice`、`groupQuizCues` 这类提醒，本质是「把事实摆到模型眼前」，它仍然要自己决定问不问、怎么问；一旦快照开始替模型改状态或跳过用户的确认，这条线就越过去了。新增这类字段时请在注释里说明它属于软性引导
- **新工具要挑角色**。写工具给 `ROOT`，创作工具给 `AUTHORING`，只读给 `READONLY`。给了 `tutor` 写工具，它的「只读只答」定位就没了
- **返回值要密封**。用 `oneOf` 穷举正常语义，把 `error` 留给机制失败。模型读得懂「用户取消了」，读不懂一个栈回溯
- **落盘先想幂等**。并发和重启是这个插件的日常，不是边界情况
- **前端文案走 `locales.ts`**。中英两份都在，漏一份会出现半截英文

## 十一、构建

```sh
pnpm typecheck    # tsc -p tsconfig.json --noEmit && tsc -p src/frontend/tsconfig.json --noEmit
pnpm build        # 后端 tsc → 前端 tsc → tsdown 打 lib/client.js
pnpm smoke        # node scripts/smoke.mjs，跑在 lib 产物上
```

CI 跑的就是这三条：`.github/workflows/ci.yml` 在 Node 24 上依次执行 `typecheck`、`build`、`smoke`。因为 `lib/` 不进仓库，构建与冒烟必须在同一次任务里连着跑。

`tsdown.config.ts` 把前端打成一个 CJS 文件，平台模块（`react`、`@deepseek-ai/dsh-client-*` 等）保持外部，其余全部内联——因为模块加载器只认那张冻结的模块表，内联之外的依赖在运行时 `require` 会找不到。CSS Modules 通过一个自定义插件在构建期编译成哈希类名，并按插件注入可幂等的 `<style>` 标签。

`lib/` 在 `.gitignore` 里，所以从 git 直接装必须先 build；`prepare` 脚本会在安装时自动补这一步，但它要求本机装好了 devDependencies。
