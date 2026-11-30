// 눈 내리기: 집 위에서 눈송이가 천천히 떨어진다. 켰을 때만 화면을 계속 갱신한다.
import * as THREE from 'three'

const COUNT = 900
const TOP = 700

export function createSnow(draw: () => void) {
  const positions = new Float32Array(COUNT * 3)
  const speeds = new Float32Array(COUNT)
  for (let i = 0; i < COUNT; i++) {
    positions.set([(Math.random() - 0.5) * 2200, Math.random() * TOP, (Math.random() - 0.5) * 2000], i * 3)
    speeds[i] = 45 + Math.random() * 60
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const flakes = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xffffff, size: 7, transparent: true, opacity: 0.9, depthWrite: false }))
  flakes.visible = false
  let frame = 0
  let last = 0
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    for (let i = 0; i < COUNT; i++) {
      let y = positions[i * 3 + 1]! - speeds[i]! * dt
      if (y < 0) y += TOP
      positions[i * 3 + 1] = y
      positions[i * 3] = positions[i * 3]! + Math.sin(now / 900 + i) * 0.25
    }
    geometry.attributes.position!.needsUpdate = true
    draw()
    frame = requestAnimationFrame(tick)
  }
  return {
    object: flakes,
    /** 집의 가운데 위에서 내리게 한다. */
    center: (x: number, z: number) => flakes.position.set(x, 0, z),
    set(on: boolean) {
      flakes.visible = on
      cancelAnimationFrame(frame)
      if (on) {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      } else draw()
    },
  }
}
