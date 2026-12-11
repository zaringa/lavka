"""Domain checks against an isolated SQLite save, no server required."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import random
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import engine


class GameTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "test.db"
        engine.initialize(self.path)
        generator = random.Random(21)
        local_rng = patch.object(engine, "random", generator)
        local_rng.start()
        self.addCleanup(local_rng.stop)

    def state(self):
        return engine.state(self.path)

    def act(self, action, store=1, **params):
        data = dict(action=action, store=store, revision=self.state()["revision"], **params)
        return engine.apply(self.path, data)["state"]["stores"][store - 1]

    def log(self, **params):
        return engine.ledger(self.path, params)

    def test_first_order_and_opening(self):
        self.assertEqual(self.log()["summary"], dict(
            opening=5000, closing=3357, revenue=0, expenses=1643,
            net=-1643, withdrawn=0, balanced=True,
        ))
        self.act("buy", sku="bread", qty=3)
        shop = self.act("sell")
        self.assertEqual(shop["cash"], 3357 - 3 * 28 + 55)
        self.assertEqual(shop["products"][0]["stock"], 14)
        self.assertEqual(shop["products"][0]["weight"], 1.04)
        self.assertEqual(self.log()["rows"][0]["delta"], 55)

    def test_rejected_actions_have_no_side_effects(self):
        before = self.state(), self.log()
        for command, args in [
            ("buy", {"sku": "cheese", "qty": 999}),
            ("buy", {"sku": "coffee", "qty": 1}),
            ("buy", {"sku": "milk", "qty": True}),
            ("buy", {"sku": "apple", "qty": -1}),
            ("buy", {"sku": "apple", "qty": 1.5}),
            ("withdraw", {"amount": 1}),
            ("sell", {"store": 2}),
            ("upgrade", {}),
            ("rule", {"enabled": True, "threshold": 4, "target": 4}),
            ("simulate", {"days": 3}),
        ]:
            with self.subTest(action=command, args=args):
                with self.assertRaises(engine.GameError):
                    self.act(command, **args)
                self.assertEqual((self.state(), self.log()), before)

    def test_single_writer_rejects_duplicate_sale(self):
        data = dict(action="sell", store=1, revision=0)

        def attempt(_):
            try:
                engine.apply(self.path, data)
                return 200
            except engine.GameError as exc:
                return exc.status

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, range(2))), [200, 409])
        self.assertEqual(self.log(kind="sell")["total"], 1)

    def test_mid_update_failure_rolls_back(self):
        original = self.state(), self.log()
        with patch.object(engine, "_save", side_effect=sqlite3.Error("write failed")):
            with self.assertRaises(sqlite3.Error):
                self.act("simulate", days=7)
        self.assertEqual((self.state(), self.log()), original)

    def test_out_of_stock_and_adaptation_reset(self):
        shop = self.act("simulate", days=30)
        self.assertEqual(sum(p["stock"] for p in shop["products"]), 0)
        self.assertTrue(all(p["weight"] == 0.5 for p in shop["products"]))
        after = self.act("sell")
        self.assertEqual(after["cash"], shop["cash"])
        row = self.log()["rows"][0]
        self.assertEqual((row["kind"], row["delta"], row["stock"]), ("miss", 0, 0))
        log = self.log()
        reset = self.act("reset_weights")
        self.assertEqual(reset["customer"], after["customer"])
        self.assertTrue(all(p["weight"] == 1 and not p["served"] and not p["missed"]
                            for p in reset["products"]))
        self.assertEqual(self.log(), log)
        self.assertEqual(self.state()["upgrade"]["current"], shop["sales"])

    def test_auto_at_threshold_and_skip_when_unaffordable(self):
        shop = self.act("rule", enabled=True, threshold=7, target=12)
        self.assertEqual((shop["autoCount"], shop["autoSpent"]), (1, 5 * 85))
        self.assertEqual(self.log(kind="auto")["rows"][0]["stock"], 12)
        self.act("rule", enabled=False, threshold=7, target=12)
        self.act("buy", sku="bread", qty=104)
        poor = self.act("rule", enabled=True, threshold=20, target=30)
        self.assertEqual(poor["autoCount"], 1)
        self.assertEqual(poor["cash"], 20)

    def test_period_filtering_and_withdrawal(self):
        self.act("rule", enabled=True, threshold=3, target=14)
        shop = self.act("simulate", days=7)
        amount = shop["available"]
        self.assertGreater(amount, 0)
        self.assertEqual(self.act("withdraw", amount=amount)["available"], 0)
        self.assertEqual(self.state()["wallet"], amount)
        previous = self.log(end=7)["summary"]
        day = self.log(start=8, end=8)["summary"]
        self.assertEqual(day["opening"], previous["closing"])
        self.assertEqual(day["closing"], day["opening"] - amount)
        self.assertEqual(day["withdrawn"], amount)
        self.assertEqual(day["net"], 0)
        selected = self.log(q="хЛЕБ", kind="sell", start="", end="")
        self.assertEqual(selected["summary"], self.log()["summary"])
        self.assertTrue(selected["total"] > 0)
        self.assertTrue(all(r["sku"] == "bread" and r["kind"] == "sell" for r in selected["rows"]))
        self.assertEqual(self.log(q="' OR 1=1 --")["total"], 0)

    def test_network_keeps_separate_balances(self):
        self.act("rule", enabled=True, threshold=3, target=14)
        self.act("simulate", days=7)
        self.assertEqual(len(self.act("upgrade")["products"]), 5)
        self.act("simulate", days=30)
        self.assertEqual(len(self.act("upgrade")["products"]), 6)
        self.assertIsNone(self.state()["upgrade"])
        self.assertEqual(self.log(store=2, end=37)["summary"]["opening"], 0)
        self.assertEqual(self.log(store=2, start=38)["summary"]["opening"], 3500)
        before = self.log()
        self.act("buy", store=2, sku="bread", qty=1)
        self.assertEqual(self.log(), before)
        self.act("simulate", days=30)
        for store in [1, 2]:
            journal = self.log(store=store)
            self.assertTrue(journal["summary"]["balanced"])
            self.assertGreater(journal["total"], 960)
            self.assertEqual(len(journal["rows"]), 20)

    def test_detects_damaged_ledger(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("UPDATE ledger SET qty = 999 WHERE sku = 'bread'")
        self.assertFalse(self.log()["summary"]["balanced"])

    def test_restart_and_full_reset(self):
        before = self.state()
        self.act("sell")
        saved = self.state()
        engine.initialize(self.path)
        self.assertEqual(self.state(), saved)
        self.act("reset")
        self.assertEqual(self.state(), dict(before, revision=2))
        self.assertEqual(self.log()["total"], 5)


if __name__ == "__main__":
    unittest.main()
