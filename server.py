#!/usr/bin/env python3
"""아기 태동 기록 PWA 로컬 서버 & PC-스마트폰 동기화 런처."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from functools import partial
import http.server
import ipaddress
import json
import os
import socket
import sys
import threading
import urllib.parse
import webbrowser

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SYNC_FILE = os.path.join(BASE_DIR, "sync_data.json")
SYNC_LOCK = threading.Lock()
MAX_POST_BYTES = 10 * 1024 * 1024  # 10 MB


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def is_private_lan_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
        return (
            ip_obj.version == 4
            and not ip_obj.is_loopback
            and not ip_obj.is_link_local
            and ip_obj.is_private
        )
    except ValueError:
        return False


def get_lan_ips() -> list[str]:
    """같은 와이파이 내 스마트폰이 접속할 수 있는 PC의 로컬 IPv4 주소 목록을 반환한다."""
    candidates: list[str] = []

    for target in (("8.8.8.8", 80), ("1.1.1.1", 80), ("192.168.0.1", 80)):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.settimeout(0.2)
            sock.connect(target)
            ip_addr = sock.getsockname()[0]
            if ip_addr and not ip_addr.startswith("127.") and not ip_addr.startswith("169.254."):
                if ip_addr not in candidates:
                    candidates.append(ip_addr)
        except OSError:
            pass
        finally:
            sock.close()

    try:
        _, _, host_ips = socket.gethostbyname_ex(socket.gethostname())
        for ip_addr in host_ips:
            if ip_addr and not ip_addr.startswith("127.") and not ip_addr.startswith("169.254."):
                if ip_addr not in candidates:
                    candidates.append(ip_addr)
    except OSError:
        pass

    # 사설 LAN 대역(192.168.x.x, 10.x.x.x 등)을 우선 정렬
    candidates.sort(key=lambda ip: (0 if is_private_lan_ip(ip) else 1))
    return candidates


def load_sync_data() -> dict:
    with SYNC_LOCK:
        if not os.path.exists(SYNC_FILE):
            return {
                "version": 2,
                "updatedAt": None,
                "userProfile": None,
                "kicks": [],
                "sessions": [],
                "contractions": [],
            }
        try:
            with open(SYNC_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                raise ValueError("Invalid JSON root")
            kicks = data.get("kicks") if isinstance(data.get("kicks"), list) else []
            sessions = data.get("sessions") if isinstance(data.get("sessions"), list) else []
            contractions = data.get("contractions") if isinstance(data.get("contractions"), list) else []
            user_profile = data.get("userProfile") if isinstance(data.get("userProfile"), dict) else None
            return {
                "version": int(data.get("version", 2) or 2),
                "updatedAt": data.get("updatedAt"),
                "userProfile": user_profile,
                "kicks": kicks,
                "sessions": sessions,
                "contractions": contractions,
            }
        except (OSError, ValueError, TypeError):
            return {
                "version": 2,
                "updatedAt": None,
                "userProfile": None,
                "kicks": [],
                "sessions": [],
                "contractions": [],
            }


def save_sync_data(payload: dict) -> dict:
    kicks = payload.get("kicks")
    sessions = payload.get("sessions")
    if not isinstance(kicks, list) or not isinstance(sessions, list):
        raise ValueError("'kicks' and 'sessions' must be arrays")
    contractions = payload.get("contractions") if isinstance(payload.get("contractions"), list) else []
    user_profile = payload.get("userProfile") if isinstance(payload.get("userProfile"), dict) else None

    record = {
        "version": 2,
        "updatedAt": utc_now_iso(),
        "userProfile": user_profile,
        "kicks": kicks,
        "sessions": sessions,
        "contractions": contractions,
    }
    tmp_path = f"{SYNC_FILE}.tmp.{threading.get_ident()}"
    with SYNC_LOCK:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, SYNC_FILE)
    return record


class FetalTrackerHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
    }

    def end_headers(self) -> None:
        parsed_path = urllib.parse.urlparse(self.path).path
        if parsed_path.startswith("/api/") or parsed_path.endswith("/sw.js") or parsed_path == "/sw.js":
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def send_json(self, status_code: int, data: dict) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/info":
            port = self.server.server_port
            lan_ips = get_lan_ips()
            lan_urls = [f"http://{ip}:{port}" for ip in lan_ips]
            sync_data = load_sync_data()
            has_data = len(sync_data["kicks"]) > 0 or len(sync_data["sessions"]) > 0 or os.path.exists(SYNC_FILE)
            self.send_json(
                200,
                {
                    "ok": True,
                    "port": port,
                    "localUrl": f"http://localhost:{port}",
                    "lanUrls": lan_urls,
                    "hasSyncData": has_data,
                    "updatedAt": sync_data.get("updatedAt"),
                },
            )
            return

        if parsed.path == "/api/data":
            data = load_sync_data()
            self.send_json(200, {"ok": True, **data})
            return

        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/api/data":
            self.send_json(404, {"ok": False, "error": "Not found"})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"ok": False, "error": "Invalid Content-Length"})
            return

        if content_length <= 0 or content_length > MAX_POST_BYTES:
            self.send_json(400, {"ok": False, "error": "Invalid payload size"})
            return

        try:
            raw_body = self.rfile.read(content_length)
            payload = json.loads(raw_body.decode("utf-8"))
            saved = save_sync_data(payload)
            self.send_json(
                200,
                {
                    "ok": True,
                    "updatedAt": saved["updatedAt"],
                    "kicksCount": len(saved["kicks"]),
                    "sessionsCount": len(saved["sessions"]),
                },
            )
        except (ValueError, UnicodeDecodeError) as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})
        except OSError as exc:
            self.send_json(500, {"ok": False, "error": f"Failed to write sync file: {exc}"})

    def log_message(self, format: str, *args) -> None:
        # 콘솔을 깔끔하게 유지하기 위해 API/오류 위주 또는 간결한 로그 출력
        return


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def create_server(host: str, preferred_port: int, strict_port: bool) -> ReusableThreadingHTTPServer:
    handler_cls = partial(FetalTrackerHandler, directory=BASE_DIR)
    ports_to_try = [preferred_port] if strict_port else list(range(preferred_port, preferred_port + 11))
    last_err: OSError | None = None
    for port in ports_to_try:
        try:
            return ReusableThreadingHTTPServer((host, port), handler_cls)
        except OSError as exc:
            last_err = exc
    raise last_err if last_err else OSError("Unable to bind HTTP server port")


def print_banner(port: int, lan_ips: list[str]) -> None:
    print("=" * 60)
    print("  아기 태동 기록 앱 (PWA · PC & 스마트폰 동기화 서버)")
    print("=" * 60)
    print(f"  [PC 접속 주소]       http://localhost:{port}")
    print(f"  [미니 위젯 주소]     http://localhost:{port}/?widget=1")
    if lan_ips:
        for idx, ip in enumerate(lan_ips):
            label = "  [스마트폰 접속 주소]" if idx == 0 else "  [추가 LAN 주소]     "
            print(f"{label} http://{ip}:{port}")
    else:
        print("  [스마트폰 접속 주소] 로컬 IP를 자동 감지하지 못했습니다 (ipconfig 확인)")
    print("-" * 60)
    print("  1) 같은 와이파이(Wi-Fi)에 연결된 스마트폰 브라우저로 위 주소를 열면")
    print("     바로 기록하고 홈 화면에 앱으로 설치할 수 있어요.")
    print("  2) PC와 스마트폰의 기록은 sync_data.json 파일에 함께 동기화됩니다.")
    print("  3) 스마트폰에서 접속이 안 될 경우 Windows 방화벽에서 Python 허용을 확인하세요.")
    print("  4) 서버를 종료하려면 이 창에서 Ctrl+C 를 누르거나 창을 닫으세요.")
    print("=" * 60)
    sys.stdout.flush()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    parser = argparse.ArgumentParser(description="아기 태동 기록 앱 로컬 PWA & 동기화 서버")
    parser.add_argument("--host", default="0.0.0.0", help="바인딩 호스트 (기본: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=8765, help="포트 번호 (기본: 8765)")
    parser.add_argument("--strict-port", action="store_true", help="지정 포트가 사용 중일 때 자동 변경하지 않음")
    parser.add_argument("--open", action="store_true", help="서버 시작 후 기본 브라우저로 앱 열기")
    args = parser.parse_args()

    try:
        server = create_server(args.host, args.port, args.strict_port)
    except OSError as exc:
        print(f"서버를 시작하지 못했습니다 (포트 {args.port}): {exc}", file=sys.stderr)
        return 1

    actual_port = server.server_port
    lan_ips = get_lan_ips()
    print_banner(actual_port, lan_ips)

    if args.open:
        local_url = f"http://localhost:{actual_port}/index.html"
        threading.Timer(0.4, lambda: webbrowser.open(local_url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버를 안전하게 종료합니다.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
