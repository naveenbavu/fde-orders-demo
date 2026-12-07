# FDE Orders Demo: React + Node/Python API + SQLite

A small end-to-end app for learning the Forward Deployed Engineer stack.

```
React page (:5173)  ->  API (:3001)  ->  SQLite file
                        |- server/     Node.js + Express + TypeScript
                        '- server_py/  Python + FastAPI (same endpoints, same JSON)
```

Run only **one** API at a time (both use port 3001). The React page works with either.

## How to run it

### 1. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js + npm | 24 or newer (uses built-in `node:sqlite`) | `node -v` |
| Python | 3.12 or newer (only for the FastAPI API) | `python3 --version` |
| Git | any | `git --version` |

No database to install: SQLite is built in, and the `.db` file is created on first start.

### 2. Get the code

```bash
git clone https://github.com/naveenbavu/fde-orders-demo.git
cd fde-orders-demo
```

### 3. Start an API (pick ONE; both listen on port 3001)

**Option A: Node + Express + TypeScript**
```bash
cd server
npm install
npm run dev          # API on http://localhost:3001
```

**Option B: Python + FastAPI**
```bash
cd server_py
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --port 3001 --reload
```
FastAPI also gives interactive docs at http://localhost:3001/docs.

Check it works (new terminal):
```bash
curl http://localhost:3001/totals
# [{"customer":"acme","total":150,"orders":2}, ...]
```

### 4. Start the React UI (second terminal)

```bash
cd web
npm install
npm run dev          # open http://127.0.0.1:5173
```

You should see the customers, a totals table and an orders list. Try adding an order, adding a duplicate customer (error 409) and deleting an order.

### 5. Run the tests

```bash
cd server && npm test                          # Node: 18 tests (API + MCP)
cd server_py && python -m pytest -q            # Python: 31 test cases (venv active)
```

### 6. Reset the data

Stop the API and delete the database file (`server/shop.db` or `server_py/shop_py.db`). It is recreated with sample data on the next start.

### Troubleshooting

| Problem | Fix |
|---|---|
| `EADDRINUSE` / "address already in use" on 3001 | The other API is still running. Stop it: `pkill -f "node --watch"` or `pkill -f uvicorn` |
| Page loads but shows "Failed to fetch" | The API is not running. Start option A or B |
| `Cannot find module 'node:sqlite'` | Node is too old. Upgrade to 24+ |
| `ModuleNotFoundError: fastapi` | Activate the venv and run `pip install -r requirements.txt` |
| Port 5173 busy | Vite picks the next port and prints it; use that URL |

## MCP server (let an AI assistant use the database)

Both stacks have an MCP server exposing the same database over the
[Model Context Protocol](https://modelcontextprotocol.io), so Claude can query and add orders by calling tools
instead of you building a UI. The two servers have identical tools; use whichever matches your stack.

| Tool | Type | What it does |
|---|---|---|
| `list_customers` | read | customers sorted by name |
| `get_totals` | read | total and order count per customer (includes zero-order customers) |
| `list_orders(customer?, limit?)` | read | newest first, limit capped at 100 |
| `add_order(customer, amount)` | **write** | validates; errors tell the model the valid customer names |
| `orders://schema` | resource | the table definitions |

| | Python | TypeScript |
|---|---|---|
| File | `server_py/mcp_server.py` | `server/mcp.ts` |
| SDK | `mcp` 2.x (`MCPServer`) | `@modelcontextprotocol/sdk` 1.x (`McpServer`) + `zod` |
| Run | `python mcp_server.py` | `node mcp.ts` (or `npm run mcp`) |
| Tests | `python -m pytest -q test_mcp.py` | `npm test` (`mcp.test.ts`) |

Connect to **Claude Code** (pick one):
```bash
claude mcp add orders -- /ABS/PATH/server_py/.venv/bin/python /ABS/PATH/server_py/mcp_server.py
claude mcp add orders-ts -- node /ABS/PATH/server/mcp.ts
```
Or **Claude Desktop** (`claude_desktop_config.json`):
```json
{ "mcpServers": { "orders": {
    "command": "/ABS/PATH/server_py/.venv/bin/python",
    "args": ["/ABS/PATH/server_py/mcp_server.py"],
    "env": { "ORDERS_DB": "/ABS/PATH/server_py/shop_py.db" } } } }
```
(TypeScript: `"command": "node", "args": ["/ABS/PATH/server/mcp.ts"]`, with `ORDERS_DB` pointing at `shop.db`.)
Then ask: *"Which customer has the highest total?"* or *"Add a $40 order for globex."*

Design notes: the write tool validates input and returns errors the model can act on, the read tool caps rows,
all SQL uses `?` placeholders, and both have a real stdio subprocess test. Never `console.log` / `print` to stdout
in a stdio MCP server: stdout is the protocol channel. In the Python SDK v2 only `ToolError` messages reach the model;
in the TypeScript SDK return `isError: true`.

## Endpoints

| Method | Path | Notes |
|---|---|---|
| GET | /customers | list |
| POST | /customers | 201, 409 duplicate, 422 blank |
| GET | /orders | JOIN with customers |
| POST | /orders | 201, 404 unknown customer, 422 bad amount |
| DELETE | /orders/:id | 204, 404 |
| GET | /totals | LEFT JOIN + GROUP BY (includes customers with no orders) |

## Notes

- No authentication: local demo only. Add auth before exposing it.
- SQLite is for learning; swap `db.ts` / `db.py` for Postgres in a real project.
