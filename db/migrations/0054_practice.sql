-- A practice copy (0.7, S5): a company's copy of itself, under its own address, that nothing leaves. practice_of names
-- the company it was copied from; the outbox of a practice copy sends nothing.
ALTER TABLE "workspaces" ADD COLUMN "practice_of" uuid REFERENCES "workspaces"("id");--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "practice_at" timestamp with time zone;
