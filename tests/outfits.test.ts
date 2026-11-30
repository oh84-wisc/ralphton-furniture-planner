import { describe, expect, it } from 'vitest'
import { outfitOf, OUTFITS } from '../src/view3d/outfits.ts'

describe('캐릭터 옷', () => {
  it('평상복과 산타를 포함해 고를 수 있고, 모르는 값은 평상복', () => {
    expect(Object.keys(OUTFITS)).toEqual(['casual', 'santa', 'elf', 'rudolph'])
    expect(OUTFITS.santa).toMatchObject({ shirt: '#c62828', beard: true })
    expect(OUTFITS.santa.hat).toBeTruthy()
    expect(outfitOf('santa')).toBe('santa')
    expect(outfitOf('pirate')).toBe('casual')
    expect(outfitOf(null)).toBe('casual')
  })
})
