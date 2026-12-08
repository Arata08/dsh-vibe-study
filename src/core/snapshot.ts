// 每轮注入给模型的事实快照：只读地把工作区实况整理成 LearningSnapshot，不替模型做任何教学决定

import type {Outline, OutlineNode} from '../shared/model.ts'
import {recordWorkspaceHashIdByGeneratingItFromItsCwd} from '../the-so-called-backend/workspace-hash-id-related.ts'
import {generateWorkspaceHashIdOf} from '../util/identifiers.ts'
import type {LearningFiles} from './files.ts'
import {finishedGroupsAwaitingQuiz, findOutlineLesson, groupLessonTitles, parentGroupIdOf, type OutlineStore} from './outline.ts'
import type {ReviewPlanStore} from './review-plan.ts'
import type {LearningSnapshot} from './types.ts'

// 快照要用的领域能力：按 cwd 现做一份，不缓存跨工作区状态
export interface SnapshotStores {
    readonly files: (cwd: string) => LearningFiles
    readonly outlines: (cwd: string) => OutlineStore
    readonly reviewPlans: (cwd: string) => ReviewPlanStore
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

// 收齐所有大纲的课程标题，到期复习因此能显示可读名字而不是 lessonId
function lessonTitlesOf(outlines: readonly Outline[]): Map<string, string> {
    const titles = new Map<string, string>()

    for (const outline of outlines) {
        const pending = [...outline.tree]
        while (pending.length > 0) {
            const node = pending.pop() as OutlineNode
            // 课程也可以带子节点（分叉出去的后续课时），它的孩子同样要收
            if (node.kind === 'group') pending.push(...node.children)
            else {
                titles.set(node.id, node.title)
                if (node.children !== undefined) pending.push(...node.children)
            }
        }
    }

    return titles
}

// 拍摄快照：工作区不存在、读取失败都如实写进 problem，绝不臆造状态
export async function snapshotLearningWorkspaceState(stores: SnapshotStores, cwd: string, activeOutlineId: string | null): Promise<LearningSnapshot> {
    recordWorkspaceHashIdByGeneratingItFromItsCwd(cwd)

    const workspaceId = generateWorkspaceHashIdOf(cwd)

    if (!await stores.files(cwd).currentIsLearningWorkspace()) return {workspaceId, learningDirExists: false, activeOutlineId, outlines: [], currentLesson: null, dueReviews: [], problem: '学习工作区目录不存在'}

    try {
        const outlines = await stores.outlines(cwd).list()
        const active = outlines.find(outline => outline.id === activeOutlineId) ?? null
        if (activeOutlineId !== null && active === null) throw new Error(`当前会话激活的纲目不存在：${activeOutlineId}`)

        const lesson = active?.workflow.currentLessonId === null || active?.workflow.currentLessonId === undefined ? null : findOutlineLesson(active, active.workflow.currentLessonId)
        const plans = await stores.reviewPlans(cwd).list()
        const titles = lessonTitlesOf(outlines)
        const planById = new Map(plans.map(plan => [plan.id, plan]))

        const dueReviews = plans.flatMap(plan => {
            const activeRound = plan.rounds.find(round => round.state === 'active')
            const dueAt = String(plan.card.due)
            return activeRound === undefined && Date.parse(dueAt) <= Date.now() ? [{planId: plan.id, lessonId: plan.lessonId, lessonTitle: titles.get(plan.lessonId) ?? plan.lessonId, dueAt}] : []
        }).sort((left, right) => left.dueAt.localeCompare(right.dueAt))

        const currentLesson = active !== null && lesson?.kind === 'lesson' && (active.workflow.phase === 'learning' || active.workflow.phase === 'qa') ? {id: lesson.id, title: lesson.title, phase: active.workflow.phase} : null

        // 停在 qa 就等于「批改完了、正等用户决定下一步」：此时点名，避免模型写完一段就收尾
        // 只要还留在 qa，这条提醒就一直在，直到它调 ask_next_step 或推进 Workflow
        const lessonAwaitingChoice = active !== null && active.workflow.phase === 'qa' && lesson?.kind === 'lesson' ? lesson.title : undefined
        const visibleDueReviews = activeOutlineId === null ? dueReviews : dueReviews.filter(review => planById.get(review.planId)?.outlineId === activeOutlineId)

        const dueReviewCountByOutline = new Map<string, number>()
        for (const review of dueReviews) {
            const outlineId = planById.get(review.planId)?.outlineId
            if (outlineId !== undefined) dueReviewCountByOutline.set(outlineId, (dueReviewCountByOutline.get(outlineId) ?? 0) + 1)
        }

        const snapshotOutlines = outlines.map(outline => ({id: outline.id, title: outline.title, phase: outline.workflow.phase, dueReviewCount: dueReviewCountByOutline.get(outline.id) ?? 0}))

        // 分组里所有课程都学完，就该提议一次小测；提议过的分组记进 quizzedGroupIds，不再重复
        // 刚学完的那节课还停在本组时先不提醒：批改正文和 ask_next_step 正在走，别把两个选择挤在同一回合
        const finishedGroups = active === null ? [] : finishedGroupsAwaitingQuiz(active).filter(group => lesson === null || group.id !== parentGroupIdOf(active, lesson.id))
        const groupQuizCues = finishedGroups.map(group => ({groupId: group.id, groupTitle: group.title, lessonTitles: groupLessonTitles(group)}))

        return {workspaceId, learningDirExists: true, activeOutlineId, outlines: snapshotOutlines, currentLesson, dueReviews: visibleDueReviews, ...(lessonAwaitingChoice === undefined ? {} : {lessonAwaitingChoice}), ...(groupQuizCues.length === 0 ? {} : {groupQuizCues})}
    } catch (error: unknown) {
        return {workspaceId, learningDirExists: true, activeOutlineId, outlines: [], currentLesson: null, dueReviews: [], problem: errorText(error)}
    }
}
