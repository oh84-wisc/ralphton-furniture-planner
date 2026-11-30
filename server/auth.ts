// Claude 계정 연결. 공식 CLI 명령만 쓰고 토큰은 다루지 않는다. (docs/agent-sdk.md)
import { execFile, spawn } from 'node:child_process'

export interface AuthStatus {
  loggedIn: boolean
  error?: string
}

type Run = (args: string[]) => Promise<string>

const runClaude: Run = (args) =>
  new Promise((resolve, reject) => {
    execFile('claude', args, { timeout: 15000 }, (error, stdout) => {
      // 로그인이 안 된 상태에서는 0이 아닌 코드로 끝나도 JSON을 출력한다.
      if (stdout.trim()) resolve(stdout)
      else reject(error ?? new Error('claude 명령이 아무것도 출력하지 않았어요'))
    })
  })

export async function authStatus(run: Run = runClaude): Promise<AuthStatus> {
  try {
    const out = JSON.parse(await run(['auth', 'status', '--json'])) as { loggedIn?: boolean }
    return { loggedIn: out.loggedIn === true }
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    return { loggedIn: false, error: missing ? 'Claude Code(claude 명령)를 찾지 못했어요' : '연결 상태를 확인하지 못했어요' }
  }
}

let login: ReturnType<typeof spawn> | null = null

/** 'Claude 계정 연결' 버튼. 로그인은 열리는 브라우저에서 사람이 한다. */
export function startLogin(start = () => spawn('claude', ['auth', 'login', '--claudeai'], { stdio: 'ignore' })) {
  if (login) return
  const child = start()
  login = child
  const timer = setTimeout(() => child.kill(), 5 * 60 * 1000)
  const done = () => {
    clearTimeout(timer)
    if (login === child) login = null
  }
  child.on('exit', done)
  child.on('error', done)
}
