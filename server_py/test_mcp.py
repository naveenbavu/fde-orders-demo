import asyncio
import sys

import pytest
from mcp.client import Client
from mcp.client.stdio import StdioServerParameters

from db import open_db
from mcp_server import make_server


def run(coro):
    return asyncio.run(coro)


def call(tool: str, args: dict | None = None):
    """Call one tool on a fresh in-memory server (no processes, no network)."""
    async def go():
        async with Client(make_server(open_db(":memory:"))) as c:
            return await c.call_tool(tool, args or {})
    return run(go())


def test_lists_the_expected_tools():
    async def go():
        async with Client(make_server(open_db(":memory:"))) as c:
            return sorted(t.name for t in (await c.list_tools()).tools)
    assert run(go()) == ["add_order", "get_totals", "list_customers", "list_orders"]


def test_get_totals_includes_customer_with_no_orders():
    r = call("get_totals")
    assert not r.is_error
    got = [(x["customer"], x["total"]) for x in r.structured_content["result"]]
    assert got == [("acme", 150), ("globex", 75), ("initech", 0)]


def test_list_orders_filter_and_limit():
    rows = call("list_orders", {"customer": "acme"}).structured_content["result"]
    assert [r["customer"] for r in rows] == ["acme", "acme"]
    assert len(call("list_orders", {"limit": 1}).structured_content["result"]) == 1
    assert len(call("list_orders", {"limit": 99999}).structured_content["result"]) == 3   # capped at 100, only 3 exist


def test_add_order_then_totals_change():
    async def go():
        async with Client(make_server(open_db(":memory:"))) as c:
            added = await c.call_tool("add_order", {"customer": "initech", "amount": 20})
            totals = await c.call_tool("get_totals", {})
            return added, totals
    added, totals = run(go())
    assert added.structured_content["customer"] == "initech"
    assert {x["customer"]: x["total"] for x in totals.structured_content["result"]}["initech"] == 20


@pytest.mark.parametrize("args,hint", [
    ({"customer": "nobody", "amount": 5}, "Valid customers"),   # error tells the model how to fix it
    ({"customer": "acme", "amount": -1}, "greater than 0"),
    ({"customer": "acme", "amount": 0}, "greater than 0"),
])
def test_add_order_errors_are_clear(args, hint):
    r = call("add_order", args)
    assert r.is_error
    assert hint in r.content[0].text


def test_sql_injection_in_customer_filter_is_harmless():
    r = call("list_orders", {"customer": "x' OR '1'='1"})
    assert r.structured_content["result"] == []          # matched nothing, did not return every row


def test_schema_resource():
    async def go():
        async with Client(make_server(open_db(":memory:"))) as c:
            return await c.read_resource("orders://schema")
    assert "CREATE TABLE IF NOT EXISTS orders" in run(go()).contents[0].text


def test_real_stdio_roundtrip(tmp_path):
    """Spawn the server as a subprocess, exactly how Claude Desktop would."""
    params = StdioServerParameters(command=sys.executable, args=["mcp_server.py"],
                                   env={"ORDERS_DB": str(tmp_path / "mcp.db")})

    async def go():
        async with Client(params) as c:
            return await c.call_tool("list_customers", {})
    r = run(go())
    assert [x["name"] for x in r.structured_content["result"]] == ["acme", "globex", "initech"]
