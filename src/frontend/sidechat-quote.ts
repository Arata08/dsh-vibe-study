// 把课件里选中的文字送进右侧追问的输入框：那个输入框是 better-sidebar 自己的受控 textarea，
// 没有对外的写入接口，只能按原生 setter 写值再补一次 input 事件，React 才认账

// better-sidebar 的样式类名带哈希前缀、后缀稳定，按后缀找比按整串类名找更耐久
const COMPOSER_SELECTOR = 'textarea[class*="sidechatComposerInput"]'

function composerOrNull(): HTMLTextAreaElement | null {
  const found = document.querySelector(COMPOSER_SELECTOR)
  return found instanceof HTMLTextAreaElement ? found : null
}

// 引文按 Markdown 引用块排版：只包选中的那几句，不添「引自哪节课」这类抬头，
// 抬头模型本来就能从上下文看出来，写进输入框只是替用户多打了字
export function quoteBlockOf(text: string): string {
  const lines = text.split('\n').map(line => line === '' ? '>' : `> ${line}`).join('\n')
  return `${lines}\n\n`
}

// 追加到现有草稿后面，不覆盖用户已经写了一半的内容
export function appendQuoteToSideChat(block: string): boolean {
  const composer = composerOrNull()
  if (composer === null) return false

  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  if (setter === undefined) return false

  setter.call(composer, `${composer.value}${block}`)
  composer.dispatchEvent(new Event('input', {bubbles: true}))
  composer.focus()
  return true
}

// 追问刚开出来时输入框要等一瞬才挂上，故轮询到它出现为止
export async function waitForSideChatComposer(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (composerOrNull() !== null) return true
    await new Promise(resolve => setTimeout(resolve, 150))
  }

  return composerOrNull() !== null
}
