import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll, checkPaths } from '../shared/paths.ts'
import type { CatalogItem, LayoutItem, Preset } from '../shared/types.ts'
import { createStore } from '../src/store.ts'
import { box, catalog, examplePlan, lPlan, read, ROOT, sample } from './helpers.ts'

/** 작은방 2 문(벽면 x=386, y 435~525) 바로 앞 거실 쪽에 긴 판을 세워 틈을 만든다. */
const wallOfBoxes = (items: [number, number, number, number][]) => {
  const list: CatalogItem[] = items.map(([w, d], i) => box(`b${i}`, w, d, 100))
  const placed: LayoutItem[] = items.map(([, , x, y], i) => ({ id: `b${i}-1`, catalogId: `b${i}`, x, y, rotation: 0 }))
  return checkPaths(examplePlan(), [...catalog(), ...list], placed)
}
const byItem = (list: ReturnType<typeof checkPaths>) => Object.fromEntries(list.map((v) => [v.items[0], v.rooms]))

describe('R10 길 막힘', () => {
  it('빈 집, sample-01, 예시 프리셋은 위반 0', () => {
    expect(checkPaths(examplePlan(), catalog(), [])).toEqual([])
    expect(checkPaths(lPlan(), catalog(), [])).toEqual([])
    expect(checkPaths(examplePlan(), catalog(), sample('01').items)).toEqual([])
    for (const file of readdirSync(ROOT + 'presets')) {
      expect(checkPaths(examplePlan(), catalog(), read<Preset>(`presets/${file}`).items), file).toEqual([])
    }
  })
  it('현관 앞 화분은 모든 방으로 가는 길을 막는다', () => {
    const found = checkPaths(examplePlan(), catalog(), sample('02').items)
    expect(found.map((v) => v.items[0])).toEqual(['plant-1'])
    expect(found[0]!.rooms).toHaveLength(5)
  })
  it('sample-03은 의자가 작은방 2를 막는다', () => {
    expect(byItem(checkPaths(examplePlan(), catalog(), sample('03').items))).toEqual({ 'chair-1': ['작은방 2'] })
  })
  it('정답 예시에서 R10 원인 가구는 이미 빨간 가구라 빨간 가구 목록이 늘지 않는다', () => {
    for (const n of ['01', '02', '03']) {
      const all = checkAll(examplePlan(), catalog(), sample(n).items)
      const red = (list: typeof all) => new Set(list.flatMap((v) => v.items))
      expect(red(all)).toEqual(red(all.filter((v) => v.rule !== 'R10')))
    }
  })
  // 작은방 2 앞: 문 앞 거실에 가로 40cm 판(x 400~440)을 두면 벽면(386)과의 사이는 14cm뿐이라 위아래로만 돌아갈 수 있다.
  it('남는 통로가 60cm면 통과, 59cm면 위반', () => {
    // 거실 폭은 x 386~754(368cm). 거실을 가로지르는 판으로 현관과 작은방 2 사이를 나눈다.
    const across = (gap: number) => wallOfBoxes([[368 - gap, 20, 386 + (368 - gap) / 2, 400]])
    expect(across(60).flatMap((v) => v.rooms)).not.toContain('작은방 2')
    expect(across(59).flatMap((v) => v.rooms)).toContain('작은방 2')
  })
  it('두 가구가 함께 막으면 둘 다 원인이다', () => {
    const found = byItem(wallOfBoxes([[170, 20, 471, 400], [170, 20, 669, 400]]))
    expect(Object.keys(found).sort()).toEqual(['b0-1', 'b1-1'])
    expect(found['b0-1']).toContain('작은방 2')
  })
  it('겹겹이 막혀 하나만 치워서는 안 열려도 원인을 찾는다', () => {
    const found = byItem(wallOfBoxes([[368, 20, 570, 380], [368, 20, 570, 405]]))
    expect(Object.keys(found).sort()).toEqual(['b0-1', 'b1-1'])
  })
  it('러그는 길을 막지 않는다', () => {
    const rug: CatalogItem = { ...box('mat', 368, 200, 1), category: 'rug' }
    expect(checkPaths(examplePlan(), [rug], [{ id: 'mat-1', catalogId: 'mat', x: 570, y: 400, rotation: 0 }])).toEqual([])
  })
  it('끄는 동안에는 그대로이고, 놓은 뒤에 다시 검사한다', () => {
    const store = createStore({ planId: 'example', plan: examplePlan(), catalog: catalog(), items: [] })
    const id = store.addItem('plant', { x: 600, y: 600 })
    const paths = () => store.get().violations.filter((v) => v.rule === 'R10').length
    expect(paths()).toBe(0)
    store.startDrag(id)
    store.dragTo({ x: 560, y: 50 })
    expect(paths()).toBe(0)
    store.endDrag()
    expect(paths()).toBe(1)
    store.undo()
    expect(paths()).toBe(0)
  })
})
