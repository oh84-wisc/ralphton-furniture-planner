// 말로 배치: Claude의 제안을 그대로 믿지 않고 규칙으로 검사한다.
// 위반하는 가구는 같은 방의 가까운 빈자리로 옮기고, 자리가 없으면 넣지 않는다.
import { roomAt } from './geometry.ts'
import { checkPaths } from './paths.ts'
import { checkRules, type Violation } from './rules.ts'
import type { CatalogItem, LayoutItem, Plan, Point } from './types.ts'

type Rotation = LayoutItem['rotation']
export interface Placement {
  x: number
  y: number
  rotation: Rotation
}

/** Claude가 돌려주는 변경 제안. */
export interface Proposal {
  summary: string
  add: ({ catalogId: string } & Placement)[]
  move: ({ id: string } & Placement)[]
  remove: string[]
}

export interface Arranged {
  items: LayoutItem[]
  added: string[]
  moved: string[]
  removed: string[]
  /** 규칙을 지키려고 제안과 다른 자리로 옮긴 가구 id */
  adjusted: string[]
  /** 놓을 자리를 찾지 못해 넣지 않았거나 그대로 둔 가구 이름 */
  skipped: string[]
}

/** 응답을 안전한 모양으로 바꾼다. 형식이 틀린 항목은 버린다. */
export function toProposal(input: unknown): Proposal {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const list = (v: unknown) => (Array.isArray(v) ? (v.slice(0, 60) as Record<string, unknown>[]) : [])
  const placement = (p: Record<string, unknown>): Placement | null => {
    const rotation = Number(p?.rotation ?? 0)
    return typeof p?.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x + p.y) && [0, 90, 180, 270].includes(rotation)
      ? { x: Math.round(p.x), y: Math.round(p.y), rotation: rotation as Rotation }
      : null
  }
  return {
    summary: typeof o.summary === 'string' ? o.summary.slice(0, 600) : '',
    add: list(o.add).flatMap((p) => {
      const at = placement(p)
      return at && typeof p.catalogId === 'string' ? [{ catalogId: p.catalogId, ...at }] : []
    }),
    move: list(o.move).flatMap((p) => {
      const at = placement(p)
      return at && typeof p.id === 'string' ? [{ id: p.id, ...at }] : []
    }),
    remove: (Array.isArray(o.remove) ? o.remove : []).filter((v): v is string => typeof v === 'string'),
  }
}

const keys = (list: Violation[]) => new Set(list.map((v) => `${v.rule}:${[...v.items].sort().join('+')}`))

/** 가까운 곳부터: 제안한 자리, 그다음 10cm씩 넓혀 가며 둘러본다. */
function* nearby(at: Placement): Generator<Placement> {
  const rotations = [at.rotation, 90, 180, 270, 0].map((r, i) => (i === 0 ? r : ((at.rotation + r) % 360))) as Rotation[]
  const unique = [...new Set(rotations)]
  for (let radius = 0; radius <= 320; radius += 10) {
    const count = radius === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * radius) / 18))
    for (const rotation of unique)
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2
        yield { x: Math.round(at.x + radius * Math.cos(a)), y: Math.round(at.y + radius * Math.sin(a)), rotation }
      }
  }
}

export function arrange(plan: Plan, catalog: CatalogItem[], current: LayoutItem[], proposal: Proposal): Arranged {
  const result: Arranged = { items: [], added: [], moved: [], removed: [], adjusted: [], skipped: [] }
  result.removed = current.filter((i) => proposal.remove.includes(i.id)).map((i) => i.id)
  const moves = proposal.move.filter((m) => current.some((i) => i.id === m.id) && !result.removed.includes(m.id))
  // 옮길 가구는 잠시 빼 두고 하나씩 다시 놓는다. 그래야 서로 자리를 바꾸는 배치도 된다.
  let items = current.filter((i) => !result.removed.includes(i.id) && !moves.some((m) => m.id === i.id))
  const nameOf = (catalogId: string) => catalog.find((c) => c.id === catalogId)?.name ?? catalogId

  /** 원래 있던 위반은 빼고, 이 가구를 놓아서 새로 생기는 위반이 없는 자리를 찾는다. */
  const place = (item: LayoutItem, wanted: Placement): LayoutItem | null => {
    const before = keys(checkRules(plan, catalog, items))
    const beforePaths = keys(checkPaths(plan, catalog, items))
    const room = roomAt(plan, wanted)
    let pathTries = 0
    for (const spot of nearby(wanted)) {
      if (room && roomAt(plan, spot as Point)?.id !== room.id) continue // 원하는 방을 벗어나지 않는다.
      const candidate = { ...item, ...spot }
      const next = [...items, candidate]
      if ([...keys(checkRules(plan, catalog, next))].some((k) => !before.has(k))) continue
      // 길 막힘 검사는 무거워서 다른 규칙을 통과한 자리만 본다.
      if ([...keys(checkPaths(plan, catalog, next))].some((k) => !beforePaths.has(k))) {
        if (++pathTries > 25) return null
        continue
      }
      return candidate
    }
    return null
  }
  const changed = (a: Placement, b: Placement) => a.x !== b.x || a.y !== b.y || a.rotation !== b.rotation

  // 큰 가구부터 놓아야 자리를 찾기 쉽다.
  const size = (catalogId: string) => {
    const c = catalog.find((x) => x.id === catalogId)
    return c ? c.width * c.depth : 0
  }
  const tasks = [
    ...moves.map((m) => ({ kind: 'move' as const, source: current.find((i) => i.id === m.id)!, wanted: m })),
    ...proposal.add.flatMap((a) => (catalog.some((c) => c.id === a.catalogId) ? [{ kind: 'add' as const, source: { id: '', catalogId: a.catalogId }, wanted: a }] : [])),
  ].sort((a, b) => size(b.source.catalogId) - size(a.source.catalogId))

  for (const task of tasks) {
    const { catalogId } = task.source
    let id = task.source.id
    if (task.kind === 'add') {
      let n = 1
      while ([...current, ...items].some((i) => i.id === `${catalogId}-${n}`)) n++
      id = `${catalogId}-${n}`
    }
    const wanted = { x: task.wanted.x, y: task.wanted.y, rotation: task.wanted.rotation }
    const placed = place({ id, catalogId, ...wanted }, wanted)
    if (!placed) {
      result.skipped.push(nameOf(catalogId))
      if (task.kind === 'move') items = [...items, task.source as LayoutItem] // 원래 자리에 둔다.
      continue
    }
    items = [...items, placed]
    ;(task.kind === 'add' ? result.added : result.moved).push(id)
    if (changed(placed, wanted)) result.adjusted.push(id)
  }
  result.items = items
  return result
}
