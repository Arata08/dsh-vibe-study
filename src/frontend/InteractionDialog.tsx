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
import css from './InteractionDialog.module.css'

// Markdown 与 JSON 树的界面文案，原语组件要求由调用方提供
const MARKDOWN_LABELS = {code: {copyLabel: '复制', copiedLabel: '已复制'}, footnotes: '脚注'}
const JSON_TREE_LABELS = {copyValue: '复制值', copyJson: '复制 JSON', copyPath: '复制路径', copyPrettyJson: '复制格式化 JSON', copyCompactJson: '复制紧凑 JSON', copied: '已复制', copyFailed: '复制失败', collapseNode: '折叠', expandNode: '展开', copyButtonTitle: (action: string) => action}

interface CardProps {
    readonly interaction: PendingInteractionDto
    readonly busy: boolean
    readonly error: string | null
    readonly onSelect: (optionId: string, custom?: string) => void
}

function Card({interaction, busy, error, onSelect}: CardProps) {
    const custom = interaction.allowCustom === true
    const [text, setText] = useState('')

    return <div className={css.card} role="group" aria-label={interaction.title}>
        <header className={css.cardHeader}>
            <span className={css.cardDot} aria-hidden="true"/>
            <h2 className={css.cardTitle}>{interaction.title}</h2>
        </header>

        {error !== null && <div className={css.error} role="alert">{error}</div>}

        {interaction.content.kind === 'markdown' && interaction.content.text.trim() !== '' && <div className={css.cardMarkdown}><MarkdownText text={interaction.content.text} labels={MARKDOWN_LABELS}/></div>}
        {interaction.content.kind === 'json' && <div className={css.json}>{typeof interaction.content.value === 'object' && interaction.content.value !== null ? <JsonTree data={interaction.content.value as object | unknown[]} label="确认内容" labels={JSON_TREE_LABELS}/> : <pre className={css.primitiveJson}>{JSON.stringify(interaction.content.value, null, 2)}</pre>}</div>}

        {custom && <div className={css.custom}>
            {interaction.customLabel !== undefined && <label className={css.customLabel} htmlFor="dvs-interaction-custom">{interaction.customLabel}</label>}
            <textarea
                id="dvs-interaction-custom"
                className={css.customInput}
                value={text}
                placeholder={interaction.customPlaceholder ?? ''}
                rows={2}
                onChange={event => setText(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && text.trim() !== '') { event.preventDefault(); onSelect(interaction.options[interaction.options.length - 1]?.id ?? '', text) } }}
            />
        </div>}

        <footer className={css.cardActions}>{interaction.options.map(option => <Button key={option.id} className={css.option} variant={option.id === 'confirm' ? 'primary' : option.id === 'next' ? 'primary' : 'outline'} disabled={busy} title={option.description} onClick={() => { onSelect(option.id, text.trim() === '' ? undefined : text) }}>{option.label}</Button>)}</footer>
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
