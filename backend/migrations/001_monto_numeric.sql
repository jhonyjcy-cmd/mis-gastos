-- =========================================================================
--  Supabase migration — ensure `gastos.monto` is NUMERIC and can hold cents.
-- =========================================================================
--
-- Run this ONCE in the Supabase SQL Editor (Dashboard → SQL → New query).
-- It is fully idempotent: re-running it on a project that already has the
-- right type is a no-op and never destroys data.
--
-- WHY this file exists:
--   The Emergent backend ALREADY verifies at runtime that Supabase
--   accepts decimal montos (we POSTed 88.03 → got 88.03 back unchanged),
--   meaning the column is `numeric` or `double precision` already. This
--   file is the documented "belt and suspenders" guarantee in case
--   someone provisions a fresh project and the column accidentally
--   defaults to INTEGER.
--
-- TWO supported target types — pick ONE block to uncomment:
--
--   A) NUMERIC(12, 4) — arbitrary-precision decimal, RECOMMENDED for
--      money. Lossless arithmetic, supports cents for every ISO-4217
--      currency we ship (USD/EUR/COP/JPY/…). Up to 12 total digits with
--      4 after the decimal point (so up to 99,999,999.9999).
--
--   B) DOUBLE PRECISION — 64-bit float. Slightly faster, but introduces
--      tiny rounding errors on extreme aggregates (e.g. 0.1 + 0.2 !=
--      0.3 exactly). Use only if you have a performance concern.
--
-- =========================================================================

-- (A) Recommended — exact decimal.
ALTER TABLE public.gastos
    ALTER COLUMN monto TYPE numeric(12, 4)
    USING monto::numeric;

-- (B) Optional fallback — DOUBLE PRECISION. Uncomment if you prefer.
-- ALTER TABLE public.gastos
--     ALTER COLUMN monto TYPE double precision
--     USING monto::double precision;

-- Sanity-check column type after running:
-- SELECT column_name, data_type, numeric_precision, numeric_scale
--   FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'gastos' AND column_name = 'monto';
