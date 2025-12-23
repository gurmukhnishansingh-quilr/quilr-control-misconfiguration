from __future__ import annotations

from typing import Any


def _index_by_id(rows: list[dict[str, Any]]) -> dict[Any, dict[str, Any]]:
    return {row.get("id"): row for row in rows if row.get("id") is not None}


def diff_execution_controls(previous: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    prev_rows = previous.get("quilr", {}).get("execution_controls", [])
    curr_rows = current.get("quilr", {}).get("execution_controls", [])

    prev_map = _index_by_id(prev_rows)
    curr_map = _index_by_id(curr_rows)

    added = [row for key, row in curr_map.items() if key not in prev_map]
    removed = [row for key, row in prev_map.items() if key not in curr_map]

    changed = []
    for key, curr_row in curr_map.items():
        prev_row = prev_map.get(key)
        if not prev_row:
            continue
        fields = [
            field for field in curr_row.keys()
            if curr_row.get(field) != prev_row.get(field)
        ]
        if fields:
            changed.append({
                "id": key,
                "slug": curr_row.get("slug"),
                "version": curr_row.get("version"),
                "changed_fields": fields,
            })

    return {
        "added": added,
        "removed": removed,
        "changed": changed,
        "counts": {
            "added": len(added),
            "removed": len(removed),
            "changed": len(changed),
        },
    }
