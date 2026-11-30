// 말로 배치: 요청 입력 → Claude 제안 → 규칙 검사·보정 → 적용(실행 취소 한 번으로 되돌림).
import { arrange, type Arranged, type Proposal } from '../shared/arrange.ts'
import { christmasProposal } from '../shared/christmas.ts'
import { api } from './api.ts'
import { $, esc } from './dom.ts'
import type { Store } from './store.ts'

export function createAssistant(el: HTMLElement, { store, isLoggedIn }: { store: Store; isLoggedIn: () => boolean }) {
  el.innerHTML = `
    <h2>말로 배치 <small>Claude가 놓고, 앱이 규칙으로 검사</small></h2>
    <form class="assistant-form">
      <textarea name="request" rows="2" maxlength="500" placeholder="예: 아기방 꾸며줘" aria-label="배치 요청"></textarea>
      <button>만들어줘</button>
    </form>
    <button type="button" class="xmas">🎄 크리스마스 꾸미기</button>
    <div class="assistant-result" aria-live="polite"></div>`
  const form = $<HTMLFormElement>('form', el)
  const input = $<HTMLTextAreaElement>('textarea', el)
  const button = $<HTMLButtonElement>('button', form)
  const box = $('.assistant-result', el)
  const message = (text: string, kind = 'error') => (box.innerHTML = `<p class="${kind}">${esc(text)}</p>`)
  let busy = false

  const describe = (proposal: Proposal, done: Arranged) => {
    const counts = [
      done.added.length ? `추가 ${done.added.length}` : '',
      done.moved.length ? `이동 ${done.moved.length}` : '',
      done.removed.length ? `삭제 ${done.removed.length}` : '',
    ].filter(Boolean)
    return `<p>${esc(proposal.summary)}</p>
      <p class="ok">${counts.join(' · ') || '바꾼 가구가 없어요'}</p>
      ${done.adjusted.length ? `<p class="hint">규칙을 지키려고 ${done.adjusted.length}개는 제안한 자리에서 옮겼어요.</p>` : ''}
      ${done.skipped.length ? `<p class="error">놓을 자리가 없어 뺐거나 그대로 둔 가구: ${esc(done.skipped.join(', '))}</p>` : ''}`
  }

  async function run(request: string) {
    if (busy) return
    if (!isLoggedIn()) return message("먼저 'Claude 계정 연결'을 해 주세요")
    if (store.get().preview) return message('예시 배치 미리보기를 닫은 뒤 요청해 주세요')
    busy = true
    button.disabled = true
    const planId = store.get().planId
    const started = Date.now()
    box.innerHTML = `<p class="busy">Claude가 배치를 생각하는 중 <span>0</span>초 (보통 20~60초)</p>`
    const tick = setInterval(() => {
      const span = box.querySelector('span')
      if (span) span.textContent = String(Math.round((Date.now() - started) / 1000))
    }, 500)
    try {
      const sent = store.get()
      const proposal = await api<Proposal>('arrange', 'POST', { plan: sent.plan, catalog: sent.catalog, items: sent.items, request })
      const s = store.get()
      if (s.planId !== planId || s.preview) throw new Error('기다리는 동안 도면이 바뀌어서 적용하지 않았어요')
      box.innerHTML = '<p class="busy">규칙을 검사하며 자리를 맞추는 중…</p>'
      await new Promise((resolve) => setTimeout(resolve, 30)) // 문구가 보인 뒤에 계산한다.
      // 기다리는 동안 바꾼 가구를 잃지 않게, 지금 배치에 제안을 적용한다.
      const now = store.get()
      const done = arrange(now.plan, now.catalog, now.items, proposal)
      const touched = done.added.length + done.moved.length + done.removed.length
      if (touched) store.applyPreset(done.items)
      box.innerHTML = describe(proposal, done) + (touched ? '<button type="button" data-undo>되돌리기 ⌘Z</button>' : '')
      box.querySelector('[data-undo]')?.addEventListener('click', () => {
        store.undo()
        message('요청 전 배치로 되돌렸어요.', 'ok')
      })
    } catch (error) {
      box.innerHTML = `<p class="error">${esc(error instanceof Error ? error.message : String(error))}</p><button type="button">다시 시도</button>`
      box.querySelector('button')!.addEventListener('click', () => run(request))
    } finally {
      clearInterval(tick)
      busy = false
      button.disabled = false
    }
  }

  // Claude를 부르지 않고 정해 둔 소품을 지금 배치에 더한다. 로그인이 필요 없다.
  $('.xmas', el).addEventListener('click', () => {
    if (busy) return
    const s = store.get()
    if (s.preview) return message('예시 배치 미리보기를 닫은 뒤 눌러 주세요')
    const proposal = christmasProposal(s.plan)
    proposal.add = proposal.add.filter((a) => !s.items.some((i) => i.catalogId === a.catalogId))
    if (!proposal.add.length) return message('이미 꾸며져 있어요.', 'ok')
    const done = arrange(s.plan, s.catalog, s.items, proposal)
    if (done.added.length) store.applyPreset(done.items)
    box.innerHTML = describe(proposal, done) + (done.added.length ? '<button type="button" data-undo>되돌리기 ⌘Z</button>' : '')
    box.querySelector('[data-undo]')?.addEventListener('click', () => {
      store.undo()
      message('꾸미기 전 배치로 되돌렸어요.', 'ok')
    })
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const request = input.value.trim()
    if (request) void run(request)
    else message('무엇을 원하는지 적어 주세요')
  })
}
