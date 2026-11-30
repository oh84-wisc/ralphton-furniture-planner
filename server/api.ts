// 브라우저가 부르는 서버 API. Vite 개발 서버 안에서 Node로 돈다.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { validatePlan, type Conversion } from '../shared/plan.ts'
import type { CatalogItem, LayoutItem, Plan } from '../shared/types.ts'
import { proposeArrangement } from './arrange.ts'
import { authStatus, startLogin } from './auth.ts'
import { recognizePlan, recognizeProduct, type Image } from './recognize.ts'
import { BadRequest, createStorage } from './storage.ts'

const MAX_BODY = 20 * 1024 * 1024

async function readBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new BadRequest('파일이 너무 커요 (최대 약 14MB)')
    chunks.push(chunk as Buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as T
  } catch {
    throw new BadRequest('요청이 JSON이 아니에요')
  }
}

function checkImage(image: Image | undefined): Image {
  if (!image?.base64 || !['image/png', 'image/jpeg', 'image/webp'].includes(image.mediaType))
    throw new BadRequest('PNG, JPG, WebP 이미지를 올려 주세요')
  return image
}

async function requireLogin() {
  if (!(await authStatus()).loggedIn) throw new BadRequest("먼저 'Claude 계정 연결'을 해 주세요")
}

export function createHandler(root: string) {
  const storage = createStorage(root)
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) return next()
    const send = (value: unknown, status = 200) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(value))
    }
    try {
      // 다른 웹사이트가 이 로컬 서버로 로그인·변환·저장을 시키지 못하게 막는다.
      const host = req.headers.host ?? ''
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return send({ error: '허용되지 않은 주소예요' }, 403)
      if (req.method !== 'GET') {
        const origin = req.headers.origin
        if ((origin && new URL(origin).host !== host) || !req.headers['content-type']?.startsWith('application/json'))
          return send({ error: '허용되지 않은 요청이에요' }, 403)
      }
      const [, , a, b, c] = url.pathname.split('/')
      const route = `${req.method} ${a}`

      if (route === 'GET health') return send({ ok: true })
      if (route === 'GET auth') return send(await authStatus())
      if (route === 'POST auth' && b === 'login') {
        startLogin()
        return send({ started: true })
      }
      if (route === 'GET plans') {
        if (!b) return send({ plans: await storage.listPlans(), lastPlan: await storage.getLastPlan() })
        if (c === 'image') {
          const image = await storage.getImage(b)
          res.setHeader('Content-Type', `image/${image.ext === 'jpg' ? 'jpeg' : image.ext}`)
          return res.end(image.data)
        }
        return send(await storage.getPlan(b))
      }
      if (route === 'POST plans') {
        const body = await readBody<{ plan: unknown; image?: Image }>(req)
        const image = body.image ? checkImage(body.image) : undefined
        const id = await storage.createPlan(
          body.plan,
          image && { data: Buffer.from(image.base64, 'base64'), ext: image.mediaType === 'image/jpeg' ? 'jpg' : image.mediaType.split('/')[1]! },
        )
        return send({ id })
      }
      if (route === 'GET layout' && b) return send(await storage.getLayout(b))
      if (route === 'PUT layout' && b) {
        await storage.saveLayout(b, await readBody(req))
        return send({ ok: true })
      }
      if (route === 'PUT last-plan') {
        await storage.setLastPlan((await readBody<{ id: string }>(req)).id)
        return send({ ok: true })
      }
      if (route === 'GET presets' && b) return send(await storage.listPresets(b))
      if (route === 'POST presets' && b) return send(await storage.savePreset(b, await readBody(req)))
      if (route === 'DELETE presets' && b && c) {
        await storage.deletePreset(b, c)
        return send({ ok: true })
      }
      if (route === 'GET catalog') return send(await storage.getCatalog())
      if (route === 'POST catalog') {
        await storage.addCatalogItem(await readBody(req))
        return send({ ok: true })
      }
      if (route === 'GET samples' && b) return send(await storage.getSample(b))
      if (route === 'POST arrange') {
        const body = await readBody<{ plan: Plan; catalog: CatalogItem[]; items: LayoutItem[]; request: string }>(req)
        const request = typeof body.request === 'string' ? body.request.trim() : ''
        if (!request || request.length > 500) throw new BadRequest('요청을 1~500자로 적어 주세요')
        if (validatePlan(body.plan).length || !Array.isArray(body.catalog) || !Array.isArray(body.items))
          throw new BadRequest('도면이나 배치 형식이 잘못됐어요')
        await requireLogin()
        return send(await proposeArrangement(body.plan, body.catalog, body.items, request))
      }
      if (route === 'POST convert') {
        const image = checkImage((await readBody<{ image: Image }>(req)).image)
        await requireLogin()
        if (b === 'product') return send(await recognizeProduct(image))
        const conversion: Conversion = await recognizePlan(image)
        const errors = validatePlan(conversion.plan)
        if (errors.length) throw new Error(`변환 결과의 형식이 잘못됐어요: ${errors.slice(0, 4).join(', ')}`)
        return send(conversion)
      }
      return send({ error: '없는 API예요' }, 404)
    } catch (error) {
      send({ error: error instanceof Error ? error.message : String(error) }, error instanceof BadRequest ? 400 : 500)
    }
  }
}

export function apiPlugin(): Plugin {
  return {
    name: 'api',
    configureServer(server) {
      server.middlewares.use(createHandler(server.config.root))
    },
  }
}
