// 원본 이미지 칸: 2D 도면과의 위아래 구분선, 그리고 이미지 확대·축소와 이동.

export const MAX_ZOOM = 8
/** 원본 칸과 2D 도면이 각각 남겨야 하는 최소 높이(px). */
export const MIN_ORIGINAL = 140
export const MIN_PLAN = 200
const INITIAL_SHARE = 0.46

export interface Zoom {
  scale: number
  x: number
  y: number
}

export const FIT: Zoom = { scale: 1, x: 0, y: 0 }

/** 이미지가 칸 밖으로 벗어나 빈 곳이 생기지 않게 한다. */
export function clampZoom(z: Zoom, width: number, height: number): Zoom {
  const scale = Math.min(MAX_ZOOM, Math.max(1, z.scale))
  const clamp = (v: number, size: number) => Math.min(0, Math.max(size * (1 - scale), v))
  return { scale, x: clamp(z.x, width), y: clamp(z.y, height) }
}

/** 칸 안의 점(px, py)이 제자리에 있도록 factor배 확대·축소한다. */
export function zoomAt(z: Zoom, px: number, py: number, factor: number, width: number, height: number): Zoom {
  const scale = Math.min(MAX_ZOOM, Math.max(1, z.scale * factor))
  const k = scale / z.scale
  return clampZoom({ scale, x: px - (px - z.x) * k, y: py - (py - z.y) * k }, width, height)
}

/** 원본 칸의 높이. 창이 낮으면 두 칸이 높이를 나눠 갖는다. */
export function clampOriginalHeight(height: number, total: number): number {
  const max = Math.max(MIN_ORIGINAL, total - MIN_PLAN)
  return Math.round(Math.min(max, Math.max(MIN_ORIGINAL, height)))
}

export function createOriginalView(pane: HTMLElement, panel: HTMLElement, bar: HTMLElement) {
  const frame = panel.querySelector<HTMLElement>('.image-view')!
  const image = frame.querySelector('img')!
  const label = panel.querySelector<HTMLElement>('[data-zoom-label]')!

  // ── 확대·축소와 이동 ──
  let zoom = FIT
  const show = (next: Zoom) => {
    zoom = next
    image.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`
    label.textContent = `${Math.round(zoom.scale * 100)}%`
    frame.classList.toggle('zoomed', zoom.scale > 1)
  }
  const size = () => frame.getBoundingClientRect()
  const zoomBy = (factor: number, clientX?: number, clientY?: number) => {
    const r = size()
    show(zoomAt(zoom, (clientX ?? r.left + r.width / 2) - r.left, (clientY ?? r.top + r.height / 2) - r.top, factor, r.width, r.height))
  }
  frame.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoomBy(Math.exp(-e.deltaY * 0.0020), e.clientX, e.clientY)
    },
    { passive: false },
  )
  let drag: { x: number; y: number; from: Zoom } | null = null
  frame.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target as Element).closest('.zoom-buttons')) return
    e.preventDefault()
    drag = { x: e.clientX, y: e.clientY, from: zoom }
    frame.setPointerCapture(e.pointerId)
  })
  frame.addEventListener('pointermove', (e) => {
    if (!drag) return
    const r = size()
    show(clampZoom({ scale: zoom.scale, x: drag.from.x + e.clientX - drag.x, y: drag.from.y + e.clientY - drag.y }, r.width, r.height))
  })
  for (const type of ['pointerup', 'pointercancel'] as const) frame.addEventListener(type, () => (drag = null))
  frame.addEventListener('dblclick', (e) => {
    if (!(e.target as Element).closest('.zoom-buttons')) show(FIT)
  })
  panel.querySelector('[data-zoom-in]')!.addEventListener('click', () => zoomBy(1.5))
  panel.querySelector('[data-zoom-out]')!.addEventListener('click', () => zoomBy(1 / 1.5))
  panel.querySelector('[data-zoom-fit]')!.addEventListener('click', () => show(FIT))
  image.addEventListener('load', () => show(FIT)) // 다른 도면의 원본은 전체 보기부터
  new ResizeObserver(() => {
    const r = size()
    if (r.width && r.height) show(clampZoom(zoom, r.width, r.height))
  }).observe(frame)

  // ── 원본 칸과 2D 도면 사이의 구분선 ──
  let wanted = Number(localStorage.getItem('planner.original')) || 0
  const total = () => pane.getBoundingClientRect().height
  const apply = () => {
    if (!total()) return
    const height = clampOriginalHeight(wanted || total() * INITIAL_SHARE, total())
    pane.style.setProperty('--original', `${height}px`)
    bar.setAttribute('aria-valuenow', String(Math.round((height / total()) * 100)))
  }
  const set = (height: number) => {
    wanted = clampOriginalHeight(height, total())
    localStorage.setItem('planner.original', String(wanted))
    apply()
  }
  let resize: { offset: number } | null = null
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    resize = { offset: e.clientY - bar.getBoundingClientRect().top }
    bar.setPointerCapture(e.pointerId)
  })
  bar.addEventListener('pointermove', (e) => {
    if (resize) set(e.clientY - resize.offset - panel.getBoundingClientRect().top)
  })
  for (const type of ['pointerup', 'pointercancel'] as const) bar.addEventListener(type, () => (resize = null))
  bar.addEventListener('dblclick', () => {
    wanted = 0
    localStorage.removeItem('planner.original')
    apply()
  })
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    e.stopPropagation() // 선택한 가구가 방향키로 움직이지 않게
    set(panel.getBoundingClientRect().height + (e.key === 'ArrowUp' ? -20 : 20))
  })
  new ResizeObserver(apply).observe(pane)
}
