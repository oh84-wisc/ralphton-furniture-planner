// 넘어질 때 보이는 내 캐릭터의 옷.
export interface Outfit {
  label: string
  shirt: string
  pants: string
  shoe: string
  /** 소매 끝·옷단의 털 장식 색 */
  trim?: string
  belt?: string
  hat?: string
  beard?: boolean
}

export const OUTFITS = {
  casual: { label: '평상복', shirt: '#3f6fb5', pants: '#37445c', shoe: '#26282d' },
  santa: { label: '🎅 산타', shirt: '#c62828', pants: '#b71c1c', shoe: '#17181b', trim: '#ffffff', belt: '#17181b', hat: '#c62828', beard: true },
  elf: { label: '🧝 요정', shirt: '#2e7d32', pants: '#8e2430', shoe: '#5d4037', trim: '#ffd54a', belt: '#5d4037', hat: '#2e7d32' },
  rudolph: { label: '🦌 루돌프', shirt: '#8d5a36', pants: '#6d4328', shoe: '#2b1b10', trim: '#d9b99b' },
} satisfies Record<string, Outfit>

export type OutfitId = keyof typeof OUTFITS

export const outfitOf = (id: string | null): OutfitId => (id && id in OUTFITS ? (id as OutfitId) : 'casual')
