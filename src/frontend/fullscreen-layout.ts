// 大纲课件全屏时的布局：课件盖住整窗，但横向只占宿主的对话列，右侧栏自然在旁边
//
// 判据用宿主自己标好的锚点，不用几何猜测：
// better-sidebar 会给 AppFrame 的中间对话列打上 [data-dsh-center-col]，
// 那一列的右沿正是右侧栏的左沿。量它比扫 DOM 找「贴着右边的 fixed 元素」可靠得多：
// 后者会撞见铺满全窗的应用根容器，把课件挤成看不见的一条缝。

// 宿主的对话列右沿；找不到就返回 0（课件铺满整窗）
export function centerColumnRight(): number {
  if (typeof document === 'undefined') return 0

  const column = document.querySelector<HTMLElement>('[data-dsh-center-col]')
  if (column === null) return 0

  const rect = column.getBoundingClientRect()
  if (rect.width < 200 || rect.right <= 0) return 0

  // 对话列右侧到视口右边的那一段，就是右侧面板占去的宽度
  const viewWidth = window.innerWidth
  const taken = viewWidth - rect.right
  if (taken <= 0) return 0

  // 宁可少让一点，也不要把课件挤没：面板再宽也不该吃掉超过六成视口
  return Math.min(taken, Math.floor(viewWidth * 0.6))
}
