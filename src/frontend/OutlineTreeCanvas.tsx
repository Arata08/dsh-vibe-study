// 大纲树画布：把大纲画成可平移缩放的卡片树，只呈现传入的布局，不持有业务状态

import {useCallback, useEffect, useRef, useState} from 'react'
import type {PointerEvent as ReactPointerEvent} from 'react'
import clsx from 'clsx'
import type {OutlineCardNode, OutlineTreeLayout} from './outlineTree.ts'
import {CARD_H, CARD_W, MAX_SCALE, MIN_SCALE} from './outlineTree.ts'
import type {OutlineTreeLabels} from './contract.ts'
import css from './OutlineTreeCanvas.module.css'

// 首次适应视图时四周留白
const FIT_PADDING = 28
// 拖动多少像素之后才算平移而不是点选
const DRAG_SLOP = 4
// 小于这个缩放就退化成缩略图：阴影与说明文字只会拖慢重绘
const FAR_SCALE = 0.55

interface View {
  x: number
  y: number
  scale: number
}

export interface OutlineTreeCanvasProps {
  readonly layout: OutlineTreeLayout
  readonly selectedId: string | null
  readonly labels: OutlineTreeLabels
  readonly onSelect: (nodeId: string) => void
  readonly onToggleGroup: (groupId: string) => void
}

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

// 分叉连线：从父卡右边中点水平伸出，再弯向子卡左边中点
// 先水平后竖直，分叉处的两三根线会共一段主干，读起来才像「从这里分开」
function forkPath(x1: number, y1: number, x2: number, y2: number): string {
  const bend = Math.max(14, (x2 - x1) * 0.45)
  if (Math.abs(y2 - y1) < 1) return `M${x1} ${y1} L${x2} ${y2}`
  return `M${x1} ${y1} L${x1 + bend} ${y1} Q${x2} ${y1} ${x2} ${y1 + Math.sign(y2 - y1) * Math.min(Math.abs(y2 - y1), bend)} L${x2} ${y2}`
}

// 把整棵树装进视口：缩放取横纵向的较小者，再居中
function fitView(layout: OutlineTreeLayout, width: number, height: number): View {
  const spanX = Math.max(1, layout.bounds.maxX - layout.bounds.minX)
  const spanY = Math.max(1, layout.bounds.maxY - layout.bounds.minY)
  if (width <= 0 || height <= 0) return {x: 0, y: 0, scale: 1}

  const scale = clampScale(Math.min((width - FIT_PADDING * 2) / spanX, (height - FIT_PADDING * 2) / spanY, 1))
  return {x: (width - spanX * scale) / 2 - layout.bounds.minX * scale, y: (height - spanY * scale) / 2 - layout.bounds.minY * scale, scale}
}

// 卡片图标：统一 14px 的线框 SVG，字形的符号大小不一会显得很粗糙
function CardGlyph({node}: {node: OutlineCardNode}): React.JSX.Element {
  const common = {width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true} as const

  if (node.kind === 'group') {
    return <svg {...common}><path d={node.folded ? 'M6 4l4 4-4 4' : 'M4 6l4 4 4-4'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
  }

  if (node.completed) {
    return <svg {...common}><path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
  }

  if (node.current) {
    return <svg {...common}><path d="M5.5 3.8v8.4l6.5-4.2-6.5-4.2z" fill="currentColor"/></svg>
  }

  return <svg {...common}><circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.6"/></svg>
}

export function OutlineTreeCanvas({layout, selectedId, labels, onSelect, onToggleGroup}: OutlineTreeCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [view, setView] = useState<View>({x: 0, y: 0, scale: 1})
  const [size, setSize] = useState({width: 0, height: 0})
  const [panning, setPanning] = useState(false)
  // 用户动过视图之后就不再自动适应，免得刷新数据把视线弹回去
  const touchedRef = useRef(false)
  const dragRef = useRef<{sx: number; sy: number; ox: number; oy: number; moved: boolean} | null>(null)
  const suppressClickRef = useRef(false)

  // 视口尺寸：容器变化时（面板展开、窗口缩放）重新量一次
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return

    const measure = (): void => setSize({width: host.clientWidth, height: host.clientHeight})
    measure()

    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  // 布局或视口变了就重新装一次，用户手动平移缩放之后不再打扰
  useEffect(() => {
    if (touchedRef.current) return
    if (size.width <= 0 || size.height <= 0) return

    setView(fitView(layout, size.width, size.height))
  }, [layout, size.width, size.height])

  const resetView = useCallback((): void => {
    touchedRef.current = false
    if (size.width > 0 && size.height > 0) setView(fitView(layout, size.width, size.height))
  }, [layout, size.width, size.height])

  // 滚轮缩放以光标为锚点，并阻止父级列表跟着滚
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      touchedRef.current = true

      const rect = host.getBoundingClientRect()
      const mx = event.clientX - rect.left
      const my = event.clientY - rect.top

      setView(current => {
        const next = clampScale(current.scale * (1 - event.deltaY * 0.0015))
        const factor = next / current.scale
        return {x: mx - (mx - current.x) * factor, y: my - (my - current.y) * factor, scale: next}
      })
    }

    host.addEventListener('wheel', onWheel, {passive: false})
    return () => host.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return

    dragRef.current = {sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y, moved: false}
    suppressClickRef.current = false
  }

  // 拖动期间监听挂在 window 上：卡片自己的点击因此不会被指针捕获吞掉
  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      const drag = dragRef.current
      if (drag === null) return

      const dx = event.clientX - drag.sx
      const dy = event.clientY - drag.sy
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) <= DRAG_SLOP) return

      if (!drag.moved) setPanning(true)
      drag.moved = true
      suppressClickRef.current = true
      touchedRef.current = true
      setView(current => ({x: drag.ox + dx, y: drag.oy + dy, scale: current.scale}))
    }

    const onUp = (): void => {
      dragRef.current = null
      setPanning(false)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)

    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [])

  const zoomBy = (factor: number): void => {
    touchedRef.current = true
    setView(current => {
      const next = clampScale(current.scale * factor)
      const f = next / current.scale
      const cx = size.width / 2
      const cy = size.height / 2
      return {x: cx - (cx - current.x) * f, y: cy - (cy - current.y) * f, scale: next}
    })
  }

  const pick = (node: OutlineCardNode): void => {
    // 拖动结束时浏览器仍会补一次 click，那一次不该被当成点选
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }

    if (node.kind === 'group') onToggleGroup(node.id)
    else onSelect(node.id)
  }

  const cardHint = useCallback((node: OutlineCardNode): string => {
    if (node.folded) return labels.expandGroup
    if (node.kind === 'group') return labels.collapseGroup
    if (node.current) return labels.currentHint
    if (node.artifactId !== undefined) return labels.lessonHint
    return labels.lessonPlainHint
  }, [labels])

  const subOf = useCallback((node: OutlineCardNode): string => {
    if (node.folded) return node.foldHoldsCurrent ? labels.foldedHoldsCurrent(node.foldCount) : labels.foldedSub(node.foldCount)
    if (node.kind === 'group') return labels.groupSub
    return node.artifactId === undefined ? labels.noArtifact : labels.hasArtifact
  }, [labels])

  const far = view.scale < FAR_SCALE
  const worldTransform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`

  return (
    <div className={css.host} ref={hostRef} onPointerDown={onPointerDown} data-panning={panning ? '' : undefined}>
      <div className={css.world} style={{transform: worldTransform}}>
        {layout.groups.map(group => <div key={group.key} className={css.group} data-depth={group.depth} style={{transform: `translate(${group.left}px, ${group.top}px)`, width: `${group.width}px`, height: `${group.height}px`}}/>)}

        {/* SVG 尺寸必须覆盖整棵树的包围盒：根元素设成 1x1 时，起点落在视口外的线段在多数浏览器里
            直接不画，overflow:visible 救不回来 */}
        <svg className={css.edges} width={Math.max(1, Math.ceil(layout.bounds.maxX))} height={Math.max(1, Math.ceil(layout.bounds.maxY))}>
          {/* key 必须带上几何：分叉处多条边从同一点出发、可能汇向同一个孩子，
              只用 from>to 会让 React 当成同一个元素而丢掉几条 */}
          {layout.edges.map(edge => <path key={`${edge.axis}:${edge.from}>${edge.to}:${edge.x1},${edge.y1}-${edge.x2},${edge.y2}`} className={clsx(css.edge, edge.onPath && css.edgeOnPath)} d={forkPath(edge.x1, edge.y1, edge.x2, edge.y2)}/>)}
        </svg>

        {layout.cards.map(node => {
          const point = layout.pos.get(node.id)
          if (point === undefined) return null

          const badge = node.folded ? `+${node.foldCount}` : node.current ? labels.currentBadge : node.completed ? labels.completedBadge : null

          return (
            <button
              key={node.id}
              type="button"
              className={clsx(css.card, node.kind === 'group' && css.cardGroup, node.folded && css.cardFold, node.current && css.cardCurrent, node.folded && node.foldHoldsCurrent && css.cardFoldPath, node.completed && css.cardCompleted, node.id === selectedId && css.cardSelected)}
              style={{transform: `translate(${point.x - CARD_W / 2}px, ${point.y - CARD_H / 2}px)`}}
              data-far={far ? '' : undefined}
              title={cardHint(node)}
              onClick={() => pick(node)}
            >
              <span className={css.cardIcon}><CardGlyph node={node}/></span>
              <span className={css.cardMain}>
                <span className={css.cardTitle}>{node.title}</span>
                {!far && <span className={css.cardSub}>{subOf(node)}</span>}
              </span>
              {badge !== null && <span className={css.cardBadge}>{badge}</span>}
            </button>
          )
        })}
      </div>

      <div className={css.tools} onPointerDown={event => event.stopPropagation()}>
        <button type="button" className={css.tool} title={labels.fit} aria-label={labels.fit} onClick={resetView}>⤢</button>
        <button type="button" className={css.tool} title={labels.zoomIn} aria-label={labels.zoomIn} onClick={() => zoomBy(1.2)}>+</button>
        <button type="button" className={css.tool} title={labels.zoomOut} aria-label={labels.zoomOut} onClick={() => zoomBy(1 / 1.2)}>−</button>
        <span className={css.zoomLabel}>{`${Math.round(view.scale * 100)}%`}</span>
      </div>

      {layout.cards.length === 0 && <div className={css.empty}>{labels.emptyTree}</div>}
    </div>
  )
}
