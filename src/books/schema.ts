// The books' tables in a company's own schema (Bike 1's db/migrations/0050_books.sql). Money is in minor units
// (paise, cents), debit or credit, never both. The database itself keeps the rules that never bend: a posted journal
// and its lines never change (only its reversal is noted on it, once), an account keeps its code and kind, and no
// account, month or number series is ever removed.

// s: the company's schema name, already quoted.
export function booksSql(s: string): string[] {
  return [
    // Who may use the books besides admins: accountant or viewer (access.ts).
    `alter table ${s}.people add column if not exists books_role text`,
    `create table if not exists ${s}.book_accounts (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, code text not null unique, name text not null, kind text not null check (kind in ('asset', 'liability', 'equity', 'income', 'expense')), grp text not null, role text, active boolean not null default true)`,
    `create unique index if not exists book_accounts_role on ${s}.book_accounts (role) where role is not null`,
    `create table if not exists ${s}.book_periods (month date primary key, closed_at timestamptz, closed_by uuid references ${s}.people (id))`,
    `create table if not exists ${s}.book_series (kind text not null, year integer not null, prefix text not null, next integer not null default 1, primary key (kind, year))`,
    // One row: each kind's number prefix, the country pack and its version, and the country's details (a tax number).
    `create table if not exists ${s}.book_settings (one boolean primary key default true check (one), prefixes jsonb not null default '{}', pack text, pack_version integer, details jsonb not null default '{}')`,
    // currency and rate: a journal in another currency (rate: company currency per one unit of it). source: the
    // document or payment it posts, later.
    `create table if not exists ${s}.book_journals (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, kind text not null default 'journal', status text not null default 'draft' check (status in ('draft', 'posted')), number text unique, year integer, date date not null, memo text not null default '', currency text, rate numeric, reverses uuid unique references ${s}.book_journals (id), reversed_by uuid references ${s}.book_journals (id), source jsonb, created_by uuid references ${s}.people (id), created_at timestamptz not null default now(), posted_at timestamptz, posted_by uuid references ${s}.people (id), check ((status = 'posted') = (number is not null)))`,
    `create index if not exists book_journals_date on ${s}.book_journals (date)`,
    // amount and currency: the line in its document's currency, when that isn't the company's. tags: for tax returns.
    `create table if not exists ${s}.book_lines (journal uuid not null references ${s}.book_journals (id), n integer not null, account uuid not null references ${s}.book_accounts (id), debit bigint not null default 0 check (debit >= 0), credit bigint not null default 0 check (credit >= 0), memo text not null default '', amount bigint, currency text, tags text[] not null default '{}', primary key (journal, n), check ((debit = 0) <> (credit = 0)))`,
    `create index if not exists book_lines_account on ${s}.book_lines (account)`,
    // Customers and suppliers (F14). Put away, never removed, so their old documents still read. region and country:
    // where the party is, for the place of supply; currency: what its documents are in unless they say otherwise.
    `create table if not exists ${s}.book_parties (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, kind text not null check (kind in ('customer', 'supplier')), name text not null, tax_number text not null default '', region text not null default '', country text, currency text not null, own_number text not null default '', address text not null default '', email text not null default '', withholding_section text not null default '', active boolean not null default true, created_at timestamptz not null default now())`,
    `create unique index if not exists book_parties_name on ${s}.book_parties (kind, lower(name))`,
    // Invoices, credit notes, bills and debit notes. Money in the document's currency; taxes: each part of the tax
    // ({"CGST": 2280_86}); value: what the party owes on it in the company's currency, once posted.
    `create table if not exists ${s}.book_documents (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, kind text not null check (kind in ('invoice', 'credit_note', 'bill', 'debit_note')), status text not null default 'draft' check (status in ('draft', 'posted')), number text unique, party uuid not null references ${s}.book_parties (id), date date not null, due_date date, place text not null default '', against uuid references ${s}.book_documents (id), memo text not null default '', party_ref text not null default '', withholding_section text not null default '', withheld bigint not null default 0, currency text not null, rate numeric, taxable bigint not null default 0, taxes jsonb not null default '{}', round_off bigint not null default 0, total bigint not null default 0, value bigint, journal uuid references ${s}.book_journals (id), created_by uuid references ${s}.people (id), created_at timestamptz not null default now(), posted_at timestamptz, check ((status = 'posted') = (number is not null)))`,
    `create index if not exists book_documents_party on ${s}.book_documents (party)`,
    `create table if not exists ${s}.book_document_lines (document uuid not null references ${s}.book_documents (id), n integer not null, description text not null, item_code text not null default '', quantity text not null, unit text not null default '', price bigint not null, tax_rate integer not null, account uuid references ${s}.book_accounts (id), taxable bigint not null, taxes jsonb not null default '{}', primary key (document, n))`,
    // Receipts and payments, posted when recorded; reversed, never removed. Allocations: what each settles of a
    // document, in its currency, and the company-currency value it takes off the books.
    `create table if not exists ${s}.book_payments (id uuid primary key, seq bigint generated always as identity, kind text not null check (kind in ('receipt', 'payment')), party uuid not null references ${s}.book_parties (id), number text not null unique, date date not null, account uuid not null references ${s}.book_accounts (id), amount bigint not null check (amount > 0), withheld bigint not null default 0, currency text not null, rate numeric, memo text not null default '', journal uuid not null references ${s}.book_journals (id), reversed_by uuid references ${s}.book_journals (id), created_by uuid references ${s}.people (id), created_at timestamptz not null default now())`,
    `create table if not exists ${s}.book_allocations (payment uuid not null references ${s}.book_payments (id), document uuid not null references ${s}.book_documents (id), amount bigint not null check (amount > 0), value bigint not null, primary key (payment, document))`,
    // The guards.
    `create or replace function ${s}.books_never_removed() returns trigger language plpgsql as $$ begin raise exception 'permission denied for table %: nothing here is removed', TG_TABLE_NAME using errcode = 'insufficient_privilege'; end $$`,
    `create or replace function ${s}.books_account_fixed() returns trigger language plpgsql as $$ begin
      if new.id is distinct from old.id or new.code is distinct from old.code or new.kind is distinct from old.kind or new.seq is distinct from old.seq then
        raise exception 'permission denied for table book_accounts: an account keeps its code and kind' using errcode = 'insufficient_privilege';
      end if;
      return new; end $$`,
    `create or replace function ${s}.books_series_next_only() returns trigger language plpgsql as $$ begin
      if (to_jsonb(new) - 'next') is distinct from (to_jsonb(old) - 'next') then
        raise exception 'permission denied for table book_series: only its next number changes' using errcode = 'insufficient_privilege';
      end if;
      return new; end $$`,
    `create or replace function ${s}.books_posted_journal() returns trigger language plpgsql as $$ begin
      if tg_op = 'DELETE' then
        if old.status = 'posted' then
          raise exception 'permission denied for table book_journals: a posted journal is never removed' using errcode = 'insufficient_privilege';
        end if;
        return old;
      end if;
      if old.status = 'posted' and ((to_jsonb(new) - 'reversed_by') is distinct from (to_jsonb(old) - 'reversed_by') or old.reversed_by is not null) then
        raise exception 'permission denied for table book_journals: a posted journal never changes' using errcode = 'insufficient_privilege';
      end if;
      return new; end $$`,
    `create or replace function ${s}.books_posted_lines() returns trigger language plpgsql as $$ declare st text; begin
      select status into st from ${s}.book_journals where id = case when tg_op = 'DELETE' then old.journal else new.journal end;
      if st = 'posted' then
        raise exception 'permission denied for table book_lines: a posted journal''s lines never change' using errcode = 'insufficient_privilege';
      end if;
      return case when tg_op = 'DELETE' then old else new end; end $$`,
    `create or replace function ${s}.books_lines_not_updated() returns trigger language plpgsql as $$ begin raise exception 'permission denied for table book_lines: a line is never changed; a draft''s lines are written again' using errcode = 'insufficient_privilege'; end $$`,
    `create or replace function ${s}.books_posted_document() returns trigger language plpgsql as $$ begin
      if old.status = 'posted' then
        raise exception 'permission denied for table book_documents: a posted document never changes' using errcode = 'insufficient_privilege';
      end if;
      return case when tg_op = 'DELETE' then old else new end; end $$`,
    `create or replace function ${s}.books_posted_document_lines() returns trigger language plpgsql as $$ declare st text; begin
      select status into st from ${s}.book_documents where id = case when tg_op = 'DELETE' then old.document else new.document end;
      if st = 'posted' or tg_op = 'UPDATE' then
        raise exception 'permission denied for table book_document_lines: a posted document''s lines never change' using errcode = 'insufficient_privilege';
      end if;
      return case when tg_op = 'DELETE' then old else new end; end $$`,
    `create or replace function ${s}.books_payment_reversed_only() returns trigger language plpgsql as $$ begin
      if (to_jsonb(new) - 'reversed_by') is distinct from (to_jsonb(old) - 'reversed_by') or old.reversed_by is not null then
        raise exception 'permission denied for table book_payments: a payment never changes; it is reversed' using errcode = 'insufficient_privilege';
      end if;
      return new; end $$`,
    `create or replace function ${s}.books_allocation_fixed() returns trigger language plpgsql as $$ begin raise exception 'permission denied for table book_allocations: what a payment settled never changes' using errcode = 'insufficient_privilege'; end $$`,
    `create or replace trigger book_accounts_fixed before update on ${s}.book_accounts for each row execute function ${s}.books_account_fixed()`,
    `create or replace trigger book_accounts_kept before delete on ${s}.book_accounts for each statement execute function ${s}.books_never_removed()`,
    `create or replace trigger book_periods_kept before delete on ${s}.book_periods for each statement execute function ${s}.books_never_removed()`,
    `create or replace trigger book_series_next before update on ${s}.book_series for each row execute function ${s}.books_series_next_only()`,
    `create or replace trigger book_series_kept before delete on ${s}.book_series for each statement execute function ${s}.books_never_removed()`,
    `create or replace trigger book_journals_posted before update or delete on ${s}.book_journals for each row execute function ${s}.books_posted_journal()`,
    `create or replace trigger book_lines_posted before insert or delete on ${s}.book_lines for each row execute function ${s}.books_posted_lines()`,
    `create or replace trigger book_lines_fixed before update on ${s}.book_lines for each statement execute function ${s}.books_lines_not_updated()`,
    `create or replace trigger book_parties_kept before delete on ${s}.book_parties for each statement execute function ${s}.books_never_removed()`,
    `create or replace trigger book_documents_posted before update or delete on ${s}.book_documents for each row execute function ${s}.books_posted_document()`,
    `create or replace trigger book_document_lines_posted before insert or update or delete on ${s}.book_document_lines for each row execute function ${s}.books_posted_document_lines()`,
    `create or replace trigger book_payments_fixed before update on ${s}.book_payments for each row execute function ${s}.books_payment_reversed_only()`,
    `create or replace trigger book_payments_kept before delete on ${s}.book_payments for each statement execute function ${s}.books_never_removed()`,
    `create or replace trigger book_allocations_fixed before update or delete on ${s}.book_allocations for each statement execute function ${s}.books_allocation_fixed()`,
  ];
}
