// 선택한 가구 정보(Figma 우측 패널 모양). X, Y, 회전만 고칠 수 있다.
import { roomAt } from '../../shared/geometry.ts'
import { violationsByItem } from '../../shared/rules.ts'
import { selectedRect, type State, type Store } from '../store.ts'
import { esc, won } from '../dom.ts'
import { ruleText } from '../view2d/draw.ts'

export function createPopover(el: HTMLElement, store: Store) {
  el.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement | HTMLSelectElement
    const id = store.get().selectedId
    const value = Number(input.value)
    if (!id || input.value === '' || !Number.isFinite(value)) return render(store.get())
    store.updateItem(id, { [input.name]: value })
  })
  el.addEventListener('click', (e) => {
    const action = (e.target as Element).closest<HTMLButtonElement>('[data-action]')?.dataset.action
    const id = store.get().selectedId
    if (!action) return
    if (action === 'close' || !id) return store.select(null)
    if (action === 'rotate') store.rotate(id)
    if (action === 'duplicate') store.duplicate(id)
    if (action === 'remove') store.remove(id)
  })

  function render(s: State) {
    const found = s.selectedId ? selectedRect(s, s.selectedId) : null
    el.hidden = !found
    if (!found) return
    const { item, c } = found
    const rules = violationsByItem(s.violations).get(item.id)
    const round = (n: number) => Math.round(n * 10) / 10
    el.innerHTML = `
      <header><strong>${esc(c.name)}</strong><button type="button" data-action="close" aria-label="닫기">✕</button></header>
      <section><h4>위치</h4>
        <div class="fields">
          <label>X<input name="x" type="number" step="1" value="${round(item.x)}"></label>
          <label>Y<input name="y" type="number" step="1" value="${round(item.y)}"></label>
          <label class="wide">회전<select name="rotation">${[0, 90, 180, 270].map((r) => `<option value="${r}"${r === item.rotation ? ' selected' : ''}>${r}°</option>`).join('')}</select></label>
        </div>
      </section>
      <section><h4>정보</h4>
        <dl>
          <dt>크기</dt><dd>${c.width} × ${c.depth} × ${c.height} cm<br><small>가로 × 깊이 × 높이</small></dd>
          <dt>가격</dt><dd>${won(c.price)}</dd>
          <dt>방</dt><dd>${esc(roomAt(s.plan, item)?.name ?? '방 밖')}</dd>
        </dl>
      </section>
      <section><h4>위반</h4>${rules ? `<ul class="rules">${ruleText(rules).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="ok">위반 없음</p>'}</section>
      <footer>
        <button type="button" data-action="rotate">회전 R</button>
        <button type="button" data-action="duplicate">복제 ⌘D</button>
        <button type="button" data-action="remove">삭제</button>
      </footer>`
  }
  return render
}
