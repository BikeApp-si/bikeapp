-- 0.7 · A1, the books (docs/plan.md §9c): a general ledger whose rules never bend. Accounts, months that are open or
-- closed, a number series per kind of document and financial year, and journals with their lines in paise. A posted
-- journal is never changed or removed: it is reversed by another. The kernel is the only writer
-- (server/kernel/books/); these tables and their triggers keep the same rules for anything else.

-- Who may read and post the books besides admins: an accountant (posts, closes a month) or a viewer (reads).
ALTER TABLE "people" ADD COLUMN "books_role" text;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_books_role" CHECK ("books_role" IN ('accountant', 'viewer'));--> statement-breakpoint

CREATE TABLE "book_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL CHECK ("kind" IN ('asset', 'liability', 'equity', 'income', 'expense')),
	"grp" text NOT NULL,
	"tax_role" text,
	"active" boolean NOT NULL DEFAULT true,
	"created_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX "book_accounts_code" ON "book_accounts" ("workspace_id", "code");--> statement-breakpoint
CREATE UNIQUE INDEX "book_accounts_role" ON "book_accounts" ("workspace_id", "tax_role") WHERE "tax_role" IS NOT NULL;--> statement-breakpoint

CREATE TABLE "book_periods" (
	"workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
	"month" date NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid REFERENCES "people"("id"),
	PRIMARY KEY ("workspace_id", "month")
);--> statement-breakpoint

CREATE TABLE "book_series" (
	"workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
	"kind" text NOT NULL,
	"year" integer NOT NULL,
	"prefix" text NOT NULL CHECK (length("prefix") <= 8),
	"next" integer NOT NULL DEFAULT 1,
	PRIMARY KEY ("workspace_id", "kind", "year")
);--> statement-breakpoint

CREATE TABLE "book_journals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
	"kind" text NOT NULL DEFAULT 'journal',
	"number" text,
	"date" date NOT NULL,
	"memo" text NOT NULL DEFAULT '',
	"status" text NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'posted')),
	"source_id" uuid,
	"reverses" uuid REFERENCES "book_journals"("id"),
	"reversed_by" uuid REFERENCES "book_journals"("id"),
	"created_by" uuid REFERENCES "people"("id"),
	"created_at" timestamp with time zone NOT NULL DEFAULT now(),
	"posted_by" uuid REFERENCES "people"("id"),
	"posted_at" timestamp with time zone,
	CHECK (("status" = 'posted') = ("number" IS NOT NULL))
);--> statement-breakpoint
CREATE UNIQUE INDEX "book_journals_number" ON "book_journals" ("workspace_id", "number") WHERE "number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "book_journals_reverses" ON "book_journals" ("reverses") WHERE "reverses" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "book_journals_date" ON "book_journals" ("workspace_id", "date");--> statement-breakpoint

CREATE TABLE "book_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
	"journal_id" uuid NOT NULL REFERENCES "book_journals"("id"),
	"seq" integer NOT NULL,
	"account_id" uuid NOT NULL REFERENCES "book_accounts"("id"),
	"debit" bigint NOT NULL DEFAULT 0 CHECK ("debit" >= 0),
	"credit" bigint NOT NULL DEFAULT 0 CHECK ("credit" >= 0),
	"memo" text NOT NULL DEFAULT '',
	CHECK (("debit" = 0) <> ("credit" = 0))
);--> statement-breakpoint
CREATE INDEX "book_lines_journal" ON "book_lines" ("journal_id");--> statement-breakpoint
CREATE INDEX "book_lines_account" ON "book_lines" ("workspace_id", "account_id");--> statement-breakpoint

-- Row-level security, grants and a no-truncate trigger on each new table.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['book_accounts', 'book_periods', 'book_series', 'book_journals', 'book_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY workspace_rows ON %I USING (workspace_id = app_workspace_id()) WITH CHECK (workspace_id = app_workspace_id())', t);
    BEGIN
      EXECUTE format('REVOKE ALL ON %I FROM PUBLIC', t);
    EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host refuses changes to PUBLIC)';
    END;
    -- safe to roll back: TRUNCATE is named in a trigger that refuses it; nothing is removed.
    EXECUTE format('CREATE TRIGGER bike_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse()', t);
  END LOOP;
  BEGIN
    GRANT SELECT, INSERT, UPDATE ON book_accounts, book_periods, book_series, book_journals TO bike_app;
    GRANT SELECT, INSERT, DELETE ON book_lines TO bike_app;
    GRANT DELETE ON book_journals TO bike_app;
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host sets the app role''s rights; the triggers below refuse what these grants leave out)';
  END;
END $$;--> statement-breakpoint

-- An account keeps its code and kind once made; a series only moves its next number on.
CREATE TRIGGER bike_only_columns BEFORE UPDATE ON book_accounts FOR EACH ROW EXECUTE FUNCTION bike_only_columns('name', 'grp', 'active', 'tax_role');--> statement-breakpoint
CREATE TRIGGER bike_only_columns BEFORE UPDATE ON book_series FOR EACH ROW EXECUTE FUNCTION bike_only_columns('next');--> statement-breakpoint
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_accounts FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_periods FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_series FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint

-- A posted journal and its lines never change, except that it is marked reversed once.
CREATE FUNCTION bike_posted_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION 'permission denied for table book_journals: a posted journal is never removed' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'posted' AND (
    (to_jsonb(NEW) - 'reversed_by') IS DISTINCT FROM (to_jsonb(OLD) - 'reversed_by')
    OR OLD.reversed_by IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'permission denied for table book_journals: a posted journal never changes' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER bike_posted BEFORE UPDATE OR DELETE ON book_journals FOR EACH ROW EXECUTE FUNCTION bike_posted_journal();--> statement-breakpoint

CREATE FUNCTION bike_posted_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  SELECT status INTO s FROM book_journals WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_id ELSE NEW.journal_id END;
  IF s = 'posted' THEN
    RAISE EXCEPTION 'permission denied for table book_lines: a posted journal''s lines never change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;--> statement-breakpoint
CREATE TRIGGER bike_posted BEFORE INSERT OR DELETE ON book_lines FOR EACH ROW EXECUTE FUNCTION bike_posted_lines();--> statement-breakpoint
CREATE TRIGGER bike_no_update BEFORE UPDATE ON book_lines FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();
