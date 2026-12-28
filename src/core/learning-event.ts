// 氛围学习会话记录的唯一入口：记录的构造、追加与解析只允许发生在本文件，其他地方不直接触碰会话日志

import {z} from 'zod'
import {type Session, type SessionEvent} from '@deepseek-ai/dsh-session'

// 0.3.0 把插件记录搬进了 dsh-session-store，0.2.x 还留在 dsh-session 里
// 两处都试，取宿主自带的那一份：必须用宿主自己的会话实现，混用别的副本写不进宿主日志
type PluginRecordApi = {
    appendPluginRecord: (session: Session, type: string, data: unknown) => unknown
    pluginRecordOf: (event: SessionEvent) => {readonly type: string, readonly data: unknown} | undefined
}

// 模块载入时就把两代包探一遍：写记录是同步动作，不能等到第一次用时才决定用哪一份
const records: PluginRecordApi = await import('@deepseek-ai/dsh-session-store')
    .then(module => module as unknown as PluginRecordApi)
    .catch(() => import('@deepseek-ai/dsh-session').then(module => module as unknown as PluginRecordApi))

// 采用 DSH 的插件记录（带 ignorable 标记的 `plugin:` 命名空间事件）：不认识它的构建会保留并跳过，卸载本插件也不会让会话无法加载
const ENTER = 'plugin:dsh-vibe-study/enter'
const CHANGE_OUTLINE = 'plugin:dsh-vibe-study/change-outline'
const DELEGATE = 'plugin:dsh-vibe-study/delegate'
const TUTOR = 'plugin:dsh-vibe-study/tutor'

declare module '@deepseek-ai/dsh-session/types' {
    interface PluginRecordMap {
        /** 本会话进入氛围学习 */
        'plugin:dsh-vibe-study/enter': Record<string, never>
        /** 本会话激活纲目的切换，null 表示明确没有激活纲目 */
        'plugin:dsh-vibe-study/change-outline': {readonly outlineId: string | null}
        /** 本会话是某个学习会话派出的子代理，只负责创作工件 */
        'plugin:dsh-vibe-study/delegate': {readonly rootSessionId: string}
        /** 本会话是从某个学习会话分出来的只读答疑子会话 */
        'plugin:dsh-vibe-study/tutor': {readonly rootSessionId: string}
    }
}

// 已存记录的载荷可能来自旧构建，使用前一律校验
const changeOutlineSchema = z.object({outlineId: z.string().min(1).nullable()})
const delegateSchema = z.object({rootSessionId: z.string().min(1)})
const tutorSchema = z.object({rootSessionId: z.string().min(1)})

// ---入---

// 记录当前会话进入氛围学习
export function recordLearningEnteredToSession(session: Session): void {
    records.appendPluginRecord(session, ENTER, {})
}

// 事件是否为氛围学习进入记录
export function isLearningEntered(event: SessionEvent): boolean {
    return records.pluginRecordOf(event)?.type === ENTER
}

// ---纲---

// 记录当前会话激活纲目的切换
export function recordLearningOutlineChangeToSession(session: Session, outlineId: string | null): void {
    records.appendPluginRecord(session, CHANGE_OUTLINE, {outlineId})
}

// 从事件中解析当前会话激活纲目；undefined 表示非我记录或载荷无效
export function parseLearningChangeOutline(event: SessionEvent): string | null | undefined {
    const record = records.pluginRecordOf(event)
    if (record?.type !== CHANGE_OUTLINE) return undefined

    const parsed = changeOutlineSchema.safeParse(record.data)
    return parsed.success ? parsed.data.outlineId : undefined
}

// ---子代理---

// 记录当前会话是学习会话派出的子代理
export function recordLearningDelegateToSession(session: Session, rootSessionId: string): void {
    records.appendPluginRecord(session, DELEGATE, {rootSessionId})
}

// 从事件中解析子代理所属的学习根会话；undefined 表示非我记录或载荷无效
export function parseLearningDelegate(event: SessionEvent): string | undefined {
    const record = records.pluginRecordOf(event)
    if (record?.type !== DELEGATE) return undefined

    const parsed = delegateSchema.safeParse(record.data)
    return parsed.success ? parsed.data.rootSessionId : undefined
}

// ---答疑子会话---

// 记录当前会话是从学习会话分出来的只读答疑子会话
export function recordLearningTutorToSession(session: Session, rootSessionId: string): void {
    records.appendPluginRecord(session, TUTOR, {rootSessionId})
}

// 从事件中解析答疑子会话所属的学习根会话；undefined 表示非我记录或载荷无效
export function parseLearningTutor(event: SessionEvent): string | undefined {
    const record = records.pluginRecordOf(event)
    if (record?.type !== TUTOR) return undefined

    const parsed = tutorSchema.safeParse(record.data)
    return parsed.success ? parsed.data.rootSessionId : undefined
}

// ---旧版 better-sidebar 的 side chat 线程（兼容保留）---

// 旧版 better-sidebar 自建 subagent 线程时会写一条 subagent/descriptor（provider 为 'sidechat'），
// 留作存量旧会话的只读识别。新版官方 @deepseek-ai/dsh-client-ui-sidechat 的侧边会话是 origin: 'side'
// 的普通会话，不写该事件，统一由 markTutorSession 写入的 tutoredFrom 识别。
export function isSidechatThread(session: Session): boolean {
    for (const event of session.snapshotEvents() as readonly {type?: unknown; data?: unknown}[]) {
        if (event.type !== 'subagent/descriptor') continue
        const data = event.data as {provider?: unknown} | undefined
        if (data?.provider === 'sidechat') return true
    }

    return false
}
