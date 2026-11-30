// 넘어질 때 화면에 보이는 내 몸. 래그돌 관절을 따라 부위(캡슐)를 놓는다.
import * as THREE from 'three'
import { BONES, type Joint, type Ragdoll } from './ragdoll.ts'
import { standard } from './materials.ts'

const SHIRT = '#3f6fb5'
const JEANS = '#37445c'
const SKIN = '#e2b393'
const SHOE = '#26282d'

export function createRagdollBody() {
  const group = new THREE.Group()
  group.visible = false
  const color = (a: Joint, b: Joint) =>
    b.startsWith('hand') ? SKIN : b.startsWith('knee') || b.startsWith('foot') ? JEANS : SHIRT
  const add = (mesh: THREE.Mesh) => {
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  const bones = BONES.map(([a, b, radius]) => ({
    a, b, radius,
    mesh: add(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.85, 1, 12), standard(color(a, b)))),
    cap: add(new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), standard(color(a, b)))),
  }))
  const ends = (['handL', 'handR', 'footL', 'footR'] as Joint[]).map((joint) => ({
    joint,
    mesh: add(new THREE.Mesh(new THREE.SphereGeometry(joint.startsWith('hand') ? 5.5 : 7.5, 14, 10), standard(joint.startsWith('hand') ? SKIN : SHOE))),
  }))
  const head = new THREE.Group()
  const face = new THREE.Mesh(new THREE.SphereGeometry(12.5, 20, 16), standard(SKIN))
  const hair = new THREE.Mesh(new THREE.SphereGeometry(13.4, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.46), standard('#3a2b22'))
  for (const part of [face, hair]) {
    part.castShadow = true
    head.add(part)
  }
  group.add(head)
  const up = new THREE.Vector3(0, 1, 0)
  const from = new THREE.Vector3()
  const to = new THREE.Vector3()

  return {
    object: group,
    show(body: Ragdoll | null) {
      group.visible = body !== null
      if (!body) return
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
      // 머리는 목(가슴→머리) 방향대로 기운다.
      const { head: h, chest: c } = body.at
      head.position.set(h.x, h.y, h.z)
      head.quaternion.setFromUnitVectors(up, to.set(h.x - c.x, h.y - c.y, h.z - c.z).normalize())
      for (const end of ends) {
        const p = body.at[end.joint]
        end.mesh.position.set(p.x, p.y, p.z)
      }
    },
  }
}
