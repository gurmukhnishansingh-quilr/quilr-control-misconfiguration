from __future__ import annotations

import json
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
import mimetypes
from typing import Any
from urllib import request
import uuid

from .config import load_config, load_rules
from .db import connect
from .report import build_report, write_report
from .snapshot import (
    fetch_classification_repository,
    fetch_execution_controls,
    fetch_templates,
    fetch_tenants,
)


@dataclass(frozen=True)
class ScheduleConfig:
    enabled: bool
    interval_minutes: int
    state_dir: Path
    report_filename: str
    webhook: "WebhookConfig"


@dataclass(frozen=True)
class WebhookConfig:
    enabled: bool
    type: str
    url: str
    attach_report: bool
    slack_token: str
    slack_channel: str


DEFAULT_SCHEDULE_PATH = Path("config/schedule.json")


def load_schedule(path: Path = DEFAULT_SCHEDULE_PATH) -> ScheduleConfig:
    if not path.exists():
        return ScheduleConfig(
            enabled=False,
            interval_minutes=60,
            state_dir=Path("state"),
            report_filename="report-latest.json",
            webhook=WebhookConfig(
                enabled=False,
                type="slack",
                url="",
                attach_report=False,
                slack_token="",
                slack_channel="",
            ),
        )
    data = json.loads(path.read_text())
    webhook_data = data.get("webhook", {}) if isinstance(data, dict) else {}
    if not isinstance(webhook_data, dict):
        webhook_data = {}
    webhook = WebhookConfig(
        enabled=bool(webhook_data.get("enabled", False)),
        type=str(webhook_data.get("type", "slack")).strip().lower() or "slack",
        url=str(webhook_data.get("url", "")).strip(),
        attach_report=bool(webhook_data.get("attach_report", False)),
        slack_token=str(webhook_data.get("slack_token", "")).strip(),
        slack_channel=str(webhook_data.get("slack_channel", "")).strip(),
    )
    return ScheduleConfig(
        enabled=bool(data.get("enabled", False)),
        interval_minutes=int(data.get("interval_minutes", 60)),
        state_dir=Path(data.get("state_dir", "state")),
        report_filename=str(data.get("report_filename", "report-latest.json")),
        webhook=webhook,
    )


def _build_summary(report: dict[str, Any]) -> str:
    totals = report.get("totals", {}) if isinstance(report, dict) else {}
    tenants = totals.get("tenants", 0)
    controls = totals.get("controls", 0)
    issues = totals.get("issues", 0)
    generated_at = report.get("generated_at", "unknown")
    return (
        "QUILR misconfiguration report: "
        f"{tenants} tenants, {controls} controls, {issues} issues. Generated at {generated_at}."
    )


def _post_json(url: str, payload: dict[str, Any]) -> None:
    body = json.dumps(payload).encode("utf-8")
    req = request.Request(url, data=body, headers={"content-type": "application/json"})
    with request.urlopen(req, timeout=15) as resp:
        resp.read()


def _encode_multipart(fields: dict[str, str], files: dict[str, tuple[str, bytes, str]]) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts: list[bytes] = []

    def add(data: bytes) -> None:
        parts.append(data)

    for name, value in fields.items():
        add(f"--{boundary}\r\n".encode("utf-8"))
        add(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        add(str(value).encode("utf-8"))
        add(b"\r\n")

    for name, (filename, content, content_type) in files.items():
        add(f"--{boundary}\r\n".encode("utf-8"))
        add(
            f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode(
                "utf-8"
            )
        )
        add(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
        add(content)
        add(b"\r\n")

    add(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), boundary


def _upload_slack_file(token: str, channel: str, report_path: Path, summary: str) -> None:
    content = report_path.read_bytes()
    content_type = mimetypes.guess_type(str(report_path))[0] or "application/json"
    fields = {
        "channels": channel,
        "initial_comment": summary,
        "filename": report_path.name,
        "title": "QUILR misconfiguration report",
    }
    files = {"file": (report_path.name, content, content_type)}
    body, boundary = _encode_multipart(fields, files)
    req = request.Request(
        "https://slack.com/api/files.upload",
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
    )
    with request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    if not payload.get("ok"):
        raise RuntimeError(payload.get("error", "Slack file upload failed"))


def send_webhook_notifications(webhook: WebhookConfig, report: dict[str, Any], report_path: Path) -> None:
    if not webhook.enabled:
        return
    summary = _build_summary(report)
    if webhook.url:
        payload = {"text": summary} if webhook.type == "slack" else {
            "summary": summary,
            "totals": report.get("totals", {}),
            "generated_at": report.get("generated_at"),
            "report_path": str(report_path),
        }
        _post_json(webhook.url, payload)
    elif not (
        webhook.type == "slack"
        and webhook.attach_report
        and webhook.slack_token
        and webhook.slack_channel
    ):
        raise ValueError("Webhook enabled but no webhook URL provided")

    if webhook.attach_report:
        if webhook.type != "slack":
            raise ValueError("attach_report is only supported for Slack webhooks")
        if not webhook.slack_token or not webhook.slack_channel:
            raise ValueError("slack_token and slack_channel are required to attach the report")
        _upload_slack_file(webhook.slack_token, webhook.slack_channel, report_path, summary)


def run_report_once(
    tenant_table: tuple[str, str],
    execution_table: tuple[str, str],
    templates_table: tuple[str, str],
    classification_table: tuple[str, str],
    rules_path: Path,
    output_path: Path,
) -> tuple[dict[str, Any], Path]:
    config = load_config()
    rules = load_rules(rules_path)

    tenant_schema, tenant_name = tenant_table
    exec_schema, exec_name = execution_table
    template_schema, template_name = templates_table
    classification_schema, classification_name = classification_table

    with connect(config.auth_db, config) as conn:
        tenants = fetch_tenants(conn, tenant_schema, tenant_name)
    with connect(config.quilr_db, config) as conn:
        controls = fetch_execution_controls(conn, exec_schema, exec_name)
        templates = fetch_templates(conn, template_schema, template_name)
        classifications = fetch_classification_repository(conn, classification_schema, classification_name)

    report = build_report(tenants, controls, rules, templates, classifications)
    return report, write_report(report, output_path)


def _timestamped_report_path(schedule: ScheduleConfig) -> Path:
    base = Path(schedule.report_filename)
    stem = base.stem or "report"
    suffix = base.suffix or ".json"
    timestamp = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    nonce = uuid.uuid4().hex[:6]
    filename = f"{stem}-{timestamp}-{nonce}{suffix}"
    return schedule.state_dir / filename


def schedule_loop(
    schedule: ScheduleConfig,
    tenant_table: tuple[str, str],
    execution_table: tuple[str, str],
    templates_table: tuple[str, str],
    classification_table: tuple[str, str],
    rules_path: Path,
    once: bool = False,
) -> None:
    output_path = schedule.state_dir / schedule.report_filename

    while True:
        timestamped_path = _timestamped_report_path(schedule)
        report, path = run_report_once(
            tenant_table,
            execution_table,
            templates_table,
            classification_table,
            rules_path,
            timestamped_path,
        )
        write_report(report, output_path)
        print(f"Report saved to {path}")
        print(f"Latest report updated at {output_path}")
        try:
            send_webhook_notifications(schedule.webhook, report, path)
        except Exception as exc:
            print(f"Webhook failed: {exc}")
        if once:
            break
        time.sleep(max(schedule.interval_minutes, 1) * 60)
