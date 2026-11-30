// 문 여닫기: 닫힌 문이 막는 자리와, 내 앞의 문 찾기.
import { openingZone, wallFrame } from './geometry.ts'
import type { Plan, Point } from './types.ts'

/** 닫힌 문이 차지하는 자리(벽 두께만큼의 직사각형). */
export function closedDoorPolygons(plan: Plan, closed: string[]): Point[][] {
  return plan.openings.flatMap((o) => {
    if (o.type !== 'door' || !closed.includes(o.id)) return []
    const wall = plan.walls.find((w) => w.id === o.wall)!
    return [openingZone(wall, o, 1, -wall.thickness / 2, wall.thickness / 2)]
  })
}

/** from에서 reach(cm) 안에 있는 가장 가까운 여닫이문 id. */
export function nearestDoor(plan: Plan, from: Point, reach = 170): string | null {
  let best: string | null = null
  let distance = reach
  for (const o of plan.openings) {
    if (o.type !== 'door') continue
    const center = wallFrame(plan.walls.find((w) => w.id === o.wall)!).at(o.t)
    const d = Math.hypot(center.x - from.x, center.y - from.y)
    if (d <= distance) {
      distance = d
      best = o.id
    }
  }
  return best
}
