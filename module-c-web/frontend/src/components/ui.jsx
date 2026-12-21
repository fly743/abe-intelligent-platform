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

export function EmptyState({ title = '暂无数据', desc = '提交请求后，结果会显示在这里。', icon = 'ABE' }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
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

/* ------------------------------------------------------------------ */
/* 轻量 Markdown 渲染：解决模型回答里的 **、###、- 列表、`代码` 原样显示的问题 */
/* ------------------------------------------------------------------ */

function renderInline(text, keyPrefix) {
  if (!text) return null
  const parts = []
  // 先匹配行内代码，再匹配加粗，避免 ** 与 ` 互相吞掉
  const regex = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__)/g
  let last = 0
  let match
  let idx = 0
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    const token = match[0]
    if (token.startsWith('`')) {
      parts.push(<code key={`${keyPrefix}-c-${idx}`} className="md-inline-code">{token.slice(1, -1)}</code>)
    } else {
      parts.push(<strong key={`${keyPrefix}-b-${idx}`}>{token.slice(2, -2)}</strong>)
    }
    last = match.index + token.length
    idx += 1
  }
  if (last < text.length) parts.push(text.slice(last))
  // 兜底：清理残留的孤立星号标记
  return parts.map((part) => (typeof part === 'string' ? part.replace(/\*\*/g, '') : part))
}

export function Markdown({ text, className = '' }) {
  if (!text) return null
  const raw = String(text).replace(/\r\n/g, '\n')
  const lines = raw.split('\n')
  const blocks = []
  let i = 0
  let key = 0

  while (i < lines.length) {
    const line = lines[i]

    // 代码块 ```
    if (/^\s*```/.test(line)) {
      const codeLines = []
      i += 1
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      i += 1
      blocks.push(
        <pre key={`blk-${key++}`} className="md-code"><code>{codeLines.join('\n')}</code></pre>
      )
      continue
    }

    // 空行
    if (!line.trim()) { i += 1; continue }

    // 标题
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const Tag = level <= 1 ? 'h3' : level === 2 ? 'h4' : 'h5'
      blocks.push(
        <Tag key={`blk-${key++}`} className={`md-heading md-h${level}`}>{renderInline(heading[2], `h-${key}`)}</Tag>
      )
      i += 1
      continue
    }

    // 无序列表
    if (/^\s*([-*+])\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*([-*+])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*+])\s+/, ''))
        i += 1
      }
      blocks.push(
        <ul key={`blk-${key++}`} className="md-list">
          {items.map((item, index) => <li key={index}>{renderInline(item, `li-${key}-${index}`)}</li>)}
        </ul>
      )
      continue
    }

    // 有序列表
    if (/^\s*\d+[.、)]\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.、)]\s+/, ''))
        i += 1
      }
      blocks.push(
        <ol key={`blk-${key++}`} className="md-list md-ol">
          {items.map((item, index) => <li key={index}>{renderInline(item, `ol-${key}-${index}`)}</li>)}
        </ol>
      )
      continue
    }

    // 引用
    if (/^\s*>\s?/.test(line)) {
      const quote = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocks.push(
        <blockquote key={`blk-${key++}`} className="md-quote">{renderInline(quote.join(' '), `q-${key}`)}</blockquote>
      )
      continue
    }

    // 普通段落：连续非空行合并
    const para = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|[-*+]\s|\d+[.、)]\s|>)/.test(lines[i])) {
      para.push(lines[i])
      i += 1
    }
    blocks.push(<p key={`blk-${key++}`} className="md-p">{renderInline(para.join(' '), `p-${key}`)}</p>)
  }

  return <div className={`markdown ${className}`}>{blocks}</div>
}