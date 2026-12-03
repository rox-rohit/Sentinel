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

## 7. Assistant (grounded answers: Gemini, ChatGPT or Claude)

`POST /api/v1/assistant/ask` answers questions about the build. Two independent
layers, in this order:

1. **Security guard** (`sentinel/assistant/guard.py`) — questions about keys,
   secrets, passwords, credentials, connection strings, `.env`, bypass/exploit,
   injection, system prompts and infrastructure access are refused with a fixed
   answer. This happens **before** any provider call, so the refusal does not
   depend on the model.
2. **Grounded phrasing** (`sentinel/assistant/providers.py`) — one of three
   interchangeable vendors phrases one sanitized JSON context built from the
   exported snapshot and is instructed to state nothing that is not in it. The
   context builder drops credential-shaped keys and is bounded to ~9 KB, so the
   model cannot see the database URL, the operator key or the device tokens.

Three providers, one contract. The guard, the context, the instructions and the
model allowlists are shared; only the transport differs. Add whichever keys you
have as repository secrets — the deploy job writes every present key to the app
and never into the console bundle:

| Provider | Repository secret | App setting | Default model | Allowlist |
|---|---|---|---|---|
| Gemini | `GEMINI_API_KEY` | `SENTINEL_GEMINI_API_KEY` | `gemini-2.5-flash` | `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash`, `gemini-2.0-flash-lite` |
| ChatGPT (OpenAI) | `OPENAI_API_KEY` | `SENTINEL_OPENAI_API_KEY` | `gpt-4o-mini` | `gpt-4o-mini`, `gpt-4o`, `gpt-4.1-mini`, `gpt-4.1`, `gpt-5-mini`, `gpt-5` |
| Claude (Anthropic) | `ANTHROPIC_API_KEY` | `SENTINEL_ANTHROPIC_API_KEY` | `claude-sonnet-4-5` | `claude-sonnet-4-5`, `claude-haiku-4-5`, `claude-opus-4-1`, `claude-sonnet-4` |

**Selection.** `SENTINEL_ASSISTANT_PROVIDER` (repository variable of the same name)
names the default when its key exists; otherwise the first configured provider in
registry order: gemini → openai → anthropic. A single request can override it with
`{"question": "…", "provider": "openai"}`. Asking for a provider whose key is
absent answers **503** instead of silently using another vendor, so the console
never attributes an answer to the wrong model.

**Models.** Override with `SENTINEL_GEMINI_MODEL`, `SENTINEL_OPENAI_MODEL` or
`SENTINEL_ANTHROPIC_MODEL` (portal app setting, or `az webapp config appsettings
set`). A name outside the allowlist is rejected and the default is used with a
warning: an unvetted model name is a spend and a quality risk, not a preference.

**Status.** `GET /api/v1/assistant/status` reports `enabled`, the answering
`provider` and `model`, and a `providers` array with each vendor's `enabled`,
`model` and allowlist. Without any key the ask route answers **503** and the
console falls back to its local deterministic retrieval.

**Console.** The dock shows a model picker only when two or more keys are
configured; with one key there is nothing to choose. The source line under each
answer names the model that phrased it, e.g. `gpt-4o-mini · grounded on build …`.

**Cost.** 12 requests/minute per process across providers and 700 output tokens
per answer: the endpoint spends the owner's quota and the public API has no
per-user identity to meter. For a public demo use the cheap defaults
(`gemini-2.5-flash`, `gpt-4o-mini`, `claude-haiku-4-5`).

What it will not do: read the database directly, answer outside the payload, or
quote its own instructions. If the context lacks a number, the correct answer is
that the field is missing — that is a product requirement, not a limitation.

## 8. Custom domain (`roxyfoxy.com`, bought at GoDaddy)

Two domains are owned: **`roxyfoxy.com`** (GoDaddy, the intended canonical one) and
`roxyfoxy.online` (bought earlier). Both console origins are already allowed by
`SENTINEL_CORS_ORIGINS`; nothing in the app needs a rebuild when the domain
switches, because the console calls the API by its own hostname and the API
allows the domain origins.

State observed on **2026-12-03** for `roxyfoxy.com`: the zone is served by
GoDaddy, has a **wildcard `A *` record → `74.220.199.6`** (GoDaddy's parked
page), so `roxyfoxy.com`, `www` and even a random name all resolve there. The
parked page answers **HTTP 200** but there is no certificate, so `https://
roxyfoxy.com` fails the TLS handshake. There is no `www` CNAME, no `_dnsauth` TXT
and no `api` record of its own — Azure has nothing to validate, which is why the
domain cannot be added as a custom domain yet.

`roxyfoxy.online` was cut over on **2026-12-03** and verified from the public
internet:

| URL | Result |
|---|---|
| `https://roxyfoxy.online` | `301` → `https://www.roxyfoxy.online`, final `200` |
| `https://www.roxyfoxy.online` | `200`, console shell; certificate `CN=www.roxyfoxy.online` (DigiCert); Static Web App domain `Ready` |
| `https://api.roxyfoxy.online/api/v1/health` | `200`; certificate `CN=api.roxyfoxy.online` (App Service managed cert, SNI) |
| `https://api.roxyfoxy.online/api/v1/fleet/summary` | `200`, and the CORS preflight from `https://www.roxyfoxy.online` answers `200` with `Access-Control-Allow-Origin` |

Records now in the zone: `TXT _dnsauth.www`, `CNAME www` → Static Web App,
`TXT asuid.api`, `CNAME api` → App Service, apex forwarding `301` →
`https://www.roxyfoxy.online`. The apex `A` records that belonged to the old
forwarder and the `www` CNAME that pointed at the API were deleted. The apex is
forwarded rather than CNAME'd because GoDaddy has no ALIAS/flattening.

Applied through the registrar's own zone API from the signed-in browser session:
`PATCH /v1/customers/{id}/zones/{zone}/records` upserts exactly one record (a
CNAME for a name that already has one is rejected as duplicate — delete first),
`DELETE` on the same path takes an array of record GUIDs, and forwarding is edited
in the Forwarding pane (`Edit` → destination → Save). Azure side:
`az staticwebapp hostname set --validation-method dns-txt-token` mints the token,
`az webapp config hostname add` binds the API hostname, and the managed
certificate has to be bound with `az webapp config ssl bind` (its `--hostname`
form, because the plain form crashes the CLI) or the equivalent ARM `PUT`.

Delete the wildcard `A *` once the real `www`/`api` records exist: it is not an
error by itself, but it makes `nslookup` look healthy for a hostname that has no
binding, which is exactly the kind of false signal that wasted time on
`roxyfoxy.online`.

### Target layout

| Hostname | Serves | Records at GoDaddy |
|---|---|---|
| `www.roxyfoxy.com` | Static Web App (console) | `CNAME www` → `victorious-sky-062450900.3.azurestaticapps.net` + `TXT _dnsauth.www` (value from the SWA blade) |
| `roxyfoxy.com` (apex) | redirect | **Forwarding** 301 → `https://www.roxyfoxy.com` (GoDaddy has no ALIAS/CNAME-flattening, so an apex `CNAME` is invalid) |
| `api.roxyfoxy.com` | App Service (API) | `CNAME api` → `sentinel-api-l1fit9.azurewebsites.net` + `TXT asuid.api` → the app's `customDomainVerificationId` |
| `roxyfoxy.online`, `www.roxyfoxy.online` | redirect | Forwarding 301 → `https://www.roxyfoxy.com` (or drop them) |

`www` is the custom domain because that is the only shape GoDaddy DNS can prove
to Azure Static Web Apps. The apex then redirects to it, which is the normal
pattern for a static site on a registrar without ALIAS support. If the apex must
serve the console directly, move the DNS zone to Azure DNS or Cloudflare (both
support ALIAS/flattening) — that is a nameserver change, not an Azure setting.

### Steps, in order (GoDaddy)

1. **Remove the old forwarding.** GoDaddy → *My Products* → the domain → *DNS* →
   **Forwarding** tab: delete every rule for `roxyfoxy.com` and
   `roxyfoxy.online`. A forwarding rule wins over DNS and is why validation
   keeps failing today.
2. **Prove `www` to the console.** Azure Portal → the Static Web App → *Custom
   domains* → **+ Add** → `www.roxyfoxy.com`. Copy the `_dnsauth.www` TXT value it
   shows, add it in GoDaddy → *DNS* → *Add record* (`TXT`, name `_dnsauth.www`),
   wait a few minutes, then **Validate**. The managed certificate is issued
   automatically.
3. **Add the CNAME.** In GoDaddy: `CNAME`, name `www`, value
   `victorious-sky-062450900.3.azurestaticapps.net` (`www` may already be a
   `CNAME` pointing at the API — replace it).
4. **Apex redirect.** GoDaddy → *Forwarding* → add `roxyfoxy.com` →
   `https://www.roxyfoxy.com`, permanent (301), forwarding only (masking off).
5. **API hostname.** `az webapp show -g sentinel-rg -n sentinel-api-l1fit9
   --query customDomainVerificationId -o tsv`, then at GoDaddy add
   `CNAME api` → `sentinel-api-l1fit9.azurewebsites.net` and
   `TXT asuid.api` → that value. In the App Service → *Custom domains* → add
   `api.roxyfoxy.com` (SNI certificate, free managed cert).
6. **Point the console at the API hostname** (optional but tidy): set the CI
   variable `VITE_API_BASE_URL=https://api.roxyfoxy.com/api/v1` and re-run the
   workflow; `SENTINEL_CORS_ORIGINS` already allows both domains.

### Verify

```bash
nslookup www.roxyfoxy.com          # CNAME -> *.azurestaticapps.net
nslookup -type=TXT _dnsauth.www.roxyfoxy.com
nslookup api.roxyfoxy.com          # CNAME -> *.azurewebsites.net
curl -sI https://roxyfoxy.com | head -3      # 301 -> https://www.roxyfoxy.com
curl -s https://api.roxyfoxy.com/api/v1/version
```

There is no "default domain" setting to clear: `*.azurewebsites.net` and
`*.azurestaticapps.net` always remain reachable, and the portal's *Default
Domain* column is informational. What makes a domain primary is DNS plus a
validated custom domain — which is steps 1–5 above, all of them in GoDaddy and
the Azure portal rather than in this repository.

## 9. Two failures that only appear when hosted

**The replay socket 404s while every other route works.** uvicorn without a
WebSocket implementation does not merely fail to upgrade — it answers the
handshake with `404`. `requirements.txt` therefore pins `websockets`. Symptom
that identifies it in one call: `GET /api/v1/replay/units` returns 200 and
`wss://<host>/api/v1/ws/replay/FD001-001` returns HTTP 404 on the same process.
Live Monitoring then falls back to the recorded local replay, which looks like
"streaming is broken" rather than "the upgrade is missing".

**`/version` disagrees with what is serving.** `sentinel/build_info.py` prefers
the packaged `artifacts/build-info.json` and treats `SENTINEL_BUILD_COMMIT` as a
fallback. The deploy job writes that setting only after its gate has passed, so
an environment-first precedence made `/version` describe the previous release for
exactly the window the gate polls it; those runs failed a gate their deployment
had already satisfied. Provenance travels with the artifact instead.

**A restart can expose a stale tree.** Oryx builds under `/tmp`, and
`/home/site/wwwroot` can still hold an older tree. `startup.sh` resolves its root
from Oryx's exported `PYTHONPATH` and only falls back to `wwwroot`, so after a
restart that drops the extraction, the previous code is served. `/api/v1/version`
is the check that answers which tree is live; recovering means deploying again (or
rewriting `wwwroot` from the package through the SCM file API).

## 10. What is deliberately not automated

* No database migrations tool: the store uses `create_all` plus in-place
  `ALTER TABLE` additions (`sentinel/store/db.py`). A destructive schema change
  needs a manual plan.
* No PostgreSQL backup/restore drill is recorded. Alert acknowledgements, saved
  maintenance scenarios and twin samples are not regenerable from the build.
* No shared rate-limit counter: limits are per process, and the API runs one
  uvicorn worker because the twin auto-feed is in-process.
