// 学习视图：只呈现后端学习快照并发送原子命令，不在前端维护第二套业务状态

import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type {PointerEvent as ReactPointerEvent, ReactNode} from 'react'
import clsx from 'clsx'
import {Button, IconRefreshOutlineMedium, Modal} from '@deepseek-ai/dsh-client-ui-primitives'
import type {LearningViewProps, OutlineTreeLabels} from './contract.ts'
import type {ArtifactCategory} from '../shared/artifacts.ts'
import type {LearningDataDto, PanelOutlineMode} from '../shared/api.ts'
import type {ArtifactSummary, Outline, ReviewPlan, ReviewPlanRound} from '../shared/model.ts'
import {NotesPanel} from './NotesPanel.tsx'
import {OutlineTreeCanvas} from './OutlineTreeCanvas.tsx'
import {defaultCollapsed, lessonTitlesOf, projectOutlineTree} from './outlineTree.ts'
import {DUE_REVIEW_STARTED_EVENT} from '../shared/constants.ts'
import css from './LearningView.module.css'
import {useTranslate} from './i18n.ts'

// 分组的下属节点多到这个数，初次打开就把它收起，免得一棵树铺成一眼望不到边的一排小卡
const GROUP_COLLAPSE_AT = 6

type Tab = 'outlines' | 'reviews' | 'quizzes'
type InbandTarget = {kind: 'artifact'; category: ArtifactCategory; artifactId: string; runId?: string} | {kind: 'due-review'; planId: string}

// 会话内呈现对话框：先选会话；目标会话激活着别的大纲时再问怎么处理
type InbandDialog = {stage: 'session'; target: InbandTarget} | {stage: 'outline'; target: InbandTarget; activeOutlineTitle: string; ownerOutlineTitle: string}

interface ViewFace {
    t: LearningViewProps['t']
    api: LearningViewProps['api']
    // 笔记面板整块交下来：纲目画布右边那一栏由外层决定内容，画布自己不碰笔记
    notesPane: (outlineId: string | null) => ReactNode
    onPreview: (category: ArtifactCategory, artifactId: string) => void
    onRun: (category: ArtifactCategory, artifactId: string, runId: string) => void
    onInband: (category: ArtifactCategory, artifactId: string, runId?: string) => void
    // 桌面版不提供 window.confirm，删除确认统一走自己的弹窗
    onConfirm: (text: string, run: () => void) => void
}

// 画布文案：画布组件不碰 i18n，由持有 locale 的这里算好再传下去
function treeLabels(t: LearningViewProps['t']): OutlineTreeLabels {
    return {fit: t('tree.fit'), zoomIn: t('tree.zoomIn'), zoomOut: t('tree.zoomOut'), emptyTree: t('tree.emptyTree'), expandGroup: t('tree.expandGroup'), collapseGroup: t('tree.collapseGroup'), currentHint: t('tree.currentHint'), lessonHint: t('tree.lessonHint'), lessonPlainHint: t('tree.lessonPlainHint'), hasArtifact: t('tree.hasArtifact'), noArtifact: t('tree.noArtifact'), groupSub: t('tree.groupSub'), currentBadge: t('lesson.state.learning'), completedBadge: t('lesson.state.done'), foldedSub: count => t('tree.foldedSub', {n: count}), foldedHoldsCurrent: count => t('tree.foldedHoldsCurrent', {n: count})}
}

// 会话内呈现的目标归属哪个大纲：课程看绑定，复习看计划或临时期次，小测与游离工件无归属
function ownerOutlineIdOf(data: LearningDataDto, target: InbandTarget): string | null {
    if (target.kind === 'due-review') return data.reviewPlans.find(plan => plan.id === target.planId)?.outlineId ?? null
    if (target.category === 'lessons') return data.outlines.find(outline => Object.values(outline.artifactBindings).includes(target.artifactId))?.id ?? null
    if (target.category === 'quizzes') return null

    const plan = data.reviewPlans.find(item => item.rounds.some(round => round.artifactId === target.artifactId))
    return plan?.outlineId ?? data.temporaryReviews.rounds.find(round => round.artifactId === target.artifactId)?.outlineId ?? null
}

function workflowLabel(outline: Outline, t: ViewFace['t']): string {
    if (outline.workflow.phase === 'not-started') return t('lv.notStarted')
    if (outline.workflow.phase === 'completed') return t('lv.completed')
    return outline.workflow.phase === 'learning' ? t('lv.learning') : t('lv.qa')
}

function uiIsZh(t: ViewFace['t']): boolean {
    return t('settings.language.zh') === '简体中文'
}

function artifactOf(artifacts: readonly ArtifactSummary[], artifactId?: string): ArtifactSummary | null {
    return artifactId === undefined ? null : artifacts.find(artifact => artifact.artifactId === artifactId) ?? null
}

function ArtifactBlock({artifact, category, face, deletable = false}: {artifact: ArtifactSummary; category: ArtifactCategory; face: ViewFace; deletable?: boolean}) {
    const {t, api, onPreview, onRun, onInband} = face
    const [creating, setCreating] = useState(false)
    const activeRuns = artifact.runs.filter(run => run.state === 'active')
    const hasInband = activeRuns.some(run => run.inBandSessionId !== undefined)

    const createRun = async (): Promise<void> => {
        setCreating(true)
        try {
            const descriptor = await api.createDirectRun(category, artifact.artifactId)
            onRun(category, artifact.artifactId, descriptor.runId)
        } finally {
            setCreating(false)
        }
    }

    return (
        <div className={css.artifactBlock}>
            <div className={css.artifactRow}>
                <div className={css.artifactHead}>
                    <span className={css.artifactTitle}>{artifact.title}</span>
                    <span className={css.metaBadge}>{t('artifact.runs', {n: artifact.runs.length})}</span>
                    <span className={css.outlineMeta}>{new Date(artifact.modifiedAt).toLocaleString()}</span>
                </div>
                <div className={css.artifactActions}>
                    <Button size="sm" variant="outline" onClick={() => onPreview(category, artifact.artifactId)}>{t('artifact.preview')}</Button>
                    {activeRuns.length === 0 && <Button size="sm" variant="outline" disabled={creating} onClick={() => void createRun()}>{creating ? t('state.loading') : t('lv.directAnswer')}</Button>}
                    {activeRuns.length === 0 && <Button size="sm" variant="primary" onClick={() => onInband(category, artifact.artifactId)}>{t('artifact.inband')}</Button>}
                    {deletable && <Button size="sm" variant="ghost" onClick={() => { face.onConfirm(t('lv.deleteArtifactConfirm', {title: artifact.title}), () => { void api.deleteArtifact(category, artifact.artifactId) }) }}>{t('card.notes.delete')}</Button>}
                </div>
            </div>

            {artifact.runs.length === 0 ? <div className={css.empty}>{t('artifact.run.empty')}</div> : (
                <ul className={css.runList}>
                    {artifact.runs.map((run, index) => (
                        <li key={run.runId} className={css.runRow}>
                            {/* 第一次作答在前：用序号代替 UUID — 没人会拿一串十六进制去认一次作答 */}
                            <span className={css.runIndex}>{t('lv.attemptNth', {n: artifact.runs.length - index})}</span>
                            {/* 评分与评语是这条记录最该被看到的东西；模型没给就退回状态文字 */}
                            {run.verdict?.score !== undefined && <span className={clsx(css.scoreBadge, run.verdict.score >= 85 ? css.scoreHigh : run.verdict.score >= 60 ? css.scoreMid : css.scoreLow)}>{t('lv.scorePoints', {n: run.verdict.score})}</span>}
                            {run.verdict?.comment !== undefined && <span className={css.runComment} title={run.verdict.comment}>{run.verdict.comment}</span>}
                            <span className={css.metaBadge}>{run.state === 'active' ? t('lv.inProgress') : run.state === 'completed' ? t('lv.completed') : t('lv.aborted')}</span>
                            <span className={css.outlineMeta}>{new Date(run.modifiedAt).toLocaleString()}</span>
                            {run.hasFeedback && run.verdict === undefined && <span className={css.metaBadge}>{t('artifact.run.feedback')}</span>}
                            {run.inBandSessionId !== undefined && <span className={css.metaBadge}>{t('lv.inbandShort')} · {api.sessionTitle(run.inBandSessionId) ?? run.inBandSessionId.slice(0, 8)}</span>}
                            {run.state === 'active' && run.inBandSessionId === undefined && <Button size="sm" variant="outline" onClick={() => onRun(category, artifact.artifactId, run.runId)}>{t('lv.continueAnswer')}</Button>}
                            {run.state === 'active' && run.inBandSessionId === undefined && !hasInband && <Button size="sm" variant="primary" onClick={() => onInband(category, artifact.artifactId, run.runId)}>{t('lv.handToSession')}</Button>}
                            {run.state === 'active' && <Button size="sm" variant="ghost" onClick={() => void api.abortRun(category, artifact.artifactId, run.runId)}>{t('present.giveUp')}</Button>}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

function OutlineBlock({outline, state, active, face}: {outline: Outline; state: LearningDataDto; active: boolean; face: ViewFace}) {
    const [open, setOpen] = useState(active)
    const [selectedId, setSelectedId] = useState<string | null>(outline.workflow.currentLessonId)
    // 用户手动收起的分组；初值由 defaultCollapsed 给出，换纲目时重算
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => defaultCollapsed(outline, GROUP_COLLAPSE_AT))

    useEffect(() => {
        setSelectedId(outline.workflow.currentLessonId)
        setCollapsed(defaultCollapsed(outline, GROUP_COLLAPSE_AT))
    }, [outline.id])

    const layout = useMemo(() => projectOutlineTree(outline, collapsed), [outline, collapsed])
    const selected = selectedId === null ? undefined : layout.byId.get(selectedId)

    const toggleGroup = (groupId: string): void => setCollapsed(current => {
        const next = new Set(current)
        if (next.has(groupId)) next.delete(groupId)
        else next.add(groupId)
        return next
    })

    // 一节课的工件与作答记录放在树下方：选中哪节看哪节，画布不必挤进这些操作
    const lesson = selected !== undefined && selected.kind === 'lesson' ? selected : undefined
    const boundArtifact = lesson === undefined ? null : artifactOf(state.lessons, outline.artifactBindings[lesson.id])
    const lessonStateLabel = lesson === undefined ? '' : lesson.current ? workflowLabel(outline, face.t) : lesson.completed ? face.t('lv.completed') : face.t('lv.notStarted')

    return (
        <div className={css.outline}>
            <div className={css.outlineHeader}>
                <button type="button" className={css.outlineToggle} aria-expanded={open} onClick={() => setOpen(value => !value)}><span className={css.outlineChevron} aria-hidden="true">{open ? '▾' : '▸'}</span><span className={css.outlineTitle}>{outline.title}</span>{active && <span className={css.badge}>{face.t('outlines.active')}</span>}<span className={css.outlineMeta}>{`${workflowLabel(outline, face.t)} · ${face.t('outlines.nodes', {n: layout.byId.size})}`}</span></button>
                <Button size="sm" variant="ghost" onClick={event => { event.stopPropagation(); face.onConfirm(face.t('lv.deleteOutlineConfirm', {title: outline.title}), () => { void face.api.deleteOutline(outline.id) }) }}>{face.t('card.notes.delete')}</Button>
            </div>

            {open && (
                <div className={css.outlineBody}>
                    <div className={css.outlineSplit}>
                        <OutlineTreeCanvas layout={layout} selectedId={selectedId} labels={treeLabels(face.t)} onSelect={setSelectedId} onToggleGroup={toggleGroup}/>
                        {/* 每份纲目都有自己的笔记栏：笔记既然挂在大纲下，就不该只有激活的那份才看得到 */}
                        <aside className={css.notesAside}>{face.notesPane(outline.id)}</aside>
                    </div>

                    {lesson !== undefined && (
                        <div className={css.nodeDetail}>
                            <div className={css.nodeDetailHead}>
                                <span className={css.nodeDetailTitle}>{lesson.title}</span>
                                <span className={css.outlineMeta}>{lessonStateLabel}</span>
                            </div>
                            {lesson.description !== undefined && <p className={css.nodeDetailDesc}>{lesson.description}</p>}
                            {boundArtifact === null ? <div className={css.empty}>{face.t('outlines.noArtifact')}</div> : <ArtifactBlock artifact={boundArtifact} category="lessons" face={face}/>}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

function OutlinesTab({state, activeOutlineId, face}: {state: LearningDataDto; activeOutlineId: string | null; face: ViewFace}) {
    const orphans = state.lessons.filter(artifact => state.orphanLessonIds.includes(artifact.artifactId))
    return (
        <div className={css.section}>
            {state.outlines.length === 0 && <div className={css.empty}>{face.t('outlines.empty')}</div>}
            {state.outlines.map(outline => <OutlineBlock key={outline.id} outline={outline} state={state} active={outline.id === activeOutlineId} face={face}/>)}
            {orphans.length > 0 && <h3 className={css.blockLabel}>{face.t('lv.orphanArtifacts')}</h3>}
            {orphans.map(artifact => <ArtifactBlock key={artifact.artifactId} artifact={artifact} category="lessons" face={face} deletable/>)}
        </div>
    )
}

function activeRound(plan: ReviewPlan): ReviewPlanRound | null {
    return plan.rounds.find(round => round.state === 'active') ?? null
}

function ReviewPlanBlock({plan, face, onStart, titles}: {plan: ReviewPlan; face: ViewFace; onStart: (planId: string) => void; titles: ReadonlyMap<string, string>}) {
    const {t} = face
    const round = activeRound(plan)
    const dueAt = String(plan.card.due)
    const due = round === null && !Number.isNaN(Date.parse(dueAt)) && Date.parse(dueAt) <= Date.now()
    return <div className={css.artifactBlock}><div className={css.cardRow}><span className={css.cardId}>{titles.get(plan.lessonId) ?? plan.lessonId}</span><span className={css.cardHistory}>{t('lv.completedCount', {n: plan.rounds.filter(item => item.state === 'completed').length})}</span><span className={css.cardDue}>{round !== null ? t('lv.inProgress') : due ? t('lv.dueNow') : t('lv.scheduledAt', {time: new Date(dueAt).toLocaleString()})}</span>{round === null && due && <Button size="sm" variant="primary" onClick={() => onStart(plan.id)}>{t('lv.startReview')}</Button>}<Button size="sm" variant="outline" onClick={() => { face.onConfirm(t('lv.deletePlanKeepConfirm'), () => { void face.api.deleteReviewPlan(plan.id, true) }) }}>{t('lv.deletePlanKeep')}</Button><Button size="sm" variant="ghost" onClick={() => { face.onConfirm(t('lv.deletePlanAllConfirm'), () => { void face.api.deleteReviewPlan(plan.id, false) }) }}>{t('lv.deleteAll')}</Button></div><ul className={css.runList}>{plan.rounds.map((item, index) => <li key={item.id} className={css.runRow}><span className={css.runIndex}>{t('lv.attemptNth', {n: index + 1})}</span><span className={css.outlineMeta}>{new Date(item.startedAt).toLocaleString()}</span><span className={css.metaBadge}>{item.state === 'active' ? t('lv.inProgress') : t('lv.completed')}</span>{item.artifactId !== undefined && <span className={css.metaBadge}>{t('lv.artifactPrefix', {id: item.artifactId})}</span>}{item.completedAt !== undefined && <span className={css.outlineMeta}>{new Date(item.completedAt).toLocaleString()}</span>}</li>)}</ul></div>
}

function ReviewsTab({state, face, onStart}: {state: LearningDataDto; face: ViewFace; onStart: (planId: string) => void}) {
    const titles = lessonTitlesOf(state.outlines)
    const temporary = new Set(state.temporaryReviews.rounds.flatMap(item => item.artifactId === undefined ? [] : [item.artifactId]))
    const temporaryArtifacts = state.reviews.filter(artifact => temporary.has(artifact.artifactId))
    const planned = new Set(state.reviewPlans.flatMap(plan => plan.rounds.flatMap(round => round.artifactId === undefined ? [] : [round.artifactId])))
    const unexplained = state.reviews.filter(artifact => !temporary.has(artifact.artifactId) && !planned.has(artifact.artifactId))

    return (
        <div className={css.section}>
            <h3 className={css.blockLabel}>{face.t('lv.reviewPlans')}</h3>
            {state.reviewPlans.length === 0 && <div className={css.empty}>{face.t('lv.noReviewPlans')}</div>}
            {state.reviewPlans.map(plan => <ReviewPlanBlock key={plan.id} plan={plan} face={face} onStart={onStart} titles={titles}/>)}
            <h3 className={css.blockLabel}>{face.t('lv.planRoundArtifacts')}</h3>
            {state.reviewPlans.flatMap(plan => plan.rounds).flatMap(round => round.artifactId === undefined ? [] : state.reviews.filter(artifact => artifact.artifactId === round.artifactId)).map(artifact => <ArtifactBlock key={artifact.artifactId} artifact={artifact} category="reviews" face={face}/>)}
            <h3 className={css.blockLabel}>{face.t('lv.temporaryReviews')}</h3>
            {state.temporaryReviews.rounds.length > 0 && <ul className={css.runList}>{state.temporaryReviews.rounds.map((round, index) => <li key={round.id} className={css.runRow}><span className={css.runIndex}>{face.t('lv.attemptNth', {n: index + 1})}</span><span className={css.outlineMeta}>{titles.get(round.lessonId) ?? round.lessonId}</span><span className={css.metaBadge}>{round.artifactId === undefined ? face.t('lv.pendingArtifact') : face.t('tree.hasArtifact')}</span>{round.artifactId !== undefined && <span className={css.metaBadge}>{round.artifactId}</span>}</li>)}</ul>}
            {temporaryArtifacts.length === 0 && <div className={css.empty}>{face.t('lv.noTemporaryReviews')}</div>}
            {temporaryArtifacts.map(artifact => <ArtifactBlock key={artifact.artifactId} artifact={artifact} category="reviews" face={face} deletable/>)}
            {unexplained.length > 0 && <h3 className={css.blockLabel}>{face.t('lv.unattachedReviews')}</h3>}
            {unexplained.map(artifact => <ArtifactBlock key={artifact.artifactId} artifact={artifact} category="reviews" face={face} deletable/>)}
        </div>
    )
}

// 预览默认占面板的七成：课件是幻灯片，铺得太矮只看得见一小条
// 但必须按「面板自己的高度」算，而不是 window：学习 tab 只是窗口里的一栏，
// 照视口算出来的高度会超出面板，把布局顶出去、页面也滚不动
function paneHeightOf(host: HTMLElement | null): number {
    const available = host?.clientHeight ?? 0
    if (available <= 0) return 360
    return Math.max(240, Math.min(Math.round(available * 0.7), available - 56))
}

export function LearningView(props: LearningViewProps) {
    const {api, notes, useLearning, useNotes, useProjection, useStore, actions, sessionId, switchToChat} = props
    const t = useTranslate(props.t)
    const learning = useLearning(source => source.learning)
    const notesDomain = useNotes(source => source.notes)
    const projection = useProjection('dvsLearning') ?? {entered: false, activeOutlineId: null, delegatedFrom: null}
    const tab = useStore(state => state.tab)
    const preview = useStore(state => state.preview)
    const [refreshing, setRefreshing] = useState(false)
    const [dialog, setDialog] = useState<InbandDialog | null>(null)
    const [paneHeight, setPaneHeight] = useState<number | null>(null)
    const [paneFull, setPaneFull] = useState(false)
    const [confirmDialog, setConfirmDialog] = useState<{text: string; run: () => void} | null>(null)
    const frameRef = useRef<HTMLDivElement | null>(null)
    const setInbandTarget = (target: InbandTarget | null): void => setDialog(target === null ? null : {stage: 'session', target})
    const allArtifacts = learning.data === null ? [] : [...learning.data.lessons, ...learning.data.reviews, ...learning.data.quizzes]
    const currentSessionHasInband = allArtifacts.some(artifact => artifact.runs.some(run => run.inBandSessionId === String(sessionId)))

    // 到期复习是从会话头部的提醒卡投递的，投递后要把主区域切回对话
    // 那张卡不在本视图的 props 里，故走一条进程内事件，免得为一件小事把切视图的能力传遍全局
    useEffect(() => {
        const onStarted = (): void => { switchToChat() }
        window.addEventListener(DUE_REVIEW_STARTED_EVENT, onStarted)
        return () => { window.removeEventListener(DUE_REVIEW_STARTED_EVENT, onStarted) }
    }, [switchToChat])

    const refresh = useCallback(async (): Promise<void> => {
        setRefreshing(true)
        try {
            await api.refresh()
        } finally {
            setRefreshing(false)
        }
    }, [api])

    const onPreview = (category: ArtifactCategory, artifactId: string): void => actions.setPreview(preview?.category === category && preview.artifactId === artifactId && preview.runId === undefined ? null : {category, artifactId})
    const onRun = (category: ArtifactCategory, artifactId: string, runId: string): void => actions.setPreview({category, artifactId, runId})
    // 笔记面板与会话头部的笔记卡同源，同一次写入两边都立刻看得到
    // 学习面板的笔记栏按纲目过滤，全局笔记仍会出现；会话头部的卡片不过滤，看的是全部笔记
    // 归属下拉要列全部纲目，故把学习域里的纲要表一并传下去
    const notesPane = (outlineId: string | null): ReactNode => <><div className={css.notesAsideHead}><span className={css.notesAsideTitle}>{t('card.notes.title')}</span></div><NotesPanel domain={notesDomain} card={{notes}} outlines={learning.data?.outlines ?? []} t={t} outlineId={outlineId}/></>
    const face: ViewFace = {t, api, notesPane, onPreview, onRun, onInband: (category, artifactId, runId) => setInbandTarget({kind: 'artifact', category, artifactId, ...(runId === undefined ? {} : {runId})}), onConfirm: (text, run) => setConfirmDialog({text, run})}

    const deliver = async (target: InbandTarget, targetSessionId: string, mode: PanelOutlineMode): Promise<void> => {
        setDialog(null)

        if (target.kind === 'artifact') await api.inbandPresentExisting(target.category, target.artifactId, targetSessionId, mode, target.runId)
        else await api.startDueReview(target.planId, targetSessionId, mode)

        // 交付完就把主区域切回对话：人此刻正停在纲目页，切会话并不会改变这一栏选中的视图，
        // 不显式切回去的话，课件呈现出去了、模型也开始批改了，用户却还盯着纲目树看不见
        switchToChat()
    }

    // 选了当前会话且它激活着别的大纲时，先问用户怎么处理；其余情况由后端在没有激活大纲时自动激活
    const chooseSession = (targetSessionId: string): void => {
        if (dialog === null || learning.data === null) return

        const ownerOutlineId = ownerOutlineIdOf(learning.data, dialog.target)
        const titleOf = (id: string): string => learning.data?.outlines.find(outline => outline.id === id)?.title ?? id
        const mismatched = targetSessionId === String(sessionId) && ownerOutlineId !== null && projection.activeOutlineId !== null && projection.activeOutlineId !== ownerOutlineId

        if (mismatched) setDialog({stage: 'outline', target: dialog.target, activeOutlineTitle: titleOf(projection.activeOutlineId as string), ownerOutlineTitle: titleOf(ownerOutlineId)})
        else void deliver(dialog.target, targetSessionId, 'auto')
    }

    // 最近推进所属大纲的会话，作为推荐项
    const recommended = useMemo(() => {
        if (dialog === null || learning.data === null) return null

        const ownerOutlineId = ownerOutlineIdOf(learning.data, dialog.target)
        const writer = learning.data.outlines.find(outline => outline.id === ownerOutlineId)?.lastWriterSessionId ?? null
        if (writer === null || writer === String(sessionId)) return null

        const title = api.sessionTitle(writer)
        return title === null ? null : {sessionId: writer, title}
    }, [dialog, learning.data, sessionId, api])

    const paneRun = preview?.runId === undefined ? null : allArtifacts.find(artifact => artifact.artifactId === preview.artifactId)?.runs.find(run => run.runId === preview.runId) ?? null
    const paneUrl = preview === null ? null : preview.runId === undefined ? api.artifactUrl(preview.category, preview.artifactId) : api.runUrl(preview.category, preview.artifactId, preview.runId)
    const paneLabel = preview?.runId === undefined ? t('lv.readonlyPreview') : paneRun?.state === 'active' ? t('lv.answering') : t('lv.attemptEnded')

    // 拖预览区上沿调高度：越往上拉越高，夹在 160 到面板九成之间，免得把列表和工具栏挤没
    const startResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
        event.preventDefault()
        const startY = event.clientY
        const startHeight = paneHeight ?? paneHeightOf(frameRef.current)
        const ceiling = Math.max(Math.round((frameRef.current?.clientHeight ?? window.innerHeight) * 0.9), 160)

        const move = (moved: PointerEvent): void => setPaneHeight(Math.round(Math.min(Math.max(startHeight + (startY - moved.clientY), 160), ceiling)))
        const stop = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop) }

        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', stop)
    }

    // 课件一打开就直接铺满：它是幻灯片，缩在列表下面那一小条里读不下去
    // 但只对课件（lessons）如此；作答页与复习、小测是列表里的次要操作，仍留在下面
    useEffect(() => {
        if (preview === null) {
            setPaneFull(false)
            return
        }

        setPaneFull(preview.category === 'lessons')
        setPaneHeight(null)
    }, [preview?.category, preview?.artifactId, preview?.runId])

    // 课件的「指纹」：artifactId → modifiedAt。用它分辨「刚生成/刚改过一节课」与「只是刷新了一次列表」
    // null 表示还没建立基线：首次拿到列表只记录，不弹窗，否则一进面板就把旧课件全翻出来
    const lessonFingerprintsRef = useRef<Map<string, string> | null>(null)
    // 已经端出去过的指纹：用户关掉之后不该立刻又被同一份课件顶回来
    const presentedFingerprintsRef = useRef(new Set<string>())

    // 课件生成完毕即自动铺满呈现：模型写作件时不经过「预览」按钮，人得自己去列表里找，
    // 所以才盯着列表的增量，把刚出炉的那一节直接端上来
    useEffect(() => {
        const data = learning.data
        if (data === null) return

        const current = new Map(data.lessons.map(artifact => [artifact.artifactId, artifact.modifiedAt]))
        const previous = lessonFingerprintsRef.current
        lessonFingerprintsRef.current = current

        // 首次只记基线
        if (previous === null) return

        // 只认「新出现的」与「刚被改过的」，且每个指纹只端一次
        const fresh = data.lessons.filter(artifact => {
            const fingerprint = `${artifact.artifactId}@${artifact.modifiedAt}`
            if (previous.get(artifact.artifactId) === artifact.modifiedAt) return false
            if (presentedFingerprintsRef.current.has(fingerprint)) return false

            presentedFingerprintsRef.current.add(fingerprint)
            return true
        })
        if (fresh.length === 0) return

        // 用户正在看别的东西时不抢窗口，等他关掉再说
        if (preview !== null) return

        // 一次冒出多节时优先端上「当前正在学的那一节」，其余留给用户自己挑
        const owner = data.outlines.find(outline => outline.id === projection.activeOutlineId) ?? null
        const boundId = owner === null || owner.workflow.currentLessonId === null ? null : owner.artifactBindings[owner.workflow.currentLessonId]
        const target = fresh.find(artifact => artifact.artifactId === boundId) ?? fresh[0]
        if (target === undefined) return

        actions.setPreview({category: 'lessons', artifactId: target.artifactId})
    }, [learning.data, preview, projection.activeOutlineId, actions])

    useEffect(() => {
        if (!paneFull) return

        const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') setPaneFull(false) }

        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [paneFull])

    return (
        <div className={css.frame} ref={frameRef}>
            <header className={css.toolbar}>
                <nav className={css.tabs} role="tablist" aria-label={t('view.label')}>
                    {([['outlines', 'tab.outlines'], ['reviews', 'tab.reviews'], ['quizzes', 'tab.quizzes']] as const).map(([id, key]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={clsx(css.tab, tab === id && css.tabActive)} onClick={() => actions.setTab(id as Tab)}>{t(key)}</button>)}
                </nav>
                <Button size="sm" variant="ghost" icon={<IconRefreshOutlineMedium/>} disabled={refreshing} onClick={() => void refresh()}>{refreshing ? t('toolbar.refreshing') : t('toolbar.refresh')}</Button>
            </header>

            <div className={css.body}>
                {learning.phase === 'error' ? <div className={css.status}>{learning.error ?? t('state.error')}</div> : learning.phase === 'idle' ? <div className={css.status}>{t('state.idle')}</div> : learning.data === null ? <div className={css.status}>{t('state.loading')}</div> : tab === 'outlines' ? <OutlinesTab state={learning.data} activeOutlineId={projection.activeOutlineId} face={face}/> : tab === 'reviews' ? <ReviewsTab state={learning.data} face={face} onStart={planId => setInbandTarget({kind: 'due-review', planId})}/> : <div className={css.section}>{learning.data.quizzes.length === 0 && <div className={css.empty}>{t('lv.noQuizzes')}</div>}{learning.data.quizzes.map(artifact => <ArtifactBlock key={artifact.artifactId} artifact={artifact} category="quizzes" face={face} deletable/>)}</div>}
            </div>

            {preview !== null && paneUrl !== null && (
                <div className={css.preview} data-fullscreen={paneFull || undefined} style={paneFull ? undefined : {height: paneHeight ?? paneHeightOf(frameRef.current)}}>
                    <div className={css.previewResize} onPointerDown={startResize} title={t('lv.dragResizeHeight')} role="separator" aria-orientation="horizontal"/>
                    <div className={css.previewHeader}>
                        <span className={css.previewLabel}>{paneLabel}</span>
                        <span className={css.previewActions}>
                            <Button size="sm" variant="ghost" onClick={() => setPaneFull(value => !value)}>{paneFull ? t('lv.exitExpand') : t('lv.expand')}</Button>
                            <Button size="sm" variant="ghost" onClick={() => actions.setPreview(null)}>{t('artifact.previewClose')}</Button>
                        </span>
                    </div>
                    <iframe key={paneUrl} className={css.previewFrame} src={paneUrl} title={paneLabel} sandbox="allow-scripts allow-forms allow-modals allow-popups" allow="clipboard-write"/>
                </div>
            )}

            <Modal open={confirmDialog !== null} onClose={() => setConfirmDialog(null)} closeLabel={t('notes.cancel')} title={t('lv.confirmDeleteTitle')} footer={<><Button variant="outline" onClick={() => setConfirmDialog(null)}>{t('notes.cancel')}</Button><Button variant="primary" onClick={() => { const run = confirmDialog?.run; setConfirmDialog(null); run?.() }}>{t('lv.confirmDelete')}</Button></>}><p className={css.inbandHint}>{confirmDialog?.text ?? ''}</p></Modal>

            <Modal
                open={dialog?.stage === 'session'}
                onClose={() => setDialog(null)}
                closeLabel={t('notes.cancel')}
                title={t('artifact.inband.dialog.title')}
                className={css.inbandDialog}
                footer={(
                    <div className={css.inbandFooter}>
                        <Button size="sm" variant="outline" onClick={() => setDialog(null)}>{t('notes.cancel')}</Button>
                        {recommended !== null && (
                            <Button size="sm" variant="outline" title={t('lv.recommendedPrefix', {title: recommended.title})} onClick={() => chooseSession(recommended.sessionId)}>
                                <span className={css.inbandButtonText}>{t('lv.recommendedPrefix', {title: recommended.title})}</span>
                            </Button>
                        )}
                        <Button size="sm" variant="primary" disabled={currentSessionHasInband} onClick={() => chooseSession(String(sessionId))}>{t('artifact.inband.current')}</Button>
                        <Button size="sm" variant="outline" onClick={() => chooseSession('')}>{t('artifact.inband.new')}</Button>
                    </div>
                )}
            >
                <p className={css.inbandHint}>{currentSessionHasInband ? t('lv.inbandHasActive') : t('lv.inbandHintDefault')}{recommended !== null && ` · ${t('lv.inbandRecommendedSuffix', {title: recommended.title})}`}</p>
            </Modal>

            {dialog?.stage === 'outline' && (
                <Modal
                    open
                    onClose={() => setDialog(null)}
                    closeLabel={t('notes.cancel')}
                    title={t('lv.outlineConflictTitle')}
                    className={css.inbandDialog}
                    footer={(
                        <div className={css.inbandFooter}>
                            <Button size="sm" variant="outline" onClick={() => setDialog(null)}>{t('notes.cancel')}</Button>
                            <Button size="sm" variant="outline" onClick={() => void deliver(dialog.target, String(sessionId), 'keep')}>{dialog.target.kind === 'artifact' ? t('lv.viewOnly') : t('lv.startWithoutSwitch')}</Button>
                            <Button size="sm" variant="primary" onClick={() => void deliver(dialog.target, String(sessionId), 'switch')}>{dialog.target.kind === 'artifact' ? t('lv.switchAndPresent') : t('lv.switchAndReview')}</Button>
                        </div>
                    )}
                >
                    <p className={css.inbandHint}>{t('lv.outlineConflictBody', {active: dialog.activeOutlineTitle, owner: dialog.ownerOutlineTitle, kindLabel: dialog.target.kind === 'artifact' ? (uiIsZh(t) ? '该工件' : 'this artifact') : (uiIsZh(t) ? '该复习' : 'this review'), actionHint: dialog.target.kind === 'artifact' ? (uiIsZh(t) ? '只作回看，不改变学习进度' : 'this is review-only and does not change learning progress') : (uiIsZh(t) ? '照常复习，但会话的激活大纲保持不变' : 'review still proceeds and this session keeps its active outline')})}</p>
                </Modal>
            )}
        </div>
    )
}
