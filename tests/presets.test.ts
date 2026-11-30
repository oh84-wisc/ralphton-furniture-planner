import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStorage } from '../server/storage.ts'
import { checkRules } from '../shared/rules.ts'
import type { Layout } from '../shared/types.ts'
import { createStore } from '../src/store.ts'
import { catalog, examplePlan, ROOT, sample } from './helpers.ts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planner-preset-'))
  cpSync(join(ROOT, 'presets'), join(root, 'presets'), { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('예시 프리셋', () => {
  it('3개가 있고, 모두 규칙 위반이 없고, 가구 목록의 id만 쓴다', async () => {
    const { examples } = await createStorage(root).listPresets('example')
    expect(examples).toHaveLength(3)
    expect(new Set(examples.map((p) => p.id)).size).toBe(3)
    for (const preset of examples) {
      expect(checkRules(examplePlan(), catalog(), preset.items), preset.name).toEqual([])
      expect(preset.items.every((i) => catalog().some((c) => c.id === i.catalogId))).toBe(true)
      expect(new Set(preset.items.map((i) => i.id)).size).toBe(preset.items.length)
    }
  })
  it('다른 도면에는 예시가 나오지 않는다', async () => {
    expect((await createStorage(root).listPresets('plan-other')).examples).toEqual([])
  })
})

describe('내 프리셋', () => {
  const items = sample('01').items

  it('저장했다 불러오면 위치와 회전이 같고, 도면별로 나뉜다', async () => {
    await createStorage(root).savePreset('example', { name: ' 거실 배치 ', items })
    const again = await createStorage(root).listPresets('example')
    expect(again.mine.map((p) => p.name)).toEqual(['거실 배치'])
    expect(again.mine[0]!.items).toEqual(items)
    expect((await createStorage(root).listPresets('plan-other')).mine).toEqual([])
  })
  it('같은 이름, 빈 이름, 빈 배치, 잘못된 좌표는 거절한다', async () => {
    const storage = createStorage(root)
    await storage.savePreset('example', { name: 'a', items })
    await expect(storage.savePreset('example', { name: 'a', items })).rejects.toThrow('같은 이름')
    await expect(storage.savePreset('example', { name: '  ', items })).rejects.toThrow('이름')
    await expect(storage.savePreset('example', { name: 'b', items: [] })).rejects.toThrow()
    await expect(storage.savePreset('example', { name: 'c', items: [{ id: 'x', catalogId: 'desk', x: NaN, y: 0, rotation: 0 }] })).rejects.toThrow()
  })
  it('동시에 저장해도 둘 다 남고, 삭제는 내 것만 된다', async () => {
    const storage = createStorage(root)
    const [first] = await Promise.all([storage.savePreset('example', { name: '1', items }), storage.savePreset('example', { name: '2', items })])
    expect((await storage.listPresets('example')).mine).toHaveLength(2)
    await storage.deletePreset('example', first.id)
    await expect(storage.deletePreset('example', 'example-baby')).rejects.toThrow()
    const list = await storage.listPresets('example')
    expect(list.mine.map((p) => p.name)).toEqual(['2'])
    expect(list.examples).toHaveLength(3)
  })
  it('불러오기는 자동 저장되고, 실행 취소 한 번이면 이전 배치로 돌아온다', () => {
    const saved: Layout[] = []
    const store = createStore({ planId: 'example', plan: examplePlan(), catalog: catalog(), items: [] }, (l) => saved.push(l))
    store.addItem('desk', { x: 200, y: 200 })
    const mine = structuredClone(store.get().items)
    store.openPreview('sample-02', 'example', examplePlan(), sample('02').items)
    store.applyPreset(items)
    expect(store.get().preview).toBeNull()
    expect(store.get().items).toEqual(items)
    expect(saved.at(-1)!.items).toEqual(items)
    // 불러온 뒤 가구를 고쳐도 원본 프리셋은 바뀌지 않는다.
    store.rotate(items[0]!.id)
    expect(store.get().items[0]!.rotation).not.toBe(items[0]!.rotation)
    store.undo()
    store.undo()
    expect(store.get().items).toEqual(mine)
  })
})
