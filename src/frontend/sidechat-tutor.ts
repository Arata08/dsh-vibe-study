// 侧边答疑客户端链路：改走官方 @deepseek-ai/dsh-client-ui-sidechat + 宿主右侧栏（sidebarRight），
// 不再调用 better-sidebar 的 `sidebar/api/sidechat.start` HTTP 路由，也不再 openTab({type: 'sidechat', meta: {threadId}})。
// 官方链路（DSH 0.3.0 / better-sidebar >= 0.34）：
//   1. 创建分叉：ctx.get('remote.sidechat').fork({sessionId, titlePrefix}) → result.value.sessionId
//   2. 答疑身份：调用 DVS 后端 markTutorSession(childId, rootSessionId)，写入 plugin:dsh-vibe-study/tutor 归属事件，
//      由 tutoredFrom 投影把该会话锁为只读 tutor（不依赖 subagent/descriptor，也不靠 prompt 约定）
//   3. 打开页签：ctx.get('sidebarRight').openResourceIn(mainSessionId, 'dsh-resource://sidechat/session/' + encodeURIComponent(childId), {kind: 'sidechat'})
//      mainSessionId 取 right.mounted?.getSnapshot() ?? rootSessionId（与官方 SidechatControl / sidechat-official.tsx 一致）
//   4. 本地复用缓存 key：自有 `dvs:sidechat-thread:v1`（见 api.ts），复用前校验会话存在且未归档（已归档则取消归档或另建新会话），
//      并兜底询问后端 findTutorSession 复用已有的未归档答疑会话

import type {Context as ClientContext} from '@deepseek-ai/cordis'
import type {SessionId} from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import {findTutorSession, forgetSideChatThread, lastSideChatThread, markTutorSession, rememberSideChatThread} from './api.ts'
import {appendQuoteToSideChat} from './sidechat-quote.ts'
import type {OfficialSidebarRight, OfficialSidechatRemote} from './sidechat.d.ts'
import {getLanguagePreference} from './i18n.ts'

// 显式选英文时抛英文错误；auto/中文保持中文（与既有会话语言一致）
function tutorErrorEnglish(): boolean {
    try {
        return getLanguagePreference() === 'en'
    } catch {
        return false
    }
}

/** 官方侧边对话插件包名，同时也是它注册的 `sidechat` 页签类型 id */
export const OFFICIAL_SIDECHAT_PLUGIN_ID = '@deepseek-ai/dsh-client-ui-sidechat'

/** 官方侧边对话子会话的资源地址前缀 */
export const SIDECHAT_ADDRESS_PREFIX = 'dsh-resource://sidechat/session/'

/** 打开侧边答疑时的页签标题前缀 */
function tutorTitlePrefix(): string {
    return tutorErrorEnglish() ? 'Vibe Study Tutor' : '氛围学习答疑'
}

export function sidechatAddressOf(childId: string): string {
    return `${SIDECHAT_ADDRESS_PREFIX}${encodeURIComponent(childId)}`
}

// 按完整服务名读服务：Cordis 对嵌套属性（ctx.get('remote')?.sidechat）会按本插件 inject 列表做代理门控，
// 而完整名 `remote:sidechat`（DSH 0.4 关联服务键）/ `remote.sidechat`（DSH 0.3 旧键）是官方插件挂载出的独立服务名。
// DSH 0.4.0-rc.1 的 Cordis 4.3 暂时把 `.` 规范化为 `:`（补丁 P19，后续版本会移除），
// 因此先读冒号新键再回退点号旧键，保证在 0.3 与未来移除兼容层的 0.4 上都能拿到服务。
function officialSidechatRemoteOf(ctx: ClientContext): OfficialSidechatRemote | undefined {
    for (const key of ['remote:sidechat', 'remote.sidechat'] as const) {
        try {
            const remote = (ctx.get as (name: string) => unknown)(key) as Partial<OfficialSidechatRemote> | undefined
            if (remote !== undefined && typeof remote.fork === 'function') return remote as OfficialSidechatRemote
        } catch {
            // 尝试下一个键名
        }
    }
    return undefined
}

function officialSidebarRightOf(ctx: ClientContext): OfficialSidebarRight | undefined {
    try {
        const right = ctx.get('sidebarRight') as OfficialSidebarRight | undefined
        if (right === undefined) return undefined
        return typeof right.openResourceIn === 'function' || typeof right.openResource === 'function' ? right : undefined
    } catch {
        return undefined
    }
}

function isArchived(ctx: ClientContext, childId: string): boolean {
    try {
        return ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(childId as SessionId)
    } catch {
        return false
    }
}

function isListed(ctx: ClientContext, childId: string): boolean {
    try {
        return ctx.sessions.list.getSnapshot().byId[childId as SessionId] !== undefined
    } catch {
        return false
    }
}

// 官方 close handler 会把「从未发言过」就关掉页签的侧边会话静默归档；复用时尝试取消归档，失败则视为不可复用
async function tryUnarchive(ctx: ClientContext, childId: string): Promise<boolean> {
    if (!isArchived(ctx, childId)) return true
    try {
        await ctx.uiWorkspace.unarchiveSession(childId as SessionId)
        return !isArchived(ctx, childId)
    } catch {
        return false
    }
}

// 等会话出现在客户端列表快照里：官方 SidechatControl 在 retain 之前同样做这一步
// （Host 的会话公告事件与 fork 的 HTTP/RPC 返回没有先后顺序，直接 retain 未入列表的 id 会抛 unknown session）
// 若一段时间内仍未收到公告，主动 sessions.refresh() 一次拉取目录，避免极端时序下白等超时
async function waitUntilListed(ctx: ClientContext, childId: string, timeoutMs: number): Promise<void> {
    if (isListed(ctx, childId)) return

    await new Promise<void>((resolve) => {
        let settled = false
        const finish = (): void => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            clearTimeout(refreshTimer)
            unsubscribe()
            resolve()
        }
        const timer = setTimeout(finish, timeoutMs)
        const refreshTimer = setTimeout(() => {
            if (settled) return
            void ctx.sessions.refresh().catch(() => undefined)
        }, Math.min(800, Math.floor(timeoutMs / 2)))
        const unsubscribe = ctx.sessions.list.subscribe(() => {
            if (isListed(ctx, childId)) finish()
        })
        // 订阅后立即复查一次，防止刚查完到订阅之间已经进列表
        if (isListed(ctx, childId)) finish()
    })
}

// 判断一条记住的本地缓存会话当前能否直接复用
async function resolveRememberedCandidate(ctx: ClientContext, rootSessionId: string): Promise<string | null> {
    const remembered = lastSideChatThread(rootSessionId).childId
    if (remembered === null || remembered === '') return null

    if (isListed(ctx, remembered)) {
        if (await tryUnarchive(ctx, remembered)) return remembered
        forgetSideChatThread(rootSessionId, remembered)
        return null
    }

    // 尚未进列表：可能是列表还没加载完（等待最多 1.5s），仍不在则说明已删除或已被清理，丢弃缓存
    await waitUntilListed(ctx, remembered, 1500)
    if (isListed(ctx, remembered) && await tryUnarchive(ctx, remembered)) return remembered

    forgetSideChatThread(rootSessionId, remembered)
    return null
}

// 通过官方 remote.sidechat.fork 切出一个新的答疑子会话，并立即登记 DVS tutor 归属
async function forkNewTutorSession(ctx: ClientContext, remote: OfficialSidechatRemote, sourceSessionId: string, rootSessionId: string): Promise<string> {
    const en = tutorErrorEnglish()
    const result = await remote.fork({sessionId: sourceSessionId as SessionId, titlePrefix: tutorTitlePrefix()})

    if (!result.ok) {
        const {error} = result
        // 子会话已发布但挂载 Workspace 失败时，错误详情里仍带有可用的 sessionId（与官方 SidechatControl.create 一致）
        const partialId = error.details?.sessionId
        if (error.code === 'session/workspace-attach-failed' && typeof partialId === 'string' && partialId !== '') {
            const childId = partialId
            await markTutorSession(childId, rootSessionId)
            rememberSideChatThread(rootSessionId, childId)
            return childId
        }

        const reason = error.message !== undefined && error.message !== '' ? `${error.code ?? 'fork-failed'}: ${error.message}` : (error.code ?? (en ? 'unknown reason' : '未知原因'))
        const hint = error.code === 'session/fork-unavailable' ? (en ? ' (this session has not completed a turn yet — send a message in the main session first)' : '（当前会话还没有开始过任何回合，请先在主会话里发送一条消息后再开答疑）') : ''
        throw new Error(en ? `DVS: Failed to open side tutor chat: ${reason}${hint}` : `DVS：开侧边答疑失败：${reason}${hint}`)
    }

    const childId = result.value.sessionId
    if (typeof childId !== 'string' || childId.length === 0) throw new Error(en ? 'DVS: Failed to open side tutor chat: sidechat.fork returned no valid sessionId' : 'DVS：开侧边答疑失败：官方 sidechat.fork 没有返回有效的 sessionId')

    // 答疑身份必须落实（tutoredFrom 是只读答疑角色的判定依据）：失败不静默吞掉，直接报错避免开出一个非只读的普通分叉
    try {
        await markTutorSession(childId, rootSessionId)
    } catch (error: unknown) {
        const why = error instanceof Error ? error.message : String(error)
        throw new Error(en ? `DVS: Failed to open side tutor chat: session ${childId} was created but marking its read-only tutor role failed (${why})` : `DVS：开侧边答疑失败：答疑会话 ${childId} 已创建但登记只读答疑身份失败（${why}）`)
    }

    rememberSideChatThread(rootSessionId, childId)
    return childId
}

// 把子会话页签在右侧栏打开/置前（与官方 SidechatControl.open 一致）
function openSidechatResourceInRight(ctx: ClientContext, right: OfficialSidebarRight, fallbackSessionId: string, childId: string): void {
    const mounted = right.mounted?.getSnapshot()
    const host = mounted !== undefined && mounted !== '' ? mounted : fallbackSessionId
    const address = sidechatAddressOf(childId)

    if (typeof right.openResourceIn === 'function') {
        right.openResourceIn(host, address, {kind: 'sidechat'})
        return
    }

    if (typeof right.openResource === 'function') {
        right.openResource(address, {kind: 'sidechat'})
        return
    }

    throw new Error(tutorErrorEnglish() ? 'DVS: Failed to open side tutor chat: the host right sidebar service does not support opening resource tabs' : 'DVS：开侧边答疑失败：宿主右侧栏服务（sidebarRight）不支持打开资源页签')
}

/**
 * 打开（或复用）当前主学习会话的只读侧边答疑会话。
 * @param ctx - 客户端 Cordis 根上下文
 * @param sessionId - 课件所在的主会话 id
 * @param options - quoteText 非空时顺便把引文写进该答疑会话输入框；titlePrefixText 为抛错前的提示语
 */
export async function openOrFocusTutorSession(ctx: ClientContext, sessionId: string, quoteText?: string): Promise<string> {
    const remote = officialSidechatRemoteOf(ctx)
    if (remote === undefined) {
        throw new Error(tutorErrorEnglish()
            ? `DVS: Failed to open side tutor chat: the official sidechat service (remote.sidechat) is unavailable. Install and enable ${OFFICIAL_SIDECHAT_PLUGIN_ID} matching your DSH version (the legacy better-sidebar route is no longer used).`
            : `DVS：开侧边答疑失败：官方侧边对话服务（remote.sidechat）不可用，请安装并启用与当前 DSH 版本一致的 ${OFFICIAL_SIDECHAT_PLUGIN_ID}（不再需要 better-sidebar 的旧版 sidechat 路由）`)
    }

    const right = officialSidebarRightOf(ctx)
    if (right === undefined) throw new Error(tutorErrorEnglish() ? 'DVS: Failed to open side tutor chat: the host right sidebar service (sidebarRight) is unavailable' : 'DVS：开侧边答疑失败：宿主右侧栏服务（sidebarRight）不可用，无法打开侧边答疑页签')

    // 侧边会话不能嵌套分叉：若调用点给的是某个侧边会话 id，回溯到它的主会话
    let rootSessionId = sessionId
    try {
        const row = ctx.sessions.list.getSnapshot().byId[sessionId as SessionId]
        if (row?.origin === 'side' && typeof row.parentId === 'string' && row.parentId !== '') rootSessionId = String(row.parentId)
    } catch {
        // 列表未就绪时保持原 sessionId
    }

    // 复用优先级：本地缓存（校验存在且未归档）→ 后端已有未归档答疑会话 → 新 fork
    let childId = await resolveRememberedCandidate(ctx, rootSessionId)

    if (childId === null) {
        const found = await findTutorSession(rootSessionId).catch(() => null)
        const existing = found?.sessionId ?? null
        if (existing !== null && existing !== '' && await tryUnarchive(ctx, existing)) {
            childId = existing
            rememberSideChatThread(rootSessionId, childId)
            // 已存在的答疑会话若尚未在线/尚未登记，补一次登记（幂等：已有 tutoredFrom 不会重复写事件）
            await markTutorSession(childId, rootSessionId).catch((error: unknown) => {
                console.warn('[DVS] 复用答疑会话时补登记归属标记失败：', error)
            })
        }
    }

    if (childId === null) childId = await forkNewTutorSession(ctx, remote, rootSessionId, rootSessionId)

    // 等子会话进入客户端目录后再 openResourceIn（官方 SidechatControl.open 顺序一致）
    await waitUntilListed(ctx, childId, 5000)
    openSidechatResourceInRight(ctx, right, rootSessionId, childId)

    if (quoteText !== undefined && quoteText.trim() !== '') {
        const ok = await appendQuoteToSideChat(ctx, childId, quoteText, 4000)
        if (!ok) throw new Error(tutorErrorEnglish() ? 'The quote could not be written into the side chat input. The tab is open — paste the selected text manually.' : '引文没能写进右侧答疑输入框，答疑页签已打开，请手动粘贴选中的文字')
    }

    return childId
}
