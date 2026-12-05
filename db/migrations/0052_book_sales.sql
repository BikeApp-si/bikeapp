-- 0.7 · A3 (and A4): customers and suppliers, the documents the books keep for them (tax invoices, credit notes,
-- bills, debit notes) with their lines, receipts and payments, and what each payment settles. A posted document
-- never changes: a credit or debit note corrects it. Amounts in paise; a GST rate in hundredths of a per cent.
CREATE TABLE "book_parties" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "kind" text NOT NULL CHECK ("kind" IN ('customer', 'supplier')),
  "name" text NOT NULL,
  "gstin" text NOT NULL DEFAULT '',
  "state" text NOT NULL DEFAULT '',
  "address" text NOT NULL DEFAULT '',
  "email" text NOT NULL DEFAULT '',
  "pan" text NOT NULL DEFAULT '',
  "tds_section" text NOT NULL DEFAULT '',
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE UNIQUE INDEX "book_parties_name" ON "book_parties" ("workspace_id", "kind", lower("name"));--> statement-breakpoint

CREATE TABLE "book_documents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "kind" text NOT NULL CHECK ("kind" IN ('invoice', 'credit_note', 'bill', 'debit_note')),
  "party_id" uuid NOT NULL REFERENCES "book_parties"("id"),
  "number" text,
  "party_ref" text NOT NULL DEFAULT '',
  "date" date NOT NULL,
  "due_date" date,
  "place_of_supply" text NOT NULL DEFAULT '',
  "against_id" uuid REFERENCES "book_documents"("id"),
  "memo" text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'posted')),
  "taxable" bigint NOT NULL DEFAULT 0,
  "cgst" bigint NOT NULL DEFAULT 0,
  "sgst" bigint NOT NULL DEFAULT 0,
  "igst" bigint NOT NULL DEFAULT 0,
  "round_off" bigint NOT NULL DEFAULT 0,
  "total" bigint NOT NULL DEFAULT 0,
  "tds_section" text NOT NULL DEFAULT '',
  "tds" bigint NOT NULL DEFAULT 0,
  "journal_id" uuid REFERENCES "book_journals"("id"),
  "created_by" uuid REFERENCES "people"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "posted_at" timestamp with time zone,
  CONSTRAINT "book_documents_posted" CHECK ("status" = 'draft' OR ("number" IS NOT NULL AND "journal_id" IS NOT NULL))
);--> statement-breakpoint
CREATE UNIQUE INDEX "book_documents_number" ON "book_documents" ("workspace_id", "kind", "number") WHERE "number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "book_documents_party" ON "book_documents" ("workspace_id", "party_id");--> statement-breakpoint

CREATE TABLE "book_document_lines" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "document_id" uuid NOT NULL REFERENCES "book_documents"("id"),
  "seq" integer NOT NULL,
  "description" text NOT NULL DEFAULT '',
  "hsn" text NOT NULL DEFAULT '',
  "quantity" numeric(14, 3) NOT NULL DEFAULT 1,
  "unit" text NOT NULL DEFAULT '',
  "rate" bigint NOT NULL DEFAULT 0,
  "gst_rate" integer NOT NULL DEFAULT 0,
  "account_id" uuid REFERENCES "book_accounts"("id"),
  "taxable" bigint NOT NULL DEFAULT 0,
  "cgst" bigint NOT NULL DEFAULT 0,
  "sgst" bigint NOT NULL DEFAULT 0,
  "igst" bigint NOT NULL DEFAULT 0
);--> statement-breakpoint
CREATE INDEX "book_document_lines_document" ON "book_document_lines" ("document_id");--> statement-breakpoint

CREATE TABLE "book_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "kind" text NOT NULL CHECK ("kind" IN ('receipt', 'payment')),
  "party_id" uuid NOT NULL REFERENCES "book_parties"("id"),
  "number" text NOT NULL,
  "date" date NOT NULL,
  "account_id" uuid NOT NULL REFERENCES "book_accounts"("id"),
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  "tds" bigint NOT NULL DEFAULT 0 CHECK ("tds" >= 0),
  "memo" text NOT NULL DEFAULT '',
  "journal_id" uuid NOT NULL REFERENCES "book_journals"("id"),
  "reversed_by" uuid REFERENCES "book_journals"("id"),
  "created_by" uuid REFERENCES "people"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);--> statement-breakpoint
CREATE INDEX "book_payments_party" ON "book_payments" ("workspace_id", "party_id");--> statement-breakpoint

CREATE TABLE "book_allocations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "payment_id" uuid NOT NULL REFERENCES "book_payments"("id"),
  "document_id" uuid NOT NULL REFERENCES "book_documents"("id"),
  "amount" bigint NOT NULL CHECK ("amount" > 0)
);--> statement-breakpoint
CREATE INDEX "book_allocations_document" ON "book_allocations" ("document_id");--> statement-breakpoint
CREATE INDEX "book_allocations_payment" ON "book_allocations" ("payment_id");--> statement-breakpoint

-- Row-level security, grants and a no-truncate trigger on each new table.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['book_parties', 'book_documents', 'book_document_lines', 'book_payments', 'book_allocations'] LOOP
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
    GRANT SELECT, INSERT, UPDATE ON book_parties, book_documents, book_payments TO bike_app;
    GRANT SELECT, INSERT, DELETE ON book_document_lines TO bike_app;
    GRANT DELETE ON book_documents TO bike_app;
    GRANT SELECT, INSERT ON book_allocations TO bike_app;
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'Skipped (a managed host sets the app role''s rights; the triggers below refuse what these grants leave out)';
  END;
END $$;--> statement-breakpoint

-- A party is put away, never removed; a payment only gets marked reversed, once; an allocation never changes.
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_parties FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_no_delete BEFORE DELETE ON book_payments FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_only_columns BEFORE UPDATE ON book_payments FOR EACH ROW EXECUTE FUNCTION bike_only_columns('reversed_by');--> statement-breakpoint
CREATE TRIGGER bike_no_update BEFORE UPDATE OR DELETE ON book_allocations FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint
CREATE TRIGGER bike_no_update BEFORE UPDATE ON book_document_lines FOR EACH STATEMENT EXECUTE FUNCTION bike_refuse();--> statement-breakpoint

-- A posted document and its lines never change and are never removed.
CREATE FUNCTION bike_posted_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'permission denied for table book_documents: a posted document never changes' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;--> statement-breakpoint
CREATE TRIGGER bike_posted BEFORE UPDATE OR DELETE ON book_documents FOR EACH ROW EXECUTE FUNCTION bike_posted_document();--> statement-breakpoint

CREATE FUNCTION bike_posted_document_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  SELECT status INTO s FROM book_documents WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
  IF s = 'posted' THEN
    RAISE EXCEPTION 'permission denied for table book_document_lines: a posted document''s lines never change' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;--> statement-breakpoint
CREATE TRIGGER bike_posted BEFORE INSERT OR DELETE ON book_document_lines FOR EACH ROW EXECUTE FUNCTION bike_posted_document_lines();
