// 学习交互的呈现层：把待回答的交互画成输入框上方的一张卡，而不是遮罩式弹窗
//
// 两处坑，都踩过：
// 一是遮罩会挡住 AI 的批改正文，用户还没读就要回答「有没有问题」，所以不用 Modal；
// 二是别挂 conversation.chat.turnTail——那个 slot 只在 turn/end 之后才渲染，
//    而交互是工具在 turn 内阻塞等待用户的，挂过去就是互相等死的死锁。
// 挂在 conversation.input.dock（输入框上方的常驻区）就没有这两个问题：
// 常驻、不遮挡、turn 还在跑的时候也能看见并点。

import {useEffect, useState} from 'react'
import {Button, JsonTree, MarkdownText} from '@deepseek-ai/dsh-client-ui-primitives'
import type {InteractionCardProps} from './contract.ts'
import type {InteractionEventDto, PendingInteractionDto} from '../shared/api.ts'
import {translateDynamicLabel} from '../shared/interaction-labels.ts'
import {useTranslate} from './i18n.ts'
import css from './InteractionDialog.module.css'

interface CardProps {
    readonly interaction: PendingInteractionDto
    readonly busy: boolean
    readonly error: string | null
    readonly onSelect: (optionId: string, custom?: string) => void
}

function Card({interaction, busy, error, onSelect}: CardProps) {
    const t = useTranslate()
    const custom = interaction.allowCustom === true
    const [text, setText] = useState('')
    const MARKDOWN_LABELS = {code: {copyLabel: t('md.copy'), copiedLabel: t('md.copied')}, footnotes: t('md.footnotes')}
    const JSON_TREE_LABELS = {copyValue: t('json.copyValue'), copyJson: t('json.copyJson'), copyPath: t('json.copyPath'), copyPrettyJson: t('json.copyPrettyJson'), copyCompactJson: t('json.copyCompactJson'), copied: t('md.copied'), copyFailed: t('json.copyFailed'), collapseNode: t('json.collapse'), expandNode: t('json.expand'), copyButtonTitle: (action: string) => action}
    const lang = t('settings.language.zh') === '简体中文' ? 'zh' : 'en'
    const title = translateDynamicLabel(interaction.title, lang)
    const customLabel = interaction.customLabel === undefined ? undefined : translateDynamicLabel(interaction.customLabel, lang)
    const customPlaceholder = interaction.customPlaceholder === undefined ? undefined : translateDynamicLabel(interaction.customPlaceholder, lang)

    return <div className={css.card} role="group" aria-label={title}>
        <header className={css.cardHeader}>
            <span className={css.cardDot} aria-hidden="true"/>
            <h2 className={css.cardTitle}>{title}</h2>
        </header>

        {error !== null && <div className={css.error} role="alert">{error}</div>}

        {interaction.content.kind === 'markdown' && interaction.content.text.trim() !== '' && <div className={css.cardMarkdown}><MarkdownText text={interaction.content.text} labels={MARKDOWN_LABELS}/></div>}
        {interaction.content.kind === 'json' && <div className={css.json}>{typeof interaction.content.value === 'object' && interaction.content.value !== null ? <JsonTree data={interaction.content.value as object | unknown[]} label={t('json.confirmContent')} labels={JSON_TREE_LABELS}/> : <pre className={css.primitiveJson}>{JSON.stringify(interaction.content.value, null, 2)}</pre>}</div>}

        {custom && <div className={css.custom}>
            {customLabel !== undefined && <label className={css.customLabel} htmlFor="dvs-interaction-custom">{customLabel}</label>}
            <textarea
                id="dvs-interaction-custom"
                className={css.customInput}
                value={text}
                placeholder={customPlaceholder ?? ''}
                rows={2}
                onChange={event => setText(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && text.trim() !== '') { event.preventDefault(); onSelect(interaction.options[interaction.options.length - 1]?.id ?? '', text) } }}
            />
        </div>}

        <footer className={css.cardActions}>{interaction.options.map(option => <Button key={option.id} className={css.option} variant={option.id === 'confirm' ? 'primary' : option.id === 'next' ? 'primary' : 'outline'} disabled={busy} title={option.description === undefined ? undefined : translateDynamicLabel(option.description, lang)} onClick={() => { onSelect(option.id, text.trim() === '' ? undefined : text) }}>{translateDynamicLabel(option.label, lang)}</Button>)}</footer>
    </div>
}

export function InteractionDialog({connect, respond}: InteractionCardProps) {
    const [interactions, setInteractions] = useState<readonly PendingInteractionDto[]>([])
    const [busyInteractionId, setBusyInteractionId] = useState<string | null>(null)
    const [interactionError, setInteractionError] = useState<{readonly id: string; readonly message: string} | null>(null)

    useEffect(() => {
        setInteractions([])
        // 重连时服务端会重放一遍「仍待回答」的交互，所以先清空再收，
        // 免得断线期间已经被解决、resolved 事件永远收不到的旧卡片赖在界面上
        return connect((event: InteractionEventDto) => {
            setInteractions(current => event.type === 'requested' ? current.some(item => item.id === event.interaction.id) ? current : [...current, event.interaction] : current.filter(item => item.id !== event.interactionId))
        }, () => { setInteractions([]) })
    }, [connect])

    const interaction = interactions[0]
    if (interaction === undefined) return null

    const select = (optionId: string, custom?: string): void => {
        if (busyInteractionId === interaction.id) return
        setBusyInteractionId(interaction.id)
        setInteractionError(null)
        void respond(interaction.id, optionId, custom).catch((cause: unknown) => {
            setBusyInteractionId(current => current === interaction.id ? null : current)
            setInteractionError({id: interaction.id, message: cause instanceof Error ? cause.message : String(cause)})
        })
    }

    // key 用交互 id：换一个交互就换一个实例，免得上一个问题写了一半的文字残留到这一个
    return <Card key={interaction.id} interaction={interaction} busy={busyInteractionId === interaction.id} error={interactionError?.id === interaction.id ? interactionError.message : null} onSelect={select}/>
}
