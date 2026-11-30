// 배치 자동 저장. 변경이 몰리면 마지막 것만, 보낸 순서대로 저장한다.
import type { Layout } from '../shared/types.ts'

export function createAutosave(send: (layout: Layout) => Promise<void>, onError: (message: string | null) => void, delay = 250) {
  const pending = new Map<string, Layout>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let chain: Promise<void> = Promise.resolve()

  const flush = () => {
    clearTimeout(timer)
    const batch = [...pending.values()]
    pending.clear()
    for (const layout of batch) {
      chain = chain.then(() =>
        send(layout).then(
          () => onError(null),
          () => {
            // 실패한 저장은 더 새로운 변경이 없을 때만 다시 보낼 목록에 남긴다.
            if (!pending.has(layout.plan)) pending.set(layout.plan, layout)
            onError('배치를 저장하지 못했어요. 다음 변경 때 다시 저장해요.')
          },
        ),
      )
    }
    return chain
  }
  return {
    queue(layout: Layout) {
      pending.set(layout.plan, layout)
      clearTimeout(timer)
      timer = setTimeout(flush, delay)
    },
    flush,
    pendingLayouts: () => [...pending.values()],
  }
}
