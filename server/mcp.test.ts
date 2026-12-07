import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openDb } from "./db.ts";
import { makeMcpServer } from "./mcp.ts";

// A fresh in-memory server + client per test: no processes, no network.
async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await makeMcpServer(openDb(":memory:")).connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}
const data = (r: any) => r.structuredContent.result;

test("lists the expected tools", async () => {
  const c = await connect();
  const names = (await c.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["add_order", "get_totals", "list_customers", "list_orders"]);
  await c.close();
});

test("get_totals includes customer with no orders", async () => {
  const c = await connect();
  const t = data(await c.callTool({ name: "get_totals", arguments: {} }));
  assert.deepEqual(t.map((x: any) => [x.customer, x.total]), [["acme", 150], ["globex", 75], ["initech", 0]]);
  await c.close();
});

test("list_orders: filter, limit and cap", async () => {
  const c = await connect();
  const acme = data(await c.callTool({ name: "list_orders", arguments: { customer: "acme" } }));
  assert.deepEqual(acme.map((r: any) => r.customer), ["acme", "acme"]);
  assert.equal(data(await c.callTool({ name: "list_orders", arguments: { limit: 1 } })).length, 1);
  assert.equal(data(await c.callTool({ name: "list_orders", arguments: { limit: 99999 } })).length, 3);
  await c.close();
});

test("add_order then totals change", async () => {
  const c = await connect();
  const added = data(await c.callTool({ name: "add_order", arguments: { customer: "initech", amount: 20 } }));
  assert.equal(added.customer, "initech");
  const totals = data(await c.callTool({ name: "get_totals", arguments: {} }));
  assert.equal(totals.find((x: any) => x.customer === "initech").total, 20);
  await c.close();
});

test("add_order errors are clear and flagged isError", async () => {
  const c = await connect();
  const cases: [any, string][] = [
    [{ customer: "nobody", amount: 5 }, "Valid customers"],      // tells the model how to fix it
    [{ customer: "acme", amount: -1 }, "greater than 0"],
    [{ customer: "acme", amount: 0 }, "greater than 0"],
  ];
  for (const [args, hint] of cases) {
    const r: any = await c.callTool({ name: "add_order", arguments: args });
    assert.equal(r.isError, true);
    assert.ok(r.content[0].text.includes(hint), r.content[0].text);
  }
  await c.close();
});

test("wrong argument types are rejected by the schema", async () => {
  const c = await connect();
  const r: any = await c.callTool({ name: "add_order", arguments: { customer: "acme", amount: "5" } }).catch((e) => ({ isError: true, err: e }));
  assert.equal(r.isError, true);
  await c.close();
});

test("SQL injection in the customer filter matches nothing", async () => {
  const c = await connect();
  const rows = data(await c.callTool({ name: "list_orders", arguments: { customer: "x' OR '1'='1" } }));
  assert.deepEqual(rows, []);
  await c.close();
});

test("schema resource is readable", async () => {
  const c = await connect();
  const r: any = await c.readResource({ uri: "orders://schema" });
  assert.ok(r.contents[0].text.includes("CREATE TABLE IF NOT EXISTS orders"));
  await c.close();
});

test("real stdio round trip: spawn the server like Claude Desktop does", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mcp-"));
  try {
    const transport = new StdioClientTransport({
      command: process.execPath, args: ["mcp.ts"], env: { ...process.env, ORDERS_DB: join(dir, "m.db") } as Record<string, string>,
    });
    const c = new Client({ name: "test", version: "1.0.0" });
    await c.connect(transport);
    const names = data(await c.callTool({ name: "list_customers", arguments: {} })).map((x: any) => x.name);
    assert.deepEqual(names, ["acme", "globex", "initech"]);
    await c.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
