// 大纲树的纯计算层：从 Outline 投影出卡片节点、收起分组子树、算出可分叉的树布局
// 这一层不碰 React 与 DOM，只做「数据 → 节点 → 坐标」，方便单测与复用

import type {Outline, OutlineNode} from '../shared/model.ts'

// ---几何常量---

// 卡片尺寸必须与 CSS 里的 .card 严格一致，否则连线端点会累积偏移
export const CARD_W = 200
export const CARD_H = 56
// 每一层向下的行距；同一层的兄弟（分叉出去的各条分支）左右并排
export const ROW_Y = 96
// 兄弟分支之间的横向间隔
export const SLOT_X = 232
// 分组框相对子树的留白
export const GROUP_PAD = 12
// 缩放上下限
export const MIN_SCALE = 0.3
export const MAX_SCALE = 1.8

// 树上的卡片：分组与课程都画成卡，靠 kind 区分
export interface OutlineCardNode {
  readonly id: string
  readonly parentId: string | undefined
  readonly kind: 'group' | 'lesson'
  readonly title: string
  readonly description: string | undefined
  readonly order: number // 同一父节点下的顺序
  readonly depth: number // 拓扑深度，收起分支后按可见树重算
  readonly row: number // 在可见树里的行号
  readonly current: boolean // 是否为 Workflow 的当前课程
  readonly completed: boolean // 是否已完成
  readonly onPath: boolean // 是否落在「根 → 当前课程」这条在读路径上
  readonly artifactId: string | undefined
  readonly folded: boolean // 分组被收起
  readonly foldCount: number // 被收起的分支里有多少个节点
  readonly foldHoldsCurrent: boolean // 收起的那些节点里有当前正在学的课
}

export interface OutlineGroupBox {
  readonly key: string
  readonly title: string
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  readonly depth: number // 嵌套层级：0 最外层，用来越往里画得越淡
}

export interface OutlineEdge {
  readonly from: string
  readonly to: string
  readonly onPath: boolean
  readonly axis: 'trunk'
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

export interface OutlineTreeLayout {
  readonly cards: readonly OutlineCardNode[]
  readonly byId: ReadonlyMap<string, OutlineCardNode>
  readonly pos: ReadonlyMap<string, {x: number; y: number}>
  readonly edges: readonly OutlineEdge[]
  readonly groups: readonly OutlineGroupBox[]
  readonly bounds: {minX: number; minY: number; maxX: number; maxY: number}
}

// 从根走到指定课程的那条链，用作在读路径
function pathToLesson(nodes: readonly OutlineNode[], lessonId: string | null, trail: readonly string[]): string[] | null {
  if (lessonId === null) return null

  for (const node of nodes) {
    const next = [...trail, node.id]
    if (node.id === lessonId) return next

    const found = pathToLesson(childrenOf(node), lessonId, next)
    if (found !== null) return found
  }

  return null
}

// 分组一定有孩子；课程可选带孩，带的就是从它分出来的后续课时
function childrenOf(node: OutlineNode): readonly OutlineNode[] {
  if (node.kind === 'group') return node.children
  return node.children ?? []
}

// 算每个节点的祖先链，收起分组时要知道谁被遮住了
function ancestorChains(cards: readonly OutlineCardNode[]): Map<string, string[]> {
  const byId = new Map(cards.map(card => [card.id, card]))
  const chains = new Map<string, string[]>()

  const walk = (card: OutlineCardNode, trail: readonly string[]): void => {
    chains.set(card.id, [...trail])
    for (const kid of cards) if (kid.parentId === card.id) walk(kid, [...trail, card.id])
  }

  for (const card of cards) if (card.parentId === undefined || !byId.has(card.parentId)) walk(card, [])
  return chains
}

// 把 Outline 展开成扁平的卡片节点，同时算出在读路径
export function buildOutlineCards(outline: Outline): OutlineCardNode[] {
  const onPath = new Set(pathToLesson(outline.tree, outline.workflow.currentLessonId, []) ?? [])
  const cards: OutlineCardNode[] = []

  const walk = (nodes: readonly OutlineNode[], parentId: string | undefined, depth: number): void => {
    nodes.forEach((node, order) => {
      cards.push({id: node.id, parentId, kind: node.kind, title: node.title, description: node.description, order, depth, row: 0, current: outline.workflow.currentLessonId === node.id, completed: outline.workflow.completedLessonIds.includes(node.id), onPath: onPath.has(node.id), artifactId: node.kind === 'lesson' ? outline.artifactBindings[node.id] : undefined, folded: false, foldCount: 0, foldHoldsCurrent: false})

      walk(childrenOf(node), node.id, depth + 1)
    })
  }

  walk(outline.tree, undefined, 0)
  return cards
}

// 复习计划与临时期次只存 lessonId，界面上却该看到课程名：把全部纲目的课程摊成一张表
// 找不到（课程被删、纲目被删）时由调用方退回 id，至少还能认出来是哪一条
export function lessonTitlesOf(outlines: readonly Outline[]): ReadonlyMap<string, string> {
  const titles = new Map<string, string>()
  for (const outline of outlines) for (const card of buildOutlineCards(outline)) if (card.kind === 'lesson' && !titles.has(card.id)) titles.set(card.id, card.title)
  return titles
}

// 收起分组：把它们的下属分支全收进分组自己，画成一叠
// 借的是 tree-view「一段没有分叉的长链折成一叠」的想法，在大纲里对应的正是「一个展开就吃掉大半屏的分组」
export function collapseGroups(cards: readonly OutlineCardNode[], collapsed: ReadonlySet<string>): OutlineCardNode[] {
  if (collapsed.size === 0) return [...cards]

  const chains = ancestorChains(cards)
  const hidden = (card: OutlineCardNode): boolean => {
    const trail = chains.get(card.id) ?? []
    return collapsed.has(card.id) || trail.some(id => collapsed.has(id))
  }

  const counts = new Map<string, number>()
  const holdsCurrent = new Set<string>()
  for (const card of cards) {
    if (!hidden(card) || collapsed.has(card.id)) continue

    // 归属于链上最外层那个被收起的分组
    const owner = (chains.get(card.id) ?? []).find(id => collapsed.has(id))
    if (owner === undefined) continue
    counts.set(owner, (counts.get(owner) ?? 0) + 1)
    if (card.onPath || card.current) holdsCurrent.add(owner)
  }

  const out: OutlineCardNode[] = []
  for (const card of cards) {
    if (!hidden(card)) {
      out.push(card)
      continue
    }

    // 被收起的分组自己仍要画出来，只是变成一叠
    if (collapsed.has(card.id)) out.push({...card, folded: true, foldCount: counts.get(card.id) ?? 0, foldHoldsCurrent: holdsCurrent.has(card.id)})
  }

  return out
}

// 分叉树的整齐布局：同一层往下走，兄弟分支左右并排、父节点居中于其子节点之上
// 大纲早先是纯线性的一串课时，用逐行缩进就够；现在一节课学完可以从它分叉出多条后续，
// 那就必须换成能表达「并列」的排法，否则两条分支会叠在同一列上分不清
export function layoutOutlineTree(cards: readonly OutlineCardNode[]): OutlineTreeLayout {
  const byId = new Map(cards.map(card => [card.id, card]))
  const children = new Map<string, OutlineCardNode[]>()
  const roots: OutlineCardNode[] = []

  for (const card of cards) {
    if (card.parentId !== undefined && byId.has(card.parentId)) {
      const list = children.get(card.parentId)
      if (list === undefined) children.set(card.parentId, [card])
      else list.push(card)
    } else roots.push(card)
  }

  const compare = (a: OutlineCardNode, b: OutlineCardNode): number => a.order - b.order || a.id.localeCompare(b.id)
  for (const list of children.values()) list.sort(compare)
  roots.sort(compare)

  // 两种关系必须分开画：
  // 顺序（分组里的先后课时）→ 同一列往下排
  // 分叉（从某一课岔出去的支线）→ 同一行左右并排
  // 不区分的话，线性大纲会被铺成并排三张卡，读起来像三条分支
  const pos = new Map<string, {x: number; y: number}>()
  const placed: OutlineCardNode[] = []
  // 主线上的课：父级是分组（或根本没有父级），它岔出的每个孩子都是独立支线，只挂一个也单独占一列
  // 支线内部的课：父级也是课，它的孩子是这条支线自己的下一课，接着往下排
  // 注意不能只看「父级是不是 lesson」：支线第一课的孩子也是 lesson，但那是支线内部，不是新的岔口
  const parentOf = (card: OutlineCardNode): OutlineCardNode | undefined => card.parentId === undefined ? undefined : byId.get(card.parentId)
  const onTrunk = (card: OutlineCardNode): boolean => card.kind === 'lesson' && (parentOf(card)?.kind ?? 'group') === 'group'
  const branchesOf = (card: OutlineCardNode): readonly OutlineCardNode[] => children.get(card.id) ?? []
  // 只有课程节点才会岔出分支；分组里的课时是顺序关系，永远上下排
  const forks = (card: OutlineCardNode): boolean => card.kind === 'lesson' && branchesOf(card).length >= 1 && (onTrunk(card) || branchesOf(card).length >= 2)

  // 放一棵子树，返回它占的横向范围与最底行
  const place = (card: OutlineCardNode, row: number, column: number, depth: number): {minX: number; maxX: number; maxRow: number} => {
    pos.set(card.id, {x: column, y: row * ROW_Y})
    placed.push({...card, depth, row})

    const kids = children.get(card.id) ?? []
    if (kids.length === 0) return {minX: column, maxX: column, maxRow: row}

    // 分叉：每支各占一列，同处下一行
    if (forks(card)) {
      // 主线课时的支线要另起一列：父节点自己留在原列，支线在右边一列往下长，
      // 否则支线会压在主线上，看起来仍像「1.5 课」
      let cursor = column + SLOT_X
      const spans = kids.map(kid => {
        const span = place(kid, row + 1, cursor, depth + 1)
        cursor = span.maxX + SLOT_X
        return span
      })

      const minX = column
      const maxX = Math.max(column, ...spans.map(span => span.maxX))
      return {minX, maxX, maxRow: Math.max(row, ...spans.map(span => span.maxRow))}
    }

    // 顺序：孩子们接在同一列，一个接一个往下
    let next = row + 1
    let maxRow = row
    for (const kid of kids) {
      const span = place(kid, next, column, depth + 1)
      next = span.maxRow + 1
      if (span.maxRow > maxRow) maxRow = span.maxRow
    }

    return {minX: column, maxX: column, maxRow}
  }

  let nextRow = 0
  for (const root of roots) nextRow = place(root, nextRow, 0, 0).maxRow + 1

  const edges = forkEdges(placed, children, pos)

  // 分组框：把标题卡与整棵子树包成一个整体
  const placedById = new Map(placed.map(card => [card.id, card]))
  const groups: OutlineGroupBox[] = []
  for (const card of placed) {
    if (card.kind !== 'group') continue

    const point = pos.get(card.id)
    if (point === undefined) continue

    let minX = point.x
    let maxX = point.x + CARD_W
    let minY = point.y
    let maxY = point.y + CARD_H

    const gather = (id: string): void => {
      for (const kid of children.get(id) ?? []) {
        const kidPoint = pos.get(kid.id)
        if (kidPoint !== undefined) {
          if (kidPoint.x < minX) minX = kidPoint.x
          if (kidPoint.x + CARD_W > maxX) maxX = kidPoint.x + CARD_W
          if (kidPoint.y > maxY) maxY = kidPoint.y + CARD_H
        }

        gather(kid.id)
      }
    }

    gather(card.id)
    groups.push({key: card.id, title: card.title, left: minX - GROUP_PAD, top: minY - GROUP_PAD, width: maxX - minX + GROUP_PAD * 2, height: maxY - minY + GROUP_PAD * 2, depth: placedById.get(card.id)?.depth ?? 0})
  }

  // 嵌套分组只画最外层：内层必然被外层包住，两条虚线紧挨着排只会糊在一起
  const outerGroups: OutlineGroupBox[] = []
  for (const group of groups) {
    const nested = groups.some(other => other.key !== group.key && other.depth < group.depth && other.left <= group.left && other.top <= group.top && other.left + other.width >= group.left + group.width && other.top + other.height >= group.top + group.height)
    if (!nested) outerGroups.push(group)
  }

  // 坐标可能为负：父节点居中于子节点之上，最左那条分支会被推到 0 左边，
  // 故边界按实际最小值取，画布与适应视图都靠它，取 0 会把左侧分支裁掉
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = 0
  let maxY = 0
  for (const point of pos.values()) {
    if (point.x < minX) minX = point.x
    if (point.y < minY) minY = point.y
    if (point.x + CARD_W > maxX) maxX = point.x + CARD_W
    if (point.y + CARD_H > maxY) maxY = point.y + CARD_H
  }

  for (const group of groups) {
    if (group.left < minX) minX = group.left
    if (group.top < minY) minY = group.top
    if (group.left + group.width > maxX) maxX = group.left + group.width
    if (group.top + group.height > maxY) maxY = group.top + group.height
  }

  const empty = pos.size === 0
  return {cards: placed, byId, pos, edges, groups: outerGroups, bounds: {minX: empty ? 0 : minX, minY: empty ? 0 : minY, maxX: empty ? CARD_W : maxX, maxY: empty ? CARD_H : maxY}}
}

// 分叉树的连线：从父卡底边中点出发，向下分叉接到各子卡顶边中点
// 只有一个孩子时是一条竖直线，有多个孩子时从同一点分出几条，视觉上就是「在这里分开了」
export function forkEdges(placed: readonly OutlineCardNode[], children: ReadonlyMap<string, readonly OutlineCardNode[]>, pos: ReadonlyMap<string, {x: number; y: number}>): OutlineEdge[] {
  const edges: OutlineEdge[] = []

  for (const card of placed) {
    const kids = children.get(card.id) ?? []
    if (kids.length === 0) continue

    const from = pos.get(card.id)
    if (from === undefined) continue

    const startX = from.x + CARD_W / 2
    const startY = from.y + CARD_H

    for (const kid of kids) {
      const to = pos.get(kid.id)
      if (to === undefined) continue

      edges.push({from: card.id, to: kid.id, onPath: kid.onPath, axis: 'trunk', x1: startX, y1: startY, x2: to.x + CARD_W / 2, y2: to.y})
    }
  }

  return edges
}

// 一次算完整个投影，供画布直接使用
export function projectOutlineTree(outline: Outline, collapsed: ReadonlySet<string>): OutlineTreeLayout {
  return layoutOutlineTree(collapseGroups(buildOutlineCards(outline), collapsed))
}

// 默认收起哪些节点：下属节点数达到阈值的分组，以及长成一大片的分叉课程。大纲一长，整棵树铺开就只会剩一屏看不清的小卡
// 收起不影响「我在哪」：含当前课程的折叠卡自己会亮起来并标出来
export function defaultCollapsed(outline: Outline, threshold: number): Set<string> {
  const cards = buildOutlineCards(outline)
  const collapsed = new Set<string>()
  if (!(threshold >= 1)) return collapsed

  for (const card of cards) {
    const isFork = card.kind === 'lesson' && cards.filter(candidate => candidate.parentId === card.id).length >= 1
    if (card.kind !== 'group' && !isFork) continue
    if (groupSize(cards, card.id) >= threshold) collapsed.add(card.id)
  }

  return collapsed
}

// 判断 id 是否在 ancestorId 的子树里
export function isDescendant(cards: readonly OutlineCardNode[], id: string, ancestorId: string): boolean {
  const byId = new Map(cards.map(card => [card.id, card]))
  let cursor = byId.get(id)?.parentId
  const seen = new Set<string>()

  while (cursor !== undefined && !seen.has(cursor)) {
    if (cursor === ancestorId) return true
    seen.add(cursor)
    cursor = byId.get(cursor)?.parentId
  }

  return false
}

// 分组下面有多少个节点，收起时显示成「+n」
export function groupSize(cards: readonly OutlineCardNode[], groupId: string): number {
  return cards.filter(card => card.id !== groupId && isDescendant(cards, card.id, groupId)).length
}
