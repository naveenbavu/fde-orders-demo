import express from "express";
import cors from "cors";
import type { DatabaseSync } from "node:sqlite";

export function makeApp(db: DatabaseSync) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/customers", (_req, res) => {
    res.json(db.prepare("SELECT id, name FROM customers ORDER BY name").all());
  });

  app.post("/customers", (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name) return res.status(422).json({ error: "name required" });
    try {
      // ? placeholders: never build SQL with string concatenation (SQL injection)
      const r = db.prepare("INSERT INTO customers (name) VALUES (?)").run(name);
      res.status(201).json({ id: Number(r.lastInsertRowid), name });
    } catch {
      res.status(409).json({ error: `customer '${name}' already exists` });
    }
  });

  app.get("/orders", (_req, res) => {
    res.json(db.prepare(`
      SELECT o.id, c.name AS customer, o.amount, o.created_at AS createdAt
      FROM orders o JOIN customers c ON c.id = o.customer_id
      ORDER BY o.id DESC`).all());
  });

  app.post("/orders", (req, res) => {
    const { customerId, amount } = req.body ?? {};
    if (!Number.isInteger(customerId) || typeof amount !== "number" || !(amount > 0)) {
      return res.status(422).json({ error: "customerId (int) and amount (> 0) required" });
    }
    try {
      const r = db.prepare("INSERT INTO orders (customer_id, amount) VALUES (?, ?)").run(customerId, amount);
      res.status(201).json({ id: Number(r.lastInsertRowid), customerId, amount });
    } catch {
      res.status(404).json({ error: "customer not found" });
    }
  });

  app.delete("/orders/:id", (req, res) => {
    const r = db.prepare("DELETE FROM orders WHERE id = ?").run(Number(req.params.id));
    if (r.changes === 0) return res.status(404).json({ error: "order not found" });
    res.status(204).end();
  });

  // LEFT JOIN keeps customers with zero orders
  app.get("/totals", (_req, res) => {
    res.json(db.prepare(`
      SELECT c.name AS customer, COALESCE(SUM(o.amount), 0) AS total, COUNT(o.id) AS orders
      FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
      GROUP BY c.id ORDER BY total DESC, c.name`).all());
  });

  return app;
}
