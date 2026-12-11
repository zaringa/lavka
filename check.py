"""Сквозная проверка игры через HTTP. Запуск командой python check.py."""

import json
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


@contextmanager
def server(db):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/api/"
    script = Path(__file__).resolve().with_name("server.py")
    proc = subprocess.Popen(
        [sys.executable, str(script), "--port", str(port), "--db", str(db)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            if proc.poll() is not None:
                raise RuntimeError("Сервер завершился при запуске")
            try:
                state = request(url + "state")
            except HTTPError:
                raise
            except URLError:
                time.sleep(0.05)
            else:
                yield url, state
                return
        raise TimeoutError("Сервер не ответил за 5 секунд")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def request(url, data=None):
    body = None if data is None else json.dumps(data).encode()
    req = Request(url, data=body, headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=10) as response:
        return json.load(response)


def reconcile(url, store):
    prefix = f"{url}ledger?store={store['id']}&start=1&end=1000000&page="
    first = request(prefix + "1")
    rows = first["rows"]
    for page in range(2, first["pages"] + 1):
        rows.extend(request(prefix + str(page))["rows"])
    assert len(rows) == len({r["id"] for r in rows}) == first["total"] > 20
    # Отдельно восстанавливаем кассу с нуля. Начальный капитал записан в open.
    cash = 0
    for row in sorted(rows, key=lambda r: r["id"]):
        cash += row["delta"]
        assert 0 <= cash == row["cash"], row
    s = first["summary"]
    assert s["balanced"] and cash == s["closing"] == store["cash"]
    assert s["net"] == s["revenue"] - s["expenses"]
    assert s["opening"] + s["net"] - s["withdrawn"] == cash
    for field in ("revenue", "expenses", "withdrawn"):
        assert s[field] == store[field]
    print(f"Точка {store['id']} · {len(rows)} операций · касса {cash} ₽")


def check(db):
    with server(db) as (url, state):
        def act(action, **params):
            nonlocal state
            data = dict(action=action, store=1, revision=state["revision"], **params)
            state = request(url + "action", data)["state"]
            return state["stores"][0]

        start = state["stores"][0]
        customer = start["customer"]
        item = next(p for p in start["products"] if p["sku"] == customer["sku"])
        qty = customer["qty"]
        stale = state["revision"]
        bought = act("buy", sku=item["sku"], qty=qty)
        assert bought["cash"] == start["cash"] - qty * item["cost"]
        try:
            request(url + "action", dict(action="sell", store=1, revision=stale))
        except HTTPError as exc:
            assert exc.code == 409
            exc.close()
        else:
            raise AssertionError("Сервер принял устаревшую версию игры")
        assert request(url + "state") == state

        sold = act("sell")
        assert sold["cash"] == bought["cash"] + qty * item["price"]
        assert [p["stock"] for p in sold["products"]] == [p["stock"] for p in start["products"]]
        act("rule", enabled=True, threshold=3, target=14)
        for days, stage in [(7, 2), (30, 3)]:
            shop = act("simulate", days=days)
            assert shop["autoCount"] > 0
            assert state["upgrade"]["ready"], state["upgrade"]
            act("upgrade")
            assert state["stage"] == stage
        assert len(state["stores"]) == 2
        act("simulate", days=7)
        act("withdraw", amount=100)
        assert state["wallet"] == 100
        for store in state["stores"]:
            reconcile(url, store)

    with server(db) as (url, saved):
        assert saved == state
        assert any(p["weight"] != 1 for p in saved["stores"][0]["products"])
        before = request(url + "ledger?store=1")
        data = dict(action="reset_weights", store=1, revision=saved["revision"])
        reset = request(url + "action", data)["state"]
        assert all(p["weight"] == 1 for p in reset["stores"][0]["products"])
        assert request(url + "ledger?store=1") == before
        assert reset["stores"][1] == saved["stores"][1]
    print("Проверка пройдена. Временная игра изолирована от основной.")


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        check(Path(directory) / "check.sqlite3")
