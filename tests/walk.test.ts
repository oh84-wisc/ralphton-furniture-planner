import { describe, expect, it } from 'vitest'
import {
  BODY_RADIUS, clearance, FALL_SECONDS, fallPose, MOVE_KEYS, trippedOn, turnView, walkObstacles, walkStart, walkStep,
} from '../src/view3d/walk.ts'
import type { LayoutItem } from '../shared/types.ts'
import { catalog, examplePlan, lPlan, sample } from './helpers.ts'

const plan = examplePlan()
const empty = walkObstacles(plan, catalog(), [])

describe('1인칭 이동', () => {
  it('벽은 통과하지 못한다(한 번에 크게 움직여도)', () => {
    const end = walkStep(plan, empty, { x: 570, y: 600 }, { x: -400, y: 0 })
    expect(end.x).toBeGreaterThanOrEqual(386 + BODY_RADIUS - 0.01)
  })
  it('창문은 지나가지 못한다', () => {
    expect(walkStep(plan, empty, { x: 570, y: 700 }, { x: 0, y: 300 }).y).toBeLessThanOrEqual(790 - BODY_RADIUS + 0.01)
  })
  it('문은 지나간다', () => {
    // 작은방 2 문: 벽 x=380, y 435~525
    expect(walkStep(plan, empty, { x: 480, y: 480 }, { x: -200, y: 0 }).x).toBeCloseTo(280)
  })
  it('미닫이문도 지나간다', () => {
    const l = lPlan()
    expect(walkStep(l, walkObstacles(l, catalog(), []), { x: 1650, y: 870 }, { x: 0, y: -150 }).y).toBeCloseTo(720)
  })
  it('가구는 통과하지 못하고, 러그는 밟고 지나간다', () => {
    const at = (catalogId: string): LayoutItem[] => [{ id: 'a', catalogId, x: 570, y: 500, rotation: 0 }]
    const walk = (id: string) => walkStep(plan, walkObstacles(plan, catalog(), at(id)), { x: 570, y: 300 }, { x: 0, y: 300 }).y
    expect(walk('wardrobe')).toBeLessThanOrEqual(470 - BODY_RADIUS + 0.01)
    expect(walk('rug')).toBeCloseTo(600)
  })
  it('가구가 문을 막아 틈이 몸보다 좁으면 못 지나간다', () => {
    const items: LayoutItem[] = [{ id: 'a', catalogId: 'wardrobe', x: 430, y: 480, rotation: 90 }]
    const end = walkStep(plan, walkObstacles(plan, catalog(), items), { x: 520, y: 480 }, { x: -250, y: 0 })
    expect(end.x).toBeGreaterThan(430)
  })
  it('비스듬히 벽에 부딪히면 벽을 따라 미끄러진다', () => {
    const end = walkStep(plan, empty, { x: 420, y: 650 }, { x: -60, y: 60 })
    expect(end.y).toBeGreaterThan(690)
    expect(end.x).toBeGreaterThanOrEqual(386 + BODY_RADIUS - 0.01)
  })
  it('현관문 밖으로는 나가지 않는다', () => {
    expect(walkStep(plan, empty, { x: 570, y: 80 }, { x: 0, y: -300 }).y).toBeGreaterThan(0)
  })
  it('시작 위치는 가구가 있어도 막히지 않은 곳이다', () => {
    for (const items of [[], sample('01').items, sample('02').items, sample('03').items]) {
      const obstacles = walkObstacles(plan, catalog(), items)
      const start = walkStart(plan, obstacles)
      expect(Math.min(...obstacles.map((o) => clearance(start, o)))).toBeGreaterThanOrEqual(BODY_RADIUS)
    }
  })
})

describe('1인칭 방향키 시점', () => {
  it('좌우는 돌아보고, 위아래는 고개를 든다', () => {
    expect(turnView(['ArrowRight'], 0, 0, 1).yaw).toBeGreaterThan(0)
    expect(turnView(['ArrowLeft'], 0, 0, 1).yaw).toBeLessThan(0)
    expect(turnView(['ArrowUp'], 0, 0, 0.1).pitch).toBeGreaterThan(0)
    expect(turnView(['ArrowDown'], 0, 0, 0.1).pitch).toBeLessThan(0)
  })
  it('고개는 일정 각도까지만 움직이고, 걷는 키는 시점을 바꾸지 않는다', () => {
    expect(turnView(['ArrowUp'], 0, 0, 100).pitch).toBe(1.1)
    expect(turnView(['KeyW', 'KeyA'], 1, 0.2, 1)).toEqual({ yaw: 1, pitch: 0.2 })
  })
  it('방향키는 걷지 않고 WASD만 걷는다', () => {
    expect(Object.keys(MOVE_KEYS).sort()).toEqual(['KeyA', 'KeyD', 'KeyS', 'KeyW'])
  })
})

describe('발 걸려 넘어지기', () => {
  const items = (catalogId: string): LayoutItem[] => [{ id: 'a', catalogId, x: 570, y: 500, rotation: 0 }]
  const bump = (id: string, from = { x: 570, y: 300 }, move = { x: 0, y: 300 }) => {
    const to = walkStep(plan, walkObstacles(plan, catalog(), items(id)), from, move)
    return trippedOn(catalog(), items(id), to, to, { x: move.x / 50, y: move.y / 50 })?.id ?? null
  }
  it('낮은 가구에 부딪히면 걸리고, 높은 가구는 막히기만 한다', () => {
    expect(bump('coffee-table')).toBe('coffee-table')
    expect(bump('wardrobe')).toBeNull()
  })
  it('벽에 부딪히거나 가구에서 멀어지거나 잘 걷고 있으면 걸리지 않는다', () => {
    expect(trippedOn(catalog(), [], { x: 408, y: 600 }, { x: 408, y: 600 }, { x: -5, y: 0 })).toBeNull()
    const at = { x: 570, y: 500 - 30 - BODY_RADIUS }
    expect(trippedOn(catalog(), items('coffee-table'), at, at, { x: 0, y: -5 })).toBeNull()
    expect(trippedOn(catalog(), items('coffee-table'), { x: 570, y: 300 }, { x: 570, y: 305 }, { x: 0, y: 5 })).toBeNull()
  })
  it('러그에는 걸리지 않는다', () => {
    const at = { x: 570, y: 420 }
    expect(trippedOn(catalog(), items('rug'), at, at, { x: 0, y: 5 })).toBeNull()
  })
  it('넘어졌다가 원래 눈높이로 일어난다', () => {
    expect(fallPose(0).height).toBe(160)
    expect(fallPose(0.7).height).toBe(35)
    expect(fallPose(1.5).height).toBeGreaterThan(35)
    expect(fallPose(FALL_SECONDS).height).toBe(160)
  })
})
