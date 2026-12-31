// 插件详情页「设置」标签中的 Vibe Study 语言选择卡片

import {useState} from 'react'
import type {PluginDetailProps} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {DvsLanguagePreference} from '../shared/language.ts'
import {saveLanguagePreference, useLanguagePreference, useTranslate} from './i18n.ts'

const CARD_STYLE: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: '16px 18px',
    marginBottom: 20,
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: 12,
    background: 'var(--dsw-alias-bg-module-platform)',
    color: 'var(--dsw-alias-label-primary)',
}

const SELECT_STYLE: React.CSSProperties = {
    minWidth: 260,
    maxWidth: 360,
    padding: '7px 10px',
    border: '1px solid var(--dsw-alias-border-l2-darkmode-thin)',
    borderRadius: 8,
    background: 'var(--dsw-specific-input-major)',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 13,
    lineHeight: 20,
}

export function VibeStudySettingsCard({subject}: {readonly subject: PluginDetailProps['subject']}) {
    const t = useTranslate()
    const {preference} = useLanguagePreference()
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [isError, setIsError] = useState(false)

    // 只在 dsh-vibe-study 组合包或对应的行详情页显示
    const applies = subject.kind === 'bundle' ? subject.pkg.name === 'dsh-vibe-study' : subject.kind === 'row' ? subject.pkg.name === 'dsh-vibe-study' || subject.row.moduleName === 'dsh-vibe-study' : subject.id === 'dsh-vibe-study'
    if (!applies) return null

    const onChange = async (next: DvsLanguagePreference): Promise<void> => {
        setSaving(true)
        setMessage(null)
        setIsError(false)
        const result = await saveLanguagePreference(next)
        setSaving(false)
        if (result.ok) {
            setMessage(t('settings.language.saved'))
        } else {
            setIsError(true)
            setMessage(t('settings.language.saveFailed', {message: result.error ?? ''}))
        }
    }

    return (
        <div style={CARD_STYLE} data-vibe-study-settings>
            <div style={{fontSize: 14, fontWeight: 600}}>{t('settings.language.title')}</div>
            <div style={{fontSize: 12, lineHeight: 20, color: 'var(--dsw-alias-label-secondary)'}}>{t('settings.language.description')}</div>
            <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap'}}>
                <select
                    aria-label={t('settings.language.title')}
                    style={SELECT_STYLE}
                    value={preference}
                    disabled={saving}
                    onChange={event => { void onChange(event.target.value as DvsLanguagePreference) }}
                >
                    <option value="auto">{t('settings.language.auto')}</option>
                    <option value="zh">{t('settings.language.zh')}</option>
                    <option value="en">{t('settings.language.en')}</option>
                </select>
                {message !== null && (
                    <span style={{fontSize: 12, color: isError ? 'var(--dsw-alias-state-danger)' : 'var(--dsw-alias-label-secondary)'}}>{message}</span>
                )}
            </div>
        </div>
    )
}
