// 화면 사이의 구분선 두 개: 컨트롤 패널 너비, 그리고 2D와 3D의 비율.

/** 2D와 3D는 이 너비(px)보다 좁아지지 않게 한다. */
export const MIN_PANE = 300
export const PANEL = { min: 220, max: 480, initial: 288 }
/** 구분선 하나의 너비. style.css의 격자와 같아야 한다. */
const BAR = 7

/** 2D가 차지할 비율. total은 두 화면 너비의 합이다. */
export function clampRatio(ratio: number, total: number): number {
  const min = Math.min(0.5, MIN_PANE / Math.max(1, total))
  return Math.min(1 - min, Math.max(min, Number.isFinite(ratio) ? ratio : 0.5))
}

/** 컨트롤 패널 너비. 창이 좁으면 2D·3D 자리를 먼저 남긴다. */
export function clampPanel(width: number, appWidth: number): number {
  const max = Math.max(PANEL.min, Math.min(PANEL.max, appWidth - MIN_PANE * 2 - BAR * 2))
  return Math.round(Math.min(max, Math.max(PANEL.min, Number.isFinite(width) ? width : PANEL.initial)))
}

/** 구분선 하나의 조작: 끌기, 두 번 눌러 처음대로, 좌우 방향키. */
function attachBar(
  app: HTMLElement,
  bar: HTMLElement,
  options: {
    /** 지금 구분선의 화면 x 좌표를 끌어간 x로 옮긴다. */
    moveTo: (x: number) => void
    reset: () => void
  },
) {
  const x = () => bar.getBoundingClientRect().left
  let drag: { offset: number } | null = null
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    drag = { offset: e.clientX - x() }
    bar.setPointerCapture(e.pointerId)
    app.classList.add('resizing')
  })
  bar.addEventListener('pointermove', (e) => {
    if (drag) options.moveTo(e.clientX - drag.offset)
  })
  const stop = () => {
    drag = null
    app.classList.remove('resizing')
  }
  bar.addEventListener('pointerup', stop)
  bar.addEventListener('pointercancel', stop)
  bar.addEventListener('dblclick', options.reset)
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation() // 선택한 가구가 방향키로 움직이지 않게
    options.moveTo(x() + (e.key === 'ArrowLeft' ? -20 : 20))
  })
}

export function createSplitters(
  app: HTMLElement,
  elements: { panelBar: HTMLElement; panel: HTMLElement; bar: HTMLElement; left: HTMLElement; right: HTMLElement },
) {
  const { panelBar, panel, bar, left, right } = elements
  const load = (key: string, fallback: number) => Number(localStorage.getItem(key) ?? fallback) || fallback
  // 새로고침해도 나눈 위치를 기억한다.
  const save = (key: string, value: number) => localStorage.setItem(key, String(value))

  let panelWidth = load('planner.panel', PANEL.initial)
  let ratio = load('planner.split', 0.5)
  const total = () => left.getBoundingClientRect().width + right.getBoundingClientRect().width

  const apply = () => {
    const width = clampPanel(panelWidth, app.getBoundingClientRect().width)
    app.style.setProperty('--panel', `${width}px`)
    panelBar.setAttribute('aria-valuenow', String(width))
    // 창 크기가 바뀌어도 비율이 유지되게 2D·3D는 px 대신 fr로 나눈다.
    const shown = clampRatio(ratio, total())
    app.style.setProperty('--left', `${shown}fr`)
    app.style.setProperty('--right', `${1 - shown}fr`)
    bar.setAttribute('aria-valuenow', String(Math.round(shown * 100)))
  }
  const setPanel = (width: number) => {
    panelWidth = clampPanel(width, app.getBoundingClientRect().width)
    save('planner.panel', panelWidth)
    apply()
  }
  const setRatio = (next: number) => {
    ratio = clampRatio(next, total())
    save('planner.split', ratio)
    apply()
  }

  attachBar(app, panelBar, {
    moveTo: (x) => setPanel(x - panel.getBoundingClientRect().left),
    reset: () => setPanel(PANEL.initial),
  })
  attachBar(app, bar, {
    moveTo: (x) => setRatio((x - left.getBoundingClientRect().left) / total()),
    reset: () => setRatio(0.5),
  })
  window.addEventListener('resize', apply)
  apply()
}
