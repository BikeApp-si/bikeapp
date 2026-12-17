// Where uploaded files' bytes are kept (Bike 1's server/files/storage.ts), behind one small interface: on this server's
// disk under FILES_DIR (the default; the data volume's /data/files in production), or in an S3 bucket when
// FILES_S3_BUCKET is set. The database keeps each file's name, kind and who uploaded it (kernel/uploads.ts).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";

export type Stored = { body: Uint8Array; mime: string };
export type Storage = {
  put(key: string, body: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<Stored | null>;
  remove(key: string): Promise<void>;
  // Where files are kept, in plain words.
  place(): string;
};

type Env = Record<string, string | undefined>;

// Outside production, a folder in the working copy (tmp/ is never committed).
export const filesDir = (env: Env = process.env) => path.resolve(env.FILES_DIR ?? (env.NODE_ENV === "production" ? "/data/files" : "tmp/files"));

// A key's place on disk, never outside FILES_DIR. Its type sits beside it, as S3 keeps it with the object.
export function diskPath(key: string, dir = filesDir()): string {
  const full = path.resolve(dir, key);
  if (!key || path.isAbsolute(key) || !full.startsWith(dir + path.sep)) throw new Error(`Not a file key: ${key}`);
  return full;
}
const typePath = (full: string) => `${full}.type`;

export function diskStorage(dir: string): Storage {
  return {
    async put(key, body, mime) {
      const full = diskPath(key, dir);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, body);
      await writeFile(typePath(full), mime);
    },
    async get(key) {
      const full = diskPath(key, dir);
      const body = await readFile(full).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? null : Promise.reject(e)));
      if (!body) return null;
      const mime = await readFile(typePath(full), "utf8").catch(() => "application/octet-stream");
      return { body: new Uint8Array(body), mime };
    },
    // One that isn't there is already gone.
    async remove(key) {
      const full = diskPath(key, dir);
      await rm(full, { force: true });
      await rm(typePath(full), { force: true });
    },
    place: () => `on this server's disk (${dir})`,
  };
}

// An S3 bucket (AWS, or any S3-compatible store at FILES_S3_ENDPOINT), each request signed with S3_ACCESS_KEY_ID and
// S3_SECRET_ACCESS_KEY (or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY). On AWS, S3_CREDENTIALS=instance: the server's
// own role signs (EC2 instance metadata, IMDSv2), so no key is stored anywhere (Dec 17). The file's type is kept with
// the object.
export type S3Settings = { bucket: string; region: string; endpoint: string; accessKeyId: string; secretAccessKey: string; instanceRole?: boolean };

export function s3Settings(env: Env): S3Settings {
  const bucket = env.FILES_S3_BUCKET!;
  const region = env.FILES_S3_REGION ?? env.AWS_REGION ?? "us-east-1";
  const accessKeyId = env.S3_ACCESS_KEY_ID ?? env.AWS_ACCESS_KEY_ID ?? "";
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? env.AWS_SECRET_ACCESS_KEY ?? "";
  const endpoint = (env.FILES_S3_ENDPOINT ?? `https://s3.${region}.amazonaws.com`).replace(/\/+$/, "");
  return { bucket, region, endpoint, accessKeyId, secretAccessKey, instanceRole: env.S3_CREDENTIALS === "instance" };
}

// The server role's keys last hours; they are fetched again 5 minutes before they end.
export const IMDS = "http://169.254.169.254";
let roleClient: { region: string; client: AwsClient; until: number } | undefined;
async function roleKeys(region: string): Promise<AwsClient> {
  if (roleClient && roleClient.region === region && Date.now() < roleClient.until) return roleClient.client;
  const token = await fetch(`${IMDS}/latest/api/token`, { method: "PUT", headers: { "x-aws-ec2-metadata-token-ttl-seconds": "300" } });
  if (!token.ok) throw new Error(`The server's role couldn't be reached (${token.status}).`);
  const h = { "x-aws-ec2-metadata-token": await token.text() };
  const base = `${IMDS}/latest/meta-data/iam/security-credentials/`;
  const role = (await (await fetch(base, { headers: h })).text()).split("\n")[0]!.trim();
  const res = role ? await fetch(base + role, { headers: h }) : undefined;
  if (!res?.ok) throw new Error(`The server's role gave no keys (${res?.status ?? "no role"}).`);
  const k = (await res.json()) as { AccessKeyId: string; SecretAccessKey: string; Token: string; Expiration: string };
  const client = new AwsClient({ accessKeyId: k.AccessKeyId, secretAccessKey: k.SecretAccessKey, sessionToken: k.Token, service: "s3", region });
  roleClient = { region, client, until: Date.parse(k.Expiration) - 5 * 60_000 };
  return client;
}

const clients = new Map<string, AwsClient>();
export function s3Storage(s: S3Settings): Storage {
  const client = async () => {
    if (s.instanceRole) return roleKeys(s.region);
    if (!s.accessKeyId || !s.secretAccessKey) throw new Error("Set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY to keep files in S3.");
    const id = `${s.accessKeyId} ${s.region}`;
    let c = clients.get(id);
    if (!c) clients.set(id, (c = new AwsClient({ accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, service: "s3", region: s.region })));
    return c;
  };
  const url = (key: string) => {
    if (!key || key.startsWith("/") || key.split("/").some((p) => p === "" || p === "." || p === "..")) throw new Error(`Not a file key: ${key}`);
    return `${s.endpoint}/${s.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  };
  return {
    async put(key, body, mime) {
      const res = await (await client()).fetch(url(key), { method: "PUT", body: body as BodyInit, headers: { "content-type": mime, "content-length": String(body.byteLength) } });
      if (!res.ok) throw new Error(`The file store refused the file (${res.status}).`);
    },
    async get(key) {
      const res = await (await client()).fetch(url(key));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`The file store couldn't read the file (${res.status}).`);
      return { body: new Uint8Array(await res.arrayBuffer()), mime: res.headers.get("content-type") ?? "application/octet-stream" };
    },
    async remove(key) {
      const res = await (await client()).fetch(url(key), { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error(`The file store couldn't remove the file (${res.status}).`);
    },
    place: () => `in ${s.bucket} (${s.region})`,
  };
}

export function storageFrom(env: Env = process.env): Storage {
  return env.FILES_S3_BUCKET ? s3Storage(s3Settings(env)) : diskStorage(filesDir(env));
}

// Read when used, so a test (or a change of settings) is seen at once.
export const putFile = (key: string, body: Uint8Array, mime: string) => storageFrom().put(key, body, mime);
export const getFile = (key: string) => storageFrom().get(key);
export const deleteFile = (key: string) => storageFrom().remove(key);
export const storagePlace = () => storageFrom().place();
