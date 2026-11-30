import { describe, expect, it } from 'vitest'
import { BONES, chaseCamera, createRagdoll, JOINTS, STEP, stepRagdoll, type Ragdoll, type Solid } from '../src/view3d/ragdoll.ts'

const run = (body: Ragdoll, seconds: number, solids: Solid[] = []) => {
  for (let i = 0; i < seconds / STEP; i++) stepRagdoll(body, solids)
  return body
}
const length = (body: Ragdoll, a: (typeof JOINTS)[number], b: (typeof JOINTS)[number]) =>
  Math.hypot(body.at[a].x - body.at[b].x, body.at[a].y - body.at[b].y, body.at[a].z - body.at[b].z)

describe('래그돌', () => {
  it('처음에는 서 있다', () => {
    expect(createRagdoll(0, 0, 0, 170, 0).at.head).toEqual({ x: 0, y: 160, z: 0 })
  })
  it('카메라는 뒤쪽에서 내려다보고, 벽 너머로 가지 않는다', () => {
    const open = chaseCamera(0, 0, 0, [])
    expect(open.x).toBeLessThan(0)
    expect(open.y).toBeGreaterThan(200)
    // 뒤와 양옆 40cm에 벽이 있으면 그 안쪽 자리를 고른다.
    const walls: Solid[] = [
      { x0: -52, x1: -40, z0: -300, z1: 300, height: 230 },
      { x0: -300, x1: 600, z0: 90, z1: 102, height: 230 },
    ]
    const camera = chaseCamera(0, 0, 0, walls)
    expect(camera.x).toBeGreaterThan(-40)
    expect(camera.z).toBeLessThan(90)
  })
  it('앞으로 넘어져 바닥에 눕고, 바닥을 뚫지 않는다', () => {
    const body = run(createRagdoll(0, 0, 0, 170, 0), 2.2)
    expect(body.at.head.y).toBeLessThan(45)
    expect(body.at.head.x).toBeGreaterThan(50)
    for (const j of JOINTS) expect(body.at[j].y, j).toBeGreaterThan(3)
  })
  it('축 늘어져 있고 저절로 일어서지 않는다', () => {
    const body = run(createRagdoll(0, 0, 0, 170, 0.4), 2.3)
    for (const j of ['head', 'chest', 'hip'] as const) expect(body.at[j].y, j).toBeLessThan(45)
  })
  it('팔다리 길이가 크게 늘어나지 않는다', () => {
    const start = createRagdoll(0, 0, 0, 330, 0.8)
    const lengths = BONES.map(([a, b]) => length(start, a, b))
    for (let t = 0; t < 20; t++) {
      run(start, 0.1)
      BONES.forEach(([a, b], i) => expect(Math.abs(length(start, a, b) - lengths[i]!) / lengths[i]!, `${a}-${b}`).toBeLessThan(0.25))
    }
  })
  it('옆으로 비틀면 다르게 넘어진다', () => {
    const a = run(createRagdoll(0, 0, 0, 170, -1), 1.5)
    const b = run(createRagdoll(0, 0, 0, 170, 1), 1.5)
    expect(b.at.head.z - a.at.head.z).toBeGreaterThan(20)
  })
  it('벽을 뚫고 지나가지 않는다', () => {
    const wall: Solid = { x0: 60, x1: 72, z0: -300, z1: 300, height: 230 }
    const body = createRagdoll(0, 0, 0, 330, 0.3)
    for (let t = 0; t < 22; t++) {
      run(body, 0.1, [wall])
      for (const j of JOINTS) expect(body.at[j].x, j).toBeLessThan(66)
    }
  })
  it('낮은 탁자에는 위에 걸치거나 옆에 떨어지고 속에 파묻히지 않는다', () => {
    const table: Solid = { x0: 30, x1: 150, z0: -60, z1: 60, height: 38 }
    const body = run(createRagdoll(0, 0, 0, 170, 0), 2.2, [table])
    for (const j of JOINTS) {
      const p = body.at[j]
      const inside = p.x > table.x0 && p.x < table.x1 && p.z > table.z0 && p.z < table.z1 && p.y < table.height
      expect(inside, j).toBe(false)
    }
  })
})
