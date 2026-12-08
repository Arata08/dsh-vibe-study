# Vibe Study · 为 DeepSeek Harness 打造的氛围学习插件

一句话：让 AI 在会话里当一个真正的助教——和你共建学习大纲、按节上课、批改作业、安排间隔复习，而它只负责教学，插件负责把事实存好。

设计灵感源于我（Earzu Chan）的个人工作流。

## 它解决什么问题

普通聊天式学习有三个硬伤：聊完就忘、进度只存在上下文里、课程本身没法交互。

Vibe Study（下称 DVS）把这三件事落到文件上：

- **大纲是一棵持久化的树**，进度存在工作区里，换会话、开新窗口都接得上
- **每一课是一个自含的 HTML 工件**，可以有图、有动画、有即时判定的小题
- **每节课的作答是一次 Run**，终局与批改都写进磁盘，之后能翻、能复习、能被 FSRS 排期

## 安装

```sh
dsh plugin --profile web add dsh-vibe-study
dsh web
```

要求 DeepSeek Harness `>=0.2.2-alpha.2 <0.3.0`、Node `>=24.9.0`。

从 git 直接装也可以，但 `lib/` 不进仓库，必须先 `pnpm install && pnpm build` 才有产物；`prepare` 脚本会在安装时自动补这一步。

## 使用

### 进入氛围学习

在任意会话里键入：

```
/learn
```

也可以顺带说明想学什么：

```
/learn 我想系统学一遍线性代数
```

只有执行过 `/learn`，本会话才算进入氛围学习。未进入时插件只会在系统提示词里留一行提醒，模型照常做别的事，拿不到任何 DVS 工具。

再次执行 `/learn` 不会重复进入，只会告诉你当前激活的大纲是哪个。

### 进去之后

进入后，会话的工作区会多出 `.dsh/learning` 目录，界面上会出现：

| 位置 | 是什么 |
|---|---|
| 会话 Tab 里的「学习」 | 大纲树画布、复习计划、小测与课件的列表，可发起呈现、放弃 Run、删除实体 |
| 会话头部右上角 | 「大纲」卡（当前激活的大纲与进度）、「呈现」卡（有课件正在等你作答时亮起，点一下跳到那张课件）、「笔记」卡 |
| 输入框上方 | 交互卡——模型要你确认某事时出现在这里，而不是遮罩弹窗 |
| 工具调用处 | `present_artifact` 的专用视图，课件在这里全屏呈现 |

### 一次典型的学习

1. 模型先问你目标与基础，然后调用 `update_outline` 把大纲树写进磁盘
2. 调用 `activate_outline`，本会话就有了激活大纲
3. 为某一课创作工件：`allocate_artifact` 拿 ID 与路径，再把完整 HTML 写进去，然后 `update_outline_artifact_binding` 绑定
4. `update_outline_workflow` 进入 learning，`present_artifact` 把课件呈现出来并等你作答
5. 你提交后，Run 终结，模型在**对话正文里**批改，再用 `ask_next_step` 问你往哪走
6. 需要长期记的内容，模型建 FSRS 复习计划；到期时快照里会提醒

### 笔记

笔记是插件级数据，不属于任何工作区，按册组织、打标签、分三档权限：

- **AI 看不见**：模型完全读不到，当作不存在
- **AI 只能读**：模型可筛选、可读取，不能改
- **AI 可读写**：模型可改，但每次改都会弹确认框

## 设计立场

**模型是教学流程的唯一主脑，插件只保存事实、执行原子操作。**

所以插件里没有「第 N 步该干什么」的状态机。大纲的 Workflow、复习计划的期次、课程的走向，全部由模型显式调用工具推进；插件负责校验、加锁、落盘、把结果密封成可读的返回值。

这条线一旦反过来——让插件决定教学顺序、模型只负责填内容——课程就会退化成模板，而模板教不了任何有难度的事。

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

| 键 | 默认 | 说明 |
|---|---|---|
| `dataDir` | `~/.dsh-vibe-study` | 笔记库所在目录 |
| `presentTimeoutMs` | `1500000`（25 分钟） | 单次呈现最多等多久。会被强制裁到 25 分钟，因为宿主对单次工具调用有 30 分钟上限，留 5 分钟收尾 |
| `delegationToolNames` | `subagent`、`subagent_fork`、`subagent_oar`、`ralph`、`spawn_teammate` | 创作子代理不许调用的派工工具名 |
| `reviewLearningSteps` | `['30m', '1h']` | FSRS 短期学习步。默认值刻意避开了 ts-fsrs 自带的 1m/10m——那会让刚学完的课几分钟后就到期 |
| `reviewRelearningSteps` | `['30m']` | 评为 again 之后的重学步 |

想看关键日志（进入学习、切换大纲、呈现与 Run 终局、子代理归属、路由失败），装 `@deepseek-ai/cordis-plugin-logger-console`，再取消 [cordis.patch.yml](cordis.patch.yml) 里对应段的注释。

## 已知限制

这些都是有意为之的取舍，不是没做完：

- **Run 只在创建它的进程内有效**。DSH 重启后，未终结的 Run 会在下次被读取时惰性记为 aborted（原因写「进程已重启，本次 Run 随之失效」），重新呈现即可。Run 本来就是一次作答，接续一个跨越重启的作答没有意义
- **课件在不透明源里运行**。`localStorage`、`sessionStorage`、cookie、IndexedDB 全都不可用，这是 CSP `sandbox` 换来的隔离，课件必须把状态放在内存里
- **创作子代理只允许一级**，且只能创作工件，不能改大纲、复习计划或呈现工件
- **复习到期是被动提醒**：每轮快照注入 + 界面显示，没有后台定时推送
- **跨进程不保留「已读修订」**：同一大纲被多个会话同时编辑时，进程内靠修订号做冲突检测，重启后基线会重置
- **桌面版不支持在外部浏览器打开 Run 页**，请在会话内的 In-band 视图里作答
- **上游全是 alpha 包**（`0.2.2-alpha.2`），上游一旦改 API 就会连带出问题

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

## 许可与致谢

MIT，见 [LICENSE.md](LICENSE.md)。

本项目属于 [LinuxDo 社区](https://linux.do/) 共建项目，社区里还有很多更带派的项目和小伙伴，欢迎前往。

联系我：contact@earzuchan.me。

DeepSeek Harness 是 DeepSeek 公司的商标。本项目是第三方的 DeepSeek Harness 插件，从未宣称也无意争取什么官方地位，请注意分辨。
