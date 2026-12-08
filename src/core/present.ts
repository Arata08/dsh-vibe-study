// In-band 呈现：取得 Run、占用、等待终局、释放占用，等价于「这次呈现拥有这个 Run」

import type {ArtifactKind} from '../shared/artifacts.ts'
import type {LearningFiles} from './files.ts'
import type {InBandPresentationRegistry} from './presentation.ts'
import type {RunStore} from './run.ts'
import type {ArtifactRef, ArtifactRunDescriptor, PresentOutcome, RunRef} from './types.ts'
import {presentOutcomeOf} from './types.ts'

// DSH 会给每次工具调用挂一个 deadline，默认上限 30 分钟（1800000 毫秒）；超过它，宿主会直接掐断这次调用，
// 而 Run 仍是 Active，工具就再也等不到终局了。故呈现的等待必须短于宿主上限，留出余量给收尾
const HOST_TOOL_DEADLINE_MS = 1_800_000
const PRESENT_TIMEOUT_MARGIN_MS = 300_000

export const DEFAULT_PRESENT_TIMEOUT_MS = HOST_TOOL_DEADLINE_MS - PRESENT_TIMEOUT_MARGIN_MS

// 把呈现等待裁进宿主允许的范围：配置写大了也只等这么长，免得被宿主掐断后留下一个等不到终局的 Run
export function clampPresentTimeout(value: number | undefined): number {
    if (value === undefined || !Number.isFinite(value) || value <= 0) return DEFAULT_PRESENT_TIMEOUT_MS
    return Math.min(value, DEFAULT_PRESENT_TIMEOUT_MS)
}

interface PresentLog {
    info(message: string): void
    warn(message: string): void
}

export interface PresentDeps {
    readonly runs: RunStore
    readonly presentations: InBandPresentationRegistry
    readonly files: (cwd: string) => LearningFiles
    readonly describe: (run: RunRef) => Promise<ArtifactRunDescriptor>
    readonly changed: (cwd: string) => void
    readonly log: PresentLog
}

export interface PresentInput {
    readonly sessionId: string
    readonly cwd: string | null
    readonly kind: ArtifactKind
    readonly path: string
    readonly callId: string
    readonly signal: AbortSignal
    readonly timeoutMs: number | undefined
    readonly runId?: string
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

// 超时与中断只结束本次等待，不终结 Run；模型无权 Abort，只有用户能从界面放弃
export async function presentInBand(deps: PresentDeps, input: PresentInput): Promise<{outcome: PresentOutcome; descriptor?: ArtifactRunDescriptor}> {
    if (input.cwd === null) return {outcome: {outcome: 'error', detail: '当前会话没有工作区目录'}}

    let reserved = false
    try {
        const target = deps.files(input.cwd).validateArtifactPath(input.kind, input.path)
        const artifact: ArtifactRef = {cwd: input.cwd, ...target}

        deps.presentations.reserve(input.callId, input.sessionId)
        reserved = true

        const run = await deps.runs.obtain(artifact, {namespace: 'dsh-tool-call', value: input.callId}, input.runId)
        const descriptor = await deps.describe(run)
        deps.presentations.attach(input.callId, run)

        deps.log.info(`会话 ${input.sessionId} 开始呈现 ${input.kind}/${run.artifactId}，Run ${run.runId}`)
        deps.changed(input.cwd)

        try {
            const waited = await deps.runs.wait(run, {signal: input.signal, timeoutMs: clampPresentTimeout(input.timeoutMs)})

            if (waited === 'timed-out') return {outcome: {outcome: 'timed-out', runId: run.runId}, descriptor}
            if (waited === 'interrupted') return {outcome: {outcome: 'interrupted', runId: run.runId}, descriptor}

            return {outcome: presentOutcomeOf(run.runId, waited), descriptor}
        } finally {
            deps.log.info(`会话 ${input.sessionId} 结束呈现 Run ${run.runId}`)
            deps.presentations.release(input.callId)
            reserved = false
            deps.changed(input.cwd)
        }
    } catch (error: unknown) {
        if (reserved) deps.presentations.release(input.callId)

        deps.log.warn(`会话 ${input.sessionId} 呈现工件失败：${errorText(error)}`)
        return {outcome: {outcome: 'error', detail: errorText(error)}}
    }
}
