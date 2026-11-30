// 배치 규칙 R1~R6, R8, R9. 정의는 RULES.md에 있다. 길 막힘(R10)은 paths.ts에서 따로 검사한다.
import {
  convexOverlap, doorSwing, footprint, openingZone, rectInPolygon, rectPoints, rectsOverlap, roomSides, type Rect,
} from './geometry.ts'
import type { CatalogItem, LayoutItem, Plan } from './types.ts'

export type RuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R8' | 'R9' | 'R10'

export interface Violation {
  rule: RuleId
  /** 위반한 가구 id. R1만 두 개다. */
  items: string[]
  /** R10: 이 가구 때문에 갈 수 없는 방 이름과 id */
  rooms?: string[]
  roomIds?: string[]
}

export const RULE_LABELS: Record<RuleId, string> = {
  R1: '다른 가구와 겹쳐요',
  R2: '방 하나 안에 들어가지 않아요',
  R3: '문이 열리는 자리를 막아요',
  R4: '정면 앞 60cm가 막혔어요',
  R5: '아기 침대가 창문 앞 60cm 안에 있어요',
  R6: '높이 90cm가 넘는 가구가 창문을 가려요',
  R8: '천장보다 높아요',
  R9: '문이나 서랍을 열 공간이 없어요',
  R10: '폭 60cm 통로를 막아요',
}

const LOW_HEIGHT = 2
const FRONT_CATEGORIES = ['wardrobe', 'dresser', 'fridge', 'washer']
/** 문이나 서랍이 달린 가구와, 열 때 필요한 앞 공간의 깊이(cm). */
const OPEN_DEPTH: Partial<Record<CatalogItem['category'], number>> = {
  wardrobe: 60, dresser: 60, fridge: 60, washer: 60, 'tv-stand': 40, 'changing-table': 40,
}
const SILL_HEIGHT = 90

/** 정면 변에 붙은 앞 공간. 회전 0은 아래(+y), 90은 왼쪽, 180은 위, 270은 오른쪽이 정면이다. */
function frontZone(r: Rect, rotation: number, depth: number): Rect {
  if (rotation === 0) return { x0: r.x0, x1: r.x1, y0: r.y1, y1: r.y1 + depth }
  if (rotation === 180) return { x0: r.x0, x1: r.x1, y0: r.y0 - depth, y1: r.y0 }
  if (rotation === 90) return { x0: r.x0 - depth, x1: r.x0, y0: r.y0, y1: r.y1 }
  return { x0: r.x1, x1: r.x1 + depth, y0: r.y0, y1: r.y1 }
}

/** 이 가구의 문이나 서랍을 여는 데 필요한 앞 공간. 여닫는 가구가 아니면 null. */
export function openingSpace(c: CatalogItem, rect: Rect, rotation: number): Rect | null {
  const depth = OPEN_DEPTH[c.category]
  return depth ? frontZone(rect, rotation, depth) : null
}

export function checkRules(plan: Plan, catalog: CatalogItem[], items: LayoutItem[]): Violation[] {
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const placed = items.flatMap((item) => {
    const c = byId.get(item.catalogId)
    if (!c) return []
    const rect = footprint(item, c)
    return [{ item, c, rect, points: rectPoints(rect), low: c.height <= LOW_HEIGHT }]
  })
  const out: Violation[] = []
  const add = (rule: RuleId, ...ids: string[]) => out.push({ rule, items: ids })

  // 개구부 구역은 가구마다 같으므로 한 번만 만든다.
  const swings = plan.openings.flatMap((o) => (o.type === 'door' ? [doorSwing(plan, o).polygon] : []))
  const windowZones = (from: (thickness: number) => number, depth: number) =>
    plan.openings.flatMap((o) => {
      if (o.type !== 'window') return []
      const wall = plan.walls.find((w) => w.id === o.wall)!
      return roomSides(plan, wall, o).map((s) => {
        const start = from(wall.thickness)
        return openingZone(wall, o, s, start, start + depth)
      })
    })
  const cribZones = windowZones(() => 0, 60) // R5: 벽 중심선부터
  const sillZones = windowZones((t) => t / 2, 30) // R6: 방 쪽 벽면부터

  placed.forEach((p, i) => {
    const id = p.item.id
    if (!p.low) {
      for (const q of placed.slice(i + 1)) {
        if (!q.low && rectsOverlap(p.rect, q.rect)) add('R1', id, q.item.id)
      }
    }
    if (!plan.rooms.some((r) => rectInPolygon(p.rect, r.polygon))) add('R2', id)
    if (!p.low && swings.some((s) => convexOverlap(p.points, s))) add('R3', id)
    if (!p.low && FRONT_CATEGORIES.includes(p.c.category)) {
      const zone = frontZone(p.rect, p.item.rotation, 60)
      if (placed.some((q) => q !== p && !q.low && rectsOverlap(zone, q.rect))) add('R4', id)
    }
    if (p.c.category === 'crib' && cribZones.some((z) => convexOverlap(p.points, z))) add('R5', id)
    if (p.c.height > SILL_HEIGHT && sillZones.some((z) => convexOverlap(p.points, z))) add('R6', id)
    if (p.c.height > plan.ceilingHeight) add('R8', id)
    const space = openingSpace(p.c, p.rect, p.item.rotation)
    // 가구 자체가 방 밖(R2)이면 여는 공간까지 따지지 않는다.
    if (space && plan.rooms.some((r) => rectInPolygon(p.rect, r.polygon))) {
      const intoWall = !plan.rooms.some((r) => rectInPolygon(space, r.polygon))
      // R4 대상은 가구가 막는 경우를 R4가 이미 세므로, 나머지 여닫는 가구만 여기서 본다.
      const blocked =
        !FRONT_CATEGORIES.includes(p.c.category) && placed.some((q) => q !== p && !q.low && rectsOverlap(space, q.rect))
      if (intoWall || blocked) add('R9', id)
    }
  })
  return out
}

/** 가구 id별로 어긴 규칙 문구를 모은다. */
export function violationsByItem(violations: Violation[]): Map<string, RuleId[]> {
  const map = new Map<string, RuleId[]>()
  for (const v of violations) {
    for (const id of v.items) {
      const list = map.get(id) ?? []
      if (!list.includes(v.rule)) list.push(v.rule)
      map.set(id, list)
    }
  }
  return map
}
