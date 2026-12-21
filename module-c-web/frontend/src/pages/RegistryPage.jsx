import { useCallback, useEffect, useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Card, Badge, ResultBanner, EmptyState } from '../components/ui.jsx'

const STATUS_LABEL = { PENDING: '待审批', APPROVED: '已批准', REJECTED: '已拒绝' }
const STATUS_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' }

export default function RegistryPage({ user }) {
  const isAdmin = user?.role === 'ADMIN'
  const [tab, setTab] = useState('mine')

  return (
    <div className="page-stack">
      <Card
        title="注册中心属性"
        desc="用户属性由注册中心统一签发并供 B 模块校验：你可以申请属性、查看申请进度；管理员负责审批属性申请和维护用户授权。"
      >
        <div className="tab-bar">
          <button className={`tab-btn ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>我的属性与申请</button>
          {isAdmin && <button className={`tab-btn ${tab === 'review' ? 'active' : ''}`} onClick={() => setTab('review')}>属性申请审批</button>}
          {isAdmin && <button className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>用户授权管理</button>}
        </div>
      </Card>

      {tab === 'mine' && <MyAttributesAndRequests />}
      {tab === 'review' && isAdmin && <AttributeReview />}
      {tab === 'users' && isAdmin && <UserGrants />}
    </div>
  )
}

/* ------------------------------ 我的属性与申请 ------------------------------ */

function MyAttributesAndRequests() {
  const [attributes, setAttributes] = useState([])
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ attributes: '', reason: '' })
  const [banner, setBanner] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [attrs, list] = await Promise.all([caApi.attributes(), caApi.myRequests()])
      setAttributes(Array.isArray(attrs) ? attrs : [])
      setRequests(Array.isArray(list) ? list : [])
    } catch (failure) {
      setError(failure.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const hasPending = requests.some((item) => item.status === 'PENDING')

  const submit = async (event) => {
    event.preventDefault()
    const attributesList = form.attributes.split(/[,，、\s]+/).map((item) => item.trim()).filter(Boolean)
    if (!attributesList.length) {
      setBanner({ tone: 'error', title: '请填写要申请的属性', desc: '多个属性用逗号分隔，例如：student, xidian' })
      return
    }
    setSubmitting(true)
    setBanner(null)
    try {
      await caApi.requestAttributes({ attributes: attributesList, reason: form.reason.trim() })
      setBanner({ tone: 'success', title: '属性申请已提交', desc: '等待管理员审批，通过后属性会统一签发并同步到 B 模块。' })
      setForm({ attributes: '', reason: '' })
      await load()
    } catch (failure) {
      setBanner({ tone: 'error', title: '提交失败', desc: failure.message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <Card
        title="我已获得授权的属性"
        desc="这些属性会作为执行 ABE 任务时的真实用户属性参与策略匹配。"
        extra={<button type="button" className="ghost-btn" onClick={load} disabled={loading}>{loading ? '刷新中…' : '刷新'}</button>}
      >
        {error && <ResultBanner tone="error" title="加载失败" desc={error} />}
        {!error && loading && <p className="muted-text">正在读取授权属性…</p>}
        {!error && !loading && attributes.length === 0 && <p className="muted-text">暂无授权属性，可在下方提交申请。</p>}
        {!error && attributes.length > 0 && (
          <div className="attr-chips">
            {attributes.map((item) => <span className="attr-chip" key={item}>{item}</span>)}
          </div>
        )}
      </Card>

      <Card title="提交属性申请" desc="属性名使用英文标识（如 student、xidian、hospital_a），多个用逗号分隔。">
        {banner && <ResultBanner {...banner} />}
        {hasPending && <ResultBanner tone="warn" title="已有一条申请正在审批中" desc="审批完成前暂不能重复提交新的申请。" />}
        <form className="ca-form" onSubmit={submit}>
          <label className="field">
            <span>申请属性</span>
            <input
              value={form.attributes}
              onChange={(event) => setForm({ ...form, attributes: event.target.value })}
              placeholder="例如：student, xidian"
              disabled={hasPending}
            />
          </label>
          <label className="field">
            <span>申请理由</span>
            <input
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
              placeholder="例如：课程项目演示需要"
              disabled={hasPending}
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={submitting || hasPending}>
              {submitting ? '提交中…' : '提交申请'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="我的申请记录" desc="审批通过的属性以管理员正式签发的结果为准。">
        {requests.length === 0 && <EmptyState title="暂无申请记录" desc="提交申请后会显示在这里。" icon="申" />}
        {requests.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>申请属性</th><th>理由</th><th>状态</th><th>正式签发属性</th><th>审批意见</th></tr>
              </thead>
              <tbody>
                {requests.map((item) => (
                  <tr key={item.id}>
                    <td>{(item.attributes || []).join('、')}</td>
                    <td>{item.reason || '—'}</td>
                    <td><Badge tone={STATUS_TONE[item.status] || 'blue'}>{STATUS_LABEL[item.status] || item.status}</Badge></td>
                    <td>{item.status === 'APPROVED' ? (item.grantedAttributes ?? item.attributes ?? []).join('、') : '—'}</td>
                    <td>{item.note || item.reviewNote || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}

/* ------------------------------ 管理员：审批申请 ------------------------------ */

function AttributeReview() {
  const [requests, setRequests] = useState([])
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [granted, setGranted] = useState('')
  const [loading, setLoading] = useState(true)
  const [banner, setBanner] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await caApi.pendingRequests()
      const pending = Array.isArray(list) ? list : []
      setRequests(pending)
      setSelected((previous) => pending.find((item) => item.id === previous?.id) || pending[0] || null)
    } catch (failure) {
      setBanner({ tone: 'error', title: '加载待审批申请失败', desc: failure.message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (selected) {
      setGranted((selected.attributes || []).join(', '))
      setNote('')
    }
  }, [selected?.id])

  const review = async (decision) => {
    if (!selected) return
    if (decision === 'REJECTED' && !note.trim()) {
      setBanner({ tone: 'error', title: '请填写拒绝理由', desc: '拒绝属性申请时必须写明审批意见。' })
      return
    }
    setSubmitting(true)
    setBanner(null)
    try {
      const attributes = granted.split(/[,，、\s]+/).map((item) => item.trim()).filter(Boolean)
      await caApi.reviewRequest(selected.id, {
        decision,
        note: note.trim(),
        attributes: decision === 'APPROVED' ? attributes : (selected.attributes || [])
      })
      setBanner({ tone: 'success', title: decision === 'APPROVED' ? '已批准并签发属性' : '已拒绝该申请', desc: decision === 'APPROVED' ? `正式签发属性：${attributes.join('、') || '—'}` : '申请人可在「我的申请记录」中看到结果。' })
      await load()
    } catch (failure) {
      setBanner({ tone: 'error', title: '审批失败', desc: failure.message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <Card title="待审批的属性申请" desc="审批通过时可按需要修订正式签发属性；被拒绝的申请不会写入注册中心。" extra={<button type="button" className="ghost-btn" onClick={load} disabled={loading}>{loading ? '刷新中…' : '刷新'}</button>}>
        {banner && <ResultBanner {...banner} />}
        {!loading && requests.length === 0 && <EmptyState title="暂无待审批申请" desc="用户提交属性申请后会出现在这里。" icon="审" />}
        {requests.length > 0 && (
          <div className="history-list">
            {requests.map((item) => (
              <button key={item.id} type="button" className={`history-item ${selected?.id === item.id ? 'active' : ''}`} onClick={() => setSelected(item)}>
                <div className="history-item-head">
                  <strong>{item.username || item.userId || `用户 ${item.userId}`}</strong>
                  <Badge tone="amber">待审批</Badge>
                </div>
                <p>申请属性：{(item.attributes || []).join('、')}</p>
                <p>理由：{item.reason || '—'}</p>
              </button>
            ))}
          </div>
        )}
      </Card>

      {selected && (
        <Card title={`审批：${selected.username || selected.userId || selected.id}`} desc="确认后注册中心会按正式属性签发，用户即可用这些属性执行 ABE 任务。">
          <form className="ca-form" onSubmit={(event) => event.preventDefault()}>
            <label className="field">
              <span>正式签发属性（可修订）</span>
              <input value={granted} onChange={(event) => setGranted(event.target.value)} placeholder="student, xidian" />
            </label>
            <label className="field">
              <span>审批意见（拒绝时必填）</span>
              <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="填写审批说明" />
            </label>
            <div className="form-actions">
              <button type="button" className="primary-btn" disabled={submitting} onClick={() => review('APPROVED')}>{submitting ? '处理中…' : '批准并签发'}</button>
              <button type="button" className="ghost-btn danger" disabled={submitting} onClick={() => review('REJECTED')}>拒绝申请</button>
            </div>
          </form>
        </Card>
      )}
    </>
  )
}

/* ------------------------------ 管理员：用户授权管理 ------------------------------ */

function UserGrants() {
  const [users, setUsers] = useState([])
  const [userId, setUserId] = useState('')
  const [attributes, setAttributes] = useState([])
  const [granting, setGranting] = useState('')
  const [banner, setBanner] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    caApi.users().then((list) => {
      const safe = Array.isArray(list) ? list : []
      setUsers(safe)
      if (safe.length) setUserId((previous) => previous || String(safe[0].id ?? safe[0].userId ?? ''))
    }).catch((failure) => setBanner({ tone: 'error', title: '加载用户列表失败', desc: failure.message }))
  }, [])

  const loadUserAttributes = useCallback(async (id) => {
    if (!id) return
    setLoading(true)
    try {
      const list = await caApi.userAttributes(id)
      setAttributes(Array.isArray(list) ? list : [])
    } catch (failure) {
      setBanner({ tone: 'error', title: '加载用户属性失败', desc: failure.message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadUserAttributes(userId) }, [userId, loadUserAttributes])

  const grant = async () => {
    const attributesList = granting.split(/[,，、\s]+/).map((item) => item.trim()).filter(Boolean)
    if (!userId || !attributesList.length) {
      setBanner({ tone: 'error', title: '请选择用户并填写属性', desc: '多个属性用逗号分隔。' })
      return
    }
    try {
      await caApi.grant({ userId, attributes: attributesList })
      setBanner({ tone: 'success', title: '授权成功', desc: `已为用户授予：${attributesList.join('、')}` })
      setGranting('')
      await loadUserAttributes(userId)
    } catch (failure) {
      setBanner({ tone: 'error', title: '授权失败', desc: failure.message })
    }
  }

  const revoke = async (attribute) => {
    if (!window.confirm(`确认收回用户 ${userId} 的属性「${attribute}」吗？`)) return
    try {
      const remaining = await caApi.revoke({ userId, attribute })
      setAttributes(Array.isArray(remaining) ? remaining : [])
      setBanner({ tone: 'success', title: '已收回属性', desc: `属性「${attribute}」已从该用户移除。` })
    } catch (failure) {
      setBanner({ tone: 'error', title: '收回失败', desc: failure.message })
    }
  }

  const currentUserId = users.find((item) => String(item.id ?? item.userId ?? '') === String(userId))?.id ?? users.find((item) => String(item.id ?? item.userId ?? '') === String(userId))?.userId ?? userId

  return (
    <>
      <Card title="用户属性授权" desc="直接为用户授予或收回属性，效果等同于注册中心签发。">
        {banner && <ResultBanner {...banner} />}
        <div className="ca-form">
          <label className="field">
            <span>选择用户</span>
            <select value={userId} onChange={(event) => setUserId(event.target.value)}>
              {users.map((item) => {
                const id = String(item.id ?? item.userId ?? item.username ?? '')
                return <option key={id} value={id}>{item.username || item.name || '用户'}（{item.role || 'USER'}）</option>
              })}
            </select>
          </label>
          <div className="field">
            <span>该用户当前属性</span>
            {loading && <p className="muted-text">加载中…</p>}
            {!loading && attributes.length === 0 && <p className="muted-text">暂无属性</p>}
            {!loading && attributes.length > 0 && (
              <div className="attr-chips">
                {attributes.map((item) => (
                  <span className="attr-chip removable" key={item}>
                    {item}
                    <button type="button" onClick={() => revoke(item)} title="收回该属性">×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card title="授予新属性" desc="属性名使用英文标识，多个用逗号分隔。">
        <div className="ca-form">
          <label className="field">
            <span>属性列表</span>
            <input value={granting} onChange={(event) => setGranting(event.target.value)} placeholder="例如：student, xidian" />
          </label>
          <div className="form-actions">
            <button type="button" className="primary-btn" onClick={grant}>确认授予</button>
          </div>
        </div>
        {currentUserId !== null && <p className="muted-text">当前操作用户：{currentUserId}</p>}
      </Card>
    </>
  )
}