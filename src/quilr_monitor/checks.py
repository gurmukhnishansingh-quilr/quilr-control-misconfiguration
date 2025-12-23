from __future__ import annotations

from dataclasses import dataclass
import json
from typing import Any, Iterable


@dataclass(frozen=True)
class Issue:
    control_id: Any
    slug: str | None
    rule: str
    message: str


@dataclass(frozen=True)
class CheckResult:
    rule: str
    message: str
    passed: bool
    detail: str | None = None
    detail_data: str | None = None


@dataclass(frozen=True)
class CheckStats:
    total: int
    failed: int


def _build_lookup(rows: list[dict[str, Any]], fields: list[str]) -> set[str]:
    values: set[str] = set()
    for row in rows:
        for field in fields:
            value = row.get(field)
            if value is None:
                continue
            values.add(str(value))
    return values


def build_template_index(templates: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    index: dict[str, list[dict[str, Any]]] = {}
    for template in templates:
        slug = template.get("slug")
        if not slug:
            continue
        key = str(slug)
        index.setdefault(key, []).append(template)
    return index


def build_classification_index(rows: list[dict[str, Any]]) -> dict[str, set[str]]:
    index: dict[str, set[str]] = {}
    for row in rows:
        code = row.get("code")
        if not code:
            continue
        attributes = row.get("attributes")
        if isinstance(attributes, list):
            attr_ids = {
                str(item.get("id"))
                for item in attributes
                if isinstance(item, dict) and item.get("id")
            }
        else:
            attr_ids = set()
        index[str(code)] = attr_ids
    return index


def _collect_filter_conditions(node: Any, out: list[dict[str, Any]]) -> None:
    if not node:
        return
    if isinstance(node, list):
        for item in node:
            _collect_filter_conditions(item, out)
        return
    if isinstance(node, dict):
        filter_condition = node.get("filter_condition")
        if isinstance(filter_condition, dict):
            out.append(filter_condition)
        filter_group = node.get("filter_group")
        if filter_group:
            _collect_filter_conditions(filter_group, out)


def _format_value(value: Any) -> str:
    if value is None or isinstance(value, str):
        return str(value)
    try:
        return json.dumps(value)
    except Exception:
        return str(value)


def _compact(value: str, limit: int = 320) -> str:
    if len(value) <= limit:
        return value
    return f"{value[:limit]}..."


def _action_type_id(action: dict[str, Any]) -> Any:
    action_type = action.get("type")
    if isinstance(action_type, dict):
        return action_type.get("id")
    return action_type or action.get("type_id") or action.get("typeId")


def _message_template(action: dict[str, Any]) -> Any:
    meta = action.get("meta")
    template = None
    if isinstance(meta, dict):
        template = meta.get("message_template") or meta.get("messageTemplate")
    return template or action.get("message_template")


def _get_attribute_type_id(condition: dict[str, Any]) -> Any:
    return (
        condition.get("attribute_type")
        or condition.get("attributeType")
        or condition.get("attribute_type_id")
        or condition.get("attributeTypeId")
    )


def _get_attribute_id(condition: dict[str, Any]) -> Any:
    return condition.get("attribute_id") or condition.get("attributeId")


def check_control(
    control: dict[str, Any],
    tenants: list[dict[str, Any]],
    rules: dict[str, Any],
    templates: list[dict[str, Any]] | None = None,
    template_index: dict[str, list[dict[str, Any]]] | None = None,
    classifications: list[dict[str, Any]] | None = None,
    classification_index: dict[str, set[str]] | None = None,
) -> tuple[list[Issue], CheckStats, list[CheckResult]]:
    issues: list[Issue] = []
    checks: list[CheckResult] = []
    total = 0
    failed = 0

    allowed_modes = set(rules.get("allowed_modes", []))
    required_fields = rules.get("required_non_empty_fields", [])
    expected_json_objects = set(rules.get("expected_json_objects", []))
    expected_json_arrays = set(rules.get("expected_json_arrays", []))
    templates = templates or []
    classifications = classifications or []
    templates_by_slug = template_index or build_template_index(templates)
    classifications_by_code = classification_index or build_classification_index(classifications)

    tenant_lookup = _build_lookup(tenants, rules.get("tenant_match_fields", []))
    subscriber_lookup = _build_lookup(tenants, rules.get("subscriber_match_fields", []))

    control_id = control.get("id")
    slug = control.get("slug")

    if not control.get("is_active"):
        return [], CheckStats(total=0, failed=0), []

    def record(
        failed_condition: bool,
        rule: str,
        description: str,
        failure_message: str | None = None,
        detail_data: str | None = None,
    ) -> None:
        nonlocal total, failed
        total += 1
        passed = not failed_condition
        checks.append(
            CheckResult(
                rule=rule,
                message=description,
                passed=passed,
                detail=None if passed else (failure_message or description),
                detail_data=None if passed else detail_data,
            )
        )
        if not passed:
            failed += 1
            issues.append(Issue(control_id, slug, rule, failure_message or description))

    record(
        bool(control.get("is_deleted")),
        "active_deleted_conflict",
        "Active controls must not be marked deleted",
        "is_active is true while is_deleted is true",
        f"is_deleted={_format_value(control.get('is_deleted'))}",
    )

    created_at = control.get("created_at")
    updated_at = control.get("updated_at")
    if isinstance(created_at, int) and isinstance(updated_at, int):
        record(
            updated_at < created_at,
            "updated_before_created",
            "updated_at must be later than created_at",
            "updated_at is earlier than created_at",
            f"created_at={_format_value(created_at)} updated_at={_format_value(updated_at)}",
        )

    if allowed_modes:
        mode = control.get("mode")
        record(
            mode not in allowed_modes,
            "invalid_mode",
            f"mode must be one of: {', '.join(sorted(allowed_modes))}",
            f"mode '{mode}' not in allowed_modes",
            f"mode={_format_value(mode)}",
        )

    if control.get("mode") == "action":
        actions_value = control.get("actions")
        is_empty_array = isinstance(actions_value, list) and len(actions_value) == 0
        is_empty_object = isinstance(actions_value, dict) and not actions_value
        missing_actions = actions_value is None or is_empty_array or is_empty_object
        record(
            missing_actions,
            "action_mode_requires_actions",
            "action mode requires non-empty actions",
            "actions is empty for action mode",
            f"actions={_compact(_format_value(actions_value))}",
        )

    actions_value = control.get("actions")
    if isinstance(actions_value, list):
        actions_list: Iterable[Any] = actions_value
    elif isinstance(actions_value, dict):
        actions_list = [actions_value]
    else:
        actions_list = []

    def has_template_for_customer(template_slug: str, tenant_value: Any, subscriber_value: Any) -> bool:
        candidates = templates_by_slug.get(template_slug, [])
        if not candidates:
            return False
        for template in candidates:
            tenant_match = not tenant_value or str(template.get("tenant")) == str(tenant_value)
            subscriber_match = not subscriber_value or str(template.get("subscriber")) == str(subscriber_value)
            if tenant_match and subscriber_match:
                return True
        return False

    for index, action in enumerate(actions_list):
        if not isinstance(action, dict):
            continue
        type_value = _action_type_id(action)
        if not type_value or str(type_value).upper() != "ACTP_02":
            continue
        message_template = _message_template(action)
        if not message_template or not str(message_template).strip():
            record(
                True,
                "missing_message_template",
                "message_template must be set for ACTP_02 actions",
                "message_template is missing for ACTP_02 action",
                f"action_index={index} type_id={_format_value(type_value)}",
            )
            continue
        template_slug = str(message_template).strip()
        tenant_value = control.get("tenant")
        subscriber_value = control.get("subscriber")
        exists = has_template_for_customer(template_slug, tenant_value, subscriber_value)
        record(
            not exists,
            "message_template_not_found",
            "message_template must exist in templates for this customer",
            f"template '{template_slug}' not found for this customer",
            (
                f"action_index={index} message_template={template_slug} "
                f"tenant={_format_value(tenant_value)} subscriber={_format_value(subscriber_value)}"
            ),
        )

    trigger_value = control.get("trigger_conditions")
    trigger_empty_array = isinstance(trigger_value, list) and len(trigger_value) == 0
    trigger_empty_object = isinstance(trigger_value, dict) and not trigger_value
    missing_trigger = trigger_value is None or trigger_empty_array or trigger_empty_object
    record(
        missing_trigger,
        "trigger_conditions_required",
        "trigger_conditions must not be empty",
        "trigger_conditions is empty",
        f"trigger_conditions={_compact(_format_value(trigger_value))}",
    )

    if not missing_trigger:
        filter_conditions: list[dict[str, Any]] = []
        _collect_filter_conditions(trigger_value, filter_conditions)
        for index, condition in enumerate(filter_conditions):
            attribute_type = _get_attribute_type_id(condition)
            attribute_id = _get_attribute_id(condition)
            if not attribute_type:
                record(
                    True,
                    "missing_attribute_type",
                    "attribute_type must be set for trigger_conditions",
                    "attribute_type is missing in trigger_conditions",
                    f"condition_index={index} attribute_id={_format_value(attribute_id)}",
                )
                continue
            type_key = str(attribute_type)
            attribute_set = classifications_by_code.get(type_key)
            record(
                not attribute_set,
                "unknown_attribute_type",
                "attribute_type must exist in classificationrepository",
                f"attribute_type '{type_key}' not found in classificationrepository",
                f"condition_index={index} attribute_type={type_key}",
            )
            if not attribute_set:
                continue
            if not attribute_id:
                record(
                    True,
                    "missing_attribute_id",
                    "attribute_id must be set for trigger_conditions",
                    "attribute_id is missing in trigger_conditions",
                    f"condition_index={index} attribute_type={type_key}",
                )
            else:
                attribute_key = str(attribute_id)
                record(
                    attribute_key not in attribute_set,
                    "unknown_attribute_id",
                    "attribute_id must exist for the attribute_type",
                    f"attribute_id '{attribute_key}' not found under attribute_type '{type_key}'",
                    f"condition_index={index} attribute_type={type_key} attribute_id={attribute_key}",
                )

    for field in required_fields:
        value = control.get(field)
        missing = value is None or (isinstance(value, str) and not value.strip())
        record(
            missing,
            "missing_required_field",
            f"required field '{field}' must be set",
            f"required field '{field}' is empty",
            f"field={field} value={_format_value(value)}",
        )

    for field in expected_json_objects:
        value = control.get(field)
        if value is None:
            continue
        is_array = isinstance(value, list)
        invalid = not isinstance(value, dict) and not (is_array and field in expected_json_arrays)
        record(
            invalid,
            "invalid_json_shape",
            f"field '{field}' must be a JSON object",
            f"field '{field}' is not a JSON object",
            f"field={field} value={_compact(_format_value(value))}",
        )

    tenant_value = control.get("tenant")
    if tenant_value and tenant_lookup:
        missing_tenant = str(tenant_value) not in tenant_lookup
        record(
            missing_tenant,
            "unknown_tenant",
            "tenant must exist in quilr_auth.tenant",
            f"tenant '{tenant_value}' not found in quilr_auth.tenant",
            f"tenant={_format_value(tenant_value)}",
        )

    subscriber_value = control.get("subscriber")
    if subscriber_value and subscriber_lookup:
        missing_subscriber = str(subscriber_value) not in subscriber_lookup
        record(
            missing_subscriber,
            "unknown_subscriber",
            "subscriber must exist in quilr_auth.tenant",
            f"subscriber '{subscriber_value}' not found in quilr_auth.tenant",
            f"subscriber={_format_value(subscriber_value)}",
        )

    return issues, CheckStats(total=total, failed=failed), checks


def check_execution_controls(
    controls: list[dict[str, Any]],
    tenants: list[dict[str, Any]],
    rules: dict[str, Any],
    templates: list[dict[str, Any]] | None = None,
    classifications: list[dict[str, Any]] | None = None,
) -> list[Issue]:
    issues: list[Issue] = []
    template_index = build_template_index(templates or [])
    classification_index = build_classification_index(classifications or [])

    for control in controls:
        control_issues, _, _ = check_control(
            control,
            tenants,
            rules,
            templates,
            template_index,
            classifications,
            classification_index,
        )
        issues.extend(control_issues)

    return issues
