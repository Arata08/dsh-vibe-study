// 树形大纲与根级 Workflow，所有迁移均由调用方显式发起

import {randomUUID} from 'node:crypto'
import type {Outline, OutlineNode, OutlinePhase, OutlineWorkflow} from '../shared/model.ts'
import {isValidArtifactId, LearningFiles, listJsonFiles, readJson, removePath, writeJson} from './files.ts'
import {isSafeSegment} from '../util/identifiers.ts'

export interface OutlineInput {
    readonly title: string
    readonly tree: readonly OutlineNode[]
}

// 写入方：发起写入的会话，以及它最近看到的修订号（undefined 表示不校验）
export interface OutlineWriter {
    readonly sessionId: string | null
    readonly expectedRevision?: number
}

// 大纲在调用方看到之后已被改动
export class OutlineConflictError extends Error {
    constructor(readonly outline: Outline, expectedRevision: number) {
        super(`大纲「${outline.title}」已被${outline.lastWriterSessionId === null ? '学习面板' : `会话 ${outline.lastWriterSessionId}`}修改（你看到的是修订 ${expectedRevision}，当前为修订 ${outline.revision}）。请先调用 get_outline 了解最新状态再决定`)
        this.name = 'OutlineConflictError'
    }
}

// 同一大纲文件的读改写串行执行，避免并发会话互相覆盖
const outlineLocks = new Map<string, Promise<unknown>>()

async function withOutlineLock<T>(file: string, task: () => Promise<T>): Promise<T> {
    const previous = outlineLocks.get(file) ?? Promise.resolve()
    const current = previous.catch(() => undefined).then(task)
    outlineLocks.set(file, current)

    try {
        return await current
    } finally {
        if (outlineLocks.get(file) === current) outlineLocks.delete(file)
    }
}

// 早期文件没有修订字段，读取时补默认值
function withRevision(outline: Outline): Outline {
    const workflow: OutlineWorkflow = {...outline.workflow, quizzedGroupIds: outline.workflow.quizzedGroupIds ?? []}

    return {...outline, workflow, revision: typeof outline.revision === 'number' ? outline.revision : 0, lastWriterSessionId: outline.lastWriterSessionId ?? null}
}

function visitNodes(nodes: readonly OutlineNode[], visit: (node: OutlineNode) => void): void {
    for (const node of nodes) {
        visit(node)
        visitNodes(childrenOf(node), visit)
    }
}

// 分组一定有孩子；课程可选带孩，带的就是从它分出来的后续课时
function childrenOf(node: OutlineNode): readonly OutlineNode[] {
    if (node.kind === 'group') return node.children
    return node.children ?? []
}

export function outlineLessons(outline: Outline): OutlineNode[] {
    const lessons: OutlineNode[] = []
    visitNodes(outline.tree, node => { if (node.kind === 'lesson') lessons.push(node) })
    return lessons
}

export function findOutlineLesson(outline: Outline, lessonId: string): OutlineNode | null {
    let found: OutlineNode | null = null
    visitNodes(outline.tree, node => { if (node.kind === 'lesson' && node.id === lessonId) found = node })
    return found
}

export function outlineArtifactIds(outline: Outline): string[] {
    return Object.values(outline.artifactBindings)
}

// 一节课程的走向：这一课学完之后，用户还能往哪走
// - next：这一课之后的下一课。在主线跨分组时接着往下走，在支线上就是这条支线的下一课
// - branches：从这一课岔出去的分支，每一条都是独立分支的第一课
// - backToMain：这一课本身就在支线上时，回主线要去的下一课
export interface LessonExits {
    readonly onBranch: boolean
    readonly next: OutlineNode | null
    readonly branches: readonly OutlineNode[]
    readonly backToMain: OutlineNode | null
}

// 主线顺序：按树的先序走，遇到课时就收下，但不钻进课时的 children
// （课时的 children 是岔出去的分支，不属于主线，否则支线会被当成主线的下一课）
function trunkOrder(nodes: readonly OutlineNode[], out: OutlineNode[]): void {
    for (const node of nodes) {
        if (node.kind === 'group') trunkOrder(node.children, out)
        else out.push(node)
    }
}

// 找出某个节点的父节点，以及它在父节点 children 里的位置
function locate(nodes: readonly OutlineNode[], targetId: string, parent: OutlineNode | null): {parent: OutlineNode | null; siblings: readonly OutlineNode[]; index: number} | null {
    for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index]

        if (node.id === targetId) return {parent, siblings: nodes, index}
        const found = locate(childrenOf(node), targetId, node)
        if (found !== null) return found
    }

    return null
}

export function lessonExits(outline: Outline, lessonId: string): LessonExits | null {
    const spot = locate(outline.tree, lessonId, null)
    if (spot === null) return null

    const self = spot.siblings[spot.index]
    const branches = childrenOf(self)
    const trunk: OutlineNode[] = []
    trunkOrder(outline.tree, trunk)

    // 回主线要回到「最外层那条支线」所属主线课时的下一课。
    // 支线可以自己再长（支线第一课 → 支线第二课），从支线第二课往上找到的父节点是支线第一课，
    // 拿它去查主线就错了；所以要一路往根上找，直到碰到真正在主线上的那一课
    const trunkIds = new Set(trunk.map(node => node.id))
    let cursor: OutlineNode | null = spot.parent
    let trunkAnchor: OutlineNode | null = null
    while (cursor !== null && cursor.kind === 'lesson') {
        if (trunkIds.has(cursor.id)) {
            trunkAnchor = cursor
            break
        }
        const up = locate(outline.tree, cursor.id, null)
        cursor = up?.parent ?? null
    }

    if (trunkAnchor !== null) {
        const backToMain = trunk[trunk.findIndex(node => node.id === trunkAnchor.id) + 1] ?? null
        return {onBranch: true, next: branches[0] ?? null, branches, backToMain}
    }

    // 主线：按先序接着往下走，跨分组也不会断
    const next = trunk[trunk.findIndex(node => node.id === lessonId) + 1] ?? null
    return {onBranch: false, next, branches, backToMain: null}
}

// 分组结业：只看组内直接挂的主线课时，全部学完才算
// 支线是用户自己岔出去的加餐，不该因为没学支线就让分组永远结不了业
function groupFinished(node: OutlineNode, completedLessonIds: readonly string[]): boolean {
    if (node.kind !== 'group') return false

    const trunk = node.children.filter(child => child.kind === 'lesson')

    return trunk.length > 0 && trunk.every(child => completedLessonIds.includes(child.id))
}

// 某节课所在的直接父分组，主线课时才谈得上「组内学完」；支线课时返回 null
export function parentGroupIdOf(outline: Outline, lessonId: string): string | null {
    let found: string | null = null
    const walk = (nodes: readonly OutlineNode[], groupId: string | null): void => {
        for (const node of nodes) {
            if (node.kind === 'group') walk(node.children, node.id)
            else if (node.id === lessonId) found = groupId
            else if (node.children !== undefined) walk(node.children, null)
        }
    }

    walk(outline.tree, null)

    return found
}

// 分组内的主线课时标题，用于在对话里点名这个小测覆盖了哪几课
export function groupLessonTitles(node: OutlineNode): string[] {
    return node.kind === 'group' ? node.children.filter(child => child.kind === 'lesson').map(child => child.title) : []
}

// 刚结业、还没提议过小测的分组
export function finishedGroupsAwaitingQuiz(outline: Outline): OutlineNode[] {
    const finished: OutlineNode[] = []
    visitNodes(outline.tree, node => { if (groupFinished(node, outline.workflow.completedLessonIds) && !outline.workflow.quizzedGroupIds.includes(node.id)) finished.push(node) })

    return finished
}

export function confirmOutline(outline: Outline): void {
    if (!isSafeSegment(outline.id)) throw new Error('纲目 ID 无效')
    if (outline.title.trim().length === 0) throw new Error('纲目标题不能为空')
    if (!Array.isArray(outline.tree) || outline.tree.length === 0) throw new Error('纲目树不能为空')

    const ids = new Set<string>()
    const lessonIds = new Set<string>()
    visitNodes(outline.tree, node => {
        if (!isSafeSegment(node.id)) throw new Error(`节点 ID 无效：${node.id}`)
        if (ids.has(node.id)) throw new Error(`节点 ID 重复：${node.id}`)
        if (node.title.trim().length === 0) throw new Error(`节点 ${node.id} 标题不能为空`)
        if (node.kind === 'group' && !Array.isArray(node.children)) throw new Error(`分组节点 ${node.id} 缺少 children`)
        if (node.kind === 'lesson' && node.children !== undefined && !Array.isArray(node.children)) throw new Error(`课程节点 ${node.id} 的 children 必须是数组`)
        if (node.kind === 'lesson') lessonIds.add(node.id)
        ids.add(node.id)
    })

    if (outline.artifactBindings === null || typeof outline.artifactBindings !== 'object' || Array.isArray(outline.artifactBindings)) throw new Error('大纲工件绑定必须是对象')
    for (const [lessonId, artifactId] of Object.entries(outline.artifactBindings)) {
        if (!lessonIds.has(lessonId)) throw new Error(`工件绑定引用了不存在的课程：${lessonId}`)
        if (!isValidArtifactId(artifactId)) throw new Error(`工件绑定哈希无效：${artifactId}`)
    }

    const workflow = outline.workflow
    if (!['not-started', 'learning', 'qa', 'completed'].includes(workflow.phase)) throw new Error(`Workflow 阶段无效：${workflow.phase}`)
    if ((workflow.phase === 'learning' || workflow.phase === 'qa') && (workflow.currentLessonId === null || !ids.has(workflow.currentLessonId))) throw new Error('进行中的 Workflow 必须指向存在的课程')
    if ((workflow.phase === 'not-started' || workflow.phase === 'completed') && workflow.currentLessonId !== null) throw new Error('未开始或已完成的 Workflow 不得保留当前课程')
    for (const lessonId of workflow.completedLessonIds) if (!ids.has(lessonId)) throw new Error(`Workflow 引用了不存在的已完成课程：${lessonId}`)
    // 早期大纲没有 quizzedGroupIds，缺省当作空数组
    const quizzedGroupIds = workflow.quizzedGroupIds ?? []
    if (!Array.isArray(quizzedGroupIds)) throw new Error('Workflow 的 quizzedGroupIds 必须是数组')
    for (const groupId of quizzedGroupIds) if (!ids.has(groupId)) throw new Error(`Workflow 引用了不存在的分组：${groupId}`)
}

function normalizeNode(node: OutlineNode): OutlineNode {
    const description = node.description?.trim()
    if (node.kind === 'lesson') {
        const children = node.children === undefined ? [] : node.children.map(normalizeNode)
        return {id: node.id || randomUUID(), kind: 'lesson', title: node.title.trim(), ...(description ? {description} : {}), ...(children.length === 0 ? {} : {children})}
    }

    return {id: node.id || randomUUID(), kind: 'group', title: node.title.trim(), ...(description ? {description} : {}), children: node.children.map(normalizeNode)}
}

export class OutlineStore {
    constructor(readonly files: LearningFiles) {}

    async read(id: string): Promise<Outline | null> {
        const outline = await readJson<Outline>(this.files.outlineFile(id))
        if (outline === null) return null

        confirmOutline(outline)
        return withRevision(outline)
    }

    async list(): Promise<Outline[]> {
        const outlines: Outline[] = []
        for (const name of await listJsonFiles(this.files.outlinesDir)) {
            const outline = await readJson<Outline>(`${this.files.outlinesDir}/${name}`)
            if (outline === null) continue
            confirmOutline(outline)
            outlines.push(withRevision(outline))
        }

        return outlines.sort((left, right) => left.title.localeCompare(right.title, 'zh-CN'))
    }

    // 大纲标准化
    async normalize(input: OutlineInput, outlineId: string | null): Promise<Outline> {
        const previous = outlineId === null ? null : await this.read(outlineId)

        if (outlineId !== null && previous === null) throw new Error(`纲目不存在：${outlineId}`)
        const outline: Outline = {id: outlineId ?? randomUUID(), title: input.title.trim(), tree: input.tree.map(normalizeNode), artifactBindings: previous?.artifactBindings ?? {}, workflow: previous?.workflow ?? {phase: 'not-started', currentLessonId: null, completedLessonIds: [], quizzedGroupIds: []}, revision: previous?.revision ?? 0, lastWriterSessionId: previous?.lastWriterSessionId ?? null}

        confirmOutline(outline)

        return outline
    }

    // 整体写入：校验修订号后递增并记下写入会话
    async write(outline: Outline, writer: OutlineWriter): Promise<Outline> {
        return this.mutate(outline.id, writer, current => {
            if (current === null && writer.expectedRevision !== undefined) throw new Error(`纲目不存在：${outline.id}`)
            return outline
        }, true)
    }

    // 读改写的公共骨架：串行、校验修订号、递增并落盘
    private async mutate(id: string, writer: OutlineWriter, change: (current: Outline | null) => Outline, allowMissing = false): Promise<Outline> {
        const file = this.files.outlineFile(id)

        return withOutlineLock(file, async () => {
            const current = await this.read(id)
            if (current === null && !allowMissing) throw new Error(`纲目不存在：${id}`)
            if (current !== null && writer.expectedRevision !== undefined && current.revision !== writer.expectedRevision) throw new OutlineConflictError(current, writer.expectedRevision)

            const updated: Outline = {...change(current), revision: (current?.revision ?? 0) + 1, lastWriterSessionId: writer.sessionId}
            confirmOutline(updated)

            await writeJson(file, updated)
            return updated
        })
    }

    async updateArtifactBinding(outlineId: string, lessonId: string, artifactId: string | null, writer: OutlineWriter): Promise<Outline> {
        return this.mutate(outlineId, writer, current => this.bindArtifact(current as Outline, lessonId, artifactId))
    }

    private bindArtifact(outline: Outline, lessonId: string, artifactId: string | null): Outline {
        if (findOutlineLesson(outline, lessonId)?.kind !== 'lesson') throw new Error(`课程不存在：${lessonId}`)

        const artifactBindings = {...outline.artifactBindings}
        if (artifactId === null) delete artifactBindings[lessonId]
        else artifactBindings[lessonId] = artifactId

        return {...outline, artifactBindings}
    }

    async transition(id: string, phase: OutlinePhase, currentLessonId: string | null, writer: OutlineWriter): Promise<Outline> {
        return this.mutate(id, writer, current => this.nextWorkflow(current as Outline, phase, currentLessonId))
    }

    // 记下已经提议过小测的分组，避免同一个分组每次推进都再问一遍
    async markGroupsQuizzed(id: string, groupIds: readonly string[], writer: OutlineWriter): Promise<Outline> {
        return this.mutate(id, writer, current => {
            const outline = current as Outline
            const groups = new Set<string>()
            visitNodes(outline.tree, node => { if (node.kind === 'group') groups.add(node.id) })
            for (const groupId of groupIds) if (!groups.has(groupId)) throw new Error(`分组不存在：${groupId}`)

            const quizzed = new Set(outline.workflow.quizzedGroupIds)
            for (const groupId of groupIds) quizzed.add(groupId)

            return {...outline, workflow: {...outline.workflow, quizzedGroupIds: [...quizzed]}}
        })
    }

    private nextWorkflow(outline: Outline, phase: OutlinePhase, currentLessonId: string | null): Outline {
        const current = outline.workflow
        const completed = new Set(current.completedLessonIds)

        if (phase === 'learning') {
            if (currentLessonId === null || findOutlineLesson(outline, currentLessonId)?.kind !== 'lesson') throw new Error(`下一课程不存在：${currentLessonId ?? 'null'}`)
            if (current.phase === 'qa' && current.currentLessonId !== null) completed.add(current.currentLessonId)
            if (current.phase !== 'not-started' && current.phase !== 'qa' && !(current.phase === 'learning' && current.currentLessonId === currentLessonId)) throw new Error(`不可从 ${current.phase} 进入 learning`)
        } else if (phase === 'qa') {
            if (current.phase !== 'learning' || current.currentLessonId === null) throw new Error(`不可从 ${current.phase} 进入 qa`)
            currentLessonId = current.currentLessonId
        } else if (phase === 'completed') {
            if (current.phase !== 'qa' || current.currentLessonId === null) throw new Error(`不可从 ${current.phase} 完成纲目`)
            completed.add(current.currentLessonId)
            currentLessonId = null
        } else if (current.phase !== 'not-started') throw new Error('只能在初始状态保持 not-started')

        const workflow: OutlineWorkflow = {phase, currentLessonId, completedLessonIds: [...completed], quizzedGroupIds: current.quizzedGroupIds}
        return {...outline, workflow}
    }

    async delete(id: string): Promise<void> {
        await removePath(this.files.outlineFile(id))
    }
}
