// Saves the app's state as one JSON document in Postgres (Neon, Supabase or
// any other). Used when DATABASE_URL is set; otherwise server.js uses a file.
//
// The whole state is one row. That is plenty for a group of friends and keeps
// the app's code free of database queries.

const { Pool } = require('pg');

const TABLE = 'whats_left_state';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// DATABASE_SSL: "verify" (default) checks the server's certificate, which
// works for Neon. "no-verify" encrypts without checking it, which Supabase's
// default connection strings need. "off" is for a local database.
function sslOption(url, mode) {
  const host = new URL(url).hostname;
  if (mode === 'off' || (!mode && (host === 'localhost' || host === '127.0.0.1'))) return false;
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}

async function openStore(databaseUrl, { ssl: sslMode } = {}) {
  // SSL is configured here, not by the connection string's own settings.
  const url = new URL(databaseUrl);
  for (const p of ['sslmode', 'channel_binding', 'sslrootcert']) url.searchParams.delete(p);
  const pool = new Pool({ connectionString: url.toString(), ssl: sslOption(databaseUrl, sslMode), max: 2 });
  pool.on('error', (err) => console.error('Database connection error:', err.message));

  await pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    id integer PRIMARY KEY,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  const { rows } = await pool.query(`SELECT data FROM ${TABLE} WHERE id = 1`);
  const initial = rows[0]?.data || null;

  // Writes run one at a time; if more changes arrive meanwhile, only the
  // latest state is written next. Failed writes are retried.
  let latest = null;
  let running = null;
  async function drain() {
    while (latest) {
      const data = latest;
      latest = null;
      try {
        await pool.query(
          `INSERT INTO ${TABLE} (id, data, updated_at) VALUES (1, $1, now())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [data],
        );
      } catch (err) {
        console.error('Saving to the database failed, retrying:', err.message);
        latest ??= data;
        await sleep(2000);
      }
    }
    running = null;
  }
  function persist(db) {
    latest = JSON.stringify(db);
    running ||= drain();
    return running;
  }

  return { initial, persist, close: () => pool.end() };
}

module.exports = { openStore };
