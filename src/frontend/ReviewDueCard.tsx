// 到期复习提醒：有复习计划到期时在会话头部亮一张卡，点一下直接开始复习

import {useEffect, useState} from 'react'
import clsx from 'clsx'
import {IconChevronRightOutlineMedium, IconPlayOutlineMedium} from '@deepseek-ai/dsh-client-ui-primitives'
import type {ReviewDueCardProps} from './contract.ts'
import type {} from '../shared/projection.ts'
import type {ReviewPlan} from '../shared/model.ts'
import {DUE_REVIEW_STARTED_EVENT} from '../shared/constants.ts'
import {lessonTitlesOf} from './outlineTree.ts'
import css from './ReviewDueCard.module.css'

// 到期时刻的检查粒度：一分钟够用，再密也只是白白重渲染
const DUE_TICK_MS = 60_000

// 到期的判定与学习面板一致：没有进行中的期次，且 FSRS 给出的到期时刻已经过去
// 有 active round 说明这次复习已经开始，不该再提醒一次
function dueAtOf(plan: ReviewPlan): number | null {
    if (plan.rounds.some(round => round.state === 'active')) return null

    const at = Date.parse(String(plan.card.due))
    return Number.isNaN(at) ? null : at
}

export function ReviewDueCard({useLearning, useProjection, sessionId, card, t}: ReviewDueCardProps) {
    const learning = useLearning(source => source.learning)
    const projection = useProjection('dvlLearning')
    const [expanded, setExpanded] = useState(false)
    const [busy, setBusy] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    // 到期是个时刻，不是一次事件：页面开着不动时也要到点自己冒出来，故每分钟重算一次
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), DUE_TICK_MS)
        return () => { clearInterval(timer) }
    }, [])

    const plans = learning.data?.reviewPlans ?? []
    const titles = learning.data === null ? new Map<string, string>() : lessonTitlesOf(learning.data.outlines)

    // 全部纲目的计划都在这里，不分当前激活的是哪一份：到期了就该提醒，与正在学哪门课无关
    const due = plans.flatMap(plan => {
        const at = dueAtOf(plan)
        return at === null || at > now ? [] : [{plan, at}]
    }).sort((left, right) => left.at - right.at)

    const start = async (plan: ReviewPlan): Promise<void> => {
        setBusy(plan.id)
        setFailed(false)

        try {
            await card.api.startDueReview(plan.id, String(sessionId), 'auto')
            // 主区域此刻可能停在学习页，让它切回对话：课件呈现出去了却看不见最要命
            window.dispatchEvent(new CustomEvent(DUE_REVIEW_STARTED_EVENT))
        } catch {
            setFailed(true)
        } finally {
            setBusy(null)
        }
    }

    if (projection?.entered !== true || due.length === 0) return null

    const newest = due[0] as {plan: ReviewPlan; at: number}
    const titleOf = (plan: ReviewPlan): string => titles.get(plan.lessonId) ?? plan.lessonId

    return (
        <div className={css.card}>
            <button type="button" className={clsx(css.header, css.headerLive)} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
                <span className={css.dot} aria-hidden="true"/>
                <span className={css.headerText}>{t('card.review.title')}</span>
                <span className={css.count}>{due.length}</span>
                <IconChevronRightOutlineMedium className={clsx(css.chevron, expanded && css.chevronOpen)}/>
            </button>

            {!expanded && (
                <button type="button" className={css.primary} disabled={busy !== null} onClick={() => { void start(newest.plan) }}>
                    <span className={css.primaryMain}>
                        <span className={css.primaryTitle}>{titleOf(newest.plan)}</span>
                        <span className={css.primarySub}>{t('card.review.due')}</span>
                    </span>
                    <IconPlayOutlineMedium className={css.primaryIcon}/>
                </button>
            )}

            {expanded && (
                <ul className={css.list}>
                    {due.map(item => (
                        <li key={item.plan.id}>
                            <button type="button" className={css.row} disabled={busy !== null} onClick={() => { void start(item.plan) }}>
                                <span className={css.rowMain}>
                                    <span className={css.rowTitle}>{titleOf(item.plan)}</span>
                                    <span className={css.rowSub}>{t('card.review.due')}</span>
                                </span>
                                <span className={css.rowKind}>{t('card.review.start')}</span>
                                <IconChevronRightOutlineMedium className={css.rowGo}/>
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {failed && <div className={css.error}>{t('card.review.failed')}</div>}
        </div>
    )
}
