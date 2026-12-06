// 平台模块表提供 react-dom，但仓库里没装它的类型包；这里只声明本项目用到的那个入口

declare module 'react-dom' {
  import type {ReactNode} from 'react'

  // 把内容挂到 body 上：全屏面板必须脱离聊天流的 transform 祖先，否则 position:fixed 会退化成相对祖先定位
  export function createPortal(children: ReactNode, container: Element | DocumentFragment): ReactNode
}
