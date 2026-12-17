import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// 开发时，认证和 CA 接口转发到 B，其余 API 转发到 C。
// 打包时：输出到 module-c-web/src/main/resources/static，之后可直接由 SpringBoot 托管。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: {
      '/api/auth': { target: 'http://127.0.0.1:8081', changeOrigin: true },
      '/api/ca': { target: 'http://127.0.0.1:8081', changeOrigin: true },
      '/api': {
        target: 'http://localhost:8088',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: path.resolve(__dirname, '../src/main/resources/static'),
    emptyOutDir: true
  }
})
