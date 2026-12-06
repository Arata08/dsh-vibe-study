// 课件提醒：有课件正在等待作答时，在会话头部亮一张卡，点一下直接跳到那张课件

import {useCallback, useEffect, useRef, useState} from 'react'
import clsx from 'clsx'
import {IconChevronRightOutlineMedium, IconPlayOutlineMedium} from '@deepseek-ai/dsh-client-ui-primitives'
import type {ArtifactPresentationCardProps} from './contract.ts'
import {PRESENT_FOCUS_EVENT} from '../shared/constants.ts'
import type {} from '../shared/projection.ts'
import css from './ArtifactPresentationCard.module.css'

// 一条待作答的课件：来自学习域里 state 为 active 且已被会话内呈现的 Run
interface PendingPresentation {
    readonly kind: 'lesson' | 'review' | 'quiz'
    readonly artifactId: string
    readonly runId: string
    readonly callId: string
    readonly sessionId: string
    readonly title: string
    readonly subtitle: string
    readonly modifiedAt: string
}

// 会话内呈现的卡片靠这个属性被找到；宿主给每个 Tool Call 的根节点都打了它
const ANCHOR_ATTR = 'data-chat-anchor-key'

function requestFocus(callId: string): void {
    window.dispatchEvent(new CustomEvent(PRESENT_FOCUS_EVENT, {detail: {callId}}))
}

// 把这张课件滚进视野：它可能还没渲染出来，故等几帧再找
function revealCall(callId: string, attempt = 0): void {
    const node = document.querySelector(`[${ANCHOR_ATTR}="call:${CSS.escape(callId)}"]`)
    if (node instanceof HTMLElement) {
        node.scrollIntoView({block: 'center', behavior: 'smooth'})
        return
    }
    if (attempt < 12) setTimeout(() => revealCall(callId, attempt + 1), 120)
}

function subtitleOf(kind: 'lesson' | 'review' | 'quiz'): string {
    if (kind === 'lesson') return '课件等待作答'
    if (kind === 'review') return '复习等待作答'
    return '小测等待作答'
}

export function ArtifactPresentationCard({useLearning, useProjection, t}: ArtifactPresentationCardProps) {
    const learning = useLearning(source => source.learning)
    const projection = useProjection('dvlLearning')
    const [expanded, setExpanded] = useState(false)
    // 刚跳过的目标：短暂高亮一下，让人确认「点到的是这个」
    const [flashed, setFlashed] = useState<string | null>(null)
    const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    const pending = useCallback((): PendingPresentation[] => {
        if (learning.data === null || projection?.entered !== true) return []

        const rows: PendingPresentation[] = []
        const groups: Array<['lesson' | 'review' | 'quiz', typeof learning.data.lessons]> = [['lesson', learning.data.lessons], ['review', learning.data.reviews], ['quiz', learning.data.quizzes]]

        for (const [kind, artifacts] of groups) {
            for (const artifact of artifacts) {
                for (const run of artifact.runs) {
                    if (run.state !== 'active' || run.inBandSessionId === undefined || run.inBandCallId === undefined) continue

                    rows.push({kind, artifactId: artifact.artifactId, runId: run.runId, callId: run.inBandCallId, sessionId: run.inBandSessionId, title: artifact.title, subtitle: subtitleOf(kind), modifiedAt: run.modifiedAt})
                }
            }
        }

        return rows.sort((left, right) => right.modifiedAt.localeCompare(left.modifiedAt))
    }, [learning.data, projection])

    const rows = pending()

    useEffect(() => () => { if (flashTimer.current !== undefined) clearTimeout(flashTimer.current) }, [])

    // 点一下：先请那张卡片自己全屏，再把它滚进视野，最后闪一下
    const open = (row: PendingPresentation): void => {
        requestFocus(row.callId)
        revealCall(row.callId)
        setFlashed(row.callId)
        if (flashTimer.current !== undefined) clearTimeout(flashTimer.current)
        flashTimer.current = setTimeout(() => setFlashed(null), 1600)
    }

    if (projection?.entered !== true || rows.length === 0) return null

    const newest = rows[0] as PendingPresentation

    return (
        <div className={css.card}>
            <button type="button" className={clsx(css.header, css.headerLive)} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
                <span className={css.dot} aria-hidden="true"/>
                <span className={css.headerText}>{t('card.present.title')}</span>
                <span className={css.count}>{rows.length}</span>
                <IconChevronRightOutlineMedium className={clsx(css.chevron, expanded && css.chevronOpen)}/>
            </button>

            {!expanded && (
                <button type="button" className={css.primary} onClick={() => open(newest)}>
                    <span className={css.primaryMain}>
                        <span className={css.primaryTitle}>{newest.title}</span>
                        <span className={css.primarySub}>{`${newest.subtitle} · 点此打开`}</span>
                    </span>
                    <IconPlayOutlineMedium className={css.primaryIcon}/>
                </button>
            )}

            {expanded && (
                <ul className={css.list}>
                    {rows.map(row => (
                        <li key={`${row.artifactId}:${row.runId}`}>
                            <button type="button" className={clsx(css.row, flashed === row.callId && css.rowFlashed)} onClick={() => open(row)}>
                                <span className={css.rowMain}>
                                    <span className={css.rowTitle}>{row.title}</span>
                                    <span className={css.rowSub}>{row.subtitle}</span>
                                </span>
                                <span className={css.rowKind}>{t(`card.present.kind.${row.kind}`)}</span>
                                <IconChevronRightOutlineMedium className={css.rowGo}/>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
