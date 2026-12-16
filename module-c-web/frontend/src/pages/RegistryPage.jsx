import { useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, JsonBlock, Loading, ResultBanner, Badge } from '../components/ui.jsx'

const DEMO_USERS = ['user-001', 'user-002', 'doctor-a']

export default function RegistryPage({ status }) {
  const [userId, setUserId] = useState('user-001')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [signLoading, setSignLoading] = useState(false)
  const [signResult, setSignResult] = useState(null)
  const pluginReg = status?.plugins?.find((p) => p.key === 'REG')

  const query = async () => {
    if (!userId.trim() || loading) return
    setLoading(true)
    setResult(null)
    try {
      const res = await abeApi.getUserAttributes(userId.trim())
      setResult(res.data || res)
    } catch (error) {
      setResult({ available: false, message: error.message })
    } finally {
      setLoading(false)
    }
  }

  const sign = async () => {
    if (!userId.trim() || signLoading) return
    setSignLoading(true)
    setSignResult(null)
    try {
      const res = await abeApi.signAttributes({ userId: userId.trim(), attributes: result?.attributes || [] })
      setSignResult(res.data || res)
    } catch (error) {
      setSignResult({ available: false, message: error.message })
    } finally {
      setSignLoading(false)
    }
  }

  const attributes = result?.attributes
  const attributeList = Array.isArray(attributes) ? attributes : attributes?.attributes || attributes?.items || []

  return (
    <div className="page-grid two-col">
      <div className="stack">
        <Card
          title="用户属性注册中心"
          desc="对应老师新增要求：用户属性由注册中心统一签发。C 模块不自行伪造合法属性，只负责查询、转发和展示。"
          extra={<Badge tone={pluginReg?.reachable ? 'green' : 'red'}>{pluginReg?.reachable ? '注册中心在线' : '注册中心待联调'}</Badge>}
        >
          <div className="example-chips">
            {DEMO_USERS.map((user) => <button key={user} className="chip" onClick={() => setUserId(user)}>{user}</button>)}
          </div>
          <label className="field">
            <span>用户 ID</span>
            <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="例如 user-001" />
          </label>
          <div className="form-actions">
            <button className="primary-btn" onClick={query} disabled={loading}>{loading ? '查询中...' : '查询用户属性'}</button>
            <button className="ghost-btn" onClick={sign} disabled={signLoading || !result}>{signLoading ? '签发中...' : '请求统一签发'}</button>
          </div>
          {loading && <Loading />}
          {result && <ResultBanner tone={result.available ? 'success' : 'error'} title={result.available ? '属性查询成功' : '注册中心暂不可用'} desc={result.message || '已从注册中心获取属性。'} />}
        </Card>

        <Card title="属性在 ABE 流程中的作用">
          <div className="capability-list">
            <div><strong>统一来源</strong><span>注册中心保存用户身份、属性和签发记录，避免前端随意填写权限。</span></div>
            <div><strong>策略校验</strong><span>B 模块根据注册中心返回的属性判断用户是否满足访问策略。</span></div>
            <div><strong>可信签发</strong><span>注册中心对属性集合进行签名，C 模块只展示签名结果，不生成密钥。</span></div>
            <div><strong>审计追溯</strong><span>后续可把签发时间、用户、属性和策略校验结果写入测试记录。</span></div>
          </div>
        </Card>
      </div>

      <div className="stack">
        <Card title="用户属性列表" desc="若注册中心返回数组，页面会以表格展示；复杂结构同时保留原始 JSON。">
          {!result && <div className="empty-state"><div className="empty-icon">REG</div><strong>等待查询</strong><p>输入用户 ID 后查询注册中心属性。</p></div>}
          {result && (
            <div className="result-stack">
              {Array.isArray(attributeList) && attributeList.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>序号</th><th>属性名 / 值</th></tr></thead>
                    <tbody>
                      {attributeList.map((item, index) => (
                        <tr key={index}>
                          <td>{index + 1}</td>
                          <td>{typeof item === 'object' ? JSON.stringify(item) : String(item)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="answer-box">未解析到标准属性数组，请查看下方原始 JSON。</div>
              )}
              <JsonBlock data={result} title="注册中心查询返回" />
            </div>
          )}
        </Card>

        <Card title="统一签发结果">
          {signLoading && <Loading text="正在请求注册中心签发属性..." />}
          {!signLoading && !signResult && <div className="empty-state"><div className="empty-icon">SIGN</div><strong>尚未签发</strong><p>先查询用户属性，再点击“请求统一签发”。</p></div>}
          {signResult && <JsonBlock data={signResult} title="注册中心签名/令牌返回" />}
        </Card>
      </div>
    </div>
  )
}
