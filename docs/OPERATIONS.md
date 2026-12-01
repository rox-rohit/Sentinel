# Operations runbook

The hosted deployment is two Azure services plus a PostgreSQL database, deployed
from GitHub Actions on every push to `main`. This document covers what to check
when it misbehaves, how a rollback works, and which secrets the pipeline needs.

Hosts and app settings live in [DEPLOYMENT.md](DEPLOYMENT.md). Deployment
architecture decisions are D-018, D-019 and D-024 in `DECISIONS.md`.

---

## 1. Health endpoints

| Endpoint | Answers | Used by |
|---|---|---|
| `GET /api/v1/health/live` | The process answers HTTP. No storage or artifact access. | Manual probe, load balancer |
| `GET /api/v1/health/ready` | Database round-trip OK **and** model artifacts loaded. Returns **503** with `status: not_ready` when either fails. | Deploy smoke checks, uptime workflow |
| `GET /api/v1/health` | Combined status the console polls, kept for compatibility. | Console data loading |
| `GET /api/v1/version` | `commit`, `short_commit`, `built_at`, `run_id`, `source`, `operator`, `mutations_require_key` | Build badge, deploy verification |

`commit` is read from `SENTINEL_BUILD_COMMIT` (an App Service setting applied by
the deploy job) and falls back to `artifacts/build-info.json` inside the package.
`source` says which one answered, so "unknown" means neither was present — a
build that was never deployed by the pipeline.

The console sidebar shows the API's commit under **API build** when it is
reading the live API, and `offline` when it is showing the snapshot.

## 2. What a deploy does

1. `verify`: fetch datasets → build artifacts and snapshot → pytest → worker
   tests → typecheck → production build → write `artifacts/build-info.json`.
2. `verify` uploads the tested artifacts (models, processed data, snapshot) so
   the deploy job ships exactly the build the tests ran against.
3. `deploy` signs in with the federated OIDC identity, enables **Always On**,
   sets the Oryx startup command, builds the console against the hosted API,
   stages the API source plus artifacts, publishes the release package and
   console bundle as workflow artifacts, then deploys the API zip and the console.
4. After the deployment record reports success it applies the commit setting
   (`SENTINEL_BUILD_COMMIT`), the operator name and — when the secret exists —
   the operator key with `SENTINEL_REQUIRE_API_KEY=true`. A settings change
   restarts the app onto the just-deployed package.
5. Smoke checks: `/health/ready`, five reads, a CORS preflight from the console
   origin, the SPA shell for `/` and `/fleet`, and finally **`/version` must
   report the commit this run built**.

Step 5 is the guard against a stale deployment: a failed or half-synced zip
deploy leaves the previous code running, and that code reports the previous
commit, so the run fails instead of reporting success.

## 3. Rollback

If any step in the deploy job fails, three steps run automatically:

1. **Find the last good release** — the newest earlier successful `ci` run on
   `main`, read with the `actions: read` permission.
2. **Redeploy its API package and console bundle** — the artifacts that run
   published before deploying. They are the exact bytes the tests passed for
   that commit, not a rebuild of the current tree.
3. **Point `SENTINEL_BUILD_COMMIT` back** and verify readiness, `/version` and
   the SPA shell.

The workflow still concludes as failed: the rollback restores service, it does
not turn the run green. Recovery after that is a revert commit, or re-running the
workflow on the last good commit.

Manual equivalent, if a run is unavailable or artifacts have expired (30 days):

```bash
git switch --detach <last-good-sha>
# push a revert instead of force-pushing: the deploy job only runs on main
```

Rollback restores code, not data. The operational database is never rewound.

## 4. Mutations and the operator identity

Every mutating route (`POST`/`PATCH`/`DELETE`) is guarded by `require_api_key`:
the platform key when one is configured, and a fail-closed refusal when
`SENTINEL_REQUIRE_API_KEY=true` but no key is set. The console holds the key in
`sessionStorage` only; enter it on **System Settings → Operator access**.

Alert lifecycle transitions record `settings.operator_name`
(`SENTINEL_OPERATOR_NAME`), not a name supplied by the caller: one shared key
means the client cannot attest to who is acting, so the server states the
identity it authenticated.

Repository secrets and variables used by the deploy job:

| Name | Kind | Purpose |
|---|---|---|
| `AZURE_CLIENT_ID` | secret | Federated service principal app id |
| `AZURE_TENANT_ID` | secret | Tenant |
| `AZURE_SUBSCRIPTION_ID` | secret | Subscription |
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | secret | Console deployment token |
| `SENTINEL_API_KEY` | secret | Operator key; when present, mutating routes require it |
| `SENTINEL_OPERATOR_NAME` | variable | Actor recorded on transitions (default `Rohit Ahirwar`) |

Without `SENTINEL_API_KEY` the deploy still succeeds but logs a warning that
mutating routes are open.

## 5. Uptime

`.github/workflows/uptime.yml` probes `/health/ready`, `/fleet/summary` and the
console shell every ten minutes. A failed run notifies the repository owner by
email — the only alert channel without extra infrastructure. The probe fails on:

* a non-200 readiness response (database or artifacts unavailable),
* readiness slower than the 8 s budget (cold start, or a slow database),
* a console build that no longer serves the SPA shell.

The cadence also keeps the B1 instance warm, which is why the console no longer
needs its 12 s timeout for the first request.

## 6. Recovery playbook

| Symptom | Check | Action |
|---|---|---|
| `/health/ready` returns 503, `database: unreachable` | Azure portal → PostgreSQL, connection string in `SENTINEL_DATABASE_URL` | Fix firewall/credential, restart the app; no redeploy needed |
| `/health/ready` returns 503, `artifacts_ready: false` | `az webapp log tail`, look for a missing `artifacts/snapshot.json` | Re-run the workflow; the staged package should carry the artifacts |
| `/version` reports an old commit | Deployment record for the newest zip deploy | Re-run the failing workflow; the rollback block only runs on failure |
| Startup panic after a manual extraction | `oryx-manifest.toml` still present in `wwwroot` | See DEPLOYMENT.md § "manual fallback" |
| Mutations return 503 | `SENTINEL_REQUIRE_API_KEY` set without `SENTINEL_API_KEY` | Add the secret and re-run the deploy |
| Mutations return 401 | Console has no operator key for this session | Enter it under System Settings; then retry |
| Console shows `Snapshot` | CORS origin or API host unreachable | Check `/health/ready`; the origin must match `SENTINEL_CORS_ORIGINS` |

## 7. Assistant (grounded Gemini answers)

`POST /api/v1/assistant/ask` answers questions about the build. Two independent
layers, in this order:

1. **Security guard** (`sentinel/assistant/guard.py`) — questions about keys,
   secrets, passwords, credentials, connection strings, `.env`, bypass/exploit,
   injection, system prompts and infrastructure access are refused with a fixed
   answer. This happens **before** any provider call, so the refusal does not
   depend on the model.
2. **Grounded phrasing** (`sentinel/assistant/gemini.py`) — when
   `SENTINEL_GEMINI_API_KEY` is set, Gemini receives one sanitized JSON context
   built from the exported snapshot and is instructed to state nothing that is
   not in it. The context builder drops credential-shaped keys and is bounded to
   ~9 KB, so the model cannot see the database URL, the operator key or the
   device tokens.

`GET /api/v1/assistant/status` reports `enabled`, the allowlisted model and the
fallback. Without a key the ask route answers **503** and the console falls back
to its local deterministic retrieval, which needs no key.

Enable it by adding the repository secret `GEMINI_API_KEY` (Google AI Studio).
The deploy job writes it to the app as `SENTINEL_GEMINI_API_KEY` and never
into the console bundle. Model allowlist: `gemini-2.5-flash` (default),
`gemini-2.5-pro`, `gemini-2.0-flash`, `gemini-2.0-flash-lite`; override with the
`SENTINEL_GEMINI_MODEL` app setting. Requests are capped at 12/minute per
process to protect the owner's quota.

What it will not do: read the database directly, answer outside the payload, or
quote its own instructions. If the context lacks a number, the correct answer is
that the field is missing — that is a product requirement, not a limitation.

## 8. Custom domain (roxyfoxy.online)

State observed on 2026-12-01: the apex forwards (301) to
`victorious-sky-062450900.3.azurestaticapps.net`, `www` is a CNAME to
`sentinel-api-l1fit9.azurewebsites.net` (the **API**, which is the wrong target
for a console), and there is no `_dnsauth` TXT record. That combination is why
the domain cannot be made the primary hostname: Azure has nothing validated to
bind, and a registrar forwarding rule keeps answering first.

Intended layout:

| Hostname | Target | Records |
|---|---|---|
| `roxyfoxy.online` (apex) | Static Web App (console) | `TXT _dnsauth` from the SWA custom-domain blade, plus `ALIAS`/`A` to the SWA host |
| `www.roxyfoxy.online` | Static Web App (console) | `CNAME` → `victorious-sky-062450900.3.azurestaticapps.net` |
| `api.roxyfoxy.online` | App Service (API) | `CNAME` → `sentinel-api-l1fit9.azurewebsites.net`, `TXT asuid.api` → the app's `customDomainVerificationId` |

The console and API are separate hosts; putting the console on the API host
produces the 404/CORS confusion seen today. Steps in order:

1. Delete the forwarding rule at the registrar (it wins over DNS).
2. In the Static Web App → **Custom domains**, add `roxyfoxy.online`; copy the
   `_dnsauth` TXT value it shows, add it at the registrar, then validate.
3. Point `www` at the SWA host with a CNAME and add it as a second custom domain.
4. Add `api` as an App Service custom domain with its CNAME and `asuid` TXT.
5. Rebuild the console with `VITE_API_BASE_URL` pointing at the API host (already
   the case) — `SENTINEL_CORS_ORIGINS` already allows both domain origins, so no
   CORS change is needed after the switch.

There is no "default domain" setting to clear: `*.azurewebsites.net` and
`*.azurestaticapps.net` always remain reachable. What makes the domain primary
is DNS plus a validated custom domain, and removing the forwarding rule is the
step that currently blocks it.

## 9. What is deliberately not automated

* No database migrations tool: the store uses `create_all` plus in-place
  `ALTER TABLE` additions (`sentinel/store/db.py`). A destructive schema change
  needs a manual plan.
* No PostgreSQL backup/restore drill is recorded. Alert acknowledgements, saved
  maintenance scenarios and twin samples are not regenerable from the build.
* No shared rate-limit counter: limits are per process, and the API runs one
  uvicorn worker because the twin auto-feed is in-process.
