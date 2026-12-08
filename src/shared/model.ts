// DVS 的持久业务模型。业务实体持有工件，工件与 Run 不反向声明归属

import type {ArtifactId, ArtifactTarget} from './artifacts.ts'

export type OutlinePhase = 'not-started' | 'learning' | 'qa' | 'completed'

export interface OutlineWorkflow {
  readonly phase: OutlinePhase
  readonly currentLessonId: string | null
  readonly completedLessonIds: readonly string[]
  readonly quizzedGroupIds: readonly string[] // 已结业并提议过小测的分组，每个分组只提议一次
}

export interface OutlineGroupNode {
  readonly id: string
  readonly kind: 'group'
  readonly title: string
  readonly description?: string
  readonly children: readonly OutlineNode[]
}

// 课程节点也可以有子节点：一间课时学完之后从它分叉，是「主线继续」与「这里再展开」并存
// 孩子多于一个时就是一个分叉点，各分支平行，学哪条由 Workflow 的 currentLessonId 决定
export interface OutlineLessonNode {
  readonly id: string
  readonly kind: 'lesson'
  readonly title: string
  readonly description?: string
  readonly children?: readonly OutlineNode[]
}

export type OutlineNode = OutlineGroupNode | OutlineLessonNode

export type OutlineArtifactBindings = Readonly<Record<string, string>>

export interface Outline {
  readonly id: string
  readonly title: string
  readonly tree: readonly OutlineNode[]
  readonly artifactBindings: OutlineArtifactBindings
  readonly workflow: OutlineWorkflow
  readonly revision: number // 每次写入递增，用于发现其他会话的修改
  readonly lastWriterSessionId: string | null // 最近一次写入它的会话，面板写入时为 null
}

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy'

export type FsrsCard = Record<string, unknown>

export interface ReviewPlanRound {
  readonly id: string
  readonly state: 'active' | 'completed'
  readonly startedAt: string
  readonly completedAt?: string
  readonly artifactId?: ArtifactId
}

export interface ReviewPlan {
  readonly id: string
  readonly outlineId: string
  readonly lessonId: string
  readonly card: FsrsCard
  readonly rounds: readonly ReviewPlanRound[]
}

export interface TemporaryReviewPlanRound {
  readonly id: string
  readonly outlineId: string
  readonly lessonId: string
  readonly startedAt: string
  readonly artifactId?: ArtifactId
}

export interface TemporaryReviewPlanRoundManifest {
  readonly rounds: readonly TemporaryReviewPlanRound[]
}

export type RunOutcome = {readonly state: 'completed'; readonly payload: unknown} | {readonly state: 'aborted'; readonly reason?: string}

export interface FeedbackEnvelope {
  readonly payload: unknown
}

// 批改里会被界面直接呈现的部分：模型在 feedback 里按约定给出，缺了就当没给
// 评分是模型自评（0-100），不追求跨课严格可比；它只是让人一眼看出这次学得怎么样
export interface FeedbackVerdict {
  readonly score?: number
  readonly comment?: string
}

export interface ArtifactRunSummary {
  readonly runId: string
  readonly state: 'active' | 'completed' | 'aborted'
  readonly hasFeedback: boolean
  readonly modifiedAt: string
  readonly inBandSessionId?: string
  readonly inBandCallId?: string // 正在会话内呈现它的那个 Tool Call，前端据此跳到对应卡片
  readonly verdict?: FeedbackVerdict // 批改里的评分与评语，界面用来代替赤裸的 Run ID
}

export interface ArtifactSummary extends ArtifactTarget {
  readonly title: string
  readonly modifiedAt: string
  readonly previewUrl: string // 带预览钥的只读预览地址，由后端签发
  readonly runs: readonly ArtifactRunSummary[]
}

// 笔记仍是插件全局数据，不属于学习工作区文件模型
export type NoteAccess = 'private' | 'readable' | 'readwrite'

export interface NoteFolder {
  readonly id: string
  readonly name: string
  readonly createdAt: string
}

export interface Note {
  readonly id: string
  readonly folderId: string
  readonly outlineId: string | null // 归属的纲目；null 表示不属于任何纲目（全局笔记）
  readonly title: string
  readonly markdown: string
  readonly tags: readonly string[]
  readonly access: NoteAccess
  readonly createdAt: string
  readonly updatedAt: string
}

export interface NotesDb {
  readonly folders: readonly NoteFolder[]
  readonly notes: readonly Note[]
}
