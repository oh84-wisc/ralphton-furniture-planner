// 1인칭 둘러보기의 이동과 충돌 계산. three.js 없이 도면 좌표(cm)로 계산해서 테스트할 수 있다.
import { pointInPolygon, wallFrame } from '../../shared/geometry.ts'
import { clearance, insideHouse, walkObstacles } from '../../shared/obstacles.ts'
import type { Plan, Point } from '../../shared/types.ts'

export { clearance, insideHouse, walkObstacles }

export const EYE_HEIGHT = 160
/** 몸을 원으로 본다. 지름 44cm. */
export const BODY_RADIUS = 22

/**
 * from에서 move만큼 걷는다. 막히면 가로·세로 중 갈 수 있는 쪽으로 미끄러진다.
 * 이미 가구 속에 있으면(가구가 내 위로 옮겨진 경우) 더 깊이 들어가지 않는 쪽으로는 빠져나올 수 있다.
 */
export function walkStep(plan: Plan, obstacles: Point[][], from: Point, move: Point): Point {
  const steps = Math.max(1, Math.ceil(Math.hypot(move.x, move.y) / 8)) // 얇은 벽을 건너뛰지 않게 나눠 걷는다.
  let at = from
  for (let i = 0; i < steps; i++) {
    const dx = move.x / steps
    const dy = move.y / steps
    const free = (p: Point) =>
      insideHouse(plan, p) &&
      obstacles.every((o) => {
        const next = clearance(p, o)
        return next >= BODY_RADIUS || (next > 0 && next >= clearance(at, o) - 1e-6)
      })
    const next = [
      { x: at.x + dx, y: at.y + dy },
      { x: at.x + dx, y: at.y },
      { x: at.x, y: at.y + dy },
    ].find((p) => (p.x !== at.x || p.y !== at.y) && free(p))
    if (!next) break
    at = next
  }
  return at
}

/** 시작 위치: 현관(바깥벽의 문) 안쪽에서 가장 가까운 빈자리. yaw는 도면에서 보는 방향이다. */
export function walkStart(plan: Plan, obstacles: Point[][]): { x: number; y: number; yaw: number } {
  const entry = plan.openings.find((o) => {
    if (o.type !== 'door') return false
    const wall = plan.walls.find((w) => w.id === o.wall)!
    const f = wallFrame(wall)
    return [1, -1].some((s) => !insideHouse(plan, f.at(o.t, s * (wall.thickness / 2 + 5))))
  })
  let target = plan.rooms[0]!.polygon[0]!
  let yaw = Math.PI / 2
  if (entry?.type === 'door') {
    const wall = plan.walls.find((w) => w.id === entry.wall)!
    const f = wallFrame(wall)
    const room = plan.rooms.find((r) => r.id === entry.opensInto)!
    const side = pointInPolygon(f.at(entry.t, wall.thickness / 2 + 5), room.polygon) ? 1 : -1
    target = f.at(entry.t, side * (wall.thickness / 2 + BODY_RADIUS + 15))
    yaw = Math.atan2(f.n.y * side, f.n.x * side)
  }
  const free = (p: Point) =>
    plan.rooms.some((r) => pointInPolygon(p, r.polygon)) && obstacles.every((o) => clearance(p, o) >= BODY_RADIUS)
  if (free(target)) return { ...target, yaw }
  // 가까운 곳부터 10cm 간격으로 넓혀 가며 찾는다.
  for (let radius = 10; radius < 2000; radius += 10)
    for (let a = 0; a < 360; a += 15) {
      const p = { x: target.x + radius * Math.cos((a * Math.PI) / 180), y: target.y + radius * Math.sin((a * Math.PI) / 180) }
      if (free(p)) return { ...p, yaw }
    }
  return { ...target, yaw }
}
