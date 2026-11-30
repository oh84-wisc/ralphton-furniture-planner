// 실제 네이버 평면도에서 찾은 문제: 윤곽이 직사각형이 아닌 집, 이름이 같은 방.
import { describe, expect, it } from 'vitest'
import { checkPaths } from '../shared/paths.ts'
import { entryDoors } from '../shared/obstacles.ts'
import { createStore } from '../src/store.ts'
import { blockedRoomsSvg } from '../src/view2d/draw.ts'
import { walkObstacles, walkStart, walkStep } from '../src/view3d/walk.ts'
import type { Plan } from '../shared/types.ts'
import { catalog, examplePlan, lPlan, sample } from './helpers.ts'

/** 현관보다 더 튀어나온 벽이 있어, 집을 감싼 사각형 안에 현관 바깥이 들어간다. */
const jagged = (): Plan => {
  const plan = examplePlan()
  plan.walls.push({ id: 'annex', a: { x: 0, y: -250 }, b: { x: 200, y: -250 }, thickness: 20 })
  return plan
}

describe('윤곽이 직사각형이 아닌 도면', () => {
  it('현관문만 밖으로 난 문으로 본다', () => {
    expect(entryDoors(jagged()).map((e) => e.door.id)).toEqual(['d-entry'])
    expect(entryDoors(lPlan())).toEqual([])
  })
  it('1인칭은 현관 안쪽에서 시작하고 밖으로 나가지 않는다', () => {
    const plan = jagged()
    const obstacles = walkObstacles(plan, catalog(), [])
    const start = walkStart(plan, obstacles)
    expect(start.x).toBeCloseTo(570)
    expect(start.y).toBeGreaterThan(10)
    expect(start.y).toBeLessThan(80)
    expect(walkStep(plan, obstacles, start, { x: 0, y: -300 }).y).toBeGreaterThan(-1)
  })
  it('길 막힘은 현관에서 출발한다', () => {
    expect(checkPaths(jagged(), catalog(), sample('02').items).map((v) => v.items[0])).toEqual(['plant-1'])
    expect(checkPaths(jagged(), catalog(), sample('01').items)).toEqual([])
  })
})

describe('이름이 같은 방', () => {
  it('막힌 방만 바닥을 칠한다', () => {
    const plan = examplePlan()
    plan.rooms.forEach((r) => (r.name = '침실'))
    const store = createStore({ planId: 'x', plan, catalog: catalog(), items: sample('03').items })
    expect(store.get().violations.filter((v) => v.rule === 'R10').flatMap((v) => v.roomIds)).toEqual(['r-room2'])
    expect(blockedRoomsSvg(store.get()).split('<polygon').length - 1).toBe(1)
  })
})
