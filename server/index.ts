import { openDb } from "./db.ts";
import { makeApp } from "./app.ts";

makeApp(openDb()).listen(3001, () => console.log("API on http://localhost:3001 (db: shop.db)"));
