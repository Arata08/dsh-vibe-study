// DVS 服务装配：会话 bootstrap、领域 facade、数据变更发布与 URL 投影

import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {Service, type Context, type Volatile} from '@deepseek-ai/cordis'
import type {ProjectionHandle} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-tools'
import {SessionId as brandSessionId} from '@deepseek-ai/dsh-session'
import z from '@deepseek-ai/schemastery'
import type {Agent} from '@deepseek-ai/dsh-agent'
import type {FSRS} from 'ts-fsrs'
import {boundContextSummary, createUserMessage, type ContextFormed} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm/types' // MessageSourceMap 在 0.3 与 0.4 都定义在该子路径（根入口在 0.4 不再接收合并）
import {installLearnCommand} from '../command/index.ts'
import type {ArtifactId, ArtifactKind} from '../shared/artifacts.ts'
import {CORDIS_CONTEXT_LEARNING, CORDIS_SECTION_SNAPSHOT} from '../shared/constants.ts'
import {samePath} from '../shared/path.ts'
import {isDvsLanguagePreference, normalizeLanguagePreference, type DvsLanguagePreference, type DvsResolvedLanguage} from '../shared/language.ts'
import type {ArtifactSummary, Outline, OutlinePhase, ReviewPlan, ReviewRating, RunOutcome, TemporaryReviewPlanRoundManifest} from '../shared/model.ts'
import type {SessionDvsLearningState} from '../shared/projection.ts'
import {installCourseAuthoringSkill} from '../skill/index.ts'
import {installLearningRoutes} from '../the-so-called-backend/index.ts'
import {installLearningTools, type LearningTools} from '../tool/index.ts'
import {ArtifactStore} from './artifact.ts'
import {DataChangeBus} from './data-change-bus.ts'
import {isValidArtifactId, LearningFiles} from './files.ts'
import {generateWorkspaceHashIdOf, isSafeSegment} from '../util/identifiers.ts'
import {recordLearningDelegateToSession, recordLearningEnteredToSession, recordLearningOutlineChangeToSession, recordLearningTutorToSession, isSidechatThread} from './learning-event.ts'
import {NotesStore} from './notes.ts'
import {findOutlineLesson, outlineArtifactIds, outlineLessons, OutlineStore, type OutlineInput, type OutlineWriter} from './outline.ts'
import {InBandPresentationRegistry} from './presentation.ts'
import {InteractionService} from './interaction.ts'
import {dvsLearningProjection} from './projection.ts'
import type {PanelOutlineMode, PanelSessionContext} from './panel-intent.ts'
import {DEFAULT_PRESENT_TIMEOUT_MS, presentInBand} from './present.ts'
import {PreviewKeyring} from './preview.ts'
import {AUTHOR_GUIDE, BOOT_LINE, FULL_GUIDE, renderSnapshot, TUTOR_GUIDE} from './prompt.ts'
import {AUTHOR_GUIDE_EN, BOOT_LINE_EN, FULL_GUIDE_EN, renderSnapshotEn, TUTOR_GUIDE_EN} from './prompt-en.ts'
import {ReviewPlanStore, type PreparedReviewPlan, type ReviewPlanCreationInput} from './review-plan.ts'
import {RunStore} from './run.ts'
import {snapshotLearningWorkspaceState} from './snapshot.ts'
import {createScheduler, DEFAULT_LEARNING_STEPS, DEFAULT_RELEARNING_STEPS} from '../util/fsrs.ts'
import type {ArtifactRunDescriptor, LearningSnapshot, PresentOutcome, RunRef, StaleOutlineNotice} from './types.ts'

declare module '@deepseek-ai/cordis' {
    interface Context {
        learning: LearningService
    }
}

// 会话命名服务（session-title）的最小形状，DVS 不为这一处调用依赖其包
interface SessionTitleRenamer {
    rename(session: Agent['session'], title: string): unknown
}

// DVS 注入会话的消息来源，按 DSH 约定由生产方自行声明（合并到 /types 子入口，兼容 DSH 0.3 与 0.4）
declare module '@deepseek-ai/dsh-llm/types' {
    interface MessageSourceMap {
        'dsh-vibe-study': {kind: 'dsh-vibe-study'} & ContextFormed
    }
}

// TIPS：插件总配置
export interface Config {
    readonly dataDir?: string
    readonly presentTimeoutMs?: number
    readonly delegationToolNames?: string[]
    readonly reviewLearningSteps?: string[] // 新复习计划的短期学习步，如 ['30m', '1h']
    readonly reviewRelearningSteps?: string[] // 复习评 again 后的重学步，如 ['30m']
    readonly language?: Volatile<DvsLanguagePreference> | DvsLanguagePreference // auto 跟随界面语言；zh/en 固定
}

interface ConfigEditorLike {
    entries(): Array<{options?: {id?: string}; fiber?: unknown}>
    edit(entry: unknown, change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>): Promise<void>
}

// 会话在 DVS 中的角色：根学习会话、创作子代理、答疑子会话、与学习无关
// tutor 是「只读答疑」：带着父会话的上下文，能读大纲与工件、能答问，但绝不推进任何状态
export type LearningAudience = 'root' | 'author' | 'tutor' | 'none'

// 官方会派出子代理的工具名，DVS 子代理不得再调用它们（只允许一级子代理）
const LIVE_AGENT_WAIT_MS = 5_000
const DEFAULT_DELEGATION_TOOL_NAMES = ['subagent', 'subagent_fork', 'subagent_oar', 'spawn_teammate']

// 配置 Schema 只在顶层入口导出一次（Loader 校验），LearningService 本身不声明 static Config，
// 防止 ctx.plugin(LearningService, 已校验 config) 再次用 schema 校验 language（已被包装为 Volatile 引用）时报
// `expected "auto" | "zh" | "en" but got {}`。
export const learningConfigSchema: z<{dataDir?: string; presentTimeoutMs?: number; delegationToolNames?: string[]; reviewLearningSteps?: string[]; reviewRelearningSteps?: string[]; language?: DvsLanguagePreference}, {dataDir: string; presentTimeoutMs: number; delegationToolNames: string[]; reviewLearningSteps: string[]; reviewRelearningSteps: string[]; language: Volatile<DvsLanguagePreference>}> = z.object({dataDir: z.string().default(join(homedir(), '.dsh-vibe-study')), presentTimeoutMs: z.number().default(DEFAULT_PRESENT_TIMEOUT_MS), delegationToolNames: z.array(z.string()).default(DEFAULT_DELEGATION_TOOL_NAMES), reviewLearningSteps: z.array(z.string()).default(DEFAULT_LEARNING_STEPS), reviewRelearningSteps: z.array(z.string()).default(DEFAULT_RELEARNING_STEPS), language: z.union(['auto', 'zh', 'en']).default('auto').volatile()})


const EMPTY_STATE: SessionDvsLearningState = {entered: false, activeOutlineId: null, delegatedFrom: null, tutoredFrom: null}

// sessionProjections.register 是异步的：在投影句柄就绪前直接从会话日志现场折叠，
// 避免 /learn 恰好早于投影就绪时把已进入学习的 root 会话误判成 none（会落下永久 deny 限制）
function foldDvsLearningState(session: Agent['session']): SessionDvsLearningState {
    if (typeof session?.snapshotEvents !== 'function') return EMPTY_STATE
    let state = dvsLearningProjection.init(session.header, session.inheritedEventCount)
    for (const event of session.snapshotEvents()) state = dvsLearningProjection.apply(state, event)
    return dvsLearningProjection.wire.view(state)
}

// ---实用小造---

function noticeMessage(summary: string, text: string) {
    return createUserMessage({content: [{type: 'text', text}], source: {kind: 'dsh-vibe-study', form: 'notice', summary: boundContextSummary(summary)}})
}

// TIPS：核心服务
export class LearningService extends Service {

    readonly notes: NotesStore
    private readonly scheduler: FSRS
    readonly dataChanges = new DataChangeBus()
    readonly runs = new RunStore()
    readonly inBandPresentations = new InBandPresentationRegistry()
    readonly interactions = new InteractionService()

    private projection: ProjectionHandle<SessionDvsLearningState> | undefined
    private learningTools: LearningTools | undefined
    private readonly previews = new PreviewKeyring() // 每个进程一份，用于签发只读预览凭证
    private volatileLanguageFallback: DvsLanguagePreference | null = null // 测试/无 configEditor 环境里的内存回退
    private hostLocaleCache: string | undefined = undefined // 缓存的宿主界面语言（settings 命名空间 locale 的 preference）
    private readonly seenOutlineRevisions = new Map<string, number>() // 会话最近看到的大纲修订号，仅在本进程内有效
    private readonly readOutlineRevisions = new Map<string, number>() // 会话经 get_outline 或自身写入真正读到的大纲修订号，快照只记基线不算

    // 外围能力仍各自实现，LearningService 只统一拥有其安装与卸载生命周期
    private installEssentialCapabilities(ctx: Context): void {
        ctx.inject(['commands'], (scope: Context) => installLearnCommand(scope, this))

        ctx.inject(['skills'], (scope: Context) => installCourseAuthoringSkill(scope, () => this.aiLanguage()))

        ctx.inject(['agents', 'webServer'], (scope: Context) => installLearningRoutes(scope, this))

        // 工具全局注册一次，各代理再按角色收紧自己看得到的范围
        ctx.inject(['tools'], (scope: Context) => { this.learningTools = installLearningTools(scope, this) })

        // 只允许一级子代理：DVS 子代理调用派出子代理的工具时一律拒绝
        ctx.inject(['tools'], (scope: Context) => {
            scope.on('tools/pre-execute', async (exec, next) => {
                const names = this.config.delegationToolNames ?? DEFAULT_DELEGATION_TOOL_NAMES
                if (exec.agent !== undefined && names.includes(exec.name) && this.audienceOf(exec.agent) === 'author') return {kind: 'deny', reason: '你是氛围学习派出的创作子代理，只负责完成交给你的工件创作，不能再派出下级子代理'}
                return next()
            })
        })
    }

    // 普通ctor
    constructor(ctx: Context, public config: Config) {
        super(ctx, 'learning')

        const normalizedConfig = config
        this.config = normalizedConfig
        this.notes = new NotesStore(normalizedConfig.dataDir ?? join(homedir(), '.dsh-vibe-study'), () => this.dataChanges.publish('notes'))
        this.scheduler = createScheduler(normalizedConfig.reviewLearningSteps ?? DEFAULT_LEARNING_STEPS, normalizedConfig.reviewRelearningSteps ?? DEFAULT_RELEARNING_STEPS)

        this.installEssentialCapabilities(ctx)

        // 系统提示词按会话角色分三档；与学习无关的子代理不注入任何内容
        ctx.inject(['systemPrompt'], (scope: Context) => {
            scope.systemPrompt.context({name: CORDIS_CONTEXT_LEARNING, order: 130, text: context => {
                const agent = context.agent
                if (agent === undefined) return ''

                const audience = this.audienceOf(agent)
                if (this.aiLanguage() === 'en') {
                    if (audience === 'root') return FULL_GUIDE_EN
                    if (audience === 'author') return AUTHOR_GUIDE_EN
                    if (audience === 'tutor') return TUTOR_GUIDE_EN
                    return agent.session.header.origin === 'subagent' ? '' : BOOT_LINE_EN
                }
                if (audience === 'root') return FULL_GUIDE
                if (audience === 'author') return AUTHOR_GUIDE
                if (audience === 'tutor') return TUTOR_GUIDE
                return agent.session.header.origin === 'subagent' ? '' : BOOT_LINE
            }})
        })

        ctx.inject(['sessionProjections'], async (scope: Context) => {
            this.projection = await scope.sessionProjections.register(dvsLearningProjection)
            // 投影就绪后重算工具授予：注册前已进入学习的会话要补上 root 权限
            this.learningTools?.refresh()
        })

        // 进入学习、切换激活纲目、答疑/子代理归属等插件记录落盘后，角色可能发生变化，立即重算工具限制
        ctx.on('session/event', (_session, event) => {
            if (typeof event.type === 'string' && event.type.startsWith('plugin:dsh-vibe-study/')) this.learningTools?.refresh()
        })

        // language 是 .volatile() 字段：其他窗口或配置编辑器改它时不重启插件，广播 settings 让界面立即同步
        ctx.on('loader/volatile-update' as never, ((paths: readonly (readonly string[])[]) => {
            if (Array.isArray(paths) && paths.some(path => path[0] === 'language')) this.dataChanges.publish('settings')
        }) as never)

        // 宿主 locale 配置变化时刷新缓存并通知前端；auto 模式下 AI 教学语言跟随宿主界面语言
        const readHostLocale = (): string | undefined => {
            const getEditor = (this.ctx.get as (name: string) => unknown).bind(this.ctx)
            const editor = getEditor('configEditor') as ConfigEditorLike | undefined
            if (editor === undefined) return undefined
            const localeRow = editor.entries().find(row => row.options?.id === 'locale' || row.options?.id === 'ui-locale')
            if (localeRow === undefined || localeRow.fiber === undefined || localeRow.fiber === null) return undefined
            const cfg = (localeRow.fiber as {effectiveConfig?: unknown; options?: {config?: Record<string, unknown>}}).effectiveConfig ?? (localeRow.fiber as {options?: {config?: Record<string, unknown>}}).options?.config
            if (cfg === null || typeof cfg !== 'object') return undefined
            const raw = (cfg as Record<string, unknown>).preference
            if (typeof raw === 'string') return raw
            if (raw !== null && typeof raw === 'object' && typeof (raw as {get?: () => unknown}).get === 'function') {
                const val = (raw as {get: () => unknown}).get()
                return typeof val === 'string' ? val : undefined
            }
            return undefined
        }
        const refreshHostLocale = (): void => {
            try {
                const next = readHostLocale()
                const prev = this.hostLocaleCache
                this.hostLocaleCache = next
                if (next !== prev && this.languagePreference() === 'auto') this.dataChanges.publish('settings')
            } catch {
                // configEditor 未就绪时保持原缓存
            }
        }
        refreshHostLocale()
        ctx.on('loader/volatile-update' as never, (() => refreshHostLocale()) as never)
        ctx.on('settings/document-updated' as never, (() => refreshHostLocale()) as never)

        // 创作子代理首次开步前，把归属写进它自己的日志，使其冷恢复时不必依赖父会话仍然在线
        ctx.on('agent/pre-step', async ({agent}, next) => {
            if (agent.session.header.origin !== 'subagent' || this.getCurrentSessionDvsLearningState(agent).delegatedFrom !== null) return next()

            const root = this.learningRootOf(agent)
            if (root !== null) {
                recordLearningDelegateToSession(agent.session, String(root.id))
                ctx.logger.info(`创作子代理 ${String(agent.id)} 已归属学习会话 ${String(root.id)}`)
                // 子代理归属落定后角色才定为「创作子代理」，此时收紧它的工具范围
                this.learningTools?.refresh()
            }
            return next()
        })

        // 每轮把学习快照注入根学习会话
        ctx.on('system-prompt/assemble', async (assembly, context, next) => {
            const result = await next()
            const agent = context.agent

            // 无agent或非根学习会话或放弃，则early ret
            if (agent === undefined || this.audienceOf(agent) !== 'root' || context.signal?.aborted === true) return result

            const state = this.getCurrentSessionDvsLearningState(agent)
            const cwd = this.getCurrentSessionCwd(agent)

            const snapshot = cwd === null ? {workspaceId: '', learningDirExists: false, activeOutlineId: state.activeOutlineId, outlines: [], currentLesson: null, dueReviews: [], problem: '学习会话没有工作区目录'} satisfies LearningSnapshot : await this.snapshotLearningWorkspaceState(cwd, state.activeOutlineId)
            const stale = cwd === null || state.activeOutlineId === null ? undefined : await this.staleOutlineOf(agent, cwd, state.activeOutlineId)
            const full = stale === undefined ? snapshot : {...snapshot, staleOutline: stale}
            const text = this.aiLanguage() === 'en' ? renderSnapshotEn(full) : renderSnapshot(full)

            return {...result, contexts: [...result.contexts, {name: CORDIS_SECTION_SNAPSHOT, text}]}
        }, {prepend: true})
    }

    // ctor之后的async init
    protected async [Service.init]() {
        await this.notes.load()
    }

    // 配置的原始偏好：兼容 Volatile 包装与测试里的普通字符串
    languagePreference(): DvsLanguagePreference {
        if (this.volatileLanguageFallback !== null) return this.volatileLanguageFallback
        const raw: unknown = this.config.language
        if (typeof raw === 'object' && raw !== null && typeof (raw as Volatile<DvsLanguagePreference>).get === 'function') {
            return normalizeLanguagePreference((raw as Volatile<DvsLanguagePreference>).get())
        }
        return normalizeLanguagePreference(raw)
    }

    // 给模型用的语言：auto 时跟随宿主界面语言（zh* -> 中文，其他 -> 英文），zh/en 时固定
    aiLanguage(): DvsResolvedLanguage {
        const pref = this.languagePreference()
        if (pref === 'en') return 'en'
        if (pref === 'zh') return 'zh'
        const host = this.hostLocaleCache
        if (typeof host === 'string') return host.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        return 'zh'
    }

    // 界面可显式指定语言（界面跟随自己的 locale）；auto 或未指定时退回 aiLanguage
    effectiveLanguage(requested?: unknown): DvsResolvedLanguage {
        const pref = this.languagePreference()
        if (pref !== 'auto') return pref
        if (requested === 'en' || requested === 'zh') return requested
        return this.aiLanguage()
    }

    // 持久化语言偏好：优先走宿主 configEditor 写 profile patch；测试/无编辑器时退到内存 volatile
    async setLanguagePreference(value: unknown): Promise<{readonly ok: boolean; readonly language: DvsLanguagePreference; readonly error?: string}> {
        if (!isDvsLanguagePreference(value)) return {ok: false, language: this.languagePreference(), error: 'Invalid language: expected auto, zh, or en'}

        const getEditor = (this.ctx.get as (name: string) => unknown).bind(this.ctx)
        const editor = getEditor('configEditor') as ConfigEditorLike | undefined
        const entry = (this.ctx.fiber as {entry?: unknown}).entry

        if (editor !== undefined && entry !== undefined) {
            const managed = editor.entries().some(row => row === entry)
            if (managed) {
                try {
                    await editor.edit(entry, current => ({...current, language: value}))
                    this.volatileLanguageFallback = null
                    this.dataChanges.publish('settings')
                    return {ok: true, language: this.languagePreference()}
                } catch (error: unknown) {
                    return {ok: false, language: this.languagePreference(), error: error instanceof Error ? error.message : String(error)}
                }
            }
        }

        this.volatileLanguageFallback = value
        if (this.config.language !== undefined && typeof (this.config.language as Volatile<DvsLanguagePreference>).get !== 'function') {
            (this.config as {language?: DvsLanguagePreference}).language = value
        }
        this.dataChanges.publish('settings')
        return {ok: true, language: value}
    }

    // ---取领域能力---

    filesFor(cwd: string): LearningFiles {
        return new LearningFiles(cwd)
    }

    outlinesFor(cwd: string): OutlineStore {
        return new OutlineStore(this.filesFor(cwd))
    }

    reviewPlansFor(cwd: string): ReviewPlanStore {
        return new ReviewPlanStore(this.filesFor(cwd), this.scheduler)
    }

    artifactsFor(cwd: string): ArtifactStore {
        return new ArtifactStore(this.filesFor(cwd))
    }

    // ---实用会话状态取得---

    getCurrentSessionDvsLearningState(agent: Agent): SessionDvsLearningState {
        return this.projection !== undefined ? this.projection.stateOf(agent.session) : foldDvsLearningState(agent.session)
    }

    // 判定会话角色。答疑子会话优先认自己那条记录；子代理一律不算根学习会话
    audienceOf(agent: Agent): LearningAudience {
        const state = this.getCurrentSessionDvsLearningState(agent)

        // 答疑子会话：只读，不推进任何状态
        if (state.tutoredFrom !== null) return 'tutor'

        // 旧版 better-sidebar 的 side chat 线程（origin: 'subagent' 且带 provider=sidechat 的 subagent/descriptor）也是答疑。
        // 官方 @deepseek-ai/dsh-client-ui-sidechat 建的侧边会话是 origin: 'side'，不带该 descriptor，
        // 它的答疑身份由 markTutorSession 写入的 tutoredFrom 判定（上面第一条已覆盖）。
        if (agent.session.header.origin === 'subagent' && isSidechatThread(agent.session)) return 'tutor'

        if (agent.session.header.origin !== 'subagent') return state.entered ? 'root' : 'none'
        return state.delegatedFrom !== null || this.learningRootOf(agent) !== null ? 'author' : 'none'
    }

    // 子代理的直接父会话若是在线的根学习会话，则返回它
    private learningRootOf(agent: Agent): Agent | null {
        const parentId = agent.session.header.parentSession
        const parent = parentId === undefined ? undefined : this.ctx.get('agents')?.get(parentId)
        if (parent === undefined || parent.session.header.origin === 'subagent') return null

        return this.getCurrentSessionDvsLearningState(parent).entered ? parent : null
    }

    getCurrentSessionCwd(agent: Agent): string | null {
        return agent.session.header.cwd ?? null
    }

    // ---实用会话方法---

    async enterVibeLearning(agent: Agent, bootMsg: string): Promise<boolean> {
        if (this.getCurrentSessionDvsLearningState(agent).entered) return false

        const cwd = this.getCurrentSessionCwd(agent)
        if (cwd === null) throw new Error('进入氛围学习需要会话有工作区目录')
        await this.filesFor(cwd).createLearningWorkspace()
        this.publishWorkspace(cwd)

        recordLearningEnteredToSession(agent.session)
        this.ctx.logger.info(`会话 ${String(agent.id)} 进入氛围学习`)
        // 角色从「与学习无关」变成「根学习会话」，工具授予要跟着换一批
        this.learningTools?.refresh()

        agent.steer(noticeMessage('已进入氛围学习', bootMsg))
        return true
    }

    // 学习面板发起的意图投递：目标会话须在线；新建的会话会继承发起方会话的模型并先进入学习
    // outline 为意图所属的大纲：按 mode 决定是否先为目标会话激活它，再据投递后的会话情况生成指令
    // freshTitle 非空表示目标会话由面板刚刚新建：其中没有用户消息，Dsh 不会自动命名，由此处代为命名
    async deliverPanelIntent(sessionId: string, sourceSessionId: string, summary: string, outline: {readonly id: string; readonly mode: PanelOutlineMode} | null, build: (session: PanelSessionContext) => string | Promise<string>, freshTitle: string | null = null): Promise<void> {
        const agents = this.ctx.get('agents')
        if (sessionId.length === 0) throw new Error('必须指定目标会话')

        // 刚新建或刚由前端打开的会话可能还在恢复中，稍等它上线
        let agent = agents?.get(brandSessionId(sessionId))
        for (let waited = 0; agent === undefined && waited < LIVE_AGENT_WAIT_MS; waited += 100) {
            await new Promise(resolve => setTimeout(resolve, 100))
            agent = agents?.get(brandSessionId(sessionId))
        }
        if (agent === undefined) throw new Error(`目标会话不在线：${sessionId}`)

        const source = sourceSessionId.length === 0 || sourceSessionId === sessionId ? undefined : agents?.get(brandSessionId(sourceSessionId))
        const inherited = source?.model.current()
        if (inherited !== undefined && agent.model.current() === undefined) agent.model.select(inherited)

        const active = this.getCurrentSessionDvsLearningState(agent).activeOutlineId
        const activate = outline !== null && active !== outline.id && (active === null ? outline.mode !== 'keep' : outline.mode === 'switch')
        if (activate) await this.changeCurrentSessionOutline(agent, outline.id)

        const cwd = this.getCurrentSessionCwd(agent)
        const current = outline === null || cwd === null ? null : await this.outlinesFor(cwd).read(outline.id).catch(() => null)
        const knowsOutline = current === null || cwd === null || this.readOutlineRevisions.get(this.seenKey(agent, cwd, current.id)) === current.revision

        if (freshTitle !== null) this.nameSession(agent, freshTitle)

        const instruction = await build({activeOutlineId: activate ? outline.id : active, activated: activate, knowsOutline})

        if (this.getCurrentSessionDvsLearningState(agent).entered) this.notify(agent, summary, instruction)
        else await this.enterVibeLearning(agent, instruction)

        this.ctx.logger.info(`学习面板向会话 ${sessionId} 投递意图：${summary}`)
    }

    // 从主学习会话分出一个答疑会话：用户作答课件时主会话被 present_artifact 占着，没处提问
    // 它刻意建成普通会话而不是子智能体：origin: 'subagent' 会让宿主按只读子智能体渲染，
    // 连输入框都不给，用户根本没法提问。故只写 parentSession 记谱系，不设 origin、
    // 不挂 live parent，工具权限改由 dvsLearning 投影的 tutoredFrom 单独收紧
    async openTutorSession(parentSessionId: string): Promise<{sessionId: string} | null> {
        const agents = this.ctx.get('agents')
        // 失败一律抛出具体原因：返回 null 的话前端只能显示「没反应」，用户无从判断卡在哪
        if (agents === undefined) throw new Error('DVS：宿主没有 agents 服务，无法新建答疑会话')

        const parent = agents.get(brandSessionId(parentSessionId))
        if (parent === undefined) throw new Error(`DVS：学习会话 ${parentSessionId} 当前不在线，无法从它分出答疑会话`)

        const cwd = this.getCurrentSessionCwd(parent)
        if (cwd === null) throw new Error('DVS：该学习会话没有工作区目录，无法新建答疑会话')

        // 同一父会话已有答疑会话就不重复开：用户多半是又点了一次
        // 但只认「不是子智能体」的那种：早先把答疑会话建成了 origin: 'subagent'，
        // 宿主按只读子智能体渲染，连输入框都不给，那种旧会话绝不能复用
        for (const existing of agents?.list() ?? []) {
            if (existing.session.header.parentSession !== brandSessionId(parentSessionId)) continue
            if (existing.session.header.origin === 'subagent') continue
            if (this.getCurrentSessionDvsLearningState(existing).tutoredFrom !== null) return {sessionId: String(existing.id)}
        }

        const state = this.getCurrentSessionDvsLearningState(parent)
        const outlineId = state.activeOutlineId
        const outline = outlineId === null ? null : await this.outlinesFor(cwd).read(outlineId).catch(() => null)

        const opened = await agents.create({sessionId: brandSessionId(randomUUID()), meta: {cwd, parentSession: brandSessionId(parentSessionId)}})

        // 归属先写进它自己的日志，冷恢复时不必依赖父会话仍在线
        recordLearningTutorToSession(opened.agent.session, parentSessionId)
        // 答疑会话归属落定后角色才定为「只读答疑」，此时收紧它的工具范围
        this.learningTools?.refresh()

        const inherited = parent.model.current()
        if (inherited !== undefined) opened.agent.model.select(inherited)

        const lesson = outline === null || outline.workflow.currentLessonId === null ? null : findOutlineLesson(outline, outline.workflow.currentLessonId)
        const context = [
            `你是从学习会话 ${parentSessionId} 分出来的答疑会话。`,
            outline === null ? '当前没有激活大纲，用户的问题可能与手头工件有关，据实回答，不确定就说明。' : `当前激活大纲是「${outline.title}」（outline_id: ${outline.id}），进度 ${outline.workflow.phase}。`,
            lesson === null ? '' : `用户正在学的是第 ${outlineLessons(outline!).findIndex(item => item.id === lesson.id) + 1} 课「${lesson.title}」（lesson_id: ${lesson.id}）。`,
            '用户此刻正在课件里作答，随时可能就某道题或某个概念提问。直接回答，不要推进任何教学状态。',
        ].filter(line => line.length > 0).join('\n')

        // 这段情境必须真的投递出去：答疑会话只拿得到 TUTOR_GUIDE，大纲与当前课只能由此告知
        this.notify(opened.agent, '答疑会话已就绪', context)

        this.ctx.logger.info(`已为主学习会话 ${parentSessionId} 开出答疑会话 ${String(opened.agent.id)}`)
        return {sessionId: String(opened.agent.id)}
    }

    // 查主会话是否已有可复用的答疑会话，有就返回其 id（供前端复用，不再重复建）。
    // 官方 sidechat 页签关闭未使用会话时会静默归档（archiveUnused），归档的不复用；
    // 未归档但当前不在线的答疑会话则通过会话目录 + 归属投影找出来。
    async findTutorSession(rootSessionId: string): Promise<string | null> {
        const agents = this.ctx.get('agents')
        if (agents === undefined) throw new Error('DVS：宿主没有 agents 服务，无法查询答疑会话')

        const rootKey = brandSessionId(rootSessionId)
        const archived = new Set((this.ctx.get('workspaceRegistry') as {archivedSessionIds?: readonly string[]} | undefined)?.archivedSessionIds ?? [])
        const matches = (session: {header: {id: unknown; parentSession?: unknown; origin?: string}}): boolean => session.header.parentSession === rootKey && session.header.origin !== 'subagent' && !archived.has(String(session.header.id))

        for (const existing of agents.list()) {
            if (!matches(existing.session)) continue
            if (this.getCurrentSessionDvsLearningState(existing).tutoredFrom !== null) return String(existing.id)
        }

        // 查会话目录里未归档、非子代理、谱系属于该主会话的记录；目录条目自带 summary 投影，
        // dvsLearning.tutoredFrom 非空即可直接复用（无需把冷会话唤醒成 Agent）
        const controller = this.ctx.get('sessionController') as {list?: (signal?: AbortSignal) => Promise<readonly {sessionId?: string; parentSessionId?: string; origin?: string; projections?: {values?: {dvsLearning?: {tutoredFrom?: string | null}}}}[]>} | undefined
        if (typeof controller?.list !== 'function') return null

        try {
            const rows = await controller.list()
            for (const row of rows) {
                if (typeof row.sessionId !== 'string' || row.sessionId.length === 0) continue
                if (row.parentSessionId !== rootSessionId || row.origin === 'subagent' || archived.has(row.sessionId)) continue
                if (agents.get(brandSessionId(row.sessionId)) !== undefined) continue // 上面已查过活跃会话
                if (row.projections?.values?.dvsLearning?.tutoredFrom != null) return row.sessionId
            }
        } catch (error: unknown) {
            this.ctx.logger.warn('查询历史答疑会话失败：', error)
        }

        return null
    }

    // 给会话打答疑归属标记：只写事件、不建会话。
    // 官方侧边答疑会话由前端调 remote.sidechat.fork 建好（origin: 'side'，已挂进源会话所属工作区）后送过来登记
    async markTutorSession(tutorSessionId: string, rootSessionId: string): Promise<boolean> {
        const agents = this.ctx.get('agents')
        if (agents === undefined) throw new Error('DVS：宿主没有 agents 服务，无法登记答疑会话')

        // 两条路都得走：agents.get 只查活跃注册表，而侧边答疑会话可能是冷恢复的。
        // sessionController.resolveAgent 返回 {agent}（失败时抛 RemoteError 或返回 {error}），做一层形状兼容。
        let tutor: Agent | undefined = agents.get(brandSessionId(tutorSessionId))
        if (tutor === undefined) {
            const controller = this.ctx.get('sessionController') as {resolveAgent?: (sessionId: ReturnType<typeof brandSessionId>) => Promise<unknown>} | undefined
            const resolved: unknown = await controller?.resolveAgent?.(brandSessionId(tutorSessionId)).catch(() => undefined)
            if (resolved !== undefined && resolved !== null && typeof resolved === 'object') {
                if ('agent' in resolved) tutor = (resolved as {agent?: Agent}).agent
                else if ('session' in resolved) tutor = resolved as Agent
            }
        }

        if (tutor === undefined) throw new Error(`DVS：答疑会话 ${tutorSessionId} 不在线，无法登记`)

        if (this.getCurrentSessionDvsLearningState(tutor).tutoredFrom === null) {
            recordLearningTutorToSession(tutor.session, rootSessionId)
            this.learningTools?.refresh()
        }

        const root = agents.get(brandSessionId(rootSessionId))
        const inherited = root?.model.current()
        if (inherited !== undefined) tutor.model.select(inherited)

        this.ctx.logger.info(`已把会话 ${tutorSessionId} 登记为学习会话 ${rootSessionId} 的答疑会话`)
        return true
    }

    async changeCurrentSessionOutline(agent: Agent, outlineId: string | null): Promise<void> {        if (outlineId !== null) {
            if (!isSafeSegment(outlineId)) throw new Error(`不安全的纲目 ID：${outlineId}`)
            const cwd = this.getCurrentSessionCwd(agent)
            if (cwd === null) throw new Error('切换纲目需要会话有工作区目录')
            if (await this.outlinesFor(cwd).read(outlineId) === null) throw new Error(`纲目不存在：${outlineId}`)
        }
        recordLearningOutlineChangeToSession(agent.session, outlineId)
        this.ctx.logger.info(`会话 ${String(agent.id)} 的激活纲目切换为 ${outlineId ?? '无'}`)
    }

    // 命名失败不影响投递，只记日志
    private nameSession(agent: Agent, title: string): void {
        const titles = (this.ctx as unknown as {get(name: string): unknown}).get('sessionTitle') as SessionTitleRenamer | undefined
        if (titles === undefined) return this.ctx.logger.warn(`会话命名服务不可用，未能为会话 ${String(agent.id)} 命名`)

        try {
            titles.rename(agent.session, title)
        } catch (error: unknown) {
            this.ctx.logger.warn(`为会话 ${String(agent.id)} 命名失败：${error instanceof Error ? error.message : String(error)}`)
        }
    }

    notify(agent: Agent, summary: string, text: string): void {
        agent.steer(noticeMessage(summary, text))
    }

    // ---这几个和Outline等有关，但又涉及工作区操刀。部分加了“总联动”所以目前放在本core而不是都下沉入领域类---

    async readOutline(cwd: string, id: string): Promise<Outline | null> {
        return this.outlinesFor(cwd).read(id)
    }

    async listOutlines(cwd: string): Promise<Outline[]> {
        return this.outlinesFor(cwd).list()
    }

    async normalizeOutline(cwd: string, input: OutlineInput, outlineId: string | null): Promise<Outline> {
        return this.outlinesFor(cwd).normalize(input, outlineId)
    }

    // ---大纲修订：会话看到过哪一版，写入时据此发现其他会话的改动---

    private seenKey(agent: Agent, cwd: string, outlineId: string): string {
        return `${String(agent.id)}\u0000${cwd}\u0000${outlineId}`
    }

    markOutlineSeen(agent: Agent, cwd: string, outline: Outline): void {
        this.seenOutlineRevisions.set(this.seenKey(agent, cwd, outline.id), outline.revision)
    }

    // 会话真正读到了大纲全貌：既作为写入校验的基线，也表示面板投递时无需再提示先读
    markOutlineRead(agent: Agent, cwd: string, outline: Outline): void {
        this.markOutlineSeen(agent, cwd, outline)
        this.readOutlineRevisions.set(this.seenKey(agent, cwd, outline.id), outline.revision)
    }

    seenOutlineRevision(agent: Agent, cwd: string, outlineId: string): number | undefined {
        return this.seenOutlineRevisions.get(this.seenKey(agent, cwd, outlineId))
    }

    // 会话写入时校验它看到的修订号；面板写入不校验
    private writerOf(agent: Agent | null, cwd: string, outlineId: string): OutlineWriter {
        if (agent === null) return {sessionId: null}

        const expectedRevision = this.seenOutlineRevision(agent, cwd, outlineId)
        return {sessionId: String(agent.id), ...(expectedRevision === undefined ? {} : {expectedRevision})}
    }

    // 激活大纲是否在本会话上次查看后被别处改动；首次见到时只记下，不算过时。过时状态保留到本会话 get_outline 或自己写入为止
    private async staleOutlineOf(agent: Agent, cwd: string, outlineId: string): Promise<StaleOutlineNotice | undefined> {
        const outline = await this.outlinesFor(cwd).read(outlineId).catch(() => null)
        if (outline === null) return undefined

        const seen = this.seenOutlineRevision(agent, cwd, outlineId)
        if (seen === undefined || outline.lastWriterSessionId === String(agent.id)) {
            this.markOutlineSeen(agent, cwd, outline)
            return undefined
        }

        return outline.revision > seen ? {writerSessionId: outline.lastWriterSessionId, seenRevision: seen, revision: outline.revision} : undefined
    }

    private afterOutlineWrite(agent: Agent | null, cwd: string, outline: Outline): Outline {
        if (agent !== null) this.markOutlineRead(agent, cwd, outline)
        this.publishLearning(cwd)
        return outline
    }

    async saveOutline(cwd: string, outline: Outline, writer: Agent | null): Promise<Outline> {
        for (const artifactId of outlineArtifactIds(outline)) if (!await this.artifactsFor(cwd).exists('lesson', artifactId)) throw new Error(`大纲引用的课程工件不存在：${artifactId}`)

        return this.afterOutlineWrite(writer, cwd, await this.outlinesFor(cwd).write(outline, this.writerOf(writer, cwd, outline.id)))
    }

    async updateOutlineArtifactBinding(cwd: string, outlineId: string, lessonId: string, artifactId: string | null, writer: Agent | null): Promise<Outline> {
        if (artifactId !== null && !await this.artifactsFor(cwd).exists('lesson', artifactId)) throw new Error(`课程工件不存在：${artifactId}`)

        return this.afterOutlineWrite(writer, cwd, await this.outlinesFor(cwd).updateArtifactBinding(outlineId, lessonId, artifactId, this.writerOf(writer, cwd, outlineId)))
    }

    // 若无活跃Run->删：本身、连带的RP、只挂本的课程工件、只挂本RP的复习工件
    async deleteOutline(cwd: string, id: string): Promise<void> {
        const target = await this.outlinesFor(cwd).read(id)
        if (target === null) throw new Error(`纲目不存在：${id}`)

        // 收集连带情况

        const remainingOutlines = (await this.listOutlines(cwd)).filter(outline => outline.id !== id)
        const retainedLessons = new Set(remainingOutlines.flatMap(outline => outlineArtifactIds(outline)))

        const removedPlans = (await this.reviewPlansFor(cwd).list()).filter(plan => plan.outlineId === id)
        const retainedPlans = (await this.reviewPlansFor(cwd).list()).filter(plan => plan.outlineId !== id)

        const retainedReviews = new Set(retainedPlans.flatMap(plan => plan.rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId])))
        const temporaryReviews = new Set((await this.reviewPlansFor(cwd).temporaryManifest()).rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId]))

        // 盘算删除

        const lessonDeletions = outlineArtifactIds(target).filter(artifactId => !retainedLessons.has(artifactId))
        const reviewDeletions = removedPlans.flatMap(plan => plan.rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId])).filter(artifactId => !retainedReviews.has(artifactId) && !temporaryReviews.has(artifactId))

        for (const artifactId of lessonDeletions) await this.confirmArtifactHasNoActiveRun(cwd, 'lesson', artifactId)
        for (const artifactId of reviewDeletions) await this.confirmArtifactHasNoActiveRun(cwd, 'review', artifactId)

        // 真正删除

        await this.outlinesFor(cwd).delete(id)
        for (const plan of removedPlans) await this.reviewPlansFor(cwd).delete(plan.id)
        for (const artifactId of lessonDeletions) await this.artifactsFor(cwd).delete('lesson', artifactId)
        for (const artifactId of reviewDeletions) await this.artifactsFor(cwd).delete('review', artifactId)

        // 挂在纲目下的笔记不跟着删，解除归属退化成全局笔记：笔记是插件级数据，不该被删课连坐
        await this.notes.detachOutline(id)

        this.publishLearning(cwd)
    }

    async deleteArtifact(cwd: string, kind: ArtifactKind, artifactId: string): Promise<void> {
        // 校验

        if (!await this.artifactsFor(cwd).exists(kind, artifactId)) throw new Error(`工件不存在：${kind}/${artifactId}`)

        if (kind === 'lesson') {
            const referenced = (await this.listOutlines(cwd)).some(outline => outlineArtifactIds(outline).includes(artifactId))
            if (referenced) throw new Error('仍被大纲课程引用的工件不能删除')
        }

        if (kind === 'review') {
            const planned = (await this.reviewPlansFor(cwd).list()).some(plan => plan.rounds.some(round => round.artifactId === artifactId))
            if (planned) throw new Error('仍被复习计划引用的工件不能删除')
        }

        await this.confirmArtifactHasNoActiveRun(cwd, kind, artifactId)

        // 删除

        if (kind === 'review') await this.reviewPlansFor(cwd).removeTemporaryRoundsForArtifact(artifactId)
        await this.artifactsFor(cwd).delete(kind, artifactId)

        this.publishLearning(cwd)
    }

    async updateOutlineWorkflow(cwd: string, id: string, phase: OutlinePhase, currentLessonId: string | null, writer: Agent | null): Promise<Outline> {
        return this.afterOutlineWrite(writer, cwd, await this.outlinesFor(cwd).transition(id, phase, currentLessonId, this.writerOf(writer, cwd, id)))
    }

    // 记下已经提议过小测的分组，同一个分组只提议一次
    async markGroupsQuizzed(cwd: string, id: string, groupIds: readonly string[], writer: Agent | null): Promise<Outline> {
        return this.afterOutlineWrite(writer, cwd, await this.outlinesFor(cwd).markGroupsQuizzed(id, groupIds, this.writerOf(writer, cwd, id)))
    }

    // ---复习计划---

    async createReviewPlan(cwd: string, input: ReviewPlanCreationInput): Promise<PreparedReviewPlan> {
        return this.reviewPlansFor(cwd).create(input)
    }

    async saveReviewPlan(cwd: string, prepared: PreparedReviewPlan): Promise<ReviewPlan> {
        await this.reviewPlansFor(cwd).write(prepared.plan)

        this.publishLearning(cwd)

        return prepared.plan
    }

    // 删：本身、非保留工件则仅删自身工件
    async deleteReviewPlan(cwd: string, id: string, preserveArtifacts: boolean): Promise<void> {
        const plan = await this.reviewPlansFor(cwd).read(id)
        if (plan === null) throw new Error(`复习计划不存在：${id}`)

        // 收集和盘算

        const artifactIds = [...new Set(plan.rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId]))]
        const otherReferences = new Set((await this.reviewPlansFor(cwd).list()).filter(other => other.id !== id).flatMap(other => other.rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId])))
        const temporary = new Set((await this.reviewPlansFor(cwd).temporaryManifest()).rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId]))
        const deletions = artifactIds.filter(artifactId => !otherReferences.has(artifactId) && !temporary.has(artifactId))

        if (!preserveArtifacts) for (const artifactId of deletions) await this.confirmArtifactHasNoActiveRun(cwd, 'review', artifactId)
        if (preserveArtifacts) for (const round of plan.rounds) if (round.artifactId !== undefined && !otherReferences.has(round.artifactId) && !temporary.has(round.artifactId)) await this.reviewPlansFor(cwd).preserveArtifactAsTemporary(plan.outlineId, plan.lessonId, round.artifactId)

        // 真正删除

        await this.reviewPlansFor(cwd).delete(id)
        if (!preserveArtifacts) for (const artifactId of deletions) await this.artifactsFor(cwd).delete('review', artifactId)

        this.publishLearning(cwd)
    }

    // ---复习计划的回合---

    async claimReviewPlanRound(cwd: string, planId: string, force: boolean): Promise<{plan: ReviewPlan; round: ReviewPlan['rounds'][number]}> {
        const claimed = await this.reviewPlansFor(cwd).claim(planId, force)

        this.publishLearning(cwd)

        return claimed
    }

    async updateReviewPlanRoundArtifactBinding(cwd: string, planId: string, roundId: string, artifactId: ArtifactId): Promise<ReviewPlan> {
        await this.confirmReviewArtifact(cwd, artifactId)

        const plan = await this.reviewPlansFor(cwd).updateRoundArtifactBinding(planId, roundId, artifactId)

        this.publishLearning(cwd)

        return plan
    }

    async updateTemporaryReviewPlanRoundArtifactBinding(cwd: string, roundId: string, artifactId: ArtifactId): Promise<TemporaryReviewPlanRoundManifest> {
        await this.confirmReviewArtifact(cwd, artifactId)

        const manifest = await this.reviewPlansFor(cwd).updateTemporaryRoundArtifactBinding(roundId, artifactId)

        this.publishLearning(cwd)

        return manifest
    }

    async claimTemporaryReviewPlanRound(cwd: string, outlineId: string, lessonId: string): Promise<{manifest: TemporaryReviewPlanRoundManifest; round: TemporaryReviewPlanRoundManifest['rounds'][number]}> {
        const outline = await this.outlinesFor(cwd).read(outlineId)
        if (outline === null || !outline.workflow.completedLessonIds.includes(lessonId)) throw new Error('只有已经学完的课程才能开始临时复习')

        const round = await this.reviewPlansFor(cwd).claimTemporary(outlineId, lessonId)

        this.publishLearning(cwd)

        return round
    }

    // 事务：把完成的临时RPR转到正式RP中（会校验Round工件已批注）
    async adoptTemporaryReviewPlanRound(cwd: string, temporaryRoundId: string, planId: string): Promise<ReviewPlan> {
        const manifest = await this.reviewPlansFor(cwd).temporaryManifest()
        const temporary = manifest.rounds.find(round => round.id === temporaryRoundId)
        if (temporary === undefined || temporary.artifactId === undefined) throw new Error('临时复习期次不存在或尚未绑定工件')

        await this.confirmCompletedReviewedArtifact(cwd, temporary.artifactId)

        const adopted = await this.reviewPlansFor(cwd).adoptTemporaryRound(temporaryRoundId, planId)

        this.publishLearning(cwd)

        return adopted.plan
    }

    // 事务：把RP的活跃Round给完成掉（会校验Round工件已批注）
    async completeReviewPlan(cwd: string, planId: string, rating: ReviewRating): Promise<ReviewPlan> {
        const plan = await this.reviewPlansFor(cwd).read(planId)
        if (plan === null) throw new Error(`复习计划不存在：${planId}`)

        const active = plan.rounds.filter(round => round.state === 'active')
        if (active.length !== 1 || active[0]?.artifactId === undefined) throw new Error('复习计划的活跃期次尚未绑定复习工件')

        await this.confirmCompletedReviewedArtifact(cwd, active[0].artifactId)
        const updated = await this.reviewPlansFor(cwd).complete(planId, rating)

        this.publishLearning(cwd)

        return updated
    }

    // 确定存在复习工件
    private async confirmReviewArtifact(cwd: string, artifactId: ArtifactId): Promise<void> {
        if (!isValidArtifactId(artifactId)) throw new Error(`复习工件哈希无效：${artifactId}`)
        if (!await this.artifactsFor(cwd).exists('review', artifactId)) throw new Error(`复习工件不存在：${artifactId}`)
    }

    // 确定复习工件已完成（完成批改了）
    private async confirmCompletedReviewedArtifact(cwd: string, artifactId: ArtifactId): Promise<void> {
        await this.confirmReviewArtifact(cwd, artifactId)
        const runs = await this.runs.list('review', artifactId, cwd)

        for (const run of runs) if (run.state === 'completed' && run.hasFeedback) return

        throw new Error(`复习工件尚无已完成且已批改的 Run：${artifactId}`)
    }

    // ---和RUN有关系---

    // 无则开，有则续
    async obtainDirectRun(cwd: string, kind: ArtifactKind, artifactId: string): Promise<RunRef> {
        const run = await this.runs.obtain({cwd, kind, artifactId})

        this.publishLearning(cwd)

        return run
    }

    // 把Outcome写啊一个个
    async finishRun(ref: RunRef, outcome: RunOutcome): Promise<{outcome: RunOutcome; alreadyFinished: boolean}> {
        const finished = await this.runs.finish(ref, outcome)
        if (!finished.alreadyFinished) this.ctx.logger.info(`Run ${ref.runId}（${ref.kind}/${ref.artifactId}）终结为 ${finished.outcome.state}`)

        this.publishLearning(ref.cwd)

        return finished
    }

    async saveFeedback(ref: RunRef, payload: unknown): Promise<void> {
        await this.runs.saveFeedback(ref, payload)
        this.publishLearning(ref.cwd)
    }

    // 一个金方法：Present（现在只限InBand。会独占“InBand权”）。Direct不算Present也不独占。PresentOutcome不是RunOutcome。Present绑Call生命周期
    async presentArtifact(agent: Agent, kind: ArtifactKind, path: string, callId: string, signal: AbortSignal, runId?: string): Promise<{outcome: PresentOutcome; descriptor?: ArtifactRunDescriptor}> {
        return presentInBand({runs: this.runs, presentations: this.inBandPresentations, files: cwd => this.filesFor(cwd), describe: run => this.describeRun(run), changed: cwd => this.publishLearning(cwd), log: this.ctx.logger}, {sessionId: String(agent.id), cwd: this.getCurrentSessionCwd(agent), kind, path, callId, signal, timeoutMs: this.config.presentTimeoutMs, ...(runId === undefined ? {} : {runId})})
    }

    // 当前进行中的
    async livePresent(cwd: string, callId: string): Promise<ArtifactRunDescriptor | null> {
        const lease = this.inBandPresentations.forCall(callId)
        if (lease === null) return null

        // 前端传来的 cwd 与工具侧记下的未必逐字节相同（分隔符、盘符大小写、末尾斜杠），
        // 早先直接比对字符串，一旦不等就永远取不到描述符，视图便永远停在折叠态
        if (!samePath(lease.run.cwd, cwd)) return null

        return this.describeRun(lease.run)
    }

    async describeRun(run: RunRef): Promise<ArtifactRunDescriptor> {
        return {version: 2, workspaceId: generateWorkspaceHashIdOf(run.cwd), kind: run.kind, artifactId: run.artifactId, title: await this.artifactsFor(run.cwd).title(run.kind, run.artifactId), runId: run.runId, url: this.getRunUrl(run.cwd, run.kind, run.artifactId, run.runId)}
    }

    // ---工件这一块---

    async listArtifacts(cwd: string, kind: ArtifactKind): Promise<ArtifactSummary[]> {
        const artifacts = await this.artifactsFor(cwd).list(kind, (artifactKind, artifactId) => this.runs.list(artifactKind, artifactId, cwd))

        return artifacts.map(artifact => ({...artifact, previewUrl: this.getArtifactUrl(cwd, kind, artifact.artifactId), runs: artifact.runs.map(run => {
            const lease = this.inBandPresentations.forRun({cwd, kind, artifactId: artifact.artifactId, runId: run.runId})
            // callId 一并带出去：前端靠它把提醒定位到对话流里那张正在等待作答的卡片
            return lease === null ? run : {...run, inBandSessionId: lease.sessionId, inBandCallId: lease.callId}
        })}))
    }

    private async confirmArtifactHasNoActiveRun(cwd: string, kind: ArtifactKind, artifactId: string): Promise<void> {
        const active = (await this.runs.list(kind, artifactId, cwd)).some(run => run.state === 'active')

        if (active) throw new Error('工件仍有进行中的 Run，不能删除')
    }

    // 分配一个新工件身份，供模型随后用官方 write/edit 工具写入
    async allocateArtifact(cwd: string, kind: ArtifactKind): Promise<{artifactId: ArtifactId; path: string}> {
        await this.filesFor(cwd).createLearningWorkspace()
        return this.artifactsFor(cwd).allocate(kind)
    }

    // ---URL：一律为同源相对路径，由前端按当前页面 origin 解析---

    // 只读预览 URL 带本进程签发的凭证，工件页面不依赖 Dsh 的 cookie 鉴权
    getArtifactUrl(cwd: string, kind: ArtifactKind, artifactId: string): string {
        return this.previews.artifactUrl(cwd, kind, artifactId)
    }

    // Run 页面以不可猜的 runId 本身作为凭证
    getRunUrl(cwd: string, kind: ArtifactKind, artifactId: string, runId: string): string {
        return this.previews.runUrl(cwd, kind, artifactId, runId)
    }

    previewKeyOf(workspaceId: string, kind: ArtifactKind, artifactId: string): string {
        return this.previews.keyOf(workspaceId, kind, artifactId)
    }

    verifyPreviewKey(workspaceId: string, kind: ArtifactKind, artifactId: string, key: string): boolean {
        return this.previews.verify(workspaceId, kind, artifactId, key)
    }

    // ---剩余金典会话内容---

    // 拍摄快照，用于Turn钩子注入最新
    async snapshotLearningWorkspaceState(cwd: string, activeOutlineId: string | null): Promise<LearningSnapshot> {
        return snapshotLearningWorkspaceState({files: (path: string) => this.filesFor(path), outlines: (path: string) => this.outlinesFor(path), reviewPlans: (path: string) => this.reviewPlansFor(path)}, cwd, activeOutlineId)
    }

    // ---通知前端---

    private publishWorkspace(cwd: string): void {
        this.dataChanges.publish('workspace', generateWorkspaceHashIdOf(cwd))
    }

    private publishLearning(cwd: string): void {
        this.dataChanges.publish('learning', generateWorkspaceHashIdOf(cwd))
    }
}

export default LearningService
