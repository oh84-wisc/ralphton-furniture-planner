import { describe, expect, it } from 'vitest'
import { clampPanel, clampRatio } from '../src/splitter.ts'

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

describe('컨트롤 패널 구분선', () => {
  it('220~480px 안에서 조절한다', () => {
    expect(clampPanel(350, 1600)).toBe(350)
    expect(clampPanel(50, 1600)).toBe(220)
    expect(clampPanel(900, 1600)).toBe(480)
  })
  it('창이 좁으면 2D와 3D에 300px씩 남긴다', () => {
    expect(clampPanel(480, 1000)).toBe(386)
    expect(clampPanel(480, 700)).toBe(220)
    expect(clampPanel(Number.NaN, 1600)).toBe(288)
  })
})
