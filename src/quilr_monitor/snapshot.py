from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any
import uuid

from .db import fetch_all


def _json_default(value: Any):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    return str(value)


def _normalize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized = []
    for row in rows:
        normalized.append({key: row.get(key) for key in row.keys()})
    return normalized


def fetch_tenants(conn, schema: str, table: str) -> list[dict[str, Any]]:
    rows = fetch_all(conn, f"select * from {schema}.{table}")
    return _normalize_rows(rows)


def fetch_execution_controls(conn, schema: str, table: str) -> list[dict[str, Any]]:
    rows = fetch_all(conn, f"select * from {schema}.{table}")
    return _normalize_rows(rows)

def fetch_templates(conn, schema: str, table: str) -> list[dict[str, Any]]:
    rows = fetch_all(conn, f"select * from {schema}.{table}")
    return _normalize_rows(rows)

def fetch_classification_repository(conn, schema: str, table: str) -> list[dict[str, Any]]:
    rows = fetch_all(conn, f"select * from {schema}.{table}")
    return _normalize_rows(rows)


def build_snapshot(
    tenants: list[dict[str, Any]],
    controls: list[dict[str, Any]],
    templates: list[dict[str, Any]],
    classifications: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "quilr_auth": {"tenant": tenants},
        "quilr": {
            "execution_controls": controls,
            "templates": templates,
            "classificationrepository": classifications,
        },
    }


def write_snapshot(snapshot: dict[str, Any], state_dir: Path) -> Path:
    state_dir.mkdir(parents=True, exist_ok=True)
    latest_path = state_dir / "latest.json"
    previous_path = state_dir / "previous.json"
    if latest_path.exists():
        latest_path.replace(previous_path)
    latest_path.write_text(json.dumps(snapshot, indent=2, default=_json_default))
    return latest_path


def load_snapshot(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text())
