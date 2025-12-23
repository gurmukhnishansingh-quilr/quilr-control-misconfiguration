from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from .checks import (
    CheckResult,
    build_classification_index,
    build_template_index,
    check_control,
)


def _tenant_display(tenant: dict[str, Any]) -> str:
    return tenant.get("name") or tenant.get("shortcode") or (str(tenant.get("id")) if tenant.get("id") else "(unknown)")


def _build_lookup(rows: list[dict[str, Any]], fields: list[str]) -> set[str]:
    values: set[str] = set()
    for row in rows:
        for field in fields:
            value = row.get(field)
            if value is None:
                continue
            values.add(str(value))
    return values


def _check_to_dict(check: CheckResult) -> dict[str, Any]:
    return {
        "rule": check.rule,
        "message": check.message,
        "passed": check.passed,
        "detail": check.detail,
        "detail_data": check.detail_data,
    }


def build_report(
    tenants: list[dict[str, Any]],
    controls: list[dict[str, Any]],
    rules: dict[str, Any],
    templates: list[dict[str, Any]] | None = None,
    classifications: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    templates = templates or []
    classifications = classifications or []
    template_index = build_template_index(templates)
    classification_index = build_classification_index(classifications)

    issues_by_control: dict[Any, list[dict[str, Any]]] = {}
    stats_by_control: dict[Any, dict[str, int]] = {}
    checks_by_control: dict[Any, list[dict[str, Any]]] = {}

    for control in controls:
        control_issues, stats, checks = check_control(
            control,
            tenants,
            rules,
            templates,
            template_index,
            classifications,
            classification_index,
        )
        key = control.get("id")
        issues_by_control[key] = [{"rule": issue.rule, "message": issue.message} for issue in control_issues]
        stats_by_control[key] = {"failed": stats.failed, "total": stats.total}
        checks_by_control[key] = [_check_to_dict(check) for check in checks]

    tenant_lookup = _build_lookup(tenants, rules.get("tenant_match_fields", []))
    controls_by_tenant: dict[str, list[dict[str, Any]]] = {}
    unknown_controls: list[dict[str, Any]] = []

    for control in controls:
        tenant_value = control.get("tenant")
        key = str(tenant_value) if tenant_value is not None else None
        if key and key in tenant_lookup:
            controls_by_tenant.setdefault(key, []).append(control)
        else:
            unknown_controls.append(control)

    tenant_reports: list[dict[str, Any]] = []
    for tenant in tenants:
        display = _tenant_display(tenant)
        keys = [
            str(tenant[field])
            for field in rules.get("tenant_match_fields", [])
            if tenant.get(field) is not None
        ]
        control_map: dict[Any, dict[str, Any]] = {}
        for key in keys:
            for control in controls_by_tenant.get(key, []):
                control_id = control.get("id")
                if control_id not in control_map:
                    control_map[control_id] = control

        controls_for_tenant: list[dict[str, Any]] = []
        for control in control_map.values():
            control_id = control.get("id")
            stats = stats_by_control.get(control_id, {"failed": 0, "total": 0})
            controls_for_tenant.append(
                {
                    "id": control_id,
                    "name": control.get("name"),
                    "slug": control.get("slug"),
                    "version": control.get("version"),
                    "mode": control.get("mode"),
                    "is_active": control.get("is_active"),
                    "is_internal": control.get("is_internal"),
                    "failed_checks": stats["failed"],
                    "total_checks": stats["total"],
                    "issues": issues_by_control.get(control_id, []),
                    "checks": checks_by_control.get(control_id, []),
                }
            )

        issue_count = sum(item.get("failed_checks", 0) for item in controls_for_tenant)
        tenant_reports.append(
            {
                "id": tenant.get("id"),
                "name": display,
                "shortcode": tenant.get("shortcode"),
                "status": tenant.get("status"),
                "subscriberId": tenant.get("subscriberId"),
                "control_count": len(controls_for_tenant),
                "issue_count": issue_count,
                "controls": controls_for_tenant,
            }
        )

    total_issues = sum(tenant.get("issue_count", 0) for tenant in tenant_reports)

    return {
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "totals": {
            "tenants": len(tenant_reports),
            "controls": len(controls),
            "issues": total_issues,
        },
        "tenants": tenant_reports,
        "unknown_controls": [
            {
                "id": control.get("id"),
                "slug": control.get("slug"),
                "version": control.get("version"),
                "tenant": control.get("tenant"),
            }
            for control in unknown_controls
        ],
    }


def write_report(report: dict[str, Any], path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2, default=str))
    return path
