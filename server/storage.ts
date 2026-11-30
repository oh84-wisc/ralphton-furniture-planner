// 도면·배치·가구를 JSON 파일로 저장한다. data/plans/example은 정답 파일이라 쓰지 않는다.
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validatePlan } from '../shared/plan.ts'
import type { CatalogItem, Layout, Plan, Preset, PresetList } from '../shared/types.ts'

const ID = /^[a-z0-9-]{1,60}$/

export class BadRequest extends Error {}

export function createStorage(root: string) {
  const plansDir = join(root, 'data/plans')
  const userDir = join(root, 'data/user')
  const layoutDir = join(root, 'data/layouts')
  const presetDir = join(root, 'data/presets')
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

  const validItems = (items: unknown): items is Layout['items'] =>
    Array.isArray(items) &&
    items.every(
      (i) => typeof i?.id === 'string' && typeof i.catalogId === 'string' &&
        Number.isFinite(i.x) && Number.isFinite(i.y) && [0, 90, 180, 270].includes(i.rotation),
    )
  const myPresets = (planId: string) => readJson<Preset[]>(join(presetDir, `${safe(planId)}.json`), [])
  /** 앱에 들어 있는 예시 프리셋(presets/ 폴더) 가운데 이 도면의 것. */
  const examplePresets = async (planId: string) => {
    const dir = join(root, 'presets')
    const files = await readdir(dir).catch(() => [] as string[])
    const all = await Promise.all(files.filter((f) => f.endsWith('.json')).sort().map((f) => readJson<Preset>(join(dir, f))))
    return all.filter((p) => p.plan === planId)
  }
  // 목록 파일을 읽고 고쳐 쓰는 일이 겹치지 않게 차례로 처리한다.
  let presetQueue: Promise<unknown> = Promise.resolve()
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const next = presetQueue.then(work, work)
    presetQueue = next.catch(() => {})
    return next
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
      if (layout?.plan !== id || !validItems(layout.items)) throw new BadRequest('배치 형식이 잘못됐어요')
      await writeJson(layoutDir, `${safe(id)}.json`, layout)
    },
    async listPresets(planId: string): Promise<PresetList> {
      return { examples: await examplePresets(safe(planId)), mine: await myPresets(planId) }
    },
    /** 새 이름으로만 저장한다. 같은 이름이 있으면 덮어쓰지 않고 거절한다. */
    savePreset: (planId: string, input: { name?: unknown; items?: unknown }) =>
      inOrder(async () => {
        const name = typeof input?.name === 'string' ? input.name.trim() : ''
        if (!name || name.length > 40) throw new BadRequest('프리셋 이름을 1~40자로 입력해 주세요')
        const { items } = input
        if (!validItems(items)) throw new BadRequest('배치 형식이 잘못됐어요')
        if (items.length === 0) throw new BadRequest('가구가 없는 배치는 저장하지 않아요')
        const mine = await myPresets(planId)
        if (mine.some((p) => p.name === name)) throw new BadRequest('같은 이름의 프리셋이 있어요')
        const id = `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        const preset: Preset = { id, name, plan: planId, items }
        await writeJson(presetDir, `${planId}.json`, [...mine, preset])
        return preset
      }),
    deletePreset: (planId: string, id: string) =>
      inOrder(async () => {
        const mine = await myPresets(planId)
        if (!mine.some((p) => p.id === id)) throw new BadRequest('지울 수 없는 프리셋이에요')
        await writeJson(presetDir, `${planId}.json`, mine.filter((p) => p.id !== id))
      }),
    async getCatalog() {
      const base = await readJson<CatalogItem[]>(join(root, 'data/catalog.json'))
      // 계절 소품은 과제의 가구 목록(data/)을 고치지 않고 따로 둔다.
      const seasonal = await readJson<CatalogItem[]>(join(root, 'seasonal/christmas.json'), [])
      return [...base, ...seasonal, ...(await readJson<CatalogItem[]>(join(userDir, 'catalog.json'), []))]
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
