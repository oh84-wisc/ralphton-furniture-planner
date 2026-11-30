// 넘어질 때 화면에 보이는 내 몸. 래그돌 관절을 따라 부위(캡슐)를 놓고, 고른 옷을 입힌다.
import * as THREE from 'three'
import { BONES, type Joint, type Ragdoll } from './ragdoll.ts'
import { OUTFITS, type Outfit, type OutfitId } from './outfits.ts'
import { standard } from './materials.ts'

const SKIN = '#e2b393'

export function createRagdollBody() {
  const group = new THREE.Group()
  group.visible = false
  const ball = (radius: number, color: string, width = 14, height = 12) =>
    new THREE.Mesh(new THREE.SphereGeometry(radius, width, height), standard(color))
  const cylinder = (top: number, bottom: number, height: number, color: string) =>
    new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 18), standard(color))
  const up = new THREE.Vector3(0, 1, 0)
  const from = new THREE.Vector3()
  const to = new THREE.Vector3()
  let update = (_body: Ragdoll) => {}
  let last: Ragdoll | null = null

  /** 옷을 바꾸면 몸을 새로 만든다. */
  const dress = (outfit: Outfit) => {
    group.traverse((o) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose()
      ;(mesh.material as THREE.Material | undefined)?.dispose()
    })
    group.clear()
    const add = <T extends THREE.Object3D>(o: T) => {
      o.traverse((x) => (x.castShadow = true))
      group.add(o)
      return o
    }
    const color = (a: Joint, b: Joint) =>
      b.startsWith('hand') ? (a.startsWith('elbow') ? outfit.shirt : SKIN) : b.startsWith('knee') || b.startsWith('foot') ? outfit.pants : outfit.shirt
    const bones = BONES.map(([a, b, radius]) => ({
      a, b,
      mesh: add(cylinder(radius, radius * 0.85, 1, color(a, b))),
      cap: add(ball(radius, color(a, b))),
    }))
    const ends = (['handL', 'handR', 'footL', 'footR'] as Joint[]).map((joint) => ({
      joint,
      mesh: add(ball(joint.startsWith('hand') ? 5.5 : 7.5, joint.startsWith('hand') ? SKIN : outfit.shoe)),
      // 소매 끝 털 장식
      cuff: outfit.trim && joint.startsWith('hand') ? add(ball(6.2, outfit.trim)) : null,
    }))

    const torso = add(new THREE.Group())
    if (outfit.belt) {
      torso.add(cylinder(14.2, 14.2, 6, outfit.belt))
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(8, 7, 3), standard('#e8b923', { metalness: 0.5, roughness: 0.35 }))
      buckle.position.z = 14
      torso.add(buckle)
    }

    const head = add(new THREE.Group())
    head.add(ball(12.5, SKIN, 20, 16))
    for (const x of [-4.2, 4.2]) {
      const eye = ball(1.6, '#202124', 8, 8)
      eye.position.set(x, 2, 11.6)
      head.add(eye)
    }
    const hair = new THREE.Mesh(new THREE.SphereGeometry(13.4, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.36), standard(outfit.beard ? '#f4f4f4' : '#3a2b22'))
    head.add(hair)
    if (outfit.beard) {
      const beard = ball(8.6, '#ffffff')
      beard.scale.set(1.15, 1, 0.7)
      beard.position.set(0, -8, 8.5)
      head.add(beard)
    }
    if (outfit.hat) {
      const brim = new THREE.Mesh(new THREE.TorusGeometry(11.4, 2.8, 10, 24), standard('#ffffff'))
      brim.rotation.x = Math.PI / 2
      brim.position.y = 7.5
      const cone = new THREE.Mesh(new THREE.ConeGeometry(11.2, 24, 20), standard(outfit.hat))
      cone.position.set(0, 19, -2)
      cone.rotation.x = -0.28
      const pompom = ball(4.4, outfit.trim ?? '#ffffff')
      pompom.position.set(0, 30, -6)
      head.add(brim, cone, pompom)
    }
    if (outfit === OUTFITS.rudolph) {
      const nose = ball(3.6, '#e53935')
      nose.position.set(0, -1.5, 12.8)
      head.add(nose)
      for (const side of [-1, 1]) {
        const stem = cylinder(1.4, 1.8, 20, '#5d4037')
        stem.position.set(side * 8, 19, 0)
        stem.rotation.z = -side * 0.4
        const branch = cylinder(1.1, 1.3, 10, '#5d4037')
        branch.position.set(side * 14, 22, 0)
        branch.rotation.z = -side * 1.2
        head.add(stem, branch)
      }
    }
    head.traverse((x) => (x.castShadow = true))

    const basis = new THREE.Matrix4()
    /** 위쪽(axis)과 넘어지기 전의 오른쪽으로 부위가 향할 방향을 정한다. +z가 얼굴 쪽이다. */
    const orient = (o: THREE.Object3D, axis: THREE.Vector3, right: THREE.Vector3) => {
      const y = axis.clone().normalize()
      const x = right.clone().addScaledVector(y, -right.dot(y)).normalize()
      const z = y.clone().cross(x) // 앞 = 위 × 오른쪽
      // 회전 행렬은 오른손 좌표계여야 해서 가로축은 위 × 앞으로 다시 만든다.
      o.quaternion.setFromRotationMatrix(basis.makeBasis(y.clone().cross(z), y, z))
    }

    update = (body) => {
      for (const bone of bones) {
        const p = body.at[bone.a]
        const q = body.at[bone.b]
        from.set(p.x, p.y, p.z)
        to.set(q.x, q.y, q.z)
        const direction = to.clone().sub(from)
        bone.mesh.position.copy(from).addScaledVector(direction, 0.5)
        bone.mesh.scale.set(1, direction.length(), 1)
        bone.mesh.quaternion.setFromUnitVectors(up, direction.normalize())
        bone.cap.position.copy(to)
      }
      const right = new THREE.Vector3(body.right.x, body.right.y, body.right.z)
      const { head: h, chest: c, hip } = body.at
      head.position.set(h.x, h.y, h.z)
      orient(head, new THREE.Vector3(h.x - c.x, h.y - c.y, h.z - c.z), right)
      torso.position.set(hip.x + (c.x - hip.x) * 0.18, hip.y + (c.y - hip.y) * 0.18, hip.z + (c.z - hip.z) * 0.18)
      orient(torso, new THREE.Vector3(c.x - hip.x, c.y - hip.y, c.z - hip.z), right)
      for (const end of ends) {
        const p = body.at[end.joint]
        end.mesh.position.set(p.x, p.y, p.z)
        const elbow = body.at[end.joint === 'handL' ? 'elbowL' : 'elbowR']
        end.cuff?.position.set(p.x + (elbow.x - p.x) * 0.22, p.y + (elbow.y - p.y) * 0.22, p.z + (elbow.z - p.z) * 0.22)
      }
    }
    if (last) update(last)
  }
  dress(OUTFITS.casual)

  return {
    object: group,
    wear: (id: OutfitId) => dress(OUTFITS[id]),
    show(body: Ragdoll | null) {
      group.visible = body !== null
      last = body
      if (body) update(body)
    },
  }
}
