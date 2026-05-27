import mariadb from "mariadb";

const cryptoKey = process.env.CRYPTO_KEY || "";

const pool = mariadb.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "",
  connectionLimit: 5,
  bigIntAsNumber: true,
});

async function initConnection(conn: mariadb.PoolConnection): Promise<void> {
  if (cryptoKey) {
    await conn.query("SET @crypto_key = ?", [cryptoKey]);
  }
}

export async function getConnection() {
  const conn = await pool.getConnection();
  await initConnection(conn);
  return conn;
}

export async function query<T = unknown>(sql: string, params?: unknown[]): Promise<T[]> {
  let conn;
  try {
    conn = await pool.getConnection();
    await initConnection(conn);
    const rows = await conn.query(sql, params);
    return rows as T[];
  } finally {
    if (conn) conn.release();
  }
}

export async function closePool() {
  await pool.end();
}

export { pool };
