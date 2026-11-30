import './style.css'
import type { CatalogItem, Layout } from '../shared/types.ts'
import { api } from './api.ts'
import { createAutosave } from './autosave.ts'
import { $ } from './dom.ts'
import { createOriginalView } from './originalView.ts'
import { createPanel, loadDocument } from './panel.ts'
import { createSplitters } from './splitter.ts'
import { createStore, type Store } from './store.ts'
import { createView2d } from './view2d/view2d.ts'
import { createView3d } from './view3d/scene.ts'

const app = $('#app')
app.innerHTML = `
  <aside id="panel"></aside>
  <div id="panel-splitter" class="splitter" role="separator" aria-orientation="vertical" aria-label="컨트롤 패널 너비 조절" aria-valuemin="220" aria-valuemax="480" tabindex="0" title="끌어서 패널 너비 조절 · 두 번 누르면 처음대로"></div>
  <main id="pane-2d">
    <div class="banner" hidden><span></span><button type="button">닫고 내 배치로</button></div>
    <dialog id="original"><div class="row"><strong>원본 이미지 <small>아래 2D 도면과 비교하세요</small></strong><button type="button" data-reconvert>이 이미지로 다시 변환</button><button type="button" data-close>닫기</button></div><div class="image-view" title="휠로 확대·축소 · 끌어서 이동 · 두 번 누르면 전체 보기"><img alt="올린 평면도 원본" draggable="false"><div class="zoom-buttons"><button type="button" data-zoom-out aria-label="원본 축소">−</button><span data-zoom-label>100%</span><button type="button" data-zoom-in aria-label="원본 확대">＋</button><button type="button" data-zoom-fit>전체</button></div></div></dialog>
    <div id="row-splitter" role="separator" aria-orientation="horizontal" aria-label="원본 이미지와 2D 도면 높이 조절" aria-valuemin="0" aria-valuemax="100" tabindex="0" title="끌어서 높이 조절 · 두 번 누르면 처음대로"></div>
    <div class="canvas" id="view2d"></div>
    <p class="keys"><span><kbd>드래그</kbd> 이동</span><span><kbd>R</kbd> 회전</span><span><kbd>←↑↓→</kbd> 1cm</span><span><kbd>Delete</kbd> 삭제</span><span><kbd>⌘D</kbd> 복제</span><span><kbd>⌘Z</kbd> 취소</span></p>
  </main>
  <div id="splitter" class="splitter" role="separator" aria-orientation="vertical" aria-label="2D와 3D 너비 조절" aria-valuemin="0" aria-valuemax="100" tabindex="0" title="끌어서 너비 조절 · 두 번 누르면 반반"></div>
  <div id="view3d"></div>
  <p class="toast" role="status" hidden></p>`
let toastTimer: ReturnType<typeof setTimeout> | undefined
const toast = (message: string) => {
  const el = $('.toast')
  el.textContent = message
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), 5000)
}

createSplitters(app, {
  panelBar: $('#panel-splitter'), panel: $('#panel'), bar: $('#splitter'), left: $('#pane-2d'), right: $('#view3d'),
})

createOriginalView($('#pane-2d'), $('#original'), $('#row-splitter'))

async function start() {
  const [{ plans, lastPlan }, catalog] = await Promise.all([
    api<{ plans: { id: string }[]; lastPlan: string }>('plans'),
    api<CatalogItem[]>('catalog'),
  ])
  const doc = await loadDocument(plans.some((p) => p.id === lastPlan) ? lastPlan : 'example')

  const autosave = createAutosave(
    (layout: Layout) => api(`layout/${layout.plan}`, 'PUT', layout),
    (message) => message && toast(message),
  )
  // 상태 원본은 이 store 하나다. 2D, 3D, 패널이 같은 store를 구독한다.
  const store = createStore({ ...doc, catalog }, autosave.queue)

  const view2d = createView2d($('#view2d'), store)
  const view3d = createView3d($('#view3d'), store, view2d.showWalker)
  createPanel($('#panel'), { store, center: view2d.center, flushSave: autosave.flush, toast })

  const banner = $('.banner')
  store.subscribe((s) => {
    banner.hidden = !s.preview
    $('span', banner).textContent = s.preview ? `${s.preview} 미리보기 · 저장하지 않아요` : ''
  })
  $('button', banner).addEventListener('click', () => store.closePreview())
  bindKeys(store, view3d.focus)

  // 새로고침 직전에 아직 보내지 못한 배치를 마저 보낸다.
  window.addEventListener('pagehide', () => {
    for (const layout of autosave.pendingLayouts()) {
      fetch(`/api/layout/${layout.plan}`, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(layout) })
    }
  })
}

function bindKeys(store: Store, focus: () => void) {
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  window.addEventListener('keydown', (e) => {
    if ((e.target as Element).closest('input, select, textarea')) return
    const s = store.get()
    const command = e.metaKey || e.ctrlKey
    if (command && e.code === 'KeyZ') {
      e.preventDefault()
      return store.undo()
    }
    const item = s.items.find((i) => i.id === s.selectedId)
    if (!item) return
    if (command) {
      if (e.code === 'KeyD') {
        e.preventDefault()
        store.duplicate(item.id)
      }
      return
    }
    // 한글 입력 상태에서도 동작하게 글자가 아니라 키 위치(code)로 본다.
    if (e.code === 'KeyR') store.rotate(item.id)
    else if (e.code === 'KeyF') focus()
    else if (e.key === 'Delete' || e.key === 'Backspace') store.remove(item.id)
    else if (e.key === 'Escape') store.select(null)
    else if (ARROWS[e.key]) {
      const [dx, dy] = ARROWS[e.key]!
      store.updateItem(item.id, { x: item.x + dx, y: item.y + dy })
    } else return
    e.preventDefault()
  })
}

start().catch((error: Error) => toast(`앱을 시작하지 못했어요: ${error.message}`))
