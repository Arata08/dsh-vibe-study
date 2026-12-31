// 课件学习时的笔记悬浮窗：不再占课件下方/右侧的布局流，右侧栏打开子会话时也能浮在课件区域上方继续记录，
// 可拖动、可拉伸、可收起；收起只隐藏笔记列表，NotesPanel 仍保持挂载（编辑器/阅读浮窗由它自己 portal 到 body）
import {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {centerColumnRight} from './fullscreen-layout.ts'
import {NotesPanel, type NotesPanelProps} from './NotesPanel.tsx'
import css from './NotesFloatingWindow.module.css'
import {useTranslate} from './i18n.ts'

type Props = Pick<NotesPanelProps, 'domain' | 'card' | 'outlines' | 't'> & {
    readonly open: boolean
    readonly onClose: () => void
}

interface NotesFloatBox {
    x: number
    y: number
    width: number
    height: number
}

const WINDOW_MIN_WIDTH = 300
const WINDOW_MIN_HEIGHT = 240
const WINDOW_MARGIN = 16

// 同一时刻只保留一个笔记列表悬浮窗：聊天流里旧课件的 present_artifact 视图可能仍挂载着，
// 不互斥的话，新课再点「笔记」会出现两个叠在一起的笔记窗口。旧窗口被收起只隐藏列表，其编辑浮窗仍保留。
const activeWindows = new Map<symbol, () => void>()
function claimActiveWindow(id: symbol, close: () => void): void {
    for (const [otherId, closeOther] of activeWindows) if (otherId !== id) closeOther()
    activeWindows.set(id, close)
}
function releaseActiveWindow(id: symbol): void {
    activeWindows.delete(id)
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), Math.max(min, max))
}

function defaultBox(): NotesFloatBox {
    if (typeof window === 'undefined') return {x: 40, y: 92, width: 360, height: 560}
    const viewWidth = window.innerWidth
    const viewHeight = window.innerHeight
    // 只占用右侧栏之外的课件区域，默认靠右不挡课件主体；右侧栏打开/变宽时 fitToViewport 会自动左移进来
    const availableRight = Math.max(WINDOW_MIN_WIDTH + WINDOW_MARGIN * 2, viewWidth - centerColumnRight())
    const width = clamp(viewWidth * 0.28, WINDOW_MIN_WIDTH, 380)
    const maxWidth = Math.max(WINDOW_MIN_WIDTH, availableRight - WINDOW_MARGIN * 2)
    const finalWidth = Math.min(width, maxWidth)
    const top = Math.min(Math.max(76, Math.round(viewHeight * 0.12)), Math.max(WINDOW_MARGIN, viewHeight - WINDOW_MIN_HEIGHT - WINDOW_MARGIN))
    const height = Math.max(WINDOW_MIN_HEIGHT, Math.min(640, viewHeight - top - WINDOW_MARGIN))
    const x = Math.max(WINDOW_MARGIN, availableRight - finalWidth - WINDOW_MARGIN)
    return {x: Math.round(x), y: Math.round(top), width: Math.round(finalWidth), height: Math.round(height)}
}

export function NotesFloatingWindow({open, onClose, domain, card, outlines, t}: Props) {
  t = useTranslate(t)
    const [box, setBox] = useState<NotesFloatBox>(() => defaultBox())
    const instanceId = useRef<symbol>(Symbol('notes-window'))
    const onCloseRef = useRef(onClose)
    onCloseRef.current = onClose

    useEffect(() => {
        if (!open) return
        const id = instanceId.current
        claimActiveWindow(id, () => { onCloseRef.current() })
        return () => { releaseActiveWindow(id) }
    }, [open])

    // 窗口缩放、右侧栏开合、拖拽右侧栏分隔条时重新约束位置与尺寸：始终留在右侧栏左侧的可用区域内
    useEffect(() => {
        if (!open || typeof window === 'undefined') return

        const fitToViewport = (): void => {
            const viewWidth = window.innerWidth
            const viewHeight = window.innerHeight
            const availableRight = Math.max(WINDOW_MIN_WIDTH + WINDOW_MARGIN * 2, viewWidth - centerColumnRight())
            setBox(current => {
                const maxWidth = Math.max(WINDOW_MIN_WIDTH, availableRight - WINDOW_MARGIN * 2)
                const width = Math.min(current.width, maxWidth)
                const maxX = Math.max(WINDOW_MARGIN, availableRight - width - WINDOW_MARGIN)
                const x = clamp(current.x, WINDOW_MARGIN, maxX)
                const maxY = Math.max(WINDOW_MARGIN, viewHeight - WINDOW_MIN_HEIGHT - WINDOW_MARGIN)
                const y = clamp(current.y, WINDOW_MARGIN, maxY)
                const maxHeight = Math.max(WINDOW_MIN_HEIGHT, viewHeight - y - WINDOW_MARGIN)
                const height = Math.min(current.height, maxHeight)
                return x === current.x && y === current.y && width === current.width && height === current.height ? current : {...current, x, y, width, height}
            })
        }

        fitToViewport()
        const observer = new ResizeObserver(fitToViewport)
        observer.observe(document.body)
        window.addEventListener('resize', fitToViewport)
        // 宿主侧栏开合不一定触发 window resize，用低频轮询兜住
        const timer = window.setInterval(fitToViewport, 800)
        return () => {
            observer.disconnect()
            window.removeEventListener('resize', fitToViewport)
            window.clearInterval(timer)
        }
    }, [open])

    const startDrag = (event: React.PointerEvent<HTMLElement>): void => {
        if ((event.target as HTMLElement).closest('button') !== null) return
        const startX = event.clientX
        const startY = event.clientY
        const origin = {x: box.x, y: box.y}
        const target = event.currentTarget as HTMLElement
        target.setPointerCapture(event.pointerId)

        const move = (moveEvent: PointerEvent): void => {
            setBox(current => ({
                ...current,
                // 拖动也不越过右侧栏左沿，保证侧边会话始终可见、不被笔记窗盖住
                x: clamp(origin.x + moveEvent.clientX - startX, WINDOW_MARGIN, Math.max(WINDOW_MARGIN, window.innerWidth - centerColumnRight() - current.width - WINDOW_MARGIN)),
                y: clamp(origin.y + moveEvent.clientY - startY, WINDOW_MARGIN, window.innerHeight - 48),
            }))
        }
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
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const origin = {width: box.width, height: box.height}
        const target = event.currentTarget as HTMLElement
        target.setPointerCapture(event.pointerId)

        const move = (moveEvent: PointerEvent): void => {
            setBox(current => {
                const maxWidth = Math.max(WINDOW_MIN_WIDTH, window.innerWidth - current.x - WINDOW_MARGIN)
                const maxHeight = Math.max(WINDOW_MIN_HEIGHT, window.innerHeight - current.y - WINDOW_MARGIN)
                return {
                    ...current,
                    width: clamp(origin.width + moveEvent.clientX - startX, WINDOW_MIN_WIDTH, maxWidth),
                    height: clamp(origin.height + moveEvent.clientY - startY, WINDOW_MIN_HEIGHT, maxHeight),
                }
            })
        }
        const stop = (): void => {
            target.removeEventListener('pointermove', move)
            target.removeEventListener('pointerup', stop)
            target.removeEventListener('pointercancel', stop)
        }
        target.addEventListener('pointermove', move)
        target.addEventListener('pointerup', stop)
        target.addEventListener('pointercancel', stop)
    }

    if (typeof document === 'undefined') return null
    const title = t('card.notes.title')

    return createPortal(
        <div className={css.window} hidden={!open} style={{left: box.x, top: box.y, width: box.width, height: box.height}} role="dialog" aria-label={title} data-notes-float>
            <div className={css.header} onPointerDown={startDrag}>
                <span className={css.title}>{title}</span>
                <button type="button" className={css.closeButton} onClick={onClose}>{t('present.notesClose')}</button>
            </div>
            <div className={css.body}>
                {/* 始终挂载 NotesPanel；open=false 只让列表不显示，编辑/阅读浮窗由 NotesPanel 自己 portal 到 body，不会被收起 */}
                <NotesPanel domain={domain} card={card} outlines={outlines} t={t} listVisible={open}/>
            </div>
            <div className={css.resizeGrip} onPointerDown={startResize} title={t('notes.resize')}/>
        </div>,
        document.body,
    )
}
