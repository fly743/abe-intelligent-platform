import { useEffect, useRef, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { caApi } from '../api/caApi.js'
import { Card, CodeBlock, EmptyState, Loading, ResultBanner } from '../components/ui.jsx'

export default function CodeGenPage({ taskId, onTaskUnavailable, onRequestAttributes }) {
  const [prompt, setPrompt] = useState('')
  const [turns, setTurns] = useState([])
  const [pendingRequirement, setPendingRequirement] = useState('')
  const input = useRef(null)
  const chatLog = useRef(null)
  const latestTurn = useRef(null)
  const [attributes, setAttributes] = useState(null)
  const [task, setTask] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const activeTask = task?.id === taskId ? task : null

  useEffect(() => {
    let current = true
    setTask(null)
    setResult(null)
    setLoadError('')
    if (taskId) caApi.task(taskId).then((value) => {
      if (current) setTask(value)
    }).catch((failure) => {
      if (!current) return
      if (failure.status === 404) {
        onTaskUnavailable()
      } else {
        setLoadError(failure.message)
      }
    })
    return () => { current = false }
  }, [taskId, onTaskUnavailable])

  /** 串行处理需求提交、属性刷新和任务执行。 */
  async function run(label, action) {
    if (busy) return
    setBusy(label)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy('')
    }
  }

  async function refreshAttributes() {
    setAttributes(await caApi.attributes())
  }

  useEffect(() => { run('正在查询属性…', refreshAttributes) }, [])

  useEffect(() => {
    const log = chatLog.current
    const reply = latestTurn.current
    if (log && reply) {
      log.scrollTop += reply.getBoundingClientRect().top - log.getBoundingClientRect().top - 14
    }
  }, [turns])

  function newRequirement() {
    setPendingRequirement('')
    setPrompt('')
    input.current?.focus()
  }

  /** 解析需求，并通过 CA 使用当前会话的授权属性执行。 */
  function sendRequirement(event) {
    event.preventDefault()
    const text = prompt.trim()
    if (!text || busy) return
    const requirement = pendingRequirement
      ? `${pendingRequirement}\n补充说明：${text}`
      : text
    const id = Date.now()
    setPrompt('')
    setTurns((previous) => [...previous, { id, text }])
    run('正在解析需求…', async () => {
      try {
        const response = await abeApi.dispatch({ prompt: requirement, plugin: 'auto' })
        const data = response.data ?? response
        if (data.success === false || data.stage === 'error') {
          throw new Error(data.gatewayResponse?.error || data.gatewayResponse?.message || data.message || '需求解析失败，请检查编排服务。')
        }
        const questions = data.stage === 'clarify' ? (data.questions ?? []) : []
        const created = data.codegen?.task
        const answer = data.qa?.answer || data.plan?.explanation || ''
        const citations = data.qa?.citations ?? []
        let reply = ''
        if (questions.length) {
          reply = '请补充以下信息。'
        } else if (!created?.id && !answer && !data.codegen?.error) {
          reply = '未生成任务，请说明希望谁可以解密以及访问条件。'
        }
        setPendingRequirement(questions.length ? requirement : '')
        setTurns((previous) => previous.map((turn) => turn.id === id
          ? { ...turn, answer, citations, reply, questions, taskError: data.codegen?.error, complete: true }
          : turn))
        if (created?.id && data.stage !== 'clarify') {
          setBusy('正在执行加解密与 Docker 验证…')
          try {
            const execution = await caApi.execute(created.id)
            setTurns((previous) => previous.map((turn) => turn.id === id
              ? { ...turn, execution }
              : turn))
          } catch (failure) {
            setTurns((previous) => previous.map((turn) => turn.id === id
              ? { ...turn, reply: failure.message, failed: true }
              : turn))
          }
        }
      } catch (failure) {
        setPrompt(text)
        setTurns((previous) => previous.map((turn) => turn.id === id
          ? { ...turn, reply: failure.message, failed: true }
          : turn))
      }
    })
  }

  return (
    <div className="result-stack">
      <div className="page-grid two-col">
        <Card title="描述加解密需求" desc="用自然语言说明哪些人可以解密。提交后会解析策略，并以当前账号的授权属性执行演示。请使用非敏感明文。">
          <form className="chat-input-area" onSubmit={sendRequirement}>
            <textarea ref={input} rows={5} aria-label="加解密需求" value={prompt} disabled={!!busy}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder={pendingRequirement ? '补充 ABE 的追问信息' : '例如：只有 A 医院的医生才能解密示例病历。'} />
            <div className="form-actions">
              <button className="primary-btn" disabled={!!busy || !prompt.trim()}>
                {pendingRequirement ? '提交补充并执行' : '提交并执行演示'}
              </button>
              {pendingRequirement && <button type="button" className="ghost-btn" disabled={!!busy}
                onClick={newRequirement}>开始新需求</button>}
            </div>
          </form>
        </Card>
        <Card title="ABE 回答">
          {!activeTask && turns.length === 0 && (
            taskId && loadError ? <div role="alert">
              <EmptyState title="无法打开链接任务" desc={loadError} />
            </div> : taskId ? <div role="status">
              <Loading text="正在读取链接任务…" />
            </div> : <EmptyState title="等待提交需求" desc="提交后，这里会展示实际执行策略和验证结果。" />
          )}
          {(activeTask || turns.length > 0) && <div ref={chatLog} className="chat-messages codegen-messages"
            role="log" aria-label="ABE 回答与对话记录">
            {activeTask && <div className="bubble">
              {!result && <>
                <p>链接任务策略 · {activeTask.policy}</p>
                <p>演示明文 · {activeTask.plaintext}</p>
                <button type="button" className="primary-btn" disabled={!!busy}
                  onClick={() => run('正在执行链接任务…', async () => {
                    setResult(await caApi.execute(taskId))
                  })}>执行链接任务</button>
                {busy === '正在执行链接任务…' && <p role="status">{busy}</p>}
              </>}
              {result && <ExecutionResult result={result} />}
            </div>}
            {turns.map(({ id, text, answer, citations, reply, questions, failed, taskError, complete, execution }, index) => <div key={id}>
              <div className="chat-message user">
                <strong className="avatar">我</strong><div className="bubble"><p>{text}</p></div>
              </div>
              <div className="chat-message assistant" ref={index === turns.length - 1 ? latestTurn : null}>
                <strong className="avatar">ABE</strong>
                <div className="bubble">
                  {answer && <div className="codegen-answer">
                    <p>{answer}</p>
                    {citations.length > 0 && <details>
                      <summary>引用来源（{citations.length}）</summary>
                      <ul>{citations.map((item, citationIndex) => <li key={citationIndex}>
                        [{item.ref ?? citationIndex + 1}] {item.title || item.source || '知识片段'}
                        {item.section && ` · ${item.section}`}
                      </li>)}</ul>
                    </details>}
                  </div>}
                  {failed ? <ResultBanner tone="error" title={reply} />
                    : reply ? <p>{reply}</p> : !complete && <p role="status">正在解析需求…</p>}
                  {taskError && <ResultBanner tone="error" title="未能生成任务" desc={taskError} />}
                  {index === turns.length - 1 && complete && !execution && !failed && busy === '正在执行加解密与 Docker 验证…' &&
                    <p role="status">{busy}</p>}
                  {execution && <ExecutionResult result={execution} />}
                  {!!questions?.length && <ul>{questions.map((question) => <li key={question}>{question}</li>)}</ul>}
                </div>
              </div>
            </div>)}
          </div>}
        </Card>
      </div>

      <Card title="我的授权属性">
        <p>{attributes === null ? '还未取得属性' : attributes.join('、') || '暂无授权属性'}</p>
        {attributes?.length === 0 && <p>先提交属性申请。管理员批准后可刷新查看授权，再提交需求。</p>}
        <div className="form-actions">
          <button type="button" className="ghost-btn" onClick={onRequestAttributes}>去申请属性</button>
          <button type="button" className="ghost-btn" disabled={!!busy}
            onClick={() => run('正在刷新属性…', refreshAttributes)}>刷新我的属性</button>
        </div>
      </Card>

      {error && <ResultBanner tone="error" title={error} />}
    </div>
  )
}

function ExecutionResult({ result }) {
  return <div className="result-stack">

    <ResultBanner tone={result.outcome === 'SUCCESS' ? 'success' : 'warn'}
      title={`后端结果 · ${result.outcome}`} desc={result.message} />
    <p>实际执行策略 · {result.policy}</p>
    <p>本次真实属性 · {result.attributes.join('、')}</p>
    {result.recovered !== null && <p>恢复明文 · {result.recovered}</p>}
    {result.sandbox && <>
      <p>Docker · {result.sandbox.outcome}。编译 {result.sandbox.compilation}，运行 {result.sandbox.execution}，清理 {result.sandbox.cleanup}。</p>
      <p>{result.sandbox.message}</p>
    </>}
    <p>补授属性后，重新提交需求即可使用最新授权。</p>
    <details><summary>查看业务密文</summary><pre className="code-block">{result.ciphertext}</pre></details>
    {result.javaSource && <CodeBlock code={result.javaSource} />}
  </div>
}
