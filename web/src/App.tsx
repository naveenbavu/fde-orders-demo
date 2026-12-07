import { useEffect, useState } from "react";

type Customer = { id: number; name: string };
type Order = { id: number; customer: string; amount: number; createdAt: string };
type Total = { customer: string; total: number; orders: number };
const API = "http://localhost:3001";

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
  return r.status === 204 ? (undefined as T) : r.json();
}

export default function App() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [totals, setTotals] = useState<Total[]>([]);
  const [customerId, setCustomerId] = useState<number | "">("");
  const [amount, setAmount] = useState("");
  const [newName, setNewName] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const [c, o, t] = await Promise.all([
      api<Customer[]>("/customers"), api<Order[]>("/orders"), api<Total[]>("/totals"),
    ]);
    setCustomers(c); setOrders(o); setTotals(t);
    setCustomerId((cur) => cur || c[0]?.id || "");
  }
  useEffect(() => { load().catch((e) => setError(String(e.message))); }, []);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <main style={{ maxWidth: 640, margin: "32px auto", fontFamily: "system-ui", padding: "0 16px" }}>
      <h1>Orders (React + Node + SQLite)</h1>
      {error && <p style={{ color: "crimson" }}>Error: {error}</p>}

      <h2>Add customer</h2>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/customers", "POST", { name: newName }); setNewName(""); }); }}>
        <input placeholder="name" value={newName} onChange={(e) => setNewName(e.target.value)} />{" "}
        <button>Add customer</button>
      </form>

      <h2>Add order</h2>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/orders", "POST", { customerId, amount: Number(amount) }); setAmount(""); }); }}>
        <select value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>{" "}
        <input placeholder="amount" value={amount} onChange={(e) => setAmount(e.target.value)} />{" "}
        <button>Add order</button>
      </form>

      <h2>Totals per customer</h2>
      <table border={1} cellPadding={6} style={{ borderCollapse: "collapse" }}>
        <thead><tr><th>Customer</th><th>Orders</th><th>Total</th></tr></thead>
        <tbody>{totals.map((t) => <tr key={t.customer}><td>{t.customer}</td><td>{t.orders}</td><td>{t.total}</td></tr>)}</tbody>
      </table>

      <h2>All orders</h2>
      <table border={1} cellPadding={6} style={{ borderCollapse: "collapse" }}>
        <thead><tr><th>#</th><th>Customer</th><th>Amount</th><th>Created</th><th></th></tr></thead>
        <tbody>{orders.map((o) => (
          <tr key={o.id}><td>{o.id}</td><td>{o.customer}</td><td>{o.amount}</td><td>{o.createdAt}</td>
            <td><button onClick={() => run(() => api(`/orders/${o.id}`, "DELETE"))}>Delete</button></td></tr>
        ))}</tbody>
      </table>
    </main>
  );
}
