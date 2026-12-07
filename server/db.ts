import { DatabaseSync } from "node:sqlite";

// File DB survives restarts. Tests pass ":memory:" for a throwaway DB.
export function openDb(path = "shop.db"): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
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
  `);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM customers").get() as { n: number };
  if (n === 0) {
    const add = db.prepare("INSERT INTO customers (name) VALUES (?)");
    ["acme", "globex", "initech"].forEach((c) => add.run(c));
    const ord = db.prepare("INSERT INTO orders (customer_id, amount) VALUES (?, ?)");
    [[1, 100], [1, 50], [2, 75]].forEach(([c, a]) => ord.run(c, a));
  }
  return db;
}
