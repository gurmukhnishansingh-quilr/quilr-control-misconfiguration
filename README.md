# Quilr Monitor

Read-only monitoring utility for tracking changes to execution controls and flagging potential misconfigurations. It connects to the `quilr_auth` and `quilr` databases using the `.env` credentials in the repository root.

## Setup

```bash
python3 -m pip install --target ./.deps -r requirements.txt
```

## Usage

```bash
python3 monitor.py inspect-schema
python3 monitor.py snapshot
python3 monitor.py diff --details
python3 monitor.py check --limit 50
python3 monitor.py report --output state/report-latest.json
python3 monitor.py schedule --config config/schedule.json
```

## Configuration

- `.env` controls database connectivity (PG_HOST, PG_PORT, PG_USER, PG_PASSWORD).
- `config/monitor_rules.json` controls allowed modes, required fields, and reference matching.

All database connections are opened with read-only transactions.

## Web UI (Next.js)

```bash
cd web
npm install
npm run dev
```

The UI reads from the same `.env` in the repo root and exposes a JSON report at `/api/report`.
Use `/settings` to add additional Quilr instances and switch between them in the sidebar.
Instance definitions are stored locally in `state/instances.json` and are not committed.

## Scheduling

Configure `config/schedule.json` and run `python3 monitor.py schedule` to generate `state/report-latest.json` on an interval.
