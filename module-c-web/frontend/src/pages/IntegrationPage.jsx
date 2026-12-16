import { useEffect, useMemo, useState } from 'react'
import { abeApi } from '../api/abeApi.js'
import { Card, Loading, Badge } from '../components/ui.jsx'

const CATEGORIES = ['功能测试', '性能测试', '安全测试', '典型场景']

export default function IntegrationPage({ status, onNavigate }) {
  const [cases, setCases] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusMap, setStatusMap] = useState({})
  const [healthChecked, setHealthChecked] = useState(false)

  useEffect(() => {
    abeApi.getIntegrationCases()
      .then((res) => setCases(res.data || res || []))
      .catch(() => setCases([]))
      .finally(() => setLoading(false))
  }, [])

  const grouped = useMemo(() => {
    return CATEGORIES.map((category) => ({
      category,
      items: cases.filter((item) => item.category === category)
    }))
  }, [cases])

  const runHealthCheck = async () => {
    const res = await abeApi.getStatus()
    const data = res.data || res
    setHealthChecked(true)
    const next = {}
    cases.forEach((item) => {
      if (item.category === '功能测试') next[item.id] = data?.overallOnline > 0 ? '通过' : '待执行'
    })
    setStatusMap(next)
  }

  const exportReport = () => {
    const report = {
      generatedAt: new Date().toLocaleString(),
      pluginStatus: status,
      cases: cases.map((item) => ({ ...item, status: statusMap[item.id] || item.status }))
    }
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `abe-integration-test-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const passed = Object.values(statusMap).filter((s) => s === '通过').length

  return (
    <div className="stack">
      <Card
        title="系统集成与测试分析"
        desc="对应实施方案第 4 项：集成各功能插件，完成功能、性能、安全性测试，并通过典型 ABE 应用场景验证可用性和准确性。"
        extra={<Badge tone="blue">已记录 {passed}/{cases.length} 项</Badge>}
      >
        <div className="form-actions">
          <button className="primary-btn" onClick={runHealthCheck}>执行插件健康巡检</button>
          <button className="ghost-btn" onClick={exportReport} disabled={!cases.length}>导出测试报告 JSON</button>
          <button className="ghost-btn" onClick={() => onNavigate?.('benchmark')}>前往 AB 对照测评</button>
        </div>
        {healthChecked && <p className="inline-tip">健康巡检已完成；功能用例可结合实际页面操作后手动更新状态。</p>}
      </Card>

      {loading ? <Loading /> : (
        grouped.map((group) => (
          <Card key={group.category} title={group.category} desc={`共 ${group.items.length} 个测试项`}>
            <div className="table-wrap">
              <table className="test-table">
                <thead>
                  <tr><th>编号</th><th>测试项</th><th>预期结果</th><th>方法</th><th>状态</th></tr>
                </thead>
                <tbody>
                  {group.items.map((item) => (
                    <tr key={item.id}>
                      <td><code>{item.id}</code></td>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.expected}</td>
                      <td>{item.method}</td>
                      <td>
                        <select
                          value={statusMap[item.id] || item.status || '待执行'}
                          onChange={(e) => setStatusMap((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        >
                          <option>待执行</option>
                          <option>通过</option>
                          <option>失败</option>
                          <option>阻塞</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))
      )}

      <Card title="测试分析维度">
        <div className="capability-list">
          <div><strong>功能测试</strong><span>验证 A 问答、策略解析、B 代码生成、Docker 运行、注册中心和多插件联动。</span></div>
          <div><strong>性能测试</strong><span>记录问答耗时、代码生成耗时、全链路耗时和 AB 服务器平均响应时间。</span></div>
          <div><strong>安全测试</strong><span>验证非法策略、越权属性、输入校验、沙箱隔离和密钥配置保护。</span></div>
          <div><strong>场景验证</strong><span>使用学生授权、医生医院授权、访问拒绝、加解密闭环等典型场景验收。</span></div>
        </div>
      </Card>
    </div>
  )
}
