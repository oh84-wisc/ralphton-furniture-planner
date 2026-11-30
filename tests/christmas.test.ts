import { describe, expect, it } from 'vitest'
import { createStorage } from '../server/storage.ts'
import { arrange } from '../shared/arrange.ts'
import { christmasProposal } from '../shared/christmas.ts'
import { checkAll } from '../shared/paths.ts'
import type { CatalogItem, Preset } from '../shared/types.ts'
import { furnitureParts } from '../src/view3d/furniture.ts'
import { catalog, examplePlan, read, ROOT } from './helpers.ts'

const xmas = read<CatalogItem[]>('seasonal/christmas.json')
const all = [...catalog(), ...xmas]

describe('크리스마스 소품', () => {
  it('앱의 가구 목록에 더해지고, 과제의 목록 20종은 그대로다', async () => {
    const list = await createStorage(ROOT).getCatalog()
    expect(catalog()).toHaveLength(20)
    for (const item of xmas) expect(list.some((c) => c.id === item.id)).toBe(true)
  })
  it.each(xmas.map((c) => [c.id, c] as const))('%s: 3D 겉 크기가 실제 cm와 같다', (_id, c) => {
    const parts = furnitureParts(c)
    const edge = (pos: 'x' | 'y' | 'z', size: 'w' | 'h' | 'd') => [
      Math.min(...parts.map((p) => p[pos] - (p[size] / 2) * Math.max(1, size === 'h' ? 1 : (p.taper ?? 1)))),
      Math.max(...parts.map((p) => p[pos] + (p[size] / 2) * Math.max(1, size === 'h' ? 1 : (p.taper ?? 1)))),
    ]
    const [x0, x1] = edge('x', 'w')
    const [y0, y1] = edge('y', 'h')
    const [z0, z1] = edge('z', 'd')
    for (const [actual, expected] of [[x1! - x0!, c.width], [y1! - y0!, Math.max(1, c.height)], [z1! - z0!, c.depth]]) {
      expect(actual!).toBeLessThanOrEqual(expected! + 1)
      expect(actual!).toBeGreaterThan(expected! * 0.9)
    }
  })
  for (const [name, items] of [['빈 집', []], ['아기가 있는 집', read<Preset>('presets/1-baby.json').items]] as const) {
    it(`${name}에 꾸미면 새 위반이 없고 원래 가구는 그대로다`, () => {
      const done = arrange(examplePlan(), all, [...items], christmasProposal(examplePlan()))
      expect(done.items.slice(0, items.length)).toEqual(items)
      expect(done.added.length).toBeGreaterThanOrEqual(4)
      expect(checkAll(examplePlan(), all, done.items)).toEqual([])
    })
  }
})
