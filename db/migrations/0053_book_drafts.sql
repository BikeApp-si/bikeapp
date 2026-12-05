-- A draft invoice or bill a rule raised from an app's row (0.7, A6): the app, the row and the rule it came from. A rule
-- raises one draft per row; a person posts it. No foreign keys: the draft stays when its row is gone.
ALTER TABLE "book_documents" ADD COLUMN "source_capability_id" uuid;--> statement-breakpoint
ALTER TABLE "book_documents" ADD COLUMN "source_row_id" uuid;--> statement-breakpoint
ALTER TABLE "book_documents" ADD COLUMN "source_rule" text;--> statement-breakpoint
CREATE UNIQUE INDEX "book_documents_source" ON "book_documents" ("workspace_id", "source_row_id", "source_rule") WHERE "source_row_id" IS NOT NULL;
