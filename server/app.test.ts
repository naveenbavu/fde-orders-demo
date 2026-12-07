import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("orders list is newest first and has the joined customer name", async () => {
  const { server, send } = await start();
  await send("/orders", "POST", { customerId: 2, amount: 10 });
  const list = await (await send("/orders")).json();
  assert.equal(list[0].customer, "globex");          // newest first
  assert.equal(list[0].amount, 10);
  assert.deepEqual(Object.keys(list[0]).sort(), ["amount", "createdAt", "customer", "id"]);
  assert.deepEqual(list.map((o: any) => o.id), [...list.map((o: any) => o.id)].sort((a, b) => b - a));
  server.close();
});

test("new customer appears in alphabetical customer list", async () => {
  const { server, send } = await start();
  const r = await send("/customers", "POST", { name: "  Aardvark  " });   // name is trimmed
  assert.equal(r.status, 201);
  const names = (await (await send("/customers")).json()).map((c: any) => c.name);
  assert.deepEqual(names, ["Aardvark", "acme", "globex", "initech"]);   // trimmed, sorted by name
  server.close();
});

test("rejects wrong types for order fields", async () => {
  const { server, send } = await start();
  for (const body of [
    { customerId: "1", amount: 5 },       // id as string
    { customerId: 1.5, amount: 5 },       // id not an integer
    { customerId: 1, amount: "5" },       // amount as string
    { customerId: 1, amount: 0 },         // zero is not allowed
    {},                                   // empty body
  ]) {
    assert.equal((await send("/orders", "POST", body)).status, 422, JSON.stringify(body));
  }
  server.close();
});

test("deleting a non-numeric id returns 404, not a crash", async () => {
  const { server, send } = await start();
  assert.equal((await send("/orders/abc", "DELETE")).status, 404);
  server.close();
});

test("a file database keeps data across restarts and is not re-seeded", async () => {
  const dir = mkdtempSync(join(tmpdir(), "shop-"));
  const file = join(dir, "t.db");
  try {
    const db1 = openDb(file);
    db1.prepare("INSERT INTO customers (name) VALUES (?)").run("persisted");
    db1.close();
    const db2 = openDb(file);                        // "restart"
    const names = (db2.prepare("SELECT name FROM customers ORDER BY id").all() as { name: string }[]).map((r) => r.name);
    assert.deepEqual(names, ["acme", "globex", "initech", "persisted"]);   // no duplicate seed rows
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
