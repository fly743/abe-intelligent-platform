import { useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Card, ResultBanner } from '../components/ui.jsx'

export default function AuthPage({ onLogin, sessionMessage }) {
  const [registering, setRegistering] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  /** 注册后回到登录表单，沿用地址栏任务链接。 */
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      const credentials = { username: username.trim(), password }
      if (registering) {
        await caApi.register(credentials)
        setRegistering(false)
        setMessage({ tone: 'success', title: '注册成功，请登录' })
      } else {
        await caApi.login(credentials)
        onLogin(await caApi.me())
      }
      setPassword('')
    } catch (error) {
      setMessage({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <Card title={registering ? '注册普通用户' : '登录 ABE 工作台'}>
        {message
          ? <ResultBanner {...message} />
          : sessionMessage && <ResultBanner tone="warn" title={sessionMessage} />}
        <form onSubmit={submit} className="ca-form">
          <label className="field">用户名
            <input required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="field">密码
            <input required type="password" autoComplete={registering ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {registering && <p>登录后可在工作台申请加解密属性，由管理员审核。</p>}
          <div className="form-actions">
            <button className="primary-btn" disabled={busy}>{registering ? '注册' : '登录'}</button>
            <button type="button" className="text-btn" disabled={busy} onClick={() => {
              setRegistering(!registering)
              setMessage(null)
              setPassword('')
            }}>{registering ? '返回登录' : '没有账号？去注册'}</button>
          </div>
        </form>
      </Card>
    </main>
  )
}
