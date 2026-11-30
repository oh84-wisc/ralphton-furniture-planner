// 1인칭 둘러보기 조작: WASD로 걷고, 방향키나 드래그로 둘러본다. 이동 계산은 walk.ts에 있다.
import * as THREE from 'three'
import type { Store } from '../store.ts'
import {
  clampPitch, FALL_SECONDS, fallPose, MOVE_KEYS, trippedOn, TURN_KEYS, turnView, walkObstacles, walkStart, walkStep,
} from './walk.ts'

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
  /** 넘어지기를 켰는지 */
  canTrip: () => boolean
  /** 넘어지면 문구를, 일어나면 null을 알려 준다. */
  onFall: (message: string | null) => void
}

export function createWalkMode({ store, camera, element, draw, onPose, canTrip, onFall }: Deps) {
  let pose: WalkPose | null = null
  let pitch = 0
  const pressed = new Set<string>()
  let running = false
  let frame = 0
  let last = 0
  let fallenAt = 0 // 넘어진 시각. 0이면 서 있다.
  let steadyUntil = 0 // 일어난 직후에는 잠깐 다시 넘어지지 않는다.

  const look = () => {
    if (!pose) return
    const fall = fallPose(fallenAt ? (performance.now() - fallenAt) / 1000 : 0)
    // 넘어지면 눈높이가 낮아지고, 바닥을 보며 옆으로 기운다.
    const tilt = pitch + (-0.55 - pitch) * fall.drop
    camera.position.set(pose.x, fall.height, pose.y)
    const flat = Math.cos(tilt)
    camera.lookAt(pose.x + Math.cos(pose.yaw) * flat, fall.height + Math.sin(tilt), pose.y + Math.sin(pose.yaw) * flat)
    camera.rotateZ(0.45 * fall.drop)
    onPose({ ...pose })
    draw()
  }

  // 키를 누르고 있는 동안만 화면 갱신 주기에 맞춰 걷고 돌아본다.
  const tick = (now: number) => {
    frame = 0
    if (!pose) return
    if (fallenAt) {
      // 넘어진 동안에는 키를 받지 않고, 다 일어날 때까지 화면만 갱신한다.
      const done = (performance.now() - fallenAt) / 1000 >= FALL_SECONDS
      if (done) {
        fallenAt = 0
        steadyUntil = performance.now() + 900
        onFall(null)
      }
      last = now
      look()
      if (!done || pressed.size) frame = requestAnimationFrame(tick)
      return
    }
    if (pressed.size === 0) return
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
      const from = { x: pose.x, y: pose.y }
      pose = { ...pose, ...walkStep(s.plan, walkObstacles(s.plan, s.catalog, s.items), pose, move) }
      const caught = canTrip() && performance.now() > steadyUntil ? trippedOn(s.catalog, s.items, from, pose, move) : null
      if (caught) {
        fallenAt = performance.now()
        onFall(`아이쿠! '${caught.name}'에 발이 걸렸어요`)
      }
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
    fallenAt = 0
    onFall(null)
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
