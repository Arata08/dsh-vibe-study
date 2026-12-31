// 前端语言状态：后端 /learning/api/settings 是持久化配置事实源，这里只维护本地订阅与渲染触发

import {useEffect, useSyncExternalStore} from 'react'
import type {TranslateNS} from '@deepseek-ai/dsh-client-ui-slots'
import {DVS_SERVER_ROUTE_PREFIX} from '../shared/constants.ts'
import type {DvsLanguagePreference, DvsResolvedLanguage} from '../shared/language.ts'
import {NS, en, zh, type VibeLearningKey} from './locales.ts'

export interface SettingsDto {
    readonly language: DvsLanguagePreference
    readonly effective: DvsResolvedLanguage
    readonly aiLanguage: DvsResolvedLanguage
}

interface LangState {
    readonly preference: DvsLanguagePreference
    readonly effective: DvsResolvedLanguage
    readonly revision: number
}

let state: LangState = {preference: 'auto', effective: 'zh', revision: 0}
const listeners = new Set<() => void>()

function publish(nextPreference: DvsLanguagePreference, nextEffective: DvsResolvedLanguage): void {
    if (state.preference === nextPreference && state.effective === nextEffective) return
    state = {preference: nextPreference, effective: nextEffective, revision: state.revision + 1}
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

function snapshot(): LangState {
    return state
}

// 从宿主 locale 推导当前界面语言（zh* 视为中文，其余按英文）
export function uiLocaleTag(): 'zh' | 'en' {
    if (typeof document !== 'undefined') {
        const lang = document.documentElement.lang.toLowerCase()
        if (lang.startsWith('zh')) return 'zh'
        if (lang.startsWith('en')) return 'en'
    }
    if (typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language.toLowerCase().startsWith('zh')) return 'zh'
    return 'en'
}

export function getEffectiveLanguage(): DvsResolvedLanguage {
    return state.preference === 'auto' ? uiLocaleTag() : state.effective
}

export function getLanguagePreference(): DvsLanguagePreference {
    return state.preference
}

function applyFromDto(dto: SettingsDto): void {
    publish(dto.language, dto.effective)
}

export async function loadSettings(): Promise<void> {
    try {
        const response = await fetch(`${DVS_SERVER_ROUTE_PREFIX}/api/settings?ui=${uiLocaleTag()}`, {headers: {'X-DVS': '1'}})
        if (!response.ok) return
        applyFromDto(await response.json() as SettingsDto)
    } catch {
        // 后端未就绪时保持当前语言，SSE 重连后会再拉
    }
}

export async function saveLanguagePreference(preference: DvsLanguagePreference): Promise<{readonly ok: boolean; readonly error?: string}> {
    try {
        const response = await fetch(`${DVS_SERVER_ROUTE_PREFIX}/api/settings`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'X-DVS': '1', 'X-DVS-UI': uiLocaleTag()},
            body: JSON.stringify({language: preference}),
        })
        const body = await response.json() as {readonly ok?: boolean; readonly language?: DvsLanguagePreference; readonly error?: string}
        if (!response.ok || body.ok !== true) return {ok: false, error: body.error ?? `HTTP ${response.status}`}
        applyFromDto({language: body.language ?? preference, effective: preference === 'auto' ? uiLocaleTag() : preference, aiLanguage: preference === 'en' ? 'en' : 'zh'})
        // auto 模式下 effective 仍以后端/当前界面计算结果为准，立即重新拉一次保证一致
        await loadSettings()
        return {ok: true}
    } catch (error: unknown) {
        return {ok: false, error: error instanceof Error ? error.message : String(error)}
    }
}

// 订阅 settings 频道的 SSE 通知：其他窗口改了语言时这里也会收到
export function startSettingsStream(): () => void {
    void loadSettings()

    // 宿主切换界面语言时会改写 <html lang>：auto 模式下插件界面随之立即切换
    let observer: MutationObserver | undefined
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement !== null) {
        observer = new MutationObserver(() => {
            for (const listener of listeners) listener()
            if (state.preference === 'auto') void loadSettings()
        })
        observer.observe(document.documentElement, {attributes: true, attributeFilter: ['lang']})
    }

    const source = new EventSource(`${DVS_SERVER_ROUTE_PREFIX}/api/changes`)
    source.onmessage = event => {
        try {
            const payload = JSON.parse(event.data as string) as {readonly channel?: string}
            if (payload.channel === 'settings' || payload.channel === 'reset') void loadSettings()
        } catch {
            // 忽略格式异常的心跳/事件
        }
    }
    return () => {
        observer?.disconnect()
        source.close()
    }
}

export function usePluginLanguage(): DvsResolvedLanguage {
    const lang = useSyncExternalStore(subscribe, () => {
        // 返回稳定快照对象之外的简单值：UI 语言变化时也算一次快照差异
        return `${state.revision}:${state.effective}:${state.preference}:${uiLocaleTag()}`
    })
    // lang 字符串变化必然引起组件重渲染；这里直接返回实时计算的有效语言
    void lang
    return state.preference === 'auto' ? uiLocaleTag() : state.effective
}

export function useLanguagePreference(): {readonly preference: DvsLanguagePreference; readonly effective: DvsResolvedLanguage} {
    usePluginLanguage()
    return {preference: state.preference, effective: state.preference === 'auto' ? uiLocaleTag() : state.effective}
}

const interpolate = (template: string, params?: Record<string, unknown>): string => {
    if (params === undefined) return template
    return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (match, key: string) => {
        const value = params[key]
        return value === undefined || value === null ? match : String(value)
    })
}

const DICTS: Record<DvsResolvedLanguage, Record<VibeLearningKey, string>> = {zh, en}

// 组件入口统一替换 t：UI 语言用 usePluginLanguage 的结果，字典直接从本地双语包取
// 相比改 ctx.locale 的全局语言，这样只影响 Vibe Study 自身界面，不会强行改用户整个 DSH 的语言
export function makeTranslate(language: DvsResolvedLanguage): TranslateNS<typeof NS> {
    const dict = DICTS[language]
    return ((key: string, params?: Record<string, unknown>) => {
        const value = dict[key as VibeLearningKey] ?? en[key as VibeLearningKey] ?? zh[key as VibeLearningKey] ?? key
        return interpolate(value, params)
    }) as TranslateNS<typeof NS>
}

// 直接给任意组件 props 上的 t 做替换的小工具
export function useTranslate(fallback?: TranslateNS<typeof NS>): TranslateNS<typeof NS> {
    const language = usePluginLanguage()
    void fallback
    return makeTranslate(language)
}
