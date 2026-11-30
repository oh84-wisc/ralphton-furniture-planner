// '크리스마스 꾸미기': 가장 큰 방에 소품을 놓는다. 자리는 말로 배치와 같은 규칙 검사로 맞춘다.
import type { Proposal } from './arrange.ts'
import { polygonArea } from './geometry.ts'
import type { Plan } from './types.ts'

export function christmasProposal(plan: Plan): Proposal {
  const room = [...plan.rooms].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0]!
  const xs = room.polygon.map((p) => p.x)
  const ys = room.polygon.map((p) => p.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  // 방 안의 상대 위치(0~1)로 원하는 자리를 정한다.
  const at = (catalogId: string, u: number, v: number, rotation: 0 | 90 | 180 | 270 = 0) => ({
    catalogId, x: Math.round(x0 + (x1 - x0) * u), y: Math.round(y0 + (y1 - y0) * v), rotation,
  })
  return {
    summary: `${room.name}에 크리스마스 분위기를 냈어요.`,
    add: [
      at('xmas-tree', 0.8, 0.52),
      at('xmas-fireplace', 0.94, 0.38, 90),
      at('xmas-gifts', 0.58, 0.54),
      at('xmas-snowman', 0.12, 0.42),
      at('xmas-tree-mini', 0.15, 0.93),
      at('xmas-silver-bell', 0.82, 0.62),
      at('xmas-rug', 0.5, 0.45),
    ],
    move: [],
    remove: [],
  }
}
