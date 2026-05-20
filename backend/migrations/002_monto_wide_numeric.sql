-- =========================================================================
--  Migration 002 — widen `gastos.monto` to NUMERIC(20, 2).
-- =========================================================================
--
-- WHY:
--   Migration 001 set the column to `numeric(12, 4)`, which caps the
--   integer part at 99,999,999 (~100 million). Colombian-peso users
--   routinely deal with figures in the billions (e.g. annual housing
--   budgets, business expenses), so 2,000,000,000 silently overflowed
--   or got rejected by Postgres.
--
--   NUMERIC(20, 2) supports values up to 999,999,999,999,999,999.99
--   (~1 quintillion) with 2 cents of precision — comfortably above any
--   realistic personal-finance figure in any currency we ship, while
--   still safely below JavaScript's Number.MAX_SAFE_INTEGER (2**53 ≈
--   9.007e15) so the frontend never loses precision either.
--
-- HOW TO APPLY:
--   Run this ONCE in the Supabase SQL Editor.
--   Idempotent: re-running it on an already-wide column is a no-op.
-- =========================================================================

ALTER TABLE public.gastos
    ALTER COLUMN monto TYPE numeric(20, 2)
    USING monto::numeric(20, 2);

-- Sanity-check column type after running:
-- SELECT column_name, data_type, numeric_precision, numeric_scale
--   FROM information_schema.columns
--  WHERE table_schema = 'public'
--    AND table_name  = 'gastos'
--    AND column_name = 'monto';
-- Expected:  monto | numeric | 20 | 2
