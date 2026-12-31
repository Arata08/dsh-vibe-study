import type {Context} from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-skill'

const DESCRIPTION_ZH = '创作 DVS 课程工件（lesson / review / quiz）的规范。工件 = 自含 HTML（内联 JS/CSS），幻灯片式讲学 + 可视化 + 即时小题；结果经系统注入的 window.DVS.submit(anyJsonValue) 提交为不透明 JSON：记录题目与真实作答、附确定答案/正确情况与足够判阅上下文，不输出最终分数。'

const CONTENT_ZH = `# 关于课程工件的创作

创作 DVS 课程工件的规范。工件 = 一个自含 HTML 文件（内联 JS/CSS）；
服务器会统一注入基础主题样式与提交桥 window.DVS。

## 结构：课本 + 附着
- 课本：幻灯片式逐页讲学。每页必须可视化（图/表/动画/交互演示），把概念讲明白；页间有连贯叙事。
  页面中可结合「答案确定的即时小题」（工件内即时判定）。
- 附着：课本结束后，附随堂小题或课后作业——可为确定题（即时判定），也可为主观题（收集原文，不判定）。

## 提交（不透明 JSON）
结束页收集全部作答，调 window.DVS.submit(anyJsonValue) 提交。
anyJsonValue 是任意 JSON 值（对象/数组/原始值/null 均可），DVS 不规定结构：
- 记录题目与真实作答（原文）；
- 有确定答案时附答案/正确情况（正确与否、期望答案、实际作答）；
- 带足上下文，使模型脱离 lesson 也能独立判阅；
- **不要**输出最终分数、总分或任何评分字段。

## 运行环境
工件在沙箱化的不透明源中运行：localStorage、sessionStorage、cookie 与 IndexedDB 均不可用（访问会抛错），不得依赖它们保存进度；需要的状态放在页面内存里。
提交桥 window.DVS 只在 Run 页面中存在；只读预览中不存在，调用前先判断。

## 落盘
1. 调用 allocate_artifact(kind) 取得 artifact_id 与 path，不要自己编造 ID 或计算哈希。
2. 用通用的文件写入工具把完整 HTML 一次写到该 path。
3. 之后需要修改时，用文件编辑工具就地改该 index.html；artifact_id 不变，已开始的 Run 不受影响。
4. 由学习会话的主代理绑定并 present；若你是创作子代理，在最终回复里报告 artifact_id。`

const DESCRIPTION_EN = 'Authoring specification for DVS course artifacts (lesson / review / quiz). An artifact = self-contained HTML (inline JS/CSS) with slide-style teaching + visuals + inline checks; results are submitted via injected window.DVS.submit(anyJsonValue) as opaque JSON: record questions and real answers, attach known answers/correctness and grading context, and do NOT output a final score.'

const CONTENT_EN = `# Authoring DVS course artifacts

Specification for DVS course artifacts. An artifact is a single self-contained HTML file (inline JS/CSS); the server injects base theme styles and the window.DVS submission bridge.

## Structure: courseware + attached exercises
- Courseware: slide-by-slide teaching. Every slide must include a visualization (diagram/chart/animation/interactive demo) that explains the concept clearly, with a coherent narrative across slides. Slides may include inline questions with definite answers (checked inside the artifact).
- Attached exercises: after the courseware ends, include in-class practice or homework — either definite-answer questions (checked immediately) or open-ended questions (collect raw text without judging).

## Submission (opaque JSON)
On the final slide, gather all answers and call window.DVS.submit(anyJsonValue).
anyJsonValue can be any JSON value (object/array/primitive/null); DVS does not prescribe a schema:
- Record questions and the user's actual answers (verbatim);
- When a definite answer exists, include correctness and expected vs. actual answer;
- Include enough context for the model to grade independently of the lesson code;
- **Do NOT** output a final score, total score, or any grading field.

## Runtime environment
Artifacts run in a sandboxed opaque origin: localStorage, sessionStorage, cookies, and IndexedDB are unavailable (they throw). Do not rely on them to persist progress; keep state in page memory.
The window.DVS bridge only exists on Run pages, not read-only previews — check before calling.

## Language
- Write slide copy, questions, and inline feedback in English.

## Persisting files
1. Call allocate_artifact(kind) to get artifact_id and path — never invent IDs or compute hashes.
2. Write the complete HTML in one shot to that path using the generic file-writing tool.
3. For later edits, edit that index.html in place with the file-edit tool; artifact_id stays unchanged and started Runs are unaffected.
4. The main agent of the learning session binds and presents it; if you are an authoring subagent, report artifact_id in your final reply.`

export function courseAuthoringSkillFor(language: 'zh' | 'en') {
  return language === 'en'
    ? {name: 'course-authoring', description: DESCRIPTION_EN, whenToUse: 'Read before authoring any DVS lesson / review / quiz artifact.', source: 'custom' as const, content: CONTENT_EN}
    : {name: 'course-authoring', description: DESCRIPTION_ZH, whenToUse: '创作 DVS 课程 / 复习 / 小测工件前必读。', source: 'custom' as const, content: CONTENT_ZH}
}

// 将课程工件创作 skill 注册到运行时 registry，正文直接内联，不使用目录
// 传入 getLanguage 时，切换语言会先注销旧技能再按新语言重注册（返回值的 disposer 内部做同样清理）
export function installCourseAuthoringSkill(ctx: Context, getLanguage?: () => 'zh' | 'en'): void {
  let current: 'zh' | 'en' = getLanguage?.() ?? 'zh'
  let dispose = ctx.skills.register(courseAuthoringSkillFor(current))

  if (getLanguage !== undefined) {
    const onVolatile = (paths: readonly (readonly string[])[]): void => {
      if (!paths.some(path => path[0] === 'language')) return
      const next = getLanguage()
      if (next === current) return
      current = next
      dispose()
      dispose = ctx.skills.register(courseAuthoringSkillFor(current))
    }
    ctx.on('loader/volatile-update' as never, onVolatile as never)
  }

  ctx.effect(() => () => dispose(), 'dvs: course-authoring skill')
}
