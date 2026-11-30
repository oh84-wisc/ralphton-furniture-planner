// 도면과 가구를 SVG 문자열로 만든다. DOM 없이 테스트할 수 있다.
import {
  doorSwing, footprint, openingZone, polygonArea, rectInPolygon, toM2, toPyeong, wallFrame, type Rect,
} from '../../shared/geometry.ts'
import { openingSpace, RULE_LABELS, violationsByItem, type Violation } from '../../shared/rules.ts'
import { blockedText } from '../../shared/paths.ts'
import type { Plan, Point } from '../../shared/types.ts'
import type { State } from '../store.ts'
import { esc } from '../dom.ts'

const pts = (list: Point[]) => list.map((p) => `${p.x},${p.y}`).join(' ')

export function planBounds(plan: Plan) {
  const all = plan.walls.flatMap((w) => [w.a, w.b])
  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** 방 안에 이름표를 둘 위치. 중심이 방 밖(ㄱ자)이면 방 안의 점을 찾는다. */
export function labelPoint(poly: Point[]): Point {
  const xs = poly.map((p) => p.x)
  const ys = poly.map((p) => p.y)
  const mid = (list: number[]) => [...new Set(list)].sort((a, b) => a - b)
  const xCuts = mid(xs)
  const yCuts = mid(ys)
  let best = { x: poly[0]!.x, y: poly[0]!.y }
  let score = -1
  const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  const cells = [center]
  for (let i = 1; i < xCuts.length; i++)
    for (let j = 1; j < yCuts.length; j++)
      cells.push({ x: (xCuts[i - 1]! + xCuts[i]!) / 2, y: (yCuts[j - 1]! + yCuts[j]!) / 2 })
  for (const [index, c] of cells.entries()) {
    let inside = false
    let clearance = Infinity
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!
      const b = poly[j]!
      if (a.y > c.y !== b.y > c.y && c.x < ((b.x - a.x) * (c.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
      const t = Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (len2 || 1)))
      clearance = Math.min(clearance, Math.hypot(c.x - a.x - t * (b.x - a.x), c.y - a.y - t * (b.y - a.y)))
    }
    if (!inside) continue
    if (index === 0 && clearance > 80) return c
    if (clearance > score) {
      score = clearance
      best = c
    }
  }
  return best
}

export function planSvg(plan: Plan, closed: string[] = []): string {
  const rooms = plan.rooms.map(
    (r) => `<polygon data-kind="room" class="room${r.name.includes('욕실') || r.name.includes('발코니') ? ' wet' : ''}" points="${pts(r.polygon)}"/>`,
  )
  const walls = plan.walls.map((w) => {
    const f = wallFrame(w)
    const h = w.thickness / 2
    // 모서리가 비지 않게 양끝을 두께의 절반만큼 늘려 그린다.
    return `<polygon data-kind="wall" class="wall" points="${pts([f.at(-h, h), f.at(f.len + h, h), f.at(f.len + h, -h), f.at(-h, -h)])}"/>`
  })
  const openings = plan.openings.map((o) => {
    const wall = plan.walls.find((w) => w.id === o.wall)!
    const h = wall.thickness / 2
    const f = wallFrame(wall)
    const gap = `<polygon class="gap" points="${pts(openingZone(wall, o, 1, -h - 0.5, h + 0.5))}"/>`
    const line = (cls: string, off: number, from = -o.width / 2, to = o.width / 2) => {
      const a = f.at(o.t + from, off)
      const b = f.at(o.t + to, off)
      return `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`
    }
    if (o.type === 'window') {
      return `<g data-kind="window">${gap}${line('window', h * 0.7)}${line('window thin', 0)}${line('window', -h * 0.7)}</g>`
    }
    if (o.type === 'sliding-door') {
      return `<g data-kind="sliding-door">${gap}${line('slide', h * 0.3, -o.width / 2, o.width * 0.08)}${line('slide', -h * 0.3, -o.width * 0.08, o.width / 2)}</g>`
    }
    const s = doorSwing(plan, o, 1)
    const shut = closed.includes(o.id)
    const end = shut ? s.closedEnd : s.openEnd
    // 눈에 안 보이는 굵은 영역을 둬서 문을 누르기 쉽게 한다.
    const hit = `<polygon class="door-hit" points="${pts([s.hinge, ...doorSwing(plan, o, 12).arc])}"/>`
    return `<g data-kind="door" data-id="${esc(o.id)}" class="door${shut ? ' shut' : ''}">${gap}${hit}<line class="leaf" x1="${s.hinge.x}" y1="${s.hinge.y}" x2="${end.x}" y2="${end.y}"/><path class="swing" d="M ${s.closedEnd.x} ${s.closedEnd.y} A ${o.width} ${o.width} 0 0 ${s.sweep > 0 ? 1 : 0} ${s.openEnd.x} ${s.openEnd.y}"/></g>`
  })
  return rooms.join('') + walls.join('') + openings.join('')
}

/** 가구에 가려지지 않는 이름표 자리. 기본 자리에서 가까운 빈 곳을 찾고, 없으면 가장 덜 겹치는 곳. */
export function freeLabelPoint(poly: Point[], rects: Rect[]): Point {
  const base = labelPoint(poly)
  // 이름표(두 줄)가 차지하는 대략의 크기
  const box = (c: Point): Rect => ({ x0: c.x - 70, x1: c.x + 70, y0: c.y - 30, y1: c.y + 30 })
  const covered = (c: Point) => {
    const b = box(c)
    return rects.reduce(
      (sum, r) => sum + Math.max(0, Math.min(b.x1, r.x1) - Math.max(b.x0, r.x0)) * Math.max(0, Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0)),
      0,
    )
  }
  if (covered(base) === 0) return base
  const xs = poly.map((p) => p.x)
  const ys = poly.map((p) => p.y)
  const candidates: Point[] = []
  for (let x = Math.min(...xs) + 75; x <= Math.max(...xs) - 75; x += 20)
    for (let y = Math.min(...ys) + 35; y <= Math.max(...ys) - 35; y += 20)
      if (rectInPolygon(box({ x, y }), poly)) candidates.push({ x, y })
  const distance = (c: Point) => Math.hypot(c.x - base.x, c.y - base.y)
  candidates.sort((a, b) => distance(a) - distance(b))
  let best = base
  for (const c of candidates) {
    if (covered(c) < covered(best)) best = c
    if (covered(best) === 0) break
  }
  return best
}

export function roomLabelsSvg(plan: Plan, rects: Rect[] = []): string {
  return plan.rooms
    .map((r) => {
      const c = freeLabelPoint(r.polygon, rects)
      const m2 = toM2(polygonArea(r.polygon))
      return `<g data-kind="room-label" class="room-label"><text x="${c.x}" y="${c.y - 8}" class="room-name">${esc(r.name)}</text><text x="${c.x}" y="${c.y + 20}" class="room-area">${m2.toFixed(1)}㎡ · ${toPyeong(m2).toFixed(1)}평</text></g>`
    })
    .join('')
}

/** 어두운 가구 위에는 흰 글자를 쓴다. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.replace('#', ''), 16)
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 140
}

/** 글자 폭 어림값(글자 크기 1 기준). 한글은 거의 정사각형이다. */
const textUnits = (text: string) => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 0.95 : 0.55), 0)

/** 가구 안에 들어가는 이름표. 세로로 긴 가구는 글자를 세우고, 넘치면 줄인다. */
export function itemLabel(name: string, w: number, h: number) {
  const vertical = h > w * 1.25
  const long = (vertical ? h : w) - 8
  const short = vertical ? w : h
  // 짧은 이름은 글자를 줄여서라도 다 보여 주고, 그래도 넘치면 말줄임한다.
  const size = Math.max(11, Math.min(20, short * 0.42, long / textUnits(name)))
  if (short < 20 || long < size * 2) return null
  if (textUnits(name) * size <= long + 0.5) return { text: name, size, vertical }
  let text = name
  while (text.length > 1 && textUnits(`${text}…`) * size > long) text = text.slice(0, -1)
  return { text: `${text.trim()}…`, size, vertical }
}

/** 여는 공간을 보여 줄 가구: 고르거나 끄는 가구, 여는 공간 때문에 위반인 가구. */
export function shownOpeningSpaces(s: State): { rect: Rect; bad: boolean }[] {
  const broken = violationsByItem(s.violations)
  return s.items.flatMap((item) => {
    const c = s.catalog.find((x) => x.id === item.catalogId)
    if (!c) return []
    const bad = (broken.get(item.id) ?? []).some((r) => r === 'R4' || r === 'R9')
    if (!bad && s.selectedId !== item.id) return []
    const rect = openingSpace(c, footprint(item, c), item.rotation)
    return rect ? [{ rect, bad }] : []
  })
}

export function furnitureSvg(s: State): string {
  const broken = violationsByItem(s.violations)
  const catalog = new Map(s.catalog.map((c) => [c.id, c]))
  // 낮은 가구(러그)는 다른 가구 밑에 깔리게 먼저 그린다.
  const ordered = [...s.items].sort(
    (a, b) => (catalog.get(a.catalogId)?.height ?? 0) - (catalog.get(b.catalogId)?.height ?? 0),
  )
  return ordered
    .map((item) => {
      const c = catalog.get(item.catalogId)
      if (!c) return ''
      const r = footprint(item, c)
      const w = r.x1 - r.x0
      const h = r.y1 - r.y0
      const bad = broken.get(item.id)
      const cls = ['item', bad ? 'bad' : '', s.selectedId === item.id ? 'selected' : '', c.height <= 2 ? 'low' : '']
      // 정면 표시: 회전 0일 때 아래쪽 변이 정면이고 시계 방향으로 돈다.
      const front = `<line class="front" transform="rotate(${item.rotation} ${item.x} ${item.y})" x1="${item.x - c.width * 0.35}" y1="${item.y + c.depth / 2 - 6}" x2="${item.x + c.width * 0.35}" y2="${item.y + c.depth / 2 - 6}"/>`
      const label = itemLabel(c.name, w, h)
      const text = label
        ? `<text x="${item.x}" y="${item.y}" font-size="${label.size}"${label.vertical ? ` transform="rotate(-90 ${item.x} ${item.y})"` : ''}>${esc(label.text)}</text>`
        : ''
      return `<g class="${cls.filter(Boolean).join(' ')}${isDark(c.color) ? ' dark' : ''}" data-id="${esc(item.id)}"${bad ? ` data-rules="${bad.join(',')}"` : ''}><rect x="${r.x0}" y="${r.y0}" width="${w}" height="${h}" rx="3" fill="${esc(c.color)}"/>${front}${text}</g>`
    })
    .join('')
}

/** 가구 하나가 어긴 규칙 문장. 길 막힘은 갈 수 없는 방도 알려 준다. */
export function violationTexts(violations: Violation[], id: string): string[] {
  return (violationsByItem(violations).get(id) ?? []).map((rule) => {
    const rooms = violations.find((v) => v.rule === rule && v.items.includes(id))?.rooms
    return `${rule} ${RULE_LABELS[rule]}${rooms ? ` — ${blockedText(rooms)}` : ''}`
  })
}

/** 길이 막혀 갈 수 없는 방의 바닥 */
export const blockedRoomsSvg = (s: State) => {
  const ids = new Set(s.violations.flatMap((v) => v.roomIds ?? []))
  return s.plan.rooms
    .filter((r) => ids.has(r.id))
    .map((r) => `<polygon class="blocked-room" points="${pts(r.polygon)}"/>`)
    .join('')
}
