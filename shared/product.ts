// 상품 사진에서 읽은 값 → 확인 화면 → 가구 목록 항목.
import type { CatalogItem, FurnitureCategory } from './types.ts'

export const CATEGORY_LABELS: Record<FurnitureCategory, string> = {
  sofa: '소파', bed: '침대', crib: '아기 침대', wardrobe: '옷장', dresser: '서랍장', desk: '책상', chair: '의자',
  shelf: '책장·선반', table: '테이블', 'tv-stand': 'TV장', fridge: '냉장고', washer: '세탁기', rug: '러그',
  plant: '화분', lamp: '조명', 'changing-table': '기저귀 갈이대', 'xmas-tree': '크리스마스 트리', gift: '선물 상자', snowman: '눈사람', fireplace: '벽난로', bell: '종 장식',
  generic: '기타',
}

const CATEGORY_COLORS: Partial<Record<FurnitureCategory, string>> = {
  sofa: '#8b6b53', bed: '#d8cbb6', crib: '#f2d7c9', wardrobe: '#eceae5', dresser: '#c9a57a', desk: '#e6dfd3',
  chair: '#7a5c46', shelf: '#b98f62', table: '#a67c52', rug: '#c9bba7', plant: '#4f7d4a',
}

/** 못 읽은 값은 null이다. */
export interface ProductDraft {
  name: string | null
  category: FurnitureCategory | null
  width: number | null
  depth: number | null
  height: number | null
  price: number | null
}

export function toDraft(input: unknown): ProductDraft {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  const category = typeof o.category === 'string' && o.category in CATEGORY_LABELS ? o.category : null
  return {
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : null,
    category: category as FurnitureCategory | null,
    width: num(o.width),
    depth: num(o.depth),
    height: num(o.height),
    price: num(o.price),
  }
}

/** 이름과 가로·깊이·높이가 있어야 추가할 수 있다. */
export function draftToCatalogItem(d: ProductDraft, id: string): CatalogItem {
  if (!d.name || !d.width || !d.depth || !d.height) throw new Error('이름과 가로·깊이·높이를 입력해 주세요')
  const category = d.category ?? 'generic'
  return {
    id, name: d.name, category, width: d.width, depth: d.depth, height: d.height,
    price: d.price ?? 0, color: CATEGORY_COLORS[category] ?? '#9fb4c7',
  }
}
