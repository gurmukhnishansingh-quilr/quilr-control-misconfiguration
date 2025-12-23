from __future__ import annotations

from .db import fetch_all


def describe_table(conn, schema: str, table: str) -> dict:
    columns = fetch_all(
        conn,
        """
        select column_name, data_type, udt_name, is_nullable, column_default
        from information_schema.columns
        where table_schema = %s and table_name = %s
        order by ordinal_position
        """,
        (schema, table),
    )
    constraints = fetch_all(
        conn,
        """
        select tc.constraint_type, tc.constraint_name, kcu.column_name,
               ccu.table_schema as foreign_table_schema,
               ccu.table_name as foreign_table_name,
               ccu.column_name as foreign_column_name
        from information_schema.table_constraints tc
        left join information_schema.key_column_usage kcu
          on tc.constraint_name = kcu.constraint_name
         and tc.table_schema = kcu.table_schema
        left join information_schema.constraint_column_usage ccu
          on ccu.constraint_name = tc.constraint_name
         and ccu.table_schema = tc.table_schema
        where tc.table_schema = %s and tc.table_name = %s
        order by tc.constraint_type, tc.constraint_name, kcu.ordinal_position
        """,
        (schema, table),
    )
    indexes = fetch_all(
        conn,
        """
        select indexname, indexdef
        from pg_indexes
        where schemaname = %s and tablename = %s
        order by indexname
        """,
        (schema, table),
    )
    return {
        "columns": columns,
        "constraints": constraints,
        "indexes": indexes,
    }


def format_schema_report(name: str, schema: str, table: str, details: dict) -> str:
    lines = [f"== {name}: {schema}.{table} ==", "Columns:"]
    for col in details["columns"]:
        dtype = col["data_type"] if col["data_type"] != "USER-DEFINED" else col["udt_name"]
        default = col["column_default"] or ""
        lines.append(
            f"  - {col['column_name']} | {dtype} | nullable={col['is_nullable']} | default={default}"
        )
    lines.append("Constraints:")
    if details["constraints"]:
        for con in details["constraints"]:
            if con["constraint_type"] == "FOREIGN KEY" and con["foreign_table_name"]:
                lines.append(
                    "  - {ctype} {cname}: {col} -> {fs}.{ft}({fc})".format(
                        ctype=con["constraint_type"],
                        cname=con["constraint_name"],
                        col=con["column_name"],
                        fs=con["foreign_table_schema"],
                        ft=con["foreign_table_name"],
                        fc=con["foreign_column_name"],
                    )
                )
            elif con["column_name"]:
                lines.append(
                    f"  - {con['constraint_type']} {con['constraint_name']}: {con['column_name']}"
                )
            else:
                lines.append(f"  - {con['constraint_type']} {con['constraint_name']}")
    else:
        lines.append("  - (none)")
    lines.append("Indexes:")
    if details["indexes"]:
        for idx in details["indexes"]:
            lines.append(f"  - {idx['indexname']}: {idx['indexdef']}")
    else:
        lines.append("  - (none)")
    return "\n".join(lines)
