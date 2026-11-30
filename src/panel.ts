// 왼쪽 컨트롤 패널: 로그인 → 도면 → 가구 목록 → 상품 사진 → 예시 배치 → 위반 요약.
import { resolveScale, type Conversion } from '../shared/plan.ts'
import { CATEGORY_LABELS, draftToCatalogItem, type ProductDraft } from '../shared/product.ts'
import { blockedText } from '../shared/paths.ts'
import { RULE_LABELS } from '../shared/rules.ts'
import type { CatalogItem, Layout, Plan, Point } from '../shared/types.ts'
import { api, fileToImage, type ImagePayload } from './api.ts'
import { createPresets } from './presets.ts'
import { createAssistant } from './assistant.ts'
import { $, esc, won } from './dom.ts'
import type { State, Store } from './store.ts'

interface Deps {
  store: Store
  center: () => Point
  flushSave: () => Promise<void>
  toast: (message: string) => void
}

/** 도면과 저장된 배치를 함께 불러온다. 하나라도 실패하면 예외라서 지금 화면이 그대로 남는다. */
export async function loadDocument(id: string) {
  const [plan, layout] = await Promise.all([api<Plan>(`plans/${id}`), api<Layout>(`layout/${id}`)])
  return { planId: id, plan, items: layout.items }
}

export function createPanel(el: HTMLElement, { store, center, flushSave, toast }: Deps) {
  el.innerHTML = `
    <h1>가구 배치 시뮬레이터</h1>
    <section id="auth">
      <h2>Claude 계정</h2>
      <p class="status" id="auth-status">확인 중…</p>
      <button type="button" id="login">Claude 계정 연결</button>
    </section>
    <section>
      <h2>도면</h2>
      <select id="plan-select" aria-label="도면 선택"></select>
      <button type="button" id="show-original" aria-pressed="false">원본 이미지 보기</button>
      <label class="upload" id="plan-upload">평면도 캡처 올리기<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      <p class="hint">치수선이나 전용면적이 보이게 캡처해 주세요.</p>
      <div id="plan-job"></div>
    </section>
    <section id="assistant"></section>
    <section>
      <h2>가구 목록 <small>누르면 2D 가운데에 추가 · cm</small></h2>
      <ul id="catalog"></ul>
    </section>
    <section>
      <h2>상품 사진</h2>
      <label class="upload" id="product-upload">규격(가로·깊이·높이) 캡처 올리기<input type="file" accept="image/png,image/jpeg,image/webp"></label>
      <div id="product-job"></div>
    </section>
    <section id="presets"></section>
    <section>
      <h2>예시 배치 열기 <small>위반 확인용 · 저장 안 함</small></h2>
      <div class="row" id="samples">${['01', '02', '03'].map((n) => `<button type="button" data-sample="${n}">${n}</button>`).join('')}</div>
    </section>
    <section id="violation-box">
      <h2>위반 요약 <span id="violation-count" class="count"></span></h2>
      <ul id="violations"></ul>
    </section>`

  const q = <T extends Element = HTMLElement>(s: string) => $<T>(s, el)
  const fail = (error: unknown) => toast(error instanceof Error ? error.message : String(error))

  // ── 로그인 ───────────────────────────────
  let loggedIn = false
  const uploads = () => el.querySelectorAll<HTMLInputElement>('.upload input')
  const refreshAuth = async () => {
    const status = await api<{ loggedIn: boolean; error?: string }>('auth').catch((e: Error) => ({ loggedIn: false, error: e.message }))
    loggedIn = status.loggedIn
    const label = q('#auth-status')
    label.textContent = loggedIn ? '● 로그인됨' : (status.error ?? '○ 로그인 안 됨')
    label.className = `status ${loggedIn ? 'on' : 'off'}`
    q('#login').textContent = loggedIn ? 'Claude 계정 다시 연결' : 'Claude 계정 연결'
    uploads().forEach((input) => {
      input.disabled = !loggedIn
      input.parentElement!.classList.toggle('disabled', !loggedIn)
      input.parentElement!.title = loggedIn ? '' : '로그인해야 올릴 수 있어요'
    })
  }
  let polling = 0
  q('#login').addEventListener('click', async () => {
    try {
      await api('auth/login', 'POST', {})
      toast('열리는 브라우저에서 로그인해 주세요.')
      // 로그인이 끝났는지 3초마다 최대 3분 확인한다.
      const round = ++polling
      const poll = async (left: number) => {
        await refreshAuth()
        if (round === polling && !loggedIn && left > 0) setTimeout(() => poll(left - 1), 3000)
      }
      setTimeout(() => poll(60), 3000)
    } catch (error) {
      fail(error)
    }
  })

  // ── 도면 선택 ─────────────────────────────
  const refreshPlans = async () => {
    const { plans } = await api<{ plans: { id: string; name: string }[] }>('plans')
    const select = q<HTMLSelectElement>('#plan-select')
    select.innerHTML = plans
      .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.id === 'example' ? ' (예시)' : ` · ${esc(p.id.slice(-4))}`}</option>`)
      .join('')
    select.value = store.get().planId
  }
  const openPlan = async (id: string) => {
    store.closePreview()
    await flushSave()
    const doc = await loadDocument(id)
    store.openPlan(doc.planId, doc.plan, doc.items)
    await api('last-plan', 'PUT', { id })
  }
  q<HTMLSelectElement>('#plan-select').addEventListener('change', (e) => {
    const select = e.target as HTMLSelectElement
    openPlan(select.value).catch((error) => {
      select.value = store.get().planId
      fail(error)
    })
  })

  const dialog = document.querySelector<HTMLDialogElement>('#original')!
  // 같은 버튼으로 열고 닫는다. 버튼 문구는 지금 누르면 일어날 일을 보여 준다.
  const originalButton = q<HTMLButtonElement>('#show-original')
  const syncOriginalButton = () => {
    originalButton.textContent = dialog.open ? '원본 이미지 닫기' : '원본 이미지 보기'
    originalButton.setAttribute('aria-pressed', String(dialog.open))
  }
  const closeOriginal = () => {
    dialog.close()
    syncOriginalButton()
  }
  originalButton.addEventListener('click', () => {
    if (dialog.open) return closeOriginal()
    $<HTMLImageElement>('img', dialog).src = `/api/plans/${store.get().planId}/image`
    dialog.show()
    ;(document.activeElement as HTMLElement | null)?.blur() // 첫 버튼이 강조돼 보이지 않게
    syncOriginalButton()
  })
  $('[data-close]', dialog).addEventListener('click', closeOriginal)

  /** 변환처럼 오래 걸리는 일: 경과 시간 → 결과 또는 이유와 '다시 시도'. */
  async function runJob<T>(box: HTMLElement, label: string, work: () => Promise<T>, done: (result: T) => void | Promise<void>) {
    const started = Date.now()
    box.innerHTML = `<p class="busy">${label} <span>0</span>초 (보통 5~30초)</p>`
    uploads().forEach((i) => (i.disabled = true))
    const tick = setInterval(() => {
      const span = box.querySelector('span')
      if (span) span.textContent = String(Math.round((Date.now() - started) / 1000))
    }, 500)
    try {
      const result = await work()
      box.innerHTML = ''
      await done(result)
    } catch (error) {
      box.innerHTML = `<p class="error">${esc(error instanceof Error ? error.message : String(error))}</p><button type="button">다시 시도</button>`
      box.querySelector('button')!.addEventListener('click', () => runJob(box, label, work, done))
    } finally {
      clearInterval(tick)
      uploads().forEach((i) => (i.disabled = !loggedIn))
    }
  }

  // ── 평면도 변환 ───────────────────────────
  const planBox = q('#plan-job')
  const savePlan = async (plan: Plan, image: ImagePayload) => {
    const { id } = await api<{ id: string }>('plans', 'POST', { plan, image })
    await openPlan(id)
    await refreshPlans()
    planBox.innerHTML = `<p class="ok">새 도면으로 저장했어요. 원본과 비교해 보세요.</p><button type="button">다시 변환</button>`
    planBox.querySelector('button')!.addEventListener('click', () => convert(image))
  }
  const convert = (image: ImagePayload) =>
    runJob(
      planBox,
      '평면도를 읽는 중',
      () => api<Conversion>('convert/plan', 'POST', { image }),
      async (conversion) => {
        const result = resolveScale(conversion)
        if (result.status === 'ready') {
          await savePlan(result.plan, image).catch((e) => showSaveError(e, result.plan, image))
          return
        }
        // 치수선도 전용면적도 없으면 입력받기 전에는 저장하지 않는다.
        planBox.innerHTML = `<form><p>치수선과 전용면적을 찾지 못했어요. 전용면적(㎡)을 입력해 주세요.</p>
          <input name="area" type="number" min="1" max="1000" step="0.01" required placeholder="예: 59.9">
          <button>도면 확정</button></form>`
        planBox.querySelector('form')!.addEventListener('submit', (e) => {
          e.preventDefault()
          const area = Number((e.target as HTMLFormElement).area.value)
          const scaled = resolveScale(conversion, area)
          if (scaled.status === 'ready') savePlan(scaled.plan, image).catch((err) => showSaveError(err, scaled.plan, image))
        })
      },
    )
  const showSaveError = (error: Error, plan: Plan, image: ImagePayload) => {
    planBox.innerHTML = `<p class="error">${esc(error.message)}</p><button type="button" data-a="save">다시 시도</button><button type="button" data-a="convert">다시 변환</button>`
    planBox.querySelector('[data-a=save]')!.addEventListener('click', () => savePlan(plan, image).catch((e) => showSaveError(e, plan, image)))
    planBox.querySelector('[data-a=convert]')!.addEventListener('click', () => convert(image))
  }
  const reconvertCurrent = document.querySelector<HTMLButtonElement>('#original [data-reconvert]')!
  reconvertCurrent.addEventListener('click', async () => {
    try {
      if (!loggedIn) throw new Error("먼저 'Claude 계정 연결'을 해 주세요")
      const res = await fetch(`/api/plans/${store.get().planId}/image`)
      if (!res.ok) throw new Error('원본 이미지가 없어요')
      const image = await fileToImage(await res.blob())
      closeOriginal()
      await convert(image)
    } catch (error) {
      fail(error)
    }
  })
  const onFile = (selector: string, handle: (image: ImagePayload) => void) => {
    q<HTMLInputElement>(`${selector} input`).addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (file) await fileToImage(file).then(handle, fail)
    })
  }
  onFile('#plan-upload', convert)

  // ── 가구 목록 ─────────────────────────────
  q('#catalog').addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLButtonElement>('[data-add]')?.dataset.add
    if (id) store.addItem(id, center())
  })
  const renderCatalog = (catalog: CatalogItem[]) => {
    q('#catalog').innerHTML = catalog
      .map((c) => `<li><button type="button" data-add="${esc(c.id)}"><i style="background:${esc(c.color)}"></i><span>${esc(c.name)}</span><small>${c.width}×${c.depth}×${c.height}</small></button></li>`)
      .join('')
  }

  // ── 상품 사진 ─────────────────────────────
  const productBox = q('#product-job')
  const confirmProduct = (draft: ProductDraft) => {
    const field = (name: keyof ProductDraft, label: string, type = 'number') =>
      `<label>${label}<input name="${name}" type="${type}"${type === 'number' ? ' min="0" step="0.1"' : ''} value="${esc(String(draft[name] ?? ''))}"></label>`
    productBox.innerHTML = `<form><p>읽은 값을 확인하고 고쳐 주세요.</p>
      ${field('name', '이름', 'text')}
      <label>종류<select name="category">${Object.entries(CATEGORY_LABELS).map(([k, v]) => `<option value="${k}"${k === (draft.category ?? 'generic') ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      ${field('width', '가로 cm')}${field('depth', '깊이 cm')}${field('height', '높이 cm')}${field('price', '가격 원')}
      <p class="error" hidden></p>
      <div class="row"><button>추가</button><button type="button" data-cancel>취소</button></div></form>`
    const form = productBox.querySelector('form')!
    form.querySelector('[data-cancel]')!.addEventListener('click', () => (productBox.innerHTML = ''))
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const data = new FormData(form)
      const text = (k: string) => String(data.get(k) ?? '').trim()
      try {
        const item = draftToCatalogItem(
          {
            name: text('name') || null,
            category: text('category') as ProductDraft['category'],
            width: Number(text('width')) || null,
            depth: Number(text('depth')) || null,
            height: Number(text('height')) || null,
            price: Number(text('price')) || null,
          },
          `user-${Date.now().toString(36)}`,
        )
        const button = form.querySelector('button')!
        button.disabled = true
        // 가구 정보가 저장된 뒤에 배치해야 새로고침해도 남는다.
        await api('catalog', 'POST', item).finally(() => (button.disabled = false))
        store.addCatalogItem(item)
        store.addItem(item.id, center())
        productBox.innerHTML = `<p class="ok">'${esc(item.name)}'을(를) 추가했어요.</p>`
      } catch (error) {
        const message = form.querySelector<HTMLElement>('.error')!
        message.hidden = false
        message.textContent = (error as Error).message
      }
    })
  }
  onFile('#product-upload', (image) =>
    runJob(productBox, '상품 사진을 읽는 중', () => api<ProductDraft>('convert/product', 'POST', { image }), confirmProduct),
  )

  // ── 예시 배치 미리보기 ────────────────────
  q('#samples').addEventListener('click', async (e) => {
    const n = (e.target as Element).closest<HTMLButtonElement>('[data-sample]')?.dataset.sample
    if (!n) return
    try {
      await flushSave()
      const [layout, plan] = await Promise.all([api<Layout>(`samples/${n}`), api<Plan>('plans/example')])
      store.openPreview(`sample-${n}`, 'example', plan, layout.items)
    } catch (error) {
      fail(error)
    }
  })

  createPresets(q('#presets'), { store, flushSave, toast })
  createAssistant(q('#assistant'), { store, isLoggedIn: () => loggedIn })

  // ── 위반 요약 ─────────────────────────────
  q('#violations').addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLButtonElement>('[data-select]')?.dataset.select
    if (id) store.select(id)
  })

  let drawnCatalog: CatalogItem[] | undefined
  let drawnPlanId = ''
  const render = (s: State) => {
    if (s.catalog !== drawnCatalog) renderCatalog((drawnCatalog = s.catalog))
    if (s.planId !== drawnPlanId) {
      if (drawnPlanId && dialog.open) closeOriginal() // 이전 도면의 원본이 남지 않게
      drawnPlanId = s.planId
      q<HTMLSelectElement>('#plan-select').value = s.planId
    }
    const name = (id: string) => {
      const item = s.items.find((i) => i.id === id)
      return `${s.catalog.find((c) => c.id === item?.catalogId)?.name ?? id} (${id})`
    }
    const count = q('#violation-count')
    count.textContent = String(s.violations.length)
    count.classList.toggle('bad', s.violations.length > 0)
    q('#violations').innerHTML = s.violations.length
      ? s.violations
          .map((v) => `<li><span class="rule">${v.rule}</span><div>${v.items.map((id) => `<button type="button" data-select="${esc(id)}"${id === s.selectedId ? ' class="active"' : ''}>${esc(name(id))}</button>`).join('')}<small>${RULE_LABELS[v.rule]}${v.rooms ? ` — ${esc(blockedText(v.rooms))}` : ''}</small></div></li>`)
          .join('')
      : '<li class="ok">위반 없음</li>'
  }
  store.subscribe(render)
  refreshPlans().catch(fail)
  refreshAuth()
  window.addEventListener('focus', () => refreshAuth())
}
