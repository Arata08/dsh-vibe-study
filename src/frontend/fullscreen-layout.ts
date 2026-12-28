// 大纲课件全屏时的布局：课件盖住整窗，但横向只占宿主的对话列，右侧栏自然在旁边
//
// 判据优先用宿主标的锚点 [data-dsh-center-col]（better-sidebar 会给中间对话列打这个属性），
// 没装 better-sidebar、走官方右侧栏时退回官方右侧面板 [data-sidebar-right-panel][data-sidebar-right-open] 的左沿，
// 避免不装 better-sidebar 时「有问题」把答疑页签打开在右侧、课件却铺满整窗把它盖住。

// 宿主的对话列右沿；找不到就返回 0（课件铺满整窗）
export function centerColumnRight(): number {
  if (typeof document === 'undefined') return 0

  const column = document.querySelector<HTMLElement>('[data-dsh-center-col]')
  if (column !== null) {
    const rect = column.getBoundingClientRect()
    if (rect.width >= 200 && rect.right > 0) {
      const viewWidth = window.innerWidth
      const taken = viewWidth - rect.right
      if (taken > 0) return Math.min(taken, Math.floor(viewWidth * 0.6))
    }
  }

  // 官方右侧栏：展开（push 模式）时占据屏幕右侧一段宽度，取其左沿作为课件的右边界
  const panel = document.querySelector<HTMLElement>('[data-sidebar-right-panel][data-sidebar-right-open][data-sidebar-right-panel="push"]')
  if (panel === null) return 0

  const panelRect = panel.getBoundingClientRect()
  if (panelRect.width < 120 || panelRect.right <= 0) return 0

  // 对话列右侧到视口右边的那一段，就是右侧面板占去的宽度
  const viewWidth = window.innerWidth
  const taken = viewWidth - panelRect.left
  if (taken <= 0) return 0

  // 宁可少让一点，也不要把课件挤没：面板再宽也不该吃掉超过六成视口
  return Math.min(taken, Math.floor(viewWidth * 0.6))
}
