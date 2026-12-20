-- ==============================================================================
-- TIGER 345 - SECURITY LOCKDOWN: RPC EXECUTION, DATA BOUNDARIES & URI GUARDS
-- ==============================================================================
-- Remediates:
-- 1. Revokes direct PUBLIC/anon/authenticated EXECUTE on internal SECURITY DEFINER
--    RPCs and trigger functions exposed via PostgREST (/rest/v1/rpc/*).
-- 2. Sets schema default privileges so future migrations fail closed by default.
-- 3. Unifies settle_table_visit with settle_table_visit_payment deterministic
--    lock hierarchy (table_visits -> orders ORDER BY id ASC FOR UPDATE).
-- 4. Eliminates admin-UUID enumeration oracle in public.is_admin(uuid) while
--    preserving storage.objects RLS for active authenticated admins.
-- 5. Revokes client privileges on server-only tables (concierge_llm_config,
--    table_qr_tokens, table_visits, order_payment_events, idempotency_requests,
--    concierge_events) and restricts staff columns on concierge_feedback,
--    concierge_conversations, and concierge_proposals.
-- 6. Restricts direct authenticated column UPDATE on customer_profiles, enforces
--    active-account checks on customer_addresses/customer_favorites writes, caps
--    saved addresses per user, and enforces safe URL schemes at the DB level.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Fail-closed default privileges for future objects in public schema
-- ------------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. Unify settle_table_visit with deterministic lock hierarchy
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.settle_table_visit(
    p_visit_id uuid,
    p_expected_visit_version int,
    p_expected_orders jsonb,
    p_method text,
    p_actor_admin_id uuid,
    p_idempotency_key_hash text DEFAULT NULL,
    p_actor_scope text DEFAULT NULL,
    p_request_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN public.settle_table_visit_payment(
        p_visit_id,
        p_expected_visit_version,
        p_expected_orders,
        p_method,
        p_actor_admin_id,
        p_idempotency_key_hash,
        p_actor_scope,
        p_request_hash
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Harden public.is_admin(uuid) against cross-user admin enumeration
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(auth.role(), '') IN ('anon', 'authenticated')
       OR (auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid()) THEN
        IF auth.uid() IS NULL OR p_user_id IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN
            RETURN false;
        END IF;
    END IF;

    IF p_user_id IS NULL THEN
        RETURN false;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.admin_profiles
        WHERE user_id = p_user_id AND active = true
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Pin search_path on remaining helper/trigger functions and lock down EXECUTE
-- ------------------------------------------------------------------------------
ALTER FUNCTION public.update_updated_at_column() SET search_path = public, pg_temp;
ALTER FUNCTION public.check_dining_table_deactivation() SET search_path = public, pg_temp;

DO $$
DECLARE
    fn record;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS sig, p.proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN pg_language l ON l.oid = p.prolang
        WHERE n.nspname = 'public'
          AND l.lanname IN ('sql', 'plpgsql')
    LOOP
        IF fn.proname = 'is_admin' THEN
            EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role, postgres', fn.sig);
        ELSE
            EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role, postgres', fn.sig);
        END IF;
    END LOOP;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Lock down server-only tables from PostgREST exposure
-- ------------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON TABLE public.concierge_llm_config FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_llm_config TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public.table_qr_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.table_qr_tokens TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public.table_visits FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.table_visits TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public.order_payment_events FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.order_payment_events TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public.idempotency_requests FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.idempotency_requests TO service_role, postgres;

REVOKE ALL PRIVILEGES ON TABLE public.concierge_events FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_events TO service_role, postgres;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
    public.audit_logs,
    public.customer_profiles,
    public.customer_addresses,
    public.customer_favorites
FROM PUBLIC, anon;

-- ------------------------------------------------------------------------------
-- 6. Column-level data boundaries on menu_items & legacy concierge tables
--    (Prevent leaking review_note, admin_notes, reviewed_by, session_token, actor_scope)
-- ------------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON TABLE public.menu_items FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.menu_items TO service_role, postgres;
GRANT SELECT (
    id,
    category_id,
    name,
    slug,
    description,
    price_vnd,
    pricing_mode,
    price_min,
    price_max,
    image_source,
    image_path,
    published,
    available,
    allow_dine_in,
    allow_delivery,
    featured_rank,
    tags,
    serving_size,
    pairing_note,
    delivery_eta,
    spice_level,
    is_signature,
    is_bestseller,
    is_new,
    version,
    created_at,
    updated_at
) ON TABLE public.menu_items TO anon, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.concierge_feedback FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_feedback TO service_role, postgres;
GRANT SELECT (
    id,
    conversation_id,
    proposal_id,
    proposal_version,
    rating,
    feedback_text,
    customer_user_id,
    status,
    created_at,
    updated_at
) ON TABLE public.concierge_feedback TO authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.concierge_conversations FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_conversations TO service_role, postgres;
GRANT SELECT (
    id,
    customer_user_id,
    current_step,
    state_version,
    constraints,
    active_proposal_id,
    pending_action,
    last_interaction_at,
    created_at,
    updated_at
) ON TABLE public.concierge_conversations TO authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.concierge_proposals FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.concierge_proposals TO service_role, postgres;
GRANT SELECT (
    id,
    conversation_id,
    proposal_version,
    title,
    concept,
    items,
    validation,
    total_estimated_vnd,
    budget_max_vnd,
    customer_user_id,
    expires_at,
    created_at
) ON TABLE public.concierge_proposals TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. Customer write-surface hardening & URI scheme guards
-- ------------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.customer_profiles FROM authenticated;
GRANT UPDATE (display_name, phone, avatar_url, marketing_opt_in) ON TABLE public.customer_profiles TO authenticated;

ALTER TABLE public.customer_profiles
    DROP CONSTRAINT IF EXISTS chk_customer_profiles_safe_avatar_url,
    ADD CONSTRAINT chk_customer_profiles_safe_avatar_url CHECK (
        avatar_url IS NULL
        OR (
            char_length(avatar_url) <= 500
            AND (
                avatar_url ~* '^https://[^\s]+$'
                OR avatar_url ~* '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?(/[^\s]*)?$'
            )
        )
    );

ALTER TABLE public.restaurant_settings
    DROP CONSTRAINT IF EXISTS chk_restaurant_settings_safe_urls,
    ADD CONSTRAINT chk_restaurant_settings_safe_urls CHECK (
        (zalo = '' OR zalo ~* '^https://[^\s]+$')
        AND (facebook = '' OR facebook ~* '^https://[^\s]+$')
        AND (maps_url = '' OR maps_url ~* '^https://[^\s]+$')
    );

DROP POLICY IF EXISTS "customer_addresses_self_insert" ON public.customer_addresses;
CREATE POLICY "customer_addresses_self_insert"
    ON public.customer_addresses
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
        AND (
            SELECT count(*) FROM public.customer_addresses ca
            WHERE ca.user_id = auth.uid()
        ) < 20
    );

DROP POLICY IF EXISTS "customer_addresses_self_update" ON public.customer_addresses;
CREATE POLICY "customer_addresses_self_update"
    ON public.customer_addresses
    FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "customer_addresses_self_delete" ON public.customer_addresses;
CREATE POLICY "customer_addresses_self_delete"
    ON public.customer_addresses
    FOR DELETE
    TO authenticated
    USING (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
    );

DROP POLICY IF EXISTS "customer_favorites_self_insert" ON public.customer_favorites;
CREATE POLICY "customer_favorites_self_insert"
    ON public.customer_favorites
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
        AND EXISTS (
            SELECT 1
            FROM public.menu_items m
            JOIN public.categories c ON c.id = m.category_id
            WHERE m.id = customer_favorites.menu_item_id
              AND m.published = true
              AND c.active = true
        )
    );

DROP POLICY IF EXISTS "customer_favorites_self_delete" ON public.customer_favorites;
CREATE POLICY "customer_favorites_self_delete"
    ON public.customer_favorites
    FOR DELETE
    TO authenticated
    USING (
        auth.uid() = user_id
        AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles p
            WHERE p.user_id = auth.uid() AND p.deletion_requested_at IS NOT NULL
        )
    );

DO $$
BEGIN
    IF to_regclass('public._test_isolation_marker') IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public._test_isolation_marker ENABLE ROW LEVEL SECURITY';
        EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public._test_isolation_marker FROM PUBLIC, anon, authenticated';
        EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public._test_isolation_marker TO service_role, postgres';
    END IF;
END;
$$;
