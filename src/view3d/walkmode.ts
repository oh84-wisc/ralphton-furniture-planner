// 1인칭 둘러보기 조작: WASD로 걷고, 방향키나 드래그로 둘러본다. 이동 계산은 walk.ts에 있다.
import * as THREE from 'three'
import { closedDoorPolygons, nearestDoor } from '../../shared/doors.ts'
import type { Store } from '../store.ts'
import {
  clampPitch, EYE_HEIGHT, fallSolids, GETUP_SECONDS, MOVE_KEYS, RAGDOLL_SECONDS, trippedOn, TURN_KEYS, turnView,
  walkObstacles, walkStart, walkStep,
} from './walk.ts'
import { chaseCamera, createRagdoll, STEP, stepRagdoll, type Ragdoll, type Solid } from './ragdoll.ts'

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
  /** 넘어지는 동안의 몸. 서 있으면 null. */
  onBody: (body: Ragdoll | null) => void
}

export function createWalkMode({ store, camera, element, draw, onPose, canTrip, onFall, onBody }: Deps) {
  let pose: WalkPose | null = null
  let pitch = 0
  const pressed = new Set<string>()
  let running = false
  let frame = 0
  let last = 0
  // 넘어진 상태. null이면 서 있다. time은 넘어진 뒤 흐른 시간, simulated는 물리를 계산한 시간이다.
  let fall: { body: Ragdoll; solids: Solid[]; camera: THREE.Vector3; startedAt: number; time: number; simulated: number; pitch: number } | null = null
  let steadyUntil = 0 // 일어난 직후에는 잠깐 다시 넘어지지 않는다.

  const look = () => {
    if (!pose) return
    const standing = new THREE.Vector3(pose.x, EYE_HEIGHT, pose.y)
    const flat = Math.cos(pitch)
    const ahead = new THREE.Vector3(Math.cos(pose.yaw) * flat, Math.sin(pitch), Math.sin(pose.yaw) * flat)
    camera.position.copy(standing)
    camera.up.set(0, 1, 0)
    camera.lookAt(standing.clone().add(ahead))
    if (fall) {
      const upright = camera.quaternion.clone()
      // 카메라는 자리를 고정한 채 구르는 몸을 따라 본다.
      const { chest, hip } = fall.body.at
      camera.position.copy(fall.camera)
      camera.lookAt((chest.x + hip.x) / 2, (chest.y + hip.y) / 2, (chest.z + hip.z) / 2)
      // 걸린 순간에는 눈에서 부드럽게 빠져나오고, 일어날 때는 1인칭으로 돌아온다.
      const out = Math.min(1, fall.time / 0.35)
      const start = out * out * (3 - 2 * out)
      const rise = Math.max(0, Math.min(1, (fall.time - RAGDOLL_SECONDS) / GETUP_SECONDS))
      const back = Math.max(1 - start, rise * rise * (3 - 2 * rise))
      camera.position.lerp(standing, back)
      camera.quaternion.slerp(upright, back)
      onBody(back > 0.6 ? null : fall.body) // 카메라가 몸속에 있을 때는 숨긴다.
    }
    // lookAt에만 기울인 위쪽 방향을 쓰고, 궤도 조작이 쓰는 값은 되돌려 둔다.
    camera.up.set(0, 1, 0)
    onPose({ ...pose })
    draw()
  }

  // 키를 누르고 있는 동안만 화면 갱신 주기에 맞춰 걷고 돌아본다.
  const tick = (now: number) => {
    frame = 0
    if (!pose) return
    if (fall) {
      // 넘어진 동안에는 키를 받지 않는다. 화면 속도와 상관없이 같은 간격으로 물리를 계산한다.
      last = now
      fall.time = Math.max(0, (performance.now() - fall.startedAt) / 1000)
      // 화면 갱신이 느려도 실제 시간대로 진행한다. 한 번에 몰아서 계산하는 양은 제한한다.
      for (let i = 0; i < 60 && fall.simulated < Math.min(fall.time, RAGDOLL_SECONDS); i++) {
        stepRagdoll(fall.body, fall.solids)
        fall.simulated += STEP
      }
      const done = fall.time >= RAGDOLL_SECONDS + GETUP_SECONDS
      if (done) {
        pitch = fall.pitch
        fall = null
        steadyUntil = performance.now() + 900
        onBody(null)
        onFall(null)
      }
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
      const obstacles = [...walkObstacles(s.plan, s.catalog, s.items), ...closedDoorPolygons(s.plan, s.closedDoors)]
      pose = { ...pose, ...walkStep(s.plan, obstacles, pose, move) }
      const caught = canTrip() && performance.now() > steadyUntil ? trippedOn(s.catalog, s.items, from, pose, move) : null
      if (caught) {
        const speed = running ? RUN_SPEED : WALK_SPEED
        const heading = Math.atan2(move.y, move.x)
        const solids = fallSolids(s.plan, s.catalog, s.items)
        const seat = chaseCamera(pose.x, pose.y, heading, solids.filter((o) => o.height > 150))
        fall = {
          body: createRagdoll(pose.x, pose.y, pose.yaw, speed, Math.random() * 2 - 1, heading),
          solids,
          camera: new THREE.Vector3(seat.x, seat.y, seat.z),
          startedAt: performance.now(),
          time: 0,
          simulated: 0,
          pitch,
        }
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
    if (e.code === 'KeyE' && !e.repeat && pose && !fall) {
      const door = nearestDoor(store.get().plan, pose)
      if (door) store.toggleDoor(door)
      return
    }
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
    fall = null
    onBody(null)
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
