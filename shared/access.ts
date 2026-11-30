// 길 막힘 검사: 폭 60cm인 사람이 현관에서 각 방까지 갈 수 있는지 본다. (RULES.md R10)
import { pointInPolygon, polygonArea, wallFrame } from './geometry.ts'
import { clearance, entryDoors, insideHouse, outsideEntry, walkObstacles } from './obstacles.ts'
import type { CatalogItem, LayoutItem, Plan, Point } from './types.ts'

export const PASSAGE_WIDTH = 60

export interface BlockedPath {
  /** 길을 막은 가구 id */
  item: string
  /** 이 가구 때문에 갈 수 없는 방 이름 */
  rooms: string[]
  /** 같은 이름의 방(침실 여러 개)을 구분하는 방 id */
  roomIds: string[]
}

/**
 * 격자선 좌표: 일정한 간격에 더해, 장애물 가장자리에서 정확히 반지름만큼 떨어진 위치를 넣는다.
 * 그래야 폭이 딱 60cm인 통로의 한가운데가 격자에 걸려 60cm는 통과, 59cm는 막힘이 된다.
 */
function gridLines(min: number, max: number, step: number, edges: number[], radius: number): number[] {
  const lines = new Set<number>()
  for (let v = min; v < max + step; v += step) lines.add(v)
  for (const edge of edges) for (const v of [edge - radius, edge + radius]) if (v > min && v < max) lines.add(Math.round(v * 100) / 100)
  return [...lines].sort((a, b) => a - b)
}

/** value 이상인 첫 격자선의 번호. */
function lineIndex(lines: number[], value: number): number {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid]! < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 바닥을 칸으로 나눈 지도. 칸마다 "여기에 몸 중심을 둘 수 있는가"를 계산한다. */
function createGrid(plan: Plan, obstacles: Point[][], radius: number) {
  const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x])
  const ys = plan.walls.flatMap((w) => [w.a.y, w.b.y])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const step = Math.max(5, Math.sqrt(((x1 - x0) * (y1 - y0)) / 100000))
  const points = obstacles.flat()
  const X = gridLines(x0, x1, step, points.map((p) => p.x), radius)
  const Y = gridLines(y0, y1, step, points.map((p) => p.y), radius)
  const cols = X.length
  const rows = Y.length
  const center = (i: number): Point => ({ x: X[i % cols]!, y: Y[Math.floor(i / cols)]! })

  /** 장애물에서 반지름 안에 있는 칸들. 장애물 둘레만 확인해서 빠르다. */
  const covered = (polygon: Point[]) => {
    const px = polygon.map((p) => p.x)
    const py = polygon.map((p) => p.y)
    const out: number[] = []
    for (let r = lineIndex(Y, Math.min(...py) - radius); r < rows && Y[r]! <= Math.max(...py) + radius; r++)
      for (let c = lineIndex(X, Math.min(...px) - radius); c < cols && X[c]! <= Math.max(...px) + radius; c++) {
        const i = r * cols + c
        if (clearance(center(i), polygon) < radius - 0.001) out.push(i)
      }
    return out
  }
  const closest = (lines: number[], v: number) => {
    const i = Math.min(lines.length - 1, lineIndex(lines, v))
    return i > 0 && v - lines[i - 1]! < lines[i]! - v ? i - 1 : i
  }
  const nearest = (p: Point) => closest(Y, p.y) * cols + closest(X, p.x)
  return { cols, size: cols * rows, center, covered, nearest }
}

/** 현관으로 들어오는 자리(문 바로 안쪽). 바깥으로 난 문이 없으면 가장 큰 방 전체다. */
function seedCells(plan: Plan, grid: ReturnType<typeof createGrid>): number[] {
  const [entry] = entryDoors(plan)
  if (entry) {
    const { door, wall, inward } = entry
    const f = wallFrame(wall)
    const seeds = new Set<number>()
    for (let along = -door.width / 2; along <= door.width / 2; along += 2)
      seeds.add(grid.nearest(f.at(door.t + along, inward * (wall.thickness / 2 + 5))))
    return [...seeds]
  }
  const largest = [...plan.rooms].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0]!
  return Array.from({ length: grid.size }, (_, i) => i).filter((i) => pointInPolygon(grid.center(i), largest.polygon))
}

/**
 * 길을 막은 가구를 찾는다. 문은 열려 있다고 보고, 낮은 가구(러그)는 밟고 지나간다.
 * 가구가 없어도 갈 수 없는 방(문이 좁은 도면 등)은 가구 탓이 아니므로 세지 않는다.
 */
export function blockedPaths(plan: Plan, catalog: CatalogItem[], items: LayoutItem[], width = PASSAGE_WIDTH): BlockedPath[] {
  const radius = width / 2
  const byId = new Map(catalog.map((c) => [c.id, c]))
  const furniture = items.filter((i) => (byId.get(i.catalogId)?.height ?? 0) > 2)
  if (furniture.length === 0) return []

  const walls = walkObstacles(plan, catalog, [])
  const shapes = furniture.map((item) => walkObstacles({ ...plan, walls: [] }, catalog, [item])[0]!)
  const grid = createGrid(plan, [...walls, ...shapes], radius)
  // 칸마다 몇 개의 장애물에 막혔는지 센다. 가구 하나를 빼 볼 때는 그 가구의 칸만 줄이면 된다.
  const blockers = new Uint16Array(grid.size)
  const outside = outsideEntry(plan)
  for (let i = 0; i < grid.size; i++) {
    const p = grid.center(i)
    if (!insideHouse(plan, p) || outside.some((zone) => pointInPolygon(p, zone))) blockers[i] = 1
  }
  for (const wall of walls) for (const i of grid.covered(wall)) blockers[i]!++
  const seeds = seedCells(plan, grid)
  const roomCells = plan.rooms.map((room) =>
    Array.from({ length: grid.size }, (_, i) => i).filter((i) => !blockers[i] && pointInPolygon(grid.center(i), room.polygon)),
  )

  /** 지금 장애물로 갈 수 있는 방 번호들. */
  const reachable = (): Set<number> => {
    const seen = new Uint8Array(grid.size)
    const queue: number[] = []
    const visit = (i: number) => {
      if (!seen[i] && !blockers[i]) {
        seen[i] = 1
        queue.push(i)
      }
    }
    seeds.forEach(visit)
    while (queue.length) {
      const i = queue.pop()!
      const c = i % grid.cols
      if (c > 0) visit(i - 1)
      if (c < grid.cols - 1) visit(i + 1)
      if (i >= grid.cols) visit(i - grid.cols)
      if (i + grid.cols < grid.size) visit(i + grid.cols)
    }
    return new Set(roomCells.flatMap((cells, r) => (cells.some((i) => seen[i]) ? [r] : [])))
  }

  const baseline = reachable()
  const cellsOf = new Map<string, number[]>()
  const shift = (id: string, by: 1 | -1) => {
    for (const i of cellsOf.get(id)!) blockers[i] = blockers[i]! + by
  }
  furniture.forEach((item, index) => {
    cellsOf.set(item.id, grid.covered(shapes[index]!))
    shift(item.id, 1)
  })
  const now = reachable()
  const lost = [...baseline].filter((r) => !now.has(r))
  if (lost.length === 0) return []

  const names = (rooms: number[]) => rooms.map((r) => plan.rooms[r]!.name)
  const found = new Map<string, number[]>()
  // 1) 하나만 치워도 방에 갈 수 있게 되는 가구
  for (const item of furniture) {
    shift(item.id, -1)
    const without = reachable()
    shift(item.id, 1)
    const restored = lost.filter((r) => without.has(r))
    if (restored.length) found.set(item.id, restored)
  }
  // 2) 여러 가구가 겹겹이 막은 방: 모두 치운 뒤 하나씩 되돌려 보고, 되돌리면 다시 막히는 가구를 모은다.
  for (const room of lost) {
    if ([...found.values()].some((rooms) => rooms.includes(room))) continue
    furniture.forEach((i) => shift(i.id, -1))
    const needed: string[] = []
    for (const item of furniture) {
      shift(item.id, 1)
      if (!reachable().has(room)) {
        shift(item.id, -1)
        needed.push(item.id)
      }
    }
    needed.forEach((id) => {
      shift(id, 1)
      found.set(id, [...(found.get(id) ?? []), room])
    })
  }
  return [...found].map(([item, rooms]) => ({ item, rooms: names(rooms), roomIds: rooms.map((r) => plan.rooms[r]!.id) }))
}
