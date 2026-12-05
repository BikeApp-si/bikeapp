-- 0.7 · A2: the company's details for its books: its GSTIN and state, the TAN it deducts TDS under, and the prefix
-- each kind of document numbers from. One row per company, made the first time an admin sets one.
CREATE TABLE "book_settings" (
  "workspace_id" uuid PRIMARY KEY NOT NULL REFERENCES "workspaces"("id"),
  "gstin" text NOT NULL DEFAULT '',
  "state" text NOT NULL DEFAULT '',
  "tan" text NOT NULL DEFAULT '',
  "prefixes" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint

-- Row-level security, grants and a no-truncate trigger, as the other books tables.
DO $$
BEGIN
  ALTER TABLE book_settings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE book_settings FORCE ROW LEVEL SECURITY;
  CREATE POLICY workspace_rows ON book_settings USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id());
  BEGIN
    REVOKE ALL ON book_settings FROM PUBLIC;
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host refuses changes to PUBLIC)';
  END;
  BEGIN
    GRANT SELECT, INSERT, UPDATE ON book_settings TO bike_app;
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host sets the app role''s rights; the triggers below refuse what these grants leave out)';
  END;
END $$;--> statement-breakpoint
-- safe to roll back: TRUNCATE is named in a trigger that refuses it; nothing is removed.
CREATE TRIGGER bike_no_truncate BEFORE TRUNCATE ON book_settings FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_settings FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();
