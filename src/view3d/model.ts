// 도면 → 3D 벽 조각. three.js 없이 계산해서 테스트할 수 있다.
import { wallLength } from '../../shared/geometry.ts'
import type { Plan } from '../../shared/types.ts'

export const DOOR_HEIGHT = 210
export const SILL_HEIGHT = 90
export const WINDOW_TOP = 210

/** 벽을 따라 from~to, 높이 bottom~top인 상자 하나. */
export interface Piece {
  kind: 'wall' | 'glass' | 'slide'
  from: number
  to: number
  bottom: number
  top: number
}

export interface Wall3d {
  id: string
  length: number
  thickness: number
  height: number
  pieces: Piece[]
}

export function buildWalls3d(plan: Plan): Wall3d[] {
  const height = plan.ceilingHeight
  return plan.walls.map((wall) => {
    const length = wallLength(wall)
    const holes = plan.openings
      .filter((o) => o.wall === wall.id)
      .map((o) => ({ type: o.type, from: Math.max(0, o.t - o.width / 2), to: Math.min(length, o.t + o.width / 2) }))
      .sort((a, b) => a.from - b.from)
    const pieces: Piece[] = []
    const add = (kind: Piece['kind'], from: number, to: number, bottom: number, top: number) => {
      if (to - from > 0.01 && top - bottom > 0.01) pieces.push({ kind, from, to, bottom, top })
    }
    let cursor = 0
    for (const h of holes) {
      add('wall', cursor, h.from, 0, height)
      if (h.type === 'window') {
        add('wall', h.from, h.to, 0, Math.min(SILL_HEIGHT, height))
        add('glass', h.from, h.to, SILL_HEIGHT, Math.min(WINDOW_TOP, height))
        add('wall', h.from, h.to, WINDOW_TOP, height)
      } else {
        if (h.type === 'sliding-door') add('slide', h.from, h.to, 0, Math.min(DOOR_HEIGHT, height))
        add('wall', h.from, h.to, DOOR_HEIGHT, height)
      }
      cursor = Math.max(cursor, h.to)
    }
    add('wall', cursor, length, 0, height)
    return { id: wall.id, length, thickness: wall.thickness, height, pieces }
  })
}
