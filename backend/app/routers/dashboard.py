"""
Dashboard router — aggregated metrics over inference_logs.
All analytics queries use raw SQL for readability and PostgreSQL-specific functions.
"""
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..schemas import (
    DashboardStats,
    LatencyPoint,
    ProviderBreakdown,
    ModelBreakdown,
    ThroughputPoint,
    InferenceLogOut,
    ProviderInfo,
)
from ..config import PROVIDER_MODELS, DEFAULT_MODELS, settings

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def _since(days: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days)


@router.get("/stats", response_model=DashboardStats)
async def get_stats(days: int = Query(7, ge=1, le=90), db: AsyncSession = Depends(get_db)):
    since = _since(days)

    row = (await db.execute(
        text("""
            SELECT
                COUNT(*)                                                          AS total,
                COUNT(*) FILTER (WHERE status = 'success')                       AS ok,
                ROUND(AVG(latency_ms)::numeric, 1)                               AS avg_lat,
                ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)::numeric, 1)
                                                                                  AS p95_lat,
                COALESCE(SUM(total_tokens), 0)                                   AS tokens
            FROM inference_logs
            WHERE created_at >= :since
        """),
        {"since": since},
    )).one()

    total = row.total or 0
    ok = row.ok or 0
    errors = total - ok

    active = (await db.execute(
        text("SELECT COUNT(*) FROM conversations WHERE status = 'active'")
    )).scalar() or 0

    return DashboardStats(
        total_requests=total,
        successful_requests=ok,
        error_requests=errors,
        error_rate=round(errors / total, 4) if total else 0.0,
        avg_latency_ms=float(row.avg_lat or 0),
        p95_latency_ms=float(row.p95_lat or 0),
        total_tokens=int(row.tokens),
        active_conversations=active,
    )


@router.get("/latency", response_model=list[LatencyPoint])
async def get_latency_series(days: int = Query(7, ge=1, le=90), db: AsyncSession = Depends(get_db)):
    bucket = "hour" if days <= 1 else "day"
    interval = "1 hour" if days <= 1 else "1 day"

    # generate_series fills the full range so empty buckets appear as 0
    rows = (await db.execute(
        text(f"""
            SELECT
                gs.ts,
                ROUND(AVG(il.latency_ms)::numeric, 1) AS avg_ms,
                ROUND(
                    PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY il.latency_ms)::numeric,
                    1
                ) AS p95_ms,
                ROUND(
                    PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY il.latency_ms)::numeric,
                    1
                ) AS p99_ms,
                COUNT(il.id) AS cnt
            FROM generate_series(
                date_trunc('{bucket}', NOW() AT TIME ZONE 'UTC') - INTERVAL '{days} days',
                date_trunc('{bucket}', NOW() AT TIME ZONE 'UTC'),
                INTERVAL '{interval}'
            ) AS gs(ts)
            LEFT JOIN inference_logs il
                ON date_trunc('{bucket}', il.created_at AT TIME ZONE 'UTC') = gs.ts
                AND il.status = 'success'
            GROUP BY gs.ts
            ORDER BY gs.ts
        """),
    )).fetchall()

    return [
        LatencyPoint(
            ts=r.ts.isoformat(),
            avg_ms=float(r.avg_ms or 0),
            p95_ms=float(r.p95_ms or 0),
            p99_ms=float(r.p99_ms or 0),
            count=r.cnt,
        )
        for r in rows
    ]


@router.get("/throughput", response_model=list[ThroughputPoint])
async def get_throughput_series(days: int = Query(7, ge=1, le=90), db: AsyncSession = Depends(get_db)):
    bucket = "hour" if days <= 1 else "day"
    interval = "1 hour" if days <= 1 else "1 day"

    rows = (await db.execute(
        text(f"""
            SELECT
                gs.ts,
                COUNT(il.id)                                                        AS requests,
                COALESCE(SUM(il.total_tokens), 0)                                  AS tokens,
                COUNT(il.id) FILTER (WHERE il.status != 'success')                 AS errors
            FROM generate_series(
                date_trunc('{bucket}', NOW() AT TIME ZONE 'UTC') - INTERVAL '{days} days',
                date_trunc('{bucket}', NOW() AT TIME ZONE 'UTC'),
                INTERVAL '{interval}'
            ) AS gs(ts)
            LEFT JOIN inference_logs il
                ON date_trunc('{bucket}', il.created_at AT TIME ZONE 'UTC') = gs.ts
            GROUP BY gs.ts
            ORDER BY gs.ts
        """),
    )).fetchall()

    return [ThroughputPoint(ts=r.ts.isoformat(), requests=r.requests, tokens=int(r.tokens), errors=r.errors) for r in rows]


@router.get("/providers", response_model=list[ProviderBreakdown])
async def get_provider_breakdown(days: int = Query(7, ge=1, le=90), db: AsyncSession = Depends(get_db)):
    since = _since(days)

    rows = (await db.execute(
        text("""
            SELECT
                provider,
                COUNT(*)                                                             AS requests,
                COALESCE(SUM(total_tokens), 0)                                      AS tokens,
                ROUND(AVG(latency_ms)::numeric, 1)                                  AS avg_latency_ms,
                ROUND(
                    COUNT(*) FILTER (WHERE status != 'success')::numeric
                    / NULLIF(COUNT(*), 0), 4
                )                                                                    AS error_rate
            FROM inference_logs
            WHERE created_at >= :since
            GROUP BY provider
            ORDER BY requests DESC
        """),
        {"since": since},
    )).fetchall()

    return [
        ProviderBreakdown(
            provider=r.provider,
            requests=r.requests,
            tokens=int(r.tokens),
            avg_latency_ms=float(r.avg_latency_ms or 0),
            error_rate=float(r.error_rate or 0),
        )
        for r in rows
    ]


@router.get("/models", response_model=list[ModelBreakdown])
async def get_model_breakdown(days: int = Query(7, ge=1, le=90), db: AsyncSession = Depends(get_db)):
    since = _since(days)

    rows = (await db.execute(
        text("""
            SELECT
                model,
                provider,
                COUNT(*)                                                             AS requests,
                COALESCE(SUM(total_tokens), 0)                                      AS tokens,
                ROUND(AVG(latency_ms)::numeric, 1)                                  AS avg_latency_ms,
                ROUND(
                    COUNT(*) FILTER (WHERE status != 'success')::numeric
                    / NULLIF(COUNT(*), 0), 4
                )                                                                    AS error_rate
            FROM inference_logs
            WHERE created_at >= :since
            GROUP BY model, provider
            ORDER BY requests DESC
        """),
        {"since": since},
    )).fetchall()

    return [
        ModelBreakdown(
            model=r.model,
            provider=r.provider,
            requests=r.requests,
            tokens=int(r.tokens),
            avg_latency_ms=float(r.avg_latency_ms or 0),
            error_rate=float(r.error_rate or 0),
        )
        for r in rows
    ]


@router.get("/logs", response_model=list[InferenceLogOut])
async def get_recent_logs(
    limit: int = Query(50, ge=1, le=200),
    provider: Optional[str] = None,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    filters = "WHERE 1=1"
    params: dict = {"limit": limit}
    if provider:
        filters += " AND provider = :provider"
        params["provider"] = provider
    if status:
        filters += " AND status = :status"
        params["status"] = status

    rows = (await db.execute(
        text(f"""
            SELECT * FROM inference_logs
            {filters}
            ORDER BY created_at DESC
            LIMIT :limit
        """),
        params,
    )).mappings().fetchall()

    return [InferenceLogOut(**dict(r)) for r in rows]


@router.get("/providers/available", response_model=list[ProviderInfo])
async def list_available_providers():
    key_map = {
        "anthropic": settings.anthropic_api_key,
        "openai": settings.openai_api_key,
        "gemini": settings.gemini_api_key,
    }
    return [
        ProviderInfo(
            provider=p,
            models=PROVIDER_MODELS[p],
            default_model=DEFAULT_MODELS[p],
            available=bool(key_map.get(p)),
        )
        for p in PROVIDER_MODELS
    ]
