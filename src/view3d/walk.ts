// 1인칭 둘러보기의 이동과 충돌 계산. three.js 없이 도면 좌표(cm)로 계산해서 테스트할 수 있다.
import { pointInPolygon, wallFrame } from '../../shared/geometry.ts'
import { clearance, entryDoors, insideHouse, outsideEntry, walkObstacles } from '../../shared/obstacles.ts'
import type { Plan, Point } from '../../shared/types.ts'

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
