const { Pool, neonConfig } = require("@neondatabase/serverless");
const { drizzle } = require("drizzle-orm/neon-serverless");
const ws = require("ws");
const schema = require("./schema.js"); 

neonConfig.webSocketConstructor = ws;

if (!process.env.NEON_DB_URL) {
  throw new Error("NEON_DB_URL is missing in .env");
}

const pool = new Pool({ connectionString: process.env.NEON_DB_URL });
const db = drizzle({ client: pool, schema });

module.exports = { db, pool };