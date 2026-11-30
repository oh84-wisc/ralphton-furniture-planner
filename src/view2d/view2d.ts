// 2D 평면도 화면: 확대·이동, 가구 끌기, 위반 tooltip, 벽까지 거리.
import { footprint } from '../../shared/geometry.ts'
import { snapPosition, wallDistances, GRID } from '../../shared/snap.ts'
import type { Point } from '../../shared/types.ts'
import { ringBell } from '../bell.ts'
import { selectedRect, type State, type Store } from '../store.ts'
import { $, esc } from '../dom.ts'
import { blockedRoomsSvg, furnitureSvg, planBounds, planSvg, roomLabelsSvg, shownOpeningSpaces, violationTexts } from './draw.ts'

export function createView2d(host: HTMLElement, store: Store) {
  host.innerHTML = `
    <svg class="plan" tabindex="0"><g id="g-plan"></g><g id="g-open"></g><g id="g-items"></g><g id="g-labels"></g><g id="g-dist"></g><g id="g-walker"></g></svg>
    <div class="tooltip" hidden></div>
    <button class="fit" type="button">전체 보기</button>`
  const svg = $<SVGSVGElement>('svg', host)
  const tooltip = $('.tooltip', host)
  const layer = (id: string) => $<SVGGElement>(`#${id}`, svg)
  let view = { cx: 0, cy: 0, scale: 1 } // scale: 화면 1px이 몇 cm인지
  let drawnPlan: unknown
  let drawnDoors: unknown
  let adjusted = false // 사용자가 확대·이동했는지
  type Gesture =
    | { kind: 'item'; id: string; offset: Point; start: Point; moved: boolean }
    | { kind: 'pan'; start: Point; origin: Point; moved: boolean; door?: string }
  let gesture: Gesture | null = null

  const applyView = () => {
    const { width, height } = svg.getBoundingClientRect()
    const w = width * view.scale
    const h = height * view.scale
    svg.setAttribute('viewBox', `${view.cx - w / 2} ${view.cy - h / 2} ${w || 1} ${h || 1}`)
  }
  const fit = () => {
    adjusted = false
    const b = planBounds(store.get().plan)
    const { width, height } = svg.getBoundingClientRect()
    view = {
      cx: (b.x0 + b.x1) / 2,
      cy: (b.y0 + b.y1) / 2,
      scale: Math.max((b.x1 - b.x0 + 100) / (width || 1), (b.y1 - b.y0 + 100) / (height || 1)),
    }
    applyView()
  }
  const toPlan = (e: { clientX: number; clientY: number }): Point => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return { x: p.x, y: p.y }
  }

  const render = (s: State) => {
    if (s.plan !== drawnPlan) {
      drawnPlan = s.plan
      drawnDoors = s.closedDoors
      layer('g-plan').innerHTML = planSvg(s.plan, s.closedDoors)
      fit()
    } else if (s.closedDoors !== drawnDoors) {
      drawnDoors = s.closedDoors
      layer('g-plan').innerHTML = planSvg(s.plan, s.closedDoors) // 보던 확대·위치는 그대로 둔다.
    }
    // 끄는 동안에는 방 이름이 따라 움직이지 않게 놓은 뒤에 자리를 다시 잡는다.
    if (!s.draggingId) {
      const catalog = new Map(s.catalog.map((c) => [c.id, c]))
      const rects = s.items.flatMap((i) => {
        const c = catalog.get(i.catalogId)
        if (!c) return []
        // 러그 같은 낮은 가구는 넓으므로 가운데 이름표 자리만 피한다.
        return [c.height > 2 ? footprint(i, c) : { x0: i.x - 30, x1: i.x + 30, y0: i.y - 14, y1: i.y + 14 }]
      })
      layer('g-labels').innerHTML = roomLabelsSvg(s.plan, rects)
    }
    layer('g-items').innerHTML = furnitureSvg(s)
    layer('g-open').innerHTML = blockedRoomsSvg(s) + shownOpeningSpaces(s)
      .map(({ rect: r, bad }) => `<rect class="open-space${bad ? ' bad' : ''}" x="${r.x0}" y="${r.y0}" width="${r.x1 - r.x0}" height="${r.y1 - r.y0}"/>`)
      .join('')
    const dragged = s.draggingId ? selectedRect(s, s.draggingId) : null
    layer('g-dist').innerHTML = dragged
      ? wallDistances(s.plan, dragged.rect)
          .filter((d) => d.cm > 0.5)
          .map((d) => {
            const x = (d.from.x + d.to.x) / 2
            const y = (d.from.y + d.to.y) / 2
            return `<line class="dist" x1="${d.from.x}" y1="${d.from.y}" x2="${d.to.x}" y2="${d.to.y}"/><text class="dist-label" x="${x}" y="${y}" font-size="${13 * view.scale}">${Math.round(d.cm)}cm</text>`
          })
          .join('')
      : ''
  }

  const showTooltip = (e: PointerEvent) => {
    const id = (e.target as Element).closest<SVGGElement>('.item')?.dataset.id
    const texts = id && !gesture ? violationTexts(store.get().violations, id) : []
    tooltip.hidden = texts.length === 0
    if (tooltip.hidden) return
    tooltip.innerHTML = texts.map((t) => `<div>${esc(t)}</div>`).join('')
    const box = host.getBoundingClientRect()
    tooltip.style.left = `${Math.min(e.clientX - box.left + 14, box.width - tooltip.offsetWidth - 8)}px`
    tooltip.style.top = `${e.clientY - box.top + 14}px`
  }

  svg.addEventListener('pointerdown', (e) => {
    svg.focus()
    tooltip.hidden = true
    const id = e.button === 0 ? (e.target as Element).closest<SVGGElement>('.item')?.dataset.id : undefined
    const start = { x: e.clientX, y: e.clientY }
    const item = id ? store.get().items.find((i) => i.id === id) : undefined
    if (item) {
      const p = toPlan(e)
      gesture = { kind: 'item', id: item.id, offset: { x: item.x - p.x, y: item.y - p.y }, start, moved: false }
      store.select(item.id)
      if (selectedRect(store.get(), item.id)?.c.category === 'bell') ringBell()
    } else {
      const door = (e.target as Element).closest<SVGGElement>('[data-kind=door]')?.dataset.id
      gesture = { kind: 'pan', start, origin: { x: view.cx, y: view.cy }, moved: false, door: e.button === 0 ? door : undefined }
    }
    svg.setPointerCapture(e.pointerId)
  })
  svg.addEventListener('pointermove', (e) => {
    if (!gesture) return showTooltip(e)
    const dx = e.clientX - gesture.start.x
    const dy = e.clientY - gesture.start.y
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return
    if (gesture.kind === 'pan') {
      gesture.moved = true
      adjusted = true
      view.cx = gesture.origin.x - dx * view.scale
      view.cy = gesture.origin.y - dy * view.scale
      return applyView()
    }
    if (!gesture.moved) {
      gesture.moved = true
      store.startDrag(gesture.id)
    }
    const found = selectedRect(store.get(), gesture.id)
    if (!found) return
    const p = toPlan(e)
    const r = footprint(found.item, found.c)
    store.dragTo(
      snapPosition(store.get().plan, { x: p.x + gesture.offset.x, y: p.y + gesture.offset.y }, r.x1 - r.x0, r.y1 - r.y0),
    )
  })
  const finish = () => {
    if (gesture?.kind === 'pan' && !gesture.moved) {
      if (gesture.door) store.toggleDoor(gesture.door) // 문을 누르면 여닫는다.
      else store.select(null)
    }
    gesture = null
    store.endDrag()
  }
  svg.addEventListener('pointerup', finish)
  svg.addEventListener('pointercancel', finish)
  svg.addEventListener('pointerleave', () => (tooltip.hidden = true))
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const before = toPlan(e)
      const next = Math.min(20, Math.max(0.15, view.scale * Math.exp(e.deltaY * 0.0015)))
      // 마우스 아래 지점이 그대로 있게 확대·축소한다.
      view.cx = before.x + (view.cx - before.x) * (next / view.scale)
      view.cy = before.y + (view.cy - before.y) * (next / view.scale)
      view.scale = next
      adjusted = true
      applyView()
    },
    { passive: false },
  )
  $('.fit', host).addEventListener('click', fit)
  new ResizeObserver(() => (adjusted ? applyView() : fit())).observe(host)
  store.subscribe(render)
  requestAnimationFrame(fit)

  return {
    /** 1인칭으로 둘러보는 위치와 보는 방향을 도면에 표시한다. */
    showWalker(pose: { x: number; y: number; yaw: number } | null) {
      if (!pose) {
        layer('g-walker').innerHTML = ''
        return
      }
      const at = (angle: number, r: number) => `${pose.x + Math.cos(pose.yaw + angle) * r},${pose.y + Math.sin(pose.yaw + angle) * r}`
      layer('g-walker').innerHTML = `<g class="walker"><path d="M ${pose.x},${pose.y} L ${at(-0.55, 120)} L ${at(0.55, 120)} Z"/><circle cx="${pose.x}" cy="${pose.y}" r="22"/></g>`
    },
    /** 지금 보이는 화면의 가운데(도면 좌표). 새 가구를 여기에 놓는다. */
    center: (): Point => ({ x: Math.round(view.cx / GRID) * GRID, y: Math.round(view.cy / GRID) * GRID }),
  }
}
