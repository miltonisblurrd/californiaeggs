import "server-only";
import { Pool } from "pg";

const globalForPool = globalThis as unknown as { pgPool?: Pool };

export const db =
  globalForPool.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 3,
  });

if (process.env.NODE_ENV !== "production") globalForPool.pgPool = db;
