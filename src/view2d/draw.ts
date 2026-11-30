// 도면과 가구를 SVG 문자열로 만든다. DOM 없이 테스트할 수 있다.
import {
  doorSwing, footprint, openingZone, polygonArea, toM2, toPyeong, wallFrame,
} from '../../shared/geometry.ts'
import { RULE_LABELS, violationsByItem } from '../../shared/rules.ts'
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

export function planSvg(plan: Plan): string {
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
    return `<g data-kind="door" data-id="${esc(o.id)}">${gap}<line class="leaf" x1="${s.hinge.x}" y1="${s.hinge.y}" x2="${s.openEnd.x}" y2="${s.openEnd.y}"/><path class="swing" d="M ${s.closedEnd.x} ${s.closedEnd.y} A ${o.width} ${o.width} 0 0 ${s.sweep > 0 ? 1 : 0} ${s.openEnd.x} ${s.openEnd.y}"/></g>`
  })
  return rooms.join('') + walls.join('') + openings.join('')
}

export function roomLabelsSvg(plan: Plan): string {
  return plan.rooms
    .map((r) => {
      const c = labelPoint(r.polygon)
      const m2 = toM2(polygonArea(r.polygon))
      return `<g data-kind="room-label" class="room-label"><text x="${c.x}" y="${c.y - 8}" class="room-name">${esc(r.name)}</text><text x="${c.x}" y="${c.y + 20}" class="room-area">${m2.toFixed(1)}㎡ · ${toPyeong(m2).toFixed(1)}평</text></g>`
    })
    .join('')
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
      const size = Math.max(11, Math.min(19, w / 6))
      return `<g class="${cls.filter(Boolean).join(' ')}" data-id="${esc(item.id)}"${bad ? ` data-rules="${bad.join(',')}"` : ''}><rect x="${r.x0}" y="${r.y0}" width="${w}" height="${h}" fill="${esc(c.color)}"/>${front}<text x="${item.x}" y="${item.y}" font-size="${size}">${esc(c.name.length > 12 ? c.name.slice(0, 11) + '…' : c.name)}</text></g>`
    })
    .join('')
}

export const ruleText = (rules: string[]) =>
  rules.map((r) => `${r} ${RULE_LABELS[r as keyof typeof RULE_LABELS]}`)
