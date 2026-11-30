// 가구 종류별 3D 모양. three.js 없이 부품 목록만 계산해서, 겉 크기가 실제 cm와 같은지 테스트한다.
import type { CatalogItem } from '../../shared/types.ts'

/**
 * 부품 하나. 좌표는 가구 바닥 중심이 원점이고, x는 가로, y는 위, z는 앞(+z가 정면)이다.
 * x, y, z는 부품의 중심이고 w, h, d는 크기다.
 */
export interface Part {
  shape: 'box' | 'cylinder' | 'sphere'
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  color: string
  /** 모서리를 둥글리는 반지름 */
  round?: number
  /** 원기둥 윗면 반지름 비율 */
  taper?: number
  /** 금속처럼 반짝이는 정도 */
  metal?: number
}

/** 색을 밝게(+) 또는 어둡게(-). */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  const mix = (v: number) => Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount))
  return `#${[16, 8, 0].map((s) => mix((n >> s) & 255).toString(16).padStart(2, '0')).join('')}`
}

const WOOD = '#8a6844'
const DARK = '#33363b'
const WHITE = '#f7f5f0'
const METAL = '#b9bec6'

export function furnitureParts(c: CatalogItem): Part[] {
  const { width: W, depth: D, color } = c
  const H = Math.max(1, c.height)
  const parts: Part[] = []
  // 범위(x0~x1, y0~y1, z0~z1)로 적는 편이 크기를 벗어나지 않게 만들기 쉽다.
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: string, more: Partial<Part> = {}) => {
    if (x1 - x0 <= 0 || y1 - y0 <= 0 || z1 - z0 <= 0) return
    parts.push({ shape: 'box', x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: y1 - y0, d: z1 - z0, color: col, ...more })
  }
  const cyl = (x: number, z: number, y0: number, y1: number, dw: number, dd: number, col: string, more: Partial<Part> = {}) =>
    parts.push({ shape: 'cylinder', x, y: (y0 + y1) / 2, z, w: dw, h: y1 - y0, d: dd, color: col, ...more })
  const ball = (x: number, y: number, z: number, w: number, h: number, d: number, col: string) =>
    parts.push({ shape: 'sphere', x, y, z, w, h, d, color: col })
  const hw = W / 2
  const hd = D / 2
  const legs = (top: number, size: number, col: string, inset = 0) => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * (hw - inset - size / 2)
        const z = sz * (hd - inset - size / 2)
        box(x - size / 2, x + size / 2, 0, top, z - size / 2, z + size / 2, col)
      }
  }
  /** 수납가구: 몸통 + 정면의 문/서랍 칸 + 손잡이. 손잡이 끝이 정면(+hd)이다. */
  const cabinet = (cols: number, rows: number, base: number, knob: 'vertical' | 'horizontal', body = color, metal = 0) => {
    const face = hd - 3
    box(-hw, hw, base, H, -hd, face, body, { round: 1.2, metal })
    const cw = (W - 3) / cols
    const rh = (H - base - 3) / rows
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const x0 = -hw + 1.5 + i * cw + 0.6
        const y0 = base + 1.5 + j * rh + 0.6
        const x1 = x0 + cw - 1.2
        const y1 = y0 + rh - 1.2
        box(x0, x1, y0, y1, face, face + 1.2, shade(body, 0.12), { round: 0.4, metal })
        if (knob === 'vertical') {
          const x = cols > 1 && i % 2 === 0 ? x1 - 5 : x0 + 5
          const mid = (y0 + y1) / 2
          const len = Math.min(28, rh * 0.4)
          box(x - 0.9, x + 0.9, mid - len / 2, mid + len / 2, face + 1.2, hd, DARK, { metal: 0.6 })
        } else {
          const mid = (x0 + x1) / 2
          const len = Math.min(26, cw * 0.45)
          box(mid - len / 2, mid + len / 2, y1 - 6, y1 - 4.2, face + 1.2, hd, DARK, { metal: 0.6 })
        }
      }
  }

  switch (c.category) {
    case 'sofa': {
      const arm = Math.min(22, W * 0.12)
      const back = Math.min(24, D * 0.28)
      const seat = H * 0.5
      legs(6, 5, DARK, 4)
      box(-hw, hw, 6, seat * 0.7, -hd, hd, shade(color, -0.12), { round: 4 })
      box(-hw, -hw + arm, 6, H * 0.72, -hd, hd, color, { round: 7 })
      box(hw - arm, hw, 6, H * 0.72, -hd, hd, color, { round: 7 })
      box(-hw + arm, hw - arm, 6, H * 0.85, -hd, -hd + back, color, { round: 6 })
      const count = W >= 190 ? 3 : 2
      const cw = (W - arm * 2) / count
      for (let i = 0; i < count; i++) {
        const x0 = -hw + arm + i * cw
        box(x0 + 0.5, x0 + cw - 0.5, seat * 0.7, seat, -hd + back, hd - 1, shade(color, 0.1), { round: 5 })
        box(x0 + 1, x0 + cw - 1, seat, H, -hd + back * 0.55, -hd + back + 10, shade(color, 0.14), { round: 7 })
      }
      break
    }
    case 'bed': {
      // 회전 0에서 정면(+z)이 발 쪽이므로 머리판은 -z에 둔다.
      const frame = Math.min(28, H * 0.34)
      const top = Math.min(H - 12, frame + 22)
      box(-hw, hw, 4, frame, -hd, hd, WOOD, { round: 2 })
      legs(4, 7, DARK, 2)
      box(-hw, hw, 4, H, -hd, -hd + 7, shade(WOOD, -0.1), { round: 3 })
      box(-hw + 3, hw - 3, frame, top, -hd + 7, hd - 3, WHITE, { round: 6 })
      box(-hw + 1.5, hw - 1.5, frame + 4, top + 3, -hd + D * 0.34, hd - 1.5, color, { round: 5 })
      box(-hw + 2, hw - 2, top + 2, top + 4.5, -hd + D * 0.34, -hd + D * 0.34 + 22, shade(color, 0.35), { round: 1.5 })
      const pillows = W >= 130 ? 2 : 1
      const pw = (W - 16) / pillows
      for (let i = 0; i < pillows; i++)
        box(-hw + 8 + i * pw + 3, -hw + 8 + (i + 1) * pw - 3, top, top + 11, -hd + 13, -hd + 48, '#ffffff', { round: 5 })
      break
    }
    case 'crib': {
      const mattress = H * 0.42
      const post = 5
      legs(H, post, color)
      box(-hw + 2, hw - 2, mattress - 10, mattress - 4, -hd + 2, hd - 2, shade(color, -0.1))
      box(-hw + 4, hw - 4, mattress - 4, mattress + 5, -hd + 4, hd - 4, WHITE, { round: 3 })
      for (const z of [-hd, hd - 3]) {
        box(-hw, hw, H - 6, H - 1, z, z + 3, color, { round: 1 })
        box(-hw, hw, mattress - 14, mattress - 10, z, z + 3, color)
        const n = Math.max(4, Math.round(W / 11))
        for (let i = 1; i < n; i++) cyl(-hw + (W / n) * i, z + 1.5, mattress - 10, H - 6, 2.4, 2.4, shade(color, 0.2))
      }
      for (const x of [-hw, hw - 3]) box(x, x + 3, mattress - 14, H - 6, -hd + post, hd - post, shade(color, -0.05), { round: 1 })
      break
    }
    case 'wardrobe':
      box(-hw + 2, hw - 2, 0, 6, -hd + 2, hd - 5, shade(color, -0.35))
      cabinet(Math.max(2, Math.round(W / 55)), 1, 6, 'vertical')
      break
    case 'dresser':
      legs(8, 5, WOOD, 3)
      cabinet(W >= 90 ? 2 : 1, Math.max(2, Math.round((H - 8) / 24)), 8, 'horizontal')
      break
    case 'tv-stand':
      legs(9, 4, WOOD, 4)
      cabinet(Math.max(2, Math.round(W / 60)), 1, 9, 'horizontal')
      break
    case 'changing-table': {
      cabinet(1, 3, 8, 'horizontal')
      parts.forEach((p) => {
        // 위에 기저귀 매트를 올릴 수 있게 수납장 높이를 낮춘다.
        const k = (H - 16) / (H - 8)
        p.y = 8 + (p.y - 8) * k
        p.h *= k
      })
      legs(8, 5, WOOD, 3)
      box(-hw + 2, hw - 2, H - 8, H - 3, -hd + 2, hd - 5, WHITE, { round: 2.5 })
      for (const x of [-hw, hw - 5]) box(x, x + 5, H - 8, H, -hd, hd - 3, color, { round: 2 })
      break
    }
    case 'desk': {
      box(-hw, hw, H - 4, H, -hd, hd, color, { round: 1 })
      legs(H - 4, 5, DARK, 4)
      box(hw - W * 0.3, hw - 9, H - 18, H - 4, -hd + 6, hd - 6, shade(color, -0.08), { round: 1 })
      box(-hw + 9, hw - 9, H * 0.45, H - 8, -hd + 5, -hd + 7, shade(color, -0.15))
      break
    }
    case 'table': {
      const top = Math.min(5, H * 0.1)
      box(-hw, hw, H - top, H, -hd, hd, color, { round: 2 })
      box(-hw + 7, hw - 7, H - top - 6, H - top, -hd + 7, hd - 7, shade(color, -0.18))
      legs(H - top, Math.min(6, W * 0.08), shade(color, -0.3), 6)
      break
    }
    case 'chair': {
      const seat = H * 0.52
      legs(seat - 5, 3.6, shade(color, -0.3), 2)
      box(-hw, hw, seat - 5, seat, -hd, hd, color, { round: 2.2 })
      for (const x of [-hw + 2, hw - 6]) box(x, x + 4, seat, H - 4, -hd, -hd + 3.6, shade(color, -0.3))
      box(-hw, hw, H - H * 0.24, H, -hd, -hd + 4, color, { round: 1.8 })
      break
    }
    case 'shelf': {
      for (const x of [-hw, hw - 3]) box(x, x + 3, 0, H, -hd, hd, color)
      box(-hw + 3, hw - 3, 0, H, -hd, -hd + 1.5, shade(color, -0.2))
      const rows = Math.max(2, Math.round(H / 38))
      const books = ['#7c9cbf', '#d8845f', '#e8d5a3', '#6f8f72', '#9b7fa6', '#d9d4cb']
      for (let j = 0; j <= rows; j++) {
        const y = (j * (H - 3)) / rows
        box(-hw + 3, hw - 3, y, y + 3, -hd + 1.5, hd, color)
        if (j === rows) continue
        let x = -hw + 5
        for (let i = 0; x < hw - 12 - (j % 2) * 18; i++) {
          const bw = 3 + ((i * 7 + j * 3) % 4)
          const bh = ((H - 3) / rows - 6) * (0.65 + ((i * 5 + j) % 4) * 0.09)
          box(x, x + bw, y + 3, y + 3 + bh, -hd + 4, hd - 5, books[(i + j * 2) % books.length]!)
          x += bw + 0.5
        }
      }
      break
    }
    case 'fridge': {
      box(-hw, hw, 0, H, -hd, hd - 4, color, { round: 3, metal: 0.45 })
      for (const side of [-1, 1]) {
        const x0 = side < 0 ? -hw + 0.5 : 0.4
        box(x0, x0 + hw - 0.9, 2, H - 1, hd - 4, hd - 2, shade(color, 0.18), { round: 0.8, metal: 0.5 })
        box(side * 5 - 1.2, side * 5 + 1.2, H * 0.4, H * 0.78, hd - 2, hd, METAL, { metal: 0.9 })
      }
      break
    }
    case 'washer': {
      box(-hw, hw, 0, H, -hd, hd - 3, color, { round: 3, metal: 0.25 })
      box(-hw + 4, hw - 4, H * 0.8, H * 0.94, hd - 3, hd - 1.8, shade(color, -0.12))
      const size = Math.min(W, H) * 0.6
      // 앞으로 눕힌 원: 두께가 앞뒤(z) 방향인 둥근 문
      parts.push({ shape: 'sphere', x: 0, y: H * 0.43, z: hd - 3, w: size, h: size, d: 4, color: METAL, metal: 0.8 })
      parts.push({ shape: 'sphere', x: 0, y: H * 0.43, z: hd - 2, w: size * 0.7, h: size * 0.7, d: 4, color: '#3d5266', metal: 0.6 })
      break
    }
    case 'rug': {
      box(-hw, hw, 0, H * 0.7, -hd, hd, shade(color, -0.15))
      const edge = Math.min(W, D) * 0.07
      box(-hw + edge, hw - edge, 0, H * 0.85, -hd + edge, hd - edge, shade(color, 0.3))
      box(-hw + edge * 1.8, hw - edge * 1.8, 0, H, -hd + edge * 1.8, hd - edge * 1.8, color)
      break
    }
    case 'plant': {
      const pot = H * 0.3
      cyl(0, 0, 0, pot, W * 0.62, D * 0.62, '#c9825a', { taper: 1.28 })
      cyl(0, 0, pot - 2, pot + 0.5, W * 0.72, D * 0.72, '#5a4030')
      cyl(0, 0, pot, H * 0.6, 3, 3, '#6b5035')
      ball(0, H * 0.64, 0, W, H * 0.42, D, color)
      ball(-W * 0.17, H * 0.77, D * 0.1, W * 0.62, H * 0.3, D * 0.62, shade(color, 0.16))
      ball(W * 0.13, H * 0.84, -D * 0.1, W * 0.6, H * 0.32, D * 0.6, shade(color, -0.1))
      break
    }
    case 'lamp': {
      cyl(0, 0, 0, 3, W * 0.75, D * 0.75, DARK, { metal: 0.6 })
      cyl(0, 0, 3, H * 0.78, 2.6, 2.6, DARK, { metal: 0.7 })
      cyl(0, 0, H * 0.76, H, W, D, color, { taper: 0.62 })
      break
    }
    default:
      box(-hw, hw, 0, H, -hd, hd - 2, color, { round: 4 })
      box(-hw * 0.7, hw * 0.7, H * 0.72, H * 0.8, hd - 2, hd, shade(color, -0.35))
  }
  return parts
}
