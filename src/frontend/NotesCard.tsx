// 会话头部工具区的浮动笔记卡片：只管折叠与取快照，界面本体在 NotesPanel

import {useState} from 'react'
import clsx from 'clsx'
import {IconChevronDownOutlineMedium} from '@deepseek-ai/dsh-client-ui-primitives'
import type {NotesCardProps} from './contract.ts'
import {NotesPanel} from './NotesPanel.tsx'
import css from './NotesCard.module.css'

// TIPS：常驻展现。渲染可折叠的笔记卡片
export function NotesCard({useNotes, card, t}: NotesCardProps) {
  const notesDomain = useNotes(source => source.notes)
  const [expanded, setExpanded] = useState(false)

  return (
      <div className={css.card} data-expanded={expanded || undefined}>
        <button type="button" className={css.header} aria-expanded={expanded} onClick={() => { setExpanded(v => !v) }}>
          <span className={css.title}>{t('card.notes.title')}</span>
          <IconChevronDownOutlineMedium className={clsx(css.chevron, expanded && css.chevronOpen)} />
        </button>

        {expanded && <NotesPanel domain={notesDomain} card={card} t={t}/>}
      </div>
  )
}
