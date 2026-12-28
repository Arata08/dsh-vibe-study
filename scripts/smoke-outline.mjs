// 大纲树纯布局层冒烟：跑在 TypeScript 源码上（Node >= 24 原生类型擦除），不依赖 DSH 宿主
import assert from 'node:assert/strict'
import {projectOutlineTree} from '../src/frontend/outlineTree.ts'

const results = []
async function check(name, fn) {
    try {
        await fn()
        results.push([name, true])
    } catch (error) {
        results.push([name, false])
        console.error(`✗ ${name}\n`, error)
    }
}

const lesson = (id, title) => ({id, kind: 'lesson', title})
const outlineOf = (tree) => ({
    id: 'outline-1',
    title: 'RAG 检索：从零搭建全链路工程',
    tree,
    artifactBindings: {},
    workflow: {phase: 'learning', currentLessonId: null, completedLessonIds: [], quizzedGroupIds: []},
    revision: 1,
    lastWriterSessionId: null,
})

const baseTree = [
    {id: 'g1', kind: 'group', title: '基础与召回', children: ['l1', 'l2', 'l3', 'l4', 'l5'].map(id => lesson(id, `第${id.slice(1)}课`))},
    {id: 'g2', kind: 'group', title: '融合、排序与交付', children: ['l6', 'l7', 'l8', 'l9'].map(id => lesson(id, `第${id.slice(1)}课`))},
]
const outline = outlineOf(baseTree)
const yOf = (layout, id) => layout.pos.get(id).y
const xOf = (layout, id) => layout.pos.get(id).x

await check('布局（截图场景）：基础与召回折叠、融合与排序交付展开时，第二个组排在第一组下方，且同组课时横向排开', () => {
    const layout = projectOutlineTree(outline, new Set(['g1']))
    // 两张分组卡不在同一行：g2 在 g1 下面
    assert.ok(yOf(layout, 'g2') > yOf(layout, 'g1'), '融合、排序与交付应排在基础与召回下方')
    assert.equal(xOf(layout, 'g2'), xOf(layout, 'g1'), '不同组纵向排列时左端对齐')
    // 同组课时：与所属分组卡同一行，从左往右按序
    const y = yOf(layout, 'g2')
    const xs = ['g2', 'l6', 'l7', 'l8', 'l9'].map(id => { assert.equal(yOf(layout, id), y, `${id} 应与所属组同一行`); return xOf(layout, id) })
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1], '组卡与同组课时应按序从左到右')
    // 分组框不重叠且 g2 框完全在 g1 框下方
    const box = (key) => layout.groups.find(g => g.key === key)
    assert.ok(box('g2').top >= box('g1').top + box('g1').height, 'g2 分组框应在 g1 分组框下面')
    assert.ok(box('g2').left + box('g2').width >= xs[xs.length - 1] + 100 - 1, '分组框应包住最右一张课时卡')
})

await check('布局：全部展开后基础与召回的 5 个课时横向排开，第二个组整体排在第一组下方', () => {
    const layout = projectOutlineTree(outline, new Set())
    const row1 = ['g1', 'l1', 'l2', 'l3', 'l4', 'l5'].map(id => ({id, x: xOf(layout, id), y: yOf(layout, id)}))
    assert.deepEqual([...new Set(row1.map(p => p.y))].length, 1, '基础与召回组卡及其 5 个课时应在同一行')
    for (let i = 1; i < row1.length; i++) assert.ok(row1[i].x > row1[i - 1].x, '同组课时按顺序从左往右')
    assert.ok(yOf(layout, 'g2') > row1[0].y, '第二组应在第一组下方')
    const row2 = ['g2', 'l6', 'l7', 'l8', 'l9'].map(id => ({id, x: xOf(layout, id), y: yOf(layout, id)}))
    assert.equal(new Set(row2.map(p => p.y)).size, 1, '融合、排序与交付组卡及其 4 个课时应在同一行')
    for (let i = 1; i < row2.length; i++) assert.ok(row2[i].x > row2[i - 1].x, '同组课时按顺序从左往右')
})

await check('布局：没有归组的根级课时仍横向同排，分组从其下方另起一条纵向带', () => {
    const tree = [lesson('r1', '导论'), lesson('r2', '总览'), {id: 'g', kind: 'group', title: '第一组', children: [lesson('a1', '课一'), lesson('a2', '课二')]}, {id: 'gB', kind: 'group', title: '第二组', children: [lesson('b1', '课三')]}]
    const layout = projectOutlineTree(outlineOf(tree), new Set())
    assert.equal(yOf(layout, 'r1'), yOf(layout, 'r2'))
    assert.ok(xOf(layout, 'r2') > xOf(layout, 'r1'))
    assert.ok(yOf(layout, 'g') > yOf(layout, 'r1'), '分组应排在根级课时行下方')
    assert.ok(yOf(layout, 'gB') > yOf(layout, 'g'), '第二组应排在第一组下方')
    assert.equal(yOf(layout, 'g'), yOf(layout, 'a1'))
    assert.equal(yOf(layout, 'gB'), yOf(layout, 'b1'))
})

await check('布局：组内嵌套子分组时，子分组各自纵向叠放，子分组内部的课时仍横向排列', () => {
    const tree = [{id: 'rootG', kind: 'group', title: '总分组', children: [
        {id: 'sub1', kind: 'group', title: '子组一', children: [lesson('s1a', '甲'), lesson('s1b', '乙')]},
        {id: 'sub2', kind: 'group', title: '子组二', children: [lesson('s2a', '丙'), lesson('s2b', '丁')]},
    ]}]
    const layout = projectOutlineTree(outlineOf(tree), new Set())
    assert.ok(yOf(layout, 'sub2') > yOf(layout, 'sub1'), '子组二应在子组一下方')
    assert.equal(yOf(layout, 'sub1'), yOf(layout, 's1a'))
    assert.equal(yOf(layout, 'sub1'), yOf(layout, 's1b'))
    assert.ok(xOf(layout, 's1b') > xOf(layout, 's1a'))
    assert.equal(yOf(layout, 'sub2'), yOf(layout, 's2a'))
    assert.equal(yOf(layout, 'sub2'), yOf(layout, 's2b'))
    assert.ok(xOf(layout, 's2b') > xOf(layout, 's2a'))
    assert.equal(xOf(layout, 'sub1'), xOf(layout, 'sub2'), '并列子分组应左对齐')
})

for (const [name, ok] of results) console.log(`${ok ? '✓' : '✗'} ${name}`)
const failed = results.filter(([, ok]) => !ok).length
console.log(failed === 0 ? `大纲布局冒烟通过（${results.length} 项）` : `大纲布局冒烟失败：${failed}/${results.length} 项`)
process.exit(failed === 0 ? 0 : 1)
