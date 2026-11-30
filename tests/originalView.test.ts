import { describe, expect, it } from 'vitest'
import { clampOriginalHeight, FIT, zoomAt } from '../src/originalView.ts'

describe('원본 이미지 확대·축소', () => {
  it('마우스가 가리키는 지점은 확대해도 제자리다', () => {
    const z = zoomAt(FIT, 100, 80, 2, 400, 300)
    expect(z.scale).toBe(2)
    // 확대 전 (100, 80)에 있던 지점이 확대 후에도 같은 곳에 보인다.
    expect([100 * z.scale + z.x, 80 * z.scale + z.y]).toEqual([100, 80])
  })
  it('100%보다 작아지거나 8배보다 커지지 않고, 줄이면 처음 위치로 돌아온다', () => {
    expect(zoomAt(zoomAt(FIT, 390, 290, 3, 400, 300), 10, 10, 0.01, 400, 300)).toEqual(FIT)
    expect(zoomAt(FIT, 200, 150, 100, 400, 300).scale).toBe(8)
  })
})

describe('원본과 2D 사이 구분선', () => {
  it('두 칸의 최소 높이를 남긴다', () => {
    expect(clampOriginalHeight(400, 900)).toBe(400)
    expect(clampOriginalHeight(10, 900)).toBe(140)
    expect(clampOriginalHeight(900, 900)).toBe(700)
    expect(clampOriginalHeight(500, 300)).toBe(140)
  })
})
