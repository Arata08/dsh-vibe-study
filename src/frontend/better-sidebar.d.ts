// dsh-better-sidebar 的客户端服务类型声明
// 该插件是独立安装的第三方包，本仓库没把它列为依赖，故在此按它公开的契约声明所需的那一小部分

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Better Sidebar 的客户端服务：注册侧边页签、打开页签。缺席表示没装那个插件 */
    readonly betterSidebar?: BetterSidebarService
  }
}

/** 一个页签请求 */
export interface BetterSidebarOpenTab {
  /** 页签类型；'sidechat' 是它自带的侧边对话 */
  readonly type: string
  /** 标题覆盖 */
  readonly title?: string
  /** 页签 id，默认取 type */
  readonly id?: string
  /** 承载自定义状态的 JSON 可序列化对象 */
  readonly meta?: unknown
  /** 落在哪：'right' 右侧栏、'bottom' 底部工作台、'side' 右侧栏的新分栏 */
  readonly target?: 'right' | 'bottom' | 'side'
}

/** 一次请求的会话范围 */
export interface BetterSidebarScope {
  readonly sessionId: string
  readonly cwd?: string
  readonly repoRoot?: string
}

/** 侧边栏服务里本项目用到的那部分 */
export interface BetterSidebarService {
  /** 打开一个页签；target: 'side' 落在右侧栏的新分栏里 */
  openTab(seed: BetterSidebarOpenTab, scope?: BetterSidebarScope): void
  /** 关掉一个页签 */
  closeTab?(id: string, scope?: BetterSidebarScope): void
  /** 某个页签是否已打开 */
  hasTab?(id: string, sessionId: string): boolean
}
