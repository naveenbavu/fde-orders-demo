// MCP server: lets an AI assistant (Claude Desktop, Claude Code, an agent) use the orders DB.
// Read tools are safe. add_order WRITES, so it validates and returns errors the model can act on.
// Run over stdio:  node mcp.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { openDb, SCHEMA } from "./db.ts";

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: { result: data },
});
// isError tells the model the call failed; the text tells it how to fix the call.
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

export function makeMcpServer(db: DatabaseSync): McpServer {
  const server = new McpServer({ name: "orders", version: "1.0.0" },
    { instructions: "Query and add customer orders. Amounts are in dollars." });

  server.registerTool("list_customers",
    { description: "List all customers (id and name), sorted by name.", inputSchema: {} },
    async () => ok(db.prepare("SELECT id, name FROM customers ORDER BY name").all()));

  server.registerTool("get_totals",
    { description: "Total order amount and order count per customer. Customers with no orders show 0.", inputSchema: {} },
    async () => ok(db.prepare(`
      SELECT c.name AS customer, COALESCE(SUM(o.amount), 0) AS total, COUNT(o.id) AS orders
      FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
      GROUP BY c.id ORDER BY total DESC, c.name`).all()));

  server.registerTool("list_orders",
    {
      description: "List recent orders, newest first. Optionally filter by exact customer name. Max 100 rows.",
      inputSchema: { customer: z.string().optional(), limit: z.number().int().default(20) },
    },
    async ({ customer, limit }) => {
      const capped = Math.max(1, Math.min(limit, 100));    // never let the model pull the whole table
      let sql = `SELECT o.id, c.name AS customer, o.amount, o.created_at AS createdAt
                 FROM orders o JOIN customers c ON c.id = o.customer_id`;
      const params: (string | number)[] = [];
      if (customer) { sql += " WHERE c.name = ?"; params.push(customer); }
      return ok(db.prepare(sql + " ORDER BY o.id DESC LIMIT ?").all(...params, capped));
    });

  server.registerTool("add_order",
    {
      description: "Create an order for an existing customer (by name). Amount must be greater than 0.",
      inputSchema: { customer: z.string(), amount: z.number() },
    },
    async ({ customer, amount }) => {
      if (!(amount > 0)) return fail("amount must be greater than 0");
      const row = db.prepare("SELECT id FROM customers WHERE name = ?").get(customer) as { id: number } | undefined;
      if (!row) {
        const names = (db.prepare("SELECT name FROM customers ORDER BY name").all() as { name: string }[]).map((r) => r.name);
        return fail(`unknown customer '${customer}'. Valid customers: ${names.join(", ")}`);
      }
      const r = db.prepare("INSERT INTO orders (customer_id, amount) VALUES (?, ?)").run(row.id, amount);
      return ok({ id: Number(r.lastInsertRowid), customer, amount });
    });

  server.registerResource("schema", "orders://schema",
    { description: "The database schema, so the model knows the tables.", mimeType: "text/plain" },
    async (uri) => ({ contents: [{ uri: uri.href, text: SCHEMA }] }));

  return server;
}

// Only start when run directly (so tests can import makeMcpServer without side effects)
if (import.meta.main) {
  const server = makeMcpServer(openDb(process.env.ORDERS_DB ?? "shop.db"));
  await server.connect(new StdioServerTransport());   // stdout is the protocol: never console.log here
}
