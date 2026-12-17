import { useEffect, useState } from 'react'
import type { CaTask } from './types'

type User = { id: number; username: string; role: 'ADMIN' | 'USER' }
type Result = { outcome: string; message: string; policy: string; attributes: string[]; ciphertext: string; recovered: string | null; javaSource: string; sandbox: { compilation: string; execution: string; outcome: string; cleanup: string; message: string } }

/** 保留 HTTP 状态，区分会话失效、任务失效与服务连接故障。 */
class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** 统一报告代理或后端不可达，不将连接失败误判为未登录。 */
async function connect(path: string, init?: RequestInit) {
  try { return await fetch(path, { ...init, credentials: 'same-origin' }) }
  catch { throw new ApiError(0, '无法连接 B 服务，请检查 8081 服务及工作台代理，然后重试。') }
}

/** 写操作先取得当前会话的 CSRF token；不持久保存口令、Cookie 或私钥。 */
async function api<T>(path: string, data?: unknown, form = false): Promise<T> {
  const headers: Record<string, string> = {}
  if (data !== undefined) {
    const response = await connect('/api/auth/csrf')
    if (!response.ok) throw new ApiError(response.status, '无法获取 CSRF token，请检查 B 服务（8081）后重试。')
    const csrf = await response.json()
    headers[csrf.headerName] = csrf.token
    headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json'
  }
  const response = await connect(path, {
    method: data === undefined ? 'GET' : 'POST', headers, credentials: 'same-origin',
    body: data === undefined ? undefined : form ? new URLSearchParams(data as Record<string, string>) : JSON.stringify(data),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status,
    response.status === 502 || response.status === 504 ? 'B 服务暂不可用，请启动 8081 服务并检查代理。' :
    body.message ?? body.detail ?? body.error ?? `请求失败：${response.status}`)
  return body as T
}

/** DSH 链接与工作台输入都进入同一条登录、授权和执行链路。 */
export default function CaWorkbench({ incoming, onAuth }: { incoming?: CaTask; onAuth: (value: boolean) => void }) {
  const [user, setUser] = useState<User | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [attributes, setAttributes] = useState<string[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [target, setTarget] = useState('')
  const [grants, setGrants] = useState('')
  const [policy, setPolicy] = useState('')
  const [task, setTask] = useState<CaTask | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [backend, setBackend] = useState('尚未检查')
  const [now, setNow] = useState(Date.now())

  /** 清除上一账号的页面数据，避免会话过期后继续展示旧结果。 */
  function clearSession() {
    setUser(null); setAttributes([]); setUsers([]); setTarget(''); setGrants(''); setTask(null); setResult(null); onAuth(false)
  }

  /** 刷新已登录账号和授权属性，同时载入 DSH 链接携带的待确认任务。 */
  async function refresh(loadLink = false) {
    const current = await api<User>('/api/auth/me')
    setBackend('B 接口可达（不代表密钥或 Docker 已就绪）')
    setUser(current); onAuth(true)
    setAttributes(await api<string[]>('/api/ca/attributes/me'))
    if (current.role === 'ADMIN') setUsers(await api<User[]>('/api/ca/admin/users'))
    const id = new URLSearchParams(window.location.search).get('task')
    if (id && loadLink) {
      try { setTask(await api<CaTask>(`/api/ca/tasks/${encodeURIComponent(id)}`)); setResult(null) }
      catch (error) { setTask(null); setResult(null); throw error }
    }
  }
  useEffect(() => { action(() => refresh(true)) }, [])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => { if (incoming) { setTask(incoming); setResult(null) } }, [incoming])

  /** 统一管理按钮忙碌状态与业务错误，避免重复提交。 */
  async function action(work: () => Promise<void>) {
    if (busy) return
    setBusy(true); setMessage('')
    try { await work() } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSession(); setBackend('B 接口可达，请登录')
      }
      if (error instanceof ApiError && [0, 502, 504].includes(error.status)) setBackend('B 服务连接失败')
      if (error instanceof ApiError && error.status === 404) { setTask(null); setResult(null) }
      setMessage(error instanceof Error ? error.message : '操作失败')
    }
    finally { setBusy(false) }
  }
  /** 使用普通表单提交登录；Session Cookie 由浏览器管理，成功后立即清空密码输入。 */
  async function login() {
    await api('/api/auth/login', { username, password }, true)
    setPassword('')
    await refresh(true)
  }

  /** 将管理员手动输入的属性交给后端校验并增量授予，不从任务策略自动授权。 */
  async function grantAttributes() {
    const names = grants.split(/[,，]/).map(x => x.trim()).filter(Boolean)
    if (!target || !names.length) throw new Error('请选择用户并输入至少一个属性。')
    const recipient = users.find(u => String(u.id) === target)
    await api('/api/ca/admin/attributes/grant', { userId: Number(target), attributes: names })
    setGrants('')
    setMessage(`已向 ${recipient?.username ?? target} 授予属性：${names.join('、')}。请目标用户在自己的登录窗口刷新属性；已有执行结果时需创建新任务。`)
    setAttributes(await api<string[]>('/api/ca/attributes/me'))
  }

  return <section className="card ca-panel">
    <h2>CA 可信授权工作台</h2>
    <p role="status">后端：{backend}。Docker：{result ? result.sandbox.outcome : '尚未执行，状态未知'}。</p>
    <p className="muted">① 登录 → ② 管理员授权、用户刷新属性 → ③ 创建或载入任务 → ④ 确认执行 → ⑤ 分别查看后端与 Docker 结果</p>
    <button disabled={busy} onClick={() => action(() => refresh(true))}>重新连接并载入链接任务</button>
    <p className="muted">注册只创建普通账号，不自动授予属性，也无需填写属性申请。加解密所用属性由管理员核实身份后手动授予。请勿提交敏感明文；演示任务 30 分钟过期，服务重启后清空。</p>
    {!user ? <div className="ca-row">
      <label>账号 <input autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>
      <label>密码 <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <button disabled={busy} onClick={() => action(login)}>登录</button>
      <button disabled={busy} onClick={() => action(async () => {
        await api('/api/auth/register', { username, password }); setPassword(''); setMessage('注册成功，请登录。加解密前请将用户名告知管理员，由管理员核实身份并授予属性；授权后点击“刷新属性及用户列表”继续。无需重复注册。')
      })}>注册普通用户</button>
    </div> : <>
      <div className="ca-row"><strong>{user.username}（{user.role}）</strong>
        <button disabled={busy} onClick={() => action(() => refresh())}>刷新属性及用户列表</button>
        <button disabled={busy} onClick={() => action(async () => {
          await api('/api/auth/logout', {}); clearSession(); setPassword(''); setMessage('已退出，可登录其他演示账号。')
        })}>退出</button>
      </div>
      <p>CA 已授权属性：{attributes.length ? attributes.join('、') : '暂无（账号可正常使用，加解密执行尚需授权）'}</p>
      {!attributes.length && <div className="clarify">
        <strong>如何获得加解密属性</strong>
        <p>将用户名 {user.username} 告知管理员。管理员在自己的登录窗口选择该用户、手动输入已核实的属性并授予，然后你点击“刷新属性及用户列表”。尚未执行且未过期的任务可以继续确认，已执行任务需重新创建。</p>
        <p className="muted">单机演示时，管理员请使用另一浏览器或隐私窗口登录此工作台；同一浏览器的普通标签页共用登录会话。知识库问答插件不要求 ABE 属性。</p>
      </div>}
      {user.role === 'ADMIN' && <div>
        <h3>管理员属性授予</h3>
        <p className="muted">先核实用户身份，再选择用户并手动输入属性；不按任务需要自动授予。新注册用户未出现在列表时，点击“刷新属性及用户列表”。</p>
        <div className="ca-row">
        <label>授权用户 <select value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">请选择用户</option>{users.map(u => <option key={u.id} value={u.id}>{u.username}</option>)}
        </select></label>
        <label>手动输入属性（逗号分隔）<input value={grants} onChange={e => setGrants(e.target.value)} placeholder="department_finance,position_manager" /></label>
        <button disabled={busy || !target || !grants.split(/[,，]/).some(x => x.trim())} onClick={() => action(grantAttributes)}>授予属性</button>
        </div>
        <p className="muted">属性区分大小写，必须与策略标识完全一致。每个属性为 1～64 位英文字母、数字、下划线或连字符，不能以连字符开头，不能是 AND/OR；每用户最多 64 个属性。本次操作只追加属性，已授予的同名属性不会重复添加，不会替换原有属性。</p>
      </div>}
      <div className="ca-row">
        <label>直接输入访问策略 <input value={policy} onChange={e => setPolicy(e.target.value)} placeholder="department_finance AND position_manager" /></label>
        <button disabled={busy || !policy.trim()} onClick={() => action(async () => {
          setTask(await api<CaTask>('/api/ca/tasks', { requirement: '工作台直接创建', policy, plaintext: 'demo' })); setResult(null)
        })}>创建演示任务</button>
      </div>
      <p className="muted">自然语言需求可使用下方输入区；DSH 链接中的任务会在登录后自动载入。</p>
      {task && <div>
        <h3>{result ? '已执行任务' : '待确认任务'}</h3><p>任务编号：{task.id}</p><p>{task.requirement}</p><pre className="policy">{task.policy}</pre>
        <p>本次演示明文：{task.plaintext || '（空字符串）'}</p>
        <p className="muted">到期：{new Date(task.expiresAt).toLocaleString()}。确认执行后绑定当前账号。</p>
        {now >= Date.parse(task.expiresAt) && <p className="error">任务已到期，请重新创建；DSH 任务请返回 DSH 创建新任务。</p>}
        {!attributes.length && <p className="clarify">任务已载入，尚未执行。请按上方说明由管理员授予属性，再刷新；任务过期后需要重新创建。</p>}
        <button className="primary" disabled={busy || !attributes.length || now >= Date.parse(task.expiresAt)} onClick={() => action(async () => {
          setResult(await api<Result>(`/api/ca/tasks/${encodeURIComponent(task.id)}/execute`, {}))
        })}>{busy ? '处理中…' : result ? '读取本任务缓存结果' : '确认以我的 CA 授权属性执行'}</button>
        <p className="muted">同一任务重复确认返回首次结果。授权发生变化后，请创建新任务演示。</p>
      </div>}
      {result && <div>
        <h3>后端：{result.outcome === 'SUCCESS' ? '授权解密成功' : '属性不满足策略'}（{result.outcome}）</h3>
        <p>{result.message}</p><p>本次真实授权属性：{result.attributes.join('、')}</p>
        {result.recovered !== null && <p>恢复的演示明文：{result.recovered}</p>}
        <details><summary>查看业务密文（Base64）</summary><pre className="code">{result.ciphertext}</pre></details>
        <details><summary>查看 CA 授权的 Java 示例源码</summary><pre className="code">{result.javaSource}</pre></details>
        <p>Docker 编译：{result.sandbox.compilation}；运行：{result.sandbox.execution}；清理：{result.sandbox.cleanup}</p>
        <p>沙箱结果：{result.sandbox.outcome}；{result.sandbox.message}</p>
        <p className="muted">后端结果与沙箱结果分别记录；仅沙箱 SUCCESS 才表示生成源码编译运行成功。源码不含密钥，单独下载后还需可信的运行时输入。</p>
      </div>}
    </>}
    {message && <p role="status" className="ca-message">{message}</p>}
  </section>
}
