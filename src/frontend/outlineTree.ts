// 大纲树的纯计算层：从 Outline 投影出卡片节点、收起分组子树、算出可分叉的树布局
// 这一层不碰 React 与 DOM，只做「数据 → 节点 → 坐标」，方便单测与复用

import type {Outline, OutlineNode} from '../shared/model.ts'

// ---几何常量---

// 卡片尺寸必须与 CSS 里的 .card 严格一致，否则连线端点会累积偏移
export const CARD_W = 200
export const CARD_H = 56
// 顺序排布：同一行里下一课紧贴在前一课的右边（留 32px 连线间隙）
export const COL_X = CARD_W + 32
// 分叉排布：分支之间上下分行，上一行卡片底边到下一行顶边留 40px
export const ROW_Y = CARD_H + 40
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

// 横向展开的整洁布局：同一组内的课时从左往右排，不同组从上往下排（各自占一条纵向带）
// 一节课学完可以从它分叉出多条后续，必须用能表达「并列」的排法，
// 否则两条分支会叠在同一行上分不清；父节点始终在子节点左边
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
  // 顺序（分组里的先后课时）→ 同一行往右排
  // 分叉（从某一课岔出去的支线）→ 从右边同一列出发，上下分行
  // 不区分的话，线性大纲会被铺成上下两行，读起来像两条分支
  const pos = new Map<string, {x: number; y: number}>()
  const placed: OutlineCardNode[] = []
  // 主线上的课：父级是分组（或根本没有父级），它岔出的每个孩子都是独立支线，只挂一个也单独占一行
  // 支线内部的课：父级也是课，它的孩子是这条支线自己的下一课，接着往右排
  // 注意不能只看「父级是不是 lesson」：支线第一课的孩子也是 lesson，但那是支线内部，不是新的岔口
  const parentOf = (card: OutlineCardNode): OutlineCardNode | undefined => card.parentId === undefined ? undefined : byId.get(card.parentId)
  const onTrunk = (card: OutlineCardNode): boolean => card.kind === 'lesson' && (parentOf(card)?.kind ?? 'group') === 'group'
  const branchesOf = (card: OutlineCardNode): readonly OutlineCardNode[] => children.get(card.id) ?? []
  // 只有课程节点才会岔出分支；分组里的课时是顺序关系，永远同一行排开
  const forks = (card: OutlineCardNode): boolean => card.kind === 'lesson' && branchesOf(card).length >= 1 && (onTrunk(card) || branchesOf(card).length >= 2)

  // 放一棵子树，返回它占的最右一列与最底行
  const place = (card: OutlineCardNode, row: number, column: number, depth: number): {maxRow: number; maxCol: number} => {
    pos.set(card.id, {x: column * COL_X, y: row * ROW_Y + CARD_H / 2})
    placed.push({...card, depth, row})

    const kids = children.get(card.id) ?? []
    if (kids.length === 0) return {maxRow: row, maxCol: column}

    // 分叉：每支各占一行，都从右边同一列开始展开
    if (forks(card)) {
      // 主线课时的支线要另起一行：父节点自己留在原行，支线在下面一行往右长，
      // 否则支线会压在主线上，看起来仍像「1.5 课」
      let cursor = row
      const spans = kids.map(kid => {
        const span = place(kid, cursor, column + 1, depth + 1)
        cursor = span.maxRow + 1
        return span
      })

      const maxRow = Math.max(row, ...spans.map(span => span.maxRow))
      const maxCol = Math.max(column, ...spans.map(span => span.maxCol))
      return {maxRow, maxCol}
    }

    // 分组：同一组里的课时横向排开；组内若还嵌套了子分组，不同子分组各自另起一行、从上到下排
    if (card.kind === 'group') {
      let nextCol = column + 1
      let cursorRow = row
      let maxRow = row
      let maxCol = column
      let lessonsOnRow = false

      for (const kid of kids) {
        if (kid.kind === 'group') {
          // 子分组是另一条纵向带：若当前行已摆了课时，先换行；子分组排在父分组卡片右侧并逐行向下叠放
          if (lessonsOnRow) cursorRow = maxRow + 1
          const span = place(kid, cursorRow, column + 1, depth + 1)
          maxRow = Math.max(maxRow, span.maxRow)
          maxCol = Math.max(maxCol, span.maxCol)
          cursorRow = maxRow + 1
          nextCol = column + 1
          lessonsOnRow = false
        } else {
          if (!lessonsOnRow) {
            lessonsOnRow = true
            nextCol = column + 1
          }
          const span = place(kid, cursorRow, nextCol, depth + 1)
          nextCol = span.maxCol + 1
          if (span.maxCol > maxCol) maxCol = span.maxCol
          if (span.maxRow > maxRow) maxRow = span.maxRow
        }
      }

      return {maxRow, maxCol}
    }

    // 顺序（支线内部不构成新叉口的单链）：孩子们接在同一行，一个接一个往右
    let next = column + 1
    let maxCol = column
    let maxRow = row
    for (const kid of kids) {
      const span = place(kid, row, next, depth + 1)
      next = span.maxCol + 1
      if (span.maxCol > maxCol) maxCol = span.maxCol
      if (span.maxRow > maxRow) maxRow = span.maxRow
    }

    return {maxRow, maxCol}
  }

  // 顶层：不同的组各自占一条纵向带，从上到下叠放；没有归组（直接挂在根上）的课时仍横向排在同一行
  let bandMaxRow = -1
  let placingRootLessons = false
  let rootLessonRow = 0
  let rootLessonCol = 0
  for (const root of roots) {
    if (root.kind === 'group') {
      const row = bandMaxRow + 1
      const span = place(root, row, 0, 0)
      bandMaxRow = Math.max(bandMaxRow, span.maxRow)
      placingRootLessons = false
      rootLessonCol = 0
    } else {
      if (!placingRootLessons) {
        rootLessonRow = bandMaxRow + 1
        rootLessonCol = 0
        placingRootLessons = true
      }
      const span = place(root, rootLessonRow, rootLessonCol, 0)
      rootLessonCol = span.maxCol + 1
      bandMaxRow = Math.max(bandMaxRow, span.maxRow)
    }
  }

  const edges = forkEdges(placed, children, pos)

  // 分组框：把标题卡与整棵子树包成一个整体
  const placedById = new Map(placed.map(card => [card.id, card]))
  const groups: OutlineGroupBox[] = []
  for (const card of placed) {
    if (card.kind !== 'group') continue

    const point = pos.get(card.id)
    if (point === undefined) continue

    // pos 的 x、y 都是卡片中心：分组框按中心向四周各摊半张卡包住整张卡
    let minX = point.x - CARD_W / 2
    let maxX = point.x + CARD_W / 2
    let minY = point.y - CARD_H / 2
    let maxY = point.y + CARD_H / 2

    const gather = (id: string): void => {
      for (const kid of children.get(id) ?? []) {
        const kidPoint = pos.get(kid.id)
        if (kidPoint !== undefined) {
          if (kidPoint.x - CARD_W / 2 < minX) minX = kidPoint.x - CARD_W / 2
          if (kidPoint.x + CARD_W / 2 > maxX) maxX = kidPoint.x + CARD_W / 2
          if (kidPoint.y + CARD_H / 2 > maxY) maxY = kidPoint.y + CARD_H / 2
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

  // x 是卡片中心，最左一列的卡片左沿会伸到 0 左边（半个卡宽），
  // 故边界按「中心 ± 半卡宽」取，画布与适应视图都靠它，取 0 会把左侧卡片裁掉
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = 0
  let maxY = 0
  for (const point of pos.values()) {
    if (point.x - CARD_W / 2 < minX) minX = point.x - CARD_W / 2
    if (point.y - CARD_H / 2 < minY) minY = point.y - CARD_H / 2
    if (point.x + CARD_W / 2 > maxX) maxX = point.x + CARD_W / 2
    if (point.y + CARD_H / 2 > maxY) maxY = point.y + CARD_H / 2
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

// 横向树的连线：从父卡右边中点出发，水平伸出后弯向各子卡左边中点
// 只有一个孩子时是一条水平线，有多个孩子时从同一点分出几条，视觉上就是「在这里分开了」
export function forkEdges(placed: readonly OutlineCardNode[], children: ReadonlyMap<string, readonly OutlineCardNode[]>, pos: ReadonlyMap<string, {x: number; y: number}>): OutlineEdge[] {
  const edges: OutlineEdge[] = []

  for (const card of placed) {
    const kids = children.get(card.id) ?? []
    if (kids.length === 0) continue

    const from = pos.get(card.id)
    if (from === undefined) continue

    // pos 都是卡片中心：父卡右边沿是中心 + 半卡宽，子卡左边沿是中心 - 半卡宽，高度取中心线
    const startX = from.x + CARD_W / 2
    const startY = from.y

    for (const kid of kids) {
      const to = pos.get(kid.id)
      if (to === undefined) continue

      edges.push({from: card.id, to: kid.id, onPath: kid.onPath, axis: 'trunk', x1: startX, y1: startY, x2: to.x - CARD_W / 2, y2: to.y})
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
