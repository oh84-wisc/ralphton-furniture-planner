import { describe, expect, it } from 'vitest'
import { DEFAULT_FINISHES, readFinishes } from '../src/view3d/finishes.ts'

describe('마감재', () => {
  it('저장한 선택을 읽고, 없거나 깨진 값은 기본값', () => {
    expect(readFinishes('{"floor":"walnut","wall":"sage","tile":"checker"}')).toEqual({ floor: 'walnut', wall: 'sage', tile: 'checker' })
    expect(readFinishes('{"floor":"marble","wall":"toString"}')).toEqual(DEFAULT_FINISHES)
    expect(readFinishes('not json')).toEqual(DEFAULT_FINISHES)
    expect(readFinishes(null)).toEqual(DEFAULT_FINISHES)
  })
})
