import sqlite3
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, StrictFloat, StrictInt, StrictStr, field_validator

from db import open_db


class CustomerIn(BaseModel):
    name: StrictStr

    @field_validator("name")
    @classmethod
    def not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name required")
        return v


class OrderIn(BaseModel):
    customerId: StrictInt                  # no "1" or 1.0: JSON integer only, like the Node version
    amount: StrictFloat | StrictInt = Field(gt=0)


def make_app(db: sqlite3.Connection) -> FastAPI:
    app = FastAPI(title="Orders API (Python)")
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

    @app.get("/customers")
    def customers():
        return [dict(r) for r in db.execute("SELECT id, name FROM customers ORDER BY name")]

    @app.post("/customers", status_code=201)
    def add_customer(body: CustomerIn):
        try:
            cur = db.execute("INSERT INTO customers (name) VALUES (?)", (body.name,))  # ? = safe from SQL injection
            db.commit()
        except sqlite3.IntegrityError:
            raise HTTPException(409, f"customer '{body.name}' already exists")
        return {"id": cur.lastrowid, "name": body.name}

    @app.get("/orders")
    def orders():
        rows = db.execute("""
            SELECT o.id, c.name AS customer, o.amount, o.created_at AS createdAt
            FROM orders o JOIN customers c ON c.id = o.customer_id
            ORDER BY o.id DESC""")
        return [dict(r) for r in rows]

    @app.post("/orders", status_code=201)
    def add_order(body: OrderIn):
        try:
            cur = db.execute("INSERT INTO orders (customer_id, amount) VALUES (?, ?)", (body.customerId, body.amount))
            db.commit()
        except sqlite3.IntegrityError:
            raise HTTPException(404, "customer not found")
        return {"id": cur.lastrowid, "customerId": body.customerId, "amount": body.amount}

    @app.delete("/orders/{order_id}", status_code=204)
    def delete_order(order_id: int):
        cur = db.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        db.commit()
        if cur.rowcount == 0:
            raise HTTPException(404, "order not found")
        return Response(status_code=204)

    @app.get("/totals")
    def totals():
        rows = db.execute("""
            SELECT c.name AS customer, COALESCE(SUM(o.amount), 0) AS total, COUNT(o.id) AS orders
            FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
            GROUP BY c.id ORDER BY total DESC, c.name""")
        return [dict(r) for r in rows]

    return app
