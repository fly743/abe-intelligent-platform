"""C 真实 HTTP 回归；本地模拟认证/编排，不调用模型、不使用真实账号。

先运行 mvn -pl module-c-web -am compile -DskipTests，再执行本文件。
依赖从已有 C 可执行 jar 中提取到忽略目录 outputs；服务使用随机空闲端口。
"""
import json
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "outputs" / "history-isolation"
OUT.mkdir(parents=True, exist_ok=True)
checks = 0
calls = []


class Stub(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body):
        encoded = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        session = self.headers.get("Cookie", "").removeprefix("ABESESSION=")
        if session == "offline":
            return self.reply(503, {})
        if session not in ("alice", "bob", "admin"):
            return self.reply(401, {})
        return self.reply(200, {"id": {"alice": 1, "bob": 2, "admin": 3}[session],
                                "username": session, "role": "ADMIN" if session == "admin" else "USER"})

    def do_POST(self):
        if self.headers.get("Transfer-Encoding", "").lower() == "chunked":
            chunks = []
            while True:
                size = int(self.rfile.readline().split(b";", 1)[0], 16)
                if size == 0:
                    self.rfile.readline()
                    break
                chunks.append(self.rfile.read(size))
                self.rfile.read(2)
            raw = b"".join(chunks)
        else:
            raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        body = json.loads(raw)
        calls.append(body)
        self.reply(200, {"success": True, "stage": "qa", "qa": {"answer": "真实模拟回答：" + body["prompt"]}})


def check(condition, name):
    global checks
    if not condition:
        raise AssertionError(name)
    checks += 1
    print("PASS", name)


def main():
    stub = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
    threading.Thread(target=stub.serve_forever, daemon=True).start()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    libs = OUT / "lib"
    libs.mkdir(exist_ok=True)
    with zipfile.ZipFile(ROOT / "module-c-web/target/module-c-web-1.0-SNAPSHOT.jar") as jar:
        for name in jar.namelist():
            if name.startswith("BOOT-INF/lib/") and name.endswith(".jar"):
                (libs / Path(name).name).write_bytes(jar.read(name))
    env = os.environ.copy()
    env["ABE_CODEGEN_BASE_URL"] = f"http://127.0.0.1:{stub.server_port}"
    classpath = os.pathsep.join([str(ROOT / "module-c-web/target/classes"), str(libs / "*")])
    log = (OUT / "server.log").open("w", encoding="utf-8")
    process = subprocess.Popen(["java", "-cp", classpath, "com.abe.web.WebApplication",
                                f"--server.port={port}", "--server.address=127.0.0.1",
                                f"--plugin.gateway.url=http://127.0.0.1:{stub.server_port}"],
                               cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    def request(path, user=None, body=None, method=None, plugin=False, origin=None):
        headers = {"Content-Type": "application/json"}
        if user:
            headers["Cookie"] = "ABESESSION=" + user
        if plugin:
            headers["X-ABE-Plugin"] = "abe-workbench"
        if origin:
            headers["Origin"] = origin
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api" + path,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as failure:
            raw = failure.read().decode("utf-8", errors="replace")
            try:
                body = json.loads(raw)
            except ValueError:
                body = {"message": raw}
            return failure.code, body

    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError("C 启动失败，请查看 outputs/history-isolation/server.log")
            try:
                if request("/history")[0] == 401:
                    break
            except OSError:
                pass
            time.sleep(.2)
        else:
            raise RuntimeError("C 启动超时")

        for path in ("/history", "/runs", "/runs/nonexistent"):
            check(request(path)[0] == 401, "匿名读取被拒绝 " + path)
        check(request("/history", method="DELETE")[0] == 401, "匿名清空被拒绝")
        check(request("/chat/dispatch", body={"prompt": "test"})[0] == 401, "匿名提交被拒绝")
        check(request("/runs", body={}, plugin=True, origin="http://localhost:5173")[0] == 401,
              "浏览器伪造插件头被拒绝")
        check(request("/history", "expired")[0] == 401, "过期会话被拒绝")
        check(request("/history", "offline")[0] == 503, "认证不可用时拒绝放行")

        result = request("/chat/dispatch", "alice", {"prompt": "我的原始问题", "userId": "bob"})[1]["data"]
        rid = result["runId"]
        check(calls[-1]["userId"] == "alice", "伪造用户名被真实会话覆盖")
        check(request("/history", "bob")[1]["data"] == [], "另一账号看不到历史")
        check(request("/history", "admin")[1]["data"] == [], "管理员不默认查看他人原文")
        check(len(request("/history", "alice")[1]["data"]) == 1, "本人可查看历史")
        check(request("/runs/" + rid, "bob")[0] == 404, "跨账号直链被拒绝")
        check(request("/runs", "bob")[1]["data"] == [], "运行列表隔离")
        check(request("/runs/" + rid, plugin=True)[0] == 401, "插件头无法绕过读取认证")
        check(request("/runs/" + rid + "/events", "bob", {"stage": "test"})[0] == 404, "跨账号追加被拒绝")
        count = len(calls)
        check(request("/chat/dispatch", "bob", {"prompt": "forged", "runId": rid})[0] == 404
              and len(calls) == count, "跨账号续聊在调用网关前被拒绝")

        request("/chat/dispatch", "bob", {"prompt": "另一用户自己的问题"})
        request("/history", "bob", method="DELETE")
        check(len(request("/history", "alice")[1]["data"]) == 1, "清空历史不影响其他账号")
        continued = request("/chat/dispatch", "alice", {"prompt": "后续加密需求", "runId": rid})[1]["data"]
        check(continued["runId"] == rid, "继续对话复用旧链接")
        restored = request("/runs/" + rid, "alice")[1]["data"]
        check([t["prompt"] for t in restored["turns"]] == ["我的原始问题", "后续加密需求"], "旧链接恢复完整提问顺序")
        check(restored["turns"][0]["result"]["qa"]["answer"] == "真实模拟回答：我的原始问题", "恢复真实回答")
        event = {"stage": "execution", "payload": {"execution": {"taskId": "test-task", "outcome": "SUCCESS",
                 "recovered": "DO-NOT-STORE", "plaintext": "DO-NOT-STORE"}}}
        request("/runs/" + rid + "/events", "alice", event)
        request("/runs/" + rid + "/events", "alice", event)
        snapshot = request("/runs/" + rid, "alice")[1]["data"]
        check("DO-NOT-STORE" not in json.dumps(snapshot), "恢复原文不写入执行回执")
        check(len(snapshot["turns"]) == 3, "执行回执重试不重复追加")
        check("_owner" not in json.dumps(snapshot), "内部归属标记不返回前端")

        pending = request("/chat/dispatch", body={"prompt": "DSH 原始问题", "userId": "bob"}, plugin=True)[1]["data"]["runId"]
        check(len(request("/history", "alice")[1]["data"]) == 2, "未绑定 DSH 记录不进入公共历史")
        check(request("/runs/" + pending, "alice")[0] == 200, "DSH 入口首次登录绑定")
        check(request("/runs/" + pending, "bob")[0] == 404, "DSH 绑定后他人不可读取")
        check(len(request("/history", "alice")[1]["data"]) == 3, "DSH 历史归入绑定账号")
        check(request("/runs/" + pending + "/events", body={"stage": "test"}, plugin=True)[0] == 404,
              "匿名插件不能修改已绑定会话")
        check(request("/chat/dispatch", "alice", {"prompt": "stale", "runId": "run-missing"})[0] == 404,
              "失效编号不会被重新创建")
        race = request("/runs", body={"prompt": "并发绑定检查"}, plugin=True)[1]["data"]["runId"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda user: request("/runs/" + race, user)[0], ("alice", "bob")))
        check(sorted(statuses) == [200, 404], "并发首次绑定只有一个账号成功")
        print(f"全部 {checks} 项通过；已关闭隔离测试进程。")
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        log.close()
        stub.shutdown()
        stub.server_close()


if __name__ == "__main__":
    main()
