import { describe, expect, it } from 'vitest'
import { proposeArrangement } from '../server/arrange.ts'
import { arrange, toProposal } from '../shared/arrange.ts'
import { closedDoorPolygons, nearestDoor } from '../shared/doors.ts'
import { checkAll } from '../shared/paths.ts'
import { createStore } from '../src/store.ts'
import { planSvg } from '../src/view2d/draw.ts'
import { walkObstacles, walkStep } from '../src/view3d/walk.ts'
import { catalog, examplePlan, sample } from './helpers.ts'

const plan = examplePlan()
const run = (proposal: unknown, current = sample('01').items.slice(0, 0)) =>
  arrange(plan, catalog(), current, toProposal(proposal))

describe('말로 배치: 제안 검사와 보정', () => {
  it('겹치고, 방 밖이고, 문을 막는 제안도 위반 없이 놓는다', () => {
    const done = run({
      summary: '아기 방',
      add: [
        { catalogId: 'crib', x: 40, y: 210, rotation: 90 }, // 창 앞(R5)
        { catalogId: 'wardrobe', x: 60, y: 210, rotation: 90 }, // 침대와 겹치고 정면이 벽
        { catalogId: 'dresser', x: 335, y: 330, rotation: 0 }, // 문 여닫는 자리
        { catalogId: 'changing-table', x: 5, y: 5, rotation: 0 }, // 벽에 걸침
      ],
    })
    expect(done.added).toHaveLength(4)
    expect(checkAll(plan, catalog(), done.items)).toEqual([])
    expect(done.adjusted.length).toBeGreaterThan(0)
    // 원하는 방(작은방 1)을 벗어나지 않는다.
    for (const i of done.items) expect(i.x < 380 && i.y < 420, i.id).toBe(true)
  })
  it('좋은 자리는 그대로 쓰고, 요청과 상관없는 가구는 건드리지 않는다', () => {
    const current = sample('01').items.filter((i) => ['bed-2', 'tv-1'].includes(i.id))
    const done = run({ summary: 's', add: [{ catalogId: 'desk', x: 190, y: 45, rotation: 0 }] }, current)
    expect(done.items.slice(0, 2)).toEqual(current)
    expect(done.items[2]).toMatchObject({ catalogId: 'desk', x: 190, y: 45, rotation: 0 })
    expect(done.adjusted).toEqual([])
  })
  it('놓을 자리가 없으면 빼고 알려 준다', () => {
    const many = Array.from({ length: 12 }, () => ({ catalogId: 'bed-queen', x: 928, y: 528, rotation: 0 }))
    const done = run({ summary: 's', add: many })
    expect(done.skipped.length).toBeGreaterThan(0)
    expect(done.added.length + done.skipped.length).toBe(12)
    expect(checkAll(plan, catalog(), done.items)).toEqual([])
  })
  it('원래 있던 위반 때문에 새 가구를 막지 않고, 새 위반은 만들지 않는다', () => {
    const current = sample('02').items
    const before = checkAll(plan, catalog(), current)
    const done = run({ summary: 's', add: [{ catalogId: 'floor-lamp', x: 1050, y: 760, rotation: 0 }] }, current)
    expect(done.added).toHaveLength(1)
    expect(checkAll(plan, catalog(), done.items)).toHaveLength(before.length)
  })
  it('옮기기와 삭제, 없는 id와 틀린 형식은 무시한다', () => {
    const current = sample('01').items.filter((i) => ['bed-2', 'dresser-1', 'tv-1'].includes(i.id))
    const done = run({
      summary: 's',
      move: [{ id: 'tv-1', x: 734, y: 640, rotation: 90 }, { id: 'ghost', x: 1, y: 1, rotation: 0 }],
      remove: ['dresser-1', 'nothing'],
      add: [{ catalogId: 'unknown', x: 100, y: 100, rotation: 0 }, { catalogId: 'desk', x: 'a', y: 1, rotation: 45 }],
    }, current)
    expect(done.removed).toEqual(['dresser-1'])
    expect(done.moved).toEqual(['tv-1'])
    expect(done.added).toEqual([])
    expect(done.items.map((i) => i.id).sort()).toEqual(['bed-2', 'tv-1'])
  })
  it('가짜 응답으로 제안을 읽고, 요청과 도면을 함께 보낸다', async () => {
    let sent = ''
    const proposal = await proposeArrangement(plan, catalog(), [], '아기방 꾸며줘', async (text, image) => {
      sent = text
      expect(image).toBeUndefined()
      return '```json\n{"summary":"작은방 1에 꾸몄어요","add":[{"catalogId":"crib","x":120,"y":45,"rotation":0}]}\n```'
    })
    expect(proposal.add).toHaveLength(1)
    expect(sent).toContain('아기방 꾸며줘')
    expect(sent).toContain('작은방 1')
    await expect(proposeArrangement(plan, catalog(), [], 'x', async () => '{}')).rejects.toThrow()
  })
})

describe('문 여닫기', () => {
  const store = () => createStore({ planId: 'example', plan: examplePlan(), catalog: catalog(), items: [] })
  it('누르면 닫히고 다시 누르면 열린다. 저장하지 않고, 도면을 바꾸면 모두 열린다', () => {
    let saves = 0
    const s = createStore({ planId: 'example', plan: examplePlan(), catalog: catalog(), items: [] }, () => saves++)
    s.toggleDoor('d-room2')
    expect(s.get().closedDoors).toEqual(['d-room2'])
    s.toggleDoor('d-room2')
    expect(s.get().closedDoors).toEqual([])
    s.toggleDoor('n-living') // 창문은 문이 아니다.
    s.toggleDoor('d-bath')
    s.openPlan('x', examplePlan(), [])
    expect(s.get().closedDoors).toEqual([])
    expect(saves).toBe(0)
  })
  it('2D는 닫힌 문짝을 개구부에 그린다', () => {
    const open = planSvg(plan)
    const shut = planSvg(plan, ['d-room2'])
    expect(shut).toContain('door shut')
    expect(shut).not.toBe(open)
    expect(store().get().closedDoors).toEqual([])
  })
  it('1인칭은 닫힌 문을 통과하지 못하고, 열면 지나간다', () => {
    const from = { x: 480, y: 480 }
    const move = { x: -200, y: 0 }
    const base = walkObstacles(plan, catalog(), [])
    expect(walkStep(plan, base, from, move).x).toBeCloseTo(280)
    const blocked = walkStep(plan, [...base, ...closedDoorPolygons(plan, ['d-room2'])], from, move)
    expect(blocked.x).toBeGreaterThan(380)
  })
  it('가까운 문을 찾고, 멀면 없다', () => {
    expect(nearestDoor(plan, { x: 440, y: 480 })).toBe('d-room2')
    expect(nearestDoor(plan, { x: 560, y: 600 })).toBeNull()
  })
})
