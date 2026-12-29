export const NS = 'vibeStudy'

export type VibeLearningKey =
  | 'view.label'
  | 'tab.outlines'
  | 'tab.reviews'
  | 'tab.quizzes'
  | 'toolbar.refresh'
  | 'toolbar.refreshing'
  | 'outlines.empty'
  | 'outlines.active'
  | 'outlines.nodes'
  | 'outlines.noArtifact'
  | 'tree.fit'
  | 'tree.zoomIn'
  | 'tree.zoomOut'
  | 'tree.emptyTree'
  | 'tree.expandGroup'
  | 'tree.collapseGroup'
  | 'tree.currentHint'
  | 'tree.lessonHint'
  | 'tree.lessonPlainHint'
  | 'tree.hasArtifact'
  | 'tree.noArtifact'
  | 'tree.groupSub'
  | 'tree.foldedSub'
  | 'tree.foldedHoldsCurrent'
  | 'lesson.state.notStarted'
  | 'lesson.state.learning'
  | 'lesson.state.qa'
  | 'lesson.state.done'
  | 'reviews.cards'
  | 'reviews.artifacts'
  | 'reviews.emptyCards'
  | 'reviews.emptyArtifacts'
  | 'reviews.due'
  | 'reviews.historyCount'
  | 'artifact.open'
  | 'artifact.preview'
  | 'artifact.inband'
  | 'artifact.inband.current'
  | 'artifact.inband.new'
  | 'artifact.inband.dialog.title'
  | 'artifact.runs'
  | 'artifact.run.result'
  | 'artifact.run.feedback'
  | 'artifact.run.empty'
  | 'artifact.previewClose'
  | 'present.title'
  | 'present.running'
  | 'present.runningWaiting'
  | 'present.outcome.submitted'
  | 'present.outcome.timeout'
  | 'present.outcome.interrupted'
  | 'present.outcome.error'
  | 'present.fullscreen'
  | 'present.exitFullscreen'
  | 'present.refresh'
  | 'present.quoteFailed'
  | 'present.notes'
  | 'present.notesClose'
  | 'present.collapse'
  | 'present.expand'
  | 'present.url'
  | 'present.preparing'
  | 'present.unavailable'
  | 'card.outline.title'
  | 'card.outline.empty'
  | 'card.notes.title'
  | 'card.notes.empty'
  | 'card.notes.addFolder'
  | 'card.notes.addNote'
  | 'card.notes.rename'
  | 'card.notes.delete'
  | 'notes.folderName'
  | 'notes.folderName.placeholder'
  | 'notes.folderDefault'
  | 'notes.note.title'
  | 'notes.note.title.placeholder'
  | 'notes.note.markdown'
  | 'notes.note.tags'
  | 'notes.note.tags.placeholder'
  | 'notes.note.access'
  | 'notes.note.outline'
  | 'notes.note.outline.none'
  | 'notes.deleteFolder.confirm'
  | 'notes.access.private'
  | 'notes.access.readable'
  | 'notes.access.readwrite'
  | 'notes.editor.title.new'
  | 'notes.editor.title.edit'
  | 'notes.edit'
  | 'notes.view'
  | 'notes.maximize'
  | 'notes.bodyOnly'
  | 'notes.restore'
  | 'notes.resize'
  | 'notes.emptyContent'
  | 'notes.deleteNote.title'
  | 'notes.cancel'
  | 'notes.save'
  | 'notes.error'
  | 'state.unavailable'
  | 'state.loading'
  | 'state.idle'
  | 'state.error'
  | 'card.outline.notLearning'
  | 'card.present.title'
  | 'card.present.kind.lesson'
  | 'card.present.kind.review'
  | 'card.present.kind.quiz'
  | 'card.review.title'
  | 'card.review.overdue'
  | 'card.review.start'
  | 'card.review.failed'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    vibeStudy: VibeLearningKey
  }
}

export const zh: Record<VibeLearningKey, string> = {
  'view.label': '学习',
  'tab.outlines': '纲目',
  'tab.reviews': '复习',
  'tab.quizzes': '小测',
  'toolbar.refresh': '刷新',
  'toolbar.refreshing': '刷新中…',
  'outlines.empty': '暂无纲目',
  'outlines.active': '激活',
  'outlines.nodes': '{n} 个节点',
  'outlines.noArtifact': '这节课还没有绑定工件',
  'tree.fit': '适应视图',
  'tree.zoomIn': '放大',
  'tree.zoomOut': '缩小',
  'tree.emptyTree': '这份纲目还没有节点',
  'tree.expandGroup': '展开这个分组',
  'tree.collapseGroup': '收起这个分组',
  'tree.currentHint': '当前正在学的课',
  'tree.lessonHint': '点击查看这节课的工件',
  'tree.lessonPlainHint': '这节课还没有绑定工件',
  'tree.hasArtifact': '已绑定工件',
  'tree.noArtifact': '未绑定工件',
  'tree.groupSub': '分组',
  'tree.foldedSub': '已收起 {n} 个节点',
  'tree.foldedHoldsCurrent': '含当前课程 · 已收起 {n} 个节点',
  'lesson.state.notStarted': '未开始',
  'lesson.state.learning': '学习中',
  'lesson.state.qa': '答疑中',
  'lesson.state.done': '完成',
  'reviews.cards': '卡牌',
  'reviews.artifacts': '复习工件',
  'reviews.emptyCards': '暂无到期卡牌',
  'reviews.emptyArtifacts': '暂无复习工件',
  'reviews.due': '到期 {due}',
  'reviews.historyCount': '{n} 次复习',
  'artifact.open': '打开',
  'artifact.preview': '预览',
  'artifact.inband': '在会话中呈现',
  'artifact.inband.current': '当前会话',
  'artifact.inband.new': '新会话',
  'artifact.inband.dialog.title': '在哪个会话中呈现？',
  'artifact.runs': '{n} 次作答',
  'artifact.run.result': '有结果',
  'artifact.run.feedback': '已批改',
  'artifact.run.empty': '无作答记录',
  'artifact.previewClose': '关闭',
  'present.title': '课程工件',
  'present.running': '运行中',
  'present.runningWaiting': '等你作答，提交后继续',
  'present.outcome.submitted': '已提交',
  'present.outcome.timeout': '超时',
  'present.outcome.interrupted': '中断',
  'present.outcome.error': '失败',
  'present.fullscreen': '放大',
  'present.exitFullscreen': '缩小',
  'present.refresh': '刷新',
  'present.quoteFailed': '引文没能写进右侧追问，请先点「有问题」把追问开出来',
  'present.notes': '笔记',
  'present.notesClose': '收起笔记',
  'present.collapse': '收起',
  'present.expand': '展开',
  'present.url': 'URL',
  'present.preparing': '准备中…',
  'present.unavailable': '无法加载呈现',
  'card.outline.title': '当前纲目',
  'card.outline.empty': '当前无激活纲目',
  'card.notes.title': '笔记',
  'card.notes.empty': '暂无笔记',
  'card.notes.addFolder': '新建笔记夹',
  'card.notes.addNote': '新建笔记',
  'card.notes.rename': '重命名',
  'card.notes.delete': '删除',
  'notes.folderName': '笔记夹名称',
  'notes.folderName.placeholder': '输入名称',
  'notes.folderDefault': '随手记',
  'notes.note.title': '标题',
  'notes.note.title.placeholder': '笔记标题',
  'notes.note.markdown': '正文（Markdown）',
  'notes.note.tags': '标签（逗号分隔）',
  'notes.note.tags.placeholder': '标签，逗号分隔',
  'notes.note.access': 'AI 能拿这篇笔记做什么',
  'notes.note.outline': '归属',
  'notes.note.outline.none': '不归属任何大纲',
  'notes.deleteFolder.confirm': '删除笔记夹「{name}」？夹内的 {n} 篇笔记会一起删除',
  'notes.access.private': 'AI 看不见',
  'notes.access.readable': 'AI 只能读',
  'notes.access.readwrite': 'AI 可读写',
  'notes.editor.title.new': '新建笔记',
  'notes.editor.title.edit': '编辑笔记',
  'notes.edit': '编辑',
  'notes.view': '查看',
  'notes.maximize': '全屏',
  'notes.bodyOnly': '仅编辑正文',
  'notes.restore': '还原',
  'notes.resize': '拖动调整窗口大小',
  'notes.emptyContent': '这篇笔记还没有正文',
  'notes.deleteNote.title': '删除笔记',
  'notes.cancel': '取消',
  'notes.save': '保存',
  'notes.error': '操作失败',
  'state.unavailable': '学习状态不可用',
  'state.loading': '加载中…',
  'state.idle': '本工作区尚未开启氛围学习，在会话中输入 /learn 即可开始',
  'state.error': '加载失败',
  'card.outline.notLearning': '本会话未进入氛围学习',
  'card.present.title': '课件等你作答',
  'card.present.kind.lesson': '课',
  'card.present.kind.review': '复习',
  'card.present.kind.quiz': '小测',
  'card.review.title': '该复习了',
  'card.review.overdue': '已到期 {hours} 小时',
  'card.review.start': '开始',
  'card.review.failed': '没能开始这次复习',
}

// 英文词典
export const en: Record<VibeLearningKey, string> = {
  'view.label': 'Learn',
  'tab.outlines': 'Outlines',
  'tab.reviews': 'Reviews',
  'tab.quizzes': 'Quizzes',
  'toolbar.refresh': 'Refresh',
  'toolbar.refreshing': 'Refreshing…',
  'outlines.empty': 'No outlines yet',
  'outlines.active': 'Active',
  'outlines.nodes': '{n} nodes',
  'outlines.noArtifact': 'This lesson has no artifact bound yet',
  'tree.fit': 'Fit to view',
  'tree.zoomIn': 'Zoom in',
  'tree.zoomOut': 'Zoom out',
  'tree.emptyTree': 'This outline has no nodes yet',
  'tree.expandGroup': 'Expand this group',
  'tree.collapseGroup': 'Collapse this group',
  'tree.currentHint': 'The lesson you are on now',
  'tree.lessonHint': 'Click to see this lesson artifact',
  'tree.lessonPlainHint': 'No artifact bound to this lesson',
  'tree.hasArtifact': 'Artifact bound',
  'tree.noArtifact': 'No artifact',
  'tree.groupSub': 'Group',
  'tree.foldedSub': '{n} nodes folded',
  'tree.foldedHoldsCurrent': 'Holds your current lesson · {n} nodes folded',
  'lesson.state.notStarted': 'Not started',
  'lesson.state.learning': 'Learning',
  'lesson.state.qa': 'Q&A',
  'lesson.state.done': 'Done',
  'reviews.cards': 'Cards',
  'reviews.artifacts': 'Review artifacts',
  'reviews.emptyCards': 'No cards due',
  'reviews.emptyArtifacts': 'No review artifacts',
  'reviews.due': 'Due {due}',
  'reviews.historyCount': '{n} reviews',
  'artifact.open': 'Open',
  'artifact.preview': 'Preview',
  'artifact.inband': 'Present in a session',
  'artifact.inband.current': 'Current session',
  'artifact.inband.new': 'New session',
  'artifact.inband.dialog.title': 'Which session should present it?',
  'artifact.runs': '{n} attempts',
  'artifact.run.result': 'Result',
  'artifact.run.feedback': 'Feedback',
  'artifact.run.empty': 'No attempts',
  'artifact.previewClose': 'Close',
  'present.title': 'Artifact',
  'present.running': 'Running',
  'present.runningWaiting': 'Waiting for your answers',
  'present.outcome.submitted': 'Submitted',
  'present.outcome.timeout': 'Timed out',
  'present.outcome.interrupted': 'Interrupted',
  'present.outcome.error': 'Failed',
  'present.fullscreen': 'Expand',
  'present.exitFullscreen': 'Shrink',
  'present.refresh': 'Refresh',
  'present.quoteFailed': 'Could not write the quote into the side chat — open it with “Ask” first',
  'present.notes': 'Notes',
  'present.notesClose': 'Hide notes',
  'present.collapse': 'Collapse',
  'present.expand': 'Expand',
  'present.url': 'URL',
  'present.preparing': 'Preparing…',
  'present.unavailable': 'Presentation unavailable',
  'card.outline.title': 'Current outline',
  'card.outline.empty': 'No active outline',
  'card.notes.title': 'Notes',
  'card.notes.empty': 'No notes yet',
  'card.notes.addFolder': 'Add folder',
  'card.notes.addNote': 'Add note',
  'card.notes.rename': 'Rename',
  'card.notes.delete': 'Delete',
  'notes.folderName': 'Folder name',
  'notes.folderName.placeholder': 'Enter a name',
  'notes.folderDefault': 'Quick notes',
  'notes.note.title': 'Title',
  'notes.note.title.placeholder': 'Note title',
  'notes.note.markdown': 'Body (Markdown)',
  'notes.note.tags': 'Tags (comma-separated)',
  'notes.note.tags.placeholder': 'tag1, tag2',
  'notes.note.access': 'What AI may do with this note',
  'notes.note.outline': 'Belongs to',
  'notes.note.outline.none': 'No outline',
  'notes.deleteFolder.confirm': 'Delete folder “{name}”? Its {n} note(s) will be deleted too',
  'notes.access.private': 'AI cannot see',
  'notes.access.readable': 'AI can read',
  'notes.access.readwrite': 'AI can read and edit',
  'notes.editor.title.new': 'New note',
  'notes.editor.title.edit': 'Edit note',
  'notes.edit': 'Edit',
  'notes.view': 'View',
  'notes.maximize': 'Maximize',
  'notes.bodyOnly': 'Body only',
  'notes.restore': 'Restore',
  'notes.resize': 'Drag to resize',
  'notes.emptyContent': 'This note has no body yet',
  'notes.deleteNote.title': 'Delete note',
  'notes.cancel': 'Cancel',
  'notes.save': 'Save',
  'notes.error': 'Operation failed',
  'state.unavailable': 'Learning state unavailable',
  'state.loading': 'Loading…',
  'state.idle': 'Vibe learning is not enabled in this workspace yet. Type /learn in the session to start.',
  'state.error': 'Load failed',
  'card.outline.notLearning': 'Not Learning',
  'card.present.title': 'Artifact waiting for you',
  'card.present.kind.lesson': 'Lesson',
  'card.present.kind.review': 'Review',
  'card.present.kind.quiz': 'Quiz',
  'card.review.title': 'Review due',
  'card.review.overdue': 'Overdue by {hours}h',
  'card.review.start': 'Start',
  'card.review.failed': 'Could not start the review',
}
