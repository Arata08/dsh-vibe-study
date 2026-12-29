// DVS 浏览器端 slot 契约：定义学习入口与两张浮动卡片注入的业务接口，组件只通过 store 与回调访问业务数据

import type {PropsRuntime, PropsStore, InjectFace, PropsLocale, HostObservable} from '@deepseek-ai/dsh-client-ui-slots'
import type {SessionId} from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client' // 仅用于引入 ui-conversation 的 SlotMap 类型合并
import type {} from '@deepseek-ai/dsh-client-ui-chat/client' // 仅用于引入 conversation.view 的 SlotMap 类型合并
import type {} from '@deepseek-ai/dsh-client-ui-session/client' // 仅用于引入会话标准 props（sessionId、useProjection 等）的类型合并
import type {ToolCallViewProps} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {ArtifactCategory} from '../shared/artifacts.ts'
import type {ArtifactRunDescriptor, InbandPresentResult, PanelOutlineMode, PendingInteractionDto} from '../shared/api.ts'
import {CORDIS_SLOT_CONVERSATION_VIEW, CORDIS_SLOT_FOR_MY_EX_PANEL, CORDIS_SLOT_INPUT_DOCK} from '../shared/constants.ts'
import type {NoteAccess} from '../shared/model.ts'
import type {createDvsViewStore} from './stores.ts'
import type {LearningDomain, NotesDomain} from './state.ts'

// 插件拥有的文案 namespace，对应 locales.ts
type NS = 'vibeStudy'

// 笔记相关写操作
export interface NotesActions {
  addFolder: (name: string) => Promise<void> // 新建文件夹并刷新状态
  renameFolder: (folderId: string, name: string) => Promise<void>
  deleteFolder: (folderId: string) => Promise<void>
  addNote: (input: {folderId: string, outlineId: string | null, title: string, markdown: string, tags: string[], access: NoteAccess}) => Promise<void>
  updateNote: (noteId: string, input: {folderId?: string, outlineId?: string | null, title?: string, markdown?: string, tags?: string[], access?: NoteAccess}) => Promise<void>
  deleteNote: (noteId: string) => Promise<void>
}

// 注入学习视图的 API
export interface LearningApi {
  refresh: () => Promise<void> // 重新获取学习状态并写入共享 store，失败时抛错
  createDirectRun: (category: ArtifactCategory, artifactId: string) => Promise<ArtifactRunDescriptor>
  abortRun: (category: ArtifactCategory, artifactId: string, runId: string) => Promise<void>
  inbandPresentExisting: (category: ArtifactCategory, artifactId: string, sessionId: string, outlineMode: PanelOutlineMode, runId?: string) => Promise<InbandPresentResult> // sessionId 为空表示新会话
  startDueReview: (planId: string, sessionId: string, outlineMode: PanelOutlineMode) => Promise<InbandPresentResult>
  sessionTitle: (sessionId: string) => string | null // 会话列表中的显示名，不在列表中时为 null
  deleteOutline: (id: string) => Promise<void>
  deleteReviewPlan: (id: string, preserveArtifacts: boolean) => Promise<void>
  deleteArtifact: (category: ArtifactCategory, artifactId: string) => Promise<void>
  runUrl: (category: ArtifactCategory, artifactId: string, runId: string) => string // 可提交的 Run 页面 URL
  artifactUrl: (category: ArtifactCategory, artifactId: string) => string // 获取禁用提交的工件只读预览 URL
}

// 组件使用的共享 store 类型
export type DvsViewStore = ReturnType<typeof createDvsViewStore>

// 学习域数据源 snapshot
export interface LearningSourceSnapshot {
  readonly learning: LearningDomain
}

// 笔记域数据源 snapshot
export interface NotesSourceSnapshot {
  readonly notes: NotesDomain
}

// 学习视图注入接口：API、笔记操作与学习域数据源
export interface LearningViewInject {
  readonly api: LearningApi
  readonly notes: NotesActions
  readonly switchToChat: () => void // 把主区域从学习视图切回对话视图
  readonly hooks: {readonly learning: HostObservable<LearningSourceSnapshot>, readonly notes: HostObservable<NotesSourceSnapshot>} // hooks 通道必须使用内联字面量以满足 InjectFace 模式匹配
}

// 大纲树画布的界面文案：由持有 locale 的父组件算好再传入，画布自己不碰 i18n
export interface OutlineTreeLabels {
  readonly fit: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly emptyTree: string
  readonly expandGroup: string
  readonly collapseGroup: string
  readonly currentHint: string
  readonly lessonHint: string
  readonly lessonPlainHint: string
  readonly hasArtifact: string
  readonly noArtifact: string
  readonly groupSub: string
  readonly currentBadge: string
  readonly completedBadge: string
  readonly foldedSub: (count: number) => string
  readonly foldedHoldsCurrent: (count: number) => string
}

// 学习视图完整 props
export type LearningViewProps = PropsRuntime<typeof CORDIS_SLOT_CONVERSATION_VIEW> & PropsStore<DvsViewStore> & InjectFace<LearningViewInject> & PropsLocale<NS>

// 纲目浮动卡片注入接口，学习域数据通过 hooks 提供
export interface OutlineCardInject {}

// 纲目浮动卡片完整 props
export type OutlineCardProps = PropsRuntime<typeof CORDIS_SLOT_FOR_MY_EX_PANEL> & PropsStore<DvsViewStore> & InjectFace<{readonly hooks: {readonly learning: HostObservable<LearningSourceSnapshot>}}> & PropsLocale<NS>

// 课件提醒卡注入接口：除了学习域快照，还要一份能跳回目标会话/对话视图的导航回调
export interface ArtifactPresentationCardInject {
  readonly openPresentation: (targetSessionId: string, callId: string) => void // 切到目标会话的对话视图并定位那次呈现
  readonly hooks: {readonly learning: HostObservable<LearningSourceSnapshot>}
}

// 课件提醒卡片完整 props：与纲目卡同区、同样只读学习域快照
export type ArtifactPresentationCardProps = PropsRuntime<typeof CORDIS_SLOT_FOR_MY_EX_PANEL> & PropsStore<DvsViewStore> & InjectFace<ArtifactPresentationCardInject> & PropsLocale<NS>

// 到期复习提醒卡：与课件提醒卡同区，同样只读学习域快照，另需一份能投递复习的 API
export interface ReviewDueCardInject {
  readonly api: LearningApi
}

// 到期复习提醒卡完整 props
export type ReviewDueCardProps = PropsRuntime<typeof CORDIS_SLOT_FOR_MY_EX_PANEL> & InjectFace<{readonly card: ReviewDueCardInject, readonly hooks: {readonly learning: HostObservable<LearningSourceSnapshot>}}> & PropsLocale<NS>

// 笔记浮动卡片注入接口
export interface NotesCardInject {
  readonly notes: NotesActions
}

// 笔记浮动卡片完整 props：hooks 里多带一份学习域，只为编辑器「归属」下拉能列出当前大纲
export type NotesCardProps = PropsRuntime<typeof CORDIS_SLOT_FOR_MY_EX_PANEL> & PropsStore<DvsViewStore> & InjectFace<{readonly card: NotesCardInject, readonly hooks: {readonly notes: HostObservable<NotesSourceSnapshot>, readonly learning: HostObservable<LearningSourceSnapshot>}}> & PropsLocale<NS>

// 学习交互卡片：挂在输入框上方的常驻区，不遮挡回复
// 组件本身拿不到 sessionId（owner props 只有 session/input），故由 inject 闭包把它带进来
export type InteractionCardProps = PropsRuntime<typeof CORDIS_SLOT_INPUT_DOCK> & InjectFace<{readonly connect: (onEvent: (event: import('../shared/api.ts').InteractionEventDto) => void, onResync?: () => void) => () => void; readonly respond: (interactionId: string, optionId: string, custom?: string) => Promise<void>}> & PropsLocale<NS>

// keyed present_artifact 工具视图注入接口
export interface PresentToolViewInject {
  readonly resolveDescriptor: (cwd: string, callId: string) => Promise<ArtifactRunDescriptor | null> // 根据 cwd + callId 获取运行中展示的规范描述符
  readonly abortRun: (descriptor: ArtifactRunDescriptor) => Promise<void>
  readonly onOpenTutor: (quoteText?: string) => Promise<void> // 为本会话开一个只读答疑子会话并打开它；带 quoteText 时顺便把引文写进输入框
  readonly notes: NotesCardInject // 全屏课件右上角也要能翻笔记，故把笔记操作一并带进来
  readonly hooks: {readonly notes: HostObservable<NotesSourceSnapshot>, readonly learning: HostObservable<LearningSourceSnapshot>} // 笔记域快照与头部笔记卡同源；学习域只为「归属」下拉取大纲列表
}

// present_artifact 工具视图完整 props：本视图不持有共享观看状态，故不挂 store
export type PresentToolViewProps = ToolCallViewProps & InjectFace<PresentToolViewInject> & PropsLocale<NS>
