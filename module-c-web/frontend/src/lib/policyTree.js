/**
 * 轻量访问策略表达式解析，用于前端展示策略树。
 * 支持 AND / OR / 括号 / 属性名；解析失败返回 null，页面退回展示原始表达式。
 */
export function parsePolicyTree(expression) {
  if (!expression || typeof expression !== 'string') return null
  const text = expression.trim()
  if (!text) return null

  const tokens = []
  const tokenRe = /(\(|\)|(?:AND|OR)(?![A-Za-z0-9_])|[\p{L}\p{N}_.-]+)/giu
  let index = 0
  let match
  while ((match = tokenRe.exec(text)) !== null) {
    const gap = text.slice(index, match.index)
    if (gap.trim()) return null
    tokens.push(match[1])
    index = tokenRe.lastIndex
  }
  if (text.slice(index).trim()) return null
  if (!tokens.length) return null

  let pos = 0
  const peek = () => tokens[pos]
  const next = () => tokens[pos++]
  const isOp = (value, op) => typeof value === 'string' && value.toUpperCase() === op

  function parseFactor() {
    const token = peek()
    if (!token) return null
    if (token === '(') {
      next()
      const node = parseOr()
      if (!node || peek() !== ')') return null
      next()
      return node
    }
    if (token === ')' || isOp(token, 'AND') || isOp(token, 'OR')) return null
    next()
    return { type: 'ATTR', value: token }
  }

  function parseAnd() {
    let left = parseFactor()
    if (!left) return null
    while (isOp(peek(), 'AND')) {
      next()
      const right = parseFactor()
      if (!right) return null
      left = { type: 'AND', left, right }
    }
    return left
  }

  function parseOr() {
    let left = parseAnd()
    if (!left) return null
    while (isOp(peek(), 'OR')) {
      next()
      const right = parseAnd()
      if (!right) return null
      left = { type: 'OR', left, right }
    }
    return left
  }

  const tree = parseOr()
  if (!tree || pos !== tokens.length) return null
  return tree
}

export function flattenPolicyAttributes(tree) {
  const result = []
  const seen = new Set()
  function walk(node) {
    if (!node) return
    if (node.type === 'ATTR') {
      if (!seen.has(node.value)) {
        seen.add(node.value)
        result.push(node.value)
      }
      return
    }
    walk(node.left)
    walk(node.right)
  }
  walk(tree)
  return result
}