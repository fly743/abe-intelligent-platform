import { useEffect, useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Badge, Card, ResultBanner } from '../components/ui.jsx'

const statuses = {
  PENDING: { label: '待审批', tone: 'blue' },
  APPROVED: { label: '已批准', tone: 'green' },
  REJECTED: { label: '已拒绝', tone: 'red' }
}

export function AttributeRequestsPage() {
  const [requests, setRequests] = useState([])
  const [input, setInput] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(true)
  const [feedback, setFeedback] = useState(null)
  const attributes = input.split(/[,，]/).map((name) => name.trim()).filter(Boolean)
  const hasPending = requests.some((item) => item.status === 'PENDING')

  /** 查看当前登录用户自己的申请和审批状态。 */
  async function refresh() {
    setBusy(true)
    setFeedback(null)
    try {
      setRequests(await caApi.myRequests())
    } catch (error) {
      setFeedback({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { refresh() }, [])

  async function submit(event) {
    event.preventDefault()
    if (busy || hasPending || !attributes.length || !reason.trim()) return
    setBusy(true)
    setFeedback(null)
    try {
      const created = await caApi.requestAttributes({ attributes, reason: reason.trim() })
      setRequests((previous) => [created, ...previous].slice(0, 50))
      setInput('')
      setReason('')
      setFeedback({ tone: 'success', title: '申请已提交，等待管理员审批' })
    } catch (error) {
      setFeedback({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="result-stack">
      <Card title="申请加解密属性" desc="填写所需业务属性和用途。可以用中文描述，管理员审核时会填写正式属性名。">
        <form className="ca-form" onSubmit={submit}>
          <label className="field">所需属性（逗号分隔）
            <input required value={input} onChange={(e) => setInput(e.target.value)}
              placeholder="例如：财务部, 经理" />
          </label>
          <label className="field">申请理由
            <textarea required rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="说明业务用途及管理员可核实的信息" />
          </label>
          <div><button className="primary-btn" disabled={busy || hasPending || !attributes.length || !reason.trim()}>提交申请</button></div>
          {hasPending && <p>已有一条待审批申请，请等待管理员处理。</p>}
          {feedback && <ResultBanner {...feedback} />}
        </form>
      </Card>
      <Card title="我的申请" extra={<button type="button" className="ghost-btn" disabled={busy} onClick={refresh}>刷新状态</button>}>
        {!busy && !requests.length && <p>暂无申请记录。</p>}
        {requests.map((item) => (
          <div className="result-section" key={item.id}>
            <h3>申请属性：{item.attributes.join('、')} <Badge tone={statuses[item.status].tone}>{statuses[item.status].label}</Badge></h3>
            <p>{item.reason}</p>
            <p>提交于 {new Date(item.createdAt).toLocaleString()}</p>
            {item.reviewNote && <p>审批意见：{item.reviewNote}</p>}
            {item.status === 'APPROVED' && <>
              <p>实际下发属性：{(item.grantedAttributes ?? item.attributes).join('、')}</p>
              <p>可返回代码验证页刷新属性并继续任务。</p>
            </>}
          </div>
        ))}
      </Card>
    </div>
  )
}

export function AttributeReviewPage() {
  const [requests, setRequests] = useState([])
  const [selected, setSelected] = useState(null)
  const [grantInput, setGrantInput] = useState('')
  const grantNames = grantInput.split(/[,，]/).map((name) => name.trim()).filter(Boolean)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(true)
  const [feedback, setFeedback] = useState(null)

  async function refresh() {
    setBusy(true)
    setFeedback(null)
    try {
      setRequests(await caApi.pendingRequests())
      setSelected(null)
      setGrantInput('')
      setNote('')
    } catch (error) {
      setFeedback({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { refresh() }, [])

  /** 提交管理员确认的正式属性，B 校验后写入授权。 */
  async function decide(decision) {
    if (busy || !selected || (decision === 'REJECTED' && !note.trim())) return
    if (decision === 'APPROVED' && !grantNames.length) return
    setBusy(true)
    setFeedback(null)
    try {
      const reviewed = await caApi.reviewRequest(selected.id, {
        decision, note: note.trim(), attributes: decision === 'APPROVED' ? grantNames : undefined
      })
      setRequests((previous) => previous.filter((item) => item.id !== selected.id))
      setFeedback({
        tone: 'success',
        title: decision === 'APPROVED' ? '已批准并授予属性' : '已拒绝申请',
        desc: decision === 'APPROVED' ? (reviewed.grantedAttributes ?? grantNames).join('、') : undefined
      })
      setSelected(null)
      setGrantInput('')
      setNote('')
    } catch (error) {
      setFeedback({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="待审批的属性申请" desc="核对申请人身份与理由后，按访问策略填写实际下发的属性。"
      extra={<button type="button" className="ghost-btn" disabled={busy} onClick={refresh}>刷新列表</button>}>
      {!busy && !requests.length && <p>暂无待审批申请。</p>}
      <div className="result-stack">
        {requests.map((item) => (
          <div className="result-section" key={item.id}>
            <h3>{item.username} · 申请属性</h3>
            <p>{item.attributes.join('、')}</p>
            <p>{item.reason}</p>
            <p>提交于 {new Date(item.createdAt).toLocaleString()}</p>
            {selected?.id === item.id ? <>
              <label className="field">实际下发的属性（逗号分隔）
                <input value={grantInput} onChange={(e) => setGrantInput(e.target.value)}
                  placeholder="department_finance, position_manager" />
              </label>
              <p>属性名区分大小写，须与策略一致。用英文字母、数字、下划线或连字符填写。</p>
              <label className="field">审批意见（拒绝时必填）
                <textarea maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="form-actions">
                <button type="button" className="primary-btn" disabled={busy || !grantNames.length} onClick={() => decide('APPROVED')}>批准并授权</button>
                <button type="button" className="ghost-btn" disabled={busy || !note.trim()} onClick={() => decide('REJECTED')}>拒绝申请</button>
              </div>
            </> : <button type="button" className="ghost-btn" disabled={busy} onClick={() => {
              setSelected(item)
              setGrantInput(item.attributes.join(', '))
              setNote('')
              setFeedback(null)
            }}>审核</button>}
          </div>
        ))}
        {feedback && <ResultBanner {...feedback} />}
      </div>
    </Card>
  )
}
