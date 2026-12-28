import { useCallback, useEffect, useState } from 'react'
import { abeApi, setCurrentUsername } from './api/abeApi.js'
import { caApi } from './api/caApi.js'
import Sidebar from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import HomePage from './pages/HomePage.jsx'
import RegistryPage from './pages/RegistryPage.jsx'
import IntegrationPage from './pages/IntegrationPage.jsx'
import SystemPage from './pages/SystemPage.jsx'
import HistoryPage from './pages/HistoryPage.jsx'
import SharedCiphertextsPage from './pages/SharedCiphertextsPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import { loadChatForUser } from './store/chatStore.js'
import { featureEnabled, harnessAvailable, harnessFeatureState } from './lib/status.js'

const NAV_ITEMS = [
  { id: 'home', icon: 'home', label: '联动工作台', title: '联动工作台', desc: '由 Harness 工作台插件链接进入；支持直接进入空白工作台提问，或载入 runId 后继续操作', feature: 'dispatch' },
  { id: 'registry', icon: 'registry', label: '注册中心属性', title: '注册中心属性', desc: '查看已授权属性、提交属性申请；管理员可审批申请并管理用户授权', feature: 'registry' },
  { id: 'ciphertexts', icon: 'ciphertexts', label: '共享密文区', title: '共享密文区', desc: '浏览已发布的加密资料，复制密文 ID 后回到 DSH 发起解密' },
  { id: 'integration', icon: 'test', label: '集成测试分析', title: '集成测试分析', desc: '功能、性能、安全与典型场景用例的执行记录和测试报告' },
  { id: 'system', icon: 'system', label: '系统状态监控', title: '系统状态监控', desc: '分别查看 Harness 插件启用状态、Java 依赖服务健康与请求链路' },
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
    setCurrentUsername(user?.username || user?.name || '')
  }, [user])

  useEffect(() => {
    let cancelled = false
    caApi.me()
      .then((me) => {
        if (cancelled) return
        setUser(me)
        loadChatForUser(me?.username || me?.name || 'default')
      })
      .catch(() => { if (!cancelled) setUser(null) })
      .finally(() => { if (!cancelled) setChecking(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!user) return undefined
    refreshStatus()
    const timer = setInterval(refreshStatus, 15000)
    return () => clearInterval(timer)
  }, [user, refreshStatus])

  useEffect(() => {
    const onExpired = () => {
      loadChatForUser('')
      setCurrentUsername('')
      setUser(null)
      setSessionMessage('登录状态已失效，请重新登录。')
    }
    window.addEventListener('abe-session-expired', onExpired)
    return () => window.removeEventListener('abe-session-expired', onExpired)
  }, [])

  const selectPage = (id) => {
    const item = NAV_ITEMS.find((nav) => nav.id === id)
    if (item?.feature && !featureEnabled(status, item.feature)) return
    setPage(id)
    const url = new URL(window.location.href)
    url.searchParams.set('page', id)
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
    loadChatForUser('')
    setCurrentUsername('')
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
  const homeBlocked = current.id === 'home' && !!status && !featureEnabled(status, 'dispatch')
  const harnessState = harnessAvailable(status) ? harnessFeatureState(status, 'workbench') : null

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

          {current.id === 'home' && !homeBlocked && <HomePage status={status} onNavigate={selectPage} />}
          {current.id === 'home' && homeBlocked && (
            <div className="card">
              <h3>联动工作台入口已关闭</h3>
              <p className="muted-text">
                {harnessState === 'disabled' || harnessState === 'not_loaded'
                  ? 'DeepSeek Harness profile 中未启用 Web 展示插件（abe-workbench），因此工作台入口不可用。'
                  : '当前无法确认 Harness 插件状态或依赖服务未就绪，工作台入口暂不可用。请前往「系统状态监控」查看详情。'}
              </p>
              <button type="button" className="primary-btn" onClick={() => selectPage('system')}>查看系统状态</button>
            </div>
          )}
          {current.id === 'registry' && <RegistryPage user={user} />}
          {current.id === 'ciphertexts' && <SharedCiphertextsPage />}
          {current.id === 'integration' && <IntegrationPage status={status} onNavigate={selectPage} />}
          {current.id === 'system' && <SystemPage status={status} error={statusError} loading={loadingStatus} onRefresh={refreshStatus} />}
          {current.id === 'history' && <HistoryPage />}
        </div>
      </main>
    </div>
  )
}
