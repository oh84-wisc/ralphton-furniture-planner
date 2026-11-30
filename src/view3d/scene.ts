// 3D 화면. Blender처럼 어두운 배경, 격자, 축, 방향 기즈모를 두고 마우스로 돌려 본다.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { doorSwing, wallFrame } from '../../shared/geometry.ts'
import { violationsByItem } from '../../shared/rules.ts'
import type { CatalogItem, Plan } from '../../shared/types.ts'
import type { State, Store } from '../store.ts'
import { planBounds } from '../view2d/draw.ts'
import { $ } from '../dom.ts'
import { buildWalls3d } from './model.ts'
import { createPopover } from './popover.ts'

const BG = 0x3a3a3a
const SELECT = 0xff9f1c
const BAD = 0xff2d2d

export function createView3d(host: HTMLElement, store: Store) {
  host.innerHTML = `
    <div class="view-buttons">
      <button type="button" data-view="top">위</button>
      <button type="button" data-view="front">정면</button>
      <button type="button" data-view="persp">원근</button>
      <button type="button" data-view="focus" title="선택한 가구에 초점 (F)">초점 F</button>
    </div>
    <svg class="gizmo" viewBox="-50 -50 100 100"></svg>
    <div class="popover" hidden></div>`
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  host.prepend(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BG)
  const camera = new THREE.PerspectiveCamera(45, 1, 5, 40000)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2))
  const sun = new THREE.DirectionalLight(0xffffff, 1.2)
  sun.position.set(500, 1200, 700)
  scene.add(sun)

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

  const planGroup = new THREE.Group()
  const itemGroup = new THREE.Group()
  scene.add(planGroup, itemGroup)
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

  const box = (w: number, h: number, d: number, color: THREE.ColorRepresentation, opacity = 1) =>
    new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }),
    )
  const line = (points: THREE.Vector3[], color: number) =>
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color }))

  // 도면의 (x, y)는 3D의 (x, z)이고, 위쪽이 3D의 y다.
  const buildPlan = (plan: Plan) => {
    dispose(planGroup)
    const b = planBounds(plan)
    planCenter = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2)
    span = Math.max(b.x1 - b.x0, b.y1 - b.y0)
    const grid = new THREE.GridHelper(3000, 30, 0x666666, 0x4c4c4c)
    grid.position.set(planCenter.x, -1.5, planCenter.z)
    planGroup.add(grid)
    planGroup.add(line([new THREE.Vector3(-1500, -1, 0), new THREE.Vector3(2500, -1, 0)], 0xe5534b))
    planGroup.add(line([new THREE.Vector3(0, -1, -1500), new THREE.Vector3(0, -1, 2500)], 0x6cb33f))
    for (const room of plan.rooms) {
      const shape = new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, p.y)))
      const floor = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshLambertMaterial({
          color: room.name.includes('욕실') || room.name.includes('발코니') ? 0xc9d6de : 0xd9cfbd,
          side: THREE.DoubleSide,
        }),
      )
      floor.rotation.x = Math.PI / 2
      planGroup.add(floor)
    }
    wallMeshes = buildWalls3d(plan).map((w3, index) => {
      const wall = plan.walls[index]!
      const f = wallFrame(wall)
      const meshes = w3.pieces.map((p) => {
        // 모서리가 비지 않게 벽 끝에 닿는 조각은 두께의 절반만큼 늘린다.
        const from = p.kind === 'wall' && p.from < 0.01 ? -w3.thickness / 2 : p.from
        const to = p.kind === 'wall' && p.to > w3.length - 0.01 ? w3.length + w3.thickness / 2 : p.to
        const thickness = p.kind === 'wall' ? w3.thickness : 3
        const color = p.kind === 'wall' ? 0xe8e6e1 : p.kind === 'glass' ? 0x6fb7ff : 0xa8d4c8
        const mesh = box(to - from, p.top - p.bottom, thickness, color, p.kind === 'wall' ? 1 : 0.35)
        const mid = f.at((from + to) / 2)
        mesh.position.set(mid.x, (p.top + p.bottom) / 2, mid.y)
        mesh.rotation.y = -Math.atan2(f.u.y, f.u.x)
        mesh.userData.opacity = p.kind === 'wall' ? 1 : 0.35
        planGroup.add(mesh)
        return mesh
      })
      return { meshes, a: new THREE.Vector2(wall.a.x, wall.a.y), n: new THREE.Vector2(f.n.x, f.n.y) }
    })
    for (const o of plan.openings) {
      if (o.type !== 'door') continue
      const s = doorSwing(plan, o, 32)
      planGroup.add(line([s.hinge, ...s.arc, s.hinge].map((p) => new THREE.Vector3(p.x, 1, p.y)), 0x555555))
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
      const blocking = !topView && camSide * centerSide < 0
      for (const mesh of w.meshes) {
        const material = mesh.material as THREE.MeshLambertMaterial
        const opacity = blocking ? 0.15 : (mesh.userData.opacity as number)
        material.opacity = opacity
        material.transparent = opacity < 1
        material.depthWrite = opacity >= 1
      }
    }
  }

  const furniture = (c: CatalogItem, bad: boolean, selected: boolean) => {
    const group = new THREE.Group()
    const h = Math.max(1.5, c.height)
    const body = box(c.width, h, c.depth, c.color)
    body.position.y = h / 2
    // 정면(회전 0에서 +z) 표시 띠
    const front = box(c.width * 0.7, Math.max(1, h * 0.08), 2, 0x222222)
    front.position.set(0, h > 5 ? h * 0.8 : h, c.depth / 2 + 1.2)
    group.add(body, front)
    // 외곽선은 조금 큰 상자의 뒷면만 칠해서 두껍게 보이게 한다.
    const outline = (color: number, grow: number) => {
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(c.width + grow, h + grow, c.depth + grow),
        new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }),
      )
      hull.position.y = h / 2
      group.add(hull)
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), new THREE.LineBasicMaterial({ color }))
      edges.position.y = h / 2
      group.add(edges)
    }
    if (bad) outline(BAD, 5)
    if (selected) outline(SELECT, bad ? 10 : 5)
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
  const planSize = () => {
    const b = planBounds(store.get().plan)
    return { w: b.x1 - b.x0, h: b.y1 - b.y0 }
  }
  const views: Record<string, () => void> = {
    top: () => lookFrom(new THREE.Vector3(0, 1, 0.0001), planCenter, fitDistance(planSize().w + 40, planSize().h + 40)),
    front: () => lookFrom(new THREE.Vector3(0, 0.12, 1), planCenter.clone().setY(100), fitDistance(planSize().w, 400) + planSize().h / 2),
    persp: () => lookFrom(new THREE.Vector3(0.35, 0.95, 0.8), planCenter, fitDistance(span * 1.05, span * 0.8) + 150),
    right: () => lookFrom(new THREE.Vector3(1, 0.12, 0), planCenter.clone().setY(100), fitDistance(planSize().h, 400) + planSize().w / 2),
    focus: () => {
      const s = store.get()
      const item = s.items.find((i) => i.id === s.selectedId)
      const c = item && s.catalog.find((x) => x.id === item.catalogId)
      if (!item || !c) return
      const dir = camera.position.clone().sub(controls.target)
      lookFrom(dir, new THREE.Vector3(item.x, c.height / 2, item.y), Math.max(c.width, c.depth, c.height) * 2.6)
    },
  }
  host.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
    b.addEventListener('click', () => views[b.dataset.view!]!()),
  )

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
    if (view) views[view]!()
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
    let hit: THREE.Object3D | null = ray.intersectObjects(itemGroup.children, true)[0]?.object ?? null
    while (hit && !hit.userData.id) hit = hit.parent
    store.select((hit?.userData.id as string) ?? null)
  })

  new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect()
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    draw()
  }).observe(host)

  const renderPopover = createPopover($('.popover', host), store)
  let drawn: Plan | undefined
  store.subscribe((s) => {
    if (s.plan !== drawn) {
      drawn = s.plan
      buildPlan(s.plan)
      views.persp!()
    }
    buildItems(s)
    renderPopover(s)
    draw()
  })

  return { focus: () => views.focus!() }
}
