// Where uploaded files' bytes are kept (Bike 1's server/files/storage.ts), behind one small interface: on this server's
// disk under FILES_DIR (the default; the data volume's /data/files in production), or in an S3 bucket when
// FILES_S3_BUCKET is set. The database keeps each file's name, kind and who uploaded it (kernel/uploads.ts).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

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

// S3 needs a signing client, and Freewheel adds no package for it yet: with FILES_S3_BUCKET set, every file is refused
// in plain words rather than kept somewhere it can't be read back.
export function s3Storage(bucket: string, region: string): Storage {
  const refuse = () => Promise.reject(new Error(`Keeping files in S3 (${bucket}) isn't built yet. Leave FILES_S3_BUCKET unset to keep them on this server's disk.`));
  return { put: refuse, get: refuse, remove: refuse, place: () => `in ${bucket} (${region})` };
}

export function storageFrom(env: Env = process.env): Storage {
  return env.FILES_S3_BUCKET ? s3Storage(env.FILES_S3_BUCKET, env.FILES_S3_REGION ?? env.AWS_REGION ?? "us-east-1") : diskStorage(filesDir(env));
}

// Read when used, so a test (or a change of settings) is seen at once.
export const putFile = (key: string, body: Uint8Array, mime: string) => storageFrom().put(key, body, mime);
export const getFile = (key: string) => storageFrom().get(key);
export const deleteFile = (key: string) => storageFrom().remove(key);
export const storagePlace = () => storageFrom().place();
