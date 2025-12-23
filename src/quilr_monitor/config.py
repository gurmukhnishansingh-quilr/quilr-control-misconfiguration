from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

DEFAULT_ENV_PATH = Path(".env")
DEFAULT_RULES_PATH = Path("config/monitor_rules.json")


@dataclass(frozen=True)
class Config:
    host: str
    port: int
    user: str
    password: str
    sslmode: str
    auth_db: str
    quilr_db: str


def load_env(path: Path = DEFAULT_ENV_PATH) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key, value)


def load_config(env_path: Path = DEFAULT_ENV_PATH) -> Config:
    load_env(env_path)
    host = os.environ.get("PG_HOST")
    port = int(os.environ.get("PG_PORT", "5432"))
    user = os.environ.get("PG_USER")
    password = os.environ.get("PG_PASSWORD")
    sslmode = os.environ.get("PG_SSLMODE", "require")
    auth_db = os.environ.get("PG_AUTH_DB", "quilr_auth")
    quilr_db = os.environ.get("PG_QUILR_DB", "quilr")

    missing = [name for name, value in {
        "PG_HOST": host,
        "PG_USER": user,
        "PG_PASSWORD": password,
    }.items() if not value]
    if missing:
        raise ValueError(f"Missing required env vars: {', '.join(missing)}")

    return Config(
        host=host,
        port=port,
        user=user,
        password=password,
        sslmode=sslmode,
        auth_db=auth_db,
        quilr_db=quilr_db,
    )


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def load_rules(path: Path = DEFAULT_RULES_PATH) -> dict[str, Any]:
    defaults = {
        "allowed_modes": [],
        "expected_json_objects": [],
        "expected_json_arrays": [],
        "required_non_empty_fields": [],
        "tenant_match_fields": ["shortcode", "id", "name"],
        "subscriber_match_fields": ["subscriberId"],
    }
    if not path.exists():
        return defaults
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        raise ValueError("Rules file must contain a JSON object")
    return _deep_merge(defaults, data)
