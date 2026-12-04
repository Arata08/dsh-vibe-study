// present_artifact 工具视图：主体跟随 Tool Call，Run 只作为该调用当前或最后一次呈现的附属事实

import {useEffect, useState} from 'react'
import type {ToolResultNode} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {PresentToolViewProps} from './contract.ts'
import type {ArtifactRunDescriptor} from '../shared/api.ts'
import css from './PresentArtifactToolView.module.css'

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

// 桌面版会拦掉 window.open：点「外部打开」没有任何反应。
// 先借 DSH 边栏的 browser 标签页打开；它不可用时才退回 window.open，仍被拦下就如实说明
function openExternal(url: string, openExternalByHost: (url: string) => boolean, onBlocked: () => void): void {
    if (openExternalByHost(url)) return

    let opened: Window | null = null

    try { opened = window.open(url, '_blank', 'noopener') } catch { opened = null }

    if (opened === null) onBlocked()
}

export function InBandPresentArtifactView({callId, block, cwd, t, resolveDescriptor, abortRun, openExternal: openExternalByHost}: PresentToolViewProps) {
    const settled = 'kind' in block
    const outcome = settled ? settleOutcomeOf(block) : null
    const [liveDescriptor, setLiveDescriptor] = useState<ArtifactRunDescriptor | null>(null)
    const [fetchFailed, setFetchFailed] = useState(false)
    const [expanded, setExpanded] = useState(!settled)
    const [frameKey, setFrameKey] = useState(0)
    const [aborting, setAborting] = useState(false)
    const [manuallyAborted, setManuallyAborted] = useState(false)
    const [externalBlocked, setExternalBlocked] = useState(false)
    const [fullscreen, setFullscreen] = useState(false)
    const descriptor = settled ? metaDescriptorOf(block) : liveDescriptor
    const runCanRemainActive = (!settled || outcome === 'timed-out' || outcome === 'interrupted') && !manuallyAborted

    useEffect(() => { if (settled) setExpanded(false) }, [settled])

    // Run 一终结就自动退出全屏：否则遮罩还盖着整个页面，而课件与退出按钮都已按 runCanRemainActive 卸掉，人就被困在空白全屏里
    useEffect(() => { if (settled) setFullscreen(false) }, [settled])

    useEffect(() => {
        if (settled) return
        let cancelled = false
        let attempts = 0
        let timer: ReturnType<typeof setTimeout> | undefined

        const tick = async (): Promise<void> => {
            if (cancelled) return
            if (cwd === undefined || cwd === '') return setFetchFailed(true)
            const found = await resolveDescriptor(cwd, callId).catch(() => null)
            if (cancelled) return
            if (found !== null) return setLiveDescriptor(found)
            if (++attempts >= 30) return setFetchFailed(true)
            timer = setTimeout(() => void tick(), 400)
        }

        void tick()
        return () => {
            cancelled = true
            if (timer !== undefined) clearTimeout(timer)
        }
    }, [settled, cwd, callId, resolveDescriptor])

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

    const settledStatus = !settled ? t('present.runningWaiting') : outcome === 'completed' ? t('present.outcome.submitted') : outcome === 'aborted' ? '已放弃' : outcome === 'timed-out' ? t('present.outcome.timeout') : outcome === 'interrupted' ? t('present.outcome.interrupted') : t('present.outcome.error')
    const status = manuallyAborted ? `${settledStatus} · Run 已放弃` : settledStatus

    return (
        <div className={css.root} data-settled={settled || undefined} data-outcome={outcome ?? 'running'} data-fullscreen={(fullscreen && expanded) || undefined}>
            <div className={css.header}>
                <button type="button" className={css.summary} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><span className={css.chevron} aria-hidden="true">{expanded ? '▾' : '▸'}</span><span className={css.title}>{descriptor?.title ?? t('present.title')}</span><span className={css.sep} aria-hidden>·</span><span className={css.outcome}>{status}</span></button>
                <div className={css.actions}>
                    <button type="button" className={css.miniButton} disabled={descriptor === null || !runCanRemainActive} onClick={() => { if (descriptor !== null && runCanRemainActive) openExternal(new URL(descriptor.url, window.location.href).href, openExternalByHost, () => setExternalBlocked(true)) }}>{externalBlocked ? t('present.openExternalBlocked') : t('present.openExternal')}</button>
                    {runCanRemainActive && descriptor !== null && <button type="button" className={css.miniButton} disabled={aborting} onClick={() => void abort()}>{aborting ? '处理中' : '放弃'}</button>}
                    {expanded && descriptor !== null && runCanRemainActive && <button type="button" className={css.miniButton} onClick={() => setFrameKey(key => key + 1)}>{t('present.refresh')}</button>}
                    {expanded && descriptor !== null && <button type="button" className={css.miniButton} onClick={() => setFullscreen(value => !value)}>{fullscreen ? t('present.exitFullscreen') : t('present.fullscreen')}</button>}
                    <button type="button" className={css.miniButton} onClick={() => setExpanded(value => !value)}>{expanded ? t('present.collapse') : t('present.expand')}</button>
                </div>
            </div>

            {expanded && descriptor !== null && runCanRemainActive && <div className={css.frameWrap}><div className={css.urlBar}><span className={css.urlLabel}>{t('present.url')}</span><span className={css.url}>{descriptor.url}</span></div><iframe key={frameKey} className={css.frame} src={descriptor.url} title={descriptor.title} sandbox={FRAME_SANDBOX} allow="clipboard-write"/></div>}
            {expanded && descriptor !== null && !runCanRemainActive && <div className={css.status}>本次 Run 已终结</div>}
            {expanded && descriptor === null && <div className={css.status}>{settled || fetchFailed ? t('present.unavailable') : t('present.preparing')}</div>}
        </div>
    )
}
