import { describe, expect, it } from 'vitest'
import { clampRatio } from '../src/splitter.ts'

describe('2D·3D 구분선', () => {
  it('가운데 비율은 그대로, 양끝은 300px을 남긴다', () => {
    expect(clampRatio(0.65, 1200)).toBe(0.65)
    expect(clampRatio(0.05, 1200)).toBeCloseTo(0.25)
    expect(clampRatio(0.99, 1200)).toBeCloseTo(0.75)
  })
  it('화면이 아주 좁거나 값이 잘못되면 반반', () => {
    expect(clampRatio(0.9, 500)).toBe(0.5)
    expect(clampRatio(Number.NaN, 1200)).toBe(0.5)
  })
})
