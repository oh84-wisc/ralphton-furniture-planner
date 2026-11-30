import { describe, expect, it } from 'vitest'
import { recognizePlan } from '../server/recognize.ts'
import { polygonArea, toM2 } from '../shared/geometry.ts'
import { exclusiveAreaCm2, resolveScale, scalePlan, validatePlan } from '../shared/plan.ts'
import { planSvg, roomLabelsSvg } from '../src/view2d/draw.ts'
import { buildWalls3d } from '../src/view3d/model.ts'
import type { Plan } from '../shared/types.ts'
import { examplePlan, lPlan } from './helpers.ts'

const image = { mediaType: 'image/png' as const, base64: 'x' }
const areas = (p: Plan) => p.rooms.map((r) => toM2(polygonArea(r.polygon)).toFixed(1))

describe('1. 변환 결과', () => {
  it('정답 도면을 변환 결과로 넣으면 방 5개와 면적이 맞다', async () => {
    const fake = async () => '```json\n' + JSON.stringify({ plan: examplePlan(), hasDimensions: true, exclusiveArea: null }) + '\n```'
    const result = resolveScale(await recognizePlan(image, fake))
    expect(result.status).toBe('ready')
    expect(result.plan.rooms).toHaveLength(5)
    expect(areas(result.plan)).toEqual(['14.7', '13.2', '28.7', '7.9', '17.0'])
    expect(validatePlan(result.plan)).toEqual([])
  })
  it('줄인 도면을 전용면적에 맞추면 0.5% 이내', () => {
    for (const k of [0.37, 1.83]) {
      const result = resolveScale({ plan: scalePlan(examplePlan(), k), hasDimensions: false, exclusiveArea: 84.9 })
      expect(result.status).toBe('ready')
      expect(Math.abs(toM2(exclusiveAreaCm2(result.plan)) - 84.9) / 84.9).toBeLessThan(0.005)
      expect(result.plan.ceilingHeight).toBe(230)
    }
  })
  it('전용면적 기준에는 안벽이 들어가고 발코니는 빠진다', () => {
    const rooms = examplePlan().rooms.reduce((s, r) => s + polygonArea(r.polygon), 0)
    const total = exclusiveAreaCm2(examplePlan())
    expect(total).toBeGreaterThan(rooms)
    expect(total).toBeLessThan(1080 * 780)
    const withBalcony = examplePlan()
    withBalcony.rooms[0]!.name = '발코니'
    expect(exclusiveAreaCm2(withBalcony)).toBeLessThan(total)
  })
  it('치수선도 전용면적도 없으면 입력 필요 상태, 입력하면 확정', () => {
    const c = { plan: scalePlan(examplePlan(), 2), hasDimensions: false, exclusiveArea: null }
    expect(resolveScale(c).status).toBe('needs-area')
    expect(resolveScale(c, 84).status).toBe('ready')
  })
  it.each([
    ['없는 벽을 가리키는 문', (p: Plan) => (p.openings[0]!.wall = 'nope')],
    ['점이 2개인 방', (p: Plan) => (p.rooms[0]!.polygon = p.rooms[0]!.polygon.slice(0, 2))],
    ['없는 방으로 열리는 문', (p: Plan) => Object.assign(p.openings[0]!, { opensInto: 'r-nope' })],
  ])('%s은 거절한다', (_name, spoil) => {
    const plan = examplePlan()
    spoil(plan)
    expect(validatePlan(plan).length).toBeGreaterThan(0)
  })
})

describe('2. 2D 도면', () => {
  const count = (svg: string, kind: string) => svg.split(`data-kind="${kind}"`).length - 1
  const check = (plan: Plan, n: number[]) => {
    const svg = planSvg(plan) + roomLabelsSvg(plan)
    expect(['wall', 'room', 'door', 'sliding-door', 'window', 'room-label'].map((k) => count(svg, k))).toEqual(n)
    for (const room of plan.rooms) expect(svg).toContain(`>${room.name}</text>`)
    expect(svg).not.toContain('NaN')
  }
  it('예시: 벽 8, 방 5, 문 5, 창 5, 이름 5', () => check(examplePlan(), [8, 5, 5, 0, 5, 5]))
  it('테스트 도면: 벽 6, 방 2, 문 1, 미닫이 1, 창 1', () => check(lPlan(), [6, 2, 1, 1, 1, 2]))
})

describe('3. 3D 벽', () => {
  it.each([['예시', examplePlan(), 8], ['테스트 도면', lPlan(), 6]])('%s: 개수·길이·두께·높이가 도면과 같다', (_n, plan, n) => {
    const walls = buildWalls3d(plan)
    expect(walls).toHaveLength(n)
    walls.forEach((w, i) => {
      const src = plan.walls[i]!
      expect(w.length).toBeCloseTo(Math.hypot(src.b.x - src.a.x, src.b.y - src.a.y))
      expect(w.thickness).toBe(src.thickness)
      expect(w.height).toBe(plan.ceilingHeight)
      expect(Math.min(...w.pieces.map((p) => p.from))).toBeCloseTo(0)
      expect(Math.max(...w.pieces.map((p) => p.to))).toBeCloseTo(w.length)
    })
  })
  it('문은 뚫리고 창에는 유리가 생긴다', () => {
    const top = buildWalls3d(examplePlan())[0]!
    expect(top.pieces.filter((p) => p.from < 570 && p.to > 570 && p.bottom === 0)).toEqual([])
    expect(buildWalls3d(examplePlan())[2]!.pieces.filter((p) => p.kind === 'glass')).toHaveLength(3)
  })
})
