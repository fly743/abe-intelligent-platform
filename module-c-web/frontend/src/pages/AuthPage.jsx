import { useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Card, ResultBanner } from '../components/ui.jsx'

export default function AuthPage({ onLogin, sessionMessage }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ username: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const update = (key) => (event) => setForm({ ...form, [key]: event.target.value })

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    const username = form.username.trim()
    if (!username || !form.password) {
      setError('请填写用户名和密码。')
      return
    }
    if (mode === 'register' && form.password !== form.confirm) {
      setError('两次输入的密码不一致。')
      return
    }
    setBusy(true)
    try {
      if (mode === 'register') {
        await caApi.register({ username, password: form.password })
      }
      await caApi.login({ username, password: form.password })
      const me = await caApi.me()
      onLogin(me)
    } catch (failure) {
      setError(failure.message || '操作失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-visual">
        <div className="brand-mark large">ABE</div>
        <h1>ABE 智能开发平台</h1>
        <p>基于属性的加密 · 多插件联动 · 注册中心统一签发用户属性</p>
        <ul className="capability-list">
          <li><strong>联动工作台</strong><span>自然语言一次描述，自动调度问答、策略解析、代码生成与运行验证</span></li>
          <li><strong>注册中心属性</strong><span>属性申请、管理员审批与授权全流程留痕</span></li>
          <li><strong>集成测试分析</strong><span>功能、性能、安全与典型场景用例管理与报告导出</span></li>
        </ul>
      </div>

      <Card className="auth-card" title={mode === 'login' ? '登录账号' : '注册新账号'} desc="账号由 B 模块认证服务统一管理，登录后即可使用工作台。">
        {sessionMessage && <ResultBanner tone="warn" title={sessionMessage} />}
        {error && <ResultBanner tone="error" title="操作未完成" desc={error} />}
        <form className="ca-form" onSubmit={submit}>
          <label className="field">
            <span>用户名</span>
            <input value={form.username} onChange={update('username')} placeholder="请输入用户名" autoComplete="username" />
          </label>
          <label className="field">
            <span>密码</span>
            <input type="password" value={form.password} onChange={update('password')} placeholder="请输入密码" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {mode === 'register' && (
            <label className="field">
              <span>确认密码</span>
              <input type="password" value={form.confirm} onChange={update('confirm')} placeholder="再次输入密码" autoComplete="new-password" />
            </label>
          )}
          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={busy}>{busy ? '请稍候…' : (mode === 'login' ? '登录' : '注册并登录')}</button>
            <button type="button" className="ghost-btn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
              {mode === 'login' ? '没有账号？去注册' : '已有账号？去登录'}
            </button>
          </div>
        </form>
      </Card>
    </div>
  )
}