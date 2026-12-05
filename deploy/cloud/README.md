# SmartInvoice cloud stack

The same image as the local Docker run, with Postgres instead of SQLite, several app replicas behind a load
balancer, and Prometheus and Grafana for observability.

```bash
docker compose up -d --build
```

That's it: the same app as the local SQLite run, with the data in Postgres. The demo login buttons work, and
Grafana opens straight to the dashboard. Add `--scale app=3` for more replicas. No setup needed: it uses fixed demo passwords. For a real deployment, copy `.env.example` to `.env` and set
strong `POSTGRES_PASSWORD`, `JWT_SECRET` and `GRAFANA_ADMIN_PASSWORD` (never commit `.env`).

| Service | Address | Notes |
|---|---|---|
| App (nginx) | http://localhost:8080 | Round-robins across every `app` replica |
| Grafana | http://localhost:3000 | Opens straight to the SmartInvoice dashboard, no login (admin: `admin` / `smartinvoice`) |
| Prometheus | http://localhost:9090 | Finds each replica through Docker DNS |
| Postgres | internal only | On a network with no route out and no published port |

## Managed database
Put the provider's URL in `.env` as `DATABASE_URL` and remove the `postgres` service. Any host other than
localhost gets `sslmode=require` unless the URL sets a stricter mode such as `verify-full`. BetterAuth stores its
tables in a `better_auth` schema of the same database. Give the app a database user that owns only its own
schemas, not a superuser.

## What is in place
- **Auth:** BetterAuth sign-up and sign-in run against Postgres; demo logins are on like the local run;
  set `ALLOW_DEMO_ROLE_SWITCH=false` for a real deployment.
- **Scale:** no state is kept in the app container. Advisory locks keep case ids and the audit hash chain
  unique when replicas write at once, and schema setup runs one replica at a time.
- **Security:** demo passwords by default and overridable from `.env`, TLS to remote databases, 15 s statement timeout,
  pooled connections, nginx security headers, `/metrics` not reachable through nginx, rate limits keyed on the
  real client IP (`TRUST_PROXY_HEADERS`, set only because nginx is the only way in).
- **Observability:** `X-Request-ID` on every response and log line, `/api/health/ready` (database round trip and
  pool state, 503 when the database is down), and Prometheus metrics: `http_requests_total`,
  `http_request_duration_seconds`, `db_query_duration_seconds{backend,op}`, `db_errors_total`,
  `db_pool_connections{state}`, `db_backend`, plus the invoice and cache metrics.

## Not yet shared across replicas
Rate-limit counters, the document cache and the background job queue live in each replica. The next step would
be Redis (or SQS for jobs). Until then the effective rate limit is per replica.
