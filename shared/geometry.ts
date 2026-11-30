// 도면과 가구의 좌표 계산. 화면, 서버, 테스트가 같이 쓴다. 단위는 cm.
import type { CatalogItem, LayoutItem, Opening, Plan, Point, Room, Wall } from './types.ts'

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

const EPS = 1e-6

/** 가구를 위에서 본 바닥 직사각형. 90·270도면 가로와 세로가 바뀐다. */
export function footprint(item: Pick<LayoutItem, 'x' | 'y' | 'rotation'>, c: CatalogItem): Rect {
  const turned = item.rotation % 180 !== 0
  const w = turned ? c.depth : c.width
  const h = turned ? c.width : c.depth
  return { x0: item.x - w / 2, y0: item.y - h / 2, x1: item.x + w / 2, y1: item.y + h / 2 }
}

/** 넓이가 있는 겹침만 참. 변이 맞닿기만 하면 겹친 것이 아니다. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS
}

export function rectPoints(r: Rect): Point[] {
  return [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x1, y: r.y1 },
    { x: r.x0, y: r.y1 },
  ]
}

export function polygonArea(points: Point[]): number {
  let sum = 0
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!
    sum += p.x * q.y - q.x * p.y
  })
  return Math.abs(sum) / 2
}

export const toM2 = (cm2: number) => cm2 / 10000
export const toPyeong = (m2: number) => m2 / 3.3058

/** 점이 다각형 안에 있는지(경계는 보장하지 않는다). */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!
    const b = poly[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** 선분이 직사각형의 안쪽(변 제외)을 지나는지. */
function segmentEntersRect(a: Point, b: Point, r: Rect): boolean {
  const box = { x0: r.x0 + 1e-4, y0: r.y0 + 1e-4, x1: r.x1 - 1e-4, y1: r.y1 - 1e-4 }
  let t0 = 0
  let t1 = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  const edges: [number, number][] = [
    [-dx, a.x - box.x0],
    [dx, box.x1 - a.x],
    [-dy, a.y - box.y0],
    [dy, box.y1 - a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false
    } else {
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
  }
  return true
}

/**
 * 직사각형 전체가 방 안(경계 포함)에 있는지.
 * 방의 변이 직사각형 안을 지나지 않고 중심이 방 안이면 전체가 안에 있다. ㄱ자 방에도 맞는다.
 */
export function rectInPolygon(r: Rect, poly: Point[]): boolean {
  const crossed = poly.some((a, i) => segmentEntersRect(a, poly[(i + 1) % poly.length]!, r))
  return !crossed && pointInPolygon({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }, poly)
}

/** 볼록 다각형 두 개가 넓이를 함께 차지하는지(분리축 검사). */
export function convexOverlap(a: Point[], b: Point[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!
      const q = poly[(i + 1) % poly.length]!
      const len = Math.hypot(q.x - p.x, q.y - p.y)
      if (len < EPS) continue
      const nx = -(q.y - p.y) / len
      const ny = (q.x - p.x) / len
      const project = (pts: Point[]) => pts.map((v) => v.x * nx + v.y * ny)
      const pa = project(a)
      const pb = project(b)
      if (Math.max(...pa) <= Math.min(...pb) + 1e-4 || Math.max(...pb) <= Math.min(...pa) + 1e-4) return false
    }
  }
  return true
}

export function wallLength(w: Wall): number {
  return Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
}

/** 벽의 방향(u), 수직 방향(n), a에서 d만큼 간 점. */
export function wallFrame(w: Wall) {
  const len = wallLength(w)
  const u = { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len }
  const n = { x: -u.y, y: u.x }
  const at = (d: number, off = 0): Point => ({
    x: w.a.x + u.x * d + n.x * off,
    y: w.a.y + u.y * d + n.y * off,
  })
  return { len, u, n, at }
}

export function roomAt(plan: Plan, p: Point): Room | undefined {
  return plan.rooms.find((r) => pointInPolygon(p, r.polygon))
}

/** 개구부에서 방이 있는 쪽(+1은 n 방향, -1은 반대). 양쪽 다 방이면 둘 다. */
export function roomSides(plan: Plan, wall: Wall, opening: Opening): (1 | -1)[] {
  const frame = wallFrame(wall)
  return ([1, -1] as const).filter((s) => roomAt(plan, frame.at(opening.t, s * (wall.thickness / 2 + 5))))
}

/** 개구부 앞의 직사각형. 중심선에서 from~to 만큼 side 쪽으로 뻗는다. */
export function openingZone(wall: Wall, o: Opening, side: 1 | -1, from: number, to: number): Point[] {
  const f = wallFrame(wall)
  return [
    f.at(o.t - o.width / 2, side * from),
    f.at(o.t + o.width / 2, side * from),
    f.at(o.t + o.width / 2, side * to),
    f.at(o.t - o.width / 2, side * to),
  ]
}

/** 여닫이문이 쓸고 가는 사분원. 첫 점이 경첩이다. */
export function doorSwing(plan: Plan, door: Extract<Opening, { type: 'door' }>, steps = 90) {
  const wall = plan.walls.find((w) => w.id === door.wall)!
  const f = wallFrame(wall)
  const atStart = door.hinge === 'start'
  const hinge = f.at(door.t + (atStart ? -door.width / 2 : door.width / 2))
  const along = atStart ? 1 : -1
  const room = plan.rooms.find((r) => r.id === door.opensInto)
  const side =
    room && pointInPolygon(f.at(door.t, -(wall.thickness / 2 + 5)), room.polygon) ? -1 : 1
  const arc: Point[] = []
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI / 2) * (i / steps)
    arc.push({
      x: hinge.x + door.width * (Math.cos(a) * f.u.x * along + Math.sin(a) * f.n.x * side),
      y: hinge.y + door.width * (Math.cos(a) * f.u.y * along + Math.sin(a) * f.n.y * side),
    })
  }
  return { hinge, closedEnd: arc[0]!, openEnd: arc[steps]!, arc, polygon: [hinge, ...arc], sweep: along * side }
}
