export type DvsLanguagePreference = 'auto' | 'zh' | 'en'
export type DvsResolvedLanguage = 'zh' | 'en'

export const DVS_LANGUAGE_OPTIONS: readonly {readonly value: DvsLanguagePreference; readonly zhLabel: string; readonly enLabel: string}[] = [
    {value: 'auto', zhLabel: '跟随系统 / DSH 界面语言', enLabel: 'Auto (follow DSH UI / system)'},
    {value: 'zh', zhLabel: '简体中文', enLabel: 'Simplified Chinese'},
    {value: 'en', zhLabel: 'English', enLabel: 'English'},
]

export function normalizeLanguagePreference(value: unknown): DvsLanguagePreference {
    if (value === 'zh' || value === 'en') return value
    return 'auto'
}

export function isDvsLanguagePreference(value: unknown): value is DvsLanguagePreference {
    return value === 'auto' || value === 'zh' || value === 'en'
}
