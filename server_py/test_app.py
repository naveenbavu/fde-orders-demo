import pytest
from fastapi.testclient import TestClient

from app import make_app
from db import open_db


@pytest.fixture
def client():
    return TestClient(make_app(open_db(":memory:")))   # fresh DB per test


def test_totals_include_customers_with_no_orders(client):
    t = client.get("/totals").json()
    assert [(x["customer"], x["total"]) for x in t] == [("acme", 150), ("globex", 75), ("initech", 0)]


def test_create_then_delete_order(client):
    r = client.post("/orders", json={"customerId": 3, "amount": 20})
    assert r.status_code == 201
    oid = r.json()["id"]
    totals = {x["customer"]: x["total"] for x in client.get("/totals").json()}
    assert totals["initech"] == 20
    assert client.delete(f"/orders/{oid}").status_code == 204
    assert client.delete(f"/orders/{oid}").status_code == 404


def test_validation_and_constraints(client):
    assert client.post("/orders", json={"customerId": 1, "amount": -5}).status_code == 422
    assert client.post("/orders", json={"customerId": 999, "amount": 5}).status_code == 404
    assert client.post("/customers", json={"name": "acme"}).status_code == 409
    assert client.post("/customers", json={"name": "  "}).status_code == 422


def test_sql_injection_text_is_just_text(client):
    evil = "x'); DROP TABLE orders;--"
    assert client.post("/customers", json={"name": evil}).status_code == 201
    assert client.get("/orders").status_code == 200


def test_same_json_shape_as_node_version(client):
    o = client.get("/orders").json()[0]
    assert set(o) == {"id", "customer", "amount", "createdAt"}
