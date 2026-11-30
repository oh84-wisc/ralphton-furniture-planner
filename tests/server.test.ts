import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authStatus, startLogin } from '../server/auth.ts'
import { recognizeProduct } from '../server/recognize.ts'
import { createStorage } from '../server/storage.ts'
import { draftToCatalogItem } from '../shared/product.ts'
import type { Layout } from '../shared/types.ts'
import { examplePlan, read, ROOT, sample } from './helpers.ts'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'planner-'))
  cpSync(join(ROOT, 'data'), join(root, 'data'), {
    recursive: true,
    filter: (src) => !/data\/(layouts|user|plans\/plan-)/.test(src),
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('저장과 불러오기', () => {
  it('저장했다 불러오면 모든 가구의 x, y, 회전이 같다', async () => {
    const layout = sample('03')
    await createStorage(root).saveLayout('example', layout)
    expect(await createStorage(root).getLayout('example')).toEqual(layout)
  })
  it('새 변환 결과를 저장해도 기존 도면과 배치가 바뀌지 않고, 잘못된 도면은 거절한다', async () => {
    const storage = createStorage(root)
    await storage.saveLayout('example', sample('01'))
    const files = ['data/plans/example/plan.json', 'data/layouts/example.json']
    const before = files.map((f) => readFileSync(join(root, f), 'utf8'))
    const id = await storage.createPlan(examplePlan(), { data: Buffer.from('img'), ext: 'png' })
    expect(id).not.toBe('example')
    const bad = examplePlan()
    bad.openings[0]!.wall = 'nope'
    await expect(storage.createPlan(bad)).rejects.toThrow('없는 벽')
    expect(files.map((f) => readFileSync(join(root, f), 'utf8'))).toEqual(before)
    expect((await storage.listPlans()).map((p) => p.id)).toEqual(['example', id])
  })
  it('경로를 벗어나는 id는 거절한다', async () => {
    await expect(createStorage(root).getPlan('../../etc')).rejects.toThrow()
  })
  it('정답 상품 3개가 이름·크기·가격대로 추가되고, 다시 불러와도 남는다', async () => {
    const expected = read<Record<string, Record<string, unknown>>>('data/products/expected.json')
    const storage = createStorage(root)
    const names = ['sofa.png', 'crib.png', 'wardrobe.png']
    for (const [i, file] of names.entries()) {
      const draft = await recognizeProduct({ mediaType: 'image/png', base64: 'x' }, async () => JSON.stringify(expected[file]))
      await storage.addCatalogItem(draftToCatalogItem(draft, `user-${i}`))
    }
    const mine = (await createStorage(root).getCatalog()).filter((c) => c.id.startsWith('user-'))
    expect(mine).toHaveLength(3)
    mine.forEach((c, i) => {
      const { category, ...rest } = expected[names[i]!]!
      expect(c).toMatchObject({ ...rest, category })
    })
    const layout: Layout = { plan: 'example', items: [{ id: 'user-0-1', catalogId: 'user-0', x: 500, y: 400, rotation: 90 }] }
    await storage.saveLayout('example', layout)
    expect(await storage.getLayout('example')).toEqual(layout)
  })
  it('캡처에 없는 값은 빈칸이고, 크기가 없으면 추가할 수 없다', async () => {
    const draft = await recognizeProduct({ mediaType: 'image/png', base64: 'x' }, async () => '{"width":100,"depth":50}')
    expect(draft).toMatchObject({ name: null, price: null, height: null })
    expect(() => draftToCatalogItem(draft, 'user-x')).toThrow()
  })
})

describe('Claude 계정 (claude 명령은 실행하지 않는다)', () => {
  it('연결 상태를 읽는다', async () => {
    expect(await authStatus(async () => '{"loggedIn":true}')).toEqual({ loggedIn: true })
    expect(await authStatus(async () => '{"loggedIn":false}')).toEqual({ loggedIn: false })
    expect((await authStatus(async () => Promise.reject(Object.assign(new Error(), { code: 'ENOENT' })))).error).toContain('claude')
  })
  it('로그인 버튼은 로그인 명령을 한 번만 시작한다', () => {
    const handlers: Record<string, () => void> = {}
    const start = vi.fn(() => ({ on: (n: string, f: () => void) => void (handlers[n] = f), kill: vi.fn() }) as never)
    startLogin(start)
    startLogin(start)
    expect(start).toHaveBeenCalledTimes(1)
    handlers.exit!()
  })
})
