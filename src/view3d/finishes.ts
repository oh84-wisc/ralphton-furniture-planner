// 마감재: 마루, 벽지, 욕실·발코니 타일. 3D에서 바꿔 보는 보기 설정이라 배치 데이터에는 넣지 않는다.
export const FLOORS = {
  oak: { label: '내추럴 오크', tones: ['#c9a57b', '#c29c71', '#d0ae85', '#bd966c', '#c7a276'], line: '80,50,25' },
  white: { label: '화이트 오크', tones: ['#e2d3bb', '#dccbb0', '#e7d9c4', '#d8c6aa', '#e0d0b6'], line: '130,105,75' },
  walnut: { label: '월넛', tones: ['#6e4a30', '#654229', '#785236', '#5d3c25', '#70492f'], line: '35,20,10' },
  gray: { label: '그레이 우드', tones: ['#a9a49c', '#9f9a92', '#b2ada5', '#98938b', '#a6a199'], line: '70,65,58' },
}
export const WALLS = {
  ivory: { label: '아이보리', color: '#fbf8f2' },
  white: { label: '퓨어 화이트', color: '#ffffff' },
  beige: { label: '웜 베이지', color: '#e8d9c3' },
  sage: { label: '세이지 그린', color: '#c4d1bd' },
  sky: { label: '스카이 블루', color: '#c3d6e6' },
  pink: { label: '코랄 핑크', color: '#f0cfc8' },
  navy: { label: '딥 네이비', color: '#4a5a78' },
}
export const TILES = {
  light: { label: '라이트 그레이', grout: '#b8c1c6', cells: ['#e4e9ea', '#dde3e5'] },
  white: { label: '화이트', grout: '#c9ccce', cells: ['#fbfcfc', '#f6f8f8'] },
  charcoal: { label: '차콜', grout: '#6d7276', cells: ['#454a4f', '#3d4247'] },
  mint: { label: '민트', grout: '#e8efec', cells: ['#b9ddd0', '#abd3c5'] },
  terracotta: { label: '테라코타', grout: '#e5d5c5', cells: ['#c4775a', '#b96c50'] },
  checker: { label: '흑백 체크', grout: '#9a9a9a', cells: ['#f2f2f2', '#2f3134'] },
}

export interface Finishes {
  floor: keyof typeof FLOORS
  wall: keyof typeof WALLS
  tile: keyof typeof TILES
}

export const DEFAULT_FINISHES: Finishes = { floor: 'oak', wall: 'ivory', tile: 'light' }

/** 저장된 값을 읽는다. 없는 항목이나 모르는 값은 기본값으로 둔다. */
export function readFinishes(saved: string | null): Finishes {
  let o: Partial<Record<keyof Finishes, unknown>> = {}
  try {
    o = (JSON.parse(saved ?? '{}') as typeof o) ?? {}
  } catch {
    // 깨진 값이면 기본값을 쓴다.
  }
  const pick = <K extends keyof Finishes>(key: K, table: object): Finishes[K] =>
    typeof o[key] === 'string' && Object.hasOwn(table, o[key] as string) ? (o[key] as Finishes[K]) : DEFAULT_FINISHES[key]
  return { floor: pick('floor', FLOORS), wall: pick('wall', WALLS), tile: pick('tile', TILES) }
}
