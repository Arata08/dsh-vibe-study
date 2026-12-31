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
  | 'card.present.sub.waiting.lesson'
  | 'card.present.sub.waiting.review'
  | 'card.present.sub.waiting.quiz'
  | 'card.present.sub.open'
  | 'present.aborted'
  | 'present.runAborted'
  | 'present.processing'
  | 'present.giveUp'
  | 'present.askQuestion'
  | 'present.opening'
  | 'present.tutorOpenFailed'
  | 'present.runEnded'
  | 'present.fullscreenOpened'
  | 'md.copy'
  | 'md.copied'
  | 'md.footnotes'
  | 'json.confirmContent'
  | 'json.copyValue'
  | 'json.copyJson'
  | 'json.copyPath'
  | 'json.copyPrettyJson'
  | 'json.copyCompactJson'
  | 'json.copyFailed'
  | 'json.collapse'
  | 'json.expand'
  | 'lv.notStarted'
  | 'lv.completed'
  | 'lv.learning'
  | 'lv.qa'
  | 'lv.directAnswer'
  | 'lv.deleteArtifactConfirm'
  | 'lv.attemptNth'
  | 'lv.scorePoints'
  | 'lv.inProgress'
  | 'lv.aborted'
  | 'lv.inbandShort'
  | 'lv.continueAnswer'
  | 'lv.handToSession'
  | 'lv.deleteOutlineConfirm'
  | 'lv.orphanArtifacts'
  | 'lv.completedCount'
  | 'lv.dueNow'
  | 'lv.scheduledAt'
  | 'lv.startReview'
  | 'lv.deletePlanKeepConfirm'
  | 'lv.deletePlanKeep'
  | 'lv.deletePlanAllConfirm'
  | 'lv.deleteAll'
  | 'lv.artifactPrefix'
  | 'lv.reviewPlans'
  | 'lv.noReviewPlans'
  | 'lv.planRoundArtifacts'
  | 'lv.temporaryReviews'
  | 'lv.noTemporaryReviews'
  | 'lv.pendingArtifact'
  | 'lv.unattachedReviews'
  | 'lv.noQuizzes'
  | 'lv.readonlyPreview'
  | 'lv.answering'
  | 'lv.attemptEnded'
  | 'lv.dragResizeHeight'
  | 'lv.exitExpand'
  | 'lv.expand'
  | 'lv.confirmDeleteTitle'
  | 'lv.confirmDelete'
  | 'lv.recommendedPrefix'
  | 'lv.inbandHasActive'
  | 'lv.inbandHintDefault'
  | 'lv.inbandRecommendedSuffix'
  | 'lv.outlineConflictTitle'
  | 'lv.outlineConflictBody'
  | 'lv.viewOnly'
  | 'lv.startWithoutSwitch'
  | 'lv.switchAndPresent'
  | 'lv.switchAndReview'
  | 'sidechat.titlePrefix'
  | 'sidechat.forkFailed'
  | 'sidechat.forkNoTurns'
  | 'sidechat.forkInvalidId'
  | 'sidechat.tutorMarkFailed'
  | 'sidechat.sidebarUnsupported'
  | 'sidechat.remoteMissing'
  | 'sidechat.rightMissing'
  | 'sidechat.quoteFailedManual'
  | 'settings.language.title'
  | 'settings.language.description'
  | 'settings.language.auto'
  | 'settings.language.zh'
  | 'settings.language.en'
  | 'settings.language.saved'
  | 'settings.language.saveFailed'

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
  'card.present.sub.waiting.lesson': '课件等待作答',
  'card.present.sub.waiting.review': '复习等待作答',
  'card.present.sub.waiting.quiz': '小测等待作答',
  'card.present.sub.open': '点此打开',
  'present.aborted': '已放弃',
  'present.runAborted': 'Run 已放弃',
  'present.processing': '处理中',
  'present.giveUp': '放弃',
  'present.askQuestion': '有问题',
  'present.opening': '打开中',
  'present.tutorOpenFailed': '答疑会话没能打开：{message}',
  'present.runEnded': '本次 Run 已终结',
  'present.fullscreenOpened': '课件已全屏打开 · {title}',
  'md.copy': '复制',
  'md.copied': '已复制',
  'md.footnotes': '脚注',
  'json.confirmContent': '确认内容',
  'json.copyValue': '复制值',
  'json.copyJson': '复制 JSON',
  'json.copyPath': '复制路径',
  'json.copyPrettyJson': '复制格式化 JSON',
  'json.copyCompactJson': '复制紧凑 JSON',
  'json.copyFailed': '复制失败',
  'json.collapse': '折叠',
  'json.expand': '展开',
  'lv.notStarted': '未开始',
  'lv.completed': '已完成',
  'lv.learning': '学习中',
  'lv.qa': '答疑中',
  'lv.directAnswer': '直接作答',
  'lv.deleteArtifactConfirm': '确定删除工件「{title}」及其全部作答吗？',
  'lv.attemptNth': '第 {n} 次',
  'lv.scorePoints': '{n} 分',
  'lv.inProgress': '进行中',
  'lv.aborted': '已放弃',
  'lv.inbandShort': '会话内',
  'lv.continueAnswer': '继续作答',
  'lv.handToSession': '交给会话来继续',
  'lv.deleteOutlineConfirm': '确定删除纲目「{title}」及其独占附属工件吗？',
  'lv.orphanArtifacts': '游离课程工件',
  'lv.completedCount': '{n} 次已完成',
  'lv.dueNow': '已到期',
  'lv.scheduledAt': '计划于 {time}',
  'lv.startReview': '开始复习',
  'lv.deletePlanKeepConfirm': '删除计划并把历史工件转入临时复习区吗？',
  'lv.deletePlanKeep': '保留工件并删除计划',
  'lv.deletePlanAllConfirm': '删除计划及其独占历史工件吗？',
  'lv.deleteAll': '全部删除',
  'lv.artifactPrefix': '工件 {id}',
  'lv.reviewPlans': '复习计划',
  'lv.noReviewPlans': '暂无复习计划',
  'lv.planRoundArtifacts': '计划期次工件',
  'lv.temporaryReviews': '临时复习',
  'lv.noTemporaryReviews': '暂无临时复习',
  'lv.pendingArtifact': '待生成工件',
  'lv.unattachedReviews': '未挂载复习工件',
  'lv.noQuizzes': '暂无小测工件',
  'lv.readonlyPreview': '只读预览',
  'lv.answering': '作答中',
  'lv.attemptEnded': '本次作答已结束',
  'lv.dragResizeHeight': '拖动调整高度',
  'lv.exitExpand': '退出放大',
  'lv.expand': '放大',
  'lv.confirmDeleteTitle': '确认删除',
  'lv.confirmDelete': '确认',
  'lv.recommendedPrefix': '推荐：{title}',
  'lv.inbandHasActive': '当前会话已有正在进行的会话内呈现，可改用其他会话',
  'lv.inbandHintDefault': '选择由哪个会话的模型来呈现、批改并跟进',
  'lv.inbandRecommendedSuffix': '「{title}」最近推进过所属大纲',
  'lv.outlineConflictTitle': '当前会话激活着另一个大纲',
  'lv.outlineConflictBody': '当前会话激活的是「{active}」，而{kindLabel}属于「{owner}」。切换后模型会按「{owner}」的进度跟进；不切换则{actionHint}。',
  'lv.viewOnly': '仅回看（不切换）',
  'lv.startWithoutSwitch': '不切换，直接开始',
  'lv.switchAndPresent': '切换并呈现',
  'lv.switchAndReview': '切换大纲并开始复习',
  'sidechat.titlePrefix': '氛围学习答疑',
  'sidechat.forkFailed': '开侧边答疑失败：{reason}',
  'sidechat.forkNoTurns': '（当前会话还没有开始过任何回合，请先在主会话里发送一条消息后再开答疑）',
  'sidechat.forkInvalidId': '开侧边答疑失败：官方 sidechat.fork 没有返回有效的 sessionId',
  'sidechat.tutorMarkFailed': '开侧边答疑失败：答疑会话 {id} 已创建但登记只读答疑身份失败（{reason}）',
  'sidechat.sidebarUnsupported': '开侧边答疑失败：宿主右侧栏服务（sidebarRight）不支持打开资源页签',
  'sidechat.remoteMissing': '开侧边答疑失败：官方侧边对话服务（remote.sidechat）不可用，请安装并启用与当前 DSH 版本一致的 {plugin}（不再需要 better-sidebar 的旧版 sidechat 路由）',
  'sidechat.rightMissing': '开侧边答疑失败：宿主右侧栏服务（sidebarRight）不可用，无法打开侧边答疑页签',
  'sidechat.quoteFailedManual': '引文没能写进右侧答疑输入框，答疑页签已打开，请手动粘贴选中的文字',
  'settings.language.title': '语言 / Language',
  'settings.language.description': '选择 Vibe Study 界面、交互提示和课件内容的默认语言。选择“跟随系统”时界面跟随 DSH 语言设置，教学内容默认使用中文。',
  'settings.language.auto': '跟随系统 / 界面语言（教学默认中文）',
  'settings.language.zh': '简体中文',
  'settings.language.en': 'English',
  'settings.language.saved': '已保存并生效',
  'settings.language.saveFailed': '保存失败：{message}',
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
  'card.present.sub.waiting.lesson': 'Lesson awaiting answers',
  'card.present.sub.waiting.review': 'Review awaiting answers',
  'card.present.sub.waiting.quiz': 'Quiz awaiting answers',
  'card.present.sub.open': 'Click to open',
  'present.aborted': 'Aborted',
  'present.runAborted': 'Run aborted',
  'present.processing': 'Working…',
  'present.giveUp': 'Give up',
  'present.askQuestion': 'Ask',
  'present.opening': 'Opening…',
  'present.tutorOpenFailed': 'Could not open tutor session: {message}',
  'present.runEnded': 'This Run has ended',
  'present.fullscreenOpened': 'Lesson opened fullscreen · {title}',
  'md.copy': 'Copy',
  'md.copied': 'Copied',
  'md.footnotes': 'Footnotes',
  'json.confirmContent': 'Confirmation content',
  'json.copyValue': 'Copy value',
  'json.copyJson': 'Copy JSON',
  'json.copyPath': 'Copy path',
  'json.copyPrettyJson': 'Copy pretty JSON',
  'json.copyCompactJson': 'Copy compact JSON',
  'json.copyFailed': 'Copy failed',
  'json.collapse': 'Collapse',
  'json.expand': 'Expand',
  'lv.notStarted': 'Not started',
  'lv.completed': 'Completed',
  'lv.learning': 'In progress',
  'lv.qa': 'Q&A',
  'lv.directAnswer': 'Answer directly',
  'lv.deleteArtifactConfirm': 'Delete artifact "{title}" and all its attempts?',
  'lv.attemptNth': 'Attempt {n}',
  'lv.scorePoints': '{n} pts',
  'lv.inProgress': 'In progress',
  'lv.aborted': 'Aborted',
  'lv.inbandShort': 'In-band',
  'lv.continueAnswer': 'Continue answering',
  'lv.handToSession': 'Continue in session',
  'lv.deleteOutlineConfirm': 'Delete outline "{title}" and its exclusive artifacts?',
  'lv.orphanArtifacts': 'Unassigned lesson artifacts',
  'lv.completedCount': '{n} completed',
  'lv.dueNow': 'Due now',
  'lv.scheduledAt': 'Scheduled for {time}',
  'lv.startReview': 'Start review',
  'lv.deletePlanKeepConfirm': 'Delete this plan and move its historical artifacts to temporary reviews?',
  'lv.deletePlanKeep': 'Keep artifacts, delete plan',
  'lv.deletePlanAllConfirm': 'Delete this plan and its exclusive historical artifacts?',
  'lv.deleteAll': 'Delete all',
  'lv.artifactPrefix': 'Artifact {id}',
  'lv.reviewPlans': 'Review plans',
  'lv.noReviewPlans': 'No review plans yet',
  'lv.planRoundArtifacts': 'Planned round artifacts',
  'lv.temporaryReviews': 'Temporary reviews',
  'lv.noTemporaryReviews': 'No temporary reviews',
  'lv.pendingArtifact': 'Artifact pending',
  'lv.unattachedReviews': 'Unassigned review artifacts',
  'lv.noQuizzes': 'No quiz artifacts yet',
  'lv.readonlyPreview': 'Read-only preview',
  'lv.answering': 'Answering',
  'lv.attemptEnded': 'Attempt finished',
  'lv.dragResizeHeight': 'Drag to resize height',
  'lv.exitExpand': 'Exit fullscreen',
  'lv.expand': 'Expand',
  'lv.confirmDeleteTitle': 'Confirm deletion',
  'lv.confirmDelete': 'Confirm',
  'lv.recommendedPrefix': 'Recommended: {title}',
  'lv.inbandHasActive': 'This session already has an active in-band presentation. Choose another session.',
  'lv.inbandHintDefault': 'Choose which session model presents, grades, and follows up',
  'lv.inbandRecommendedSuffix': '"{title}" recently advanced the owner outline',
  'lv.outlineConflictTitle': 'Current session has another active outline',
  'lv.outlineConflictBody': 'This session has "{active}" active, while {kindLabel} belongs to "{owner}". Switching lets the model follow "{owner}" progress; keeping the current outline means {actionHint}.',
  'lv.viewOnly': 'Review only (do not switch)',
  'lv.startWithoutSwitch': 'Start without switching',
  'lv.switchAndPresent': 'Switch & present',
  'lv.switchAndReview': 'Switch outline & review',
  'sidechat.titlePrefix': 'Vibe Study Tutor',
  'sidechat.forkFailed': 'Failed to open side tutor chat: {reason}',
  'sidechat.forkNoTurns': ' (this session has not completed a turn yet — send a message in the main session before opening tutor chat)',
  'sidechat.forkInvalidId': 'Failed to open side tutor chat: sidechat.fork returned no valid sessionId',
  'sidechat.tutorMarkFailed': 'Failed to open side tutor chat: session {id} was created but marking its read-only tutor role failed ({reason})',
  'sidechat.sidebarUnsupported': 'Failed to open side tutor chat: the host right sidebar service does not support opening resource tabs',
  'sidechat.remoteMissing': 'Failed to open side tutor chat: the official sidechat service (remote.sidechat) is unavailable. Install and enable {plugin} matching your DSH version.',
  'sidechat.rightMissing': 'Failed to open side tutor chat: the host right sidebar service (sidebarRight) is unavailable',
  'sidechat.quoteFailedManual': 'The quote could not be written into the side chat input. The tab is open — paste the selected text manually.',
  'settings.language.title': 'Language / 语言',
  'settings.language.description': 'Choose the language for Vibe Study UI, prompts, and course artifacts. "Auto" follows the DSH UI language for UI text and uses Chinese for teaching by default.',
  'settings.language.auto': 'Auto (DSH UI / system)',
  'settings.language.zh': '简体中文',
  'settings.language.en': 'English',
  'settings.language.saved': 'Saved and applied',
  'settings.language.saveFailed': 'Save failed: {message}',
}
