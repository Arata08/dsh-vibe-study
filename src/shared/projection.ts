import type {} from '@deepseek-ai/dsh-session-projection/types'

// 氛围学习会话投影的线缆值
export interface SessionDvsLearningState {
  readonly entered: boolean
  readonly activeOutlineId: string | null
  readonly delegatedFrom: string | null // 若本会话是学习会话派出的创作子代理，则为该学习根会话 ID
  readonly tutoredFrom: string | null // 若本会话是从学习会话分出的只读答疑子会话，则为该学习根会话 ID
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    readonly dvsLearning: SessionDvsLearningState
  }

  interface SessionProjectionMap {
    readonly dvsLearning: SessionDvsLearningState
  }
}
