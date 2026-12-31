// 冒烟：只覆盖不依赖 DSH 宿主就能验证、又最容易悄悄坏掉的关键契约。跑在 lib 构建产物上：pnpm build && pnpm smoke

import assert from 'node:assert/strict'
import {mkdtemp, readFile, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Context} from '@deepseek-ai/cordis'
import LearningService from '../lib/core/index.js'
import {dvsLearningProjection} from '../lib/core/projection.js'
import {renderSnapshot} from '../lib/core/prompt.js'
import {presentSessionTitle, renderPresentInstruction, resolveArtifactOwner} from '../lib/core/panel-intent.js'
import {installLearningRoutes} from '../lib/the-so-called-backend/index.js'
import {getWorkspaceCwdOrNullByItsHashId, recordWorkspaceHashIdByGeneratingItFromItsCwd} from '../lib/the-so-called-backend/workspace-hash-id-related.js'
import {installLearningTools} from '../lib/tool/index.js'
import {generateWorkspaceHashIdOf} from '../lib/util/identifiers.js'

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

const ws = await mkdtemp(join(tmpdir(), 'dvs-ws-'))
const ctx = new Context()
await ctx.plugin(LearningService, {dataDir: await mkdtemp(join(tmpdir(), 'dvs-data-'))})
const learning = ctx.learning
assert.ok(learning !== undefined, '学习服务未能挂载')

// ---会话投影：插件记录的折叠---

const record = (type, data) => ({type: `plugin:dsh-vibe-study/${type}`, ignorable: true, seq: 0, time: 0, data})
const fold = (events, header, inheritedEventCount) => events.reduce((state, event) => dvsLearningProjection.apply(state, event), dvsLearningProjection.init(header, inheritedEventCount))
const viewOf = (events, header, inheritedEventCount) => dvsLearningProjection.wire.view(fold(events, header, inheritedEventCount))

await check('投影：进入单向、纲目后写后得、子代理与答疑归属只认第一条', () => {
    assert.deepEqual(viewOf([]), {entered: false, activeOutlineId: null, delegatedFrom: null, tutoredFrom: null})
    assert.deepEqual(viewOf([record('enter', {}), record('change-outline', {outlineId: 'a'}), record('change-outline', {outlineId: null}), record('enter', {})]), {entered: true, activeOutlineId: null, delegatedFrom: null, tutoredFrom: null})
    assert.equal(viewOf([record('delegate', {rootSessionId: 'r1'}), record('delegate', {rootSessionId: 'r2'})]).delegatedFrom, 'r1')
    assert.equal(viewOf([record('tutor', {rootSessionId: 't1'}), record('tutor', {rootSessionId: 't2'})]).tutoredFrom, 't1')
    assert.equal(viewOf([record('tutor', {rootSessionId: 't1'})]).entered, false)
})

await check('投影：非 ignorable、非本插件或载荷无效的事件一律忽略', () => {
    assert.equal(viewOf([{type: 'plugin:dsh-vibe-study/enter', data: {}}]).entered, false)
    assert.equal(viewOf([record('change-outline', {outlineId: 42})]).activeOutlineId, null)
    assert.equal(viewOf([{type: 'feedback/record', ignorable: true, data: {text: 'x'}}]).entered, false)
})

// ---官方 sidechat（origin: 'side'）的继承边界与答疑角色---

await check('投影：官方 sidechat fork 跳过继承前缀里的父会话进入/归属，只认 session/end-seed 之后的自有记录', () => {
    const seededHeader = {id: 'child-side', isSeeded: true, origin: 'side', parentSession: 'root-1'}
    // 按宿主 buildForkSeed 规则构造：父前缀 [0..k]，end-seed 位于 seq = k+1，inheritedEventCount = endSeed.seq
    const makeForkLog = (inheritedEvents, ownEvents = []) => {
        const prefix = inheritedEvents.map((e, seq) => ({...e, seq}))
        const endSeed = {type: 'session/end-seed', seq: prefix.length, time: 0, data: {inherited: true}}
        const cut = endSeed.seq
        const all = [...prefix, endSeed, ...ownEvents.map((e, i) => ({...e, seq: cut + 1 + i}))]
        return {events: all, cut}
    }

    // 1) 从已进入学习的主会话 /side 出来（未打 tutor 标记）：不能继承 entered=true 变成第二个根学习会话
    const plainLog = makeForkLog([record('enter', {}), record('change-outline', {outlineId: 'math'})])
    const plainSideState = viewOf(plainLog.events, seededHeader, plainLog.cut)
    assert.equal(plainSideState.entered, false, '未打标记的 /side 不应继承 entered')
    assert.equal(plainSideState.tutoredFrom, null)
    assert.equal(plainSideState.activeOutlineId, 'math')

    // 2) 打上 tutor 标记后：tutoredFrom 落定，audienceOf 认它为 tutor，且 entered 在线缆值里恒为 false
    const markedLog = makeForkLog([record('enter', {}), record('change-outline', {outlineId: 'math'})], [record('tutor', {rootSessionId: 'root-1'})])
    const markedEvents = markedLog.events
    const markedTutor = viewOf(markedEvents, seededHeader, markedLog.cut)
    assert.equal(markedTutor.tutoredFrom, 'root-1')
    assert.equal(markedTutor.entered, false)
    assert.equal(markedTutor.activeOutlineId, 'math')

    // audienceOf 对标记后的 origin:'side' 子会话判为只读 tutor（不是 root 也不是 author）。
    // smoke 的裸 Context 没挂 sessionProjections 服务，这里挂一个按宿主 buildCell 同款方式折叠的替身 projection：
    // 先取全量 snapshotEvents() 交给 init(header, inheritedEventCount)，由投影自身跳过继承前缀
    const savedProjection = learning.projection
    learning.projection = {
        stateOf: session => session.snapshotEvents().reduce((state, event) => dvsLearningProjection.apply(state, event), dvsLearningProjection.init(session.header, session.inheritedEventCount ?? 0)),
    }
    try {
        const fakeTutorAgent = {
            id: 'child-side',
            session: {
                header: {id: 'child-side', isSeeded: true, origin: 'side', parentSession: 'root-1'},
                inheritedEventCount: markedLog.cut,
                snapshotEvents: () => markedEvents,
            },
        }
        assert.equal(learning.audienceOf(fakeTutorAgent), 'tutor')
        const plainMarkedSourceLog = makeForkLog([record('enter', {})])
        const fakePlainSideAgent = {
            id: 'plain-side',
            session: {
                header: {id: 'plain-side', isSeeded: true, origin: 'side', parentSession: 'root-1'},
                inheritedEventCount: plainMarkedSourceLog.cut,
                snapshotEvents: () => plainMarkedSourceLog.events,
            },
        }
        assert.equal(learning.audienceOf(fakePlainSideAgent), 'none')

        // 3) 从 tutor 会话再 /side 分叉：继承前缀里有父会话的 tutor 记录，子会话不能继承 tutoredFrom
        const secondGenLog = makeForkLog([record('tutor', {rootSessionId: 'root-1'})])
        const tutorSessionEvents = secondGenLog.events
        const secondGenUnmarked = viewOf(tutorSessionEvents, seededHeader, secondGenLog.cut)
        assert.equal(secondGenUnmarked.tutoredFrom, null, 'tutor 的普通 /side 分叉不能继承 tutoredFrom')
        assert.equal(learning.audienceOf({id: 'second-gen', session: {header: seededHeader, inheritedEventCount: secondGenLog.cut, snapshotEvents: () => tutorSessionEvents}}), 'none')
    } finally {
        learning.projection = savedProjection
    }

    const secondGenMarkedLog = makeForkLog([record('tutor', {rootSessionId: 'root-1'})], [record('tutor', {rootSessionId: 'root-1'})])
    const secondGenMarked = viewOf(secondGenMarkedLog.events, seededHeader, secondGenMarkedLog.cut)
    assert.equal(secondGenMarked.tutoredFrom, 'root-1')
})

await check('投影：多代 fork 含多个祖先 session/end-seed 时按 inheritedEventCount 精确跳过继承前缀', () => {
    // 第 1 代：root -> gen1（seq 0: enter, seq 1: endSeed, seq 2: tutor）
    // 第 2 代：从 gen1 再 fork -> gen2（继承 seq 0..2，追加 seq 3: endSeed -> inheritedEventCount = 4；seq 4 起才是 gen2 自有事件）
    const endSeed1 = {type: 'session/end-seed', seq: 1, time: 0, data: {inherited: true}}
    const endSeed2 = {type: 'session/end-seed', seq: 3, time: 0, data: {inherited: true}}
    const inheritedPrefix = [record('enter', {}), endSeed1, record('tutor', {rootSessionId: 'root-1'}), endSeed2]
    assert.equal(inheritedPrefix.length, 4)

    // 未打新标记：不能继承第 1 代的 enter 或 tutor
    const gen2Unmarked = viewOf(inheritedPrefix, {isSeeded: true}, 4)
    assert.deepEqual(gen2Unmarked, {entered: false, activeOutlineId: null, delegatedFrom: null, tutoredFrom: null})

    // 打了新 tutor 标记（记在第 4 条即 seq 4 之后）：只认自有标记
    const gen2Marked = viewOf([...inheritedPrefix, record('tutor', {rootSessionId: 'root-2'})], {isSeeded: true}, 4)
    assert.equal(gen2Marked.tutoredFrom, 'root-2')
    assert.equal(gen2Marked.entered, false)

    // 非 seeded 会话 inheritedEventCount = 0：一切照常折叠
    const normal = viewOf([record('enter', {}), record('tutor', {rootSessionId: 'root-3'})], {isSeeded: false}, 0)
    assert.equal(normal.tutoredFrom, 'root-3')
    assert.equal(normal.entered, false)
})

await check('工作区 ID 反查 CWD：兼容 DSH 0.3 的 workspace.path 与 DSH 0.4 的 environments.mainDirectory（无 workspace.path 时不抛错）', () => {
    const cwdA = '/tmp/dvs-ws-03'
    const cwdB = '/tmp/dvs-ws-04'
    const cwdC = '/tmp/dvs-ws-04-fallback'
    const envB = 'env-test-b'
    const envC = 'env-test-c'

    // 0.3 形态：记录上直接有 path
    const reg03 = {list: () => [{path: cwdA}]}
    assert.equal(getWorkspaceCwdOrNullByItsHashId({get: name => name === 'workspaceRegistry' ? reg03 : undefined}, generateWorkspaceHashIdOf(cwdA)), cwdA)

    // 0.4 形态：没有 path，只有 defaultEnvironmentId + environments.mainDirectory
    const reg04 = {
        list: () => [{path: undefined, defaultEnvironmentId: envB}, {defaultEnvironmentId: envC}],
        environments: {
            mainDirectory: id => {
                if (id === envB) return cwdB
                throw new Error('environment not found')
            },
            get: id => id === envC ? {resources: [{kind: 'dir', path: cwdC}]} : undefined,
        },
    }
    const fakeCtx04 = {get: name => name === 'workspaceRegistry' ? reg04 : undefined}
    assert.equal(getWorkspaceCwdOrNullByItsHashId(fakeCtx04, generateWorkspaceHashIdOf(cwdB)), cwdB)
    assert.equal(getWorkspaceCwdOrNullByItsHashId(fakeCtx04, generateWorkspaceHashIdOf(cwdC)), cwdC, 'mainDirectory 不可用时退回环境资源列表第一个 dir')
    assert.equal(getWorkspaceCwdOrNullByItsHashId(fakeCtx04, '000000000000'), null, '找不到匹配工作区返回 null 而非抛错')
})

// ---快照文案---

await check('快照：激活纲目只列本纲目的到期复习', () => {
    const text = renderSnapshot({workspaceId: 'w', learningDirExists: true, activeOutlineId: 'math', outlines: [{id: 'math', title: '数学', phase: 'learning', dueReviewCount: 1}], currentLesson: null, dueReviews: [{planId: 'p', lessonId: 'l', lessonTitle: '数学第一课', dueAt: '2026-01-01T00:00:00.000Z'}]})
    assert.ok(text.includes('激活大纲：数学（learning）'))
    assert.ok(text.includes('数学第一课'))
})

// ---工件与 Run---

const HTML_V1 = '<html><head></head><body><h1>第一版</h1></body></html>'
const HTML_V2 = '<html><head></head><body><h1>第二版</h1></body></html>'

const allocated = await learning.allocateArtifact(ws, 'lesson')
const artifactId = allocated.artifactId
await writeFile(allocated.path, HTML_V1)

await check('工件：allocate 给出 16 位随机 hex 与对应路径，两次不重复', async () => {
    assert.match(artifactId, /^[a-f0-9]{16}$/u)
    assert.equal(allocated.path, learning.filesFor(ws).artifactHtml('lesson', artifactId))
    assert.notEqual((await learning.allocateArtifact(ws, 'lesson')).artifactId, artifactId)
})

const run = await learning.obtainDirectRun(ws, 'lesson', artifactId)
await writeFile(allocated.path, HTML_V2)

await check('Run：使用创建时的冻结副本，不受后续编辑影响', async () => {
    assert.equal(await learning.runs.frozenHtml(run), HTML_V1)
    assert.equal(await learning.runs.outcome(run), null)
})

await check('Run：终局只写一次', async () => {
    const extra = await learning.obtainDirectRun(ws, 'lesson', artifactId)
    const first = await learning.finishRun(extra, {state: 'completed', payload: {a: 1}})
    const second = await learning.finishRun(extra, {state: 'aborted'})
    assert.equal(first.alreadyFinished, false)
    assert.equal(second.alreadyFinished, true)
    assert.equal(second.outcome.state, 'completed')
})

await check('Run：别的进程留下的未终结 Run 读取时判为 aborted', async () => {
    const stale = await learning.obtainDirectRun(ws, 'lesson', artifactId)
    await writeFile(learning.filesFor(ws).runBootFile('lesson', artifactId, stale.runId), JSON.stringify({bootId: 'another-process'}))
    const outcome = await learning.runs.outcome(stale)
    assert.equal(outcome?.state, 'aborted')
    assert.ok(JSON.parse(await readFile(learning.filesFor(ws).outcomeFile('lesson', artifactId, stale.runId), 'utf8')).state === 'aborted')
})

// ---大纲：多会话修订与会话内呈现的情境---

const sessionA = {id: 'session-a'}
const sessionB = {id: 'session-b'}
const draft = await learning.normalizeOutline(ws, {title: '终端入门', tree: [{kind: 'lesson', title: '第一课'}, {kind: 'lesson', title: '第二课'}]}, null)
const [lesson1, lesson2] = draft.tree.map(node => node.id)
const savedByA = await learning.saveOutline(ws, draft, sessionA)

await check('大纲：写入递增修订号并记下写入会话', () => {
    assert.equal(savedByA.revision, 1)
    assert.equal(savedByA.lastWriterSessionId, 'session-a')
})

learning.markOutlineSeen(sessionB, ws, savedByA)
const advancedByB = await learning.updateOutlineWorkflow(ws, draft.id, 'learning', lesson1, sessionB)

await check('大纲：其他会话推进后，旧视角的写入被拒绝并要求先 get_outline', async () => {
    assert.equal(advancedByB.revision, 2)
    await assert.rejects(learning.updateOutlineWorkflow(ws, draft.id, 'qa', null, sessionA), error => error.message.includes('get_outline') && error.message.includes('session-b'))

    learning.markOutlineSeen(sessionA, ws, advancedByB)
    assert.equal((await learning.updateOutlineWorkflow(ws, draft.id, 'qa', null, sessionA)).revision, 3)
})

await check('快照：激活大纲被其他会话修改时提示以快照为准', () => {
    const text = renderSnapshot({workspaceId: 'w', learningDirExists: true, activeOutlineId: draft.id, outlines: [{id: draft.id, title: '终端入门', phase: 'qa', dueReviewCount: 0}], currentLesson: null, dueReviews: [], staleOutline: {writerSessionId: 'session-b', seenRevision: 1, revision: 3}})
    assert.ok(text.includes('会话 session-b') && text.includes('以本快照为准'))
})

await check('会话内呈现：按归属与会话大纲给出正常流程或回看', async () => {
    const lessonArtifact = await learning.allocateArtifact(ws, 'lesson')
    await writeFile(lessonArtifact.path, HTML_V1)
    await learning.updateOutlineWorkflow(ws, draft.id, 'learning', lesson2, null)
    await learning.updateOutlineArtifactBinding(ws, draft.id, lesson2, lessonArtifact.artifactId, null)

    const owner = resolveArtifactOwner('lesson', lessonArtifact.artifactId, await learning.listOutlines(ws), [], {rounds: []})
    assert.equal(owner.role, 'lesson')
    assert.equal(owner.lessonId, lesson2)

    const base = {kind: 'lesson', title: '第二课', path: lessonArtifact.path, owner, runs: []}
    const current = renderPresentInstruction({...base, session: {activeOutlineId: draft.id, activated: true, knowsOutline: false}})
    assert.ok(current.includes('第 2 课「第二课」') && current.includes('正常课程流程') && current.includes('已为本次呈现'))
    assert.ok(current.includes(`请先调用 get_outline(outline_id='${draft.id}')`) && current.includes('当前正是这一课'))
    assert.equal(current.split('第 2 课「第二课」').length, 2)

    const known = renderPresentInstruction({...base, session: {activeOutlineId: draft.id, activated: false, knowsOutline: true}})
    assert.ok(!known.includes('get_outline') && known.includes('请调用 present_artifact'))

    const elsewhere = renderPresentInstruction({...base, session: {activeOutlineId: 'other-outline', activated: false, knowsOutline: true}})
    assert.ok(elsewhere.includes('只是回看') && !elsewhere.includes('正常课程流程'))

    assert.equal(presentSessionTitle('lesson', '第二课', owner), '学习 · 第 2 课「第二课」')
})

await check('复习计划：刚立下时按半小时到一小时的学习步到期，而非几分钟后', async () => {
    const minutesUntil = prepared => (Date.parse(prepared.dueAt) - Date.now()) / 60000
    const good = minutesUntil(await learning.createReviewPlan(ws, {outlineId: draft.id, lessonId: lesson1, rating: 'good'}))
    const again = minutesUntil(await learning.createReviewPlan(ws, {outlineId: draft.id, lessonId: lesson1, rating: 'again'}))

    assert.ok(good > 55 && good <= 61, `good 应约 1 小时后到期，实际 ${good.toFixed(1)} 分钟`)
    assert.ok(again > 25 && again <= 31, `again 应约 30 分钟后到期，实际 ${again.toFixed(1)} 分钟`)
})

await check('会话内呈现：当前课程已过呈现阶段时按回看处理，且不称其为历史工件', async () => {
    await learning.updateOutlineWorkflow(ws, draft.id, 'qa', lesson2, null)

    const owner = resolveArtifactOwner('lesson', (await learning.readOutline(ws, draft.id)).artifactBindings[lesson2], await learning.listOutlines(ws), [], {rounds: []})
    const text = renderPresentInstruction({kind: 'lesson', title: '第二课', path: 'x', owner, runs: [], session: {activeOutlineId: draft.id, activated: false, knowsOutline: true}})
    assert.ok(text.includes('已过呈现阶段（qa）') && !text.includes('历史或非当前') && !text.includes('正常课程流程'))
})

// ---HTTP 路由：用替身 webServer 挂在真实 http 服务上---

let routeHandler
const routeCtx = {effect: fn => fn(), webServer: {register: route => { routeHandler = route.handler; return () => {} }}, logger: {info() {}, warn() {}}, get: () => undefined}
installLearningRoutes(routeCtx, learning)

const server = createServer((req, res) => routeHandler(req, res))
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`

recordWorkspaceHashIdByGeneratingItFromItsCwd(ws)
const wsId = generateWorkspaceHashIdOf(ws)
const runPath = `/learning/${wsId}/lessons/${artifactId}/runs/${run.runId}`

await check('路由：Run 页面带 CSP sandbox，内容为冻结副本并注入提交桥', async () => {
    const response = await fetch(`${origin}${runPath}/index.html`)
    const body = await response.text()
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox allow-scripts/u)
    assert.ok(body.includes('第一版') && body.includes('/learning/bridge.js'))
})

await check('路由：只读预览必须带有效预览钥', async () => {
    const summary = (await learning.listArtifacts(ws, 'lesson')).find(item => item.artifactId === artifactId)
    assert.ok(summary?.previewUrl.includes('?k='))
    assert.equal((await fetch(`${origin}/learning/${wsId}/lessons/${artifactId}/index.html`)).status, 403)
    assert.equal((await fetch(`${origin}/learning/${wsId}/lessons/${artifactId}/index.html?k=${'0'.repeat(32)}`)).status, 403)

    const ok = await fetch(`${origin}${summary.previewUrl}`)
    assert.equal(ok.status, 200)
    assert.ok((await ok.text()).includes('第二版'))
})

await check('路由：Run 提交接受不透明源的跨源预检与提交', async () => {
    const preflight = await fetch(`${origin}${runPath}/submit`, {method: 'OPTIONS'})
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*')

    const submitted = await fetch(`${origin}${runPath}/submit`, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'null'}, body: JSON.stringify({answer: 1})})
    assert.equal(submitted.status, 200)
    assert.equal(submitted.headers.get('access-control-allow-origin'), '*')
    assert.equal((await learning.runs.outcome(run))?.state, 'completed')
})

await check('路由：学习 API 写请求缺 X-DVS 头或被标为跨站时拒绝', async () => {
    const body = JSON.stringify({workspaceId: wsId, category: 'lessons', artifactId})
    assert.equal((await fetch(`${origin}/learning/api/runs`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body})).status, 403)
    assert.equal((await fetch(`${origin}/learning/api/notes`, {headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403)
    assert.equal((await fetch(`${origin}/learning/api/runs`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-DVS': '1'}, body})).status, 200)
})

server.close()

// ---工具：按会话角色声明，参数错误改写为中文---

const tools = new Map()
const guards = []
const listeners = new Map()
let deniedNames = []
// 0.3.0 起工具没有 when 条件：可见范围由各代理的作用域限制表达，越权调用由守卫兜底
const fakeAgent = {id: 's1', session: {header: {cwd: ws}}, ctx: {tools: {restrict: filter => { deniedNames = filter.deny ?? []; return () => { deniedNames = [] } }}}}
const toolCtx = {
    tools: {
        register: def => {
            assert.equal(tools.has(def.name), false, `工具 ${def.name} 被注册了两次`)
            const removed = () => { if (tools.get(def.name) === def) tools.delete(def.name) }
            tools.set(def.name, def)
            return removed
        },
        guard: guard => { guards.push(guard); return () => {} },
    },
    get: name => name === 'agents' ? {list: () => [fakeAgent]} : undefined,
    on: (event, handler) => {
        const set = listeners.get(event) ?? new Set()
        set.add(handler)
        listeners.set(event, set)
        return () => set.delete(handler)
    },
    emit: event => { for (const handler of listeners.get(event) ?? []) handler({}) },
}
const toolInstaller = installLearningTools(toolCtx, learning)
const agent = fakeAgent
const visibleTo = (audience) => {
    const original = learning.audienceOf
    learning.audienceOf = () => audience
    try {
        toolInstaller.refresh()
        return [...tools.keys()].filter(name => !deniedNames.includes(name)).sort()
    } finally {
        learning.audienceOf = original
    }
}
const guardVerdict = (name, audience) => {
    const original = learning.audienceOf
    learning.audienceOf = () => audience
    try {
        return guards[0]({name, agent})
    } finally {
        learning.audienceOf = original
    }
}

await check('工具：未进入学习的会话一个都看不到，创作子代理与答疑子会话只拿只读与创作工具', async () => {
    assert.deepEqual(visibleTo('none'), [])

    const authored = visibleTo('author')
    assert.deepEqual(authored, ['allocate_artifact', 'filter_notes', 'get_note', 'get_outline', 'get_review_plan', 'get_run_outcome'])

    // 答疑子会话只读：能看，但绝不能改
    const tutored = visibleTo('tutor')
    assert.deepEqual(tutored, ['filter_notes', 'get_note', 'get_outline', 'get_run_outcome'])

    // 根学习会话拿全套
    const root = visibleTo('root')
    assert.ok(root.includes('update_outline'))
    assert.ok(root.includes('mark_group_quizzed'))
    assert.ok(root.includes('present_artifact'))
})

await check('工具：tools/change 不会因 register/restrict/dispose 自触发递归（2.1.3 回归）', () => {
    const changeHandlers = new Set()
    const registrations = new Map()
    let registerCalls = 0
    let restrictCalls = 0
    let currentDeny = null
    let emitDepth = 0
    const emitToolsChange = () => {
        emitDepth += 1
        assert.ok(emitDepth < 50, 'tools/change 出现递归')
        try {
            for (const handler of [...changeHandlers]) handler()
        } finally {
            emitDepth -= 1
        }
    }
    const recAgent = {
        id: 's-recursion',
        session: {header: {cwd: ws}},
        ctx: {tools: {
            restrict: filter => {
                restrictCalls += 1
                currentDeny = filter.deny ?? null
                emitToolsChange() // 宿主 ScopedLayers.effect 默认 notify
                return () => { restrictCalls += 1; currentDeny = null; emitToolsChange() }
            },
        }},
    }
    const recCtx = {
        tools: {
            register: def => {
                registerCalls += 1
                registrations.set(def.name, def)
                emitToolsChange() // 宿主 register 也会同步发 tools/change
                return () => { registrations.delete(def.name); emitToolsChange() }
            },
            guard: () => () => {},
        },
        get: name => name === 'agents' ? {list: () => [recAgent]} : undefined,
        on: (event, handler) => {
            if (event !== 'tools/change') return () => {}
            changeHandlers.add(handler)
            return () => changeHandlers.delete(handler)
        },
    }

    const original = learning.audienceOf
    let audience = 'none'
    learning.audienceOf = () => audience
    try {
        const installer = installLearningTools(recCtx, learning)
        assert.equal(registerCalls, 21, '21 个工具只注册一次')
        assert.equal(registrations.size, 21)
        assert.equal(currentDeny?.length, 21, 'none 角色的初始限制应是全部 21 个')

        // 角色从 none 变成 root：refresh 仅撤掉旧 deny 限制，不重复注册工具
        audience = 'root'
        installer.refresh()
        assert.equal(currentDeny, null, 'root 不应保留 deny 限制')
        assert.equal(registerCalls, 21, 'refresh 不应重复注册')

        // 外部再发 tools/change：角色未变，不得再产生 register/restrict 调用
        const callsBefore = registerCalls + restrictCalls
        emitToolsChange()
        emitToolsChange()
        assert.equal(registerCalls + restrictCalls, callsBefore, '稳态 tools/change 应为空操作')

        // 角色再次收紧再放开，仍能正常撤换限制
        audience = 'tutor'
        installer.refresh()
        assert.equal(currentDeny?.length, 17)
        audience = 'root'
        installer.refresh()
        assert.equal(currentDeny, null)
        assert.equal(registerCalls, 21)
        installer.dispose()
    } finally {
        learning.audienceOf = original
    }
})

await check('投影：sessionProjections 未就绪时从会话日志现场折叠，已 enter 的会话仍判为 root', () => {
    const savedProjection = learning.projection
    learning.projection = undefined
    try {
        const enteredSession = {
            header: {id: 'race-entered', cwd: ws},
            inheritedEventCount: 0,
            snapshotEvents: () => [record('enter', {})],
        }
        assert.equal(learning.getCurrentSessionDvsLearningState({session: enteredSession}).entered, true)
        assert.equal(learning.audienceOf({session: enteredSession}), 'root')

        const freshSession = {header: {id: 'race-fresh', cwd: ws}, inheritedEventCount: 0, snapshotEvents: () => []}
        assert.equal(learning.getCurrentSessionDvsLearningState({session: freshSession}).entered, false)
        assert.equal(learning.audienceOf({session: freshSession}), 'none')
    } finally {
        learning.projection = savedProjection
    }
})

await check('工具：角色限制恢复后 tutor 仍看不到写工具', () => {
    const tutored = visibleTo('tutor')
    assert.ok(!tutored.includes('update_outline'))
    assert.ok(tutored.includes('get_outline'))
})

await check('工具：越权调用被守卫拦下，角色对得上的一律放行', async () => {
    assert.equal(guardVerdict('update_outline', 'root'), undefined)
    assert.ok(typeof guardVerdict('update_outline', 'tutor') === 'string')
    assert.ok(typeof guardVerdict('mark_group_quizzed', 'author') === 'string')
    assert.ok(typeof guardVerdict('present_artifact', 'none') === 'string')
    assert.equal(guardVerdict('allocate_artifact', 'author'), undefined)
    assert.equal(guardVerdict('get_outline', 'tutor'), undefined)
    // 不属于 DVS 的工具不受本守卫管辖
    assert.equal(guardVerdict('some_other_plugin_tool', 'none'), undefined)
})

await check('工具：参数校验失败返回中文 error 结果而非抛出英文异常', async () => {
    const execute = tools.get('allocate_artifact').execute
    const unparsable = await execute('{"kind": "les', {agent})
    assert.equal(unparsable.outcome, 'error')
    assert.ok(unparsable.detail.startsWith('参数 JSON 无法解析'))

    const invalid = await execute({kind: 'novel'}, {agent})
    assert.equal(invalid.outcome, 'error')
    assert.ok(invalid.detail.startsWith('参数不符合工具契约'))

    const valid = await execute({kind: 'quiz'}, {agent})
    assert.equal(valid.outcome, 'succeeded')
    assert.match(valid.artifact_id, /^[a-f0-9]{16}$/u)
})

await check('工具：update_outline 的 tree 在模型侧 schema 中显式为 array，不再是无 type 的 annotation-only', () => {
    const definition = tools.get('update_outline')
    assert.equal(definition.parameters.properties.tree.type, 'array')
    assert.equal(definition.parameters.properties.tree.items.type, 'object')
    assert.equal(definition.parameters.properties.tree.items.additionalProperties, true)
    // 强约束在模型侧生效：字符串 tree 会被宿主拒绝并改写为中文错误（不会被当成合法数组）
    assert.ok(Array.isArray(definition.parameters.properties.tree.examples[0]))
})

await check('工具：update_outline 接受正常数组 tree，也兼容模型把 tree 序列化成 JSON 字符串的旧调用', async () => {
    const execute = tools.get('update_outline').execute

    const ok = await execute({outline_id: null, title: '测试大纲', tree: [{kind: 'lesson', title: '第一课'}]}, {agent})
    assert.equal(ok.outcome, 'succeeded')
    assert.equal(ok.outline.title, '测试大纲')
    assert.equal(ok.outline.tree[0].kind, 'lesson')
    assert.equal(ok.outline.tree[0].title, '第一课')

    const nested = await execute({outline_id: null, title: '嵌套大纲', tree: [{kind: 'group', title: '基础篇', children: [{kind: 'lesson', title: '第一课'}]}]}, {agent})
    assert.equal(nested.outcome, 'succeeded')
    assert.equal(nested.outline.tree[0].kind, 'group')
    assert.equal(nested.outline.tree[0].children[0].title, '第一课')

    const stringified = await execute({outline_id: null, title: '字符串树大纲', tree: JSON.stringify([{kind: 'lesson', title: '第一课'}])}, {agent})
    assert.equal(stringified.outcome, 'succeeded')
    assert.equal(stringified.outline.title, '字符串树大纲')
    assert.equal(stringified.outline.tree[0].title, '第一课')

    const badJson = await execute({outline_id: null, title: '坏树', tree: 'not-json'}, {agent})
    assert.equal(badJson.outcome, 'error')
    assert.ok(badJson.detail.includes('tree') || badJson.detail.startsWith('参数不符合工具契约'))

    const wrongShape = await execute({outline_id: null, title: '坏树', tree: {kind: 'lesson', title: '第一课'}}, {agent})
    assert.equal(wrongShape.outcome, 'error')
    assert.ok(wrongShape.detail.includes('tree') || wrongShape.detail.startsWith('参数不符合工具契约'))
})

await check('工具：save_feedback 的 feedback 显式为 object，并兼容字符串化 JSON 对象', async () => {
    const definition = tools.get('save_feedback')
    assert.equal(definition.parameters.properties.feedback.type, 'object')
    assert.equal(definition.parameters.properties.feedback.additionalProperties, true)

    const fbArtifact = await learning.allocateArtifact(ws, 'lesson')
    await writeFile(fbArtifact.path, HTML_V1)
    const fbRun = await learning.obtainDirectRun(ws, 'lesson', fbArtifact.artifactId)
    await learning.finishRun(fbRun, {state: 'completed', payload: {ok: true}})

    const execute = definition.execute
    const saved = await execute({kind: 'lesson', artifact_id: fbArtifact.artifactId, run_id: fbRun.runId, feedback: JSON.stringify({score: 88, comment: '不错'})}, {agent})
    assert.equal(saved.outcome, 'succeeded')
    const stored = await learning.runs.feedback(fbRun)
    assert.deepEqual(stored.payload, {score: 88, comment: '不错'})
})

// ---分组结业：提议小测的时机---

const groupDraft = await learning.normalizeOutline(ws, {title: '分组结业', tree: [{kind: 'group', title: '基础篇', children: [{kind: 'lesson', title: '甲'}, {kind: 'lesson', title: '乙'}]}, {kind: 'lesson', title: '总结'}]}, null)
const groupId = groupDraft.tree[0].id
const [lessonA, lessonB] = groupDraft.tree[0].children.map(node => node.id)
const groupSaved = await learning.saveOutline(ws, groupDraft, null)
const snapshotOf = async () => learning.snapshotLearningWorkspaceState(ws, groupSaved.id)

await check('快照：分组没学完时不该提议小测', async () => {
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'learning', lessonA, null)
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'qa', null, null)
    assert.equal((await snapshotOf()).groupQuizCues, undefined)

    // 甲学完、乙还没学完：分组仍未结业
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'learning', lessonB, null)
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'qa', null, null)
    assert.equal((await snapshotOf()).groupQuizCues, undefined)
})

await check('快照：分组学完时提议一次小测，标记后不再重复', async () => {
    // 乙学完、离开分组去下一课，分组至此结业
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'learning', groupSaved.tree[1].id, null)

    const snapshot = await snapshotOf()
    assert.equal(snapshot.groupQuizCues.length, 1)
    assert.equal(snapshot.groupQuizCues[0].groupId, groupId)
    assert.equal(snapshot.groupQuizCues[0].groupTitle, '基础篇')
    assert.deepEqual([...snapshot.groupQuizCues[0].lessonTitles], ['甲', '乙'])
    assert.ok(renderSnapshot(snapshot).includes('基础篇'))

    await learning.markGroupsQuizzed(ws, groupSaved.id, [groupId], null)
    assert.equal((await snapshotOf()).groupQuizCues, undefined)

    // 标记之后继续推进也不该再冒出来
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'qa', null, null)
    await learning.updateOutlineWorkflow(ws, groupSaved.id, 'completed', null, null)
    assert.equal((await snapshotOf()).groupQuizCues, undefined)
})

// ---笔记：归属的存活与解除---

const noteFolder = await learning.notes.addFolder('笔记测试夹')
const noteOutline = await learning.saveOutline(ws, await learning.normalizeOutline(ws, {title: '带笔记的纲目', tree: [{kind: 'lesson', title: '唯一一课'}]}, null), null)
const keptNote = await learning.notes.addNote({folderId: noteFolder.id, outlineId: noteOutline.id, title: '挂在纲目下', markdown: '正文', tags: ['测试'], access: 'readwrite'})
const otherOutline = await learning.saveOutline(ws, await learning.normalizeOutline(ws, {title: '别的纲目', tree: [{kind: 'lesson', title: '另一课'}]}, null), null)

await check('笔记：删纲目时退化成全局笔记，而不是跟着纲目一起消失', async () => {
    assert.equal(learning.notes.getNote(keptNote.id).outlineId, noteOutline.id)

    // 归属别的纲目时，本纲目看不到它；全局笔记则两边都能看到
    assert.deepEqual(learning.notes.filterForModel(['测试'], otherOutline.id), [])

    await learning.deleteOutline(ws, noteOutline.id)

    const after = learning.notes.getNote(keptNote.id)
    assert.ok(after !== undefined, '笔记不该跟着纲目一起被删掉')
    assert.equal(after.outlineId, null)
    assert.deepEqual(learning.notes.filterForModel(['测试'], otherOutline.id), [keptNote.id])
})

// ---双语 / i18n 回归---

await check('语言：Config schema 默认 language=auto 且支持 .volatile()，设置接口在写入后即时切换 AI 语言与发布 settings 事件', async () => {
    const parsed = (await import('../lib/core/index.js')).learningConfigSchema({})
    assert.equal(parsed.language.get(), 'auto', '默认 language 应为 auto')

    const events = []
    const off = learning.dataChanges.subscribe(change => { if (change.channel === 'settings') events.push(change) })
    try {
        assert.equal(learning.languagePreference(), 'auto')
        const beforeAi = learning.aiLanguage()
        const r1 = await learning.setLanguagePreference('en')
        assert.equal(r1.ok, true)
        assert.equal(learning.languagePreference(), 'en')
        assert.equal(learning.aiLanguage(), 'en')
        assert.equal(learning.effectiveLanguage('zh'), 'en', '显式选英文时覆盖请求的 zh')

        const r2 = await learning.setLanguagePreference('zh')
        assert.equal(r2.ok, true)
        assert.equal(learning.aiLanguage(), 'zh')
        assert.equal(learning.effectiveLanguage('en'), 'zh')

        const rAuto = await learning.setLanguagePreference('auto')
        assert.equal(rAuto.ok, true)
        assert.equal(learning.effectiveLanguage('en'), 'en', 'auto 时采用调用方传入的界面语言')
        assert.equal(learning.aiLanguage(), beforeAi)

        const bad = await learning.setLanguagePreference('fr')
        assert.equal(bad.ok, false, '非法语言值应拒绝')

        assert.ok(events.length >= 3, '设置变更应广播 settings 事件供前端同步')
    } finally {
        off()
        await learning.setLanguagePreference('auto')
    }
})

await check('语言：英文提示词、英文快照、英文创作技能与动态标签映射完整可用', async () => {
    const {BOOT_LINE_EN, FULL_GUIDE_EN, AUTHOR_GUIDE_EN, TUTOR_GUIDE_EN, renderSnapshotEn} = await import('../lib/core/prompt-en.js')
    const {translateDynamicLabel, translateFixedLabel} = await import('../lib/shared/interaction-labels.js')
    const {courseAuthoringSkillFor} = await import('../lib/skill/index.js')

    for (const text of [BOOT_LINE_EN, FULL_GUIDE_EN, AUTHOR_GUIDE_EN, TUTOR_GUIDE_EN]) {
        assert.ok(typeof text === 'string' && text.length > 100)
    }
    assert.ok(FULL_GUIDE_EN.includes('ask_next_step') && FULL_GUIDE_EN.includes('update_outline'))

    const snap = renderSnapshotEn({workspaceId: 'w', learningDirExists: true, activeOutlineId: null, outlines: [], currentLesson: null, dueReviews: []})
    assert.ok(snap.includes('[DVS Vibe Learning snapshot]') && snap.includes('no active outline'))

    assert.equal(translateFixedLabel('确认', 'en'), 'Confirm')
    assert.equal(translateFixedLabel('Confirm', 'zh'), '确认')
    assert.equal(translateDynamicLabel('「线性代数」讲完了，接下来怎么走？', 'en'), 'Finished "线性代数" — what next?')
    assert.equal(translateDynamicLabel('Finished "线性代数" — what next?', 'zh'), '「线性代数」讲完了，接下来怎么走？')

    const skillEn = courseAuthoringSkillFor('en')
    assert.equal(skillEn.name, 'course-authoring')
    assert.ok(skillEn.content.includes('English') && skillEn.content.includes('window.DVS.submit'))
})

await check('语言：英文 README、locale 元数据与中英文 detail 文档齐备且 meta.detail 指向存在文件', async () => {
    const {readFile} = await import('node:fs/promises')
    const readmeEn = await readFile(new URL('../README.en.md', import.meta.url), 'utf8')
    assert.ok(readmeEn.includes('# Vibe Study') && readmeEn.includes('## Installation') && readmeEn.includes('## Language'))

    for (const locale of ['zh', 'en']) {
        const meta = JSON.parse(await readFile(new URL(`../locale/${locale}.json`, import.meta.url), 'utf8'))
        assert.ok(typeof meta.meta?.title === 'string' && typeof meta.meta?.detail === 'string')
        const detail = await readFile(new URL(`../${meta.meta.detail}`, import.meta.url), 'utf8')
        assert.ok(detail.includes('./images/'), `${meta.meta.detail} 应引用 ./images/ 下的图片`)
    }
})

await check('入口：模拟 DSH Loader（unwrapExports 取 default + Config 校验一次）挂载插件，服务成功激活且语言接口可用', async () => {
    const {Context} = await import('@deepseek-ai/cordis')
    const entryModule = await import('../lib/index.js')
    // DSH Loader unwrapExports: exports.default ?? exports
    const resolved = entryModule.default ?? entryModule
    assert.equal(typeof resolved.apply, 'function', 'default 导出必须带 apply 方法')

    const root = new Context()
    root.provide('commands', {register: () => () => {}})
    root.provide('skills', {register: () => () => {}})
    root.provide('tools', {register: () => () => {}, restrict: () => () => {}})
    root.provide('agents', {})
    root.provide('webServer', {register: () => () => {}})
    root.provide('sessionProjections', {register: async () => ({stateOf: () => ({entered: false}), dispose: () => {}})})
    root.provide('systemPrompt', {context: () => () => {}})

    // Loader 把原始配置交给 ctx.plugin(resolvedPlugin, rawConfig)，由 Cordis 内部执行一次 Config 校验
    const fiber = await root.plugin(resolved, {dataDir: await mkdtemp(join(tmpdir(), 'dvs-entry-'))})
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(fiber.state, 2, '插件 fiber 应为 ACTIVE 状态')
    assert.ok(root.learning !== undefined, 'LearningService 必须在 Loader 方式挂载后存活')
    assert.equal(root.learning.languagePreference(), 'auto')

    const beforeLang = await root.learning.setLanguagePreference('en')
    assert.equal(beforeLang.ok, true)
    assert.equal(root.learning.aiLanguage(), 'en')
})

// ---汇总---

for (const [name, ok] of results) console.log(`${ok ? '✓' : '✗'} ${name}`)
const failed = results.filter(([, ok]) => !ok).length
console.log(failed === 0 ? `冒烟通过（${results.length} 项）` : `冒烟失败：${failed}/${results.length} 项`)
process.exit(failed === 0 ? 0 : 1)
