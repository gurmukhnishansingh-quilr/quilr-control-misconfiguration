# Repository Guidelines

This repository monitors Quilr execution control misconfigurations and serves a Next.js dashboard. Keep changes focused on read-only analysis.

## Project Structure & Module Organization

- `src/quilr_monitor/` holds the Python CLI modules (`cli.py`, `checks.py`, `snapshot.py`, `report.py`, `scheduler.py`, `schema.py`).
- `monitor.py` is the runnable wrapper that wires `src/` and `.deps` on `PYTHONPATH`.
- `config/monitor_rules.json` defines misconfiguration rules; `config/schedule.json` configures scheduled reporting.
- `state/` stores snapshots, reports, and UI instances (`instances.json`); it is ignored by git.
- `web/` is the Next.js UI; `web/app/` contains routes/API, and `web/lib/` contains reporting helpers.
- `requirements.txt` lists Python dependencies.

## Build, Test, and Development Commands

- `python3 -m pip install --target ./.deps -r requirements.txt` installs Python deps without a venv.
- `python3 monitor.py inspect-schema` prints table schema details (read-only).
- `python3 monitor.py snapshot` captures `state/latest.json`.
- `python3 monitor.py diff --details` compares `state/previous.json` and `state/latest.json`.
- `python3 monitor.py check --limit 50` runs misconfiguration checks.
- `python3 monitor.py report --output state/report-latest.json --details` writes a JSON report for the UI.
- `python3 monitor.py schedule config/schedule.json` runs scheduled reports when `enabled` is true.
- `cd web && npm install` then `npm run dev` to start the dashboard.
- Visit `/settings` in the UI to add or update Quilr instances.

## Coding Style & Naming Conventions

- Use 4-space indentation for Python and 2-space indentation for JSON/TS.
- Use `snake_case` for Python, `camelCase` for TS variables, and `PascalCase` for React components.
- Keep files ASCII unless required; avoid hidden formatting.
- Database access must remain read-only.

## Testing Guidelines

- No tests are present. Add Python tests under `tests/` and UI tests under `web/__tests__/`, and document how to run them.

## Commit & Pull Request Guidelines

- No git history is available; use clear, scoped messages (for example, `feat: add scheduler`).
- PRs should include: a concise summary, linked issues when applicable, and UI screenshots for visual changes.

## Security & Configuration Tips

- Never commit secrets. Use `.env` locally and add `.env.example` when settings stabilize.
- When adding or changing checks, update both `config/monitor_rules.json` and the matching rule logic in `src/quilr_monitor/checks.py` and `web/lib/checks.ts`.
