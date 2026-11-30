// R10 길 막힘. 계산이 다른 규칙보다 무거워서 따로 두고, 앱에서는 checkAll로 합쳐 쓴다.
import { blockedPaths } from './access.ts'
import { checkRules, type Violation } from './rules.ts'
import type { CatalogItem, LayoutItem, Plan } from './types.ts'

export function checkPaths(plan: Plan, catalog: CatalogItem[], items: LayoutItem[]): Violation[] {
  return blockedPaths(plan, catalog, items).map((b) => ({ rule: 'R10', items: [b.item], rooms: b.rooms, roomIds: b.roomIds }))
}

/** 앱이 보여 주는 전체 위반. */
export function checkAll(plan: Plan, catalog: CatalogItem[], items: LayoutItem[]): Violation[] {
  return [...checkRules(plan, catalog, items), ...checkPaths(plan, catalog, items)]
}

/** 갈 수 없는 방을 사람이 읽을 문장으로. */
export const blockedText = (rooms: string[]) =>
  `${rooms.length > 2 ? `${rooms[0]} 등 방 ${rooms.length}곳` : rooms.join('·')}에 갈 수 없어요`
