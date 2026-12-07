# FDE Orders Demo: React + Node/Python API + SQLite

A small end-to-end app for learning the Forward Deployed Engineer stack.

```
React page (:5173)  ->  API (:3001)  ->  SQLite file
                        |- server/     Node.js + Express + TypeScript
                        '- server_py/  Python + FastAPI (same endpoints, same JSON)
```

Run only **one** API at a time (both use port 3001). The React page works with either.

## Run

```bash
# API option A: Node (needs Node 24+ for built-in node:sqlite)
cd server && npm install && npm run dev
npm test

# API option B: Python 3.12+
cd server_py && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --port 3001 --reload      # docs: http://localhost:3001/docs
.venv/bin/python -m pytest -q

# UI
cd web && npm install && npm run dev                 # http://127.0.0.1:5173
```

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
