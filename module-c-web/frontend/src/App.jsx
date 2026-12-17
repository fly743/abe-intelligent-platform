import { useCallback, useEffect, useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import { abeApi } from './api/abeApi.js'
import { caApi } from './api/caApi.js'
import AuthPage from './pages/AuthPage.jsx'
import HomePage from './pages/HomePage.jsx'
import QaPage from './pages/QaPage.jsx'
import CodeGenPage from './pages/CodeGenPage.jsx'
import RegistryPage from './pages/RegistryPage.jsx'
import { AttributeRequestsPage, AttributeReviewPage } from './pages/AttributeRequestsPage.jsx'
import BenchmarkPage from './pages/BenchmarkPage.jsx'
import IntegrationPage from './pages/IntegrationPage.jsx'
import SystemPage from './pages/SystemPage.jsx'
import HistoryPage from './pages/HistoryPage.jsx'

const NAV_ITEMS = [
  { id: 'home', label: '联动工作台', icon: 'home', title: '自然语言多插件联动', desc: '查看知识依据与访问策略，核对任务后再执行。' },
  { id: 'qa', label: 'ABE 知识问答', icon: 'qa', title: 'ABE 知识问答插件', desc: '概念解释、方案对比、常见问题、引用检索与需求转策略。' },
  { id: 'codegen', label: '代码生成验证', icon: 'code', title: 'ABE 代码生成与验证插件', desc: '访问策略解析、密钥/加密/解密代码生成、Docker 运行验证与错误分析。' },
  { id: 'attribute-requests', label: '属性申请', icon: 'registry', title: '申请加解密属性' },
  { id: 'registry', label: '用户授权', icon: 'registry', title: '管理员属性授予', desc: '核实用户身份后，手动授予属性。' },
  { id: 'benchmark', label: 'AB 对照测评', icon: 'benchmark', title: '两台服务器 AB 对照测评', desc: '同一问题在两套 A/编排服务上实际运行，对比成功率、耗时和回答完整度。' },
  { id: 'integration', label: '集成测试分析', icon: 'test', title: '系统集成与测试分析', desc: '覆盖功能、性能、安全和典型 ABE 应用场景，形成验收测试记录。' },
  { id: 'system', label: '系统状态监控', icon: 'system', title: '插件运行状态与说明', desc: '通过 8090 编排网关统一查看 A、B 和网关自身的在线状态。' },
  { id: 'history', label: '调用历史', icon: 'history', title: '联动调用历史', desc: '保存每次自然语言请求、插件返回、耗时和成功状态，便于复盘与测评。' }
]

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(true)
  const [sessionMessage, setSessionMessage] = useState('')

  useEffect(() => {
    let current = true
    const expire = () => {
      setUser(null)
      setSessionMessage('登录已失效，请重新登录。')
    }
    window.addEventListener('abe-session-expired', expire)
    caApi.me().then((account) => {
      if (current) setUser(account)
    }).catch((error) => {
      if (current && error.status !== 401) setSessionMessage(error.message)
    }).finally(() => {
      if (current) setChecking(false)
    })
    return () => {
      current = false
      window.removeEventListener('abe-session-expired', expire)
    }
  }, [])

  if (checking) return <main className="auth-shell" role="status">正在检查登录状态…</main>
  if (!user) return <AuthPage sessionMessage={sessionMessage} onLogin={(account) => {
    setSessionMessage('')
    setUser(account)
  }} />
  return <Workbench user={user} onLogout={() => {
    setSessionMessage('')
    setUser(null)
  }} />
}

function Workbench({ user, onLogout }) {
  const [taskId, setTaskId] = useState(() => new URLSearchParams(window.location.search).get('task'))
  const [active, setActive] = useState(taskId ? 'codegen' : 'home')
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  /** 把活动任务保留在地址栏，刷新或重新登录后重新读取。 */
  function selectTask(id) {
    const url = new URL(window.location.href)
    url.searchParams.set('task', id)
    window.history.replaceState(null, '', url)
    setTaskId(id)
    setActive('codegen')
  }

  const clearTask = useCallback(() => {
    const url = new URL(window.location.href)
    url.searchParams.delete('task')
    window.history.replaceState(window.history.state, '', url)
    setTaskId(null)
  }, [])

  async function logout() {
    setLoggingOut(true)
    setLogoutError('')
    try {
      await caApi.logout()
      onLogout()
    } catch (error) {
      setLogoutError(error.message)
    } finally {
      setLoggingOut(false)
    }
  }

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

  const items = NAV_ITEMS.filter((item) => item.id !== 'registry' || user.role === 'ADMIN')
  const page = items.find((item) => item.id === active) || items[0]

  return (
    <div className="app-shell">
      <Sidebar items={items} active={active} onSelect={setActive} status={status} />
      <div className="main-shell">
        <TopBar page={page} status={status} loading={loading} onRefresh={refreshStatus} />
        <main className="content">
          <div className="ca-account">
            <span>{user.username} · {user.role === 'ADMIN' ? '管理员' : '普通用户'}</span>
            <button type="button" className="ghost-btn" disabled={loggingOut} onClick={logout}>退出登录</button>
            {logoutError && <span role="alert">{logoutError}</span>}
          </div>
          {active === 'home' && <HomePage status={status} onNavigate={setActive} onOpenTask={selectTask} />}
          {active === 'qa' && <QaPage status={status} />}
          {active === 'codegen' && <CodeGenPage taskId={taskId} onTaskUnavailable={clearTask}
            onRequestAttributes={() => setActive('attribute-requests')} />}
          {active === 'attribute-requests' && <AttributeRequestsPage />}
          {active === 'registry' && user.role === 'ADMIN' && <div className="result-stack">
            <AttributeReviewPage />
            <RegistryPage />
          </div>}
          {active === 'benchmark' && <BenchmarkPage status={status} />}
          {active === 'integration' && <IntegrationPage status={status} onNavigate={setActive} />}
          {active === 'system' && <SystemPage status={status} onRefresh={refreshStatus} loading={loading} />}
          {active === 'history' && <HistoryPage />}
        </main>
      </div>
    </div>
  )
}
