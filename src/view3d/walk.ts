// 1인칭 둘러보기의 이동과 충돌 계산. three.js 없이 도면 좌표(cm)로 계산해서 테스트할 수 있다.
import { footprint, pointInPolygon, rectPoints, wallFrame } from '../../shared/geometry.ts'
import { clearance, entryDoors, insideHouse, outsideEntry, walkObstacles } from '../../shared/obstacles.ts'
import type { CatalogItem, LayoutItem, Plan, Point } from '../../shared/types.ts'
import type { Solid } from './ragdoll.ts'

export { clearance, insideHouse, walkObstacles }

export const EYE_HEIGHT = 160

// 한글 입력 상태에서도 동작하게 글자가 아니라 키 위치(code)로 본다.
/** 걷기: [앞뒤, 좌우] */
export const MOVE_KEYS: Record<string, [number, number]> = { KeyW: [1, 0], KeyS: [-1, 0], KeyA: [0, -1], KeyD: [0, 1] }
/** 시점 돌리기: [좌우, 위아래] */
export const TURN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
}
const TURN_SPEED = 1.9 // 라디안/초
const TILT_SPEED = 1.2
const MAX_PITCH = 1.1

export const clampPitch = (pitch: number) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch))

/** 누르고 있는 방향키만큼 보는 방향(yaw)과 위아래 각도(pitch)를 바꾼다. */
export function turnView(pressed: Iterable<string>, yaw: number, pitch: number, dt: number) {
  let side = 0
  let tilt = 0
  for (const code of pressed) {
    side += TURN_KEYS[code]?.[0] ?? 0
    tilt += TURN_KEYS[code]?.[1] ?? 0
  }
  return { yaw: yaw + side * TURN_SPEED * dt, pitch: clampPitch(pitch + tilt * TILT_SPEED * dt) }
}
/** 몸을 원으로 본다. 지름 44cm. */
export const BODY_RADIUS = 22

/**
 * from에서 move만큼 걷는다. 막히면 가로·세로 중 갈 수 있는 쪽으로 미끄러진다.
 * 이미 가구 속에 있으면(가구가 내 위로 옮겨진 경우) 더 깊이 들어가지 않는 쪽으로는 빠져나올 수 있다.
 */
export function walkStep(plan: Plan, obstacles: Point[][], from: Point, move: Point): Point {
  const steps = Math.max(1, Math.ceil(Math.hypot(move.x, move.y) / 8)) // 얇은 벽을 건너뛰지 않게 나눠 걷는다.
  const outside = outsideEntry(plan)
  let at = from
  for (let i = 0; i < steps; i++) {
    const dx = move.x / steps
    const dy = move.y / steps
    const free = (p: Point) =>
      insideHouse(plan, p) &&
      !outside.some((zone) => pointInPolygon(p, zone)) &&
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
  const [entry] = entryDoors(plan)
  let target = plan.rooms[0]!.polygon[0]!
  let yaw = Math.PI / 2
  if (entry) {
    const { door, wall, inward } = entry
    const f = wallFrame(wall)
    target = f.at(door.t, inward * (wall.thickness / 2 + BODY_RADIUS + 15))
    yaw = Math.atan2(f.n.y * inward, f.n.x * inward)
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

// ── 발 걸려 넘어지기 ──

/** 이보다 높은 가구(옷장, 냉장고)는 발이 걸리는 대신 몸이 막힌다. */
export const TRIP_MAX_HEIGHT = 100

/**
 * 걸으려던 만큼(move) 거의 못 갔을 때, 발이 걸린 가구를 돌려준다.
 * 벽이나 높은 가구에 막힌 것, 살짝 스치며 지나간 것은 null이다.
 */
export function trippedOn(
  catalog: CatalogItem[], items: LayoutItem[], from: Point, to: Point, move: Point,
): CatalogItem | null {
  const wanted = Math.hypot(move.x, move.y)
  const progress = ((to.x - from.x) * move.x + (to.y - from.y) * move.y) / (wanted || 1)
  if (wanted < 0.01 || progress > wanted * 0.5) return null
  const ahead = { x: to.x + (move.x / wanted) * 10, y: to.y + (move.y / wanted) * 10 }
  for (const item of items) {
    const c = catalog.find((x) => x.id === item.catalogId)
    if (!c || c.height <= 2 || c.height > TRIP_MAX_HEIGHT) continue
    const polygon = rectPoints(footprint(item, c))
    const next = clearance(ahead, polygon)
    if (next < BODY_RADIUS && next < clearance(to, polygon)) return c
  }
  return null
}

/** 래그돌로 쓰러져 있는 시간과, 다시 일어나는 시간(초) */
export const RAGDOLL_SECONDS = 2.3
export const GETUP_SECONDS = 0.8

/** 래그돌이 부딪히는 상자: 벽 조각과 가구. 비스듬한 벽은 상자로 바꾸면 너무 커져서 뺀다. */
export function fallSolids(plan: Plan, catalog: CatalogItem[], items: LayoutItem[]): Solid[] {
  const box = (points: Point[], height: number): Solid => {
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...ys), z1: Math.max(...ys), height }
  }
  const straight = { ...plan, walls: plan.walls.filter((w) => Math.abs(w.a.x - w.b.x) < 1 || Math.abs(w.a.y - w.b.y) < 1) }
  const walls = walkObstacles(straight, catalog, []).map((p) => box(p, plan.ceilingHeight))
  const furniture = items.flatMap((item) => {
    const c = catalog.find((x) => x.id === item.catalogId)
    return c && c.height > 2 ? [box(rectPoints(footprint(item, c)), c.height)] : []
  })
  return [...walls, ...furniture]
}
