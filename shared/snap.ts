// 끌어 옮길 때의 위치 맞춤과 벽까지 거리.
import { pointInPolygon, type Rect } from './geometry.ts'
import type { Plan, Point } from './types.ts'

export const GRID = 5
const WALL_SNAP = 10

/** 방의 가로·세로 변(= 벽면) 가운데 범위가 겹치는 것의 좌표. */
function wallFaces(plan: Plan, axis: 'x' | 'y', lo: number, hi: number): number[] {
  const cross = axis === 'x' ? 'y' : 'x'
  return plan.rooms.flatMap((r) =>
    r.polygon.flatMap((a, i) => {
      const b = r.polygon[(i + 1) % r.polygon.length]!
      if (Math.abs(a[axis] - b[axis]) > 0.01) return []
      const overlaps = Math.min(a[cross], b[cross]) < hi && Math.max(a[cross], b[cross]) > lo
      return overlaps ? [a[axis]] : []
    }),
  )
}

/** 중심을 5cm 단위로 맞춘 뒤, 벽면이 10cm 안에 있으면 변을 벽에 붙인다. */
export function snapPosition(plan: Plan, raw: Point, w: number, h: number): Point {
  const p = { x: Math.round(raw.x / GRID) * GRID, y: Math.round(raw.y / GRID) * GRID }
  const snapAxis = (axis: 'x' | 'y', size: number, crossSize: number) => {
    const cross = axis === 'x' ? p.y : p.x
    let best = WALL_SNAP + 0.001
    let value = p[axis]
    for (const face of wallFaces(plan, axis, cross - crossSize / 2, cross + crossSize / 2)) {
      for (const sign of [-1, 1]) {
        const center = face - (sign * size) / 2
        const gap = Math.abs(raw[axis] - center)
        if (gap < best) {
          best = gap
          value = center
        }
      }
    }
    return value
  }
  return { x: snapAxis('x', w, h), y: snapAxis('y', h, w) }
}

export interface WallDistance {
  from: Point
  to: Point
  cm: number
}

/** 가구의 네 변 가운데에서, 가구가 있는 방의 벽까지 거리. 방 밖이면 비어 있다. */
export function wallDistances(plan: Plan, r: Rect): WallDistance[] {
  const cx = (r.x0 + r.x1) / 2
  const cy = (r.y0 + r.y1) / 2
  const room = plan.rooms.find((m) => pointInPolygon({ x: cx, y: cy }, m.polygon))
  if (!room) return []
  const rays: { from: Point; axis: 'x' | 'y'; dir: 1 | -1 }[] = [
    { from: { x: r.x0, y: cy }, axis: 'x', dir: -1 },
    { from: { x: r.x1, y: cy }, axis: 'x', dir: 1 },
    { from: { x: cx, y: r.y0 }, axis: 'y', dir: -1 },
    { from: { x: cx, y: r.y1 }, axis: 'y', dir: 1 },
  ]
  return rays.flatMap(({ from, axis, dir }) => {
    const cross = axis === 'x' ? 'y' : 'x'
    let best = Infinity
    room.polygon.forEach((a, i) => {
      const b = room.polygon[(i + 1) % room.polygon.length]!
      if (a[cross] === b[cross]) return
      const t = (from[cross] - a[cross]) / (b[cross] - a[cross])
      if (t < 0 || t > 1) return
      const d = (a[axis] + t * (b[axis] - a[axis]) - from[axis]) * dir
      if (d >= -0.01 && d < best) best = d
    })
    if (!Number.isFinite(best)) return []
    return [{ from, to: { ...from, [axis]: from[axis] + dir * best }, cm: Math.max(0, best) }]
  })
}
