import { describe, expect, it } from 'vitest'
import { furnitureParts } from '../src/view3d/furniture.ts'
import { box, catalog } from './helpers.ts'

describe('3D 가구 모양', () => {
  const items = [...catalog(), box('generic-test', 33, 27, 48)]
  it.each(items.map((c) => [c.id, c] as const))('%s: 겉 크기가 실제 cm와 같다', (_id, c) => {
    const parts = furnitureParts(c)
    const edge = (pos: 'x' | 'y' | 'z', size: 'w' | 'h' | 'd') => [
      Math.min(...parts.map((p) => p[pos] - p[size] / 2)),
      Math.max(...parts.map((p) => p[pos] + p[size] / 2 * Math.max(1, size === 'h' ? 1 : (p.taper ?? 1)))),
    ]
    const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThan(1)
    const [x0, x1] = edge('x', 'w')
    const [y0, y1] = edge('y', 'h')
    const [z0, z1] = edge('z', 'd')
    near(x0!, -c.width / 2)
    near(x1!, c.width / 2)
    near(y0!, 0)
    near(y1!, Math.max(1, c.height))
    near(z0!, -c.depth / 2)
    near(z1!, c.depth / 2)
    expect(parts.every((p) => p.w > 0 && p.h > 0 && p.d > 0)).toBe(true)
  })
})
