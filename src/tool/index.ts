import type {Context} from '@deepseek-ai/cordis'
import type {Agent} from '@deepseek-ai/dsh-agent'
import type {ContentBlock} from '@deepseek-ai/dsh-llm'
import type {JsonValue} from '../shared/json.ts'
import {defineTool, ToolArgsError, type GenericCallView, type ToolDefinition} from '@deepseek-ai/dsh-tools'
import type {LearningAudience, LearningService} from '../core/index.ts'
import {lessonExits} from '../core/outline.ts'
import {LEARNING_ARTIFACT_PATH_PATTERN} from '../core/files.ts'
import type {ArtifactKind} from '../shared/artifacts.ts'
import type {OutlineNode, OutlinePhase, ReviewRating} from '../shared/model.ts'
import {translateDynamicLabel, translateFixedLabel} from '../shared/interaction-labels.ts'

interface ConfirmAnswer { readonly confirmed: boolean; readonly custom?: string }

async function confirmWrite(learning: LearningService, agent: Agent, title: string, detail: unknown, signal?: AbortSignal): Promise<ConfirmAnswer> {
    try {
        const content = typeof detail === 'string' ? {kind: 'markdown' as const, text: detail} : {kind: 'json' as const, value: detail as JsonValue}
        const lang = learning.aiLanguage()
        const labels = lang === 'en'
            ? {ok: 'Confirm', okDesc: 'Allow this write', cancel: 'Cancel', cancelDesc: 'Cancel this write'}
            : {ok: '确认', okDesc: '允许本次写入', cancel: '取消', cancelDesc: '放弃本次写入'}

        const answer = await learning.interactions.ask({agent, title: translateDynamicLabel(title, lang), content, options: [{id: 'confirm', label: labels.ok, description: labels.okDesc}, {id: 'cancel', label: labels.cancel, description: labels.cancelDesc}], signal})

        return {confirmed: answer.optionId === 'confirm'}
    } catch {
        return {confirmed: false, custom: learning.aiLanguage() === 'en' ? `Error asking user "${title}"` : `系统提问用户 ${title} 时出错`}
    }
}

function genericCard(title: string, kind: 'read' | 'other', rawInput?: unknown): GenericCallView {
    return {card: 'generic', title, kind, ...(rawInput === undefined ? {} : {rawInput})}
}

function textBlocks(value: unknown): ContentBlock[] {
    return [{type: 'text', text: JSON.stringify(value)}]
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

const KIND_SCHEMA = {type: 'string', required: true, enum: ['lesson', 'review', 'quiz']} as const
const ARTIFACT_ID_SCHEMA = {type: 'string', required: true, description: '工件 ID，由 allocate_artifact 分配'} as const
const FREE_OBJECT = {type: 'object', required: true, additionalProperties: true} as const
const FREE_JSON = {type: 'json'} as const
const RATING_SCHEMA = {type: 'string', required: true, enum: ['again', 'hard', 'good', 'easy']} as const
const ERROR_OUTCOME = {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'error'}, detail: {type: 'string', required: true}}} as const
const OUTLINE_TREE_EXAMPLES: JsonValue = [
    [{kind: 'group', title: '基础篇', children: [{kind: 'lesson', title: '第一课'}, {kind: 'lesson', title: '第二课'}]}, {kind: 'lesson', title: '总结'}],
    // 支线示例：第二课答疑后从它岔出一条支线，支线自己是这条分支的第一课，可以接着往下长
    [{kind: 'group', title: '基础篇', children: [{kind: 'lesson', title: '第一课'}, {kind: 'lesson', title: '第二课', children: [{kind: 'lesson', title: '支线：第二课的追问', children: [{kind: 'lesson', title: '支线下一课'}]}]}, {kind: 'lesson', title: '第三课（主线）'}]}],
]
// 必须是显式数组 schema：作者侧的 `type: 'json'` 编译到模型侧只剩 description/examples、没有 `type: 'array'` 约束，
// 模型（如 hy4.1-flash）就会把树序列化成 JSON 字符串传入，随后在运行时被「tree 必须是数组」拒绝
const OUTLINE_TREE_SCHEMA = {type: 'array', required: true, items: {type: 'object', additionalProperties: true}, description: '嵌套 OutlineNode 数组。分组节点：{id?: string, kind: "group", title: string, description?: string, children: OutlineNode[]}；课程节点：{id?: string, kind: "lesson", title: string, description?: string, children?: OutlineNode[]}。课程节点的 children 是从这一课岔出去的分支，**每一个孩子都是一条独立分支的第一课**，而不是「原来的下一课」：主线的顺序由同一个分组里的兄弟课时决定，跟 children 无关。因此答疑后要加支线时，把支线课时放进当前课程的 children，它就成为一条并列的分支主线；支线自己还能再挂 children 继续往下长，那是这条分支内部的下一课。只挂一个孩子也同样是分支，不会被当成主线里的顺序课时。学哪条由 update_outline_workflow 的 current_lesson_id 决定。更新已有大纲时先读取原大纲，并保留每个既有节点的原 id；只有新节点可以省略 id，由系统生成。tree 只描述标题、说明和拓扑，不得传入 artifactId、artifactBindings、artifact_bindings、workflow、state、parentId 或 order。工件绑定必须使用 update_outline_artifact_binding。', examples: OUTLINE_TREE_EXAMPLES} as const

// 工具按会话角色声明：根学习会话拿全套，创作子代理只拿创作与只读工具
const ROOT: readonly LearningAudience[] = ['root']
const AUTHORING: readonly LearningAudience[] = ['root', 'author']
// 只读角色拿的：能看大纲、能读笔记、能查某次作答的终局，但改不了任何东西
const READONLY: readonly LearningAudience[] = ['root', 'author', 'tutor']

// 每个代理一份工具授予：按角色收紧它能看到的 DVS 工具
interface ToolGrant {
    readonly audience: LearningAudience
    readonly dispose: () => void
}

// 工具安装器：按角色把工具发给各代理，角色变了可以重发
export interface LearningTools {
    /** 按各代理当前的角色重发工具；若宿主移除了注册，按需重新注册 */
    refresh(): void
    /** 撤销全部授予并摘掉监听 */
    dispose(): void
}

export function installLearningTools(ctx: Context, learning: LearningService): LearningTools {
    // 0.3.0 起工具不再带 when 条件：可见范围改由各代理的作用域限制表达，越权调用由守卫兜底
    const definitions: {readonly audiences: readonly LearningAudience[], readonly tool: ToolDefinition}[] = []
    const withLocalizedPresentCall = (base: ToolDefinition): ToolDefinition => {
        const presentCall = base.presentCall
        if (presentCall === undefined) return base
        return {
            ...base,
            presentCall: ((args: unknown) => {
                const view = presentCall(args)
                if (view === null || typeof view !== 'object' || typeof (view as {title?: unknown}).title !== 'string') return view
                return {...view, title: translateFixedLabel((view as {title: string}).title, learning.aiLanguage())}
            }) as typeof presentCall,
        }
    }
    const register = (audiences: readonly LearningAudience[], tool: ToolDefinition): void => {
        definitions.push({audiences, tool: withLocalizedPresentCall(guardArgs(tool))})
    }

    register(AUTHORING, defineTool({
        name: 'allocate_artifact',
        description: `为一个新学习工件分配随机 artifact_id 与落盘路径（<workspace>/${LEARNING_ARTIFACT_PATH_PATTERN}）。拿到 path 后用通用的文件写入工具把完整自含 HTML 写进去；不要自己编造 ID。本工具只建目录，不写文件、不绑定。`,
        parameters: {kind: {...KIND_SCHEMA, description: '工件类型'}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, artifact_id: {type: 'string', required: true}, path: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {kind: ArtifactKind}, exec) {
            const agent = requireAgent(exec)
            try {
                const allocated = await learning.allocateArtifact(requireCwd(agent), args.kind)
                return {outcome: 'succeeded' as const, artifact_id: allocated.artifactId, path: allocated.path}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard(`分配 ${String(args.kind)} 工件`, 'other')
    }))

    register(ROOT, defineTool({
        name: 'present_artifact',
        description: `在会话内呈现一个已存在的学习工件并等待本次 Run 终局。工件须位于 <workspace>/${LEARNING_ARTIFACT_PATH_PATTERN}。本工具只创建或复用 Run、取得 In-band 占用并等待；绝不改变大纲 Workflow 或复习计划。等待超时或调用中断不会终结 Run。`,
        parameters: {kind: {...KIND_SCHEMA, description: '工件类型'}, path: {type: 'string', required: true, description: '工件 index.html 的绝对路径'}, run_id: {type: 'string', description: '仅在接管一个既有 Active Run 时提供'}},
        output: {
            schema: {oneOf: [
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'completed'}, run_id: {type: 'string', required: true}, payload: FREE_JSON, presentation: FREE_JSON}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'aborted'}, run_id: {type: 'string', required: true}, reason: {type: 'string'}, presentation: FREE_JSON}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, enum: ['timed-out', 'interrupted']}, run_id: {type: 'string', required: true}, presentation: FREE_JSON}},
                ERROR_OUTCOME
            ]},
            render: (_args, value) => textBlocks(value),
            presentationMeta: (_args, value) => 'presentation' in value ? value.presentation ?? null : null
        },
        async execute(args: {kind: ArtifactKind; path: string; run_id?: string}, exec) {
            const agent = requireAgent(exec)

            const presented = await learning.presentArtifact(agent, args.kind, args.path, exec.callId, exec.signal, args.run_id)

            if (presented.outcome.outcome === 'error') return presented.outcome
            const presentation = presented.descriptor as unknown as JsonValue
            if (presented.outcome.outcome === 'completed') return {outcome: 'completed' as const, run_id: presented.outcome.runId, payload: presented.outcome.payload as JsonValue, presentation}
            if (presented.outcome.outcome === 'aborted') return {outcome: 'aborted' as const, run_id: presented.outcome.runId, ...(presented.outcome.reason === undefined ? {} : {reason: presented.outcome.reason}), presentation}

            return {outcome: presented.outcome.outcome, run_id: presented.outcome.runId, presentation}
        },
        presentCall: args => genericCard(`呈现 ${String(args.kind)} 工件`, 'other', args.path)
    }))

    register(READONLY, defineTool({
        name: 'get_run_outcome',
        description: '读取指定 Run 的持久终局。没有 outcome.json 时返回 active；不会创建或终结 Run。',
        parameters: {kind: KIND_SCHEMA, artifact_id: ARTIFACT_ID_SCHEMA, run_id: {type: 'string', required: true, description: 'Run ID'}},
        output: {
            schema: {oneOf: [
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'active'}, run_id: {type: 'string', required: true}}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'completed'}, run_id: {type: 'string', required: true}, payload: FREE_JSON}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'aborted'}, run_id: {type: 'string', required: true}, reason: {type: 'string'}}},
                ERROR_OUTCOME
            ]},
            render: (_args, value) => textBlocks(value)
        },
        async execute(args: {kind: ArtifactKind; artifact_id: string; run_id: string}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                const ref = {cwd, kind: args.kind, artifactId: args.artifact_id, runId: args.run_id}
                if (!await learning.runs.exists(ref)) return {outcome: 'error' as const, detail: `Run 不存在：${args.run_id}`}
                const outcome = await learning.runs.outcome(ref)
                if (outcome === null) return {outcome: 'active' as const, run_id: args.run_id}
                return outcome.state === 'completed' ? {outcome: 'completed' as const, run_id: args.run_id, payload: outcome.payload as JsonValue} : {outcome: 'aborted' as const, run_id: args.run_id, ...(outcome.reason === undefined ? {} : {reason: outcome.reason})}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('读取 Run 终局', 'read', args.run_id)
    }))

    register(ROOT, withJsonStringCompat(defineTool({
        name: 'save_feedback',
        description: '为一个已 completed 的 Run 保存不透明批改载荷。不要复述完整题干，使用题号或简短引用定位。',
        parameters: {kind: KIND_SCHEMA, artifact_id: ARTIFACT_ID_SCHEMA, run_id: {type: 'string', required: true}, feedback: {...FREE_OBJECT, description: '任意 JSON 批改载荷（JSON 对象，须包含 score 与 comment）'}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, run_id: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {kind: ArtifactKind; artifact_id: string; run_id: string; feedback: JsonValue}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                await learning.saveFeedback({cwd, kind: args.kind, artifactId: args.artifact_id, runId: args.run_id}, args.feedback)
                return {outcome: 'succeeded' as const, run_id: args.run_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('保存批改', 'other', args.run_id)
    }), 'feedback', 'object'))

    register(READONLY, defineTool({
        name: 'get_outline',
        description: '读取一个大纲的完整树、其 Workflow 状态、其工件绑定情况。',
        parameters: {outline_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'found'}, outline: FREE_OBJECT}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'not-found'}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                const outline = await learning.readOutline(requireCwd(agent), args.outline_id)
                if (outline === null) return {outcome: 'not-found' as const}

                learning.markOutlineRead(agent, requireCwd(agent), outline)
                return {outcome: 'found' as const, outline: outline as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('读取大纲', 'read', args.outline_id)
    }))

    // TIPS：工具，更新大纲
    // 这里刻意不弹确认框：大纲只是「打算学什么」的骨架，写错了随时能再 update 一次，
    // 不像笔记那样承载用户自己的文字。少一次弹窗，进入学习的路就少一次卡顿
    register(ROOT, withJsonStringCompat(defineTool({
        name: 'update_outline',
        description: '创建或更新树形大纲的标题、说明和拓扑，不设置工件绑定，也不改变根级 Workflow。outline_id，如是更新原有大纲则必须传入其，而新建大纲时也须显式传入 null。更新前先调用 get_outline，并保留既有节点 ID。本工具直接落盘，不会询问用户确认。',
        parameters: {outline_id: {required: true, description: '必须明确选择操作：传 null 表示新建大纲；传入原有大纲 ID 表示更新该大纲。更新时不得省略、伪造或改写 ID；传入不存在的 ID 会返回错误。', oneOf: [{type: 'string'}, {type: 'null'}]}, title: {type: 'string', required: true}, tree: OUTLINE_TREE_SCHEMA},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, outline: FREE_OBJECT}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string | null; title: string; tree: JsonValue}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                if (!Array.isArray(args.tree)) return {outcome: 'error' as const, detail: 'tree 必须是数组，形如 [{"kind":"lesson","title":"第一课"}]'}

                const outline = await learning.normalizeOutline(cwd, {title: args.title, tree: args.tree as unknown as OutlineNode[]}, args.outline_id)
                const saved = await learning.saveOutline(cwd, outline, agent)
                return {outcome: 'succeeded' as const, outline: saved as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard(args.outline_id === null ? '创建大纲' : '更新大纲', 'other', args.title)
    }), 'tree', 'array'))

    // 绑定只是把已存在的工件挂到课程上，可随时解除，不写用户内容，因此不弹确认框
    register(ROOT, defineTool({
        name: 'update_outline_artifact_binding',
        description: '设置或解除大纲课程节点的 Lesson Artifact 绑定。outline_id 和 lesson_id 必须传入原有 ID；artifact_id 传工件 ID 表示绑定，传 null 表示解除绑定。本工具不改变 tree 或 Workflow，也不询问用户确认，调用即生效。',
        parameters: {outline_id: {type: 'string', required: true, description: '目标大纲的原有 ID'}, lesson_id: {type: 'string', required: true, description: '目标课程节点的原有 ID，必须指向 kind 为 lesson 的节点'}, artifact_id: {required: true, description: '传入已存在的 Lesson Artifact ID 进行绑定；传 null 解除该课程的绑定。', oneOf: [{type: 'string'}, {type: 'null'}]}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, outline: FREE_OBJECT}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string; lesson_id: string; artifact_id: string | null}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                const outline = await learning.readOutline(cwd, args.outline_id)
                if (outline === null) return {outcome: 'error' as const, detail: `大纲不存在：${args.outline_id}`}
                const updated = await learning.updateOutlineArtifactBinding(cwd, args.outline_id, args.lesson_id, args.artifact_id, agent)
                return {outcome: 'succeeded' as const, outline: updated as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard(args.artifact_id === null ? '解除课程工件绑定' : '绑定课程工件', 'other', args.lesson_id)
    }))

    // TIPS：工具，大纲工作流（状态机）状态更新
    register(ROOT, defineTool({
        name: 'update_outline_workflow',
        description: '显式迁移大纲根级 Workflow。开始课程、进入 QA、结束 QA 或完成大纲都必须由模型调用；本工具与 Present/Run 无隐式联系。结束 QA 时会询问用户确认。',
        parameters: {outline_id: {type: 'string', required: true}, phase: {type: 'string', required: true, enum: ['not-started', 'learning', 'qa', 'completed']}, current_lesson_id: {type: 'string', description: '进入 learning 时的课程节点 ID'}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, outline: FREE_OBJECT}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'confirmed'}, outline: FREE_OBJECT}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'cancelled'}, detail: {type: 'string'}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string; phase: OutlinePhase; current_lesson_id?: string}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                const before = await learning.readOutline(cwd, args.outline_id)
                if (before === null) return {outcome: 'error' as const, detail: `大纲不存在：${args.outline_id}`}
                const requiresConfirmation = before.workflow.phase === 'qa' && (args.phase === 'learning' || args.phase === 'completed')
                if (requiresConfirmation) {
                    const answer = await confirmWrite(learning, agent, args.phase === 'completed' ? `结束「${before.title}」？` : `结束本课并进入下一课「${args.current_lesson_id ?? ''}」？`, {from: before.workflow, to: {phase: args.phase, currentLessonId: args.current_lesson_id ?? null}}, exec.signal)
                    if (!answer.confirmed) return {outcome: 'cancelled' as const, ...(answer.custom === undefined ? {} : {detail: answer.custom})}
                }
                const outline = await learning.updateOutlineWorkflow(cwd, args.outline_id, args.phase, args.current_lesson_id ?? null, agent)
                return {outcome: requiresConfirmation ? 'confirmed' as const : 'succeeded' as const, outline: outline as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('更新大纲 Workflow', 'other', args.outline_id)
    }))

    // 记下已经提议过小测的分组：提议过一次就不再重复问，用户拒绝也算提议过
    register(ROOT, defineTool({
        name: 'mark_group_quizzed',
        description: '记下一个已经提议过小测的分组，之后不再重复提议。分组下所有课程学完之后提议一次小测，无论用户接受还是拒绝，都调用本工具标记该分组；用户只是说稍后再说则不要标记。本工具只写 Workflow 的 quizzedGroupIds，不改变阶段、当前课程或已完成课程。',
        parameters: {outline_id: {type: 'string', required: true, description: '目标大纲的原有 ID'}, group_ids: {type: 'array', required: true, description: '已经提议过小测的分组节点 ID 数组', items: {type: 'string'}}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, outline: FREE_OBJECT}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string; group_ids: string[]}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                const outline = await learning.markGroupsQuizzed(cwd, args.outline_id, args.group_ids, agent)
                return {outcome: 'succeeded' as const, outline: outline as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('标记分组小测已提议', 'other', args.group_ids.join('、'))
    }))

    register(ROOT, defineTool({
        name: 'activate_outline',
        description: '切换当前会话激活的大纲，只写 session projection。',
        parameters: {outline_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, outline_id: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                await learning.changeCurrentSessionOutline(agent, args.outline_id)
                return {outcome: 'succeeded' as const, outline_id: args.outline_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('激活大纲', 'other', args.outline_id)
    }))

    // 问答之后的下一步：没问题就继续往前走，有问题就当场提问并从这一节岔出一条支线
    // 选项按大纲实况动态生成：这一课在支线上就给「回主线」，支线还有下一课就给「继续这条支线」，
    // 免得模型自己发挥出「推荐加支线」「重写这一节」等一堆等权重的选项
    register(ROOT, defineTool({
        name: 'ask_next_step',
        description: `一节课程批改完、进入 qa 之后，用它问用户接下来怎么走。不用等用户先提问题 —— 没人提问反而更需要问，否则回合会空着结束。

走向有三种，工具会按大纲实况挑出适用的：\`next\` 表示用户没有其他问题、继续往前走（在支线上就是这条支线的下一节）；\`back-to-main\` 表示这一课在支线上、用户要回主线；\`ask\` 表示用户还有问题，此时用户在输入框里写下问题，本工具把问题原样带回来给你。用户写了问题时，你要针对那个问题继续答疑，并按需要从当前课程岔出一条支线课时。

调用前先确保：完整批改已经写在对话正文里（逐题说明、作业点评、下一步建议），且 save_feedback 已完成。用户要先读到批改，才知道自己懂没懂、该追问还是往下走；只给 score 与 comment 不算批改。本工具不改变任何大纲或 Workflow，只负责取回用户的决定。`,
        parameters: {outline_id: {type: 'string', required: true, description: '当前大纲 ID'}, lesson_id: {type: 'string', required: true, description: '刚批改完的那节课的 ID'}, lesson_title: {type: 'string', description: '刚批改完的那节课标题，用于对话框标题'}, question_label: {type: 'string', description: '输入框上方的引导语，默认「有什么想问的？」'}, question_placeholder: {type: 'string', description: '输入框占位文字'}},
        output: {
            schema: {oneOf: [
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'next'}, target_lesson_id: {type: 'string'}, target_lesson_title: {type: 'string'}}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'back-to-main'}, target_lesson_id: {type: 'string'}, target_lesson_title: {type: 'string'}}},
                {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'ask'}, question: {type: 'string', required: true}}},
                ERROR_OUTCOME
            ]},
            render: (_args, value) => textBlocks(value)
        },
        async execute(args: {outline_id: string; lesson_id: string; lesson_title?: string; question_label?: string; question_placeholder?: string}, exec) {
            const agent = requireAgent(exec)
            try {
                const outline = await learning.readOutline(requireCwd(agent), args.outline_id)
                if (outline === null) return {outcome: 'error' as const, detail: `大纲不存在：${args.outline_id}`}

                const exits = lessonExits(outline, args.lesson_id)
                if (exits === null) return {outcome: 'error' as const, detail: `课程不在该大纲里：${args.lesson_id}`}

                const options: Array<{id: string; label: string; description: string}> = []
                const en = learning.aiLanguage() === 'en'
                // 这一课岔出过支线：给一个明确入口，否则用户只能靠「提问」绕过去
                const branch = exits.branches[0]
                if (branch !== undefined) options.push({id: 'branch', label: en ? 'Take this branch' : '走这条支线', description: en ? `Branch: ${branch.title}` : `支线：${branch.title}`})
                if (exits.next !== null) options.push({id: 'next', label: en ? (exits.onBranch ? 'Continue this branch' : 'Next lesson') : (exits.onBranch ? '继续这条支线' : '进入下一节'), description: en ? `Next: ${exits.next.title}` : `下一节：${exits.next.title}`})
                if (exits.backToMain !== null) options.push({id: 'back-to-main', label: en ? 'Back to main line' : '回主线', description: en ? `Main line: ${exits.backToMain.title}` : `回主线：${exits.backToMain.title}`})
                // 走到头时也得给个明确出路，不能只剩「提问」
                if (options.length === 0) options.push({id: 'next', label: en ? 'Finish this course' : '结束这门课', description: en ? 'No further lessons' : '没有后续课时了'})
                options.push({id: 'ask', label: en ? 'Ask' : '提问', description: en ? 'Write your question below' : '写下来，我针对这个问题讲'})

                // 卡片里再带一份刚保存的批改摘要：用户得先看见自己考得怎么样，才谈得上决定追问还是下一节
                const boundArtifactId = outline.artifactBindings[args.lesson_id]
                const verdict = boundArtifactId === undefined ? undefined : (await learning.runs.list('lesson', boundArtifactId, requireCwd(agent))).find(run => run.verdict !== undefined)?.verdict
                const gradeLine = verdict === undefined ? '' : en ? `**Grading: ${verdict.score === undefined ? '' : `${verdict.score} pts · `}${verdict.comment ?? ''}**\n\n` : `**本次批改：${verdict.score === undefined ? '' : `${verdict.score} 分 · `}${verdict.comment ?? ''}**\n\n`
                const hint = en
                    ? (options.length === 2 ? 'Read the grading above first. Write any questions below and I will explain them; if you are ready, continue from here.' : 'Read the grading above first. Write any questions below to branch a side lesson from here, or move forward when you are ready.')
                    : (options.length === 2 ? '先看上面那段批改：还有想问的就写下来，我会针对它讲；觉得懂了就到这儿。' : '先看上面那段批改：还有想问的就写下来，我会针对它讲，并从这一节为你岔出一条支线；觉得懂了就继续往前走。')
                const answer = await learning.interactions.ask({
                    agent,
                    title: args.lesson_title === undefined ? (en ? 'Next step' : '接下来') : en ? `Finished "${args.lesson_title}" — what next?` : `「${args.lesson_title}」讲完了，接下来怎么走？`,
                    content: {kind: 'markdown', text: `${gradeLine}${hint}`},
                    options,
                    allowCustom: true,
                    customLabel: args.question_label ?? (en ? 'Any questions?' : '有什么想问的？'),
                    customPlaceholder: args.question_placeholder ?? (en ? 'Write your question here, then click Ask' : '把问题写在这里，然后点「提问」'),
                    signal: exec.signal,
                })

                if (answer.optionId === 'ask') return {outcome: 'ask' as const, question: answer.custom ?? ''}
                if (answer.optionId === 'branch' && branch !== undefined) return {outcome: 'next' as const, target_lesson_id: branch.id, target_lesson_title: branch.title}
                if (answer.optionId === 'back-to-main' && exits.backToMain !== null) return {outcome: 'back-to-main' as const, target_lesson_id: exits.backToMain.id, target_lesson_title: exits.backToMain.title}

                // 选「进入下一节」但确实没有下一节：这是最后一课，交回空走向由模型收尾
                return exits.next === null ? {outcome: 'next' as const} : {outcome: 'next' as const, target_lesson_id: exits.next.id, target_lesson_title: exits.next.title}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('询问下一步', 'other', args.lesson_title)
    }))

    register(AUTHORING, defineTool({
        name: 'get_review_plan',
        description: '读取一个课程的复习计划、当前 FSRS 状态和全部正式复习期次。',
        parameters: {plan_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'found'}, plan: FREE_OBJECT}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'not-found'}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {plan_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                const plan = await learning.reviewPlansFor(requireCwd(agent)).read(args.plan_id)
                return plan === null ? {outcome: 'not-found' as const} : {outcome: 'found' as const, plan: plan as unknown as Record<string, JsonValue>}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('读取复习计划', 'read', args.plan_id)
    }))

    register(ROOT, defineTool({
        name: 'update_review_plan',
        description: '创建或结算复习计划。plan_id 显式传 null 时，根据 rating 创建没有初始复习期次的新计划；传已有计划 ID 时，必须存在唯一已绑定且已完成批改的 active round，工具会结算它并由 Core 计算新的 FSRS 状态。',
        parameters: {plan_id: {required: true, oneOf: [{type: 'string'}, {type: 'null'}]}, outline_id: {type: 'string', description: '创建计划时必填'}, lesson_id: {type: 'string', description: '创建计划时必填'}, rating: RATING_SCHEMA},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'confirmed'}, plan_id: {type: 'string', required: true}, due_at: {type: 'string', required: true}, mode: {type: 'string', required: true, enum: ['create', 'complete']}}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'cancelled'}, detail: {type: 'string'}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {plan_id: string | null; outline_id?: string; lesson_id?: string; rating: ReviewRating}, exec) {
            const agent = requireAgent(exec)
            const cwd = requireCwd(agent)
            try {
                const creating = args.plan_id === null
                if (creating && (args.outline_id === undefined || args.lesson_id === undefined)) return {outcome: 'error' as const, detail: '创建复习计划必须提供 outline_id 和 lesson_id'}
                const answer = await confirmWrite(learning, agent, creating ? `为课程「${args.lesson_id ?? ''}」创建复习计划？` : `结算复习计划「${args.plan_id}」的当前期次？`, {rating: args.rating}, exec.signal)
                if (!answer.confirmed) return {outcome: 'cancelled' as const, ...(answer.custom === undefined ? {} : {detail: answer.custom})}
                if (creating) {
                    const prepared = await learning.createReviewPlan(cwd, {outlineId: args.outline_id as string, lessonId: args.lesson_id as string, rating: args.rating})
                    await learning.saveReviewPlan(cwd, prepared)
                    return {outcome: 'confirmed' as const, plan_id: prepared.plan.id, due_at: prepared.dueAt, mode: 'create' as const}
                }
                const plan = await learning.completeReviewPlan(cwd, args.plan_id as string, args.rating)
                return {outcome: 'confirmed' as const, plan_id: plan.id, due_at: String(plan.card.due), mode: 'complete' as const}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard(args.plan_id === null ? '创建复习计划' : '结算复习计划', 'other', args.plan_id ?? args.lesson_id)
    }))

    register(ROOT, defineTool({
        name: 'claim_review_plan_round',
        description: '取得一个正式复习计划的唯一 active round。计划到期时可直接取得，未到期必须显式传 force=true；已有 active round 时直接返回它。',
        parameters: {plan_id: {type: 'string', required: true}, force: {type: 'boolean'}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, plan_id: {type: 'string', required: true}, round_id: {type: 'string', required: true}, state: {type: 'string', required: true, const: 'active'}, started_at: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {plan_id: string; force?: boolean}, exec) {
            const agent = requireAgent(exec)
            try {
                const claimed = await learning.claimReviewPlanRound(requireCwd(agent), args.plan_id, args.force === true)
                return {outcome: 'succeeded' as const, plan_id: args.plan_id, round_id: claimed.round.id, state: 'active' as const, started_at: claimed.round.startedAt}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('取得正式复习期次', 'other', args.plan_id)
    }))

    register(ROOT, defineTool({
        name: 'claim_temporary_review_plan_round',
        description: '为已经学完的课程创建一个由 man.json 托管的临时复习期次。man.json 可以同时托管多个临时期次。',
        parameters: {outline_id: {type: 'string', required: true}, lesson_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, temporary_round_id: {type: 'string', required: true}, started_at: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {outline_id: string; lesson_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                const claimed = await learning.claimTemporaryReviewPlanRound(requireCwd(agent), args.outline_id, args.lesson_id)
                return {outcome: 'succeeded' as const, temporary_round_id: claimed.round.id, started_at: claimed.round.startedAt}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('取得临时复习期次', 'other', args.lesson_id)
    }))

    register(ROOT, defineTool({
        name: 'update_review_plan_round_artifact_binding',
        description: '更新正式复习计划指定期次的 Review Artifact 绑定。期次必须 active，工件必须是 Review Artifact。',
        parameters: {review_plan_id: {type: 'string', required: true}, round_id: {type: 'string', required: true}, artifact_id: ARTIFACT_ID_SCHEMA},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, review_plan_id: {type: 'string', required: true}, round_id: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {review_plan_id: string; round_id: string; artifact_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                await learning.updateReviewPlanRoundArtifactBinding(requireCwd(agent), args.review_plan_id, args.round_id, args.artifact_id)
                return {outcome: 'succeeded' as const, review_plan_id: args.review_plan_id, round_id: args.round_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('更新正式复习期次工件绑定', 'other', args.round_id)
    }))

    register(ROOT, defineTool({
        name: 'update_temporary_review_plan_round_artifact_binding',
        description: '更新 man.json 中指定临时复习期次的 Review Artifact 绑定。',
        parameters: {temporary_round_id: {type: 'string', required: true}, artifact_id: ARTIFACT_ID_SCHEMA},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, temporary_round_id: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {temporary_round_id: string; artifact_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                await learning.updateTemporaryReviewPlanRoundArtifactBinding(requireCwd(agent), args.temporary_round_id, args.artifact_id)
                return {outcome: 'succeeded' as const, temporary_round_id: args.temporary_round_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('更新临时复习期次工件绑定', 'other', args.temporary_round_id)
    }))

    register(ROOT, defineTool({
        name: 'adopt_temporary_review_plan_round',
        description: '将 man.json 中已经绑定 Review Artifact、且已有 completed Run 与 feedback 的临时复习期次纳入匹配的正式复习计划。',
        parameters: {temporary_round_id: {type: 'string', required: true}, review_plan_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'succeeded'}, temporary_round_id: {type: 'string', required: true}, review_plan_id: {type: 'string', required: true}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {temporary_round_id: string; review_plan_id: string}, exec) {
            const agent = requireAgent(exec)
            try {
                await learning.adoptTemporaryReviewPlanRound(requireCwd(agent), args.temporary_round_id, args.review_plan_id)
                return {outcome: 'succeeded' as const, temporary_round_id: args.temporary_round_id, review_plan_id: args.review_plan_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('纳入临时复习期次', 'other', args.temporary_round_id)
    }))

    register(READONLY, defineTool({
        name: 'filter_notes',
        description: '按标签筛选模型可读的笔记，可再按纲目收窄。当前工作区由会话隐含。',
        parameters: {tags: {type: 'array', required: true, items: {type: 'string'}}, outline_id: {type: 'string'}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'found'}, ids: {type: 'array', required: true, items: {type: 'string'}}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {tags: string[]; outline_id?: string}, exec) {
            try {
                requireCwd(requireAgent(exec))
                return {outcome: 'found' as const, ids: learning.notes.filterForModel(args.tags, args.outline_id)}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: () => genericCard('筛选笔记', 'read')
    }))

    register(READONLY, defineTool({
        name: 'get_note',
        description: '读取一条模型可读笔记。',
        parameters: {note_id: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'not-found'}}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'found'}, note: FREE_OBJECT}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {note_id: string}, exec) {
            try {
                requireCwd(requireAgent(exec))
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }

            const note = learning.notes.modelReadable(args.note_id)
            return note === undefined ? {outcome: 'not-found' as const} : {outcome: 'found' as const, note: note as unknown as Record<string, JsonValue>}
        },
        presentCall: args => genericCard('读取笔记', 'read', args.note_id)
    }))

    register(ROOT, defineTool({
        name: 'update_note',
        description: '更新一条允许模型写入的笔记，工具会自行询问用户确认。',
        parameters: {note_id: {type: 'string', required: true}, markdown: {type: 'string', required: true}},
        output: {schema: {oneOf: [{type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'confirmed'}, note_id: {type: 'string', required: true}}}, {type: 'object', additionalProperties: false, properties: {outcome: {type: 'string', required: true, const: 'cancelled'}, detail: {type: 'string'}}}, ERROR_OUTCOME]}, render: (_args, value) => textBlocks(value)},
        async execute(args: {note_id: string; markdown: string}, exec) {
            const agent = requireAgent(exec)
            requireCwd(agent)
            const note = learning.notes.modelReadable(args.note_id)
            if (note === undefined) return {outcome: 'error' as const, detail: '笔记不存在或模型不可读'}
            if (note.access !== 'readwrite') return {outcome: 'error' as const, detail: '该笔记不允许模型写入'}
            const answer = await confirmWrite(learning, agent, `更新笔记「${note.title}」？`, args.markdown.slice(0, 500), exec.signal)
            if (!answer.confirmed) return {outcome: 'cancelled' as const, ...(answer.custom === undefined ? {} : {detail: answer.custom})}
            try {
                await learning.notes.updateNote(args.note_id, {markdown: args.markdown})
                return {outcome: 'confirmed' as const, note_id: args.note_id}
            } catch (error: unknown) {
                return {outcome: 'error' as const, detail: errorText(error)}
            }
        },
        presentCall: args => genericCard('更新笔记', 'other', args.note_id)
    }))

    // 全局注册一次：所有代理都从这一份定义取用，各代理再按角色收紧自己看得到的范围
    // 0.2 的宿主仍要求 register(def, {when})，0.3 移除了 when：两代都认的写法是
    // 不传 when，靠各代理的作用域限制表达可见范围、靠守卫表达硬约束
    const disposers: Array<() => void> = []
    for (const item of definitions) disposers.push(ctx.tools.register(item.tool))

    const byName = new Map(definitions.map(item => [item.tool.name, item]))

    // 可见范围只是提示，守卫才是硬约束：角色不对的代理即便硬调也调不动
    const offGuard = ctx.tools.guard(exec => {
        const item = byName.get(exec.name)
        if (item === undefined || exec.agent === undefined) return undefined
        return item.audiences.includes(learning.audienceOf(exec.agent)) ? undefined : '这个工具不在你当前的角色权限内'
    })

    // 按角色发工具：角色变了就换一批限制，保证代理看到的工具与它的角色一致
    const grants = new Map<Agent, ToolGrant>()

    // 宿主每次 register/restrict/dispose 都通过 ScopedLayers.effect 同步发出 tools/change。
    // 本插件的 refresh 与角色限制重建本身也会改作用域，必须屏蔽自己引起的 tools/change，
    // 否则 tools/change -> refresh -> restrict -> tools/change 会无限递归卡死宿主。
    let syncing = false
    const withSync = (fn: () => void): void => {
        if (syncing) return
        syncing = true
        try {
            fn()
        } finally {
            syncing = false
        }
    }

    const applyRestriction = (agent: Agent, audience: LearningAudience): ToolGrant => {
        const denied = definitions.filter(item => !item.audiences.includes(audience)).map(item => item.tool.name)
        // 作用域限制只收紧可见范围：宿主若不支持按代理作用域，这一层会失败，守卫仍会拦下越权调用
        let disposeRestriction = () => {}
        if (denied.length > 0) {
            try {
                disposeRestriction = agent.ctx.tools.restrict({deny: denied})
            } catch {
                disposeRestriction = () => {}
            }
        }
        return {audience, dispose: disposeRestriction}
    }

    const grant = (agent: Agent): void => {
        const audience = learning.audienceOf(agent)
        const held = grants.get(agent)
        if (held !== undefined && held.audience === audience) return
        held?.dispose()
        grants.set(agent, applyRestriction(agent, audience))
    }

    const activeAgents = (): Agent[] => [...new Set<Agent>([...grants.keys(), ...(ctx.get('agents')?.list() ?? [])])]

    // 只重算各代理当前角色对应的限制；角色没变时不碰任何作用域，不产生 tools/change
    const refresh = (): void => {
        withSync(() => {
            for (const agent of activeAgents()) {
                try {
                    grant(agent)
                } catch (error: unknown) {
                    // tools/change 的观察者抛错会连累宿主本次工具面重算，这里只记录并继续
                    ctx.logger?.warn?.(`DVS 工具限制同步失败：${error instanceof Error ? error.message : String(error)}`)
                }
            }
        })
    }

    const offCreated = ctx.on('agent/created', ({agent}) => {
        withSync(() => {
            try {
                grant(agent)
            } catch (error: unknown) {
                ctx.logger?.warn?.(`DVS 工具限制授予失败：${error instanceof Error ? error.message : String(error)}`)
            }
        })
    })
    const offDisposed = ctx.on('agent/disposed', ({agent}) => {
        withSync(() => {
            const held = grants.get(agent)
            grants.delete(agent)
            held?.dispose()
        })
    })
    // 宿主重算工具面（预设切换等）后核对一次角色限制；refresh 幂等，且自身写入被 withSync 屏蔽
    const offToolsChange = ctx.on('tools/change', () => { refresh() })

    // 插件装载前就已在线的代理也要补发，否则它们一直看不到工具
    refresh()

    return {
        refresh,
        dispose() {
            offCreated()
            offDisposed()
            offGuard()
            offToolsChange()
            for (const held of grants.values()) held.dispose()
            grants.clear()
            for (const dispose of disposers.reverse()) dispose()
        },
    }
}

function requireCwd(agent: Agent): string {
    const cwd = agent.session.header.cwd
    if (cwd === undefined) throw new Error('当前学习会话没有工作区目录')
    return cwd
}

function requireAgent(exec: {agent?: Agent}): Agent {
    if (exec.agent === undefined) throw new Error('工具调用缺少所属会话')
    return exec.agent
}

// 参数校验失败时官方抛出的英文报错易误导模型（如长内容转义坏掉时报“arguments must be an object”），兜底改写为中文 error 结果
function guardArgs(tool: ToolDefinition): ToolDefinition {
    const execute = tool.execute.bind(tool)

    return {...tool, async execute(args, exec) {
        try {
            return await execute(args, exec)
        } catch (error: unknown) {
            if (!(error instanceof ToolArgsError)) throw error
            if (error.violations.some(item => item.startsWith('"arguments" '))) return {outcome: 'error', detail: '参数 JSON 无法解析（多见于长内容转义出错或被截断），请检查后重发'}
            return {outcome: 'error', detail: `参数不符合工具契约：${error.violations.join('；')}。请对照参数说明修正后重发`}
        }
    }}
}

// 部分模型会把结构化参数序列化成 JSON 字符串再传入（`defineTool` 在 execute 之前就做参数校验，因此在进入校验前还原）。
// 模型侧看到的仍是强类型 schema（array/object），这里只兼容旧模型/旧会话已经生成的字符串化调用；
// 不是合法 JSON 或解析后类型不符时原样放行，由 defineTool 的参数校验按 schema 返回明确错误。
function withJsonStringCompat(tool: ToolDefinition, key: string, expected: 'array' | 'object'): ToolDefinition {
    const execute = tool.execute.bind(tool)
    return {
        ...tool,
        async execute(args, exec) {
            if (args !== null && typeof args === 'object' && !Array.isArray(args)) {
                const record = args as Record<string, unknown>
                const raw = record[key]
                if (typeof raw === 'string' && raw.trim() !== '') {
                    try {
                        const parsed: unknown = JSON.parse(raw)
                        const matches = expected === 'array' ? Array.isArray(parsed) : parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
                        if (matches) return execute({...record, [key]: parsed}, exec)
                    } catch {
                        // 非法 JSON：保留原参数，让 schema 校验给出错误
                    }
                }
            }
            return execute(args, exec)
        },
    }
}
