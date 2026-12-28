import {z} from 'zod'
import type {SessionEvent, SessionHeader, SessionLogOffset} from '@deepseek-ai/dsh-session'
import type {SessionDvsLearningState} from '../shared/projection.ts'
import {isLearningEntered, parseLearningChangeOutline, parseLearningDelegate, parseLearningTutor} from './learning-event.ts'

// 线缆值校验 schema
export const dvsLearningSchema = z.object({entered: z.boolean(), activeOutlineId: z.string().min(1).nullable(), delegatedFrom: z.string().min(1).nullable(), tutoredFrom: z.string().min(1).nullable()})

// 折叠器内部状态：比线缆值多一个 inheritedRemaining（还需跳过的继承前缀事件条数）
const foldStateSchema = dvsLearningSchema.extend({inheritedRemaining: z.number()})
type FoldState = z.infer<typeof foldStateSchema>

// 会话学习状态投影（兼容 DSH 0.3 与 0.4）：
// - 官方 sidechat.fork 切出的子会话（origin: 'side'）会把父会话前缀（含 plugin:dsh-vibe-study/enter 等记录）带进 seed，
//   投影框架从 seq 0 折叠全量日志，若不区分继承前缀，答疑子会话会被继承来的 enter 误判为根学习会话（拿到写工具），
//   反过来若从某个 tutor 会话再 fork 普通会话，普通 /side 也会继承 tutoredFrom 被误锁成只读。
// - 继承前缀的精确长度由框架在 init 时传入（inheritedEventCount，等于最后一个 session/end-seed 标记的 seq）。
//   用计数器跳过前 inheritedEventCount 条事件，而不是遇到第一个 session/end-seed 就停止：多代分叉的日志里会有祖先的
//   end-seed，只有数满 inheritedEventCount 条之后的事件才是本会话生命周期内的自有事件（0.3 与 0.4 的 buildForkSeed 均如此）。
// - 对线缆只暴露 SessionDvsLearningState：答疑子会话（tutoredFrom !== null）的 entered 恒为 false，避免侧栏卡片把它当学习主会话。
export const dvsLearningProjection = {
  key: 'dvsLearning' as const, stateSchema: foldStateSchema, stateVersion: 6, // 折叠语义变化（跳过 fork 继承前缀），递增缓存版本
  init(_header?: SessionHeader, inheritedEventCount?: SessionLogOffset): FoldState {
    return {entered: false, activeOutlineId: null, delegatedFrom: null, tutoredFrom: null, inheritedRemaining: Math.max(0, Number(inheritedEventCount ?? 0))}
  },
  apply(state: FoldState, event: SessionEvent): FoldState {
    // 当前事件仍在 fork 继承前缀内：只同步父会话的激活大纲作上下文（不授予写权限），忽略一切身份与归属记录
    if (state.inheritedRemaining > 0) {
      const outlineId = parseLearningChangeOutline(event)
      const nextOutline = outlineId !== undefined ? outlineId : state.activeOutlineId
      return {...state, inheritedRemaining: state.inheritedRemaining - 1, activeOutlineId: nextOutline}
    }

    // 更新当前激活的大纲
    const outlineId = parseLearningChangeOutline(event)
    if (outlineId !== undefined) return state.activeOutlineId === outlineId ? state : {...state, activeOutlineId: outlineId}

    // 记录子代理归属
    const rootSessionId = parseLearningDelegate(event)
    if (rootSessionId !== undefined) return state.delegatedFrom === null ? {...state, delegatedFrom: rootSessionId} : state

    // 记录答疑子会话归属
    const tutoredFrom = parseLearningTutor(event)
    if (tutoredFrom !== undefined) return state.tutoredFrom === null ? {...state, tutoredFrom} : state

    // 更新当前的进入与否
    if (!isLearningEntered(event) || state.entered) return state
    return {...state, entered: true}
  },
  wire: {
    viewSchema: dvsLearningSchema,
    view(state: FoldState) {
      // 不标注显式返回类型（内部字段 inheritedRemaining 不外泄）：否则 register() 同时用 stateSchema 与 view 返回类型
      // 推断同一个泛型参数 S，在 DSH 0.4 类型下会触发联合类型无限展开导致 tsc 堆内存溢出
      return {entered: state.tutoredFrom !== null ? false : state.entered, activeOutlineId: state.activeOutlineId, delegatedFrom: state.delegatedFrom, tutoredFrom: state.tutoredFrom} satisfies SessionDvsLearningState
    },
  },
}
