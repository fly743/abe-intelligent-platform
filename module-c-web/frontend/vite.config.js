import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// 开发时：浏览器访问 5173，/api 转发到 C 模块 SpringBoot 8088。
// 打包时：输出到 module-c-web/src/main/resources/static，之后可直接由 SpringBoot 托管。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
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
