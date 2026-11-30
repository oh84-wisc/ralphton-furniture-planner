// 변환 결과의 형식 검사와 축척 맞추기.
import { pointInPolygon, polygonArea, toM2, wallFrame, wallLength } from './geometry.ts'
import type { Plan, Point } from './types.ts'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isPoint = (v: unknown) => isObj(v) && isNum(v.x) && isNum(v.y)

/** 틀린 이유 목록을 돌려준다. 비어 있으면 그려도 안전한 도면이다. */
export function validatePlan(input: unknown): string[] {
  if (!isObj(input)) return ['도면이 객체가 아니에요']
  const errors: string[] = []
  const { walls, openings, rooms } = input
  if (!isStr(input.name)) errors.push('도면 이름이 없어요')
  if (!isNum(input.ceilingHeight) || input.ceilingHeight <= 0) errors.push('천장 높이가 잘못됐어요')
  if (!Array.isArray(walls) || walls.length === 0) return [...errors, '벽이 없어요']
  if (!Array.isArray(rooms) || rooms.length === 0) return [...errors, '방이 없어요']
  if (!Array.isArray(openings)) return [...errors, '문·창 목록이 없어요']

  const wallMap = new Map<string, number>()
  for (const w of walls) {
    if (!isObj(w) || !isStr(w.id) || !isPoint(w.a) || !isPoint(w.b) || !isNum(w.thickness) || w.thickness <= 0) {
      errors.push('형식이 잘못된 벽이 있어요')
      continue
    }
    const len = wallLength(w as never)
    if (len <= 0) errors.push(`벽 ${w.id}의 길이가 0이에요`)
    if (wallMap.has(w.id)) errors.push(`벽 id ${w.id}가 겹쳐요`)
    wallMap.set(w.id, len)
  }

  const roomIds = new Set<string>()
  for (const r of rooms) {
    if (!isObj(r) || !isStr(r.id) || !isStr(r.name) || !Array.isArray(r.polygon)) {
      errors.push('형식이 잘못된 방이 있어요')
      continue
    }
    if (r.polygon.length < 3 || !r.polygon.every(isPoint)) errors.push(`방 ${r.name}의 점이 3개 미만이거나 잘못됐어요`)
    else if (polygonArea(r.polygon as Point[]) <= 0) errors.push(`방 ${r.name}의 넓이가 0이에요`)
    if (roomIds.has(r.id)) errors.push(`방 id ${r.id}가 겹쳐요`)
    roomIds.add(r.id)
  }

  const openingIds = new Set<string>()
  for (const o of openings) {
    if (!isObj(o) || !isStr(o.id) || !['door', 'window', 'sliding-door'].includes(o.type as string)) {
      errors.push('형식이 잘못된 문·창이 있어요')
      continue
    }
    if (openingIds.has(o.id)) errors.push(`문·창 id ${o.id}가 겹쳐요`)
    openingIds.add(o.id)
    const len = wallMap.get(o.wall as string)
    if (len === undefined) {
      errors.push(`${o.id}가 없는 벽(${String(o.wall)})을 가리켜요`)
      continue
    }
    if (!isNum(o.t) || !isNum(o.width) || o.width <= 0 || o.t < 0 || o.t > len) errors.push(`${o.id}의 위치나 폭이 잘못됐어요`)
    if (o.type === 'door') {
      if (o.hinge !== 'start' && o.hinge !== 'end') errors.push(`${o.id}의 경첩 값이 잘못됐어요`)
      if (!roomIds.has(o.opensInto as string)) errors.push(`${o.id}가 없는 방(${String(o.opensInto)})으로 열려요`)
    }
  }
  return errors
}

/** 전용면적 비교 기준: 발코니를 뺀 방 면적 + 그 방들 사이 안벽 면적 (cm²). */
export function exclusiveAreaCm2(plan: Plan): number {
  const rooms = plan.rooms.filter((r) => !r.name.includes('발코니'))
  const inRoom = (p: Point) => rooms.some((r) => pointInPolygon(p, r.polygon))
  let area = rooms.reduce((sum, r) => sum + polygonArea(r.polygon), 0)
  for (const w of plan.walls) {
    const f = wallFrame(w)
    // 벽 두께에 비례한 거리에서 양옆을 확인해야 도면 크기를 바꿔도 결과가 같은 비율이 된다.
    const probe = w.thickness * 0.75
    const steps = 2000
    let both = 0
    for (let i = 0; i < steps; i++) {
      const d = ((i + 0.5) / steps) * f.len
      if (inRoom(f.at(d, probe)) && inRoom(f.at(d, -probe))) both++
    }
    area += (both / steps) * f.len * w.thickness
  }
  return area
}

/** 도면 전체를 같은 비율로 늘리거나 줄인다. 천장 높이는 그대로다. */
export function scalePlan(plan: Plan, k: number): Plan {
  const pt = (p: Point) => ({ x: p.x * k, y: p.y * k })
  return {
    ...plan,
    walls: plan.walls.map((w) => ({ ...w, a: pt(w.a), b: pt(w.b), thickness: w.thickness * k })),
    openings: plan.openings.map((o) => ({ ...o, t: o.t * k, width: o.width * k })),
    rooms: plan.rooms.map((r) => ({ ...r, polygon: r.polygon.map(pt) })),
  }
}

export function fitToExclusiveArea(plan: Plan, m2: number): Plan {
  return scalePlan(plan, Math.sqrt(m2 / toM2(exclusiveAreaCm2(plan))))
}

/** Claude가 돌려주는 변환 결과. */
export interface Conversion {
  plan: Plan
  /** 이미지의 치수선으로 cm 좌표를 만들었는지. false면 좌표 단위를 믿을 수 없다. */
  hasDimensions: boolean
  /** 이미지에서 읽은 전용면적(㎡). 없으면 null. */
  exclusiveArea: number | null
}

export type ScaleResult = { status: 'ready'; plan: Plan } | { status: 'needs-area'; plan: Plan }

/** 축척 순서: 치수선 → 캡처의 전용면적 → 사용자가 입력한 전용면적. */
export function resolveScale(c: Conversion, userArea?: number): ScaleResult {
  if (c.hasDimensions) return { status: 'ready', plan: c.plan }
  const area = c.exclusiveArea && c.exclusiveArea > 0 ? c.exclusiveArea : userArea
  if (area && area > 0) return { status: 'ready', plan: fitToExclusiveArea(c.plan, area) }
  return { status: 'needs-area', plan: c.plan }
}
