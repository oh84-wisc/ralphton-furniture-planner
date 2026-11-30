// 배치 프리셋: 지금 배치를 이름 붙여 저장하고, 예시나 내 프리셋을 불러온다.
import type { Preset, PresetList } from '../shared/types.ts'
import { api } from './api.ts'
import { $, esc } from './dom.ts'
import type { Store } from './store.ts'

interface Deps {
  store: Store
  flushSave: () => Promise<void>
  toast: (message: string) => void
}

export function createPresets(el: HTMLElement, { store, flushSave, toast }: Deps) {
  el.innerHTML = `
    <h2>배치 프리셋 <small>도면별로 저장</small></h2>
    <form class="preset-save">
      <input name="name" maxlength="40" placeholder="지금 배치의 이름" aria-label="프리셋 이름">
      <button>저장</button>
    </form>
    <div class="preset-list"></div>`
  const form = $<HTMLFormElement>('form', el)
  const list = $('.preset-list', el)
  let presets: PresetList = { examples: [], mine: [] }
  let planId = ''
  /** 불러오기·삭제는 한 번 더 확인받는다. 지금 확인 중인 항목. */
  let asking: { id: string; action: 'load' | 'delete' } | null = null

  const fail = (error: unknown) => toast(error instanceof Error ? error.message : String(error))

  const row = (p: Preset, mine: boolean) => {
    const buttons =
      asking?.id === p.id
        ? `<span class="ask">${asking.action === 'load' ? '지금 배치를 바꿀까요?' : '지울까요?'}</span><button type="button" data-yes="${esc(p.id)}" class="primary">${asking.action === 'load' ? '바꾸기' : '삭제'}</button><button type="button" data-no>취소</button>`
        : `<button type="button" data-load="${esc(p.id)}">불러오기</button>${mine ? `<button type="button" data-delete="${esc(p.id)}" aria-label="${esc(p.name)} 삭제">✕</button>` : ''}`
    return `<li${asking?.id === p.id ? ' class="asking"' : ''}><span class="name">${esc(p.name)} <small>${p.items.length}개</small></span>${buttons}</li>`
  }
  const render = () => {
    const group = (title: string, items: Preset[], mine: boolean, empty: string) =>
      `<h3>${title}</h3>${items.length ? `<ul>${items.map((p) => row(p, mine)).join('')}</ul>` : `<p class="hint">${empty}</p>`}`
    list.innerHTML =
      group('내 프리셋', presets.mine, true, '저장한 프리셋이 없어요.') +
      group('예시 프리셋', presets.examples, false, '이 도면에는 예시가 없어요.')
  }

  const refresh = async () => {
    const id = planId
    const next = await api<PresetList>(`presets/${id}`)
    if (id !== planId) return // 그사이 도면이 바뀌었으면 버린다.
    presets = next
    render()
  }

  const load = async (preset: Preset) => {
    await flushSave()
    store.applyPreset(preset.items)
    toast(`'${preset.name}'을(를) 불러왔어요. ⌘Z로 되돌릴 수 있어요.`)
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const input = $<HTMLInputElement>('input', form)
    const button = $<HTMLButtonElement>('button', form)
    button.disabled = true
    try {
      const saved = await api<Preset>(`presets/${planId}`, 'POST', { name: input.value, items: store.get().items })
      input.value = ''
      input.blur()
      toast(`'${saved.name}' 프리셋을 저장했어요.`)
      await refresh()
    } catch (error) {
      fail(error)
    } finally {
      button.disabled = false
    }
  })

  list.addEventListener('click', async (e) => {
    const button = (e.target as Element).closest('button')
    if (!button) return
    const { load: loadId, delete: deleteId, yes } = button.dataset
    const find = (id: string) => [...presets.mine, ...presets.examples].find((p) => p.id === id)
    try {
      if (loadId) {
        // 배치가 비어 있으면 잃을 것이 없으니 바로 불러온다.
        if (store.get().items.length === 0) return await load(find(loadId)!)
        asking = { id: loadId, action: 'load' }
      } else if (deleteId) {
        asking = { id: deleteId, action: 'delete' }
      } else {
        const current = asking
        asking = null
        const target = yes ? find(yes) : undefined
        if (target && current?.action === 'load') await load(target)
        if (target && current?.action === 'delete') {
          await api(`presets/${planId}/${target.id}`, 'DELETE', {})
          await refresh()
        }
      }
      render()
    } catch (error) {
      render()
      fail(error)
    }
  })

  store.subscribe((s) => {
    if (s.planId === planId) return
    planId = s.planId
    asking = null
    presets = { examples: [], mine: [] }
    render()
    refresh().catch(fail)
  })
}
