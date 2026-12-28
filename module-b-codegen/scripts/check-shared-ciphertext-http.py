"""共享密文真实 HTTP 联调；不操作浏览器，不调用模型，输出不含凭据或明文。"""
import argparse
import importlib.util
import json
from pathlib import Path
import secrets
import sys
sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('ca_http', ROOT / 'module-b-codegen/scripts/check-ca-http.py')
http = importlib.util.module_from_spec(spec)
spec.loader.exec_module(http)
STATE = ROOT / 'secrets/shared-ciphertext-check.json'
REPORT = ROOT / 'outputs/shared-ciphertext-check.json'
checks = []
def check(label, condition):
    checks.append({'check': label, 'passed': bool(condition)})
    print(('[PASS] ' if condition else '[FAIL] ') + label, flush=True)
    if not condition: raise AssertionError(label)
def call_task(client, body):
    status, task = client.call('POST', '/internal/ca/tasks', body, csrf=False)
    check('内部工具契约可创建 ' + body['type'] + ' 待执行任务', status == 200 and task.get('type') == body['type'])
    check('任务视图不回显输入文本', task.get('plaintext') in (None, '[已脱敏]'))
    return task['id']
def run(phase):
    cfg = http.properties(ROOT / 'secrets/demo-access.properties')
    admin, publisher, reader, denied, anon = [http.Client() for _ in range(5)]
    check('管理员登录', admin.login(cfg['ADMIN_USERNAME'], cfg['ADMIN_PASSWORD'])[0] == 200)
    if STATE.exists():
        state = json.loads(STATE.read_text(encoding='utf-8'))
    else:
        state = {'password': secrets.token_urlsafe(24), 'attribute': 'shared_check_' + secrets.token_hex(4), 'users': {}}
        for role in ('publisher', 'reader', 'denied'):
            name = 'shared_' + role + '_' + secrets.token_hex(4)
            status, user = anon.call('POST', '/api/auth/register', {'username': name, 'password': state['password']})
            check('创建专用测试账号 ' + role, status == 200)
            state['users'][role] = {'name': name, 'id': user['id']}
        STATE.write_text(json.dumps(state), encoding='utf-8')
    for role, client in [('publisher', publisher), ('reader', reader), ('denied', denied)]:
        check(role + ' 独立会话登录', client.login(state['users'][role]['name'], state['password'])[0] == 200)
    check('匿名不能浏览共享区', anon.call('GET', '/api/ca/ciphertexts')[0] == 401)
    check('非法分页返回 400', reader.call('GET', '/api/ca/ciphertexts?page=-1')[0] == 400)
    grant = {'userId': state['users']['reader']['id'], 'attributes': [state['attribute']]}
    check('为测试读取者授予独立测试属性', admin.call('POST', '/api/ca/admin/attributes/grant', grant)[0] == 200)
    if phase == 'initial':
        check('发布者无需任何属性', publisher.call('GET', '/api/ca/attributes/me') == (200, []))
        task = call_task(publisher, {'type': 'ENCRYPT', 'name': '共享密文接口联调样本', 'policy': state['attribute'], 'plaintext': 'shared-api-nonsensitive-demo'})
        status, result = publisher.call('POST', f'/api/ca/tasks/{task}/execute', {})
        check('无属性发布者加密发布成功', status == 200 and result.get('outcome') == 'SUCCESS' and result.get('ciphertextId'))
        check('加密源码及 Docker 编译执行清理成功', result.get('javaSource') and result.get('sandbox', {}).get('outcome') == 'SUCCESS' and result['sandbox'].get('cleanup') == 'SUCCESS')
        state.update(ciphertextId=result['ciphertextId'], taskId=task)
        STATE.write_text(json.dumps(state), encoding='utf-8')
        status, repeated = publisher.call('POST', f'/api/ca/tasks/{task}/execute', {})
        check('重复执行保留同一密文 ID', status == 200 and repeated.get('ciphertextId') == state['ciphertextId'])
        check('其他账号不能领取已执行任务', reader.call('GET', '/api/ca/tasks/' + task)[0] == 403)
    else:
        check('重启后旧临时任务失效', publisher.call('GET', '/api/ca/tasks/' + state['taskId'])[0] == 404)
    cid = state['ciphertextId']
    status, listing = reader.call('GET', '/api/ca/ciphertexts')
    check('共享列表正常分页', status == 200 and isinstance(listing.get('items'), list))
    check('列表不泄露密文正文及私密字段', all(not set(x).intersection({'plaintext','recovered','ciphertext','ciphertextData','attributes','creatorId'}) for x in listing['items']))
    status, metadata = reader.call('GET', '/api/ca/ciphertexts/' + cid)
    check('跨账号读取持久化元数据', status == 200 and metadata.get('ciphertextId') == cid)
    for label, client, expected in [('reader',reader,'SUCCESS'), ('denied',denied,'POLICY_NOT_SATISFIED')]:
        task = call_task(client, {'type':'DECRYPT','ciphertextId':cid})
        status, result = client.call('POST', f'/api/ca/tasks/{task}/execute', {})
        check(label + ' 解密结果符合真实授权', status == 200 and result.get('outcome') == expected)
        if expected == 'SUCCESS':
            check('恢复文本准确且 Docker 独立解密成功', result.get('recovered') == 'shared-api-nonsensitive-demo' and result.get('sandbox',{}).get('outcome') == 'SUCCESS')
            revoke = {'userId': state['users']['reader']['id'], 'attribute': state['attribute']}
            check('撤销测试属性成功', admin.call('POST','/api/ca/admin/attributes/revoke',revoke)[0] == 200)
            status, revoked = client.call('POST', f'/api/ca/tasks/{task}/execute', {})
            check('撤权后同任务不返回旧明文', status == 200 and revoked.get('outcome') == 'POLICY_NOT_SATISFIED' and revoked.get('recovered') is None)
            check('重新授予测试属性', admin.call('POST','/api/ca/admin/attributes/grant',grant)[0] == 200)
            status, restored = client.call('POST', f'/api/ca/tasks/{task}/execute', {})
            check('获批后同任务可直接重试成功', status == 200 and restored.get('recovered') == 'shared-api-nonsensitive-demo')
        else:
            check('无属性拒绝不签发私钥或运行沙箱', result.get('recovered') is None and result.get('sandbox') is None)
    other = state['attribute'] + '_other'
    other_grant = {'userId':state['users']['denied']['id'], 'attributes':[other]}
    check('为拒绝场景授予不匹配测试属性', admin.call('POST','/api/ca/admin/attributes/grant',other_grant)[0] == 200)
    try:
        task = call_task(denied, {'type':'DECRYPT','ciphertextId':cid})
        status, result = denied.call('POST', f'/api/ca/tasks/{task}/execute', {})
        check('非空但不匹配属性被真实解密拒绝', status == 200 and result.get('outcome') == 'POLICY_NOT_SATISFIED' and result.get('recovered') is None)
        check('Docker 同一密文也确认策略不满足且清理成功', result.get('sandbox',{}).get('outcome') == 'POLICY_NOT_SATISFIED' and result['sandbox'].get('cleanup') == 'SUCCESS')
    finally:
        admin.call('POST','/api/ca/admin/attributes/revoke',{'userId':state['users']['denied']['id'],'attribute':other})
    check('创建任务不能伪造属性', reader.call('POST','/internal/ca/tasks',{'type':'DECRYPT','ciphertextId':cid,'attributes':[state['attribute']]},csrf=False)[0] == 400)
    for client in (admin,publisher,reader,denied): client.call('POST','/api/auth/logout',{})
if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--phase',choices=['initial','restart'],default='initial')
    args=parser.parse_args()
    try: run(args.phase)
    finally:
        REPORT.parent.mkdir(exist_ok=True)
        report=json.loads(REPORT.read_text(encoding='utf-8')) if REPORT.exists() else {}
        report[args.phase]=checks
        REPORT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
