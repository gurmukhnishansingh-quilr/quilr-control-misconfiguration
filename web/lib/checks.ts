import type { MonitorRules } from "./rules";

export type Issue = {
  controlId: string | number | null;
  slug: string | null;
  rule: string;
  message: string;
};

export type TenantRow = Record<string, any>;
export type ControlRow = Record<string, any>;
export type CheckStats = {
  total: number;
  failed: number;
};
export type CheckResult = {
  rule: string;
  message: string;
  passed: boolean;
  detail?: string;
  detail_data?: string;
};
export type TemplateRow = Record<string, any>;
export type TemplateIndex = Map<string, TemplateRow[]>;
export type ClassificationRow = Record<string, any>;
export type ClassificationIndex = Map<string, Set<string>>;

export function buildTemplateIndex(templates: TemplateRow[]): TemplateIndex {
  const index = new Map<string, TemplateRow[]>();
  templates.forEach((template) => {
    const slug = template.slug;
    if (!slug) {
      return;
    }
    const key = String(slug);
    const list = index.get(key);
    if (list) {
      list.push(template);
    } else {
      index.set(key, [template]);
    }
  });
  return index;
}

export function buildClassificationIndex(rows: ClassificationRow[]): ClassificationIndex {
  const index = new Map<string, Set<string>>();
  rows.forEach((row) => {
    const code = row.code;
    if (!code) {
      return;
    }
    const attributeList = Array.isArray(row.attributes) ? row.attributes : [];
    const ids = new Set<string>();
    attributeList.forEach((item) => {
      const attrId = item?.id;
      if (attrId) {
        ids.add(String(attrId));
      }
    });
    index.set(String(code), ids);
  });
  return index;
}

function collectFilterConditions(node: unknown, acc: Record<string, any>[] = []): Record<string, any>[] {
  if (!node) {
    return acc;
  }
  if (Array.isArray(node)) {
    node.forEach((item) => collectFilterConditions(item, acc));
    return acc;
  }
  if (typeof node === "object") {
    const obj = node as Record<string, any>;
    const filterCondition = obj.filter_condition;
    if (filterCondition && typeof filterCondition === "object") {
      acc.push(filterCondition as Record<string, any>);
    }
    if (obj.filter_group) {
      collectFilterConditions(obj.filter_group, acc);
    }
  }
  return acc;
}

function buildLookup(rows: TenantRow[], fields: string[]): Set<string> {
  const values = new Set<string>();
  rows.forEach((row) => {
    fields.forEach((field) => {
      const value = row[field];
      if (value === null || value === undefined) {
        return;
      }
      values.add(String(value));
    });
  });
  return values;
}

export function checkControl(
  control: ControlRow,
  tenants: TenantRow[],
  rules: MonitorRules,
  templates: TemplateRow[] = [],
  templateIndex?: TemplateIndex,
  classifications: ClassificationRow[] = [],
  classificationIndex?: ClassificationIndex
): { issues: Issue[]; stats: CheckStats; checks: CheckResult[] } {
  const issues: Issue[] = [];
  const checks: CheckResult[] = [];
  let total = 0;
  let failed = 0;
  const allowedModes = new Set(rules.allowed_modes || []);
  const requiredFields = rules.required_non_empty_fields || [];
  const expectedJsonObjects = new Set(rules.expected_json_objects || []);
  const expectedJsonArrays = new Set(rules.expected_json_arrays || []);
  const templatesBySlug = templateIndex ?? buildTemplateIndex(templates);
  const classificationsByCode =
    classificationIndex ?? buildClassificationIndex(classifications);

  const tenantLookup = buildLookup(tenants, rules.tenant_match_fields || []);
  const subscriberLookup = buildLookup(tenants, rules.subscriber_match_fields || []);

  const controlId = control.id ?? null;
  const slug = control.slug ?? null;
  if (!control.is_active) {
    return { issues: [], stats: { total: 0, failed: 0 }, checks: [] };
  }

  const formatValue = (value: unknown): string => {
    if (value === null || value === undefined) {
      return String(value);
    }
    if (typeof value === "string") {
      return value;
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  };

  const compact = (value: string, limit = 320): string => {
    if (value.length <= limit) {
      return value;
    }
    return `${value.slice(0, limit)}...`;
  };

  const record = (
    failedCondition: boolean,
    rule: string,
    description: string,
    failureMessage?: string,
    detailData?: string
  ) => {
    total += 1;
    const passed = !failedCondition;
    checks.push({
      rule,
      message: description,
      passed,
      detail: passed ? undefined : failureMessage || description,
      detail_data: passed ? undefined : detailData
    });
    if (!passed) {
      failed += 1;
      issues.push({ controlId, slug, rule, message: failureMessage || description });
    }
  };

  record(
    Boolean(control.is_deleted),
    "active_deleted_conflict",
    "Active controls must not be marked deleted",
    "is_active is true while is_deleted is true",
    `is_deleted=${formatValue(control.is_deleted)}`
  );

  const hasTemplateForCustomer = (slug: string, tenantValue: unknown, subscriberValue: unknown): boolean => {
    const candidates = templatesBySlug.get(slug) || [];
    if (candidates.length === 0) {
      return false;
    }
    return candidates.some((template) => {
      const tenantMatch = tenantValue ? String(template.tenant) === String(tenantValue) : true;
      const subscriberMatch = subscriberValue ? String(template.subscriber) === String(subscriberValue) : true;
      return tenantMatch && subscriberMatch;
    });
  };

  const getAttributeTypeId = (condition: Record<string, any>): string | null => {
    return (
      condition.attribute_type ||
      condition.attributeType ||
      condition.attribute_type_id ||
      condition.attributeTypeId ||
      null
    );
  };

  const getAttributeId = (condition: Record<string, any>): string | null => {
    return condition.attribute_id || condition.attributeId || null;
  };

  const createdAt = control.created_at;
  const updatedAt = control.updated_at;
  if (typeof createdAt === "number" && typeof updatedAt === "number") {
    record(
      updatedAt < createdAt,
      "updated_before_created",
      "updated_at must be later than created_at",
      "updated_at is earlier than created_at",
      `created_at=${formatValue(createdAt)} updated_at=${formatValue(updatedAt)}`
    );
  }

  if (allowedModes.size > 0) {
    const mode = control.mode;
    record(
      !allowedModes.has(mode),
      "invalid_mode",
      `mode must be one of: ${Array.from(allowedModes).join(", ")}`,
      `mode '${mode}' not in allowed_modes`,
      `mode=${formatValue(mode)}`
    );
  }

  if (control.mode === "action") {
    const actionsValue = control.actions;
    const isEmptyArray = Array.isArray(actionsValue) && actionsValue.length === 0;
    const isEmptyObject =
      actionsValue && typeof actionsValue === "object" && !Array.isArray(actionsValue) && Object.keys(actionsValue).length === 0;
    const missingActions = actionsValue === null || actionsValue === undefined || isEmptyArray || isEmptyObject;
    record(
      missingActions,
      "action_mode_requires_actions",
      "action mode requires non-empty actions",
      "actions is empty for action mode",
      `actions=${compact(formatValue(actionsValue))}`
    );
  }

  const actionsValue = control.actions;
  const actionsList = Array.isArray(actionsValue)
    ? actionsValue
    : actionsValue && typeof actionsValue === "object"
      ? [actionsValue]
      : [];

  actionsList.forEach((action, index) => {
    const typeId = action?.type?.id || action?.type_id || action?.typeId;
    if (!typeId || String(typeId).toUpperCase() !== "ACTP_02") {
      return;
    }
    const messageTemplate =
      action?.meta?.message_template || action?.meta?.messageTemplate || action?.message_template;
    if (!messageTemplate || !String(messageTemplate).trim()) {
      record(
        true,
        "missing_message_template",
        "message_template must be set for ACTP_02 actions",
        "message_template is missing for ACTP_02 action",
        `action_index=${index} type_id=${formatValue(typeId)}`
      );
      return;
    }
    const slug = String(messageTemplate).trim();
    const tenantValue = control.tenant;
    const subscriberValue = control.subscriber;
    const exists = hasTemplateForCustomer(slug, tenantValue, subscriberValue);
    record(
      !exists,
      "message_template_not_found",
      "message_template must exist in templates for this customer",
      `template '${slug}' not found for this customer`,
      `action_index=${index} message_template=${slug} tenant=${formatValue(tenantValue)} subscriber=${formatValue(subscriberValue)}`
    );
  });

  const triggerValue = control.trigger_conditions;
  const triggerEmptyArray = Array.isArray(triggerValue) && triggerValue.length === 0;
  const triggerEmptyObject =
    triggerValue && typeof triggerValue === "object" && !Array.isArray(triggerValue) && Object.keys(triggerValue).length === 0;
  const missingTrigger = triggerValue === null || triggerValue === undefined || triggerEmptyArray || triggerEmptyObject;
  record(
    missingTrigger,
    "trigger_conditions_required",
    "trigger_conditions must not be empty",
    "trigger_conditions is empty",
    `trigger_conditions=${compact(formatValue(triggerValue))}`
  );

  if (!missingTrigger) {
    const filterConditions = collectFilterConditions(triggerValue);
    filterConditions.forEach((condition, index) => {
      const attributeType = getAttributeTypeId(condition);
      const attributeId = getAttributeId(condition);

      if (!attributeType) {
        record(
          true,
          "missing_attribute_type",
          "attribute_type must be set for trigger_conditions",
          "attribute_type is missing in trigger_conditions",
          `condition_index=${index} attribute_id=${formatValue(attributeId)}`
        );
        return;
      }

      const typeKey = String(attributeType);
      const attributeSet = classificationsByCode.get(typeKey);
      record(
        !attributeSet,
        "unknown_attribute_type",
        "attribute_type must exist in classificationrepository",
        `attribute_type '${typeKey}' not found in classificationrepository`,
        `condition_index=${index} attribute_type=${typeKey}`
      );

      if (attributeSet) {
        if (!attributeId) {
          record(
            true,
            "missing_attribute_id",
            "attribute_id must be set for trigger_conditions",
            "attribute_id is missing in trigger_conditions",
            `condition_index=${index} attribute_type=${typeKey}`
          );
        } else {
          const attributeKey = String(attributeId);
          record(
            !attributeSet.has(attributeKey),
            "unknown_attribute_id",
            "attribute_id must exist for the attribute_type",
            `attribute_id '${attributeKey}' not found under attribute_type '${typeKey}'`,
            `condition_index=${index} attribute_type=${typeKey} attribute_id=${attributeKey}`
          );
        }
      }
    });
  }

  requiredFields.forEach((field) => {
    const value = control[field];
    const missing = value === null || value === undefined || (typeof value === "string" && !value.trim());
    record(
      missing,
      "missing_required_field",
      `required field '${field}' must be set`,
      `required field '${field}' is empty`,
      `field=${field} value=${formatValue(value)}`
    );
  });

  expectedJsonObjects.forEach((field) => {
    const value = control[field];
    if (value === null || value === undefined) {
      return;
    }
    const isArray = Array.isArray(value);
    const invalid = typeof value !== "object" || (isArray && !expectedJsonArrays.has(field));
    record(
      invalid,
      "invalid_json_shape",
      `field '${field}' must be a JSON object`,
      `field '${field}' is not a JSON object`,
      `field=${field} value=${compact(formatValue(value))}`
    );
  });

  const tenantValue = control.tenant;
  if (tenantValue && tenantLookup.size > 0) {
    const missingTenant = !tenantLookup.has(String(tenantValue));
    record(
      missingTenant,
      "unknown_tenant",
      "tenant must exist in quilr_auth.tenant",
      `tenant '${tenantValue}' not found in quilr_auth.tenant`,
      `tenant=${formatValue(tenantValue)}`
    );
  }

  const subscriberValue = control.subscriber;
  if (subscriberValue && subscriberLookup.size > 0) {
    const missingSubscriber = !subscriberLookup.has(String(subscriberValue));
    record(
      missingSubscriber,
      "unknown_subscriber",
      "subscriber must exist in quilr_auth.tenant",
      `subscriber '${subscriberValue}' not found in quilr_auth.tenant`,
      `subscriber=${formatValue(subscriberValue)}`
    );
  }

  return { issues, stats: { total, failed }, checks };
}

export function checkExecutionControls(
  controls: ControlRow[],
  tenants: TenantRow[],
  rules: MonitorRules,
  templates: TemplateRow[] = [],
  classifications: ClassificationRow[] = []
): Issue[] {
  const issues: Issue[] = [];
  const templateIndex = buildTemplateIndex(templates);
  const classificationIndex = buildClassificationIndex(classifications);
  controls.forEach((control) => {
    const result = checkControl(
      control,
      tenants,
      rules,
      templates,
      templateIndex,
      classifications,
      classificationIndex
    );
    issues.push(...result.issues);
  });
  return issues;
}
