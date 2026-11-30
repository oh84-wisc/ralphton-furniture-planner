// 3D 재질과 바닥 무늬. 무늬는 이미지 파일 없이 캔버스에 직접 그린다.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Part } from './furniture.ts'
import { shade } from './furniture.ts'

function canvasTexture(size: number, paint: (g: CanvasRenderingContext2D, s: number) => void, cm: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  paint(canvas.getContext('2d')!, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  // 바닥 도형의 UV는 cm 단위라서, 무늬 한 장이 덮는 길이로 나눠 준다.
  texture.repeat.set(1 / cm, 1 / cm)
  texture.anisotropy = 8
  return texture
}

/** 원목 마루: 한 장이 240cm, 판 폭 20cm. */
export const woodTexture = () =>
  canvasTexture(1024, (g, s) => {
    const rows = 12
    const h = s / rows
    const tones = ['#c9a57b', '#c29c71', '#d0ae85', '#bd966c', '#c7a276']
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let r = 0; r < rows; r++) {
      let x = -random() * s * 0.5
      while (x < s) {
        const w = s * (0.35 + random() * 0.4)
        g.fillStyle = tones[Math.floor(random() * tones.length)]!
        g.fillRect(x, r * h, w, h)
        for (let i = 0; i < 14; i++) {
          g.fillStyle = `rgba(90,58,30,${0.03 + random() * 0.07})`
          g.fillRect(x + random() * w * 0.4, r * h + random() * h, w * (0.3 + random() * 0.6), 1 + random() * 1.5)
        }
        g.fillStyle = 'rgba(80,50,25,0.35)'
        g.fillRect(x, r * h, 2, h)
        x += w
      }
      g.fillStyle = 'rgba(80,50,25,0.3)'
      g.fillRect(0, r * h, s, 1.5)
    }
  }, 240)

/** 타일: 30cm 정사각형 4×4. */
export const tileTexture = () =>
  canvasTexture(512, (g, s) => {
    g.fillStyle = '#b8c1c6'
    g.fillRect(0, 0, s, s)
    const cell = s / 4
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 ? '#e4e9ea' : '#dde3e5'
        g.fillRect(i * cell + 2, j * cell + 2, cell - 4, cell - 4)
      }
  }, 120)

/** 밝은 배경의 위아래 그라데이션. */
export function skyTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 256
  const g = canvas.getContext('2d')!
  const gradient = g.createLinearGradient(0, 0, 0, 256)
  gradient.addColorStop(0, '#dfe7ef')
  gradient.addColorStop(1, '#f3eee6')
  g.fillStyle = gradient
  g.fillRect(0, 0, 4, 256)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export const standard = (color: THREE.ColorRepresentation, more: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...more })

/** 부품 목록 하나를 그림자가 있는 메시로 만든다. */
export function partMesh(p: Part): THREE.Mesh {
  let geometry: THREE.BufferGeometry
  if (p.shape === 'cylinder') {
    geometry = new THREE.CylinderGeometry((p.taper ?? 1) * 0.5, 0.5, 1, 28)
    geometry.scale(p.w, p.h, p.d)
  } else if (p.shape === 'sphere') {
    geometry = new THREE.SphereGeometry(0.5, 24, 18)
    geometry.scale(p.w, p.h, p.d)
  } else {
    const radius = Math.min(p.round ?? 0, Math.min(p.w, p.h, p.d) * 0.45)
    geometry = radius > 0.3 ? new RoundedBoxGeometry(p.w, p.h, p.d, 3, radius) : new THREE.BoxGeometry(p.w, p.h, p.d)
  }
  const metal = p.metal ?? 0
  const mesh = new THREE.Mesh(geometry, standard(p.color, { metalness: metal * 0.55, roughness: 0.82 - metal * 0.5 }))
  mesh.position.set(p.x, p.y, p.z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** 벽: 윗면을 어둡게 해서 평면 구조가 또렷하게 보이게 한다. */
export function wallMaterials() {
  const side = '#fbf8f2'
  return [side, side, shade(side, -0.45), side, side, side].map((c) => standard(c, { roughness: 0.95 }))
}
