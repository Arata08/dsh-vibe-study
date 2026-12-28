// 官方侧边答疑链路的类型契约（对应 @deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.2+ 与 @deepseek-ai/dsh-client-ui-sidebar-right）
// 这里只声明本项目用到的最小结构切片，不把官方可选插件写进运行时 import 依赖，未安装官方 sidechat 时仅在使用处提示。

import type {} from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client' // 合并 ctx.conversation 与 conversation facet 类型
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client' // 合并 ctx.workspaces（含 archivedSessionIds）类型

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** 与官方 sidechat 资源提供器一致的引用来源名 */
    sidechat: unknown
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** 官方侧边对话插件挂载的 `sidechat` Remote 命名空间（可选；DSH 0.3 键名 remote.sidechat，DSH 0.4 键名 remote:sidechat） */
    readonly 'remote.sidechat'?: OfficialSidechatRemote
    readonly 'remote:sidechat'?: OfficialSidechatRemote
    /** 宿主右侧栏导航服务（0.3.0 官方基础包提供） */
    readonly sidebarRight?: OfficialSidebarRight
  }
}

/** Remote 调用的信封返回 */
export type RemoteResult<T> =
  | {readonly ok: true; readonly value: T}
  | {readonly ok: false; readonly error: {readonly code?: string; readonly message?: string; readonly details?: {readonly sessionId?: string}}}

/** 官方 sidechat Remote 命名空间（`ctx.get('remote.sidechat')`） */
export interface OfficialSidechatRemote {
  fork(request: {readonly sessionId: string; readonly titlePrefix?: string}): Promise<RemoteResult<{readonly sessionId: string}>>
  unarchive?: unknown
}

/** 右侧栏服务里用到的最小切片 */
export interface OfficialSidebarRight {
  readonly mounted?: {getSnapshot(): string | undefined}
  openResourceIn?(sessionId: string, address: string, options?: {readonly kind?: string}): void
  openResource?(address: string, options?: {readonly kind?: string}): void
}
