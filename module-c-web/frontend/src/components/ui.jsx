import { useState } from 'react'

export function Card({ title, desc, extra, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || extra) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {desc && <p>{desc}</p>}
          </div>
          {extra}
        </div>
      )}
      {children}
    </section>
  )
}

export function StatusPill({ status, text }) {
  const value = status === 'online' || status === true ? 'online' : status === 'offline' || status === false ? 'offline' : 'unknown'
  const label = text || (value === 'online' ? '在线' : value === 'offline' ? '离线' : '未知')
  return <span className={`status-pill ${value}`}><i />{label}</span>
}

export function Badge({ children, tone = 'blue' }) {
  return <span className={`badge ${tone}`}>{children}</span>
}

export function CodeBlock({ code, language = 'java', title = '生成代码' }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code || '')
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="code-block-wrap">
      <div className="code-toolbar">
        <span>{title} · {language}</span>
        <button type="button" className="mini-btn" onClick={copy}>{copied ? '已复制' : '复制'}</button>
      </div>
      <pre className="code-block"><code>{code || '暂无代码'}</code></pre>
    </div>
  )
}

export function JsonBlock({ data, title = '原始 JSON' }) {
  return (
    <details className="json-details">
      <summary>{title}</summary>
      <pre className="json-block">{JSON.stringify(data, null, 2)}</pre>
    </details>
  )
}

export function Loading({ text = '正在请求上游插件，请稍候...' }) {
  return (
    <div className="loading-box">
      <span className="spinner" />
      <span>{text}</span>
    </div>
  )
}

export function EmptyState({ title = '暂无数据', desc = '提交请求后，结果会显示在这里。' }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">ABE</div>
      <strong>{title}</strong>
      <p>{desc}</p>
    </div>
  )
}

export function ResultBanner({ tone = 'idle', title, desc }) {
  return (
    <div className={`result-banner ${tone}`}>
      <span className="banner-dot" />
      <div>
        <strong>{title}</strong>
        {desc && <p>{desc}</p>}
      </div>
    </div>
  )
}
