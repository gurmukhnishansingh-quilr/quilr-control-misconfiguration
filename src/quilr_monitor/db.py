from __future__ import annotations

import psycopg
from psycopg.rows import dict_row

from .config import Config


def connect(dbname: str, config: Config) -> psycopg.Connection:
    return psycopg.connect(
        host=config.host,
        port=config.port,
        user=config.user,
        password=config.password,
        dbname=dbname,
        sslmode=config.sslmode,
        options="-c default_transaction_read_only=on",
        row_factory=dict_row,
    )


def fetch_all(conn: psycopg.Connection, query: str, params: tuple | None = None):
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchall()
