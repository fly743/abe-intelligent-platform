import { useEffect, useState } from 'react'
import { caApi } from '../api/caApi.js'
import { Card, ResultBanner } from '../components/ui.jsx'

export default function RegistryPage() {
  const [users, setUsers] = useState([])
  const [target, setTarget] = useState('')
  const [currentAttributes, setCurrentAttributes] = useState(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const attributes = input.split(/[,，]/).map((name) => name.trim()).filter(Boolean)
  const recipient = users.find((user) => String(user.id) === target)

  async function run(action) {
    if (busy) return
    setBusy(true)
    setFeedback(null)
    try {
      await action()
    } catch (error) {
      setFeedback({ tone: 'error', title: error.message })
    } finally {
      setBusy(false)
    }
  }

  /** 刷新用户列表以及当前选中用户的有效授权。 */
  function refresh() {
    return run(async () => {
      const updated = await caApi.users()
      setUsers(updated)
      if (target && updated.some((user) => String(user.id) === target)) {
        setCurrentAttributes(await caApi.userAttributes(target))
      } else {
        setTarget('')
        setCurrentAttributes(null)
      }
    })
  }

  useEffect(() => { refresh() }, [])

  function selectUser(id) {
    setTarget(id)
    setInput('')
    setCurrentAttributes(null)
    run(async () => {
      if (id) setCurrentAttributes(await caApi.userAttributes(id))
    })
  }

  /** 由 B 校验管理员权限和属性名，并增量保存授权。 */
  async function grant(event) {
    event.preventDefault()
    if (busy || !recipient || !attributes.length) return
    await run(async () => {
      await caApi.grant({ userId: recipient.id, attributes })
      setInput('')
      setCurrentAttributes(null)
      try {
        setCurrentAttributes(await caApi.userAttributes(recipient.id))
      } catch (error) {
        setFeedback({ tone: 'warn', title: '属性已授予，列表刷新失败', desc: error.message })
        return
      }
      setFeedback({
        tone: 'success',
        title: `已向 ${recipient.username} 授予 ${attributes.join('、')}`,
        desc: '请用户在自己的会话中刷新属性。'
      })
    })
  }

  /** 删除管理员明确选中的属性，更新列表以反映 B 返回的实际授权。 */
  function revoke(attribute) {
    if (busy || !recipient || !window.confirm(`删除 ${recipient.username} 的属性 ${attribute}？`)) return
    run(async () => {
      const remaining = await caApi.revoke({ userId: recipient.id, attribute })
      setCurrentAttributes(remaining)
      setFeedback({
        tone: 'success',
        title: `已删除 ${recipient.username} 的属性 ${attribute}`,
        desc: '请用户刷新自己的属性。已执行过的任务需要重新提交需求。'
      })
    })
  }

  return (
    <Card title="用户授权" desc="选择用户后可添加或删除属性。属性名区分大小写，须与访问策略一致。">
      <form onSubmit={grant} className="ca-form">
        <label className="field">授权用户
          <select required value={target} disabled={busy} onChange={(e) => selectUser(e.target.value)}>
            <option value="">请选择用户</option>
            {users.map((user) => <option key={user.id} value={user.id}>{user.username}</option>)}
          </select>
        </label>
        {recipient && <section aria-label="当前已授权属性">
          <strong>当前已授权属性</strong>
          {currentAttributes === null ? <p>{busy ? '正在读取属性…' : '请刷新列表读取属性。'}</p>
            : currentAttributes.length ? <div className="form-actions">
              {currentAttributes.map((attribute) => (
                <button key={attribute} type="button" className="ghost-btn" disabled={busy}
                  onClick={() => revoke(attribute)}>删除 {attribute}</button>
              ))}
            </div> : <p>该用户暂无授权属性。</p>}
        </section>}
        <label className="field">新增属性（多个属性用逗号分隔）
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="department_finance,position_manager" />
        </label>
        <div className="form-actions">
          <button className="primary-btn" disabled={busy || !recipient || !attributes.length}>添加属性</button>
          <button type="button" className="ghost-btn" disabled={busy} onClick={refresh}>刷新列表</button>
        </div>
        {feedback && <ResultBanner {...feedback} />}
      </form>
    </Card>
  )
}
