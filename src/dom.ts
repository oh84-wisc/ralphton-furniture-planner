export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const won = (n: number) => (n > 0 ? `${n.toLocaleString('ko-KR')}원` : '가격 미입력')

export function $<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  return root.querySelector<T>(selector)!
}
