// 工具卡片与交互弹窗里固定文案的双语映射：前端对后端推来的字符串按当前语言再翻译一次，
// 保证切换语言后新出现的交互卡片与聊天记录工具标题使用对应语言。

import type {DvsResolvedLanguage} from './language.ts'

const PAIRS: readonly [string, string][] = [
    // 工具 presentCall 标题
    ['分配工件', 'Allocate artifact'],
    ['呈现课件', 'Present artifact'],
    ['读取作答结果', 'Get run outcome'],
    ['保存批改反馈', 'Save feedback'],
    ['读取大纲', 'Get outline'],
    ['更新大纲', 'Update outline'],
    ['更新工件绑定', 'Update artifact binding'],
    ['更新大纲 Workflow', 'Update outline workflow'],
    ['标记分组已提议小测', 'Mark group quizzed'],
    ['激活大纲', 'Activate outline'],
    ['询问下一步', 'Ask next step'],
    ['读取复习计划', 'Get review plan'],
    ['更新复习计划', 'Update review plan'],
    ['领取复习期次', 'Claim review round'],
    ['领取临时复习', 'Claim temporary review'],
    ['绑定复习工件', 'Bind review artifact'],
    ['绑定临时复习工件', 'Bind temporary review artifact'],
    ['转正临时复习期次', 'Adopt temporary review round'],
    ['筛选笔记', 'Filter notes'],
    ['读取笔记', 'Read note'],
    ['更新笔记', 'Update note'],

    // 交互确认与 ask_next_step 固定文案
    ['确认', 'Confirm'],
    ['取消', 'Cancel'],
    ['允许本次写入', 'Allow this write'],
    ['放弃本次写入', 'Cancel this write'],
    ['走这条支线', 'Take this branch'],
    ['继续这条支线', 'Continue this branch'],
    ['进入下一节', 'Next lesson'],
    ['回主线', 'Back to main line'],
    ['结束这门课', 'Finish this course'],
    ['没有后续课时了', 'No further lessons'],
    ['提问', 'Ask'],
    ['写下来，我针对这个问题讲', 'Write your question below'],
    ['接下来', 'Next step'],
    ['有什么想问的？', 'Any questions?'],
    ['把问题写在这里，然后点「提问」', 'Write your question here, then click Ask'],
    ['先看上面那段批改：还有想问的就写下来，我会针对它讲；觉得懂了就到这儿。', 'Read the grading above first. Write any questions below and I will explain them; if you are ready, continue from here.'],
    ['先看上面那段批改：还有想问的就写下来，我会针对它讲，并从这一节为你岔出一条支线；觉得懂了就继续往前走。', 'Read the grading above first. Write any questions below to branch a side lesson from here, or move forward when you are ready.'],
]

const ZH_TO_EN = new Map(PAIRS)
const EN_TO_ZH = new Map(PAIRS.map(([zh, en]) => [en, zh] as const))

export function translateFixedLabel(text: string, target: DvsResolvedLanguage): string {
    return (target === 'en' ? ZH_TO_EN.get(text) : EN_TO_ZH.get(text)) ?? text
}

// 带变量插值的固定句式
export function translateDynamicLabel(text: string, target: DvsResolvedLanguage): string {
    const direct = translateFixedLabel(text, target)
    if (direct !== text) return direct

    if (target === 'en') {
        let m = /^「(.*)」讲完了，接下来怎么走？$/u.exec(text)
        if (m !== null) return `Finished "${m[1]}" — what next?`
        m = /^结束「(.*)」？$/u.exec(text)
        if (m !== null) return `Finish "${m[1]}"?`
        m = /^结束本课并进入下一课「(.*)」？$/u.exec(text)
        if (m !== null) return `Finish this lesson and move to next lesson "${m[1]}"?`
        m = /^更新笔记「(.*)」？$/u.exec(text)
        if (m !== null) return `Update note "${m[1]}"?`
        m = /^支线：(.*)$/u.exec(text)
        if (m !== null) return `Branch: ${m[1]}`
        m = /^下一节：(.*)$/u.exec(text)
        if (m !== null) return `Next: ${m[1]}`
        m = /^回主线：(.*)$/u.exec(text)
        if (m !== null) return `Main line: ${m[1]}`
        if (text.startsWith('**本次批改：') && text.endsWith('**\n\n')) {
            return '**Grading: ' + text.slice('**本次批改：'.length, -4).replace(' 分 · ', ' pts · ') + '**\n\n'
        }
        return text
    }

    let m = /^Finished "(.*)" — what next\?$/u.exec(text)
    if (m !== null) return `「${m[1]}」讲完了，接下来怎么走？`
    m = /^Finish "(.*)"\?$/u.exec(text)
    if (m !== null) return `结束「${m[1]}」？`
    m = /^Finish this lesson and move to next lesson "(.*)"\?$/u.exec(text)
    if (m !== null) return `结束本课并进入下一课「${m[1]}」？`
    m = /^Update note "(.*)"\?$/u.exec(text)
    if (m !== null) return `更新笔记「${m[1]}」？`
    m = /^Branch: (.*)$/u.exec(text)
    if (m !== null) return `支线：${m[1]}`
    m = /^Next: (.*)$/u.exec(text)
    if (m !== null) return `下一节：${m[1]}`
    m = /^Main line: (.*)$/u.exec(text)
    if (m !== null) return `回主线：${m[1]}`
    return text
}
