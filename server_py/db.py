import sqlite3

SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customers (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS orders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  amount      REAL NOT NULL CHECK (amount > 0),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
"""


def open_db(path: str = "shop_py.db") -> sqlite3.Connection:
    # check_same_thread=False: FastAPI runs sync endpoints in a thread pool
    db = sqlite3.connect(path, check_same_thread=False)
    db.row_factory = sqlite3.Row          # rows behave like dicts
    db.executescript(SCHEMA)
    if db.execute("SELECT COUNT(*) FROM customers").fetchone()[0] == 0:
        db.executemany("INSERT INTO customers (name) VALUES (?)", [("acme",), ("globex",), ("initech",)])
        db.executemany("INSERT INTO orders (customer_id, amount) VALUES (?, ?)", [(1, 100), (1, 50), (2, 75)])
        db.commit()
    return db
