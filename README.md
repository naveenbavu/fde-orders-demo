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

### How to build an MCP server (walkthrough of this code)

**The idea.** MCP is a standard way for an AI app (Claude Code, Claude Desktop) to use your code. Your program lists
its *tools*, the AI picks one, your code runs it, and the result goes back to the AI. The AI never touches the
database directly; it can only do what your tools allow, so the tools are where safety lives.

```
Claude  --"call get_totals"-->  MCP server (your code)  --SQL-->  database
        <------ result ------
```

The AI app starts your server as a subprocess and talks to it over stdin/stdout (**stdio**).
So a stdio server must never print to stdout: that channel is the protocol. Log to stderr.

**Steps**
1. Create the server object with a name.
2. Write a normal function for each action the AI may take.
3. Register each as a **tool**. The function name, description and typed arguments become the tool's schema.
4. Start the server on stdio.
5. Tell the AI app how to launch it (`claude mcp add ...`, above).

**Python (`server_py/mcp_server.py`)**
```python
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

mcp = MCPServer("orders", instructions="Query and add customer orders.")   # 1. server + what it is for

@mcp.tool()                                                  # 2-3. a function becomes a tool
def list_orders(customer: str | None = None, limit: int = 20) -> list[dict]:
    """List recent orders, newest first. Optionally filter by exact customer name. Max 100 rows."""
    limit = max(1, min(limit, 100))                          # safety: cap what the model can pull
    ...                                                      # SQL uses "?" placeholders (no injection)

@mcp.tool()
def add_order(customer: str, amount: float) -> dict:
    """Create an order for an existing customer (by name). Amount must be greater than 0."""
    if not amount > 0:
        raise ToolError("amount must be greater than 0")     # ToolError text reaches the model
    ...
    raise ToolError(f"unknown customer '{customer}'. Valid customers: {names}")   # tells it how to retry

@mcp.resource("orders://schema")                             # read-only data, not an action
def schema() -> str: ...

mcp.run(transport="stdio")                                   # 4. start
```

**TypeScript (`server/mcp.ts`)**
```ts
const server = new McpServer({ name: "orders", version: "1.0.0" });

server.registerTool("add_order",
  { description: "Create an order for an existing customer (by name). Amount must be greater than 0.",
    inputSchema: { customer: z.string(), amount: z.number() } },          // zod schema = input validation
  async ({ customer, amount }) => {
    if (!(amount > 0)) return { content: [{ type: "text", text: "amount must be greater than 0" }], isError: true };
    ...
  });

await server.connect(new StdioServerTransport());
```

| | Python | TypeScript |
|---|---|---|
| Tool description | Docstring | `description` field |
| Input schema | Type hints | `zod` schema |
| Report an error | `raise ToolError(...)` | return `isError: true` |
| Start | `.run(transport="stdio")` | `server.connect(new StdioServerTransport())` |

**What happens on a request** ("Add a $40 order for globex"): Claude reads the tool list, sends
`{customer: "globex", amount: 40}`, the SDK checks the types, your function validates and runs the SQL, and the
result goes back to Claude, which answers you.

**Tips**
- **The description is all the model sees.** Write it for the model: what the tool does and its limits.
- **Small, specific tools** (`get_totals`) beat one `run_sql` tool that lets the model write any query.
- **Treat model input as untrusted:** validate, use `?` placeholders, cap sizes.
- **Be careful with write tools.** Keep them narrow and validated; Claude Code also asks the user first.
- **Make errors helpful:** say what was wrong and list the valid options so the model can retry.
- **Test it:** call each tool in memory, plus one test that spawns the real server as a subprocess.

To make your own, copy `mcp_server.py` (or `mcp.ts`) and replace the tools. The server setup stays the same.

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
