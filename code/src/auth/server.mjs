// Credential service: BetterAuth owns sign-up and sign-in. Only the FastAPI app calls it (loopback);
// the browser never does. Roles, orgs and API tokens stay in FastAPI.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.AUTH_DB_PATH || resolve(here, '../backend/data/auth.db');
const port = Number(process.env.AUTH_PORT || 3001);
mkdirSync(dirname(dbPath), { recursive: true });

// Cloud: DATABASE_URL (Postgres) puts BetterAuth's tables in their own schema of the app's database.
// Local and Docker: a SQLite file, as before.
async function database() {
  const url = process.env.DATABASE_URL;
  if (!url) return new DatabaseSync(dbPath);
  const { default: pg } = await import('pg');
  const schema = (process.env.AUTH_DB_SCHEMA || 'better_auth').replace(/[^a-z0-9_]/gi, '');
  const host = new URL(url.replace(/^postgres:/, 'postgresql:')).hostname;
  const local = ['localhost', '127.0.0.1', '::1', 'postgres', 'db', 'host.docker.internal'].includes(host);
  const pool = new pg.Pool({
    connectionString: url.replace(/[?&]sslmode=[^&]*/, ''),
    ssl: local ? false : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' },
    max: Number(process.env.AUTH_DB_POOL_MAX || 5),
    options: `-c search_path=${schema} -c statement_timeout=15000`,
  });
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  console.log(`auth service using Postgres (${host}, schema ${schema})`);
  return pool;
}

const auth = betterAuth({
  database: await database(),
  baseURL: `http://127.0.0.1:${port}`,
  // Only signs BetterAuth's own cookies, which are not used here; password hashes do not depend on it.
  secret: process.env.BETTER_AUTH_SECRET || randomBytes(32).toString('hex'),
  emailAndPassword: { enabled: true, autoSignIn: false, minPasswordLength: 4 },
  telemetry: { enabled: false },
});

const { runMigrations } = await getMigrations(auth.options);
await runMigrations();

const routes = {
  '/sign-up': ({ name, email, password }) => auth.api.signUpEmail({ body: { name, email, password } }),
  '/sign-in': ({ email, password }) => auth.api.signInEmail({ body: { email, password } }),
};

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
  const handler = req.method === 'POST' && routes[req.url];
  if (!handler) return send(404, { message: 'Not found' });
  try {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 10_000) return send(413, { message: 'Payload too large' });
    }
    await handler(JSON.parse(raw));
    return send(200, { ok: true });
  } catch (err) {
    const status = err?.statusCode || (err instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(err);
    return send(status, { code: err?.body?.code, message: err?.body?.message || 'Request failed' });
  }
}).listen(port, '127.0.0.1', () => console.log(`auth service on 127.0.0.1:${port}`));
