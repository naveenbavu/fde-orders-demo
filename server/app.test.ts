import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDb } from "./db.ts";
import { makeApp } from "./app.ts";

async function start() {
  const server = makeApp(openDb(":memory:")).listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, method = "GET", body?: unknown) =>
    fetch(base + path, { method, headers: { "content-type": "application/json" },
                         body: body === undefined ? undefined : JSON.stringify(body) });
  return { server, send };
}

test("totals include customers with no orders", async () => {
  const { server, send } = await start();
  const t = await (await send("/totals")).json();
  assert.deepEqual(t.map((x: any) => [x.customer, x.total]), [["acme", 150], ["globex", 75], ["initech", 0]]);
  server.close();
});

test("create order, then totals change; delete works", async () => {
  const { server, send } = await start();
  const r = await send("/orders", "POST", { customerId: 3, amount: 20 });
  assert.equal(r.status, 201);
  const { id } = await r.json();
  const t = await (await send("/totals")).json();
  assert.equal(t.find((x: any) => x.customer === "initech").total, 20);
  assert.equal((await send(`/orders/${id}`, "DELETE")).status, 204);
  assert.equal((await send(`/orders/${id}`, "DELETE")).status, 404);
  server.close();
});

test("validation and constraints", async () => {
  const { server, send } = await start();
  assert.equal((await send("/orders", "POST", { customerId: 1, amount: -5 })).status, 422);
  assert.equal((await send("/orders", "POST", { customerId: 999, amount: 5 })).status, 404);
  assert.equal((await send("/customers", "POST", { name: "acme" })).status, 409);
  assert.equal((await send("/customers", "POST", { name: "  " })).status, 422);
  server.close();
});

test("SQL injection text is stored as plain text, not executed", async () => {
  const { server, send } = await start();
  const evil = "x'); DROP TABLE orders;--";
  assert.equal((await send("/customers", "POST", { name: evil })).status, 201);
  assert.equal((await send("/orders")).status, 200);   // orders table still exists
  server.close();
});
