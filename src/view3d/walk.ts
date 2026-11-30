// 1인칭 둘러보기의 이동과 충돌 계산. three.js 없이 도면 좌표(cm)로 계산해서 테스트할 수 있다.
import { footprint, openingZone, pointInPolygon, rectPoints, wallFrame, wallLength } from '../../shared/geometry.ts'
import type { CatalogItem, LayoutItem, Plan, Point } from '../../shared/types.ts'

export const EYE_HEIGHT = 160
/** 몸을 원으로 본다. 지름 44cm. */
export const BODY_RADIUS = 22

/** 지나갈 수 없는 볼록 다각형 목록: 문을 뺀 벽 조각 + 바닥에 서 있는 가구. */
export function walkObstacles(plan: Plan, catalog: CatalogItem[], items: LayoutItem[]): Point[][] {
  const walls = plan.walls.flatMap((wall) => {
    const half = wall.thickness / 2
    const length = wallLength(wall)
    const doors = plan.openings
      .filter((o) => o.wall === wall.id && o.type !== 'window')
      .map((o) => [o.t - o.width / 2, o.t + o.width / 2] as const)
      .sort((a, b) => a[0] - b[0])
    const pieces: Point[][] = []
    let cursor = -half // 모서리가 비지 않게 양끝을 두께의 절반만큼 늘린다.
    for (const [from, to] of [...doors, [length + half, length + half] as const]) {
      if (from - cursor > 0.01) {
        const piece = { id: '', type: 'window' as const, wall: wall.id, t: (cursor + from) / 2, width: from - cursor }
        pieces.push(openingZone(wall, piece, 1, -half, half))
      }
      cursor = Math.max(cursor, to)
    }
    return pieces
  })
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const furniture = items.flatMap((item) => {
    const c = byId.get(item.catalogId)
    return c && c.height > 2 ? [rectPoints(footprint(item, c))] : []
  })
  return [...walls, ...furniture]
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

/** 점에서 장애물까지 거리. 안에 있으면 0. */
export function clearance(p: Point, polygon: Point[]): number {
  if (pointInPolygon(p, polygon)) return 0
  return Math.min(...polygon.map((a, i) => distanceToSegment(p, a, polygon[(i + 1) % polygon.length]!)))
}

/** 집의 바깥 테두리를 벗어나지 않게 한다(현관문 밖으로 나가지 않는다). */
export function insideHouse(plan: Plan, p: Point): boolean {
  const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x])
  const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y])
  return p.x > Math.min(...xs) && p.x < Math.max(...xs) && p.y > Math.min(...ys) && p.y < Math.max(...ys)
}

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
