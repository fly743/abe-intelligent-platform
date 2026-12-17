import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // 显式绑 IPv4 回环：默认 host 会解析到 ::1，导致用 127.0.0.1 打不开
    host: '127.0.0.1',
    port: 5173,
    // 开发期把 /api 代理到编排网关，避免前端处理跨域
    proxy: {
      // 账号与 CA 任务固定进入同一个 B 实例，Session 不经过编排网关。
      '/api/auth': { target: 'http://127.0.0.1:8081', changeOrigin: true },
      '/api/ca': { target: 'http://127.0.0.1:8081', changeOrigin: true },
      '/api': {
        target: 'http://127.0.0.1:8090',
        changeOrigin: true,
      },
    },
  },
})
