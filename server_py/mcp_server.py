"""MCP server: lets an AI assistant (Claude Desktop, Claude Code, an agent) use the orders DB.

Read tools are safe. `add_order` WRITES, so it validates input and returns clear errors the model can act on.
Run over stdio:  python mcp_server.py
"""
import os
import sqlite3
from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from db import SCHEMA, open_db


def make_server(db: sqlite3.Connection) -> MCPServer:
    mcp = MCPServer("orders", instructions="Query and add customer orders. Amounts are in dollars.")

    @mcp.tool()
    def list_customers() -> list[dict]:
        """List all customers (id and name), sorted by name."""
        return [dict(r) for r in db.execute("SELECT id, name FROM customers ORDER BY name")]

    @mcp.tool()
    def get_totals() -> list[dict]:
        """Total order amount and order count per customer. Customers with no orders show 0."""
        rows = db.execute("""
            SELECT c.name AS customer, COALESCE(SUM(o.amount), 0) AS total, COUNT(o.id) AS orders
            FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
            GROUP BY c.id ORDER BY total DESC, c.name""")
        return [dict(r) for r in rows]

    @mcp.tool()
    def list_orders(customer: str | None = None, limit: int = 20) -> list[dict]:
        """List recent orders, newest first. Optionally filter by exact customer name. Max 100 rows."""
        limit = max(1, min(limit, 100))                      # never let the model pull the whole table
        sql = """SELECT o.id, c.name AS customer, o.amount, o.created_at AS createdAt
                 FROM orders o JOIN customers c ON c.id = o.customer_id"""
        params: list = []
        if customer:
            sql += " WHERE c.name = ?"
            params.append(customer)
        rows = db.execute(sql + " ORDER BY o.id DESC LIMIT ?", (*params, limit))
        return [dict(r) for r in rows]

    @mcp.tool()
    def add_order(customer: str, amount: float) -> dict[str, Any]:
        """Create an order for an existing customer (by name). Amount must be greater than 0."""
        if not amount > 0:
            raise ToolError("amount must be greater than 0")   # ToolError text reaches the model; other exceptions are hidden
        row = db.execute("SELECT id FROM customers WHERE name = ?", (customer,)).fetchone()
        if row is None:
            names = [r["name"] for r in db.execute("SELECT name FROM customers ORDER BY name")]
            raise ToolError(f"unknown customer '{customer}'. Valid customers: {', '.join(names)}")
        cur = db.execute("INSERT INTO orders (customer_id, amount) VALUES (?, ?)", (row["id"], amount))
        db.commit()
        return {"id": cur.lastrowid, "customer": customer, "amount": amount}

    @mcp.resource("orders://schema")
    def schema() -> str:
        """The database schema, so the model knows the tables."""
        return SCHEMA

    return mcp


if __name__ == "__main__":
    make_server(open_db(os.environ.get("ORDERS_DB", "shop_py.db"))).run(transport="stdio")
