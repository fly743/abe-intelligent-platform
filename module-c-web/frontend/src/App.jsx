import { useCallback, useEffect, useState } from 'react'
import { abeApi } from './api/abeApi.js'
import { caApi } from './api/caApi.js'
import Sidebar from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import HomePage from './pages/HomePage.jsx'
import RegistryPage from './pages/RegistryPage.jsx'
import IntegrationPage from './pages/IntegrationPage.jsx'
import SystemPage from './pages/SystemPage.jsx'
import HistoryPage from './pages/HistoryPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import { loadChatForUser } from './store/chatStore.js'

const NAV_ITEMS = [
  { id: 'home', icon: 'home', label: '联动工作台', title: '联动工作台', desc: '用自然语言描述需求，系统自动调度 A 问答、策略解析、B 代码生成与运行验证' },
  { id: 'registry', icon: 'registry', label: '注册中心属性', title: '注册中心属性', desc: '查看已授权属性、提交属性申请；管理员可审批申请并管理用户授权' },
  { id: 'integration', icon: 'test', label: '集成测试分析', title: '集成测试分析', desc: '功能、性能、安全与典型场景用例的执行记录和测试报告' },
  { id: 'system', icon: 'system', label: '系统状态监控', title: '系统状态监控', desc: '查看各插件在线状态、请求链路与服务接口' },
  { id: 'history', icon: 'history', label: '调用历史', title: '调用历史', desc: '回溯最近的调用记录与原始返回，便于排查问题和整理材料' }
]

function readPageFromUrl() {
  const page = new URLSearchParams(window.location.search).get('page')
  return NAV_ITEMS.some((item) => item.id === page) ? page : 'home'
}

export default function App() {
  const [user, setUser] = useState(null)
  const [checking, setChecking] = useState(true)
  const [sessionMessage, setSessionMessage] = useState('')
  const [page, setPage] = useState(readPageFromUrl)
  const [status, setStatus] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [loadingStatus, setLoadingStatus] = useState(false)

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true)
    try {
      const response = await abeApi.getStatus()
      setStatus(response.data ?? response)
      setStatusError('')
    } catch (failure) {
      setStatusError(failure.message)
    } finally {
      setLoadingStatus(false)
    }
  }, [])

  useEffect(() => {
    caApi.me()
      .then((me) => {
        setUser(me)
        loadChatForUser(me?.username || me?.name || 'default')
      })
      .catch(() => setUser(null))
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    if (!user) return undefined
    refreshStatus()
    const timer = setInterval(refreshStatus, 15000)
    return () => clearInterval(timer)
  }, [user, refreshStatus])

  useEffect(() => {
    const onExpired = () => {
      setUser(null)
      setSessionMessage('登录状态已失效，请重新登录。')
    }
    window.addEventListener('abe-session-expired', onExpired)
    return () => window.removeEventListener('abe-session-expired', onExpired)
  }, [])

  const selectPage = (id) => {
    setPage(id)
    const url = new URL(window.location.href)
    url.searchParams.set('page', id)
    url.searchParams.delete('task')
    window.history.replaceState({}, '', url)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleLogin = (me) => {
    setUser(me)
    setSessionMessage('')
    loadChatForUser(me?.username || me?.name || 'default')
  }

  const logout = async () => {
    try {
      await caApi.logout()
    } catch {
      /* 即使登出请求失败也回到登录页 */
    }
    setUser(null)
    setSessionMessage('')
  }

  if (checking) {
    return (
      <div className="auth-shell checking-shell">
        <div className="loading-box"><span className="spinner" /><span>正在检查登录状态…</span></div>
      </div>
    )
  }

  if (!user) {
    return <AuthPage onLogin={handleLogin} sessionMessage={sessionMessage} />
  }

  const current = NAV_ITEMS.find((item) => item.id === page) || NAV_ITEMS[0]

  return (
    <div className="app-shell">
      <Sidebar items={NAV_ITEMS} active={current.id} onSelect={selectPage} status={status} />
      <main className="main-shell">
        <TopBar page={current} status={status} loading={loadingStatus} onRefresh={refreshStatus} />
        <div className="content">
          <div className="account-bar">
            <div className="ca-account">
              <span className="account-avatar">{(user.username || user.name || 'U').slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{user.username || user.name || '已登录用户'}</strong>
                <p>{user.role === 'ADMIN' ? '管理员' : '普通用户'}</p>
              </div>
            </div>
            <button type="button" className="ghost-btn" onClick={logout}>退出登录</button>
          </div>

          {current.id === 'home' && <HomePage status={status} onNavigate={selectPage} />}
          {current.id === 'registry' && <RegistryPage user={user} />}
          {current.id === 'integration' && <IntegrationPage status={status} onNavigate={selectPage} />}
          {current.id === 'system' && <SystemPage status={status} error={statusError} loading={loadingStatus} onRefresh={refreshStatus} />}
          {current.id === 'history' && <HistoryPage />}
        </div>
      </main>
    </div>
  )
}