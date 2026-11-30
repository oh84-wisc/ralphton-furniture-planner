import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { CatalogItem, Layout, Plan } from '../shared/types.ts'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const read = <T>(path: string): T => JSON.parse(readFileSync(ROOT + path, 'utf8')) as T
export const examplePlan = () => read<Plan>('data/plans/example/plan.json')
export const lPlan = () => read<Plan>('tests/fixtures/plan-l.json')
export const catalog = () => read<CatalogItem[]>('data/catalog.json')
export const sample = (n: string) => read<Layout>(`samples/sample-${n}.json`)
export const box = (id: string, width: number, depth: number, height: number): CatalogItem => ({
  id, name: id, category: 'generic', width, depth, height, price: 0, color: '#999999',
})
