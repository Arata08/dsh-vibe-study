// 侧边答疑（官方 @deepseek-ai/dsh-client-ui-sidechat 链路）冒烟测试
// 跑在 TypeScript 源码上（Node >= 24 原生类型擦除），用假的 ctx / localStorage / fetch 验证：
// - 不再请求 better-sidebar 的 `sidebar/api/sidechat.start`，也不再调用 `betterSidebar.openTab`
// - 走 `ctx.get('remote.sidechat').fork` → `markTutorSession` → `sidebarRight.openResourceIn(..., 'dsh-resource://sidechat/session/...')`
// - 本地缓存改用 `dvs:sidechat-thread:v1`，复用前校验会话存在/未归档，归档可恢复则恢复、否则丢弃重开
// - 引文写入走官方 `conversation.input.for(scope).insertQuote`（失败回退 setDraft 引用块文本）

import assert from 'node:assert/strict'

// 在 import 前端模块之前准备好最小浏览器全局（api.ts 只在函数执行时读 window/fetch，顶层不触碰 DOM）
const storage = new Map()
globalThis.window = {
    localStorage: {
        getItem: key => (storage.has(key) ? storage.get(key) : null),
        setItem: (key, value) => { storage.set(key, String(value)) },
        removeItem: key => { storage.delete(key) },
    },
}

const {openOrFocusTutorSession, sidechatAddressOf, OFFICIAL_SIDECHAT_PLUGIN_ID} = await import('../src/frontend/sidechat-tutor.ts')
const {appendQuoteToSideChat} = await import('../src/frontend/sidechat-quote.ts')

const results = []
async function check(name, fn) {
    try {
        storage.clear()
        globalThis.fetch = async () => { throw new Error('测试外意外的 fetch 调用') }
        await fn()
        results.push([name, true])
    } catch (error) {
        results.push([name, false])
        console.error(`✗ ${name}\n`, error)
    }
}

function jsonResponse(body, status = 200) {
    return {ok: status >= 200 && status < 300, status, statusText: status === 200 ? 'OK' : 'Error', json: async () => body, text: async () => JSON.stringify(body)}
}

// 构造一个结构最小但完整的客户端 ctx 替身
function makeHarness(options = {}) {
    const rootId = options.rootId ?? 'session-root-1'
    const rows = new Map()
    for (const row of options.initialRows ?? [{id: rootId, origin: undefined, parentId: undefined}]) rows.set(row.id, row)

    const listeners = new Set()
    const listSnapshot = () => ({byId: Object.fromEntries(rows), phase: 'ready', ids: [...rows.keys()], projectionsBySession: {}})
    const archived = new Set(options.archived ?? [])
    const calls = {fork: [], mark: [], find: [], openResourceIn: [], unarchive: [], fetchUrls: [], betterSidebarCalls: [], retain: [], release: [], insertQuote: [], setDraft: []}
    let forkSeq = 0

    const remote = options.noRemote
        ? undefined
        : {
            fork: async (req) => {
                calls.fork.push(req)
                const handler = options.onFork ?? (async (request) => {
                    forkSeq += 1
                    const childId = `session-child-${forkSeq}`
                    // 模拟宿主公告入列（也可以由测试自定义 onFork 延迟入列）
                    if (options.delayList !== true) rows.set(childId, {id: childId, origin: 'side', parentId: request.sessionId})
                    queueMicrotask(() => { for (const l of listeners) l() })
                    return {ok: true, value: {sessionId: childId}}
                })
                return handler(req)
            },
        }

    const sidebarRight = options.noSidebarRight
        ? undefined
        : {
            mounted: {getSnapshot: () => options.mountedId ?? rootId},
            openResourceIn: (host, address, opts) => { calls.openResourceIn.push([host, address, opts]) },
        }

    const betterSidebar = options.withBetterSidebar
        ? {openTab: (...args) => { calls.betterSidebarCalls.push(args) }}
        : undefined

    const conversationInput = {
        for: () => ({
            state: {getSnapshot: () => ({draft: options.existingDraft ?? ''})},
            insertQuote: text => {
                calls.insertQuote.push(text)
                return options.insertQuoteResult ?? true
            },
            setDraft: text => { calls.setDraft.push(text) },
            focus: () => {},
        }),
    }

    const services = {
        'remote.sidechat': remote,
        'sidebarRight': sidebarRight,
        'betterSidebar': betterSidebar,
        'conversation': options.noConversationInput ? undefined : {input: conversationInput},
    }

    const ctx = {
        get: name => services[name],
        sessions: {
            list: {
                getSnapshot: listSnapshot,
                subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
            },
            refresh: async () => {},
            retain: (id, opts) => {
                calls.retain.push([id, opts])
                const binding = {ctx: {tag: id}}
                return {
                    sessionId: id,
                    binding,
                    ready: Promise.resolve(binding),
                    release: () => { calls.release.push(id) },
                }
            },
        },
        workspaces: {
            list: {getSnapshot: () => ({items: [], archivedSessionIds: [...archived], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null})},
        },
        uiWorkspace: {
            unarchiveSession: async (id) => {
                calls.unarchive.push(id)
                if (options.unarchiveFails === true) throw new Error('unarchive failed')
                archived.delete(id)
            },
        },
    }

    globalThis.fetch = async (input, init) => {
        const url = String(input)
        calls.fetchUrls.push(url)
        if (url.startsWith('sidebar/api/')) throw new Error(`禁止调用旧版 better-sidebar 路由：${url}`)

        if (url.startsWith('/learning/api/tutor/mark') && init?.method === 'POST') {
            const body = JSON.parse(init.body)
            calls.mark.push(body)
            return jsonResponse({ok: true})
        }

        if (url.startsWith('/learning/api/tutor?') && (init === undefined || init.method === undefined)) {
            calls.find.push(url)
            return jsonResponse({sessionId: options.backendExisting ?? null})
        }

        throw new Error(`未预期的请求：${url}`)
    }

    return {ctx, calls, rows, archived, rootId}
}

await check('Issue #1 主路径：未装 better-sidebar、无本地缓存时点击「有问题」，走 remote.sidechat.fork + 归属标记 + sidebarRight.openResourceIn', async () => {
    const h = makeHarness({mountedId: 'session-on-screen'})
    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)

    assert.equal(opened, 'session-child-1')
    assert.deepEqual(h.calls.fork, [{sessionId: h.rootId, titlePrefix: '氛围学习答疑'}])
    assert.deepEqual(h.calls.mark, [{sessionId: 'session-child-1', rootSessionId: h.rootId}])
    assert.deepEqual(h.calls.openResourceIn, [['session-on-screen', 'dsh-resource://sidechat/session/session-child-1', {kind: 'sidechat'}]])
    assert.deepEqual(h.calls.betterSidebarCalls, [])
    assert.ok(!h.calls.fetchUrls.some(url => url.includes('sidechat.start')))
    assert.equal(sidechatAddressOf('a/b'), `dsh-resource://sidechat/session/${encodeURIComponent('a/b')}`)
})

await check('本地缓存使用自有 key dvs:sidechat-thread:v1，忽略旧版 better-sidebar 的 dsh-sidebar:v1:sidechat-thread', async () => {
    storage.set('dsh-sidebar:v1:sidechat-thread', JSON.stringify({[hKey()]: 'legacy-thread'}))
    function hKey() { return 'session-root-1' }

    const h = makeHarness({initialRows: [{id: 'session-root-1'}, {id: 'legacy-thread', origin: 'side', parentId: 'session-root-1'}]})
    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)

    assert.equal(opened, 'session-child-1', '不应复用 better-sidebar 旧键里的 legacy-thread')
    assert.deepEqual(JSON.parse(storage.get('dvs:sidechat-thread:v1')), {'session-root-1': 'session-child-1'})
    assert.equal(JSON.parse(storage.get('dsh-sidebar:v1:sidechat-thread'))['session-root-1'], 'legacy-thread', '不应改写 better-sidebar 旧键')
})

await check('复用本地缓存：子会话仍在列表且未归档时不重复 fork，直接打开已有页签', async () => {
    storage.set('dvs:sidechat-thread:v1', JSON.stringify({'session-root-1': 'session-existing'}))
    const h = makeHarness({initialRows: [{id: 'session-root-1'}, {id: 'session-existing', origin: 'side', parentId: 'session-root-1'}]})

    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)
    assert.equal(opened, 'session-existing')
    assert.equal(h.calls.fork.length, 0)
    assert.deepEqual(h.calls.openResourceIn.map(c => c[1]), ['dsh-resource://sidechat/session/session-existing'])
})

await check('缓存失效回退：缓存的子会话不在列表中且后端无其它答疑会话时丢弃缓存并新建分叉', async () => {
    storage.set('dvs:sidechat-thread:v1', JSON.stringify({'session-root-1': 'ghost-session'}))
    const h = makeHarness()

    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)
    assert.equal(opened, 'session-child-1')
    assert.equal(h.calls.fork.length, 1)
    assert.deepEqual(JSON.parse(storage.get('dvs:sidechat-thread:v1')), {'session-root-1': 'session-child-1'})
})

await check('归档处理：本地缓存会话已被官方 close handler 静默归档时先取消归档复用；取消归档失败才新建', async () => {
    storage.set('dvs:sidechat-thread:v1', JSON.stringify({'session-root-1': 'session-archived'}))
    const h = makeHarness({
        initialRows: [{id: 'session-root-1'}, {id: 'session-archived', origin: 'side', parentId: 'session-root-1'}],
        archived: ['session-archived'],
    })

    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)
    assert.equal(opened, 'session-archived')
    assert.deepEqual(h.calls.unarchive, ['session-archived'])
    assert.equal(h.calls.fork.length, 0)
    assert.equal(h.archived.has('session-archived'), false)

    // 取消归档失败 → 清缓存并重开新会话
    storage.set('dvs:sidechat-thread:v1', JSON.stringify({'session-root-1': 'session-archived'}))
    const h2 = makeHarness({
        initialRows: [{id: 'session-root-1'}, {id: 'session-archived', origin: 'side', parentId: 'session-root-1'}],
        archived: ['session-archived'],
        unarchiveFails: true,
    })
    const opened2 = await openOrFocusTutorSession(h2.ctx, h2.rootId)
    assert.equal(opened2, 'session-child-1')
    assert.equal(h2.calls.fork.length, 1)
})

await check('后端兜底复用：本地无缓存但后端 findTutorSession 返回已有未归档答疑会话时直接复用，不再 fork', async () => {
    const h = makeHarness({
        initialRows: [{id: 'session-root-1'}, {id: 'session-backend-tutor', origin: 'side', parentId: 'session-root-1'}],
        backendExisting: 'session-backend-tutor',
    })
    const opened = await openOrFocusTutorSession(h.ctx, h.rootId)
    assert.equal(opened, 'session-backend-tutor')
    assert.equal(h.calls.fork.length, 0)
    assert.equal(h.calls.mark.length, 1)
})

await check('fork 错误分支：session/fork-unavailable 与业务失败均抛出可读错误且不打开页签；workspace-attach-failed 带部分 sessionId 仍继续打开', async () => {
    const h1 = makeHarness({
        onFork: async () => ({ok: false, error: {code: 'session/fork-unavailable', message: 'no started turn', details: {}}}),
    })
    await assert.rejects(() => openOrFocusTutorSession(h1.ctx, h1.rootId), /session\/fork-unavailable.*回合/s)
    assert.equal(h1.calls.openResourceIn.length, 0)
    assert.equal(h1.calls.mark.length, 0)

    const h2 = makeHarness({
        onFork: async () => ({ok: false, error: {code: 'gateway/bad-request', message: 'a side conversation cannot be the source of another side conversation'}}),
    })
    await assert.rejects(() => openOrFocusTutorSession(h2.ctx, h2.rootId), /DVS：开侧边答疑失败：.*a side conversation cannot/)
    assert.equal(h2.calls.openResourceIn.length, 0)

    const h3 = makeHarness({
        onFork: async () => ({ok: false, error: {code: 'session/workspace-attach-failed', message: 'attach failed', details: {sessionId: 'session-partial-9'}}}),
        delayList: false,
    })
    h3.rows.set('session-partial-9', {id: 'session-partial-9', origin: 'side', parentId: h3.rootId})
    const opened = await openOrFocusTutorSession(h3.ctx, h3.rootId)
    assert.equal(opened, 'session-partial-9')
    assert.deepEqual(h3.calls.mark, [{sessionId: 'session-partial-9', rootSessionId: h3.rootId}])
    assert.equal(h3.calls.openResourceIn.length, 1)
})

await check('登记只读身份失败时不静默放行：抛出明确错误，避免开出没有收紧工具的会话', async () => {
    const h = makeHarness()
    const rawFetch = globalThis.fetch
    globalThis.fetch = async (input, init) => {
        if (String(input).startsWith('/learning/api/tutor/mark')) return jsonResponse({error: '会话不在线'}, 500)
        return rawFetch(input, init)
    }
    await assert.rejects(() => openOrFocusTutorSession(h.ctx, h.rootId), /登记只读答疑身份失败/)
    assert.equal(h.calls.openResourceIn.length, 0)
})

await check('未安装官方 sidechat 插件时给出明确指引（不再提示装 better-sidebar）', async () => {
    const h = makeHarness({noRemote: true})
    await assert.rejects(() => openOrFocusTutorSession(h.ctx, h.rootId), new RegExp(OFFICIAL_SIDECHAT_PLUGIN_ID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    const h2 = makeHarness({noSidebarRight: true})
    await assert.rejects(() => openOrFocusTutorSession(h2.ctx, h2.rootId), /sidebarRight/)
})

await check('DSH 0.4 冒号服务键 `remote:sidechat` 优先、DSH 0.3 点号键 `remote.sidechat` 回退均可正常工作', async () => {
    // 0.4：只挂载冒号键
    const hColon = makeHarness()
    const services = hColon.ctx.get
    hColon.ctx.get = name => name === 'remote.sidechat' ? undefined : services(name)
    const remoteObj = services('remote.sidechat')
    hColon.ctx.get = name => name === 'remote:sidechat' ? remoteObj : name === 'remote.sidechat' ? undefined : services(name)
    const openedColon = await openOrFocusTutorSession(hColon.ctx, hColon.rootId)
    assert.equal(openedColon, 'session-child-1')

    // 0.3：只挂载点号键（上面其他用例已覆盖）；混合环境下两个都挂时优先冒号键
    const hBoth = makeHarness()
    const primaryRemote = services('remote.sidechat')
    const legacySpy = async () => ({ok: true, value: {sessionId: 'should-not-use-legacy'}})
    const callsToLegacy = []
    hBoth.ctx.get = (name) => {
        if (name === 'remote:sidechat') return primaryRemote
        if (name === 'remote.sidechat') return {fork: (...args) => { callsToLegacy.push(args); return legacySpy() }}
        return services(name)
    }
    await openOrFocusTutorSession(hBoth.ctx, hBoth.rootId)
    assert.equal(callsToLegacy.length, 0, '同时存在两种键名时优先使用 0.4 的冒号键')
})

await check('引文写入：优先官方 conversation.input.insertQuote 并正确 retain/release，insertQuote 拒绝时回退 Markdown 引用块 setDraft', async () => {
    const h = makeHarness()
    const ok = await appendQuoteToSideChat(h.ctx, 'session-child-1', '什么是闭包？')
    assert.equal(ok, true)
    assert.deepEqual(h.calls.insertQuote, ['什么是闭包？'])
    assert.deepEqual(h.calls.retain, [['session-child-1', {source: 'sidechat', facets: {conversation: true}}]])
    assert.deepEqual(h.calls.release, ['session-child-1'])
    assert.equal(h.calls.setDraft.length, 0)

    const h2 = makeHarness({insertQuoteResult: false, existingDraft: '已写到一半的问题'})
    const ok2 = await appendQuoteToSideChat(h2.ctx, 'session-child-1', '第一行\n第二行')
    assert.equal(ok2, true)
    assert.equal(h2.calls.setDraft.length, 1)
    assert.ok(h2.calls.setDraft[0].startsWith('已写到一半的问题\n\n'))
    assert.ok(h2.calls.setDraft[0].includes('> 第一行\n> 第二行\n\n'))
    assert.deepEqual(h2.calls.release, ['session-child-1'])
})

for (const [name, ok] of results) console.log(`${ok ? '✓' : '✗'} ${name}`)
const failed = results.filter(([, ok]) => !ok).length
console.log(failed === 0 ? `侧边答疑冒烟通过（${results.length} 项）` : `侧边答疑冒烟失败：${failed}/${results.length} 项`)
process.exit(failed === 0 ? 0 : 1)
