// 会话头部工具区的浮动笔记卡片，可展开管理全局笔记文件夹与笔记，所有写操作后都会重新拉取状态

import {useState} from 'react'
import clsx from 'clsx'
import {Button, IconChevronDownOutlineMedium, MarkdownText, Modal} from '@deepseek-ai/dsh-client-ui-primitives'
import type {NotesCardProps} from './contract.ts'
import type {Note, NoteAccess} from '../shared/model.ts'
import css from './NotesCard.module.css'

// 笔记权限选项顺序，private 放最后
const ACCESS_TIERS: readonly {value: NoteAccess; key: 'notes.access.readwrite' | 'notes.access.readable' | 'notes.access.private'}[] = [{value: 'readwrite', key: 'notes.access.readwrite'}, {value: 'readable', key: 'notes.access.readable'}, {value: 'private', key: 'notes.access.private'}]

// Markdown 原语要求调用方提供界面文案
const MARKDOWN_LABELS = {code: {copyLabel: '复制', copiedLabel: '已复制'}, footnotes: '脚注'}

// 编辑窗口的位置与大小：宿主的 Modal 卡片尺寸与位置都写死，撑不开也拖不动，
// 故编辑与查看都用 headless 自绘一个可拖动、可拉伸的浮窗
interface WindowBox {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

const WINDOW_MIN_WIDTH = 520
const WINDOW_MIN_HEIGHT = 360
const WINDOW_MARGIN = 24

// 取一个居中、占视口大半的初始位置；最大化时则铺满留边
function defaultWindow(maximized: boolean, current: WindowBox | null): WindowBox {
  if (maximized) return {x: 0, y: 0, width: 0, height: 0, maximized: true}

  const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth
  const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight
  const width = current?.width ?? Math.max(WINDOW_MIN_WIDTH, Math.min(1080, Math.round(viewportWidth * 0.78)))
  const height = current?.height ?? Math.max(WINDOW_MIN_HEIGHT, Math.min(820, Math.round(viewportHeight * 0.74)))

  return {x: Math.round((viewportWidth - width) / 2), y: Math.round((viewportHeight - height) / 2), width, height, maximized: false}
}

// 编辑器草稿，noteId 为 null 时表示新建笔记
interface EditorDraft {
  noteId: string | null
  folderId: string
  title: string
  markdown: string
  tags: string
  access: NoteAccess
}

// 桌面版不提供 window.prompt 与 window.confirm：它们要么抛错，要么毫无反应
// 故输入与确认都用自己的 Modal，不用原生弹窗
interface FolderDialog {
  mode: 'add' | 'rename'
  folderId: string
  name: string
}

interface ConfirmDialog {
  text: string
  run: () => void
}

// TIPS：常驻展现。渲染可折叠的笔记卡片
export function NotesCard({useNotes, card, t}: NotesCardProps) {
  const notesDomain = useNotes(s => s.notes)
  const notes = notesDomain.notes
  const [expanded, setExpanded] = useState(false)
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [folderDialog, setFolderDialog] = useState<FolderDialog | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialog | null>(null)
  const [viewer, setViewer] = useState<Note | null>(null)
  const [box, setBox] = useState<WindowBox>(() => defaultWindow(false, null))
  const [editing, setEditing] = useState(false)
  const [reading, setReading] = useState(false)

  // 拖动与拉伸共用一条指针链路：按下时记住起点，移动时按方向算新位置
  // 拖动只在按住标题栏空白处时才启动；按在按钮上不拖，否则按钮的点击会被指针捕获吞掉
  const startDrag = (event: React.PointerEvent<HTMLElement>): void => {
    if (box.maximized) return
    if ((event.target as HTMLElement).closest('button, input, select, textarea, a') !== null) return
    const startX = event.clientX
    const startY = event.clientY
    const origin = {x: box.x, y: box.y}

    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)

    const move = (moveEvent: PointerEvent): void => setBox(current => ({...current, x: origin.x + moveEvent.clientX - startX, y: origin.y + moveEvent.clientY - startY}))
    const stop = (): void => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', stop)
      target.removeEventListener('pointercancel', stop)
    }

    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', stop)
    target.addEventListener('pointercancel', stop)
  }

  const startResize = (event: React.PointerEvent<HTMLElement>): void => {
    if (box.maximized) return
    event.stopPropagation()
    const startX = event.clientX
    const startY = event.clientY
    const origin = {width: box.width, height: box.height}
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)

    const move = (moveEvent: PointerEvent): void => setBox(current => ({...current, width: Math.max(WINDOW_MIN_WIDTH, origin.width + moveEvent.clientX - startX), height: Math.max(WINDOW_MIN_HEIGHT, origin.height + moveEvent.clientY - startY)}))
    const stop = (): void => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', stop)
      target.removeEventListener('pointercancel', stop)
    }

    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', stop)
    target.addEventListener('pointercancel', stop)
  }

  const folders = notes?.folders ?? []
  const notesByFolder = (folderId: string): readonly Note[] => (notes?.notes ?? []).filter(note => note.folderId === folderId)

  // 没有笔记夹时也要能开工：当场建一个默认夹，再直接打开新建笔记
  // addFolder 不回传新夹，建完从重新拉取的状态里挑
  const openNew = async (): Promise<void> => {
    setError(false)

    if (folders.length === 0) {
      try {
        await card.notes.addFolder(t('notes.folderDefault'))
        setEditor({noteId: null, folderId: '', title: '', markdown: '', tags: '', access: 'readwrite'})
      } catch {
        setError(true)
      }

      return
    }

    setEditor({noteId: null, folderId: folders[0].id, title: '', markdown: '', tags: '', access: 'readwrite'})
  }

  const openEdit = (note: Note): void => {
    setError(false)
    setEditor({noteId: note.id, folderId: note.folderId, title: note.title, markdown: note.markdown, tags: note.tags.join(', '), access: note.access})
  }

  const addFolder = (): void => setFolderDialog({mode: 'add', folderId: '', name: ''})

  const renameFolder = (folderId: string, current: string): void => setFolderDialog({mode: 'rename', folderId, name: current})

  // 笔记夹弹窗落定：新增或改名，名字为空则什么都不做
  const commitFolderDialog = async (): Promise<void> => {
    if (folderDialog === null) return

    const name = folderDialog.name.trim()

    if (name === '') return

    setFolderDialog(null)

    try {
      if (folderDialog.mode === 'add') await card.notes.addFolder(name)
      else await card.notes.renameFolder(folderDialog.folderId, name)
    } catch {
      setError(true)
    }
  }

  const deleteFolder = (folderId: string): void => setConfirmDialog({text: t('card.notes.delete'), run: () => { void card.notes.deleteFolder(folderId).catch(() => { setError(true) }) }})

  const deleteNote = (noteId: string): void => setConfirmDialog({text: t('notes.deleteNote.title'), run: () => { void card.notes.deleteNote(noteId).catch(() => { setError(true) }) }})

  const save = async (): Promise<void> => {
    if (editor === null) return

    setBusy(true)
    setError(false)

    try {
      const tags = editor.tags.split(',').map(part => part.trim()).filter(part => part !== '')
      // 夹是刚建好、状态还没刷回来时，folderId 可能是空的，落到当前第一个夹
      const folderId = editor.folderId !== '' ? editor.folderId : folders[0]?.id ?? ''

      if (editor.noteId === null) await card.notes.addNote({folderId, title: editor.title, markdown: editor.markdown, tags, access: editor.access})
      else await card.notes.updateNote(editor.noteId, {folderId, title: editor.title, markdown: editor.markdown, tags, access: editor.access})

      setEditor(null)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
      <div className={css.card}>
        <button type="button" className={css.header} aria-expanded={expanded} onClick={() => { setExpanded(v => !v) }}>
          <span className={css.title}>{t('card.notes.title')}</span>
          <IconChevronDownOutlineMedium className={clsx(css.chevron, expanded && css.chevronOpen)} />
        </button>

        {expanded && (
            <div className={css.body}>
              {notesDomain.phase === 'error' ? <div className={css.empty}>{t('state.error')}</div> : notes === null ? <div className={css.empty}>{t('state.loading')}</div> : (
                  <>
                    <div className={css.toolbar}>
                      <Button size="sm" variant="outline" onClick={addFolder}>{t('card.notes.addFolder')}</Button>
                      <Button size="sm" variant="primary" onClick={() => { void openNew() }}>{t('card.notes.addNote')}</Button>
                    </div>

                    {folders.length === 0 ? <div className={css.empty}>{t('card.notes.empty')}</div> : folders.map(folder => (
                        <div key={folder.id} className={css.folder}>
                          <div className={css.folderHeader}>
                            <span className={css.folderName}>{folder.name}</span>
                            <button type="button" className={css.miniButton} onClick={() => { renameFolder(folder.id, folder.name) }}>{t('card.notes.rename')}</button>
                            <button type="button" className={css.miniButton} onClick={() => { deleteFolder(folder.id) }}>{t('card.notes.delete')}</button>
                          </div>

                          {notesByFolder(folder.id).map(note => (
                              <div key={note.id} className={css.note}>
                                <span className={css.noteTitle}>{note.title}</span>
                                <button type="button" className={css.miniButton} onClick={() => { setViewer(note) }}>{t('notes.view')}</button>
                                <button type="button" className={css.miniButton} onClick={() => { openEdit(note) }}>{t('notes.editor.title.edit')}</button>
                                <button type="button" className={css.miniButton} onClick={() => { deleteNote(note.id) }}>{t('card.notes.delete')}</button>
                              </div>
                          ))}
                        </div>
                    ))}
                  </>
              )}
            </div>
        )}

        {editor !== null && (
              <div className={css.floating} style={box.maximized ? undefined : {left: box.x, top: box.y, width: box.width, height: box.height}} data-maximized={box.maximized || undefined} role="dialog" aria-label={editor.noteId === null ? t('notes.editor.title.new') : t('notes.editor.title.edit')}>
                  <div className={css.floatingBar} onPointerDown={startDrag}>
                      <span className={css.floatingTitle}>{editor.noteId === null ? t('notes.editor.title.new') : t('notes.editor.title.edit')}</span>
                      <span className={css.floatingActions}>
                          <button type="button" className={css.floatingButton} onClick={() => { setBox(current => ({...current, maximized: !current.maximized})) }}>{box.maximized ? t('notes.restore') : t('notes.maximize')}</button>
                          <button type="button" className={css.floatingButton} onClick={() => { setEditor(null) }}>{t('notes.cancel')}</button>
                      </span>
                  </div>

                  <div className={css.editor}>
                    <label className={css.field}>
                      <span className={css.fieldLabel}>{t('notes.folderName')}</span>
                      <select className={css.input} value={editor.folderId} onChange={event => { setEditor({...editor, folderId: event.target.value}) }}>
                        {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                      </select>
                    </label>

                    <label className={css.field}>
                      <span className={css.fieldLabel}>{t('notes.note.title')}</span>
                      <input className={css.input} value={editor.title} placeholder={t('notes.note.title.placeholder')} onChange={event => { setEditor({...editor, title: event.target.value}) }} />
                    </label>

                    <label className={clsx(css.field, css.fieldGrow)}>
                      <span className={css.fieldLabel}>{t('notes.note.markdown')}</span>
                      <textarea className={clsx(css.input, css.textarea)} value={editor.markdown} onChange={event => { setEditor({...editor, markdown: event.target.value}) }} />
                    </label>

                    <label className={css.field}>
                      <span className={css.fieldLabel}>{t('notes.note.tags')}</span>
                      <input className={css.input} value={editor.tags} placeholder={t('notes.note.tags.placeholder')} onChange={event => { setEditor({...editor, tags: event.target.value}) }} />
                    </label>

                    <label className={css.field}>
                      <span className={css.fieldLabel}>{t('notes.note.access')}</span>
                      <select className={css.input} value={editor.access} onChange={event => { setEditor({...editor, access: event.target.value as NoteAccess}) }}>
                        {ACCESS_TIERS.map(tier => <option key={tier.value} value={tier.value}>{t(tier.key)}</option>)}
                      </select>
                    </label>

                    {error && <div className={css.error}>{t('notes.error')}</div>}
                  </div>

                  <div className={css.floatingFooter}>
                      <Button variant="outline" disabled={busy} onClick={() => { setEditor(null) }}>{t('notes.cancel')}</Button>
                      <Button variant="primary" disabled={busy} onClick={() => { void save() }}>{t('notes.save')}</Button>
                  </div>

                  <div className={css.resizeGrip} onPointerDown={startResize} title={t('notes.resize')}/>
              </div>
        )}

        {viewer !== null && (
              <div className={css.floating} data-reading="true" style={box.maximized ? undefined : {left: box.x, top: box.y, width: box.width, height: box.height}} data-maximized={box.maximized || undefined} role="dialog" aria-label={viewer.title}>
                  <div className={css.floatingBar} onPointerDown={startDrag}>
                      <span className={css.floatingTitle}>{viewer.title}</span>
                      <span className={css.floatingActions}>
                          <button type="button" className={css.floatingButton} onClick={() => { setBox(current => ({...current, maximized: !current.maximized})) }}>{box.maximized ? t('notes.restore') : t('notes.maximize')}</button>
                          <button type="button" className={css.floatingButton} onClick={() => setViewer(null)}>{t('artifact.previewClose')}</button>
                      </span>
                  </div>

                  <div className={css.reading}>
                      {viewer.tags.length > 0 && <div className={css.readingTags}>{viewer.tags.map(tag => <span key={tag} className={css.readingTag}>{tag}</span>)}</div>}
                      <div className={css.readingBody}>{viewer.markdown.trim() === '' ? t('notes.emptyContent') : <MarkdownText text={viewer.markdown} labels={MARKDOWN_LABELS}/>}</div>
                  </div>

                  <div className={css.floatingFooter}>
                      <Button variant="outline" onClick={() => setViewer(null)}>{t('artifact.previewClose')}</Button>
                      <Button variant="primary" onClick={() => { const note = viewer; setViewer(null); openEdit(note) }}>{t('notes.editor.title.edit')}</Button>
                  </div>

                  <div className={css.resizeGrip} onPointerDown={startResize} title={t('notes.resize')}/>
              </div>
        )}

        <Modal open={folderDialog !== null} onClose={() => { setFolderDialog(null) }} closeLabel={t('notes.cancel')} title={folderDialog?.mode === 'rename' ? t('card.notes.rename') : t('card.notes.addFolder')} footer={<><Button variant="outline" onClick={() => { setFolderDialog(null) }}>{t('notes.cancel')}</Button><Button variant="primary" onClick={() => { void commitFolderDialog() }}>{t('notes.save')}</Button></>}>
          {folderDialog !== null && (
              <div className={css.editor}>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('notes.folderName')}</span>
                  <input className={css.input} autoFocus value={folderDialog.name} placeholder={t('notes.folderName.placeholder')} onChange={event => { setFolderDialog({...folderDialog, name: event.target.value}) }} onKeyDown={event => { if (event.key === 'Enter') void commitFolderDialog() }} />
                </label>
              </div>
          )}
        </Modal>

        <Modal open={confirmDialog !== null} onClose={() => { setConfirmDialog(null) }} closeLabel={t('notes.cancel')} title={t('card.notes.delete')} footer={<><Button variant="outline" onClick={() => { setConfirmDialog(null) }}>{t('notes.cancel')}</Button><Button variant="primary" onClick={() => { const run = confirmDialog?.run; setConfirmDialog(null); run?.() }}>{t('card.notes.delete')}</Button></>}>
          {confirmDialog !== null && <div className={css.editor}><p className={css.fieldLabel}>{confirmDialog.text}</p></div>}
        </Modal>
      </div>
  )
}
