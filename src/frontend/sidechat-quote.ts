// 把课件里选中的文字送进指定侧边答疑会话的输入框。
// 官方侧边答疑（@deepseek-ai/dsh-client-ui-sidechat）的页签挂载时会用
//   ctx.sessions.retain(childId, {source: 'sidechat', facets: {conversation: true}})
// 常驻子会话；这里复用同一条公开契约：先 retain 等 reference.ready（session scope 与 conversation binding 就绪），
// 再调 conversation.input.for(reference.binding.ctx).insertQuote(text) 插入原子引用块（官方 insertIntoMain 同款 API）。
// 若输入框暂不可插入引用块，则退回以 Markdown 引用块文本追加到草稿末尾，保证引文不丢。
// 写入完成后立即释放本次 reference：页签自身的资源 pin 已接管常驻，不会泄漏会话引用。
// 只有拿不到官方 API 时才退回旧版 textarea 后缀匹配（兼容 better-sidebar < 0.34 的旧 sidechat 页签）。

import type {Context as ClientContext} from '@deepseek-ai/cordis'
import type {SessionId} from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from './sidechat.d.ts'

// 旧版 better-sidebar sidechat 输入框样式类名后缀（仅作兜底）
const LEGACY_COMPOSER_SELECTOR = 'textarea[class*="sidechatComposerInput"]'

function legacyComposerOrNull(): HTMLTextAreaElement | null {
    if (typeof document === 'undefined') return null
    const found = document.querySelector(LEGACY_COMPOSER_SELECTOR)
    return found instanceof HTMLTextAreaElement ? found : null
}

// 引文按 Markdown 引用块排版（纯文本兜底路径使用）
export function quoteBlockOf(text: string): string {
    const lines = text.split('\n').map(line => line === '' ? '>' : `> ${line}`).join('\n')
    return `${lines}\n\n`
}

function appendViaLegacyTextarea(text: string): boolean {
    const composer = legacyComposerOrNull()
    if (composer === null) return false

    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    if (setter === undefined) return false

    const prefix = composer.value.length > 0 && !composer.value.endsWith('\n') ? '\n\n' : ''
    setter.call(composer, `${composer.value}${prefix}${quoteBlockOf(text)}`)
    composer.dispatchEvent(new Event('input', {bubbles: true}))
    composer.focus()
    return true
}

async function writeQuoteToSession(ctx: ClientContext, sessionId: SessionId, text: string, timeoutMs: number): Promise<boolean> {
    const trimmed = text.trim()
    if (trimmed === '') return false

    try {
        const sessions = ctx.sessions
        const conversation = ctx.get('conversation') as ClientContext['conversation'] | undefined
        if (conversation?.input?.for === undefined || typeof sessions?.retain !== 'function') return appendViaLegacyTextarea(trimmed)

        let reference: ReturnType<typeof sessions.retain>
        try {
            reference = sessions.retain(sessionId, {source: 'sidechat', facets: {conversation: true}})
        } catch {
            // 会话尚未入客户端目录（例如刚 fork 完公告还没到）：先刷新一次目录再试一次
            await sessions.refresh().catch(() => undefined)
            try {
                reference = sessions.retain(sessionId, {source: 'sidechat', facets: {conversation: true}})
            } catch {
                return appendViaLegacyTextarea(trimmed)
            }
        }
        try {
            let timer: ReturnType<typeof setTimeout> | undefined
            try {
                await Promise.race([
                    reference.ready,
                    new Promise<never>((_resolve, reject) => {
                        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
                    }),
                ])
            } finally {
                if (timer !== undefined) clearTimeout(timer)
            }

            // 给刚挂载的页签一个宏任务窗口完成草稿恢复/初始化，避免我们的引文被随后的初始草稿覆盖
            await new Promise(resolve => setTimeout(resolve, 50))

            const input = conversation.input.for(reference.binding.ctx)
            if (input.insertQuote(trimmed)) return true

            const current = input.state.getSnapshot().draft
            input.setDraft(current.trim() === '' ? quoteBlockOf(trimmed) : `${current}\n\n${quoteBlockOf(trimmed)}`)
            input.focus()
            return true
        } finally {
            reference.release()
        }
    } catch {
        return appendViaLegacyTextarea(trimmed)
    }
}

// 把引文写进指定答疑会话的输入框（优先官方 conversation.input API，超时内等待会话就绪）
export async function appendQuoteToSideChat(ctx: ClientContext, sessionId: string, text: string, timeoutMs = 3000): Promise<boolean> {
    return writeQuoteToSession(ctx, sessionId as SessionId, text, timeoutMs)
}
