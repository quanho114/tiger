-- ==============================================================================
-- TIGER 345 - SECURITY HARDENING: ADMIN RBAC, TURN LEASES, STORAGE & BOUNDARIES
-- ==============================================================================
-- Remediates:
-- [H1] Adds role hierarchy ('owner' | 'manager' | 'staff') to public.admin_profiles
--      (existing admin accounts are promoted to 'owner'; new accounts default to 'staff').
-- [H5] Creates short-lived row-level public.concierge_turn_leases table so Concierge
--      turn serialization never holds a PostgreSQL pool connection across LLM HTTP I/O.
-- [M1] Revokes direct authenticated PostgREST writes on customer_profiles,
--      customer_addresses, and customer_favorites (enforcing customer-api RPCs) and
--      adds defensive column length constraints.
-- [M2] Removes anonymous directory listing and direct client upload policies on
--      storage.objects for the restaurant-media bucket (public object reads remain
--      served by the public bucket flag; uploads go exclusively through admin-api).
-- [M8] Pins SET search_path = public, pg_temp on every SECURITY DEFINER function
--      in the public schema.
-- [L2] Revokes residual privileges on audit_logs from PUBLIC/anon/authenticated and
--      on customer tables from PUBLIC/anon.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. [H1] Admin RBAC role hierarchy on public.admin_profiles
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'admin_profiles'
          AND column_name = 'role'
    ) THEN
        -- Existing admin rows inherit 'owner' so current operators are never locked out;
        -- new rows without an explicit role default to least-privilege 'staff'.
        ALTER TABLE public.admin_profiles
            ADD COLUMN role text NOT NULL DEFAULT 'owner';
        ALTER TABLE public.admin_profiles
            ALTER COLUMN role SET DEFAULT 'staff';
    END IF;
END;
$$;

ALTER TABLE public.admin_profiles
    DROP CONSTRAINT IF EXISTS chk_admin_profiles_role,
    ADD CONSTRAINT chk_admin_profiles_role CHECK (role IN ('owner', 'manager', 'staff'));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.admin_profiles FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. [H5] Short-lived Concierge turn lease table (no DB connection held during LLM I/O)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.concierge_turn_leases (
    session_key text PRIMARY KEY,
    lease_owner text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_concierge_turn_leases_expires_at
    ON public.concierge_turn_leases (expires_at);

ALTER TABLE public.concierge_turn_leases ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.concierge_turn_leases FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_turn_leases TO service_role, postgres;

-- ------------------------------------------------------------------------------
-- 3. [M1] & [L2] Lock down direct PostgREST writes on customer tables & audit_logs
-- ------------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.audit_logs TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE
    public.customer_profiles,
    public.customer_addresses,
    public.customer_favorites
FROM PUBLIC, anon;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
    public.customer_profiles,
    public.customer_addresses,
    public.customer_favorites
FROM authenticated;

DROP POLICY IF EXISTS "customer_profiles_self_update" ON public.customer_profiles;
DROP POLICY IF EXISTS "customer_addresses_self_insert" ON public.customer_addresses;
DROP POLICY IF EXISTS "customer_addresses_self_update" ON public.customer_addresses;
DROP POLICY IF EXISTS "customer_addresses_self_delete" ON public.customer_addresses;
DROP POLICY IF EXISTS "customer_favorites_self_insert" ON public.customer_favorites;
DROP POLICY IF EXISTS "customer_favorites_self_delete" ON public.customer_favorites;

-- Defensive column length bounds on customer PII tables
ALTER TABLE public.customer_profiles
    DROP CONSTRAINT IF EXISTS chk_customer_profiles_display_name_len,
    ADD CONSTRAINT chk_customer_profiles_display_name_len
        CHECK (display_name IS NULL OR char_length(display_name) <= 120),
    DROP CONSTRAINT IF EXISTS chk_customer_profiles_phone_len,
    ADD CONSTRAINT chk_customer_profiles_phone_len
        CHECK (phone IS NULL OR char_length(phone) <= 32);

ALTER TABLE public.customer_addresses
    DROP CONSTRAINT IF EXISTS chk_customer_addresses_field_lengths,
    ADD CONSTRAINT chk_customer_addresses_field_lengths CHECK (
        char_length(label) <= 80
        AND char_length(recipient_name) <= 120
        AND char_length(phone) <= 32
        AND char_length(address_line) <= 300
        AND (ward IS NULL OR char_length(ward) <= 120)
        AND (district IS NULL OR char_length(district) <= 120)
        AND (province IS NULL OR char_length(province) <= 120)
        AND (delivery_note IS NULL OR char_length(delivery_note) <= 500)
    );

-- ------------------------------------------------------------------------------
-- 4. [M2] Remove redundant public listing & direct client upload storage policies
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('storage.objects') IS NOT NULL THEN
        DROP POLICY IF EXISTS "restaurant_media_public_read" ON storage.objects;
        DROP POLICY IF EXISTS "restaurant_media_admin_insert" ON storage.objects;
        DROP POLICY IF EXISTS "restaurant_media_admin_update" ON storage.objects;
        DROP POLICY IF EXISTS "restaurant_media_admin_delete" ON storage.objects;
    END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. [M8] Pin SET search_path = public, pg_temp on every SECURITY DEFINER function
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    fn record;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.prokind = 'f'
          AND p.prosecdef = true
    LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn.sig);
    END LOOP;
END;
$$;
