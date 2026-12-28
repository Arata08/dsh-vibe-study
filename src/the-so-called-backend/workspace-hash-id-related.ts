// 工件哈希ID注册表

import type {Context} from '@deepseek-ai/cordis'
import {generateWorkspaceHashIdOf} from '../util/identifiers.ts'

const workspaceHashIdToWorkspaceCwd = new Map<string, string>()

// 从CWD生成ID并记录
export function recordWorkspaceHashIdByGeneratingItFromItsCwd(cwd: string): void {
    workspaceHashIdToWorkspaceCwd.set(generateWorkspaceHashIdOf(cwd), cwd)
}

// 取一个工作区记录的主目录：
// - DSH 0.3 的 Workspace 与两版的线上 WorkspaceView 都有 `path` 字段，优先直接读取；
// - DSH 0.4 移除了实体上的 `Workspace.path`（`workspace-environment` 升级指南），改为 `defaultEnvironmentId`
//   指向 `workspaceRegistry.environments` 中的环境记录，用 `mainDirectory(defaultEnvironmentId)` 读取主目录。
// - 任何读取失败（环境表尚未打开、工作区被并发删除等）都返回 null，绝不把 undefined 传给哈希函数。
function mainDirectoryOfWorkspace(reg: unknown, workspace: {path?: unknown; defaultEnvironmentId?: unknown}): string | null {
    if (typeof workspace.path === 'string' && workspace.path !== '') return workspace.path

    const envId = workspace.defaultEnvironmentId
    if (typeof envId !== 'string' || envId === '') return null

    const environments = (reg as {environments?: unknown} | undefined)?.environments as {
        mainDirectory?: (id: unknown) => unknown
        get?: (id: unknown) => {resources?: ReadonlyArray<{kind?: unknown; path?: unknown}>} | undefined
    } | undefined

    try {
        if (typeof environments?.mainDirectory === 'function') {
            const dir = environments.mainDirectory(envId)
            if (typeof dir === 'string' && dir !== '') return dir
        }
    } catch {
        // mainDirectory 失败时继续尝试 get() 资源表
    }

    try {
        // 兜底：直接读环境资源列表中第一个 dir 资源的 path
        const env = environments?.get?.(envId)
        for (const resource of env?.resources ?? []) {
            if (resource?.kind === 'dir' && typeof resource.path === 'string' && resource.path !== '') return resource.path
        }
    } catch {
        // 环境表未就绪或记录已被删除时忽略该条记录
    }

    return null
}

// ID->CWD：先查我们记的，再看官方
export function getWorkspaceCwdOrNullByItsHashId(ctx: Context, workspaceId: string): string | null {
    const ourRecord = workspaceHashIdToWorkspaceCwd.get(workspaceId)
    if (ourRecord !== undefined) return ourRecord

    const reg = ctx.get('workspaceRegistry') as {list?: () => Iterable<{path?: unknown; defaultEnvironmentId?: unknown}>} | undefined
    if (reg === undefined || typeof reg.list !== 'function') return null

    for (const workspace of reg.list()) {
        const dir = mainDirectoryOfWorkspace(reg, workspace)
        if (dir !== null && generateWorkspaceHashIdOf(dir) === workspaceId) return dir
    }

    return null
}
