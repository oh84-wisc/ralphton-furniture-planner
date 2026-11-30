// 1인칭 둘러보기 조작: WASD로 걷고, 방향키나 드래그로 둘러본다. 이동 계산은 walk.ts에 있다.
import * as THREE from 'three'
import type { Store } from '../store.ts'
import { clampPitch, EYE_HEIGHT, MOVE_KEYS, TURN_KEYS, turnView, walkObstacles, walkStart, walkStep } from './walk.ts'

export interface WalkPose {
  x: number
  y: number
  yaw: number
}

const WALK_SPEED = 170 // cm/초
const RUN_SPEED = 330

interface Deps {
  store: Store
  camera: THREE.PerspectiveCamera
  element: HTMLElement
  draw: () => void
  onPose: (pose: WalkPose | null) => void
}

export function createWalkMode({ store, camera, element, draw, onPose }: Deps) {
  let pose: WalkPose | null = null
  let pitch = 0
  const pressed = new Set<string>()
  let running = false
  let frame = 0
  let last = 0

  const look = () => {
    if (!pose) return
    camera.position.set(pose.x, EYE_HEIGHT, pose.y)
    const flat = Math.cos(pitch)
    camera.lookAt(pose.x + Math.cos(pose.yaw) * flat, EYE_HEIGHT + Math.sin(pitch), pose.y + Math.sin(pose.yaw) * flat)
    onPose({ ...pose })
    draw()
  }

  // 키를 누르고 있는 동안만 화면 갱신 주기에 맞춰 걷고 돌아본다.
  const tick = (now: number) => {
    frame = 0
    if (!pose || pressed.size === 0) return
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    let forward = 0
    let side = 0
    for (const code of pressed) {
      forward += MOVE_KEYS[code]?.[0] ?? 0
      side += MOVE_KEYS[code]?.[1] ?? 0
    }
    // 먼저 돌아본 뒤 걸어서, 돌면서 걸으면 보는 쪽으로 곡선을 그린다.
    const turned = turnView(pressed, pose.yaw, pitch, dt)
    pose.yaw = turned.yaw
    pitch = turned.pitch
    const length = Math.hypot(forward, side)
    if (length > 0) {
      const distance = ((running ? RUN_SPEED : WALK_SPEED) * dt) / length
      const move = {
        x: (Math.cos(pose.yaw) * forward - Math.sin(pose.yaw) * side) * distance,
        y: (Math.sin(pose.yaw) * forward + Math.cos(pose.yaw) * side) * distance,
      }
      const s = store.get()
      pose = { ...pose, ...walkStep(s.plan, walkObstacles(s.plan, s.catalog, s.items), pose, move) }
    }
    look()
    frame = requestAnimationFrame(tick)
  }

  const release = () => {
    pressed.clear()
    running = false
  }

  // 둘러보는 동안에는 앱의 단축키(가구 이동·삭제·회전)보다 먼저 가로챈다.
  const keydown = (e: KeyboardEvent) => {
    running = e.shiftKey
    const typing = (e.target as Element).closest?.('input, select, textarea')
    const appCommand = (e.metaKey || e.ctrlKey) && (e.code === 'KeyZ' || e.code === 'KeyD')
    if (typing || ((e.metaKey || e.ctrlKey) && !appCommand)) return
    if (e.key === 'Tab') return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (e.key === 'Escape') return exit()
    if (appCommand || !(MOVE_KEYS[e.code] || TURN_KEYS[e.code])) return
    pressed.add(e.code)
    if (!frame) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  const keyup = (e: KeyboardEvent) => {
    running = e.shiftKey
    pressed.delete(e.code)
  }

  let drag: { x: number; y: number } | null = null
  element.addEventListener('pointerdown', (e) => {
    if (!pose) return
    drag = { x: e.clientX, y: e.clientY }
    element.setPointerCapture(e.pointerId)
  })
  element.addEventListener('pointermove', (e) => {
    if (!pose || !drag) return
    pose.yaw += (e.clientX - drag.x) * 0.005
    pitch = clampPitch(pitch - (e.clientY - drag.y) * 0.004)
    drag = { x: e.clientX, y: e.clientY }
    look()
  })
  for (const type of ['pointerup', 'pointercancel'] as const) element.addEventListener(type, () => (drag = null))

  let onExit = () => {}
  function exit() {
    if (!pose) return
    pose = null
    drag = null
    release()
    cancelAnimationFrame(frame)
    frame = 0
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('keyup', keyup, true)
    window.removeEventListener('blur', release)
    onPose(null)
    onExit()
  }

  return {
    active: () => pose !== null,
    enter(done: () => void) {
      const s = store.get()
      onExit = done
      pose = walkStart(s.plan, walkObstacles(s.plan, s.catalog, s.items))
      pitch = -0.12
      window.addEventListener('keydown', keydown, true)
      window.addEventListener('keyup', keyup, true)
      window.addEventListener('blur', release)
      look()
    },
    exit,
  }
}
