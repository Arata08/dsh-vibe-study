# Vibe Study · 为 DeepSeek Harness 打造的氛围学习插件

让 AI 在会话里当一个真正的助教：和你共建学习大纲、按节上课、批改作业、安排间隔复习。它只负责教学，插件负责把事实存好。

> 原项目由 Earzu Chan 创作，本分支沿用其 MIT 许可并在此基础上进行了大量修复、功能完善，见 [LICENSE.md](LICENSE.md)。

## 为什么值得用

普通聊天式学习有三个硬伤：聊完就忘、进度只存在上下文里、课程本身没法交互。DVS 把这三件事都落到文件上。

![Vibe Study 界面总览：会话头部的纲目卡、复习提醒卡与笔记卡，下方是学习 Tab 里的大纲树画布](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/整体.png)

### 清晰的大纲

- 嵌套的树按真实拓扑布局，中途你有不懂可以重开一课作为新的分支学习，支线从父节点岔出去
- 分组可折叠，缩放比例实时显示，一键回到适配视图
- 当前课高亮，已完成的课带标记，一眼看得出学到哪
- 换会话、开新窗口，进度都在工作区里，接得上

### 每一课都是活的

![课件里的动画演示：拖动滑块即时看到缓存命中的变化](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/动画.gif)

- 课程工件是自含的 HTML，可以有图、有动画、有交互演示，也可以有即时判定的小题。不是一段 Markdown 讲稿，是真能操作的东西。
- 完成课时后可生成**小测**，试试身手
- 不懂就问：学习过程有不懂的地方都能实时引用并在侧边栏询问ai、ai会继承上下文给出回答
- 烂笔头：在课件中笔记浮窗也可任意调节大小位置方便记录笔记
- 课件在会话内**全屏**呈现，可放大、可收起、可刷新重载
- 有课件在等你作答时，会话头部会亮一张提醒卡，点一下直接滚到那张课件

### 批改看得见

![逐题批改：选择题标出对错与说明，主观题列出漏掉的知识点，最后给出下一步建议](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/批改.png)

作答提交后，模型会在**对话正文里**逐题批改：哪题对、哪题错、错在哪、下一步该补什么。批改不是藏在面板里的一行分数，而是你能读到、能追问的正文。批改完再问你要不要往下走，顺序不会颠倒。

### 复习自己找上门

![会话头部的复习提醒卡：显示课程名与已到期几小时，点一下直接开始复习](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/复习提醒.png)

![学习 Tab 里的复习计划列表：每项显示完成次数、到期状态与最近一次作答](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/复习.png)

需要长期记的内容，模型会建 FSRS 复习计划。到期时会话头部直接亮卡：

- 显示课程名与「已到期几小时」，不足一小时不显示时长
- 点一下直接开始这次复习，并自动切回对话
- 不用自己进面板翻

### 笔记是你的，也是它的

- 按册组织，可新建、重命名、删除
- 编辑窗与阅读窗都是**可拖动、可拉伸、可全屏**的浮窗，不挡对话
- 阅读窗按 **Markdown 渲染**
- 打标签，模型可按标签筛选笔记（多标签取交集）
- 三档权限：**AI 看不见** / **AI 只能读** / **AI 可读写**，可读写的每次改都会弹确认

## 安装

```sh
dsh plugin --profile web add dsh-vibe-study
dsh web
```

要求 DeepSeek Harness `>=0.3.0-rc.1 <0.4.0` 或 `>=0.4.0-rc.1 <0.5.0`（`engines.dsh` 写作 `>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`，同时兼容 0.3.x 与 0.4.x 正式版及后续预发布版）、Node `>=24.9.0`。0.4.x 宿主可搭配 `dsh-better-sidebar@0.37.0` 或更高版本，也可不装。

从 git 直接装也可以，但 `lib/` 不进仓库，必须先 `pnpm install && pnpm build` 才有产物；`prepare` 脚本会在安装时自动补这一步。

### 侧边答疑：使用官方侧边对话插件（`dsh-better-sidebar` 为可选）

可以在 DSH 的「设置 → 插件」中安装并启用官方「侧边对话」（`@deepseek-ai/dsh-client-ui-sidechat`），也可以用命令行（注意版本与宿主一致，`<profile>` 按你的档案填写，Web 为 `web`、桌面版为 `desktop`）：

```sh
dsh plugin --profile <profile> add @deepseek-ai/dsh-client-ui-sidechat@<DSH版本>
```

**课件里的「有问题」（侧边答疑）和右键「引用到右侧追问」直接走官方侧边对话链路**：创建分叉用 `remote.sidechat.fork`，打开页签用宿主右侧栏 `sidebarRight.openResourceIn`（`dsh-resource://sidechat/session/<id>`），**不依赖 `dsh-better-sidebar` 的 `sidebar/api/sidechat.start` 路由或 `sidechat` 中心页签**：

- **版本匹配**：`@deepseek-ai/dsh-client-ui-sidechat` 的版本要与宿主一致（例如 DSH `0.3.0-rc.5` 对应 `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.5`）。
- **`dsh-better-sidebar` 完全可选**：装不装都能用侧边答疑，兼容 `dsh-better-sidebar >= 0.34`（其 `sidechat` 页签已是侧边对话中心页），DVS 不会再调它的旧 HTTP 路由或 `openTab({type: 'sidechat'})`。
- **答疑身份由 `tutoredFrom` 投影保证**：官方分叉出的会话 `origin` 为 `'side'`，DVS 在创建后会写入 `plugin:dsh-vibe-study/tutor` 归属事件，将其识别为只读答疑角色（只有 `get_outline`、`get_run_outcome`、`filter_notes`、`get_note` 四个只读工具）；同时会话投影会跳过 `session/end-seed` 之前继承来的父会话身份事件，不会把答疑子会话误判成第二个根学习会话。

## 怎么用

### 第一步：进入氛围学习

![执行 /learn 后的样子：模型先问你的基础水平，再据此拟大纲](https://mp-56351f42-ba58-4baf-bbc7-144b70e6e6eb.cdn.bspapp.com/dsh-vibe-study/进入学习.png)

在任意会话里键入：

```
/learn
```

也可以顺带说明想学什么：

```
/learn 我想系统学一遍线性代数
```

### 第二步：和模型聊出大纲

模型会先问你目标与基础，然后把大纲树写进磁盘、在本会话激活。这时候可以做的：

- 让它调整章节顺序、拆分或合并课程
- 让它为某一课岔出一条支线（在树里就是一个分支）
- 让它重命名、改说明

大纲是持久化的，改完就落盘，不用怕丢。

### 第三步：上课

每节课是一次呈现：

1. 模型为这一课创作工件，把完整 HTML 写进去，再绑定到大纲
2. 课件在会话里全屏呈现，等你作答
3. 你提交后，Run 终结，模型在对话正文里批改
4. 批改完，模型问你要不要继续下一课、回主线、还是就这一课再问几句

支线学完也一样会问：继续这条支线，还是回主线。不会替你决定。

### 第四步：复习与小测

- **复习**：值得长期记的课，模型会建 FSRS 计划。到期时头部亮卡，点一下就开
- **小测**：一个分组下的课全部学完时，模型会主动提议做一次覆盖整个分组的小测，而不是只考刚学完的那节。同意才出题

### 第五步：记笔记

会话头部右上角有「笔记」卡，点开就能用。也可以在课件旁边展开笔记栏，边看边记。

笔记是插件级数据，不属于任何工作区，换项目也在。

## 界面上有什么

| 位置            | 是什么                                   |
| ------------- | ------------------------------------- |
| 会话 Tab 里的「学习」 | 大纲树画布、复习计划、小测与课件的列表，可发起呈现、放弃 Run、删除实体 |
| 会话头部右上角       | 「当前纲目」卡、「课件等你作答」卡、「该复习了」卡、「笔记」卡       |
| 输入框上方         | 交互卡——模型要你确认某事时出现在这里，而不是遮罩弹窗           |
| 工具调用处         | `present_artifact` 的专用视图，课件在这里全屏呈现    |

## 设计立场

**模型是教学流程的唯一主脑，插件只保存事实、执行原子操作。**

插件里没有「第 N 步该干什么」的状态机。大纲的 Workflow、复习计划的期次、课程的走向，全部由模型显式调用工具推进；插件负责校验、加锁、落盘、把结果密封成可读的返回值。

这条线一旦反转——让插件决定教学顺序、模型只负责填内容——课程就会退化成模板，而模板教不了任何有难度的事。

所以画布、浮窗、提醒卡都只**呈现事实**，没有一个按钮会替你推进教学状态。

## 数据在哪

全部在你自己机器的文件系统里，没有数据库、没有云端：

```
<你的工作区>/.dsh/learning/
├── outlines/<大纲 ID>.json          大纲树、工件绑定、根级 Workflow
├── review-plans/<计划 ID>.json      FSRS 卡片与复习期次
└── artifacts/
    ├── lessons/<工件 ID>/index.html
    ├── reviews/<工件 ID>/index.html
    ├── reviews/man.json             临时复习期次（不进长期计划的那种）
    ├── quizzes/<工件 ID>/index.html
    └── …/runs/<Run ID>/
        ├── index.html               创建时冻结的课件副本
        ├── boot.json                创建它的进程标记
        ├── outcome.json             终局：completed 或 aborted
        └── feedback.json            批改载荷
```

笔记单独放：`~/.dsh-vibe-study/notes.json`（可用 `dataDir` 改）。

删掉 `.dsh/learning` 就等于把这门课彻底清空，不会波及工作区里的其他文件。

## 配置

在 DSH 配置档案里给 `dsh-vibe-study` 传配置项即可，全部有默认值：

| 键                       | 默认                                                                 | 说明                                                      |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------- |
| `dataDir`               | `~/.dsh-vibe-study`                                                | 笔记库所在目录                                                 |
| `presentTimeoutMs`      | `1500000`（25 分钟）                                                   | 单次呈现最多等多久。会被强制裁到 25 分钟，因为宿主对单次工具调用有 30 分钟上限，留 5 分钟收尾    |
| `delegationToolNames`   | `subagent`、`subagent_fork`、`subagent_oar`、`ralph`、`spawn_teammate` | 创作子代理不许调用的派工工具名                                         |
| `reviewLearningSteps`   | `['30m', '1h']`                                                    | FSRS 短期学习步。默认值刻意避开了 ts-fsrs 自带的 1m/10m——那会让刚学完的课几分钟后就到期 |
| `reviewRelearningSteps` | `['30m']`                                                          | 评为 again 之后的重学步                                         |

想看关键日志（进入学习、切换大纲、呈现与 Run 终局、子代理归属、路由失败），装 `@deepseek-ai/cordis-plugin-logger-console`，再取消 [cordis.patch.yml](cordis.patch.yml) 里对应段的注释。

## 已知限制

这些都是有意为之的取舍，不是没做完：

- **Run 只在创建它的进程内有效**。DSH 重启后，未终结的 Run 会在下次被读取时惰性记为 aborted，重新呈现即可。Run 本来就是一次作答，接续一个跨越重启的作答没有意义
- **课件在不透明源里运行**。`localStorage`、`sessionStorage`、cookie、IndexedDB 全都不可用，这是 CSP `sandbox` 换来的隔离，课件必须把状态放在内存里
- **创作子代理只允许一级**，且只能创作工件，不能改大纲、复习计划或呈现工件
- **复习到期是被动提醒**：每轮快照注入 + 界面显示，没有后台定时推送
- **跨进程不保留「已读修订」**：同一大纲被多个会话同时编辑时，进程内靠修订号做冲突检测，重启后基线会重置
- **桌面版不支持在外部浏览器打开 Run 页**，请在会话内的 In-band 视图里作答
- **侧边答疑依赖官方 sidechat 插件，且版本需与宿主匹配**。侧边答疑使用官方 `remote.sidechat`（DSH 0.4 服务键为 `remote:sidechat`，DVS 两个键名都支持）与 `dsh-resource://sidechat/session/` 资源协议，但要求 `@deepseek-ai/dsh-client-ui-sidechat` 已安装并启用、版本与宿主一致（DSH 0.3 对应 `0.3.0-rc.x` 版本，DSH 0.4 对应 `0.4.0-rc.x` 版本）；未安装时点击「有问题」会明确提示安装官方侧边对话插件。若该会话还没有开始过任何回合，`remote.sidechat.fork` 会返回 `session/fork-unavailable`，DVS 会提示先发送一条消息再开答疑
- **上游仍是预发布包**：仓库本地开发与 CI 以 `0.3.0-rc.2` 类型基线编译，源码同时适配了 DSH `0.4.0-rc.1` 的运行时差异（`MessageSourceMap` 声明在 `@deepseek-ai/dsh-llm/types`、`workspace.path` 缺失时走 `workspaceRegistry.environments.mainDirectory`、`remote:sidechat` 冒号服务键优先），并已对 `0.4.0-rc.1` 类型包单独做过类型检查与构建验证。后续 0.4 正式版或 0.5 若再改 API 仍需跟进

## 开发

```sh
pnpm install
pnpm typecheck    # 后端与前端两份 tsconfig 各查一遍
pnpm build        # tsc + tsc + tsdown（前端打成一个 lib/client.js）
pnpm smoke        # 冒烟脚本，跑在 lib 构建产物上
```

注意 `lib/` 在 `.gitignore` 里。从 git 直接装必须先在本地 build，否则拿到的是空产物；`prepare` 脚本会在安装时自动补这一步。

CI 跑的就是上面三条（`.github/workflows/ci.yml`，Node 24），因为 `lib/` 不进仓库，构建与冒烟必须在同一次任务里连着跑。

架构、模块职责、关键流程、数据模型、HTTP 契约，都在 [docs/architecture.md](docs/architecture.md)。

## 从 DVL 过来

DVS 与 DVL 包名不同，可以共存，但请只启用一个。

- 数据目录是 `~/.dsh-vibe-study`，笔记需从 `~/.dsh-vibe-learning/notes.json` 手动复制
- 工作区里的 `.dsh/learning` 数据格式兼容，已有的大纲、工件、复习计划可直接沿用
- 版本号从 1.0.0 起算，与 DVL 的 0.5.x 各自独立

## 许可与致谢

MIT，见 [LICENSE.md](LICENSE.md)。

原项目 Vibe Learning 由 Earzu Chan 创作，本分支的骨架来自它，特此致谢。

联系我：<cxuser@foxmail.com>。

DeepSeek Harness 是 DeepSeek 公司的商标。本项目是第三方的 DeepSeek Harness 插件，从未宣称也无意争取什么官方地位，请注意分辨。
