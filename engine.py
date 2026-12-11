"""Local shop simulation. Every command commits the journal and the save together."""
from contextlib import closing
from copy import deepcopy
import json
import random
import sqlite3

# SKU, display name, supplier price, retail price, initial order for a new store
CATALOG = (
    ("bread", "Хлеб", 28, 55, 12),
    ("milk", "Молоко", 48, 85, 9),
    ("apple", "Яблоки", 35, 59, 8),
    ("cheese", "Сыр", 85, 145, 7),
    ("juice", "Сок", 47, 90, 6),
    ("coffee", "Кофе", 96, 170, 6),
)
VISITORS = {1: 14, 2: 24, 3: 32}
EXPANSIONS = {1: (40, 1800), 2: (240, 7500)}
NAMES = ("Аня", "Саша", "Федя", "Вика", "Дима", "Костя", "Лена", "Лев", "Рита", "Илья")
KINDS = {
    "open": "Открытие стартовый капитал",
    "buy": "Закупка поставка",
    "sell": "Продажа",
    "miss": "Отказ не хватило товара",
    "auto": "Автозаказ автозакупка",
    "upgrade": "Расширение",
    "withdraw": "Вывод снятие",
}
PAGE_SIZE = 20


class GameError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _integer(value, title, low=0, high=2**63 - 1):
    if type(value) is not int or not low <= value <= high:
        upper = f" до {high}" if high < 2**63 - 1 else ""
        raise GameError(f"{title} — целое число от {low}{upper}.")
    return value


def _product(item):
    sku, name, cost, price, _ = item
    return dict(sku=sku, name=name, cost=cost, price=price, stock=0,
                weight=1.0, served=0, missed=0)


def _find(store, sku):
    for product in store["products"]:
        if product["sku"] == sku:
            return product
    raise GameError("Этого товара пока нет в ассортименте.")


def _store(game, number):
    number = _integer(number, "Номер точки", 1, len(game["stores"]))
    return game["stores"][number - 1]


def _customer(store):
    products = store["products"]
    product = random.choices(products, weights=[p["weight"] for p in products])[0]
    return dict(name=random.choice(NAMES), sku=product["sku"], qty=random.randint(1, 2))


def _available(store):
    surplus = store["revenue"] - store["expenses"] - store["withdrawn"]
    return max(0, min(surplus, store["cash"]))


def _upgrade(game):
    if game["stage"] not in EXPANSIONS:
        return None
    sales, cost = EXPANSIONS[game["stage"]]
    store = game["stores"][0]
    ready = store["sales"] >= sales and store["cash"] >= cost
    return dict(cost=cost, sales=sales, current=store["sales"], ready=ready)


def _view(game):
    view = deepcopy(game)
    view["upgrade"] = _upgrade(game)
    for shop in view["stores"]:
        shop["available"] = _available(shop)
    return view


def _post(db, game, shop, kind, delta, product=None, qty=0):
    """Single entry point for every change of cash or inventory."""
    sku, name, stock = "", "", None
    if shop["cash"] + delta < 0:
        raise GameError(f"Не хватает денег. Нужно ещё {-delta - shop['cash']} ₽.")
    if product:
        sku, name = product["sku"], product["name"]
        stock = product["stock"]
        if kind in {"buy", "auto"}:
            stock += qty
        if kind == "sell":
            stock -= qty
        if stock < 0:
            raise GameError("Недостаточно товара для продажи.")
        product["stock"] = stock
    shop["cash"] += delta
    if kind in {"buy", "auto", "upgrade"}:
        shop["expenses"] -= delta
    if kind == "auto":
        shop["autoSpent"] -= delta
        shop["autoCount"] += 1
    if kind == "sell":
        shop["revenue"] += delta
        shop["sales"] += 1
    if kind == "withdraw":
        shop["withdrawn"] -= delta
        game["wallet"] -= delta
    db.execute(
        """INSERT INTO ledger
           (store, day, kind, sku, name, qty, delta, cash, stock, search)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (shop["id"], game["day"], kind, sku, name, qty, delta, shop["cash"], stock,
         f"{sku} {name} {KINDS[kind]}".casefold()),
    )


def _open(db, game, name, capital, rule):
    catalog = CATALOG[:game["stage"] + 3]
    shop = dict(id=len(game["stores"]) + 1, name=name, cash=0, revenue=0,
                expenses=0, withdrawn=0, sales=0, rule=rule, autoCount=0,
                autoSpent=0, products=[_product(item) for item in catalog])
    game["stores"].append(shop)
    _post(db, game, shop, "open", capital)
    for product, item in zip(shop["products"], catalog):
        qty = item[-1]
        _post(db, game, shop, "buy", -qty * product["cost"], product, qty)
    shop["customer"] = dict(name="Маша", sku="bread", qty=1) if shop["id"] == 1 else _customer(shop)


def _start(db, revision):
    game = dict(day=1, stage=1, revision=revision, wallet=0, stores=[])
    _open(db, game, "На углу", 5000, dict(enabled=False, threshold=3, target=14))
    return game


def _restock(db, game, shop):
    rule = shop["rule"]
    skipped = 0
    if rule["enabled"]:
        for p in shop["products"]:
            if p["stock"] > rule["threshold"]:
                continue
            qty = rule["target"] - p["stock"]
            cost = qty * p["cost"]
            if cost > shop["cash"]:
                skipped += 1
                continue
            _post(db, game, shop, "auto", -cost, p, qty)
    return skipped


def _serve(db, game, shop):
    c = shop["customer"]
    p = _find(shop, c["sku"])
    qty = c["qty"]
    # Small bounded changes keep even a repeatedly unavailable item in demand.
    if p["stock"] >= qty:
        delta = qty * p["price"]
        _post(db, game, shop, "sell", delta, p, qty)
        p["served"] += 1
        p["weight"] = min(2.0, round(p["weight"] + 0.04, 2))
    else:
        delta = 0
        _post(db, game, shop, "miss", 0, p, qty)
        p["missed"] += 1
        p["weight"] = max(0.5, round(p["weight"] - 0.10, 2))
    shop["customer"] = _customer(shop)
    return delta


def _expand(db, game):
    level = _upgrade(game)
    if not level:
        raise GameError("Сеть уже открыта.")
    if not level["ready"]:
        raise GameError(f"Нужно {level['sales']} продаж и {level['cost']} ₽ в кассе.")
    shop = game["stores"][0]
    _post(db, game, shop, "upgrade", -level["cost"])
    game["stage"] += 1
    shop["products"].append(_product(CATALOG[game["stage"] + 2]))
    if game["stage"] == 2:
        return "Магазин открыт! Теперь в продаже сок. Поток вырос до 24 покупателей в день."
    _open(db, game, "У парка", 3500, shop["rule"].copy())
    return "Открылась точка «У парка»! Теперь в обеих точках можно продавать кофе."


def _act(db, game, data):
    shop = _store(game, data.get("store"))
    action = data.get("action")
    before_auto = sum(s["autoCount"] for s in game["stores"])
    skipped = 0
    if action == "buy":
        p = _find(shop, data.get("sku"))
        qty = _integer(data.get("qty"), "Количество", 1, 999)
        cost = qty * p["cost"]
        _post(db, game, shop, "buy", -cost, p, qty)
        message = f"{p['name']} · поступило {qty} шт. Потрачено {cost} ₽."
    elif action == "sell":
        c = shop["customer"]
        p = _find(shop, c["sku"])
        amount = _serve(db, game, shop)
        if amount:
            message = f"{p['name']} · продано {c['qty']} шт. В кассу поступило {amount} ₽."
        else:
            message = f"Заказ не выполнен. {p['name']} · нужно {c['qty']} шт., осталось {p['stock']}."
    elif action == "withdraw":
        amount = _integer(data.get("amount"), "Сумма", 1)
        if amount > _available(shop):
            raise GameError(f"Из заработанных денег доступно {_available(shop)} ₽.")
        _post(db, game, shop, "withdraw", -amount)
        return f"В кошелёк переведено {amount} ₽."
    elif action == "rule":
        enabled = data.get("enabled")
        if type(enabled) is not bool:
            raise GameError("Укажите, включён ли автозаказ.")
        threshold = _integer(data.get("threshold"), "Порог", 0, 99)
        target = _integer(data.get("target"), "Целевой запас", threshold + 1, 100)
        shop["rule"] = dict(enabled=enabled, threshold=threshold, target=target)
        message = "Автозаказ включён." if enabled else "Автозаказ отключён."
    elif action == "reset_weights":
        for p in shop["products"]:
            p.update(weight=1.0, served=0, missed=0)
        return "Веса спроса и счётчики этой точки сброшены. Текущий заказ сохранён."
    elif action == "upgrade":
        message = _expand(db, game)
    elif action == "simulate":
        days = _integer(data.get("days"), "Количество дней", 1, 30)
        if days not in (1, 7, 30):
            raise GameError("Выберите 1, 7 или 30 дней.")
        sales, missed, revenue = 0, 0, 0
        for _ in range(days):
            for store in game["stores"]:
                for _ in range(VISITORS[game["stage"]]):
                    amount = _serve(db, game, store)
                    if amount:
                        sales += 1
                        revenue += amount
                    else:
                        missed += 1
                    skipped += _restock(db, game, store)
            game["day"] += 1
        message = f"Продаж за период — {sales}, отказов — {missed}. Выручка {revenue} ₽."
    else:
        raise GameError("Неизвестное действие.")
    if action == "upgrade":
        for store in game["stores"]:
            skipped += _restock(db, game, store)
    elif action != "simulate":
        skipped = _restock(db, game, shop)
    count = sum(s["autoCount"] for s in game["stores"]) - before_auto
    if count:
        message += f" Автозаказов — {count}."
    if skipped:
        message += f" Из-за нехватки денег пропущено попыток автозаказа — {skipped}."
    return message


def _save(db, game):
    db.execute("INSERT OR REPLACE INTO save VALUES (1, ?)",
               (json.dumps(game, ensure_ascii=False),))


def _load(db):
    return json.loads(db.execute("SELECT data FROM save WHERE id = 1").fetchone()[0])


def initialize(path):
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS save (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS ledger (
                id INTEGER PRIMARY KEY, store INTEGER NOT NULL, day INTEGER NOT NULL,
                kind TEXT NOT NULL, sku TEXT NOT NULL, name TEXT NOT NULL,
                qty INTEGER NOT NULL CHECK (qty >= 0), delta INTEGER NOT NULL,
                cash INTEGER NOT NULL CHECK (cash >= 0), stock INTEGER CHECK (stock >= 0),
                search TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS ledger_store_day ON ledger(store, day, id);
        """)
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM save").fetchone():
            _save(db, _start(db, 0))


def state(path):
    with closing(sqlite3.connect(path)) as db:
        return _view(_load(db))


def apply(path, data):
    if not isinstance(data, dict):
        raise GameError("Ожидается объект JSON.")
    revision = _integer(data.get("revision"), "Версия игры")
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        game = _load(db)
        if game["revision"] != revision:
            raise GameError("Игра уже изменилась. Обновите страницу.", 409)
        if data.get("action") == "reset":
            db.execute("DELETE FROM ledger")
            game = _start(db, revision + 1)
            message = "Началась новая игра."
        else:
            message = _act(db, game, data)
            game["revision"] += 1
        _save(db, game)
        return dict(state=_view(game), message=message)


def _summary(db, shop, start, end):
    # Summarize the entire period. Text and type filters only affect the detail rows.
    sid = shop["id"]
    totals = dict(db.execute(
        """SELECT kind, SUM(delta) FROM ledger
           WHERE store = ? AND day BETWEEN ? AND ? GROUP BY kind""",
        (sid, start, end),
    ))
    revenue = totals.get("sell", 0)
    expenses = -sum(totals.get(k, 0) for k in ("buy", "auto", "upgrade"))
    withdrawn = -totals.get("withdraw", 0)

    def last_cash(day):
        row = db.execute(
            "SELECT cash FROM ledger WHERE store = ? AND day <= ? ORDER BY day DESC, id DESC LIMIT 1",
            (sid, day),
        ).fetchone()
        return row[0] if row else 0

    opening = last_cash(start - 1) + totals.get("open", 0)
    closing_cash = last_cash(end)
    net = revenue - expenses

    # Replay quantities and signed ruble flows, independently of the cached save.
    replay = db.execute(
        """SELECT sku, SUM(delta), SUM(
             CASE WHEN kind IN ('buy', 'auto') THEN qty
                  WHEN kind = 'sell' THEN -qty ELSE 0 END)
           FROM ledger WHERE store = ? GROUP BY sku""", (sid,),
    )
    stock, balance = {}, 0
    for sku, flow, qty in replay:
        if sku:
            stock[sku] = qty
        balance += flow
    balanced = (
        opening + net - withdrawn == closing_cash
        and balance == shop["cash"]
        and all(stock.get(p["sku"], 0) == p["stock"] for p in shop["products"])
    )
    return dict(revenue=revenue, expenses=expenses, withdrawn=withdrawn, net=net,
                opening=opening, closing=closing_cash, balanced=balanced)


def ledger(path, params):
    def number(key, default):
        raw = str(params.get(key, default))
        if raw == "":
            return default
        if not raw.isascii() or not raw.isdigit() or len(raw) > 10:
            raise GameError("Укажите целый положительный номер дня, точки или страницы.")
        return _integer(int(raw), "Номер", 1, 9_999_999_999)

    sid, page = number("store", 1), number("page", 1)
    start, end = number("start", 1), number("end", 9_999_999_999)
    if end < start:
        raise GameError("Начало периода должно быть не позже конца.")
    query, kind = params.get("q", "").strip().casefold(), params.get("kind", "")
    if kind and kind not in KINDS:
        raise GameError("Неизвестный тип операции.")
    if len(query) > 200:
        raise GameError("Введите до 200 символов для поиска.")

    where = "store = ? AND day BETWEEN ? AND ?"
    args = [sid, start, end]
    if kind:
        where += " AND kind = ?"
        args.append(kind)
    if query:
        where += " AND (instr(search, ?) > 0 OR CAST(id AS TEXT) = ?)"
        args.extend([query, query.lstrip("#")])
    with closing(sqlite3.connect(path)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN")
        shop = _store(_load(db), sid)
        total = db.execute(f"SELECT COUNT(*) FROM ledger WHERE {where}", args).fetchone()[0]
        pages = max(1, (total + PAGE_SIZE - 1) // PAGE_SIZE)
        page = min(page, pages)
        rows = db.execute(
            f"""SELECT id, store, day, kind, sku, name, qty, delta, cash, stock
                FROM ledger WHERE {where} ORDER BY day DESC, id DESC LIMIT ? OFFSET ?""",
            [*args, PAGE_SIZE, (page - 1) * PAGE_SIZE],
        ).fetchall()
        return dict(page=page, pages=pages, total=total, rows=[dict(r) for r in rows],
                    summary=_summary(db, shop, start, end))
