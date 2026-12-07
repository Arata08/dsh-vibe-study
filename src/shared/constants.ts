// 稳定的跨模块标识集中定义，避免 Cordis 名称与协议字符串散落重复

// --- Cordis 标识 ---

export const CORDIS_CONTEXT_LEARNING = 'dvl:learning'
export const CORDIS_SECTION_SNAPSHOT = 'dvl:snapshot'
export const CORDIS_EFFECT_DICTIONARIES = 'dvl: dictionaries'
export const CORDIS_EFFECT_LIFECYCLE_CONTROLLER = 'dvl: lifecycle controller'
export const CORDIS_EFFECT_DATA_CHANGE_SUBSCRIBER = 'dvl: data change subscriber'
export const CORDIS_EFFECT_LEARNING_DATA_CONTROLLER = 'dvl: learning data controller'
export const CORDIS_EFFECT_LEARNING_VIEW_TAB = 'dvl: learning view tab'
export const CORDIS_EFFECT_BACKEND_ROUTES = 'dvl: /learning routes'

// UI 挂载点

export const CORDIS_SLOT_CONVERSATION_VIEW = 'conversation.view'
export const CORDIS_SLOT_FOR_MY_EX_PANEL = 'conversation.session.header.utilities'
export const CORDIS_SLOT_TOOL_CALL_TOOLVIEW = 'tool.call.toolview'
// 输入框上方的常驻区：学习交互卡片挂在这里
// 不能用 conversation.chat.turnTail：那个 slot 只在 turn/end 之后才渲染，
// 而交互是工具调用在 turn 内阻塞等待的，两者会互相等到天荒地老（界面就此卡死）
export const CORDIS_SLOT_INPUT_DOCK = 'conversation.input.dock'

// --- 前端“贡献点” ---

export const LEARNING_VIEW_ID = 'vibe-learning'
export const LEARNING_OUTLINE_CARD_ID = 'vibe-learning-outline-card'
export const LEARNING_NOTES_CARD_ID = 'vibe-learning-notes-card'
export const LEARNING_PRESENT_CARD_ID = 'vibe-learning-present-card'
export const LEARNING_REVIEW_DUE_CARD_ID = 'vibe-learning-review-due-card'
export const DVL_INTERACTION_DIALOG_ID = 'dvl-interaction-dialog'

// --- HTTP 路由 ---

// 挂在 DSH webServer 上的路由前缀，无尾斜杠，子路径一律以此为根
export const DVL_SERVER_ROUTE_PREFIX = '/learning'

// --- 浏览器端进程内事件 ---

// 会话头部的提醒卡要求某张课件全屏：携带 {callId}，由该课件的工具视图接收
export const PRESENT_FOCUS_EVENT = 'dvl-present-focus'

// 到期复习卡刚把复习投递出去：主区域要切回对话，否则课件呈现出去了、人还停在纲目页
export const DUE_REVIEW_STARTED_EVENT = 'dvl-due-review-started'
