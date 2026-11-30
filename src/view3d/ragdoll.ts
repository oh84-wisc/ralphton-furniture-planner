// 발이 걸렸을 때의 래그돌. 관절(점)을 막대(길이 고정)로 이은 몸이 중력을 받아 바닥·가구·벽에 부딪힌다.
// three.js 없이 계산해서 테스트할 수 있다. 좌표는 3D 기준이다: x는 도면 x, y는 높이, z는 도면 y. (cm)

export interface Vec {
  x: number
  y: number
  z: number
}

/** 바닥에 서 있는 상자(가구, 벽 조각). 도면 위 사각형(x, z)과 높이. */
export interface Solid {
  x0: number
  x1: number
  z0: number
  z1: number
  height: number
}

export const JOINTS = [
  'head', 'chest', 'hip', 'elbowL', 'handL', 'elbowR', 'handR', 'kneeL', 'footL', 'kneeR', 'footR',
] as const
export type Joint = (typeof JOINTS)[number]

/** 선 자세. [앞, 높이, 오른쪽, 몸 두께의 반지름] */
const STANDING: Record<Joint, [number, number, number, number]> = {
  head: [0, 160, 0, 13], chest: [0, 132, 0, 14], hip: [0, 90, 0, 13],
  elbowL: [8, 108, -26, 5], handL: [16, 86, -28, 5], elbowR: [8, 108, 26, 5], handR: [16, 86, 28, 5],
  kneeL: [3, 48, -11, 7], footL: [0, 6, -12, 6], kneeR: [3, 48, 11, 7], footR: [0, 6, 12, 6],
}

/** 눈에 보이는 막대(몸의 부위). */
export const BONES: [Joint, Joint, number][] = [
  ['chest', 'hip', 13], ['chest', 'elbowL', 5], ['elbowL', 'handL', 4], ['chest', 'elbowR', 5], ['elbowR', 'handR', 4],
  ['hip', 'kneeL', 8], ['kneeL', 'footL', 6], ['hip', 'kneeR', 8], ['kneeR', 'footR', 6],
]
/** 길이를 지키는 연결: 보이는 부위와 목. */
const STICKS: [Joint, Joint][] = [...BONES.map(([a, b]) => [a, b] as [Joint, Joint]), ['head', 'chest']]
/**
 * 관절 한계: 선 자세 거리의 이 비율보다 가까워질 때만 밀어낸다(몸이 접혀 뭉치지 않게).
 * 항상 길이를 되돌리면 선 자세로 돌아가려는 스프링이 되어 축 늘어지지 않는다.
 */
const LIMITS: [Joint, Joint, number][] = [
  ['head', 'hip', 0.8], ['chest', 'kneeL', 0.5], ['chest', 'kneeR', 0.5],
  ['kneeL', 'kneeR', 0.6], ['hip', 'footL', 0.45], ['hip', 'footR', 0.45],
]

const GRAVITY = -980
export const STEP = 1 / 120

export interface Ragdoll {
  at: Record<Joint, Vec>
  before: Record<Joint, Vec>
  /** 넘어지기 시작할 때의 오른쪽 방향. 머리가 보는 방향을 계산할 때 쓴다. */
  right: Vec
}

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

function pose(x: number, z: number, yaw: number): Record<Joint, Vec> {
  const f = { x: Math.cos(yaw), z: Math.sin(yaw) }
  const r = { x: -Math.sin(yaw), z: Math.cos(yaw) }
  return Object.fromEntries(
    JOINTS.map((j) => {
      const [forward, height, side] = STANDING[j]
      return [j, { x: x + f.x * forward + r.x * side, y: height, z: z + f.z * forward + r.z * side }]
    }),
  ) as Record<Joint, Vec>
}

const REST = pose(0, 0, 0)
const LINKS = [
  ...STICKS.map(([a, b]) => ({ a, b, length: distance(REST[a], REST[b]), onlyPush: false })),
  ...LIMITS.map(([a, b, ratio]) => ({ a, b, length: distance(REST[a], REST[b]) * ratio, onlyPush: true })),
]

/**
 * 걷던 속도로 발이 걸린 순간의 몸. 발은 붙잡히고 위쪽일수록 앞으로 더 빨리 쏠려서 앞으로 넘어간다.
 * twist(-1~1)만큼 옆으로 비틀려 매번 다르게 넘어진다.
 */
export function createRagdoll(x: number, z: number, yaw: number, speed: number, twist: number, heading = yaw): Ragdoll {
  const at = pose(x, z, yaw)
  // yaw는 몸이 향한 방향, heading은 걷던 방향이다(뒤나 옆으로 걷다 걸리면 다르다).
  const f = { x: Math.cos(heading), z: Math.sin(heading) }
  const r = { x: -Math.sin(yaw), z: Math.cos(yaw) }
  const before = Object.fromEntries(
    JOINTS.map((j) => {
      const high = STANDING[j][1] / 160
      const forward = (speed + 150) * high * high * 1.7
      const side = twist * 110 * high + (j.endsWith('L') ? -1 : j.endsWith('R') ? 1 : 0) * 35 * high
      // 몸이 붕 뜨면서 걸린 발은 크게 차올라가고 팔은 허우적댄다.
      const up = j === 'footL' ? 330 : j === 'footR' ? 120 : j === 'kneeL' ? 190 : j === 'hip' ? 170 : j.startsWith('hand') ? 210 : 40
      const v = { x: f.x * forward + r.x * side, y: up, z: f.z * forward + r.z * side }
      return [j, { x: at[j].x - v.x * STEP, y: at[j].y - v.y * STEP, z: at[j].z - v.z * STEP }]
    }),
  ) as Record<Joint, Vec>
  return { at, before, right: { x: r.x, y: 0, z: r.z } }
}

/** 상자 속에 들어간 관절을 가장 가까운 면으로 밀어낸다. */
function pushOut(p: Vec, last: Vec, radius: number, s: Solid) {
  if (p.x <= s.x0 - radius || p.x >= s.x1 + radius || p.z <= s.z0 - radius || p.z >= s.z1 + radius) return
  if (p.y >= s.height + radius) return
  const options = [
    { depth: s.height + radius - p.y, apply: () => (p.y = s.height + radius), ok: last.y >= s.height },
    { depth: p.x - (s.x0 - radius), apply: () => (p.x = s.x0 - radius), ok: last.x <= s.x0 },
    { depth: s.x1 + radius - p.x, apply: () => (p.x = s.x1 + radius), ok: last.x >= s.x1 },
    { depth: p.z - (s.z0 - radius), apply: () => (p.z = s.z0 - radius), ok: last.z <= s.z0 },
    { depth: s.z1 + radius - p.z, apply: () => (p.z = s.z1 + radius), ok: last.z >= s.z1 },
  ]
  // 들어온 쪽 면으로 되돌려야 얇은 벽을 뚫고 반대편으로 나가지 않는다.
  const from = options.filter((o) => o.ok)
  const [best] = (from.length ? from : options).sort((a, b) => a.depth - b.depth)
  best!.apply()
}

/** STEP초만큼 진행한다. */
export function stepRagdoll(body: Ragdoll, solids: Solid[]) {
  const { at, before } = body
  for (const j of JOINTS) {
    const p = at[j]
    const old = before[j]
    const next = { x: p.x + (p.x - old.x) * 0.995, y: p.y + (p.y - old.y) * 0.995 + GRAVITY * STEP * STEP, z: p.z + (p.z - old.z) * 0.995 }
    before[j] = { ...p }
    at[j] = next
  }
  for (let iteration = 0; iteration < 6; iteration++) {
    for (const link of LINKS) {
      const p = at[link.a]
      const q = at[link.b]
      const d = distance(p, q) || 1
      if (link.onlyPush && d >= link.length) continue
      const k = ((d - link.length) / d) * 0.5
      const dx = (q.x - p.x) * k
      const dy = (q.y - p.y) * k
      const dz = (q.z - p.z) * k
      p.x += dx
      p.y += dy
      p.z += dz
      q.x -= dx
      q.y -= dy
      q.z -= dz
    }
    for (const j of JOINTS) {
      const radius = STANDING[j][3]
      for (const solid of solids) pushOut(at[j], before[j], radius, solid)
      if (at[j].y < radius) at[j].y = radius
    }
  }
  // 닿아 있는 관절은 마찰로 느려진다.
  for (const j of JOINTS) {
    if (at[j].y > STANDING[j][3] + 0.5) continue
    before[j].x += (at[j].x - before[j].x) * 0.12
    before[j].z += (at[j].z - before[j].z) * 0.12
  }
}

/**
 * 넘어지는 내 모습을 보여 줄 카메라 자리. 걷던 방향의 뒤쪽 옆에서 내려다보되,
 * 몸과 카메라 사이를 벽이나 키 큰 가구(blockers)가 가리지 않는 자리를 고른다.
 */
export function chaseCamera(x: number, z: number, heading: number, blockers: Solid[]): Vec {
  // 넘어지면 앞으로 쏠리므로 조금 앞쪽을 본다.
  const focus = { x: x + Math.cos(heading) * 50, z: z + Math.sin(heading) * 50 }
  const blocked = (px: number, pz: number) =>
    blockers.some((s) => px > s.x0 - 8 && px < s.x1 + 8 && pz > s.z0 - 8 && pz < s.z1 + 8)
  for (const distance of [210, 170, 130, 90, 55]) {
    for (const degrees of [140, -140, 110, -110, 180, 80, -80]) {
      const angle = heading + (degrees * Math.PI) / 180
      const to = { x: focus.x + Math.cos(angle) * distance, z: focus.z + Math.sin(angle) * distance }
      const clear = Array.from({ length: 21 }, (_, i) => i / 20).every(
        (t) => !blocked(x + (to.x - x) * t, z + (to.z - z) * t),
      )
      if (clear) return { x: to.x, y: 215, z: to.z }
    }
  }
  return { x, y: 222, z } // 둘러볼 자리가 없으면 바로 위에서 본다.
}
