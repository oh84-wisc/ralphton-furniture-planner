// 2D와 3D 사이의 구분선. 끌어서 두 화면의 너비를 나눈다.

/** 한쪽이 이 너비(px)보다 좁아지지 않게 한다. */
export const MIN_PANE = 300

/** 2D가 차지할 비율. total은 두 화면 너비의 합이다. */
export function clampRatio(ratio: number, total: number): number {
  const min = Math.min(0.5, MIN_PANE / Math.max(1, total))
  return Math.min(1 - min, Math.max(min, Number.isFinite(ratio) ? ratio : 0.5))
}

const KEY = 'planner.split'

export function createSplitter(app: HTMLElement, bar: HTMLElement, left: HTMLElement, right: HTMLElement) {
  const total = () => left.getBoundingClientRect().width + right.getBoundingClientRect().width
  let ratio = Number(localStorage.getItem(KEY) ?? 0.5) || 0.5

  // 창 크기가 바뀌어도 비율이 유지되게 px 대신 fr로 나눈다.
  const apply = () => {
    const shown = clampRatio(ratio, total())
    app.style.setProperty('--left', `${shown}fr`)
    app.style.setProperty('--right', `${1 - shown}fr`)
    bar.setAttribute('aria-valuenow', String(Math.round(shown * 100)))
  }
  const set = (next: number) => {
    ratio = clampRatio(next, total())
    localStorage.setItem(KEY, String(ratio)) // 새로고침해도 나눈 위치를 기억한다
    apply()
  }

  let drag: { offset: number } | null = null
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    drag = { offset: e.clientX - bar.getBoundingClientRect().left }
    bar.setPointerCapture(e.pointerId)
    app.classList.add('resizing')
  })
  bar.addEventListener('pointermove', (e) => {
    if (drag) set((e.clientX - drag.offset - left.getBoundingClientRect().left) / total())
  })
  const stop = () => {
    drag = null
    app.classList.remove('resizing')
  }
  bar.addEventListener('pointerup', stop)
  bar.addEventListener('pointercancel', stop)
  bar.addEventListener('dblclick', () => set(0.5))
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation() // 선택한 가구가 방향키로 움직이지 않게
    set(clampRatio(ratio, total()) + (e.key === 'ArrowLeft' ? -0.02 : 0.02))
  })
  window.addEventListener('resize', apply)
  apply()
}
