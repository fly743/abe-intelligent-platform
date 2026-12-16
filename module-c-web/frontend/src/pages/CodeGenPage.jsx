import { useState } from 'react'
import { abeApi, extractSourceCode } from '../api/abeApi.js'
import { Card, CodeBlock, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const EXAMPLES = [
  { key: 'b1', label: '授权成功', policy: '(role_doctor AND hospital_a) OR role_admin', attributes: 'role_admin, hospital_b', plaintext: 'B1 授权成功测试明文' },
  { key: 'b2', label: '访问拒绝', policy: '(role_doctor AND hospital_a) OR role_admin', attributes: 'role_nurse, hospital_a', plaintext: 'B2 预期访问拒绝测试明文' },
  { key: 'b3', label: '简单 AND', policy: 'student AND xidian', attributes: 'student, xidian', plaintext: '简单 AND 策略测试明文' }
]

const FLOW = ['策略解析', '属性校验', '代码生成', 'Docker 编译执行', '解密结果回传']

export default function CodeGenPage({ status }) {
  const [policy, setPolicy] = useState('student AND xidian')
  const [attributes, setAttributes] = useState('student, xidian')
  const [plaintext, setPlaintext] = useState('ABE 加解密验证明文')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const pluginB = status?.plugins?.find((p) => p.key === 'B')

  const parseAttributes = (raw) => raw.split(/[,，\s\n\r\t]+/).map((x) => x.trim()).filter(Boolean)

  const submit = async () => {
    if (!policy.trim() || loading) return
    setLoading(true)
    setResult(null)
    try {
      const res = await abeApi.verifyCode({
        policy: policy.trim(),
        attributes: parseAttributes(attributes),
        plaintext
      })
      setResult(res.data || res)
    } catch (error) {
      setResult({ success: false, message: error.message })
    } finally {
      setLoading(false)
    }
  }

  const sourceCode = extractSourceCode(result)
  const outcome = String(result?.outcome || result?.status || result?.code || '').toUpperCase()
  const denied = outcome.includes('POLICY_NOT_SATISFIED') || /策略不满足|访问拒绝|拒绝访问/i.test(JSON.stringify(result || {}))
  const success = result?.success === true || outcome === 'SUCCESS' || outcome === '200'
  const bannerTone = result?.success === false ? 'error' : denied ? 'warn' : success ? 'success' : 'idle'

  return (
    <div className="page-grid two-col">
      <div className="stack">
        <Card
          title="ABE 代码生成与验证插件"
          desc="对应实施方案第 2 项：属性及访问策略解析、密钥生成、加密解密代码生成、运行验证和错误分析。"
          extra={<Badge tone={pluginB?.reachable ? 'green' : 'red'}>{pluginB?.reachable ? 'B 在线' : 'B 离线'}</Badge>}
        >
          <div className="flow-strip compact">
            {FLOW.map((step, index) => (
              <div className="flow-item" key={step}>
                <span>{index + 1}</span><p>{step}</p>{index < FLOW.length - 1 && <i>→</i>}
              </div>
            ))}
          </div>

          <label className="field">
            <span>访问策略 policy</span>
            <textarea rows={3} value={policy} onChange={(e) => setPolicy(e.target.value)} placeholder="例如：(role_doctor AND hospital_a) OR role_admin" />
          </label>
          <label className="field">
            <span>测试用户属性 attributes</span>
            <input value={attributes} onChange={(e) => setAttributes(e.target.value)} placeholder="多个属性用英文逗号分隔，例如 student,xidian" />
          </label>
          <label className="field">
            <span>明文 plaintext</span>
            <textarea rows={4} value={plaintext} onChange={(e) => setPlaintext(e.target.value)} />
          </label>

          <div className="example-chips">
            {EXAMPLES.map((item) => (
              <button key={item.key} type="button" className="chip" onClick={() => {
                setPolicy(item.policy); setAttributes(item.attributes); setPlaintext(item.plaintext)
              }}>{item.label}</button>
            ))}
          </div>

          <div className="form-actions">
            <button className="primary-btn" onClick={submit} disabled={loading || !policy.trim()}>{loading ? '生成并运行验证中...' : '生成代码并运行验证'}</button>
            <button className="ghost-btn" onClick={() => setResult(null)}>清空结果</button>
          </div>
        </Card>
      </div>

      <div className="stack">
        <Card title="代码生成、运行日志与错误分析" desc="页面保留 B 模块原始返回，方便核对 outcome、sourceCode、日志和错误信息。">
          {loading && <Loading text="B 模块正在解析策略、生成代码并在 Docker 沙箱中运行..." />}
          {!loading && !result && <div className="empty-state"><div className="empty-icon">B</div><strong>等待验证任务</strong><p>填写策略、属性和明文后提交。</p></div>}
          {result && (
            <div className="result-stack">
              <ResultBanner
                tone={bannerTone}
                title={denied ? '策略不满足，访问被正确拒绝' : success ? '代码生成与运行验证成功' : '已收到 B 模块返回'}
                desc={result.message || result.errorMessage || result.detail || '请查看下方代码、日志和原始 JSON。'}
              />
              <div className="summary-grid">
                <div><span>结果状态</span><strong>{outcome || '—'}</strong></div>
                <div><span>耗时</span><strong>{result.durationMs || result.elapsedMs || '—'} ms</strong></div>
                <div><span>策略回显</span><strong>{result.policy || policy}</strong></div>
                <div><span>属性回显</span><strong>{Array.isArray(result.attributes) ? result.attributes.join(', ') : attributes}</strong></div>
              </div>
              {sourceCode && <CodeBlock code={sourceCode} title="B 模块生成的 ABE 示例代码" />}
              {result.logs && <CodeBlock code={typeof result.logs === 'string' ? result.logs : JSON.stringify(result.logs, null, 2)} language="text" title="Docker 运行日志" />}
              {result.errorAnalysis && <div className="answer-box warn-box">{result.errorAnalysis}</div>}
              <JsonBlock data={result} title="B 模块原始 JSON" />
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
