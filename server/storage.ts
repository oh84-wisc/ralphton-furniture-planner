// 도면·배치·가구를 JSON 파일로 저장한다. data/plans/example은 정답 파일이라 쓰지 않는다.
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validatePlan } from '../shared/plan.ts'
import type { CatalogItem, Layout, Plan } from '../shared/types.ts'

const ID = /^[a-z0-9-]{1,60}$/

export class BadRequest extends Error {}

export function createStorage(root: string) {
  const plansDir = join(root, 'data/plans')
  const userDir = join(root, 'data/user')
  const layoutDir = join(root, 'data/layouts')
  const safe = (id: string) => {
    if (!ID.test(id)) throw new BadRequest('잘못된 id예요')
    return id
  }
  const readJson = async <T>(path: string, fallback?: T): Promise<T> => {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as T
    } catch (error) {
      if (fallback !== undefined && (error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
      throw error
    }
  }
  // 임시 파일에 쓴 뒤 이름을 바꿔서, 쓰다 끊겨도 파일이 깨지지 않게 한다.
  const writeJson = async (dir: string, name: string, value: unknown) => {
    await mkdir(dir, { recursive: true })
    const temp = join(dir, `.${name}.${process.pid}.tmp`)
    await writeFile(temp, JSON.stringify(value, null, 2))
    await rename(temp, join(dir, name))
  }

  const getPlan = async (id: string) => readJson<Plan>(join(plansDir, safe(id), 'plan.json'))
  const getImage = async (id: string) => {
    const dir = join(plansDir, safe(id))
    const name = (await readdir(dir)).find((f) => /^floorplan\.(png|jpg|webp)$/.test(f))
    if (!name) throw new BadRequest('원본 이미지가 없어요')
    return { data: await readFile(join(dir, name)), ext: name.split('.')[1]! }
  }

  return {
    getPlan,
    getImage,
    async listPlans() {
      const dirs = await readdir(plansDir, { withFileTypes: true })
      const list = await Promise.all(
        dirs.filter((d) => d.isDirectory() && ID.test(d.name)).map(async (d) => {
          try {
            return { id: d.name, name: (await getPlan(d.name)).name }
          } catch {
            return null
          }
        }),
      )
      return list.filter((p) => p !== null).sort((a, b) => (a.id === 'example' ? -1 : b.id === 'example' ? 1 : a.id.localeCompare(b.id)))
    },
    /** 형식을 검사하고 항상 새 도면으로 저장한다. 기존 도면과 배치는 건드리지 않는다. */
    async createPlan(plan: unknown, image?: { data: Buffer; ext: string }) {
      const errors = validatePlan(plan)
      if (errors.length) throw new BadRequest(errors.join(', '))
      const id = `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const dir = join(plansDir, id)
      await mkdir(dir, { recursive: true })
      if (image) await writeFile(join(dir, `floorplan.${image.ext}`), image.data)
      await writeJson(dir, 'plan.json', plan)
      return id
    },
    getLayout: (id: string) => readJson<Layout>(join(layoutDir, `${safe(id)}.json`), { plan: id, items: [] }),
    async saveLayout(id: string, layout: Layout) {
      const ok =
        layout?.plan === id && Array.isArray(layout.items) &&
        layout.items.every(
          (i) => typeof i.id === 'string' && typeof i.catalogId === 'string' &&
            Number.isFinite(i.x) && Number.isFinite(i.y) && [0, 90, 180, 270].includes(i.rotation),
        )
      if (!ok) throw new BadRequest('배치 형식이 잘못됐어요')
      await writeJson(layoutDir, `${safe(id)}.json`, layout)
    },
    async getCatalog() {
      const base = await readJson<CatalogItem[]>(join(root, 'data/catalog.json'))
      return [...base, ...(await readJson<CatalogItem[]>(join(userDir, 'catalog.json'), []))]
    },
    async addCatalogItem(item: CatalogItem) {
      const sizes = [item?.width, item?.depth, item?.height]
      if (!item?.name || !item.category || !sizes.every((n) => Number.isFinite(n) && n > 0) || !Number.isFinite(item.price))
        throw new BadRequest('가구 형식이 잘못됐어요')
      safe(item.id)
      const mine = await readJson<CatalogItem[]>(join(userDir, 'catalog.json'), [])
      await writeJson(userDir, 'catalog.json', [...mine.filter((c) => c.id !== item.id), item])
    },
    getLastPlan: async () => (await readJson<{ lastPlan: string }>(join(userDir, 'state.json'), { lastPlan: 'example' })).lastPlan,
    setLastPlan: (id: string) => writeJson(userDir, 'state.json', { lastPlan: safe(id) }),
    async getSample(n: string) {
      if (!/^0[1-3]$/.test(n)) throw new BadRequest('없는 예시 배치예요')
      return readJson<Layout>(join(root, 'samples', `sample-${n}.json`))
    },
  }
}
