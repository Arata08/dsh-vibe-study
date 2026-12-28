// DVS 浏览器端 HTTP 客户端：通过 DSH webServer 的 /learning 前缀使用同源相对路径请求，仅负责 fetch 包装与 URL 构造

import type {NotesActions} from './contract.ts'
import type {ArtifactCategory} from '../shared/artifacts.ts'
import type {AbortRunRequest, ArtifactRunDescriptor, DataChangeDto, DeleteLearningEntityRequest, DirectRunRequest, InbandPresentRequest, InbandPresentResult, PanelOutlineMode, InteractionEventDto, LearningDataDto, LearningWorkspaceDto, NotesDto} from '../shared/api.ts'
import {DVS_SERVER_ROUTE_PREFIX} from '../shared/constants.ts'

// 写请求统一带上自定义头，跨站页面无法不经预检伪造
const JSON_HEADERS = {'Content-Type': 'application/json', 'X-DVS': '1'}

// DVS 自有的「主会话 → 侧边答疑会话」localStorage 键。
// 旧版读的是 better-sidebar 的 `dsh-sidebar:v1:sidechat-thread`，0.34 起 better-sidebar 已不再维护它，
// 且旧值可能指向已归档或非官方侧边会话的 id，因此改用自有 key，不再读写 better-sidebar 的键
const SIDE_CHAT_THREAD_KEY = 'dvs:sidechat-thread:v1'

// 执行 JSON GET/POST 请求，非 2xx 时抛出错误
async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`DVS（前端）请求失败 ${response.status} ${response.statusText} ${detail}`.trim())
  }

  return await response.json() as Promise<T>
}

// 获取指定工作区 cwd 的完整学习状态
export function fetchLearningData(cwd: string): Promise<LearningDataDto> { return requestJson<LearningDataDto>(`${DVS_SERVER_ROUTE_PREFIX}/api/state?cwd=${encodeURIComponent(cwd)}`) }

// 仅探测当前 cwd 是否为学习工作区，不读取纲目、工件或卡片
export function fetchLearningWorkspace(cwd: string): Promise<LearningWorkspaceDto> { return requestJson<LearningWorkspaceDto>(`${DVS_SERVER_ROUTE_PREFIX}/api/workspace?cwd=${encodeURIComponent(cwd)}`) }

// 创建数据失效流；调用方负责关闭，断线由浏览器 EventSource 自行重连
export function openDataChangeStream(onChange: (change: DataChangeDto) => void): EventSource {
  const source = new EventSource(`${DVS_SERVER_ROUTE_PREFIX}/api/changes`)
  source.onmessage = event => onChange(JSON.parse(event.data) as DataChangeDto)
  return source
}

// onOpen 在每次（重）连上时回调：服务端连上就会把当前仍待回答的交互全量重放一遍，
// 前端借此丢掉断线期间已被解决、却再也不会收到 resolved 的旧卡片
export function openInteractionStream(sessionId: string, onEvent: (event: InteractionEventDto) => void, onOpen?: () => void): EventSource {
  const source = new EventSource(`${DVS_SERVER_ROUTE_PREFIX}/api/interactions/stream?sessionId=${encodeURIComponent(sessionId)}`)
  if (onOpen !== undefined) source.onopen = () => onOpen()
  source.onmessage = event => onEvent(JSON.parse(event.data) as InteractionEventDto)
  return source
}

export function respondToInteraction(interactionId: string, sessionId: string, optionId: string, custom?: string): Promise<void> {
  return requestJson<unknown>(`${DVS_SERVER_ROUTE_PREFIX}/api/interactions/${encodeURIComponent(interactionId)}/respond`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({sessionId, optionId, ...(custom === undefined ? {} : {custom})})}).then(() => undefined)
}

// 发起带内展示请求并返回服务端结束结果
export function inbandPresentExisting(workspaceId: string, category: ArtifactCategory, artifactId: string, sessionId: string, sourceSessionId: string, outlineMode: PanelOutlineMode, freshSession: boolean, runId?: string): Promise<InbandPresentResult> {
  const body: InbandPresentRequest = {intent: 'present-existing', workspaceId, category, artifactId, sessionId, sourceSessionId, outlineMode, freshSession, ...(runId === undefined ? {} : {runId})}
  return requestJson<InbandPresentResult>(`${DVS_SERVER_ROUTE_PREFIX}/api/inband-present`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)})
}

// 请求模型在指定会话中开始一个已经到期的复习期次
export function startDueReview(workspaceId: string, planId: string, sessionId: string, sourceSessionId: string, outlineMode: PanelOutlineMode, freshSession: boolean): Promise<InbandPresentResult> {
  const body: InbandPresentRequest = {intent: 'start-due-review', workspaceId, planId, sessionId, sourceSessionId, outlineMode, freshSession}
  return requestJson<InbandPresentResult>(`${DVS_SERVER_ROUTE_PREFIX}/api/inband-present`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)})
}

// 显式创建一次不经过模型的 Direct Run
export function createDirectRun(workspaceId: string, category: ArtifactCategory, artifactId: string): Promise<ArtifactRunDescriptor> {
  const body: DirectRunRequest = {workspaceId, category, artifactId}
  return requestJson<ArtifactRunDescriptor>(`${DVS_SERVER_ROUTE_PREFIX}/api/runs`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)})
}

// 由用户终结一个仍然活跃的 Run
export function abortRun(workspaceId: string, category: ArtifactCategory, artifactId: string, runId: string): Promise<void> {
  const body: AbortRunRequest = {workspaceId, category, artifactId, runId}
  return requestJson<unknown>(`${DVS_SERVER_ROUTE_PREFIX}/api/runs/abort`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)}).then(() => undefined)
}

// 执行一个经过界面确认的学习实体删除命令
export function deleteLearningEntity(workspaceId: string, body: DeleteLearningEntityRequest): Promise<void> {
  return requestJson<unknown>(`${DVS_SERVER_ROUTE_PREFIX}/api/delete`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({workspaceId, ...body})}).then(() => undefined)
}

// 根据 cwd + callId 获取运行中展示的规范描述符，服务端不存在对应运行时返回 null
export async function resolveDescriptor(cwd: string, callId: string): Promise<ArtifactRunDescriptor | null> {
  const response = await fetch(`${DVS_SERVER_ROUTE_PREFIX}/api/present/live?cwd=${encodeURIComponent(cwd)}&callId=${encodeURIComponent(callId)}`)
  if (response.status === 404) return null

  if (!response.ok) throw new Error(`DVS：请求展示描述符失败 ${response.status} ${response.statusText}`)
  return await response.json() as Promise<ArtifactRunDescriptor>
}

// 获取不依赖工作区的全局笔记快照
export function fetchNotes(): Promise<NotesDto> { return requestJson<NotesDto>(`${DVS_SERVER_ROUTE_PREFIX}/api/notes`) }

// 查询主会话是否已有答疑会话，有则复用，避免每次点击都新建
export function findTutorSession(sessionId: string): Promise<{readonly sessionId: string | null}> {
  return requestJson<{sessionId: string | null}>(`${DVS_SERVER_ROUTE_PREFIX}/api/tutor?sessionId=${encodeURIComponent(sessionId)}`)
}

// 把前端已建好的会话登记为答疑会话：只写归属事件，建会话仍由前端按 workspaceId 完成
export function markTutorSession(sessionId: string, rootSessionId: string): Promise<void> {
  return requestJson<unknown>(`${DVS_SERVER_ROUTE_PREFIX}/api/tutor/mark`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({sessionId, rootSessionId})}).then(() => undefined)
}

// 读某个主会话记住的侧边答疑会话 id（存在 DVS 自有 localStorage 键下），没有则返回 null
export function lastSideChatThread(sessionId: string): {readonly childId: string | null} {
  try {
    const raw = window.localStorage.getItem(SIDE_CHAT_THREAD_KEY)
    if (raw === null) return {childId: null}

    const map = JSON.parse(raw) as Record<string, unknown>
    const value = map[sessionId]
    return {childId: typeof value === 'string' && value.length > 0 ? value : null}
  } catch {
    return {childId: null}
  }
}

// 记住某个主会话的侧边答疑会话 id：下次点「有问题」优先复用，避免每次点击都切出新分叉
export function rememberSideChatThread(sessionId: string, childId: string): void {
  try {
    const raw = window.localStorage.getItem(SIDE_CHAT_THREAD_KEY)
    const map = raw === null ? {} : JSON.parse(raw) as Record<string, unknown>
    map[sessionId] = childId
    window.localStorage.setItem(SIDE_CHAT_THREAD_KEY, JSON.stringify(map))
  } catch {
    // 记忆写不进去也不致命：后端 findTutorSession 仍会兜底找该主会话已有的答疑子会话
  }
}

// 清掉某个主会话失效的本地缓存（例如缓存的答疑会话已被删除或归档且无法恢复时）
export function forgetSideChatThread(sessionId: string, expectedChildId?: string): void {
  try {
    const raw = window.localStorage.getItem(SIDE_CHAT_THREAD_KEY)
    if (raw === null) return
    const map = JSON.parse(raw) as Record<string, unknown>
    if (expectedChildId !== undefined && map[sessionId] !== expectedChildId) return
    delete map[sessionId]
    window.localStorage.setItem(SIDE_CHAT_THREAD_KEY, JSON.stringify(map))
  } catch {
    // 忽略本地存储不可用
  }
}

// 构造笔记 CRUD 操作接口，写入后的界面同步统一由后端变更流触发
export function buildNotesActions(): NotesActions {
  const post = async (body: Record<string, unknown>): Promise<void> => { await requestJson<{ok?: boolean}>(`${DVS_SERVER_ROUTE_PREFIX}/api/notes`, {method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body)}) }

  return {
    addFolder: name => post({action: 'folder:add', name}),
    renameFolder: (folderId, name) => post({action: 'folder:rename', folderId, name}),
    deleteFolder: folderId => post({action: 'folder:delete', folderId}),
    addNote: input => post({action: 'note:add', folderId: input.folderId, outlineId: input.outlineId, title: input.title, markdown: input.markdown, tags: input.tags, access: input.access}),
    updateNote: (noteId, input) => post({action: 'note:update', noteId, ...input}),
    deleteNote: noteId => post({action: 'note:delete', noteId}),
  }
}

// 构造一个已经存在的 Run 页面 URL
export function runUrl(workspaceId: string, category: ArtifactCategory, artifactId: string, runId: string): string { return `${DVS_SERVER_ROUTE_PREFIX}/${workspaceId}/${category}/${artifactId}/runs/${runId}/index.html` }
