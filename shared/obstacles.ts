// 사람이 지나갈 수 없는 것: 벽 조각과 바닥에 서 있는 가구. 1인칭 이동과 길 막힘 규칙이 같이 쓴다.
import { footprint, openingZone, pointInPolygon, rectPoints, roomAt, wallFrame, wallLength } from './geometry.ts'
import type { CatalogItem, LayoutItem, Plan, Point } from './types.ts'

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
 * 밖으로 난 문(현관): 한쪽에만 방이 있는 여닫이문이다.
 * 집 윤곽이 직사각형이 아닐 수 있어서, 집을 감싼 사각형이 아니라 문 양옆에 방이 있는지로 판단한다.
 */
export function entryDoors(plan: Plan) {
  return plan.openings.flatMap((door) => {
    if (door.type !== 'door') return []
    const wall = plan.walls.find((w) => w.id === door.wall)!
    const f = wallFrame(wall)
    const sides = ([1, -1] as const).filter((s) => roomAt(plan, f.at(door.t, s * (wall.thickness / 2 + 5))))
    if (sides.length !== 1) return []
    return [{ door, wall, inward: sides[0]! }]
  })
}

/** 현관문 바깥쪽 자리. 여기로는 나가지 않아서, 집 밖을 돌아 다른 곳으로 가는 길이 생기지 않는다. */
export function outsideEntry(plan: Plan, depth = 120): Point[][] {
  return entryDoors(plan).map(({ door, wall, inward }) => openingZone(wall, door, -inward as 1 | -1, 0.5, wall.thickness / 2 + depth))
}
