"""Local, single-player server. Run with python3 server.py."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import sqlite3
from urllib.parse import parse_qsl, unquote, urlsplit

import engine

BASE = Path(__file__).resolve().parent
PUBLIC = (BASE / "public").resolve()


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, kind, body):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data, status=200):
        self._send(status, "application/json; charset=utf-8",
                   json.dumps(data, ensure_ascii=False).encode())

    def _action(self):
        # Only same-origin JSON requests can modify a local game from a browser.
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if (origin and origin != f"http://{host}") or self.headers.get("Sec-Fetch-Site") == "cross-site":
            raise engine.GameError("Запрос с другого сайта отклонён.", 403)
        if self.headers.get_content_type() != "application/json":
            raise engine.GameError("Используйте application/json.", 415)
        length = int(self.headers.get("Content-Length", "0"))
        if length < 1 or length > 8192:
            raise engine.GameError("Неверный размер запроса.", 413)
        return engine.apply(self.server.db, json.loads(self.rfile.read(length).decode()))

    def _static(self, path):
        file = (PUBLIC / (unquote(path).lstrip("/") or "index.html")).resolve()
        if not file.is_relative_to(PUBLIC) or file == self.server.db or not file.is_file():
            raise engine.GameError("Файл не найден.", 404)
        kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        self._send(200, kind, file.read_bytes())

    def _handle(self):
        try:
            request = urlsplit(self.path)
            host = self.headers.get("Host", "").split(":")[0].lower()
            if host not in ("127.0.0.1", "localhost"):
                raise engine.GameError("Используйте локальный адрес сервера.", 403)
            if self.command == "POST" and request.path == "/api/action":
                self._json(self._action())
            elif self.command == "POST":
                self._json({"error": "Действие не найдено."}, 404)
            elif request.path == "/api/state":
                self._json(engine.state(self.server.db))
            elif request.path == "/api/ledger":
                query = dict(parse_qsl(request.query, keep_blank_values=True, max_num_fields=10))
                self._json(engine.ledger(self.server.db, query))
            elif request.path.startswith("/api/"):
                self._json({"error": "Адрес API не найден."}, 404)
            else:
                self._static(request.path)
        except engine.GameError as exc:
            self._json({"error": str(exc)}, exc.status)
        except (ValueError, RecursionError):
            self._json({"error": "Проверьте формат запроса."}, 400)
        except sqlite3.Error:
            self._json({"error": "Ошибка базы данных. Проверьте сохранение."}, 500)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError:
            self._json({"error": "Не удалось прочитать файл."}, 500)

    do_GET = do_HEAD = do_POST = _handle


def main():
    parser = argparse.ArgumentParser(description="Локальная игра про магазин")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db", type=Path, default=BASE / "lavka.db")
    args = parser.parse_args()
    path = args.db.resolve()
    if path.is_relative_to(PUBLIC):
        parser.error("Сохранение должно находиться вне public.")
    engine.initialize(path)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.db = path
        print(f"Откройте http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
