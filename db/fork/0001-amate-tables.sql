DO $$
BEGIN
  IF to_regclass('public.ai_role_spend') IS NULL THEN
    CREATE TABLE public.ai_role_spend (
      id bigint NOT NULL,
      role_key text NOT NULL,
      at bigint NOT NULL,
      usd double precision NOT NULL,
      tenant_id uuid DEFAULT public.qm_bound_tenant() NOT NULL
    );
    CREATE SEQUENCE public.ai_role_spend_id_seq START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;
    ALTER SEQUENCE public.ai_role_spend_id_seq OWNED BY public.ai_role_spend.id;
    ALTER TABLE ONLY public.ai_role_spend ALTER COLUMN id SET DEFAULT nextval('public.ai_role_spend_id_seq'::regclass);
    ALTER TABLE ONLY public.ai_role_spend ADD CONSTRAINT ai_role_spend_pkey PRIMARY KEY (tenant_id, id);
    ALTER TABLE ONLY public.ai_role_spend ADD CONSTRAINT ai_role_spend_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
    ALTER TABLE public.ai_role_spend ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON public.ai_role_spend USING ((tenant_id = public.qm_bound_tenant())) WITH CHECK ((tenant_id = public.qm_bound_tenant()));
  END IF;
  IF to_regclass('public.project_recorder_state') IS NULL THEN
    CREATE TABLE public.project_recorder_state (
      id text NOT NULL,
      "json" jsonb NOT NULL,
      tenant_id uuid DEFAULT public.qm_bound_tenant() NOT NULL
    );
    ALTER TABLE ONLY public.project_recorder_state ADD CONSTRAINT project_recorder_state_pkey PRIMARY KEY (tenant_id, id);
    ALTER TABLE ONLY public.project_recorder_state ADD CONSTRAINT project_recorder_state_tenant FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
    ALTER TABLE public.project_recorder_state ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation ON public.project_recorder_state USING ((tenant_id = public.qm_bound_tenant())) WITH CHECK ((tenant_id = public.qm_bound_tenant()));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ai_role_spend_by_key_at ON public.ai_role_spend USING btree (role_key, at);
CREATE INDEX IF NOT EXISTS audit_log_by_principal_at ON public.audit_log USING btree (principal_id, at DESC);

CREATE OR REPLACE FUNCTION public.claim_project_recorder_state() RETURNS TABLE(tenant_id uuid, id text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $fn$ SELECT tenant_id, id FROM project_recorder_state WHERE true AND tenant_id IN (SELECT qm_serving_tenants()) ORDER BY tenant_id, id $fn$;

CREATE OR REPLACE FUNCTION public.claim_project_recorder_state_tenants() RETURNS TABLE(tenant_id uuid, id text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $fn$ SELECT DISTINCT tenant_id, 'project_recorder_state'::text FROM project_recorder_state WHERE true AND tenant_id IN (SELECT qm_serving_tenants()) $fn$;

CREATE OR REPLACE FUNCTION public.safe_json(t text) RETURNS json
    LANGUAGE plpgsql IMMUTABLE PARALLEL UNSAFE
    AS $fn$ BEGIN RETURN t::json; EXCEPTION WHEN others THEN RETURN NULL; END $fn$;
