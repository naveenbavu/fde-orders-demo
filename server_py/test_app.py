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


def test_orders_list_is_newest_first_with_joined_customer(client):
    client.post("/orders", json={"customerId": 2, "amount": 10})
    orders = client.get("/orders").json()
    assert orders[0]["customer"] == "globex" and orders[0]["amount"] == 10
    ids = [o["id"] for o in orders]
    assert ids == sorted(ids, reverse=True)


def test_new_customer_is_trimmed_and_listed_sorted(client):
    assert client.post("/customers", json={"name": "  Aardvark  "}).status_code == 201
    names = [c["name"] for c in client.get("/customers").json()]
    assert names == ["Aardvark", "acme", "globex", "initech"]


@pytest.mark.parametrize("body", [
    {"customerId": 1.5, "amount": 5},       # id not an integer
    {"customerId": 1, "amount": 0},         # zero not allowed
    {"customerId": 1, "amount": "abc"},     # not a number
    {"customerId": "x", "amount": 5},       # id not a number
    {"customerId": 1},                      # missing amount
    {},                                     # empty body
])
def test_rejects_bad_order_bodies(client, body):
    assert client.post("/orders", json=body).status_code == 422


@pytest.mark.parametrize("body", [
    {"customerId": "1", "amount": 5},       # id as string
    {"customerId": 1, "amount": "5"},       # amount as string
    {"customerId": 1.0, "amount": 5},       # id as float
    {"customerId": True, "amount": 5},      # bool is not an integer
])
def test_strict_types_like_node_version(client, body):
    assert client.post("/orders", json=body).status_code == 422


def test_integer_and_decimal_amounts_both_work(client):
    assert client.post("/orders", json={"customerId": 1, "amount": 5}).status_code == 201
    assert client.post("/orders", json={"customerId": 1, "amount": 5.25}).status_code == 201


def test_customer_name_must_be_a_string(client):
    assert client.post("/customers", json={"name": 123}).status_code == 422


def test_delete_with_non_numeric_id_is_422(client):
    # FastAPI validates the path type itself (Node version returns 404 here).
    assert client.delete("/orders/abc").status_code == 422


def test_file_database_persists_and_is_not_reseeded(tmp_path):
    path = str(tmp_path / "t.db")
    db1 = open_db(path)
    db1.execute("INSERT INTO customers (name) VALUES (?)", ("persisted",))
    db1.commit()
    db1.close()
    db2 = open_db(path)                      # "restart"
    names = [r["name"] for r in db2.execute("SELECT name FROM customers ORDER BY id")]
    assert names == ["acme", "globex", "initech", "persisted"]
    db2.close()
