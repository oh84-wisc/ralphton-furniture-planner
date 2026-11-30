import { describe, expect, it } from 'vitest'
import { checkRules, type Violation } from '../shared/rules.ts'
import type { Plan } from '../shared/types.ts'
import { box, catalog, examplePlan, lPlan, read, sample } from './helpers.ts'

type Answer = { required: number; optional: number; violations: Violation[] }
const answers = read<Record<string, Answer>>('samples/answers.json')
const key = (list: { rule: string; items: string[] }[]) => list.map((v) => `${v.rule}:${[...v.items].sort().join('+')}`).sort()

describe('예시 배치 3개', () => {
  for (const n of ['01', '02', '03']) {
    const found = checkRules(examplePlan(), catalog(), sample(n).items)
    const answer = answers[`sample-${n}.json`]!
    it(`sample-${n}: R1~R5가 answers.json과 같다`, () => {
      const main = found.filter((v) => !['R6', 'R8'].includes(v.rule))
      expect(key(main)).toEqual(key(answer.violations))
      expect(main.filter((v) => ['R1', 'R2', 'R3'].includes(v.rule))).toHaveLength(answer.required)
      expect(main.filter((v) => ['R4', 'R5'].includes(v.rule))).toHaveLength(answer.optional)
    })
    it(`sample-${n}: R6·R8 위반이 없다`, () => {
      expect(found.filter((v) => v.rule === 'R6' || v.rule === 'R8')).toEqual([])
    })
  }
})

const only = (plan: Plan, w: number, d: number, h: number, x: number, y: number) =>
  checkRules(plan, [box('b', w, d, h)], [{ id: 'b-1', catalogId: 'b', x, y, rotation: 0 }]).map((v) => v.rule)

describe('R6 창문 가림, R8 천장 높이', () => {
  it('창 앞 높이 91cm는 위반, 90cm는 통과', () => {
    expect(only(examplePlan(), 40, 40, 91, 30, 210)).toContain('R6')
    expect(only(examplePlan(), 40, 40, 90, 30, 210)).not.toContain('R6')
  })
  it('창 쪽 벽면에서 30cm를 벗어나면 통과', () => {
    expect(only(examplePlan(), 40, 40, 200, 60, 210)).not.toContain('R6')
  })
  it('231cm는 위반, 230cm는 통과', () => {
    expect(only(examplePlan(), 40, 40, 231, 200, 200)).toEqual(['R8'])
    expect(only(examplePlan(), 40, 40, 230, 200, 200)).toEqual([])
  })
})

describe('테스트 도면: ㄱ자 방과 미닫이문', () => {
  it('방 안의 가구는 통과', () => {
    expect(only(lPlan(), 100, 60, 50, 1100, 700)).toEqual([])
    expect(only(lPlan(), 100, 60, 50, 1650, 900)).not.toContain('R2')
  })
  it('네 꼭짓점이 방 안이어도 꺾인 바깥 부분에 걸치면 R2', () => {
    // x 1150~1350, y 1000~1080: 네 꼭짓점은 방 안, 가운데가 들어간 벽 부분(1200~1300)에 걸친다.
    expect(only(lPlan(), 200, 80, 50, 1250, 1040)).toEqual(['R2'])
  })
  it('ㄱ자의 빈 곳(방 밖)에 놓으면 R2', () => {
    expect(only(lPlan(), 40, 40, 50, 1250, 1065)).toEqual(['R2'])
  })
  it('ㄱ자의 꺾인 모서리를 넘어가면 R2', () => {
    expect(only(lPlan(), 100, 100, 50, 1495, 805)).toContain('R2')
  })
  it('여닫이문 앞은 R3, 미닫이문 앞은 R3이 아니다', () => {
    expect(only(lPlan(), 40, 40, 50, 1540, 600)).toEqual(['R3'])
    expect(only(lPlan(), 40, 40, 50, 1650, 825)).not.toContain('R3')
    expect(only(lPlan(), 40, 40, 50, 1650, 770)).not.toContain('R3')
  })
})
