// present_artifact 工具视图：主体跟随 Tool Call，Run 只作为该调用当前或最后一次呈现的附属事实

import {Fragment, useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {centerColumnRight} from './fullscreen-layout.ts'
import type {ToolResultNode} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {PresentToolViewProps} from './contract.ts'
import type {ArtifactRunDescriptor} from '../shared/api.ts'
import {PRESENT_FOCUS_EVENT} from '../shared/constants.ts'
import {NotesFloatingWindow} from './NotesFloatingWindow.tsx'
import css from './PresentArtifactToolView.module.css'
import {useTranslate} from './i18n.ts'

type SettleOutcome = 'completed' | 'aborted' | 'timed-out' | 'interrupted' | 'error'

function resultTextOf(block: ToolResultNode): string {
    const parts: string[] = []
    for (const part of block.content) parts.push(part.type === 'text' ? part.text : JSON.stringify(part))
    return parts.join('\n')
}

function settleOutcomeOf(block: ToolResultNode): SettleOutcome {
    if (block.isError || block.error !== undefined) return block.error?.code === 'interrupted' ? 'interrupted' : 'error'
    try {
        const parsed = JSON.parse(resultTextOf(block)) as {outcome?: unknown}
        if (parsed.outcome === 'completed' || parsed.outcome === 'aborted' || parsed.outcome === 'timed-out' || parsed.outcome === 'interrupted') return parsed.outcome
    } catch {}
    return 'error'
}

function metaDescriptorOf(block: ToolResultNode): ArtifactRunDescriptor | null {
    const meta = block.meta
    if (meta === null || typeof meta !== 'object') return null
    const descriptor = meta as ArtifactRunDescriptor
    return descriptor.version === 2 && typeof descriptor.url === 'string' && typeof descriptor.runId === 'string' ? descriptor : null
}

// 不给 allow-same-origin：工件页在不透明源里运行，碰不到宿主页面的凭据与同源接口
const FRAME_SANDBOX = 'allow-scripts allow-forms allow-modals allow-popups'

export function InBandPresentArtifactView({callId, block, cwd, t: fallbackT, resolveDescriptor, abortRun, onOpenTutor, notes, useNotes, useLearning, useDisclosure}: PresentToolViewProps) {
    const t = useTranslate(fallbackT)
    const notesDomain = useNotes(source => source.notes)
    // 笔记的「归属」下拉要列大纲，学习域读不到时退化成只剩「不归属任何大纲」
    const outlines = useLearning(source => source.learning).data?.outlines ?? []
    // 笔记悬浮窗：随学随记，独立于课件布局流；右侧栏打开子会话时也浮在左侧课件区域上方，不会被挤到课件下面
    const [notesOpen, setNotesOpen] = useState(false)
    const settled = 'kind' in block
    const outcome = settled ? settleOutcomeOf(block) : null
    const [liveDescriptor, setLiveDescriptor] = useState<ArtifactRunDescriptor | null>(null)
    const [fetchFailed, setFetchFailed] = useState(false)
    // 展开态必须走宿主给的 useDisclosure：外层容器认它，本地 useState 撑不开那一层
    const disclosure = useDisclosure()
    const [frameKey, setFrameKey] = useState(0)
    const [aborting, setAborting] = useState(false)
    const [manuallyAborted, setManuallyAborted] = useState(false)
    const [fullscreen, setFullscreen] = useState(false)
    const descriptor = settled ? metaDescriptorOf(block) : liveDescriptor
    const runCanRemainActive = (!settled || outcome === 'timed-out' || outcome === 'interrupted') && !manuallyAborted
    const expanded = disclosure.expanded
    // useDisclosure 每次渲染都返回新对象，把它整个塞进依赖数组会让 effect 每帧重跑、
    // 一改状态又触发渲染，无限循环卡死页面。这里只取稳定的那个回调
    const setExpandedNow = disclosure.setExpanded

    useEffect(() => { if (settled) setExpandedNow(false) }, [settled, setExpandedNow])

    // 课件一就绪就自己端上来：这份视图存在的唯一原因是让人看课件，
    // 让用户先发现一行折叠条、再点两下才看得到，等于把「已生成」藏起来
    // 只认「有没有描述符」这一件事：早先还要求 Run 仍可继续，而那一刻它可能已按超时判过，
    // 条件一旦不成立就永远不展开，人便只能自己点开折叠条
    const rootRef = useRef<HTMLDivElement | null>(null)
    const presentedRef = useRef(false)
    useEffect(() => {
        if (presentedRef.current || descriptor === null) return

        presentedRef.current = true
        setExpandedNow(true)

        // 这一刻读者可能还停在旧位置，把这次调用滚进视野，免得全屏里根本找不到它
        rootRef.current?.scrollIntoView({block: 'center', behavior: 'smooth'})
    }, [descriptor, setExpandedNow])

    // 全屏单独一步：它依赖 runCanRemainActive，放在上面会让展开也被它拖住
    useEffect(() => {
        if (descriptor === null || !runCanRemainActive) return

        setFullscreen(true)
    }, [descriptor, runCanRemainActive])

    // 会话头部的提醒卡点了这一张：立刻展开并全屏，不用人再找折叠条
    useEffect(() => {
        const onFocus = (event: Event): void => {
            const detail = (event as CustomEvent<{callId?: unknown}>).detail
            if (detail === undefined || detail.callId !== callId) return

            setExpandedNow(true)
            setFullscreen(true)
        }
        window.addEventListener(PRESENT_FOCUS_EVENT, onFocus)
        return () => window.removeEventListener(PRESENT_FOCUS_EVENT, onFocus)
    }, [callId, setExpandedNow])

    // 答疑不再自动开：一旦自己开出去，用户正看的课件会被整个换走，
    // 而那个会话又是独立窗口，等于把课件藏起来。改成头部一个按需按钮，
    // 用户点它才开，且开在旁边的会话里，课件留在原处
    const [tuting, setTuting] = useState(false)
    const [tutorError, setTutorError] = useState<string | null>(null)
    const openTutor = async (): Promise<void> => {
        setTuting(true)
        setTutorError(null)
        try {
            await onOpenTutor()
        } catch (error: unknown) {
            // 失败必须说出来：静默吞掉的话，用户只看到按钮没反应，无从判断
            setTutorError(error instanceof Error ? error.message : String(error))
        } finally {
            setTuting(false)
        }
    }

    // 课件里右键「引用到右侧追问」：课件在不透明源里，选文只能靠它 postMessage 送过来。
    // 每个课件对应的 present_artifact 工具视图都挂在自己的主会话（sessionId）下，引文必须写进这张课件所属主会话的答疑子会话，
    // 不能去猜「屏幕上当前开着哪个输入框」，否则多张课件时会被别的会话的输入框抢走。
    const frameRef = useRef<HTMLIFrameElement | null>(null)
    const openTutorRef = useRef(onOpenTutor)
    openTutorRef.current = onOpenTutor
    useEffect(() => {
        const onMessage = (event: MessageEvent): void => {
            if (event.source !== frameRef.current?.contentWindow) return
            const data = event.data as {source?: unknown; type?: unknown; text?: unknown} | null
            if (data === null || typeof data !== 'object' || data.source !== 'dvs-artifact' || data.type !== 'quote') return
            if (typeof data.text !== 'string' || data.text.trim() === '') return

            // 统一走 onOpenTutor(quote)：内部会复用当前课件所属主会话的答疑会话（已开则置前并写入引文，未开则新建/恢复并写入），
            // 既不会抢别的会话的输入框，也不会重复写入两次。
            setTutorError(null)
            void openTutorRef.current(data.text.trim()).catch((error: unknown) => {
                setTutorError(error instanceof Error ? error.message : String(error))
            })
        }

        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [])

    // Run 一终结就自动退出全屏：否则遮罩还盖着整个页面，而课件与退出按钮都已按 runCanRemainActive 卸掉，人就被困在空白全屏里
    useEffect(() => { if (settled) setFullscreen(false) }, [settled])

    // 全屏只在这份视图真有东西可看时才成立：描述符没到、或 Run 已不可继续时都不该占满屏幕
    const fullscreenActive = fullscreen && expanded && descriptor !== null && runCanRemainActive
    useEffect(() => { if (fullscreen && !fullscreenActive) setFullscreen(false) }, [fullscreen, fullscreenActive])

    // 描述符在 Run 被占用后立刻可取，但「立刻」是按后端算的：前端可能先挂上一个空视图
    // 故持续轮询到取到为止。此前固定轮询 12 秒就放弃，模型写一份课件动辄数分钟，视图会先一步宣布失败
    // 只依赖真正会变的三项：把注入来的函数放进 ref，免得 inject 一旦换引用就重开一轮轮询
    const resolveRef = useRef(resolveDescriptor)
    resolveRef.current = resolveDescriptor
    useEffect(() => {
        if (settled) return
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined

        const tick = async (): Promise<void> => {
            if (cancelled) return
            if (cwd === undefined || cwd === '') return setFetchFailed(true)

            const found = await resolveRef.current(cwd, callId).catch(() => null)
            if (cancelled) return
            if (found !== null) {
                setFetchFailed(false)
                return setLiveDescriptor(found)
            }

            timer = setTimeout(() => void tick(), 600)
        }

        void tick()
        return () => {
            cancelled = true
            if (timer !== undefined) clearTimeout(timer)
        }
    }, [settled, cwd, callId])

    // 会话列宽由 DSH 自己的拖拽条控制，默认只有窗口的六成多：课件要在小窗口里也读得下去，故给一个铺满视口的开关
    useEffect(() => {
        if (!fullscreen) return

        const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') setFullscreen(false) }

        // 课件在 iframe 里，焦点一旦进去，Esc 就传不到这里：捕获阶段监听并同时盯住失焦后的 document，两处都收
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [fullscreen])

    const abort = async (): Promise<void> => {
        if (descriptor === null) return
        setAborting(true)
        try {
            await abortRun(descriptor)
            setManuallyAborted(true)
        } finally {
            setAborting(false)
        }
    }

    const settledStatus = !settled ? t('present.runningWaiting') : outcome === 'completed' ? t('present.outcome.submitted') : outcome === 'aborted' ? t('present.aborted') : outcome === 'timed-out' ? t('present.outcome.timeout') : outcome === 'interrupted' ? t('present.outcome.interrupted') : t('present.outcome.error')
    const status = manuallyAborted ? `${settledStatus} · ${t('present.runAborted')}` : settledStatus

    // 头与内容分开写：普通态就地渲染，全屏态把整块搬进 portal
    const head = (
        <div className={css.header}>
            <button type="button" className={css.summary} aria-expanded={expanded} onClick={disclosure.toggle}><span className={css.chevron} aria-hidden="true">{expanded ? '▾' : '▸'}</span><span className={css.title}>{descriptor?.title ?? t('present.title')}</span><span className={css.sep} aria-hidden>·</span><span className={css.outcome}>{status}</span></button>
            <div className={css.actions}>
                {runCanRemainActive && descriptor !== null && <button type="button" className={css.miniButton} disabled={aborting} onClick={() => void abort()}>{aborting ? t('present.processing') : t('present.giveUp')}</button>}
                {expanded && descriptor !== null && runCanRemainActive && <button type="button" className={css.miniButton} onClick={() => setFrameKey(key => key + 1)}>{t('present.refresh')}</button>}
                {expanded && descriptor !== null && runCanRemainActive && <button type="button" className={css.miniButton} data-active={notesOpen || undefined} onClick={() => { setNotesOpen(value => !value); setExpandedNow(true) }}>{t('present.notes')}</button>}
                {descriptor !== null && <button type="button" className={css.miniButton} disabled={tuting} onClick={() => void openTutor()}>{tuting ? t('present.opening') : t('present.askQuestion')}</button>}
                {expanded && descriptor !== null && <button type="button" className={css.miniButton} onClick={() => setFullscreen(value => !value)}>{fullscreenActive ? t('present.exitFullscreen') : t('present.fullscreen')}</button>}
                {!fullscreenActive && <button type="button" className={css.miniButton} onClick={disclosure.toggle}>{expanded ? t('present.collapse') : t('present.expand')}</button>}
            </div>
        </div>
    )

    const body = (
        <>
            {tutorError !== null && <div className={css.error}>{t('present.tutorOpenFailed', {message: tutorError})}</div>}
            {expanded && descriptor !== null && runCanRemainActive && (
                <div className={css.stage}>
                    <div className={css.frameWrap}><div className={css.urlBar}><span className={css.urlLabel}>{t('present.url')}</span><span className={css.url}>{descriptor.url}</span></div><iframe ref={frameRef} key={frameKey} className={css.frame} src={descriptor.url} title={descriptor.title} sandbox={FRAME_SANDBOX} allow="clipboard-write"/></div>
                </div>
            )}
            {expanded && descriptor !== null && !runCanRemainActive && <div className={css.status}>{t('present.runEnded')}</div>}
            {expanded && descriptor === null && <div className={css.status}>{settled || fetchFailed ? t('present.unavailable') : t('present.preparing')}</div>}
        </>
    )

    // 全屏必须走 portal 挂到 body：聊天流里有 transform（滚动与入场动画），
    // 它会让 position:fixed 退化成「相对那个祖先定位」，整块被固定在卡片那么大的框里，
    // 看起来就像根本没放大。挂到 body 之后 fixed 才真正按视口算。
    // 右侧要留出宿主面板（侧边栏）的位置，否则课件把它整个盖住，两边都用不了
    const [rightGap, setRightGap] = useState(0)

    useEffect(() => {
        if (!fullscreenActive) return

        // 只在数值真的变了时才写回 state：否则每次重渲染都会引出新的观察回调，
        // 课件自己的 portal 容器也在被观察范围内，尺寸一变就回调，形成自激闪烁
        let current = -1
        const update = (): void => {
            const measured = centerColumnRight()
            if (measured === current) return
            current = measured
            setRightGap(measured)
        }

        update()

        // 对话列的宽度随侧边栏开合、页签切换、拖动分隔条而变，用观察器盯着。
        // better-sidebar 会给宿主对话列打 [data-dsh-center-col]；没有它时退回观察右侧栏面板，
        // 这样两种布局下拖动分隔条，课件右边界都能跟着指针实时走。
        const observed = new Set<Element>()
        const observer = new ResizeObserver(() => update())
        const observeColumns = (): void => {
            for (const element of document.querySelectorAll('[data-dsh-center-col], [data-sidebar-right-panel]')) {
                if (observed.has(element)) continue
                observed.add(element)
                observer.observe(element)
            }
        }
        observeColumns()

        // 右侧栏面板可能在进入全屏后才由「有问题」挂载，定期重新收集观察目标
        const timer = window.setInterval(() => { observeColumns(); update() }, 500)
        return () => {
            observer.disconnect()
            window.clearInterval(timer)
        }
    }, [fullscreenActive])

    // 原位只留一根「已全屏」的提示条，不给它再撑一块空白
    const lesson = fullscreenActive ? (
        <>
            <div className={css.placeholder} ref={rootRef} data-outcome={outcome ?? 'running'}><span className={css.placeholderText}>{t('present.fullscreenOpened', {title: descriptor?.title ?? ''})}</span></div>
            {createPortal(<div className={css.root} data-fullscreen data-dvs-present data-outcome={outcome ?? 'running'} style={{right: rightGap > 0 ? `${rightGap}px` : undefined}}>{head}{body}</div>, document.body)}
        </>
    ) : (
        <div className={css.root} ref={rootRef} data-settled={settled || undefined} data-outcome={outcome ?? 'running'}>{head}{body}</div>
    )

    // 笔记悬浮窗作为独立的稳定后代渲染：全屏切换、课件折叠、Run 终结都不会重挂它，
    // 正在编辑的草稿与浮窗位置得以保留（NotesPanel 自身也通过 portal 把编辑/查看浮窗挂到 body）
    return (
        <>
            <Fragment key="lesson">{lesson}</Fragment>
            <NotesFloatingWindow key="notes-window" open={notesOpen} onClose={() => { setNotesOpen(false) }} domain={notesDomain} card={notes} outlines={outlines} t={t}/>
        </>
    )
}
