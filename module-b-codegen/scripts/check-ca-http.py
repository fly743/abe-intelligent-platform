"""真实 HTTP 验收：验证登录、授权、任务隔离和 Docker 结果，不调用付费模型。"""
import argparse
import sys
sys.stdout.reconfigure(encoding='utf-8')
import base64
import hashlib
import http.cookiejar
import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from urllib import request, parse, error

ROOT = Path(__file__).resolve().parents[2]
SECRET = ROOT / 'secrets' / 'ca-validation.json'
REPORT = ROOT / 'outputs' / 'ca-validation-report.json'
BASE = 'http://127.0.0.1:8081'
POLICY = 'department_finance AND position_manager'
RESULTS = []


def check(label, condition):
    """只记录断言名称和结果，不输出密码、Cookie、私钥或 HTTP 完整响应。"""
    RESULTS.append({'check': label, 'passed': bool(condition)})
    print(('[PASS] ' if condition else '[FAIL] ') + label, flush=True)
    if not condition:
        raise AssertionError(label)


class Client:
    """每个客户端使用独立 CookieJar，模拟互不共享登录状态的浏览器。"""
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = request.build_opener(request.HTTPCookieProcessor(self.jar))

    def call(self, method, path, data=None, csrf=True, form=False):
        headers = {}
        if method == 'POST' and csrf:
            status, token = self.call('GET', '/api/auth/csrf')
            if status != 200:
                raise RuntimeError('CSRF 获取失败')
            headers[token['headerName']] = token['token']
        if data is None:
            body = None
        elif form:
            body = parse.urlencode(data).encode()
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
        else:
            body = json.dumps(data).encode()
            headers['Content-Type'] = 'application/json'
        req = request.Request(BASE + path, data=body, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=100) as response:
                return response.status, json.loads(response.read() or '{}')
        except error.HTTPError as failure:
            return failure.code, json.loads(failure.read() or '{}')

    def login(self, name, password):
        return self.call('POST', '/api/auth/login', {'username': name, 'password': password}, form=True)

    def task(self):
        status, task = self.call('POST', '/api/ca/tasks', {'requirement': 'HTTP acceptance demo', 'policy': POLICY, 'plaintext': 'demo'})
        check('登录用户可以创建待确认任务', status == 200)
        return task['id']


def properties(path):
    return dict(line.split('=', 1) for line in path.read_text(encoding='utf-8-sig').splitlines() if line and not line.startswith('#') and '=' in line)


def initial():
    """创建专用验收用户，并覆盖成功、拒绝、幂等、越权及凭据注销场景。"""
    cfg = properties(ROOT / 'secrets' / 'demo-access.properties')
    if SECRET.exists():
        raise RuntimeError('验收凭据已存在；请先检查既有报告，避免重复创建用户')
    suffix = datetime.now().strftime('%H%M%S')
    state = {'alice': 'ca_alice_' + suffix, 'bob': 'ca_bob_' + suffix,
             'password': secrets.token_urlsafe(18)}
    SECRET.write_text(json.dumps(state), encoding='utf-8')
    anon, admin, alice, bob = Client(), Client(), Client(), Client()
    check('未登录访问身份接口返回 401', anon.call('GET', '/api/auth/me')[0] == 401)
    check('无 CSRF 的公开注册被拒绝', anon.call('POST', '/api/auth/register', {'username': state['alice'], 'password': state['password']}, csrf=False)[0] == 403)
    check('注册不能指定 ADMIN 角色', anon.call('POST', '/api/auth/register', {'username': state['alice'], 'password': state['password'], 'role': 'ADMIN'})[0] == 400)
    ids = {}
    for key in ['alice', 'bob']:
        status, user = anon.call('POST', '/api/auth/register', {'username': state[key], 'password': state['password']})
        check('注册 ' + key + ' 固定为 USER 且不返回密码', status == 200 and user.get('role') == 'USER' and not any('password' in k.lower() for k in user))
        ids[key] = user['id']
    check('重复用户名返回 409', anon.call('POST', '/api/auth/register', {'username': state['alice'], 'password': state['password']})[0] == 409)
    check('错误密码不能登录管理员', admin.login(cfg['ADMIN_USERNAME'], state['password'])[0] == 401)
    check('管理员可以正常登录', admin.login(cfg['ADMIN_USERNAME'], cfg['ADMIN_PASSWORD'])[0] == 200)
    check('Alice 可以正常登录', alice.login(state['alice'], state['password'])[0] == 200)
    check('Bob 可以正常登录', bob.login(state['bob'], state['password'])[0] == 200)
    check('注册用户初始没有 ABE 属性', alice.call('GET', '/api/ca/attributes/me') == (200, []))
    empty_task = alice.task()
    check('无属性用户不能执行签发流程', alice.call('POST', f'/api/ca/tasks/{empty_task}/execute', {})[0] == 403)
    check('普通用户不能查看管理员用户列表', alice.call('GET', '/api/ca/admin/users')[0] == 403)
    grant = {'userId': ids['alice'], 'attributes': ['department_finance', 'position_manager']}
    check('普通用户不能给自己授权', alice.call('POST', '/api/ca/admin/attributes/grant', grant)[0] == 403)
    check('管理员授权成功', admin.call('POST', '/api/ca/admin/attributes/grant', grant)[0] == 200)
    check('重复授权可安全重试', admin.call('POST', '/api/ca/admin/attributes/grant', grant)[0] == 200)
    check('重复授权不产生重复属性', alice.call('GET', '/api/ca/attributes/me') == (200, ['department_finance', 'position_manager']))
    overflow = {'userId': ids['alice'], 'attributes': ['extra_' + str(i) for i in range(63)]}
    check('授权总数超过 64 时被拒绝', admin.call('POST', '/api/ca/admin/attributes/grant', overflow)[0] == 400)
    check('超量授权失败后原属性不变', len(alice.call('GET', '/api/ca/attributes/me')[1]) == 2)
    check('Bob 获得单个授权属性', admin.call('POST', '/api/ca/admin/attributes/grant', {'userId': ids['bob'], 'attributes': ['department_finance']})[0] == 200)
    check('任务创建拒绝伪造 attributes', bob.call('POST', '/api/ca/tasks', {'policy': POLICY, 'attributes': ['position_manager']})[0] == 400)
    alice_task = alice.task()
    status, success = alice.call('POST', f'/api/ca/tasks/{alice_task}/execute', {})
    check('Alice 后端 CA 解密成功', status == 200 and success.get('outcome') == 'SUCCESS' and success.get('recovered') == 'demo')
    check('Alice Docker 编译运行与清理成功', success.get('sandbox', {}).get('outcome') == 'SUCCESS' and success['sandbox']['compilation'] == 'SUCCESS' and success['sandbox']['cleanup'] == 'SUCCESS')
    check('生成源码不自行 Setup 或 KeyGen', 'new BswCryptoService()' not in success['javaSource'] and '.generateKey(' not in success['javaSource'])
    check('重复执行返回同一结果', alice.call('POST', f'/api/ca/tasks/{alice_task}/execute', {})[1] == success)
    check('Bob 不能读取 Alice 已领取任务', bob.call('GET', f'/api/ca/tasks/{alice_task}')[0] == 403)
    check('Bob 不能执行 Alice 已领取任务', bob.call('POST', f'/api/ca/tasks/{alice_task}/execute', {})[0] == 403)
    bob_task = bob.task()
    status, denied = bob.call('POST', f'/api/ca/tasks/{bob_task}/execute', {'attributes': ['department_finance', 'position_manager'], 'userId': ids['alice']})
    check('伪造属性和用户 ID 不能绕过授权', status == 200 and denied.get('outcome') == 'POLICY_NOT_SATISFIED' and denied.get('recovered') is None)
    check('Bob Docker 正确拒绝且完成清理', denied.get('sandbox', {}).get('outcome') == 'POLICY_NOT_SATISFIED' and denied['sandbox']['cleanup'] == 'SUCCESS')
    check('管理员角色不会自动获得 ABE 属性', admin.call('GET', '/api/ca/attributes/me') == (200, []))
    check('缺少 CSRF 的已登录写请求被拒绝', alice.call('POST', '/api/ca/tasks', {'policy': POLICY}, csrf=False)[0] == 403)
    status, pub = admin.call('GET', '/api/ca/public-key')
    check('CA 公钥可以恢复', status == 200 and bool(pub.get('publicKey')))
    state['public_fingerprint'] = hashlib.sha256(base64.b64decode(pub['publicKey'])).hexdigest()
    state['old_task'] = alice_task
    jar = http.cookiejar.LWPCookieJar(str(ROOT / 'secrets' / 'ca-before-restart.cookies'))
    for cookie in admin.jar:
        jar.set_cookie(cookie)
    jar.save(ignore_discard=True)
    check('退出登录成功', alice.call('POST', '/api/auth/logout', {})[0] == 200)
    check('退出后不能访问账号', alice.call('GET', '/api/auth/me')[0] == 401)
    check('原模拟代码验证接口默认关闭', anon.call('POST', '/internal/codegen/verify', {'policy': 'A', 'attributes': ['A'], 'plaintext': 'demo'}, csrf=False)[0] == 404)
    SECRET.write_text(json.dumps(state), encoding='utf-8')


def restart():
    """服务重启后检查旧 Session 失效、公钥不变，以及用户和授权持久化。"""
    state = json.loads(SECRET.read_text(encoding='utf-8'))
    old = Client()
    jar = http.cookiejar.LWPCookieJar(str(ROOT / 'secrets' / 'ca-before-restart.cookies'))
    jar.load(ignore_discard=True)
    for cookie in jar:
        old.jar.set_cookie(cookie)
    check('重启后旧 Session 失效', old.call('GET', '/api/auth/me')[0] == 401)
    alice = Client()
    check('重启后用户仍可登录', alice.login(state['alice'], state['password'])[0] == 200)
    check('重启后授权属性保留', alice.call('GET', '/api/ca/attributes/me') == (200, ['department_finance', 'position_manager']))
    pub = alice.call('GET', '/api/ca/public-key')[1]
    check('重启后 CA 公钥指纹不变', hashlib.sha256(base64.b64decode(pub['publicKey'])).hexdigest() == state['public_fingerprint'])
    check('重启后临时任务清空', alice.call('GET', '/api/ca/tasks/' + state['old_task'])[0] == 404)
    task = alice.task()
    status, result = alice.call('POST', f'/api/ca/tasks/{task}/execute', {})
    check('重启恢复的 CA 仍能签发并成功解密', status == 200 and result.get('outcome') == 'SUCCESS' and result.get('recovered') == 'demo')
    check('重启后 Docker 可信代码仍可运行', result.get('sandbox', {}).get('outcome') == 'SUCCESS')
    alice.call('POST', '/api/auth/logout', {})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--phase', choices=['initial', 'restart'], default='initial')
    args = parser.parse_args()
    try:
        (initial if args.phase == 'initial' else restart)()
    finally:
        REPORT.parent.mkdir(exist_ok=True)
        previous = json.loads(REPORT.read_text(encoding='utf-8')) if REPORT.exists() else {}
        previous[args.phase] = {'utc': datetime.now(timezone.utc).isoformat(), 'checks': RESULTS}
        REPORT.write_text(json.dumps(previous, ensure_ascii=False, indent=2), encoding='utf-8')
