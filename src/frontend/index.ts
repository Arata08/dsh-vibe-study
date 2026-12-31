// DVS 浏览器端：负责生命周期控制、学习/笔记数据源，以及三个 UI contribution

import type {Context as ClientContext} from '@deepseek-ai/cordis'
import type {SessionId} from '@deepseek-ai/dsh-session/types'
import {createSnapshotStore, type BoundActions, type SnapshotStore} from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-locale/client' // 仅用于合并 ctx.locale 的 Context 类型
import type {} from '@deepseek-ai/dsh-api-session-controller/client' // 仅用于合并 ctx.sessions 的 Context 类型
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client' // 仅用于合并 ctx.workspaces 的 Context 类型
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client' // 仅用于合并 ctx.uiWorkspace 的 Context 类型
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client' // 仅用于合并 ctx.slots 的 Context 类型
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client' // 仅用于合并 conversation.view、header utilities 等 SlotMap 类型
import type {ConversationStore} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {abortRun, buildNotesActions, createDirectRun, deleteLearningEntity, fetchLearningData, fetchLearningWorkspace, fetchNotes, inbandPresentExisting, openDataChangeStream, openInteractionStream, respondToInteraction, resolveDescriptor, runUrl, startDueReview} from './api.ts'
import {openOrFocusTutorSession} from './sidechat-tutor.ts'
import type {ArtifactPresentationCardInject, LearningApi, LearningViewInject, NotesActions, NotesCardInject, PresentToolViewInject, ReviewDueCardInject} from './contract.ts'
import {LearningView} from './LearningView.tsx'
import {ArtifactPresentationCard} from './ArtifactPresentationCard.tsx'
import {en, NS, zh} from './locales.ts'
import {startSettingsStream, uiLocaleTag} from './i18n.ts'
import {VibeStudySettingsCard} from './PluginSettingsCard.tsx'
import {NotesCard} from './NotesCard.tsx'
import {OutlineCard} from './OutlineCard.tsx'
import {ReviewDueCard} from './ReviewDueCard.tsx'
import {InBandPresentArtifactView} from './InBandPresentArtifactView.tsx'
import {InteractionDialog} from './InteractionDialog.tsx'
import {createDvsViewStore, idleLearningDomain, idleNotesDomain, idleWorkspaceDomain} from './stores.ts'
import type {ArtifactCategory} from '../shared/artifacts.ts'
import type {DataChangeDto, InbandPresentResult} from '../shared/api.ts'
import {CORDIS_EFFECT_DATA_CHANGE_SUBSCRIBER, CORDIS_EFFECT_DICTIONARIES, CORDIS_EFFECT_LEARNING_DATA_CONTROLLER, CORDIS_EFFECT_LEARNING_VIEW_TAB, CORDIS_EFFECT_LIFECYCLE_CONTROLLER, CORDIS_SLOT_CONVERSATION_VIEW, CORDIS_SLOT_FOR_MY_EX_PANEL, CORDIS_SLOT_INPUT_DOCK, CORDIS_SLOT_TOOL_CALL_TOOLVIEW, DVS_INTERACTION_DIALOG_ID, LEARNING_NOTES_CARD_ID, LEARNING_OUTLINE_CARD_ID, LEARNING_PRESENT_CARD_ID, LEARNING_REVIEW_DUE_CARD_ID, LEARNING_VIEW_ID, PRESENT_FOCUS_EVENT} from '../shared/constants.ts'
import {samePath} from '../shared/path.ts'
import type {LearningSourceState, NotesSourceState, WorkspaceSourceState} from './state.ts'

// 必需服务，目标 slot 由 ui-conversation 声明，因此 apply 会通过 slots.inject 等待它们
export const inject = ['slots', 'sessions', 'workspaces', 'locale', 'uiWorkspace', 'uiConversation']

// 借外壳写入口用的空占位 id：渲染为空，只在注入时把外壳的 setView 交出来
const DVS_VIEW_SWITCH_ID = 'dvs-view-switch'

// 借 setView 用的空占位组件：它本身不渲染任何东西
function ViewSwitchPlaceholder(): null {
    return null
}

// 官方“当前选中会话”的 store：uiWorkspace 未公开它，只能按运行时形状取用
interface MainSelectionStore {
    getSnapshot(): {readonly sessionId?: SessionId}
    subscribe(listener: () => void): () => void
}

// 反射取得 uiWorkspace 私有的 selection；形状不符（如上游改名）时返回 null，由调用方退回常驻 tab
function probeMainSelection(uiWorkspace: unknown): MainSelectionStore | null {
    const selection = (uiWorkspace as {selection?: Partial<MainSelectionStore>} | undefined)?.selection
    return typeof selection?.getSnapshot === 'function' && typeof selection.subscribe === 'function' ? selection as MainSelectionStore : null
}

// 注册学习视图与两张常驻面板，并维护对应的数据生命周期。前端的 Cordis
export function apply(ctx: ClientContext): void {
    ctx.effect(() => ctx.locale.register(NS, {zh, en}), CORDIS_EFFECT_DICTIONARIES)

    // 标签文案跟随语言偏好：auto 时用宿主界面语言
    const makeLabelT = () => {
        const dict = uiLocaleTag() === 'en' ? en : zh
        return (key: keyof typeof en): string => dict[key]
    }
    const t = makeLabelT()
    const store = createDvsViewStore()

    // 语言设置流：跨标签页或设置页改语言时同步刷新界面
    ctx.effect(() => startSettingsStream(), 'dvs: language settings stream')

    // 插件详情页「设置」标签中注入 Vibe Study 的语言选择卡片
    ctx.slots.inject('plugins.bundle.settings', () => ctx.slots.register({
        name: 'plugins.bundle.settings',
        id: 'dvs-language-settings',
        order: 10,
    }, VibeStudySettingsCard))

    // 数据源：引擎快照 store 经 hooks 通道提供给组件
    const learningSource: SnapshotStore<LearningSourceState> = createSnapshotStore({learning: idleLearningDomain()})
    const notesSource: SnapshotStore<NotesSourceState> = createSnapshotStore({notes: idleNotesDomain()})
    const workspaceSource: SnapshotStore<WorkspaceSourceState> = createSnapshotStore({workspace: idleWorkspaceDomain()})

    // 当前会话：优先跟随官方选择；取不到时由学习视图渲染时上报所在会话
    const mainSelection = probeMainSelection(ctx.uiWorkspace)
    if (mainSelection === null) console.warn('[DVS] 未能取得官方的当前会话选择，学习 tab 改为常驻显示')

    const reportedSession: SnapshotStore<{sessionId: SessionId | null}> = createSnapshotStore({sessionId: null})
    const reportSession = (sessionId: SessionId): void => { if (reportedSession.getSnapshot().sessionId !== sessionId) reportedSession.set({sessionId}) }

    const getCurrentSessionIdOrNull = (): SessionId | null => mainSelection === null ? reportedSession.getSnapshot().sessionId : mainSelection.getSnapshot().sessionId ?? null
    const subscribeCurrentSession = (listener: () => void): (() => void) => mainSelection === null ? reportedSession.subscribe(listener) : mainSelection.subscribe(listener)

    // 解析会话所属工作区 cwd，优先使用会话列表，缺失时回退到工作区列表
    const getCwdOrNullBySessionId = (sessionId: SessionId): string | null => {
        const row: {readonly cwd?: string} | undefined = ctx.sessions.list.getSnapshot().byId[sessionId]
        if (row?.cwd !== undefined && row.cwd !== '') return row.cwd

        const workspaces = ctx.workspaces.list.getSnapshot()
        const workspace = workspaces.items.find(item => item.sessionIds.includes(sessionId))
        return workspace?.path ?? null
    }

    // 解析会话所属的 Dsh 工作区：先看哪个工作区收录了它，再按目录匹配
    const getDshWorkspaceIdOrNull = (sessionId: SessionId) => {
        const items = ctx.workspaces.list.getSnapshot().items
        const member = items.find(item => item.sessionIds.includes(sessionId))
        if (member !== undefined) return member.workspaceId

        const cwd = getCwdOrNullBySessionId(sessionId)
        return cwd === null ? null : items.find(item => samePath(item.path, cwd))?.workspaceId ?? null
    }

    // 刷新全局笔记并合并并发请求，失败时将错误写入笔记域
    let notesInFlight: Promise<void> | null = null
    const refreshNotes = (): Promise<void> => {
        if (notesInFlight !== null) return notesInFlight

        const run = (async (): Promise<void> => {
            const previous = notesSource.getSnapshot().notes
            notesSource.set({notes: {...previous, phase: 'loading'}})

            try {
                const notes = await fetchNotes()
                notesSource.set({notes: {phase: 'ready', notes, error: null}})
            } catch (error: unknown) {
                notesSource.set({notes: {...previous, phase: 'error', error: error instanceof Error ? error.message : String(error)}})
            } finally {
                notesInFlight = null
            }
        })()

        notesInFlight = run
        return run
    }

    // 按 cwd 探测工作区能力，generation 用于丢弃旧 cwd 的迟到响应
    let workspaceGeneration = 0
    const loadLearningWorkspace = async (cwd: string): Promise<void> => {
        const generation = ++workspaceGeneration

        try {
            const workspace = await fetchLearningWorkspace(cwd)
            if (generation !== workspaceGeneration) return
            workspaceSource.set({workspace: {cwd, workspaceId: workspace.workspaceId, isLearningWorkspace: workspace.isLearningWorkspace}})
        } catch (error: unknown) {
            if (generation !== workspaceGeneration) return
            workspaceSource.set({workspace: {cwd, workspaceId: null, isLearningWorkspace: false}})
        }
    }

    // 按 cwd 加载学习域，generation 用于丢弃旧 cwd 的迟到响应
    let learningGeneration = 0
    const loadLearningData = async (cwd: string): Promise<void> => {
        const generation = ++learningGeneration

        const previous = learningSource.getSnapshot().learning
        learningSource.set({learning: {...previous, phase: 'loading'}})

        try {
            const data = await fetchLearningData(cwd)
            if (generation !== learningGeneration) return

            learningSource.set({learning: {phase: 'ready', data, error: null}})
        } catch (error: unknown) {
            if (generation !== learningGeneration) return

            const message = error instanceof Error ? error.message : String(error)
            const unknownWorkspace = message.includes('404') && message.includes('未知的工作区')

            if (unknownWorkspace) {
                learningSource.set({learning: {phase: 'idle', data: null, error: null}})
                return
            }

            learningSource.set({learning: {...previous, phase: 'error', error: message}})
        }
    }

    // TIPS：当前会话的 cwd；无当前会话或无工作区时返回 null
    const getCurrentSessionCwdOrNull = (): string | null => {
        const sessionId = getCurrentSessionIdOrNull()
        return sessionId === null ? null : getCwdOrNullBySessionId(sessionId)
    }

    // TIPS：生命周期控制器：订阅当前会话与 sessions list，cwd 变化时重载
    ctx.effect(() => {
        let lastCwd: string | null | undefined = undefined

        const evaluate = (): void => {
            const cwd = getCurrentSessionCwdOrNull()
            if (cwd === lastCwd) return

            lastCwd = cwd

            if (cwd === null) {
                workspaceSource.set({workspace: idleWorkspaceDomain()})
            } else void loadLearningWorkspace(cwd)
        }

        void refreshNotes()

        const disposeList = ctx.sessions.list.subscribe(evaluate)
        const disposeCurrent = subscribeCurrentSession(evaluate)
        evaluate()

        return () => {
            disposeList()
            disposeCurrent()
        }
    }, CORDIS_EFFECT_LIFECYCLE_CONTROLLER)

    // 构造单个会话使用的学习 API，包括刷新、展示和工件 URL
    const makeApi = (sessionId: SessionId): LearningApi => {
        const refresh = async (): Promise<void> => {
            const cwd = getCwdOrNullBySessionId(sessionId)
            if (cwd === null) throw new Error('DVS（前端）：当前会话没有工作区 cwd')

            await loadLearningData(cwd)
        }

        const ensureWorkspaceId = async (): Promise<string | null> => {
            const cwd = getCwdOrNullBySessionId(sessionId)
            if (cwd === null) return null

            const workspace = workspaceSource.getSnapshot().workspace
            if (workspace.cwd === cwd && workspace.workspaceId !== null) return workspace.workspaceId

            await loadLearningWorkspace(cwd)
            const next = workspaceSource.getSnapshot().workspace
            return next.cwd === cwd ? next.workspaceId : null
        }

        const knownWorkspaceId = (): string => {
            const cwd = getCwdOrNullBySessionId(sessionId)
            const workspace = workspaceSource.getSnapshot().workspace
            return cwd !== null && workspace.cwd === cwd ? workspace.workspaceId ?? '' : ''
        }

        // 目标为空表示新会话：先在同一 Dsh 工作区建会话并打开它（打开即令其上线），再投递意图
        const deliverTo = async (targetSessionId: string, deliver: (target: string, freshSession: boolean) => Promise<InbandPresentResult>): Promise<InbandPresentResult> => {
            // 投给已有会话时一律切过去：目标若是别的会话，用户得看到模型接手；
            // 若是当前会话，人此刻多半正停在学习页，也要把主区域拉回对话，
            // 否则课件呈现出去了、批改也写出来了，用户却还盯着纲目树看不见
            if (targetSessionId !== '') {
                ctx.uiWorkspace.openSession(targetSessionId as SessionId)
                return deliver(targetSessionId, false)
            }

            // 必须按 workspaceId 新建：只按 cwd 新建的会话不会挂进工作区，侧栏会把它归入“未分组”
            const workspaceId = getDshWorkspaceIdOrNull(sessionId)
            if (workspaceId === null) throw new Error('DVS：找不到当前会话所属的 Dsh 工作区，无法在其中新建会话')

            const created = await ctx.sessions.create({workspaceId})
            console.info(`[DVS] 已为带内学习新建会话 ${String(created)}`)
            ctx.uiWorkspace.openSession(created)
            return deliver(String(created), true)
        }

        const urlFor = (category: ArtifactCategory, artifactId: string): string => {
            const data = learningSource.getSnapshot().learning.data
            const list = data === null ? [] : category === 'lessons' ? data.lessons : category === 'reviews' ? data.reviews : data.quizzes
            return list.find(artifact => artifact.artifactId === artifactId)?.previewUrl ?? 'about:blank'
        }

        return {
            refresh,
            createDirectRun: async (category, artifactId) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                return createDirectRun(ws, category, artifactId)
            },
            abortRun: async (category, artifactId, runId) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                await abortRun(ws, category, artifactId, runId)
            },
            inbandPresentExisting: async (category, artifactId, targetSessionId, outlineMode, runId) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                return deliverTo(targetSessionId, (target, fresh) => inbandPresentExisting(ws, category, artifactId, target, sessionId, outlineMode, fresh, runId))
            },
            startDueReview: async (planId, targetSessionId, outlineMode) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                return deliverTo(targetSessionId, (target, fresh) => startDueReview(ws, planId, target, sessionId, outlineMode, fresh))
            },
            deleteOutline: async id => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                await deleteLearningEntity(ws, {target: 'outline', id})
            },
            deleteReviewPlan: async (id, preserveArtifacts) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                await deleteLearningEntity(ws, {target: 'review-plan', id, preserveArtifacts})
            },
            deleteArtifact: async (category, artifactId) => {
                const ws = await ensureWorkspaceId()
                if (ws === null) throw new Error('DVS：当前会话没有工作区 cwd')
                await deleteLearningEntity(ws, {target: 'artifact', category, artifactId})
            },
            sessionTitle: id => ctx.sessions.list.getSnapshot().byId[id as SessionId]?.displayTitle ?? null,
            runUrl: (category, artifactId, runId) => runUrl(knownWorkspaceId(), category, artifactId, runId),
            artifactUrl: urlFor,
        }
    }

    const makeNotes = (): NotesActions => buildNotesActions()

    // 订阅后端数据失效信号，只触发重新拉取，不在前端推导第二套业务状态
    ctx.effect(() => {
        const onChange = (change: DataChangeDto): void => {
            if (change.channel === 'notes') { void refreshNotes(); return }
            if (change.channel === 'reset') {
                const cwd = getCurrentSessionCwdOrNull()
                if (cwd !== null) void loadLearningWorkspace(cwd)
                void refreshNotes()
                return
            }
            const workspace = workspaceSource.getSnapshot().workspace
            if (change.workspaceId !== workspace.workspaceId) return

            const cwd = getCurrentSessionCwdOrNull()
            if (cwd === null) return
            if (change.channel === 'workspace') void loadLearningWorkspace(cwd)
            else if (workspace.isLearningWorkspace) void loadLearningData(cwd)
        }

        const source = openDataChangeStream(onChange)
        return () => source.close()
    }, CORDIS_EFFECT_DATA_CHANGE_SUBSCRIBER)

    // 学习数据控制器：只看工作区域能力；能力变化时加载或重置学习内容
    ctx.effect(() => {
        let lastIdentity: string | null = null

        const evaluate = (): void => {
            const workspace = workspaceSource.getSnapshot().workspace
            const identity = `${workspace.cwd ?? ''}|${workspace.workspaceId ?? ''}|${workspace.isLearningWorkspace}`
            if (identity === lastIdentity) return

            lastIdentity = identity
            if (workspace.cwd === null || !workspace.isLearningWorkspace) {
                learningSource.set({learning: idleLearningDomain()})
                return
            }

            void loadLearningData(workspace.cwd)
        }

        const disposer = workspaceSource.subscribe(evaluate)
        evaluate()
        return disposer
    }, CORDIS_EFFECT_LEARNING_DATA_CONTROLLER)

    // 主区域切回对话：外壳用 Conversation store 的 view 字段选 View，
    // 而 0.3.0 的 openView 只能带焦点跳转、chat 视图又没有 accepts，切不回 Chat；
    // 故借一枚渲染为空的注册项把外壳自己的 setView 借出来，由它改写这个选择
    const CHAT_VIEW_ID = 'chat'
    const conversationViewWriters = new Map<string, (view: string) => void>()

    const switchToChat = (sessionId: SessionId): void => {
        try {
            ctx.uiConversation.binding(sessionId).activate(CHAT_VIEW_ID)
        } catch (error: unknown) {
            console.warn('[DVS] 切回对话失败：', error)
        }
        conversationViewWriters.get(String(sessionId))?.(CHAT_VIEW_ID)
    }

    ctx.effect(() => {
        let utilitiesDeclared = false
        let disposer: (() => void) | null = null
        // 外壳的 conversation.session 注册后才拿得到它挂着的 store，故等它出现再注册占位项
        const claim = (): void => {
            if (!utilitiesDeclared || disposer !== null) return
            const declared = ctx.slots.entries('conversation.session').find(entry => entry.store !== undefined)?.store
            if (declared === undefined || typeof declared === 'function') return
            disposer = ctx.slots.register({
                name: CORDIS_SLOT_FOR_MY_EX_PANEL, id: DVS_VIEW_SWITCH_ID, order: 5,
                store: declared as unknown as ConversationStore,
                inject: (sessionId: SessionId, actions: BoundActions<ConversationStore>) => {
                    conversationViewWriters.set(String(sessionId), actions.setView)
                    return {}
                },
            }, ViewSwitchPlaceholder)
        }
        const disposeInject = ctx.slots.inject(CORDIS_SLOT_FOR_MY_EX_PANEL, () => {
            utilitiesDeclared = true
            claim()
            return () => { utilitiesDeclared = false }
        })
        const unsubscribe = ctx.slots.subscribe('conversation.session', claim)
        return () => {
            disposeInject()
            unsubscribe()
            disposer?.()
            disposer = null
        }
    }, 'dvs: view switch')

    // 注册学习 tab。兜底模式下视图渲染时上报所在会话，推迟到渲染之后以免在渲染中改 store
    const registerLearningView = (): (() => void) => ctx.slots.inject(CORDIS_SLOT_CONVERSATION_VIEW, () => ctx.slots.register({
        name: CORDIS_SLOT_CONVERSATION_VIEW, id: LEARNING_VIEW_ID, order: 20, locale: NS, label: () => (uiLocaleTag() === 'en' ? en : zh)['view.label'], store,
        inject: (sessionId, _): LearningViewInject => {
            if (mainSelection === null) queueMicrotask(() => reportSession(sessionId))
            return {
                api: makeApi(sessionId),
                notes: makeNotes(),
                switchToChat: () => { switchToChat(sessionId) },
                hooks: {learning: learningSource, notes: notesSource},
            }
        },
    }, LearningView))

    // TIPS：学习 tab：能跟随当前会话时只在学习工作区挂载；跟随不了就常驻，由视图自己显示未进入状态
    ctx.effect(() => {
        if (mainSelection === null) return registerLearningView()

        let viewDisposer: (() => void) | null = null

        const evaluate = (): void => {
            // 是学习工作区就挂，反之消
            const isLearningWorkspace = workspaceSource.getSnapshot().workspace.isLearningWorkspace

            if (isLearningWorkspace && viewDisposer === null) viewDisposer = registerLearningView()
            else if (!isLearningWorkspace && viewDisposer !== null) {
                viewDisposer()
                viewDisposer = null
            }
        }

        const unsubscribe = workspaceSource.subscribe(evaluate)
        evaluate()

        return () => {
            unsubscribe()
            viewDisposer?.()
        }
    }, CORDIS_EFFECT_LEARNING_VIEW_TAB)

    // TIPS：两张面板【常驻注册】，具体显隐由组件根据 projection 与域状态决定
    // TODO：改到更好的挂载点

    ctx.slots.inject(CORDIS_SLOT_FOR_MY_EX_PANEL, () => ctx.slots.register({
        name: CORDIS_SLOT_FOR_MY_EX_PANEL, id: LEARNING_OUTLINE_CARD_ID, order: 30, locale: NS, store,
        inject: (sessionId: SessionId): { hooks: { learning: SnapshotStore<LearningSourceState> } } => {
            if (mainSelection === null) queueMicrotask(() => reportSession(sessionId))
            return {hooks: {learning: learningSource}}
        },
    }, OutlineCard))

    // 有课件在等作答时，在会话头部亮一张提醒卡：点一下就跳到那张课件并全屏
    // 通知目标会话的课件卡片展开并全屏；卡片可能还没渲染进时间线，故找到锚点后再发事件
    const focusPresentation = (callId: string, attempt = 0): void => {
        const node = document.querySelector(`[data-chat-anchor-key="call:${CSS.escape(callId)}"]`)
        if (node instanceof HTMLElement) {
            window.dispatchEvent(new CustomEvent(PRESENT_FOCUS_EVENT, {detail: {callId}}))
            node.scrollIntoView({block: 'center', behavior: 'smooth'})
            return
        }
        if (attempt < 50) window.setTimeout(() => focusPresentation(callId, attempt + 1), 120)
    }

    // 提醒卡可能挂在别的会话或当前会话的学习视图里：先切会话，再等目标会话的 store 挂上后切回对话视图。
    // 目标会话的 conversation.session store 挂载前拿不到它的 setView 写入口，故轮询写入口而不是只调一次。
    const openPresentation = (targetSessionId: string, callId: string): void => {
        const target = targetSessionId as SessionId
        if (getCurrentSessionIdOrNull() !== target) {
            try {
                ctx.uiWorkspace.openSession(target)
            } catch (error: unknown) {
                console.warn('[DVS] 切换到目标会话失败：', error)
                return
            }
        }

        let waitCount = 0
        const ensureChatView = (): void => {
            const hasWriter = conversationViewWriters.has(String(target))
            if (!hasWriter && waitCount < 40) {
                waitCount += 1
                window.setTimeout(ensureChatView, 40)
                return
            }

            switchToChat(target)
            // 等对话视图挂载后再定位那次呈现；找不到锚点会在 focusPresentation 内部继续等
            window.setTimeout(() => focusPresentation(callId), 60)
        }
        ensureChatView()
    }

    ctx.slots.inject(CORDIS_SLOT_FOR_MY_EX_PANEL, () => ctx.slots.register({
        name: CORDIS_SLOT_FOR_MY_EX_PANEL, id: LEARNING_PRESENT_CARD_ID, order: 25, locale: NS, store,
        inject: (sessionId: SessionId): ArtifactPresentationCardInject => {
            if (mainSelection === null) queueMicrotask(() => reportSession(sessionId))
            return {openPresentation, hooks: {learning: learningSource}}
        },
    }, ArtifactPresentationCard))

    // 有复习计划到期时在会话头部提醒：点一下就投递这次复习，与学习面板的「开始复习」同一条路
    ctx.slots.inject(CORDIS_SLOT_FOR_MY_EX_PANEL, () => ctx.slots.register({
        name: CORDIS_SLOT_FOR_MY_EX_PANEL, id: LEARNING_REVIEW_DUE_CARD_ID, order: 20, locale: NS,
        inject: (sessionId: SessionId): { card: ReviewDueCardInject, hooks: { learning: SnapshotStore<LearningSourceState> } } => ({card: {api: makeApi(sessionId)}, hooks: {learning: learningSource}}),
    }, ReviewDueCard))

    ctx.slots.inject(CORDIS_SLOT_FOR_MY_EX_PANEL, () => ctx.slots.register({
        name: CORDIS_SLOT_FOR_MY_EX_PANEL, id: LEARNING_NOTES_CARD_ID, order: 40, locale: NS, store,
        inject: (): { card: NotesCardInject, hooks: { notes: SnapshotStore<NotesSourceState>, learning: SnapshotStore<LearningSourceState> } } => ({card: {notes: makeNotes()}, hooks: {notes: notesSource, learning: learningSource}}),
    }, NotesCard))

    // TIPS：私家学习交互卡片
    // 挂在输入框上方的常驻区，而不是回合末尾：回合末尾那个 slot 要等 turn/end 才渲染，
    // 而交互恰恰是工具在 turn 内阻塞等待用户的，挂过去就是「等用户回答才结束回合，
    // 等回合结束才显示提问」的死锁，界面会永远停在工具调用那一行
    ctx.slots.inject(CORDIS_SLOT_INPUT_DOCK, () => ctx.slots.register({
        name: CORDIS_SLOT_INPUT_DOCK, id: DVS_INTERACTION_DIALOG_ID, order: 60, locale: NS,
        // sessionId 由 inject 带进来：dock 的 owner props 里只有 session 与 input
        inject: (sessionId: SessionId): {connect: (onEvent: (event: import('../shared/api.ts').InteractionEventDto) => void, onResync?: () => void) => () => void; respond: (interactionId: string, optionId: string, custom?: string) => Promise<void>} => ({
            connect: (onEvent, onResync) => { const source = openInteractionStream(sessionId, onEvent, onResync); return () => source.close() },
            respond: (interactionId, optionId, custom) => respondToInteraction(interactionId, sessionId, optionId, custom),
        }),
    }, InteractionDialog))

    // TIPS：挂载 IN-BAND工件展现 视图
    // 宿主的 wire-controller 也占了 present_artifact 这个 key，而 keyed slot 规定
    // 「同 key 同 priority 直接抛错」，我们此前没写 priority（默认 0）与它撞上，
    // 注册因此失败、退回宿主自带的通用行。抬高 priority 既避开冲突又压过它。
    ctx.slots.inject(CORDIS_SLOT_TOOL_CALL_TOOLVIEW, () => {
        try {
            return ctx.slots.register({
                name: CORDIS_SLOT_TOOL_CALL_TOOLVIEW, key: 'present_artifact', priority: 10, locale: NS,
                inject: (sessionId: SessionId): PresentToolViewInject => ({
                    resolveDescriptor: (cwd, callId) => resolveDescriptor(cwd, callId),
                    abortRun: async descriptor => abortRun(descriptor.workspaceId, descriptor.kind === 'lesson' ? 'lessons' : descriptor.kind === 'review' ? 'reviews' : 'quizzes', descriptor.artifactId, descriptor.runId),
                    // 课件里冒出的问题：在右侧栏开官方侧边答疑会话（@deepseek-ai/dsh-client-ui-sidechat）。
                    // 走官方 remote.sidechat.fork + markTutorSession（写 tutoredFrom 只读归属）+ sidebarRight.openResourceIn，
                    // 不再调用 better-sidebar < 0.34 的 sidebar/api/sidechat.start 或 openTab({type: 'sidechat'})。
                    // 组件内通过 ref 持有最新的 onOpenTutor，避免引用变化时反复解绑/重绑 message 监听。
                    notes: {notes: makeNotes()},
                    hooks: {notes: notesSource, learning: learningSource},
                    onOpenTutor: (quoteText?: string) => openOrFocusTutorSession(ctx, String(sessionId), quoteText).then(() => undefined),
                }),
            }, InBandPresentArtifactView)
        } catch (error: unknown) {
            // 注册失败会退回宿主的通用工具行，课件就展不开；必须留下可见的记录
            console.error('[DVS] present_artifact 工具视图注册失败，课件将退回通用行：', error)
            return () => undefined
        }
    })
}
