import type {Context} from '@deepseek-ai/cordis'
import LearningService, {learningConfigSchema} from './core/index.ts'

// 插件显示名称，也是诊断中的「光纤」名称
export const name = 'dsh-vibe-study'

// 插件依赖的外部服务，**不包含由插件自身挂载的 learning**
export const inject = ['commands', 'skills', 'tools', 'agents', 'webServer']

// 由 Loader 校验并补默认值：只在入口做一次校验，LearningService 内不再重复声明 static Config
export const Config = learningConfigSchema

const entry = {
    name,
    inject,
    Config,
    apply: async function apply(ctx: Context, config?: Record<string, unknown>): Promise<void> {
        const fiber = await ctx.plugin(LearningService, (config ?? {}) as never)
        await fiber
    },
}

// Loader 的 unwrapExports 优先取 exports.default：对象形式 {apply, inject, Config} 由 Cordis resolve 为普通插件函数
export default entry
