// 상태의 원본(source of truth). 2D, 3D, 패널은 여기를 읽어 그리고, 모든 변경은 여기 함수로만 한다.
import { footprint } from '../shared/geometry.ts'
import { checkRules, type Violation } from '../shared/rules.ts'
import { checkPaths } from '../shared/paths.ts'
import type { CatalogItem, Layout, LayoutItem, Plan, Point } from '../shared/types.ts'

export interface State {
  planId: string
  plan: Plan
  catalog: CatalogItem[]
  items: LayoutItem[]
  selectedId: string | null
  /** 끄는 중인 가구. 벽까지 거리를 그릴 때 쓴다. */
  draggingId: string | null
  /** 예시 배치 미리보기 이름. 미리보기 중에는 저장하지 않는다. */
  preview: string | null
  /** 닫아 둔 문 id. 보기 상태라 저장하지 않고, 배치 규칙은 항상 문이 열린 것으로 검사한다. */
  closedDoors: string[]
  violations: Violation[]
}

type Snapshot = Pick<State, 'planId' | 'plan' | 'items'> & { history: LayoutItem[][] }
export type Store = ReturnType<typeof createStore>

export function createStore(
  init: { planId: string; plan: Plan; catalog: CatalogItem[]; items: LayoutItem[] },
  /** 내 배치가 바뀔 때마다 불린다(자동 저장). */
  onLayoutChange: (layout: Layout) => void = () => {},
) {
  let state: State = { ...init, selectedId: null, draggingId: null, preview: null, closedDoors: [], violations: [] }
  // 길 막힘(R10)은 무거워서 배치가 바뀌었을 때만 다시 계산하고, 끄는 동안에는 끌기 전 결과를 둔다.
  let paths: Violation[] = []
  let pathsFor: unknown[] = []
  const violationsOf = (s: State) => {
    const key = [s.plan, s.catalog, s.items]
    if (!s.draggingId && key.some((v, i) => v !== pathsFor[i])) {
      pathsFor = key
      paths = checkPaths(s.plan, s.catalog, s.items)
    }
    return [...checkRules(s.plan, s.catalog, s.items), ...paths.filter((v) => s.items.some((i) => i.id === v.items[0]))]
  }
  state.violations = violationsOf(state)
  let history: LayoutItem[][] = []
  let stash: Snapshot | null = null
  let dragStart: LayoutItem[] | null = null
  const listeners: ((s: State) => void)[] = []

  const emit = (patch: Partial<State>) => {
    state = { ...state, ...patch }
    state.violations = violationsOf(state)
    listeners.forEach((fn) => fn(state))
  }
  const persist = () => {
    if (!state.preview) onLayoutChange({ plan: state.planId, items: state.items })
  }
  /** 배치를 바꾸는 유일한 통로. 직전 상태를 실행 취소용으로 남긴다. */
  const commit = (items: LayoutItem[], patch: Partial<State> = {}) => {
    history.push(state.items)
    if (history.length > 200) history.shift()
    emit({ ...patch, items })
    persist()
  }
  const find = (id: string) => state.items.find((i) => i.id === id)
  const replace = (next: LayoutItem) => state.items.map((i) => (i.id === next.id ? next : i))
  const newId = (base: string) => {
    let n = 1
    while (find(`${base}-${n}`)) n++
    return `${base}-${n}`
  }

  return {
    get: () => state,
    subscribe(fn: (s: State) => void) {
      listeners.push(fn)
      fn(state)
    },
    select(id: string | null) {
      if (id !== state.selectedId) emit({ selectedId: id })
    },
    addItem(catalogId: string, at: Point) {
      const id = newId(catalogId)
      commit([...state.items, { id, catalogId, x: at.x, y: at.y, rotation: 0 }], { selectedId: id })
      return id
    },
    /** 위치나 회전을 바꾼다(방향키, popover 입력). */
    updateItem(id: string, patch: Partial<Pick<LayoutItem, 'x' | 'y' | 'rotation'>>) {
      const item = find(id)
      if (!item) return
      const next = { ...item, ...patch }
      if (next.x === item.x && next.y === item.y && next.rotation === item.rotation) return
      commit(replace(next))
    },
    rotate(id: string) {
      const item = find(id)
      if (item) this.updateItem(id, { rotation: ((item.rotation + 90) % 360) as LayoutItem['rotation'] })
    },
    remove(id: string) {
      if (find(id)) commit(state.items.filter((i) => i.id !== id), { selectedId: null })
    },
    duplicate(id: string) {
      const item = find(id)
      if (!item) return
      const copy = { ...item, id: newId(item.catalogId), x: item.x + 20, y: item.y + 20 }
      commit([...state.items, copy], { selectedId: copy.id })
      return copy.id
    },
    // 끌기는 움직이는 동안 화면만 바꾸고, 놓을 때 실행 취소 한 단계와 저장 한 번을 남긴다.
    startDrag(id: string) {
      dragStart = state.items
      emit({ draggingId: id, selectedId: id })
    },
    dragTo(at: Point) {
      const item = state.draggingId ? find(state.draggingId) : undefined
      if (item && (item.x !== at.x || item.y !== at.y)) emit({ items: replace({ ...item, x: at.x, y: at.y }) })
    },
    endDrag() {
      if (!state.draggingId) return
      const moved = dragStart !== null && dragStart !== state.items
      if (moved) history.push(dragStart!)
      dragStart = null
      emit({ draggingId: null })
      if (moved) persist()
    },
    undo() {
      const items = history.pop()
      if (!items || state.draggingId) return
      emit({ items, selectedId: items.some((i) => i.id === state.selectedId) ? state.selectedId : null })
      persist()
    },
    /** 다른 도면을 연다. 불러오기만 하므로 저장하지 않는다. */
    openPlan(planId: string, plan: Plan, items: LayoutItem[]) {
      history = []
      stash = null
      emit({ planId, plan, items, selectedId: null, draggingId: null, preview: null, closedDoors: [] })
    },
    openPreview(name: string, planId: string, plan: Plan, items: LayoutItem[]) {
      stash ??= { planId: state.planId, plan: state.plan, items: state.items, history }
      history = []
      emit({ planId, plan, items, preview: name, selectedId: null, draggingId: null, closedDoors: [] })
    },
    closePreview() {
      if (!stash) return
      const { history: saved, ...doc } = stash
      stash = null
      history = saved
      emit({ ...doc, preview: null, selectedId: null, draggingId: null, closedDoors: [] })
    },
    /** 프리셋을 불러온다. 배치 전체를 한 번에 바꾸므로 실행 취소 한 번이면 돌아온다. */
    applyPreset(items: LayoutItem[]) {
      if (state.preview) this.closePreview()
      commit(items.map((i) => ({ ...i })), { selectedId: null })
    },
    toggleDoor(id: string) {
      if (!state.plan.openings.some((o) => o.id === id && o.type === 'door')) return
      const closed = state.closedDoors
      emit({ closedDoors: closed.includes(id) ? closed.filter((d) => d !== id) : [...closed, id] })
    },
    addCatalogItem(item: CatalogItem) {
      emit({ catalog: [...state.catalog, item] })
    },
  }
}

export function selectedRect(s: State, id: string) {
  const item = s.items.find((i) => i.id === id)
  const c = item && s.catalog.find((x) => x.id === item.catalogId)
  return item && c ? { item, c, rect: footprint(item, c) } : null
}
