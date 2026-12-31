// 插件详情页「设置」标签中的 Vibe Study 语言选择卡片

import clsx from 'clsx'
import {useState} from 'react'
import type {PluginDetailProps} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {DvsLanguagePreference} from '../shared/language.ts'
import {saveLanguagePreference, useLanguagePreference, useTranslate} from './i18n.ts'
import css from './PluginSettingsCard.module.css'

export function VibeStudySettingsCard({subject}: {readonly subject: PluginDetailProps['subject']}) {
    const t = useTranslate()
    const {preference} = useLanguagePreference()
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [isError, setIsError] = useState(false)

    const applies = subject.kind === 'bundle' || subject.kind === 'row'
        ? subject.pkg.name === 'dsh-vibe-study' || (subject.kind === 'row' && subject.row.moduleName === 'dsh-vibe-study')
        : subject.id === 'dsh-vibe-study'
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
        <section className={css.card} data-vibe-study-settings aria-busy={saving}>
            <h3 className={css.title}>{t('settings.language.title')}</h3>
            <p className={css.hint}>{t('settings.language.description')}</p>
            <div className={css.row}>
                <select
                    aria-label={t('settings.language.title')}
                    className={css.select}
                    value={preference}
                    disabled={saving}
                    onChange={event => { void onChange(event.target.value as DvsLanguagePreference) }}
                >
                    <option value="auto">{t('settings.language.auto')}</option>
                    <option value="zh">{t('settings.language.zh')}</option>
                    <option value="en">{t('settings.language.en')}</option>
                </select>
                {message !== null && (
                    <span className={clsx(css.message, isError && css.messageError)}>{message}</span>
                )}
            </div>
        </section>
    )
}
