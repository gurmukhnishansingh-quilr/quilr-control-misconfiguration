from __future__ import annotations

import argparse
from pathlib import Path
import sys

from .checks import check_execution_controls
from .config import load_config, load_rules
from .db import connect
from .diff import diff_execution_controls
from .report import build_report, write_report
from .scheduler import load_schedule, schedule_loop
from .schema import describe_table, format_schema_report
from .snapshot import (
    build_snapshot,
    fetch_classification_repository,
    fetch_execution_controls,
    fetch_templates,
    fetch_tenants,
    load_snapshot,
    write_snapshot,
)

DEFAULT_TENANT_TABLE = "public.tenant"
DEFAULT_EXECUTION_TABLE = "public.execution_controls"
DEFAULT_TEMPLATES_TABLE = "public.templates"
DEFAULT_CLASSIFICATION_TABLE = "public.classificationrepository"


def parse_table(value: str) -> tuple[str, str]:
    if "." in value:
        schema, table = value.split(".", 1)
    else:
        schema, table = "public", value
    return schema, table


def cmd_inspect(args: argparse.Namespace) -> int:
    config = load_config()
    tenant_schema, tenant_table = parse_table(args.tenant_table)
    exec_schema, exec_table = parse_table(args.execution_table)

    with connect(config.auth_db, config) as conn:
        tenant_details = describe_table(conn, tenant_schema, tenant_table)
    print(format_schema_report("quilr_auth tenant", tenant_schema, tenant_table, tenant_details))
    print("")

    with connect(config.quilr_db, config) as conn:
        exec_details = describe_table(conn, exec_schema, exec_table)
    print(format_schema_report("quilr execution control", exec_schema, exec_table, exec_details))
    return 0


def cmd_snapshot(args: argparse.Namespace) -> int:
    config = load_config()
    tenant_schema, tenant_table = parse_table(args.tenant_table)
    exec_schema, exec_table = parse_table(args.execution_table)
    templates_schema, templates_table = parse_table(args.templates_table)
    classification_schema, classification_table = parse_table(args.classification_table)

    with connect(config.auth_db, config) as conn:
        tenants = fetch_tenants(conn, tenant_schema, tenant_table)
    with connect(config.quilr_db, config) as conn:
        controls = fetch_execution_controls(conn, exec_schema, exec_table)
        templates = fetch_templates(conn, templates_schema, templates_table)
        classifications = fetch_classification_repository(conn, classification_schema, classification_table)

    snapshot = build_snapshot(tenants, controls, templates, classifications)
    path = write_snapshot(snapshot, Path(args.state_dir))
    print(f"Saved snapshot to {path}")
    print(f"Tenants: {len(tenants)}")
    print(f"Execution controls: {len(controls)}")
    print(f"Templates: {len(templates)}")
    print(f"Classification repository: {len(classifications)}")
    return 0


def cmd_diff(args: argparse.Namespace) -> int:
    state_dir = Path(args.state_dir)
    previous_path = Path(args.previous) if args.previous else state_dir / "previous.json"
    current_path = Path(args.current) if args.current else state_dir / "latest.json"

    if not previous_path.exists():
        print(f"Previous snapshot not found: {previous_path}")
        return 1
    if not current_path.exists():
        print(f"Current snapshot not found: {current_path}")
        return 1

    previous = load_snapshot(previous_path)
    current = load_snapshot(current_path)
    diff = diff_execution_controls(previous, current)

    counts = diff["counts"]
    print("Execution control changes:")
    print(f"  added: {counts['added']}")
    print(f"  removed: {counts['removed']}")
    print(f"  changed: {counts['changed']}")

    if args.details:
        if diff["added"]:
            print("Added IDs:")
            for row in diff["added"]:
                print(f"  - {row.get('id')} {row.get('slug')}")
        if diff["removed"]:
            print("Removed IDs:")
            for row in diff["removed"]:
                print(f"  - {row.get('id')} {row.get('slug')}")
        if diff["changed"]:
            print("Changed IDs:")
            for row in diff["changed"]:
                fields = ", ".join(row["changed_fields"])
                print(f"  - {row['id']} {row.get('slug')} ({fields})")
    return 0


def cmd_check(args: argparse.Namespace) -> int:
    rules = load_rules(Path(args.rules))

    if args.snapshot:
        snapshot = load_snapshot(Path(args.snapshot))
        tenants = snapshot.get("quilr_auth", {}).get("tenant", [])
        controls = snapshot.get("quilr", {}).get("execution_controls", [])
        templates = snapshot.get("quilr", {}).get("templates", [])
        classifications = snapshot.get("quilr", {}).get("classificationrepository", [])
    else:
        config = load_config()
        tenant_schema, tenant_table = parse_table(args.tenant_table)
        exec_schema, exec_table = parse_table(args.execution_table)
        templates_schema, templates_table = parse_table(args.templates_table)
        classification_schema, classification_table = parse_table(args.classification_table)
        with connect(config.auth_db, config) as conn:
            tenants = fetch_tenants(conn, tenant_schema, tenant_table)
        with connect(config.quilr_db, config) as conn:
            controls = fetch_execution_controls(conn, exec_schema, exec_table)
            templates = fetch_templates(conn, templates_schema, templates_table)
            classifications = fetch_classification_repository(conn, classification_schema, classification_table)

    issues = check_execution_controls(controls, tenants, rules, templates, classifications)
    print(f"Issues found: {len(issues)}")

    limit = args.limit if args.limit is not None else len(issues)
    for issue in issues[:limit]:
        print(f"- id={issue.control_id} slug={issue.slug} rule={issue.rule} :: {issue.message}")

    if limit < len(issues):
        print(f"... {len(issues) - limit} more issues not shown")
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    rules = load_rules(Path(args.rules))

    if args.snapshot:
        snapshot = load_snapshot(Path(args.snapshot))
        tenants = snapshot.get("quilr_auth", {}).get("tenant", [])
        controls = snapshot.get("quilr", {}).get("execution_controls", [])
        templates = snapshot.get("quilr", {}).get("templates", [])
        classifications = snapshot.get("quilr", {}).get("classificationrepository", [])
    else:
        config = load_config()
        tenant_schema, tenant_table = parse_table(args.tenant_table)
        exec_schema, exec_table = parse_table(args.execution_table)
        templates_schema, templates_table = parse_table(args.templates_table)
        classification_schema, classification_table = parse_table(args.classification_table)
        with connect(config.auth_db, config) as conn:
            tenants = fetch_tenants(conn, tenant_schema, tenant_table)
        with connect(config.quilr_db, config) as conn:
            controls = fetch_execution_controls(conn, exec_schema, exec_table)
            templates = fetch_templates(conn, templates_schema, templates_table)
            classifications = fetch_classification_repository(conn, classification_schema, classification_table)

    report = build_report(tenants, controls, rules, templates, classifications)
    output_path = Path(args.output)
    write_report(report, output_path)
    totals = report.get("totals", {})
    total_issues = totals.get("issues", 0)
    print(f"Report saved to {output_path}")
    print(f"Tenants: {len(tenants)}")
    print(f"Execution controls: {len(controls)}")
    print(f"Issues: {total_issues}")
    return 0


def cmd_schedule(args: argparse.Namespace) -> int:
    schedule = load_schedule(Path(args.config))
    if not schedule.enabled and not args.force:
        print("Schedule disabled. Set enabled=true in config/schedule.json or pass --force.")
        return 1

    tenant_table = parse_table(args.tenant_table)
    execution_table = parse_table(args.execution_table)
    templates_table = parse_table(args.templates_table)
    classification_table = parse_table(args.classification_table)
    rules_path = Path(args.rules)

    schedule_loop(
        schedule,
        tenant_table,
        execution_table,
        templates_table,
        classification_table,
        rules_path,
        once=args.once,
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="quilr-monitor",
        description="Monitor Quilr execution control changes (read-only).",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    inspect_parser = subparsers.add_parser("inspect-schema", help="Print table schemas")
    inspect_parser.add_argument("--tenant-table", default=DEFAULT_TENANT_TABLE)
    inspect_parser.add_argument("--execution-table", default=DEFAULT_EXECUTION_TABLE)
    inspect_parser.set_defaults(func=cmd_inspect)

    snapshot_parser = subparsers.add_parser("snapshot", help="Capture a data snapshot")
    snapshot_parser.add_argument("--tenant-table", default=DEFAULT_TENANT_TABLE)
    snapshot_parser.add_argument("--execution-table", default=DEFAULT_EXECUTION_TABLE)
    snapshot_parser.add_argument("--templates-table", default=DEFAULT_TEMPLATES_TABLE)
    snapshot_parser.add_argument("--classification-table", default=DEFAULT_CLASSIFICATION_TABLE)
    snapshot_parser.add_argument("--state-dir", default="state")
    snapshot_parser.set_defaults(func=cmd_snapshot)

    diff_parser = subparsers.add_parser("diff", help="Diff the latest snapshots")
    diff_parser.add_argument("--state-dir", default="state")
    diff_parser.add_argument("--previous")
    diff_parser.add_argument("--current")
    diff_parser.add_argument("--details", action="store_true")
    diff_parser.set_defaults(func=cmd_diff)

    check_parser = subparsers.add_parser("check", help="Check for misconfigurations")
    check_parser.add_argument("--tenant-table", default=DEFAULT_TENANT_TABLE)
    check_parser.add_argument("--execution-table", default=DEFAULT_EXECUTION_TABLE)
    check_parser.add_argument("--templates-table", default=DEFAULT_TEMPLATES_TABLE)
    check_parser.add_argument("--classification-table", default=DEFAULT_CLASSIFICATION_TABLE)
    check_parser.add_argument("--snapshot")
    check_parser.add_argument("--rules", default="config/monitor_rules.json")
    check_parser.add_argument("--limit", type=int)
    check_parser.set_defaults(func=cmd_check)

    report_parser = subparsers.add_parser("report", help="Generate a JSON report")
    report_parser.add_argument("--tenant-table", default=DEFAULT_TENANT_TABLE)
    report_parser.add_argument("--execution-table", default=DEFAULT_EXECUTION_TABLE)
    report_parser.add_argument("--templates-table", default=DEFAULT_TEMPLATES_TABLE)
    report_parser.add_argument("--classification-table", default=DEFAULT_CLASSIFICATION_TABLE)
    report_parser.add_argument("--snapshot")
    report_parser.add_argument("--rules", default="config/monitor_rules.json")
    report_parser.add_argument("--output", default="state/report-latest.json")
    report_parser.set_defaults(func=cmd_report)

    schedule_parser = subparsers.add_parser("schedule", help="Run reports on a schedule")
    schedule_parser.add_argument("--tenant-table", default=DEFAULT_TENANT_TABLE)
    schedule_parser.add_argument("--execution-table", default=DEFAULT_EXECUTION_TABLE)
    schedule_parser.add_argument("--templates-table", default=DEFAULT_TEMPLATES_TABLE)
    schedule_parser.add_argument("--classification-table", default=DEFAULT_CLASSIFICATION_TABLE)
    schedule_parser.add_argument("--rules", default="config/monitor_rules.json")
    schedule_parser.add_argument("--config", default="config/schedule.json")
    schedule_parser.add_argument("--once", action="store_true")
    schedule_parser.add_argument("--force", action="store_true")
    schedule_parser.set_defaults(func=cmd_schedule)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        return args.func(args)
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
