// The kernel's tables for this (company.ts): registered apps, and codes waiting to be traded (only their hashes).
export function oauthSql(s: string): string[] {
  return [
    `create table if not exists ${s}.oauth_clients (id text primary key, name text not null, redirect_uris text[] not null, created_at timestamptz not null)`,
    `create table if not exists ${s}.oauth_codes (code_hash text primary key, client text not null references ${s}.oauth_clients (id), person uuid not null references ${s}.people (id), redirect_uri text not null, challenge text not null, expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null)`,
  ];
}
