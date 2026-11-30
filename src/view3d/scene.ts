// 3D 화면. 기본은 밝은 실내 렌더링이고, '격자'를 켜면 Blender처럼 어두운 배경·격자·축으로 본다.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { doorSwing, wallFrame } from '../../shared/geometry.ts'
import { violationsByItem } from '../../shared/rules.ts'
import type { CatalogItem, Plan } from '../../shared/types.ts'
import type { State, Store } from '../store.ts'
import { planBounds, shownOpeningSpaces } from '../view2d/draw.ts'
import { $ } from '../dom.ts'
import { buildWalls3d } from './model.ts'
import { createPopover } from './popover.ts'
import { createWalkMode, type WalkPose } from './walkmode.ts'
import { createRagdollBody } from './ragdollBody.ts'
import { ringBell } from '../bell.ts'
import { outfitOf, OUTFITS } from './outfits.ts'
import { createSnow } from './snow.ts'
import { FLOORS, readFinishes, TILES, WALLS, type Finishes } from './finishes.ts'
import { furnitureParts } from './furniture.ts'
import { partMesh, skyTexture, standard, tileTexture, wallMaterials, woodTexture } from './materials.ts'

const BG = 0x3a3a3a
const SELECT = 0xff9f1c
const BAD = 0xff2d2d

export function createView3d(host: HTMLElement, store: Store, onWalk: (pose: WalkPose | null) => void = () => {}) {
  host.innerHTML = `
    <div class="view-buttons">
      <button type="button" data-view="top">위</button>
      <button type="button" data-view="front">정면</button>
      <button type="button" data-view="persp">원근</button>
      <button type="button" data-view="focus" title="선택한 가구에 초점 (F)">초점 F</button>
      <button type="button" data-walk title="눈높이에서 걸어 다니며 보기">1인칭</button>
    </div>
    <div class="walk-hud" hidden>
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 걷기 · <kbd>←↑↓→</kbd>·드래그 둘러보기 · <kbd>Shift</kbd> 빠르게 걷기 · <kbd>E</kbd>·클릭 문 여닫기</span>
      <label><input type="checkbox" data-trip checked> 넘어지기</label>
      <label>옷 <select data-outfit aria-label="캐릭터 옷">${Object.entries(OUTFITS).map(([id, o]) => `<option value="${id}">${o.label}</option>`).join('')}</select></label>
      <button type="button" data-walk-exit>나가기 Esc</button>
    </div>
    <p class="trip-message" role="status" hidden></p>
    <button type="button" class="grid-toggle" aria-pressed="false" title="Blender식 어두운 배경·격자·축">격자</button>
    <button type="button" class="snow-toggle" aria-pressed="false" title="눈 내리는 겨울밤">❄ 눈 내리기</button>
    <button type="button" class="finish-toggle" aria-expanded="false" title="마루·벽지·타일 바꿔 보기">🎨 마감재</button>
    <div class="finish-box" hidden></div>
    <svg class="gizmo" viewBox="-50 -50 100 100"></svg>
    <div class="popover" hidden></div>`
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  host.prepend(renderer.domElement)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.NeutralToneMapping
  const scene = new THREE.Scene()
  const sky = skyTexture()
  scene.background = sky
  const camera = new THREE.PerspectiveCamera(38, 1, 5, 40000)
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cbb8, 2.1))
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.7)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 1.5
  sun.shadow.radius = 4
  const fill = new THREE.DirectionalLight(0xe4edff, 0.8)
  fill.position.set(-600, 500, -400)
  scene.add(sun, sun.target, fill)
  let finishes = readFinishes(localStorage.getItem('planner.finishes'))
  // 고른 마감재의 바닥 무늬. 바꾸면 이전 무늬는 버린다.
  const floorTextures = () => ({
    wood: woodTexture(FLOORS[finishes.floor].tones, FLOORS[finishes.floor].line),
    tile: tileTexture(TILES[finishes.tile].grout, TILES[finishes.tile].cells),
  })
  let floors = floorTextures()

  const controls = new OrbitControls(camera, renderer.domElement)
  // 왼쪽·휠 버튼 드래그는 회전, 오른쪽 드래그는 이동(Shift+드래그 이동은 OrbitControls 기본), 휠은 확대·축소.
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }

  let queued = false
  const draw = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      fadeWalls()
      renderer.render(scene, camera)
      drawGizmo()
    })
  }
  controls.addEventListener('change', draw)
  let fitted: string | null = null // 마지막으로 누른 시점. 마우스로 움직이면 지운다.
  controls.addEventListener('start', () => (fitted = null))

  const planGroup = new THREE.Group()
  const itemGroup = new THREE.Group()
  const helperGroup = new THREE.Group() // '격자'를 켰을 때만 보이는 격자와 축
  helperGroup.visible = false
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.ShadowMaterial({ opacity: 0.18 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -6
  ground.receiveShadow = true
  scene.add(planGroup, itemGroup, helperGroup, ground)
  /** 문 id → 3D 문짝과 열림·닫힘 각도 */
  let doors = new Map<string, { group: THREE.Group; open: number; closed: number }>()
  let wallMeshes: { meshes: THREE.Mesh[]; a: THREE.Vector2; n: THREE.Vector2 }[] = []
  let planCenter = new THREE.Vector3()
  let span = 1000

  const dispose = (group: THREE.Group) => {
    group.traverse((o) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose()
      const m = mesh.material
      if (m) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose())
    })
    group.clear()
  }

  const box = (w: number, h: number, d: number, color: THREE.ColorRepresentation, more: THREE.MeshStandardMaterialParameters = {}) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), standard(color, more))
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  const line = (points: THREE.Vector3[], color: number, opacity = 1) =>
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }),
    )

  // 도면의 (x, y)는 3D의 (x, z)이고, 위쪽이 3D의 y다.
  const buildPlan = (plan: Plan) => {
    dispose(planGroup)
    dispose(helperGroup)
    const b = planBounds(plan)
    planCenter = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2)
    span = Math.max(b.x1 - b.x0, b.y1 - b.y0)

    // 해는 비스듬히 위에서 비추고, 그림자 계산 범위는 도면 크기에 맞춘다.
    sun.position.set(planCenter.x + span * 0.35, span * 1.3, planCenter.z + span * 0.55)
    sun.target.position.copy(planCenter)
    const cam = sun.shadow.camera
    cam.left = cam.bottom = -span * 0.75
    cam.right = cam.top = span * 0.75
    cam.near = 10
    cam.far = span * 3.5
    cam.updateProjectionMatrix()

    const grid = new THREE.GridHelper(3000, 30, 0x666666, 0x4c4c4c)
    grid.position.set(planCenter.x, -5, planCenter.z)
    helperGroup.add(grid)
    helperGroup.add(line([new THREE.Vector3(-1500, -4.5, 0), new THREE.Vector3(2500, -4.5, 0)], 0xe5534b))
    helperGroup.add(line([new THREE.Vector3(0, -4.5, -1500), new THREE.Vector3(0, -4.5, 2500)], 0x6cb33f))

    // 집 바닥판
    const slab = box(b.x1 - b.x0 + 24, 5, b.y1 - b.y0 + 24, '#a89a86')
    slab.position.set(planCenter.x, -3, planCenter.z)
    planGroup.add(slab)
    for (const room of plan.rooms) {
      // 도형의 (x, -y)를 눕히면 3D의 (x, z)가 되고 윗면이 위를 본다.
      const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.y)))
      const wet = room.name.includes('욕실') || room.name.includes('발코니')
      const floor = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshStandardMaterial({ map: (wet ? floors.tile : floors.wood), roughness: wet ? 0.45 : 0.7 }),
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.y = 0.05
      floor.receiveShadow = true
      planGroup.add(floor)
    }
    wallMeshes = buildWalls3d(plan).map((w3, index) => {
      const wall = plan.walls[index]!
      const f = wallFrame(wall)
      const angle = -Math.atan2(f.u.y, f.u.x)
      /** 벽을 따라 from~to, 높이 bottom~top인 판을 놓는다. */
      const place = (mesh: THREE.Mesh, along: number, y: number) => {
        const at = f.at(along)
        mesh.position.set(at.x, y, at.y)
        mesh.rotation.y = angle
        mesh.userData.opacity = (mesh.material as THREE.Material).opacity ?? 1
        planGroup.add(mesh)
        return mesh
      }
      const meshes = w3.pieces.flatMap((p) => {
        const length = p.to - p.from
        const mid = (p.from + p.to) / 2
        if (p.kind === 'wall') {
          // 모서리가 비지 않게 벽 끝에 닿는 조각은 두께의 절반만큼 늘린다.
          const from = p.from < 0.01 ? -w3.thickness / 2 : p.from
          const to = p.to > w3.length - 0.01 ? w3.length + w3.thickness / 2 : p.to
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(to - from, p.top - p.bottom, w3.thickness), wallMaterials(WALLS[finishes.wall].color))
          mesh.castShadow = mesh.receiveShadow = true
          place(mesh, (from + to) / 2, (p.top + p.bottom) / 2)
          mesh.userData.opacity = 1
          return [mesh]
        }
        // 창과 미닫이문: 반투명 유리 + 흰 틀 + 가운데 살
        const height = p.top - p.bottom
        const y = (p.top + p.bottom) / 2
        const glass = box(length, height, 2, '#a9d4f5', { transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false })
        glass.castShadow = false
        const depth = Math.min(w3.thickness + 2, 14)
        const frame = (fw: number, fh: number, along: number, fy: number) => place(box(fw, fh, depth, '#fbfaf7'), along, fy)
        return [
          place(glass, mid, y),
          frame(length, 4, mid, p.top - 2),
          frame(length, 4, mid, p.bottom + 2),
          frame(4, height, p.from + 2, y),
          frame(4, height, p.to - 2, y),
          frame(3, height, mid, y),
        ]
      })
      return { meshes, a: new THREE.Vector2(wall.a.x, wall.a.y), n: new THREE.Vector2(f.n.x, f.n.y) }
    })
    doors = new Map()
    for (const o of plan.openings) {
      if (o.type !== 'door') continue
      const s = doorSwing(plan, o, 32)
      planGroup.add(line(s.arc.map((p) => new THREE.Vector3(p.x, 0.8, p.y)), 0x6b5844, 0.45))
      // 2D처럼 90도 열린 문짝과 손잡이
      const dx = s.openEnd.x - s.hinge.x
      const dy = s.openEnd.y - s.hinge.y
      const door = new THREE.Group()
      door.position.set(s.hinge.x, 0, s.hinge.y)
      door.rotation.y = -Math.atan2(dy, dx)
      doors.set(o.id, {
        group: door,
        open: -Math.atan2(dy, dx),
        closed: -Math.atan2(s.closedEnd.y - s.hinge.y, s.closedEnd.x - s.hinge.x),
      })
      door.userData.doorId = o.id
      const height = Math.min(206, plan.ceilingHeight - 4)
      const leaf = box(o.width - 3, height, 4, '#b98d63', { roughness: 0.6 })
      leaf.position.set(o.width / 2, height / 2 + 0.5, 0)
      door.add(leaf)
      for (const side of [-1, 1]) {
        const knob = box(11, 2.4, 2.4, '#d6d9de', { metalness: 0.6, roughness: 0.3 })
        knob.position.set(o.width - 14, 100, side * 4)
        door.add(knob)
      }
      planGroup.add(door)
    }
  }

  /** 카메라와 도면 중심 사이를 가로막는 벽은 반투명하게 한다. */
  const fadeWalls = () => {
    for (const w of wallMeshes) {
      const side = (x: number, z: number) => (x - w.a.x) * w.n.x + (z - w.a.y) * w.n.y
      const camSide = side(camera.position.x, camera.position.z)
      const centerSide = side(controls.target.x, controls.target.z)
      const horizontal = Math.hypot(camera.position.x - controls.target.x, camera.position.z - controls.target.z)
      const topView = horizontal < (camera.position.y - controls.target.y) * 0.25
      const blocking = !walk.active() && !topView && camSide * centerSide < 0
      for (const mesh of w.meshes) {
        const base = mesh.userData.opacity as number
        const opacity = blocking ? Math.min(base, 0.07) : base
        for (const material of [mesh.material].flat()) {
          // 투명 여부가 바뀌면 재질을 다시 컴파일해야 반영된다.
          if (material.transparent !== opacity < 1) material.needsUpdate = true
          material.opacity = opacity
          material.transparent = opacity < 1
          material.depthWrite = opacity >= 1
        }
      }
    }
  }

  const furniture = (c: CatalogItem, bad: boolean, selected: boolean) => {
    const group = new THREE.Group()
    group.add(...furnitureParts(c).map(partMesh))
    const h = Math.max(1, c.height)
    /** 가구를 감싸는 두꺼운 테두리(모서리 12개)와 바닥 표시. */
    const outline = (color: number, grow: number) => {
      const w = c.width + grow
      const d = c.depth + grow
      const top = h + grow / 2
      const material = new THREE.MeshBasicMaterial({ color })
      const edge = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material)
        mesh.position.set(x, y, z)
        group.add(mesh)
      }
      const t = color === BAD ? 4.5 : 2.6
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          edge(t, top, t, (a * w) / 2, top / 2, (b * d) / 2)
          edge(w + t, t, t, 0, a < 0 ? 0.8 : top, (b * d) / 2)
          edge(t, t, d + t, (a * w) / 2, b < 0 ? 0.8 : top, 0)
        }
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: color === BAD ? 0.45 : 0.25, depthWrite: false }),
      )
      mark.rotation.x = -Math.PI / 2
      mark.position.y = 0.6 + grow / 40
      group.add(mark)
    }
    if (bad) outline(BAD, 3)
    if (selected) outline(SELECT, bad ? 11 : 4)
    return group
  }

  const buildItems = (s: State) => {
    dispose(itemGroup)
    const broken = violationsByItem(s.violations)
    const catalog = new Map(s.catalog.map((c) => [c.id, c]))
    for (const item of s.items) {
      const c = catalog.get(item.catalogId)
      if (!c) continue
      const group = furniture(c, broken.has(item.id), s.selectedId === item.id)
      group.position.set(item.x, c.height <= 2 ? 0.2 : 0, item.y)
      group.rotation.y = (-item.rotation * Math.PI) / 180
      group.userData.id = item.id
      itemGroup.add(group)
    }
    // 문·서랍을 여는 공간을 바닥에 칠한다. 클릭 대상이 아니라서 userData.id를 두지 않는다.
    for (const { rect: r, bad } of shownOpeningSpaces(s)) {
      const area = new THREE.Mesh(
        new THREE.PlaneGeometry(r.x1 - r.x0, r.y1 - r.y0),
        new THREE.MeshBasicMaterial({ color: bad ? BAD : SELECT, transparent: true, opacity: 0.28, depthWrite: false }),
      )
      area.rotation.x = -Math.PI / 2
      area.position.set((r.x0 + r.x1) / 2, 2.4, (r.y0 + r.y1) / 2)
      itemGroup.add(area)
    }
  }

  // 문짝은 목표 각도까지 부드럽게 돌린다. 가까운 쪽(90도)으로 돈다.
  let swinging = 0
  const swingDoors = (closedIds: string[], instant = false) => {
    cancelAnimationFrame(swinging)
    const moves = [...doors].map(([id, d]) => {
      const from = d.group.rotation.y
      const goal = closedIds.includes(id) ? d.closed : d.open
      return { group: d.group, from, turn: Math.atan2(Math.sin(goal - from), Math.cos(goal - from)) }
    })
    const started = performance.now()
    const tick = () => {
      const t = instant ? 1 : Math.min(1, (performance.now() - started) / 350)
      for (const m of moves) m.group.rotation.y = m.from + m.turn * t * t * (3 - 2 * t)
      draw()
      if (t < 1) swinging = requestAnimationFrame(tick)
    }
    tick()
  }

  const lookFrom = (dir: THREE.Vector3, target: THREE.Vector3, distance: number) => {
    controls.target.copy(target)
    camera.position.copy(target).addScaledVector(dir.clone().normalize(), distance)
    controls.update()
    draw()
  }
  /** 화면 비율이 좁아도 가로 width, 세로 height(cm)가 다 보이는 카메라 거리. */
  const fitDistance = (width: number, height: number) => {
    const r = host.getBoundingClientRect()
    const aspect = r.width && r.height ? r.width / r.height : 1
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    return Math.max(height / 2 / tan, width / 2 / (tan * aspect)) * 1.12
  }
  /** dir 방향에서 볼 때 집 전체(바닥~벽 높이의 여덟 모서리)가 화면에 들어오게 맞춘다. */
  const lookAtPlan = (dir: THREE.Vector3) => {
    const b = planBounds(store.get().plan)
    const height = store.get().plan.ceilingHeight
    const target = planCenter.clone().setY(height / 2)
    const r = host.getBoundingClientRect()
    const aspect = r.width && r.height ? r.width / r.height : 1
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const back = dir.clone().normalize()
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize()
    const up = back.clone().cross(right)
    let distance = 0
    for (const x of [b.x0 - 12, b.x1 + 12])
      for (const y of [0, height])
        for (const z of [b.y0 - 12, b.y1 + 12]) {
          const corner = new THREE.Vector3(x, y, z).sub(target)
          const need = Math.max(Math.abs(corner.dot(right)) / (tanY * aspect), Math.abs(corner.dot(up)) / tanY)
          distance = Math.max(distance, need + corner.dot(back))
        }
    // 위쪽 버튼과 방향 기즈모에 가리지 않게 여백을 둔다.
    lookFrom(dir, target, distance * 1.03)
  }
  const views: Record<string, () => void> = {
    top: () => lookAtPlan(new THREE.Vector3(0, 1, 0.0001)),
    front: () => lookAtPlan(new THREE.Vector3(0, 0.12, 1)),
    persp: () => lookAtPlan(new THREE.Vector3(0.28, 1.05, 0.75)),
    right: () => lookAtPlan(new THREE.Vector3(1, 0.12, 0)),
    focus: () => {
      const s = store.get()
      const item = s.items.find((i) => i.id === s.selectedId)
      const c = item && s.catalog.find((x) => x.id === item.catalogId)
      if (!item || !c) return
      const dir = camera.position.clone().sub(controls.target)
      dir.y = Math.max(dir.y, dir.length() * 0.6) // 가구가 벽에 가리지 않게 조금 위에서 본다
      const size = Math.max(150, c.width, c.depth, c.height)
      lookFrom(dir, new THREE.Vector3(item.x, c.height / 2, item.y), fitDistance(size * 2.4, size * 2))
    },
  }
  const show = (name: string) => {
    fitted = name === 'focus' ? null : name
    views[name]!()
  }
  host.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
    b.addEventListener('click', () => show(b.dataset.view!)),
  )

  // ── 1인칭 둘러보기 ──
  const tripToggle = $<HTMLInputElement>('[data-trip]', host)
  const tripMessage = $('.trip-message', host)
  tripToggle.addEventListener('change', () => tripToggle.blur()) // 키 입력이 체크박스에 막히지 않게
  const ragdollBody = createRagdollBody()
  scene.add(ragdollBody.object)
  const outfitSelect = $<HTMLSelectElement>('[data-outfit]', host)
  outfitSelect.value = outfitOf(localStorage.getItem('planner.outfit')) // 고른 옷은 기억한다.
  ragdollBody.wear(outfitOf(outfitSelect.value))
  outfitSelect.addEventListener('change', () => {
    ragdollBody.wear(outfitOf(outfitSelect.value))
    localStorage.setItem('planner.outfit', outfitSelect.value)
    outfitSelect.blur() // 방향키가 선택 상자에 먹히지 않게
    draw()
  })
  const walk = createWalkMode({
    store, camera, element: renderer.domElement, draw, onPose: onWalk,
    canTrip: () => tripToggle.checked,
    onBody: ragdollBody.show,
    onFall: (message) => {
      tripMessage.hidden = !message
      tripMessage.textContent = message ?? ''
    },
  })
  const hud = $('.walk-hud', host)
  const enterWalk = () => {
    // 나갈 때 보던 시점으로 돌아오게 지금 카메라를 기억한다.
    const before = { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov, fitted }
    fitted = null
    controls.enabled = false
    camera.fov = 72
    camera.updateProjectionMatrix()
    host.classList.add('walking')
    hud.hidden = false
    ;(document.activeElement as HTMLElement | null)?.blur()
    walk.enter(() => {
      host.classList.remove('walking')
      hud.hidden = true
      camera.fov = before.fov
      camera.updateProjectionMatrix()
      camera.position.copy(before.position)
      controls.target.copy(before.target)
      controls.enabled = true
      fitted = before.fitted
      controls.update()
      if (fitted) views[fitted]!()
      draw()
    })
  }
  $('[data-walk]', host).addEventListener('click', enterWalk)
  $('[data-walk-exit]', host).addEventListener('click', () => walk.exit())

  // ── 마감재 ──
  const finishButton = $<HTMLButtonElement>('.finish-toggle', host)
  const finishBox = $('.finish-box', host)
  const FINISH_FIELDS = [['floor', '마루', FLOORS], ['wall', '벽지', WALLS], ['tile', '욕실·발코니 타일', TILES]] as const
  finishBox.innerHTML = FINISH_FIELDS.map(
    ([key, label, table]) =>
      `<label>${label}<select name="${key}">${Object.entries(table).map(([id, o]) => `<option value="${id}"${finishes[key] === id ? ' selected' : ''}>${o.label}</option>`).join('')}</select></label>`,
  ).join('')
  finishButton.addEventListener('click', () => {
    finishBox.hidden = !finishBox.hidden
    finishButton.setAttribute('aria-expanded', String(!finishBox.hidden))
    finishButton.blur()
  })
  finishBox.addEventListener('change', (e) => {
    const select = e.target as HTMLSelectElement
    finishes = { ...finishes, [select.name]: select.value } as Finishes
    localStorage.setItem('planner.finishes', JSON.stringify(finishes))
    floors.wood.dispose()
    floors.tile.dispose()
    floors = floorTextures()
    // 도면 부분만 다시 만든다. 보던 시점과 닫아 둔 문은 그대로 둔다.
    buildPlan(store.get().plan)
    swingDoors(store.get().closedDoors, true)
  })

  const gridButton = $<HTMLButtonElement>('.grid-toggle', host)
  const snowButton = $<HTMLButtonElement>('.snow-toggle', host)
  const snow = createSnow(draw)
  scene.add(snow.object)
  let snowing = false
  const NIGHT = new THREE.Color(0x1d2a44)
  // 배경: 격자 화면 > 눈 내리는 겨울밤 > 평소의 밝은 하늘
  const paintBackground = () => {
    scene.background = helperGroup.visible ? new THREE.Color(BG) : snowing ? NIGHT : sky
    draw()
  }
  snowButton.addEventListener('click', () => {
    snowing = !snowing
    snowButton.setAttribute('aria-pressed', String(snowing))
    snowButton.blur()
    snow.center(planCenter.x, planCenter.z)
    snow.set(snowing)
    paintBackground()
  })
  gridButton.addEventListener('click', () => {
    const on = !helperGroup.visible
    helperGroup.visible = on
    ground.visible = !on
    gridButton.setAttribute('aria-pressed', String(on))
    paintBackground()
    draw()
  })

  // 방향 기즈모: 카메라 방향에 맞춰 축을 그리고, 누르면 그 축에서 본다. Z가 위쪽이다.
  const gizmo = $<SVGSVGElement>('.gizmo', host)
  const AXES = [
    { label: 'X', dir: new THREE.Vector3(1, 0, 0), color: '#e5534b', view: 'right' },
    { label: 'Y', dir: new THREE.Vector3(0, 0, 1), color: '#6cb33f', view: 'front' },
    { label: 'Z', dir: new THREE.Vector3(0, 1, 0), color: '#4c8dff', view: 'top' },
  ]
  const drawGizmo = () => {
    const inverse = camera.quaternion.clone().invert()
    gizmo.innerHTML = AXES.map((a) => ({ ...a, v: a.dir.clone().applyQuaternion(inverse) }))
      .sort((a, b) => a.v.z - b.v.z)
      .map(
        (a) =>
          `<g data-view="${a.view}"><line x1="0" y1="0" x2="${a.v.x * 34}" y2="${-a.v.y * 34}" stroke="${a.color}" stroke-width="3"/><circle cx="${a.v.x * 34}" cy="${-a.v.y * 34}" r="11" fill="${a.color}"/><text x="${a.v.x * 34}" y="${-a.v.y * 34}">${a.label}</text></g>`,
      )
      .join('')
  }
  // 누르는 사이에 기즈모를 다시 그려도 놓치지 않게 pointerdown에서 처리한다.
  gizmo.addEventListener('pointerdown', (e) => {
    const view = (e.target as Element).closest<SVGGElement>('[data-view]')?.dataset.view
    if (view) show(view)
  })

  // 움직이지 않고 누른 것만 선택으로 본다.
  let down: { x: number; y: number } | null = null
  renderer.domElement.addEventListener('pointerdown', (e) => {
    down = e.button === 0 && !e.shiftKey ? { x: e.clientX, y: e.clientY } : null
  })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
    const r = renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1),
      camera,
    )
    const targets = [...itemGroup.children, ...[...doors.values()].map((d) => d.group)]
    let hit: THREE.Object3D | null = ray.intersectObjects(targets, true)[0]?.object ?? null
    while (hit && !hit.userData.id && !hit.userData.doorId) hit = hit.parent
    if (hit?.userData.doorId) return store.toggleDoor(hit.userData.doorId as string)
    const clicked = (hit?.userData.id as string) ?? null
    store.select(clicked)
    const placed = store.get().items.find((i) => i.id === clicked)
    if (store.get().catalog.find((c) => c.id === placed?.catalogId)?.category === 'bell') ringBell()
  })

  let drawn: Plan | undefined
  let drawnDoors: string[] | undefined
  new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect()
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    if (fitted && drawn) views[fitted]!()
    draw()
  }).observe(host)

  const renderPopover = createPopover($('.popover', host), store)
  store.subscribe((s) => {
    if (s.plan !== drawn) {
      walk.exit() // 도면이 바뀌면 둘러보기를 끝낸다.
      drawn = s.plan
      buildPlan(s.plan)
      show('persp')
    }
    buildItems(s)
    if (s.closedDoors !== drawnDoors) {
      drawnDoors = s.closedDoors
      swingDoors(s.closedDoors)
    }
    renderPopover(s)
    draw()
  })

  return { focus: () => show('focus') }
}
