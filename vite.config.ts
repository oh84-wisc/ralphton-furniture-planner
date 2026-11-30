import { defineConfig } from 'vite'
import { apiPlugin } from './server/api.ts'

// 개발 서버 하나에서 화면(src/)과 서버 API(server/)가 같이 돈다.
export default defineConfig({
  plugins: [apiPlugin()],
  // 앱이 저장하는 JSON 때문에 화면이 새로고침되지 않게 data/는 감시하지 않는다.
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/data/**'] } },
})
