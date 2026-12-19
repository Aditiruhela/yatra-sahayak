# Repository Cleanup & Consolidation Report

This report records every file removed, archived outside the active repository, moved/consolidated into `docs/`, and preserved during the cleanup pass.

## Summary of Backup Location (Outside Cloud Sync)

- **Code backup (secrets excluded):** `C:\Users\Dell\AppData\Local\YatraSahayakBackups\20261219_1840\repo_code_no_secrets`
- **ACL-restricted local secret backup:** `C:\Users\Dell\AppData\Local\YatraSahayakBackups\20261219_1840\secrets_protected`
- **External legacy archive:** `C:\Users\Dell\AppData\Local\YatraSahayakBackups\20261219_1840\archived_legacy`

---

## 1. Removed Temporary / Duplicate Clutter

| Item | Previous Purpose | Reason for Removal |
| :--- | :--- | :--- |
| `bad.json`, `bad2.json`, `body.json`, `cancel.json`, `login_bad.json` | Manual curl test payloads | Temporary ad-hoc test artifacts at repo root |
| `yatraa.md`, `yatraaa.md` | Duplicate progress notes | 100% duplicate copies of `PROGRESS.md` |
| `mern/server/server.log` | Local debug server output | Large runtime log file (gitignored) |
| `__pycache__/`, `scripts/__pycache__/`, `tests/__pycache__/` | Python bytecode caches | Generated runtime caches (gitignored) |
| `.venv/` | Broken local Python virtualenv | Unused in MERN production and missing `tzdata`; global Python used for legacy regression |
| `.env` (root) & `mern/client/.env` | Duplicate env files | Consolidated into `mern/server/.env`; client defaults cleanly to `/api` (originals backed up under `secrets_protected`) |

## 2. Archived Outside Active Repository (`archived_legacy/`)

| Item | Previous Purpose | Reason for Archiving |
| :--- | :--- | :--- |
| `yatra_experiments.py`, `list_models.py`, `export_sample.py`, `show_family.py`, `test_connection.py` | Ad-hoc diagnostic scripts | Not imported by MERN server, client, FastAPI, or test suites |
| `BASELINE.json`, `schema_sample.json` | Early Firestore inspection snapshots | Static exploration artifacts replaced by MERN models |
| `.env.example` (root) | Duplicate env template | Consolidated into `mern/server/.env.example` and `mern/client/.env.example` |
| `AUDIT.md`, `BENCHMARK_PLAN.md`, `DEPLOY.md`, `HOSTING_FINDINGS.md`, `INTEGRATION_NOTES.md`, `OPEN_QUESTIONS.md`, `PROGRESS.md`, `UPDATE_REPORT.md` | Historical phase logs & superseded runbook | Superseded by structured docs under `docs/` (`DEPLOY.md` replaced by single-origin `render.yaml` + `docs/RENDER_DEPLOYMENT.md`) |

## 3. Consolidated into `docs/`

| Item | Action | Notes |
| :--- | :--- | :--- |
| `RENDER_DEPLOY.md` → `docs/RENDER_DEPLOYMENT.md` | Moved & updated | Reflects simplified single-origin Blueprint (`render.yaml`) |
| `VIVA_NOTES.md` → `docs/VIVA_NOTES.md` | Moved | Organized academic defense notes inside `docs/` |
| `PROJECT_STRUCTURE.md`, `ENVIRONMENT_SETUP.md`, `CLEANUP_REPORT.md`, `CREDENTIALS_GUIDE.md` | Created | Complete operational & maintenance documentation |

## 4. Intentionally Preserved Files

- **`mern/client/` & `mern/server/`:** Full production application, unit tests, and phase tests.
- **`CUTOVER.md` & `MIGRATION_REPORT.md`:** Preserved at repository root because `test-phase10-cutover-dryrun.js`, `test-phase2-migration.js`, and `migrate.js` read/write them directly at root.
- **`BENCHMARK.md`:** Preserved as output target for `scripts/benchmark_routes.js`.
- **Legacy tested files (`business-time.js`, `register.js`, `mybookings.js`, `business_time.py`, `festival_updater.py`, `predict.py`, `fairness_audit.py`, etc.):** Kept so `tests/regression.test.cjs` and `tests/test_regression.py` continue passing without modifying existing regression suites.
