// 화면에서 서버 API를 부른다.
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('서버에 연결하지 못했어요')
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? `요청이 실패했어요 (${res.status})`)
  return data
}

export interface ImagePayload {
  mediaType: string
  base64: string
}

export function fileToImage(file: Blob): Promise<ImagePayload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ mediaType: file.type, base64: String(reader.result).split(',')[1] ?? '' })
    reader.onerror = () => reject(new Error('파일을 읽지 못했어요'))
    reader.readAsDataURL(file)
  })
}
