# SENTINEL — Task Board

Updated: 2026-12-01 (Phase 0–10; replay streaming; alert lifecycle; Azure CI/CD;
digital twin ingest; themed console; grounded assistant; API hardening;
release provenance, deploy guard, automatic rollback, readiness and uptime)

## ✅ Completed and verified

### Phase 0
- [x] Inspect repository, environment, GPU, dependencies, disk.
- [x] Fetch C-MAPSS (Zenodo / NASA PCoE mirror) and AI4I 2020 (UCI) into `data/raw`.
- [x] Write vision, roadmap, decisions, architecture, persistent instructions.

### Phase 1 — Foundation
- [x] `sentinel` package, typed `Settings`, structured logging.
- [x] Dataset adapter interface + registry + canonical schema.
- [x] Validation engine and quality reports.
- [x] SQLAlchemy store (datasets, model versions, alerts).
- [x] FastAPI `/api/v1` application: health, datasets, fleet, assets,
      predictions, RUL, anomalies, explainability, maintenance, models, EDA,
      drift, system status.
- [x] Frontend design tokens, primitives, layout shell, sidebar, top bar, router.
- [x] Fleet Overview with real artifact snapshot.

### Phase 2 — Data foundation
- [x] AI4I adapter (10,000 rows, 5 labelled failure modes).
- [x] C-MAPSS adapter (FD001–FD004, 26-column raw format, unit/cycle aware).
- [x] Schema/type/duplicate/outlier/constant-channel validation.
- [x] Parquet processed datasets with version metadata.
- [x] EDA pipeline: descriptive stats, skew, correlation matrix, degradation
      trend, missingness, failure balance, machine comparison.
- [x] Feature engineering: rolling mean/std/min/max, EMA, deltas, lag, leakage
      guard, feature specification and versioning.

### Phase 3 — Classical ML
- [x] Failure classification comparison (LR, RF, ExtraTrees, HistGB, XGBoost),
      stratified CV, class weights, PR-AUC/ROC-AUC/F1/recall/precision,
      confusion matrix, FPR/FNR, expected cost, threshold optimisation.
- [x] Multi-label failure-mode classification on real AI4I labels.
- [x] RUL regression (Ridge, RF, XGBoost), engine-wise split, NASA score,
      uncertainty quantiles, horizon risk.
- [x] Model artifact persistence + registry records.
- [x] Snapshot export consumed by the UI.

### Phase 5 — Decision intelligence
- [x] Transparent health score with categories and published weights.
- [x] Maintenance prioritisation and budget-constrained knapsack selection.
- [x] Reactive vs preventive vs predictive cost scenarios.

### Phase 4 — Sensor forecasting
- [x] Causal lag/rolling/EMA features per sensor, shifted so cycle t never
      contributes to its own feature vector.
- [x] Persistence, moving-average, exponential-smoothing baselines and a
      gradient-boosted model on a change-from-current target (trees cannot
      extrapolate sensor levels).
- [x] Chronological validation per engine (first 70% train, remaining 30% test)
      with MAE, RMSE and MASE; no shuffling and no future windows.
- [x] Build artifact, registry entry (`cmapss_sensor_forecast`), `GET /forecast`
      and a Forecasting page with the sensor × horizon comparison table and an
      example forecast against recorded actuals.
- [x] Result: exponential smoothing wins all 12 reported cells (mean MASE
      0.881 vs persistence 1.061, 17% better); gradient boosting underperforms
      on the held-out tail. Recorded as an honest negative result.

### Phase 6 — Replay streaming
- [x] Build exports `artifacts/replay.parquet`: every recorded test cycle with
      its RUL, band, risk, anomaly score/severity and health.
- [x] `sentinel/replay` service + `ReplayPlayer` cursor (pause, resume, speed,
      seek, restart); pacing never changes data.
- [x] `GET /api/v1/replay/units` and `WS /api/v1/ws/replay/{asset_id}` with a
      typed message protocol (`meta`, `frame`, `state`, `end`, `error`).
- [x] Live Monitoring page: unit picker, play/pause, 0.5–4× speed, progress,
      live stats, RUL/health charts, sensor telemetry and an event log.
- [x] Explicit "Simulated replay" labelling; local artifact fallback when the
      API is offline (RUL bands and severity marked unavailable there).
- [x] NaN/Infinity normalised to null so browsers can parse every frame.

### Phase 7 — Alert lifecycle
- [x] Deterministic alert fingerprint (asset + kind + cycle): a rebuild refreshes
      severity/message/score but keeps acknowledgement and resolution state.
- [x] Store migration adds `fingerprint`, `status`, actor/timestamp and note
      columns to existing SQLite databases; no manual reset needed.
- [x] `sync_alerts` inserts new alerts, updates existing ones and deletes only
      still-open alerts that the pipeline no longer produces; acknowledged and
      resolved alerts remain as an audit trail.
- [x] `GET /alerts?status=&asset_id=&limit=` returns records plus counts per
      status; `GET /alerts/{id}` returns a single alert.
- [x] `POST /alerts/{id}/acknowledge` and `POST /alerts/{id}/resolve` record the
      actor, timestamp and optional note; resolving twice or acknowledging a
      resolved alert returns 409, unknown ids 404.
- [x] Anomaly Centre "Alert inbox" with status filters, counts and Ack/Resolve
      controls; falls back to the read-only snapshot list when the API is down.

### Phase 7 — Saved maintenance scenarios
- [x] `maintenance_scenarios` table persists the complete optimisation plan
      (selection, strategy costs, assumptions) with name, note, budget and
      summary columns; saved plans survive fleet rebuilds unchanged.
- [x] `POST /maintenance/scenarios` optimises at the requested budget and saves
      the result; `GET /maintenance/scenarios` lists summaries;
      `GET /maintenance/scenarios/{id}` returns the full plan;
      `DELETE /maintenance/scenarios/{id}` removes one.
- [x] `GET /maintenance/scenarios/compare?ids=` compares 2–6 scenarios on
      avoided loss, predictive cost, spend, downtime, assets serviced and
      avoided loss per 1,000 spent; each metric marks its best value, and asset
      overlap (shared/distinct) is reported. Unknown ids return 404, fewer than
      two ids 422.
- [x] Maintenance Optimiser "Saved scenarios" panel: name and save the current
      plan, select up to four, compare side by side with best-value highlighting,
      and delete; offline mode explains that persistence needs the API.

### Real-plant onboarding (prototype)
- [x] Canonical `plant-telemetry-v1` schema: asset_id + cycle required, op1–op3
      and s1–s21 optional; documented in `docs/ONBOARDING.md`.
- [x] Column-mapping inspection with alias/sensor-pattern suggestions and
      confidence; ambiguous C-MAPSS labels (Ps30, NRf, NRc) intentionally not
      auto-mapped.
- [x] Validation gate before storage or inference: required fields, duplicate
      targets/keys, non-numeric values, missingness, cycle gaps, negative values,
      short history and ordering; readiness + quality score + per-field issues.
- [x] `plant_assets` registry with one parquet per asset, exact mapping stored
      per asset, upsert on canonical asset id, readiness and score eligibility.
- [x] Scoring gate: 422 with explicit reasons unless validated, all 21 sensors
      mapped and at least 30 cycles; successful scores carry an
      out-of-distribution warning.
- [x] Data Onboarding page: file/paste, mapping table, validation report,
      register action, registry with mapping preview and gated scoring.
- [x] Reusable mapping profiles per source/vendor, stored with the exact mapping
      and column set, unique names, use counts and CRUD endpoints.
- [x] Schema-drift comparison on every profile reuse: added columns reported
      with suggestions; renamed columns matched conservatively (normalised or
      ≥ 0.8 similarity) and carried forward only after acknowledgement; missing
      mapped columns block the import until accepted. Accepted drift refreshes
      the profile baseline for the next export.
- [x] Drift surfaced in validation and apply responses and in the onboarding UI
      with renamed/added/missing rows and an explicit acknowledgement checkbox.
- [x] Per-asset partial-sensor baseline: first 10–30 cycles (or 30%), robust
      median/MAD and natural slope per mapped sensor, stored with the registry.
- [x] Baseline-relative anomaly and trend health on whatever sensors exist;
      explicit coverage/confidence and a documented minimum-signal contract.
- [x] Plant health surfaced in the registry, Fleet Overview (separate panel) and
      `/onboarding/health`; high/critical assessments create `plant_health`
      alerts that C-MAPSS synchronisation cannot prune.
- [x] Full 21-sensor RUL remains an explicit opt-in behind the existing gate.

### Hosted deployment (Azure for Students)
- [x] FastAPI on Azure App Service (Linux, B1, Python 3.15) with hosted
      PostgreSQL Flexible Server; `SENTINEL_DATABASE_URL` routes SQLAlchemy
      through psycopg 3.
- [x] Idempotent startup seed copies the packaged SQLite registry into Postgres
      (2 datasets, 14 model versions, 34 alerts); no model binaries committed.
- [x] React console on Azure Static Web Apps, built with
      `VITE_API_BASE_URL` pointing at the hosted API and the SPA fallback config.
- [x] CORS restricted to the Static Web App origin; live and snapshot modes both
      verified in the deployed console.
- [x] Store schema initialized once per process instead of on every database
      call; warm `/alerts` dropped from ~5.6 s to ~0.75 s.
- [x] Deployment procedure, hosts and environment variables recorded in
      `docs/DEPLOYMENT.md`.
- [x] Continuous deployment: pushes to `main` deploy the API and console from
      GitHub Actions only after the test/build job passes; the publish profile
      and Static Web Apps token are repository secrets. The deploy job rebuilds
      the console against the hosted API, ships the tested artifacts and
      smoke-checks health, reads, CORS and the SPA fallback
      (`docs/DEPLOYMENT.md`).

### Phase 9 — Digital twin, security, assistant and themes
- [x] Twin registry: `devices` (device id, bound fleet asset, mode, interval,
      token prefix/digest/salt) and `device_samples` (seq, cycle, source,
      health, anomaly index, severity, coverage, sensor JSON, timestamp).
      Created automatically by `create_all`; no manual migration.
- [x] Registration issues a one-time `sntl_…` token; only a PBKDF2-SHA256
      digest and 16-byte salt are stored. Rotation invalidates the previous
      token immediately.
- [x] Manual ingest `POST /api/v1/devices/{id}/telemetry` requires
      `X-Device-Token` (constant-time digest compare) or a valid `X-API-Key`;
      anonymous and wrong-token samples return 401. 25 samples/second/device,
      64 channels/sample, finite values only, 8 MB body cap.
- [x] Baseline-relative twin scoring (pure, tested): median and 1.4826×MAD per
      channel from the bound asset's healthy cycles; deviation index
      `0.65·peak|z| + 0.35·median|z|`; health
      `100 − min(50, 11·index) − 20·(1 − coverage)`; coverage/unknown/rejected
      channels reported rather than folded into the score.
- [x] Auto mode steps the bound asset's recorded trajectory through the same
      ingest path on a background thread, at the device interval, with
      start/stop and cursor progress. Auto is an ingest source, not a second
      scoring path; nothing is generated.
- [x] `GET /devices`, `GET /devices/{id}` (state, 180-sample history, trend,
      baseline, model reference, auto status), `POST /devices`, `PATCH`,
      `DELETE`, `POST /{id}/auto/start|stop`, `POST /{id}/rotate-token` and
      `GET /devices/schema` (channels, contract, scoring formula).
- [x] Machine Twin Studio (`/twins`): registry rail, schematic with eight
      channel hotspots coloured by deviation, health ring, coverage/severity/
      trend, health and deviation history, channel table, manual entry form,
      auto controls, token reveal/rotate/copy, gateway request snippet, delete.
- [x] Assistant dock (`Ask SENTINEL`): deterministic retrieval over the loaded
      payload (fleet, per-asset, alerts, risk, RUL, maintenance, anomalies,
      models, datasets, forecasting, explainability, settings, security, twin),
      with citations, page links and a safe fallback. Works in live and
      snapshot mode; no external model call and no invented numbers.
- [x] Five themes (Sentinel, Obsidian, Daylight, Graphite, Aurora) driven by
      semantic CSS variables; picker in the top bar and System Settings;
      remembered in `localStorage` with an inline pre-paint script. All page
      colours, charts and status tints now resolve from tokens.
- [x] Removed the amber warning callouts: notes are quiet, neutral asides and
      the “Simulated replay” chip is now a neutral “Recorded replay” status.
- [x] API hardening: security headers (nosniff, frame denial, no-referrer,
      permissions policy, HSTS on HTTPS, frame-locked CSP), per-client rate
      limit with 429 + Retry-After, 8 MB body cap, constant-time API-key
      comparison, optional `SENTINEL_REQUIRE_API_KEY` fail-closed mode, and CORS
      verbs extended to PUT/PATCH/DELETE for the console.
- [x] Optimisation: route-level lazy loading (15 page chunks), snapshot JSON
      split into its own cached chunk, chart series thinning above 480 points,
      unique SVG gradient ids per chart instance. Entry bundle measured at
      816.5 kB → 256 kB.
- [x] Docs: `docs/SECURITY.md`, API twin contract, deployment settings,
      design-system themes.

### Verification
- [x] `python -m pytest -q` — 101 passed (data, validation, features, metrics,
      decisions, API integration, RUL sequence inference, replay cursor and
      WebSocket protocol, strict-JSON frame safety, chronological forecasting,
      alert identity/persistence/transitions and server-side actor, scenario
      persistence/comparison, onboarding mapping/validation/registry/scoring
      gate, profile CRUD and schema-drift detection/acknowledgement, liveness/
      readiness/provenance, operator-identity fail-closed behaviour, assistant
      guard refusals, 503 without a key, context sanitisation and grounded
      request shape).
- [x] `node node_modules/typescript/bin/tsc --noEmit` — clean (bun is not on
      this shell's PATH; the CI job runs the documented bun commands).
- [x] `node node_modules/vite/bin/vite.js build && node scripts/postbuild.mjs` —
      Vite + Worker build, dist/sentinel/index.js produced; entry chunk 256 kB
      with per-route, snapshot and chart chunks.
- [x] Worker tests run in CI (`bun test tests`); not executed locally in this
      session because bun is unavailable here.
- [x] Live runtime smoke on 2026-11-22: device create → token ingest (health
      100, healthy) → anonymous 401 → auto start (156 cycles) → 2 samples in
      1.5 s → stop → delete; security headers present on `/health`.
- [x] Theme check in the running console: Sentinel `rgb(7,9,12)`, Daylight
      `rgb(246,247,249)` with ink text, Obsidian `rgb(0,0,0)`, Aurora
      `rgb(8,6,20)` — all resolve and restore.

### Phase 10 — Hosted deployment
- [x] `deploy` job on `main` signs in with the federated OIDC identity
      (`sentinel-github-deploy`: Contributor on `sentinel-rg` only, credential
      `github-main` with the immutable-id subject), deploys the API with
      `az webapp deploy --type zip --async true`, waits for the new deployment
      record, then uploads the console and runs the smoke checks. `--clean` is
      not used: every deployment record reports
      `CleanOutputPath False` even when it was passed, so it cannot be relied on.
- [x] Deployment verified 2026-11-22 on run `45018463261` (commit `85f8919`):
      `verify` and `deploy` both succeeded. API at
      `https://sentinel-api-l1fit9.azurewebsites.net` answers `/api/v1/health`,
      `/api/v1/fleet/summary` and `/api/v1/devices/schema` with 200; the console
      is served from `https://victorious-sky-062450900.3.azurestaticapps.net`.
- [x] Startup command is the relative `bash startup.sh`; Oryx runs it from the
      extracted build under `/tmp`, and `startup.sh` also resolves its root from
      Oryx's exported `PYTHONPATH`. Both are required: the absolute `wwwroot`
      form executed the previous deployment's script and served pre-twin code.
- [x] Release provenance: `verify` writes `artifacts/build-info.json` (commit,
      ref, run id, build time) before packaging; the deploy job applies
      `SENTINEL_BUILD_COMMIT`/`_TIME`/`_RUN` as App Service settings and
      `GET /api/v1/version` reports them with their source; the console sidebar
      shows the API's commit as **API build**.
- [x] Deploy guard: the smoke checks now assert `/health/ready` (not just
      `/health`) and fail unless `/version` reports the commit this run built,
      so a stale or half-synced deployment cannot be reported as success.
- [x] Automatic rollback: on any deploy-job failure the newest earlier
      successful run's `sentinel-release` package and `sentinel-console` bundle
      (published before deploying, 30-day retention) are redeployed, the commit
      setting is pointed back, and readiness plus the SPA shell are re-verified.
      The run still concludes failed.
- [x] Liveness/readiness split: `/health/live` (process only), `/health/ready`
      (database round-trip and artifact load, 503 with a diagnostic body) and the
      compatibility `/health` the console polls.
- [x] Cold start: the deploy job enables App Service **Always On**, and
      `.github/workflows/uptime.yml` probes readiness, one read and the console
      shell every ten minutes with an 8 s budget; a failed run notifies by email.
- [x] Mutations fail closed on the hosted app when the operator key secret is
      present (`SENTINEL_API_KEY` + `SENTINEL_REQUIRE_API_KEY=true`).
- [x] Alert transitions record `SENTINEL_OPERATOR_NAME` from the authenticated
      operator dependency; a client-supplied `actor` is accepted and ignored, and
      the console sends none. The inbox shows the operator the API reported.
- [x] `docs/OPERATIONS.md`: endpoints, what a deploy does, rollback, secrets,
      uptime behaviour and a recovery playbook.
- [x] Grounded assistant: `POST /api/v1/assistant/ask` answers from a sanitized
      ~9 KB view of the exported snapshot. A pattern guard
      (`sentinel/assistant/guard.py`) refuses credential, access and
      instruction questions **before** any provider call; a configured provider
      phrases the context under a closed model allowlist, five-line answers and
      an explicit "name the missing field" rule. No key returns 503 and the
      console keeps its local deterministic retrieval.
- [x] Three interchangeable assistant providers (`sentinel/assistant/providers.py`):
      Gemini, ChatGPT (OpenAI) and Claude (Anthropic) share the guard, context and
      instructions; each has its own key setting, default model and allowlist.
      `SENTINEL_ASSISTANT_PROVIDER` chooses the default, a request may override
      with `provider`, and asking for a key-less vendor answers 503 instead of
      using another one. `GET /assistant/status` lists all three.
- [x] Assistant hardening: context builder drops credential-shaped keys
      recursively and is size-bounded with a guaranteed-terminating trimmer; the
      route caps requests at 12/minute per process to protect provider quota;
      the key is server-side only and never logged or sent to the browser.
- [x] Console assistant dock upgrades a local answer with the backend answer
      when the API is live, labels the source (`gpt-4o-mini · grounded on build
      …`, `Security guard · refused`), offers a model picker when two or more
      provider keys exist, and falls back silently.
- [x] Custom-domain readiness: `SENTINEL_CORS_ORIGINS` includes
      `https://roxyfoxy.com`, `https://www.roxyfoxy.com`, `https://roxyfoxy.online`
      and `https://www.roxyfoxy.online`; `docs/OPERATIONS.md` § 8 gives the GoDaddy
      record layout (www → Static Web App, apex 301 → www, api → App Service) and
      the validation steps. DNS itself is a registrar action, not a repo change.
- [x] Render free Docker service live; one origin serves the API, the replay
      WebSocket and the console. `render.yaml` + `Dockerfile` build the console
      with Bun, download the prebuilt artifacts archive from the GitHub release
      and start uvicorn.
- [x] GoDaddy cutover for `roxyfoxy.online` on 2026-12-31: forwarding rule
      removed (it locked the A records), `A @ → 216.24.57.1`, `CNAME www →
      sentinel-eip9.onrender.com`, old `api` records gone. Render domains
      verified and TLS issued. Verified live: `/`, `/fleet`, `/docs` and
      `/api/v1/{health,version,fleet/summary,devices}` return 200 on
      `https://roxyfoxy.online`; `www` redirects 301 to the apex; the replay
      WebSocket sends `meta`, frames and answers pause on the custom domain.

## 🟡 In progress / partial
- [ ] Model registry promotion workflow in the UI (metadata + status exist).
- [ ] Drift report surfaced on the Model Lab page (API exists).


### Phase 8 — Portfolio release
- [x] Technical report (`docs/TECHNICAL_REPORT.md`): architecture, modelling
      decisions with negative results, evaluation evidence, limitations,
      reproducibility and future work.
- [x] Demo narrative and timed three-minute walkthrough
      (`docs/DEMO_SCRIPT.md`), including snapshot-mode fallback and expected Q&A.
- [ ] Architecture diagram asset (SVG/PNG) for the README.
- [ ] Recorded demo video from the script.

## ⬜ Pending — next tasks, in order
1. **Phase 4** — deep learning lab once disk/CUDA allow (DECISIONS D-008):
   sequence tensors, LSTM/GRU/1D-CNN/Transformer, early stopping, checkpoints.
2. **Onboarding** — OPC-UA/MQTT connector reusing the same validation contract;
   timestamp parsing and unit conversion; retained asset versions.
3. **Phase 6** — MLflow tracking + retraining workflow with promotion policy.

### Phase 11 — Plain language for non-specialists ✅

Goal: someone who has never heard of RUL, anomalies or a digital twin should
understand every screen without training. The rule used throughout: a plain
sentence first, the precise term second, and the jargon defined once in a place
that is always reachable.

- [x] Removed the developer footer from the sidebar (build name, API commit,
      artifact age). Provenance still lives in `/api/v1/version` for operators,
      not in the operator's face.
- [x] Sidebar groups renamed to what the operator is doing — “Watch the
      machines”, “Understand and act”, “Your data and settings” — with plain
      item names (All machines, Live readings, Digital twin, Failure risk,
      How long is left, What to fix first, How accurate).
- [x] Help drawer (`src/components/layout/HelpDrawer.tsx`): three-paragraph
      orientation plus ten glossary entries written in ordinary words, opened
      from the header on any screen.
- [x] Page titles and descriptions rewritten on every main page; the technical
      protocol string is kept only after the plain sentence, never instead of it.
- [x] Metric labels on Live readings and Digital twin renamed (RUL estimate →
      Life left, Anomaly score → Unusual behaviour, Deviation index → Distance
      from normal, Channels → Sensors, Risk ≤ 30 cycles → Chance of trouble).
- [x] Live/Snapshot badge reads “Up to date” / “Saved results”.

- [x] Hosted fixes found while checking this page: twin creation now works
      against the deployed API (no `/devices` on the served build), the replay
      socket 404 is fixed by shipping `websockets`, and `/version` reports the
      packaged commit instead of a stale app setting.

Remaining for this phase:
1. Apply the same pass to panel subtitles and table headers on the predictive,
   anomaly and maintenance pages.
2. Add a one-line “what this number means” under each headline statistic.
3. Give the assistant the glossary as context so its answers use the same words.

## Known limitations
## Known limitations
- Hosting moved to Render's free tier (`render.yaml` + `Dockerfile`): one
  service serves the API, the WebSocket replay stream and the console from the
  same origin. Live at `https://roxyfoxy.online` (Render URL
  `https://sentinel-eip9.onrender.com`; `www.roxyfoxy.online` redirects 301 to
  the apex). The image unpacks prebuilt artifacts from the GitHub release
  `artifacts-v1` because the free builder stalls on XGBoost training. The free
  plan sleeps after 15 minutes idle (~50 s cold start)
  and its disk is ephemeral, so twins and alert edits reset on restart while
  the packaged analysis stays in the image. The Azure deploy job is gated on
  `vars.DEPLOY_TARGET == 'azure'` while the Azure for Students subscription is
  disabled.
- Local metadata store defaults to SQLite; the hosted deployment uses PostgreSQL
  via `SENTINEL_DATABASE_URL`.
- Deep learning and MLflow are not installed (disk / Python 3.15 wheel limits).
- IMS Bearing dataset not integrated (not downloaded; needs signal-processing path).
- Snapshot fallback is static: no live inference when the API is unreachable.
  Live Monitoring degrades to an artifact replay without RUL bands/severity.
- Replay is recorded C-MAPSS data. Twin ingest is a real HTTP contract, but
  auto mode drives it from the recorded trajectory; a field OPC-UA/MQTT bridge
  is still pending.
- Twin auto feed runs in the single uvicorn process (thread per twin). Scaling
  to multiple instances needs a worker/queue or a single-leader deployment.
- The deployed App Service keeps the Oryx build under `/tmp`; a platform
  restart with a stale `/home/site/wwwroot` tree can serve the previous code.
  `/api/v1/version` is the source of truth for what is actually serving.
- The assistant's phrasing layer needs a provider key (Gemini, OpenAI or
  Anthropic). Without one it is deterministic retrieval over the loaded payload
  and will not answer outside the platform's data domains. Provider answers are
  billed to the owner's quota; the endpoint is capped at 12 requests/minute.
