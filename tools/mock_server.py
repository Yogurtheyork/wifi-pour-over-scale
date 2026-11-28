"""模擬秤：在還沒有硬體時，用電腦假裝成 Arduino，讓 App Inventor App 先開發與測試。

用法（電腦和手機連同一個 Wi-Fi）：
    python3 tools/mock_server.py
然後在 App 裡把 IP 設成這台電腦的區網 IP（終端機會印出來），埠號 8080。

API 和 Arduino 韌體相同：
    GET /weight  → {"grams": 12.3, "seq": 5, "ms": 1234}
    GET /tare    → 歸零
另外多兩個測試用路徑（可以直接用瀏覽器打開）：
    GET /pour/start  開始模擬注水（每 0.1 秒加 1–3 g）
    GET /pour/stop   停止注水
    GET /offline     模擬斷線 10 秒（/weight 不回應）
"""

import json
import random
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8080

state = {"grams": 0.0, "pouring": False, "seq": 0, "offline_until": 0.0}
lock = threading.Lock()
start = time.time()


def simulate():
    while True:
        with lock:
            if state["pouring"]:
                state["grams"] += 1 + random.random() * 2
            state["seq"] += 1
        time.sleep(0.1)


class Handler(BaseHTTPRequestHandler):
    def send_json(self, body, status=200):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        with lock:
            if path == "/weight":
                if time.time() < state["offline_until"]:
                    return  # 不回應，模擬斷線
                noise = (random.random() - 0.5) * 0.6
                self.send_json({
                    "grams": round(max(0.0, state["grams"] + noise), 1),
                    "seq": state["seq"],
                    "ms": int((time.time() - start) * 1000),
                })
            elif path == "/tare":
                state["grams"] = 0.0
                self.send_json({"ok": True})
            elif path == "/pour/start":
                state["pouring"] = True
                self.send_json({"pouring": True})
            elif path == "/pour/stop":
                state["pouring"] = False
                self.send_json({"pouring": False})
            elif path == "/offline":
                state["offline_until"] = time.time() + 10
                self.send_json({"offline_seconds": 10})
            else:
                self.send_json({"error": "not found"}, 404)

    def log_message(self, fmt, *args):
        pass


def local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


if __name__ == "__main__":
    threading.Thread(target=simulate, daemon=True).start()
    print(f"模擬秤啟動：http://{local_ip()}:{PORT}/weight")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
