import { useCallback, useEffect, useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import { abeApi } from './api/abeApi.js'
import HomePage from './pages/HomePage.jsx'
import QaPage from './pages/QaPage.jsx'
import CodeGenPage from './pages/CodeGenPage.jsx'
import RegistryPage from './pages/RegistryPage.jsx'
import BenchmarkPage from './pages/BenchmarkPage.jsx'
import IntegrationPage from './pages/IntegrationPage.jsx'
import SystemPage from './pages/SystemPage.jsx'
import HistoryPage from './pages/HistoryPage.jsx'

const NAV_ITEMS = [
  { id: 'home', label: '联动工作台', icon: 'home', title: '自然语言多插件联动', desc: '输入需求后自动串联 A 问答、注册中心属性、B 代码生成与运行验证。' },
  { id: 'qa', label: 'ABE 知识问答', icon: 'qa', title: 'ABE 知识问答插件', desc: '概念解释、方案对比、常见问题、引用检索与需求转策略。' },
  { id: 'codegen', label: '代码生成验证', icon: 'code', title: 'ABE 代码生成与验证插件', desc: '访问策略解析、密钥/加密/解密代码生成、Docker 运行验证与错误分析。' },
  { id: 'registry', label: '注册中心属性', icon: 'registry', title: '用户属性统一签发', desc: '用户属性由注册中心统一管理和签名，C 模块只做查询与转发。' },
  { id: 'benchmark', label: 'AB 对照测评', icon: 'benchmark', title: '两台服务器 AB 对照测评', desc: '同一问题在两套 A/编排服务上实际运行，对比成功率、耗时和回答完整度。' },
  { id: 'integration', label: '集成测试分析', icon: 'test', title: '系统集成与测试分析', desc: '覆盖功能、性能、安全和典型 ABE 应用场景，形成验收测试记录。' },
  { id: 'system', label: '系统状态监控', icon: 'system', title: '插件运行状态与说明', desc: '通过 8090 编排网关统一查看 A、B 和网关自身的在线状态。' },
  { id: 'history', label: '调用历史', icon: 'history', title: '联动调用历史', desc: '保存每次自然语言请求、插件返回、耗时和成功状态，便于复盘与测评。' }
]

export default function App() {
  const [active, setActive] = useState('home')
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(false)

  const refreshStatus = useCallback(async () => {
    setLoading(true)
    try {
      const res = await abeApi.getStatus()
      setStatus(res.data || res)
    } catch (error) {
      setStatus({
        overallOnline: 0,
        pluginCount: 0,
        plugins: [],
        model: { provider: 'gpt', name: 'backend-config' },
        error: error.message
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshStatus()
    const timer = setInterval(refreshStatus, 15000)
    return () => clearInterval(timer)
  }, [refreshStatus])

  const page = NAV_ITEMS.find((item) => item.id === active) || NAV_ITEMS[0]

  return (
    <div className="app-shell">
      <Sidebar items={NAV_ITEMS} active={active} onSelect={setActive} status={status} />
      <div className="main-shell">
        <TopBar page={page} status={status} loading={loading} onRefresh={refreshStatus} />
        <main className="content">
          {active === 'home' && <HomePage status={status} onNavigate={setActive} />}
          {active === 'qa' && <QaPage status={status} />}
          {active === 'codegen' && <CodeGenPage status={status} />}
          {active === 'registry' && <RegistryPage status={status} />}
          {active === 'benchmark' && <BenchmarkPage status={status} />}
          {active === 'integration' && <IntegrationPage status={status} onNavigate={setActive} />}
          {active === 'system' && <SystemPage status={status} onRefresh={refreshStatus} loading={loading} />}
          {active === 'history' && <HistoryPage />}
        </main>
      </div>
    </div>
  )
}
