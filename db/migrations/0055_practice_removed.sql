-- A practice copy is removed 30 days after it's made, or sooner by its admin (0.7, S5b). Nothing in it is erased: its
-- address is freed and it leaves the worker's list, so no one reaches it and nothing runs in it.
ALTER TABLE "workspaces" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
CREATE OR REPLACE FUNCTION all_workspaces()
  RETURNS TABLE (id uuid, time_zone text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT w.id, w.time_zone FROM workspaces w WHERE w.removed_at IS NULL ORDER BY w.created_at
  $$;
--> statement-breakpoint
-- A company's own practice copies, for its Settings: their address, name and when each was made, nothing else.
CREATE FUNCTION practice_copies()
  RETURNS TABLE (subdomain text, name text, practice_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT w.subdomain, w.name, w.practice_at FROM workspaces w
    WHERE w.practice_of = app_workspace_id() AND w.removed_at IS NULL ORDER BY w.practice_at
  $$;
--> statement-breakpoint
DO $$ BEGIN REVOKE ALL ON FUNCTION practice_copies() FROM PUBLIC; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host refuses changes to PUBLIC; new tables give PUBLIC nothing)'; END $$;
--> statement-breakpoint
DO $$ BEGIN GRANT EXECUTE ON FUNCTION practice_copies() TO bike_app; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host sets the app role''s rights; 0023_locks.sql refuses what these grants left out)'; END $$;
