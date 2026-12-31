// 会话头部工具区的浮动笔记卡片：只管折叠与取快照，界面本体在 NotesPanel

import {useState} from 'react'
import clsx from 'clsx'
import {IconChevronDownOutlineMedium} from '@deepseek-ai/dsh-client-ui-primitives'
import type {NotesCardProps} from './contract.ts'
import {NotesPanel} from './NotesPanel.tsx'
import css from './NotesCard.module.css'
import {useTranslate} from './i18n.ts'

// TIPS：常驻展现。渲染可折叠的笔记卡片
export function NotesCard({useNotes, useLearning, card, t: fallbackT}: NotesCardProps) {
  const t = useTranslate(fallbackT)
  const notesDomain = useNotes(source => source.notes)
  // 「归属」下拉的候选项：学习域还没拉到时就只剩「不归属任何大纲」
  const outlines = useLearning(source => source.learning).data?.outlines ?? []
  const [expanded, setExpanded] = useState(false)

  return (
      <div className={css.card} data-expanded={expanded || undefined}>
        <button type="button" className={css.header} aria-expanded={expanded} onClick={() => { setExpanded(v => !v) }}>
          <span className={css.title}>{t('card.notes.title')}</span>
          <IconChevronDownOutlineMedium className={clsx(css.chevron, expanded && css.chevronOpen)} />
        </button>

        {/* NotesPanel 始终挂载：折叠卡片只隐藏笔记列表，正在编辑/查看的浮窗不跟着消失，草稿也不会丢 */}
        <NotesPanel domain={notesDomain} card={card} outlines={outlines} t={t} listVisible={expanded}/>
      </div>
  )
}
