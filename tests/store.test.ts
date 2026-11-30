import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { footprint } from '../shared/geometry.ts'
import { snapPosition, wallDistances } from '../shared/snap.ts'
import type { Layout } from '../shared/types.ts'
import { createAutosave } from '../src/autosave.ts'
import { createStore } from '../src/store.ts'
import { catalog, examplePlan, lPlan, sample } from './helpers.ts'

const make = (onChange: (l: Layout) => void = () => {}) =>
  createStore({ planId: 'example', plan: examplePlan(), catalog: catalog(), items: [] }, onChange)

describe('4. 가구 조작', () => {
  it('끌어 옮긴 위치는 5cm 단위, 벽 가까이에서는 벽에 붙는다', () => {
    expect(snapPosition(examplePlan(), { x: 203.4, y: 217.8 }, 80, 60)).toEqual({ x: 205, y: 220 })
    // 작은방 1의 왼쪽 벽면은 x=10: 왼쪽 변이 벽면에 붙는다.
    expect(snapPosition(examplePlan(), { x: 56, y: 220 }, 80, 60).x).toBe(50)
  })
  it('벽까지 거리', () => {
    const d = wallDistances(examplePlan(), { x0: 110, y0: 110, x1: 210, y1: 170 }).map((v) => Math.round(v.cm))
    expect(d).toEqual([100, 164, 100, 244])
  })
  it('추가·이동·회전·삭제·복제를 실행 취소하면 직전 상태와 같다', () => {
    const store = make()
    const id = store.addItem('desk', { x: 200, y: 200 })
    const actions = [
      () => store.addItem('chair', { x: 100, y: 100 }),
      () => store.updateItem(id, { x: 210 }),
      () => store.rotate(id),
      () => store.duplicate(id),
      () => store.remove(id),
      () => {
        store.startDrag(id)
        store.dragTo({ x: 250, y: 250 })
        store.dragTo({ x: 255, y: 260 })
        store.endDrag()
      },
    ]
    for (const act of actions) {
      const before = structuredClone(store.get().items)
      act()
      expect(store.get().items).not.toEqual(before)
      store.undo()
      expect(store.get().items).toEqual(before)
    }
  })
  it('90도씩 돌면 바닥의 가로·세로가 바뀐다', () => {
    const store = make()
    const id = store.addItem('desk', { x: 200, y: 200 })
    store.rotate(id)
    const r = footprint(store.get().items[0]!, catalog().find((c) => c.id === 'desk')!)
    expect([r.x1 - r.x0, r.y1 - r.y0]).toEqual([70, 140])
  })
  it('끄는 중에도 위반이 바로 계산된다', () => {
    const store = make()
    const id = store.addItem('plant', { x: 200, y: 200 })
    store.startDrag(id)
    store.dragTo({ x: 560, y: 50 })
    expect(store.get().violations.map((v) => v.rule)).toContain('R3')
    store.endDrag()
  })
})

describe('자동 저장', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('변경하면 저장 버튼 없이 저장 요청이 나가고, 불러오기·선택은 저장하지 않는다', async () => {
    const sent: Layout[] = []
    const autosave = createAutosave(async (l) => void sent.push(l), () => {})
    const store = make(autosave.queue)
    store.select(null)
    store.openPlan('plan-x', lPlan(), [])
    await vi.runAllTimersAsync()
    expect(sent).toEqual([])
    store.addItem('desk', { x: 1100, y: 700 })
    await vi.runAllTimersAsync()
    expect(sent).toHaveLength(1)
    expect(sent[0]!.plan).toBe('plan-x')
  })
  it('예시 배치를 미리보기로 열고 고치고 닫아도 저장하지 않고 내 배치가 그대로다', () => {
    const saved: Layout[] = []
    const store = make((l) => saved.push(l))
    store.addItem('desk', { x: 200, y: 200 })
    const mine = structuredClone(store.get().items)
    saved.length = 0
    store.openPreview('sample-02', 'example', examplePlan(), sample('02').items)
    store.rotate('desk-1')
    store.remove('desk-1')
    store.openPreview('sample-03', 'example', examplePlan(), sample('03').items)
    store.closePreview()
    expect(saved).toEqual([])
    expect(store.get().items).toEqual(mine)
    expect(store.get().preview).toBeNull()
    store.undo()
    expect(store.get().items).toEqual([])
  })
})
