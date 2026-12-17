import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteFile, diskPath, getFile, putFile, storageFrom, storagePlace } from "./storage.ts";

// Bike 1's server/files/storage.test.ts. Files on this server's disk (FILES_DIR) as Bike 1 keeps them, or in an S3
// bucket signed with aws4fetch, as Bike 1 signs them.

describe("files on disk", () => {
  const env = { ...process.env };
  let dir = "";
  afterEach(async () => {
    process.env = { ...env };
    await rm(dir, { recursive: true, force: true });
  });
  const onDisk = async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "bike-files-"));
    Object.assign(process.env, { FILES_DIR: dir });
    delete process.env.FILES_S3_BUCKET;
  };

  it("keeps a file and its type, reads it back, and removes both", async () => {
    await onDisk();
    const key = "workspaces/w1/uploads/u1/contract 2026.pdf";
    await putFile(key, new TextEncoder().encode("%PDF-1.7 hello"), "application/pdf");
    expect(await getFile(key)).toEqual({ body: new TextEncoder().encode("%PDF-1.7 hello"), mime: "application/pdf" });
    expect(await readdir(path.join(dir, "workspaces/w1/uploads/u1"))).toEqual(["contract 2026.pdf", "contract 2026.pdf.type"]);
    await deleteFile(key);
    expect(await getFile(key)).toBeNull();
    expect(await readdir(path.join(dir, "workspaces/w1/uploads/u1"))).toEqual([]);
    await deleteFile(key); // already gone
  });

  it("finds no file where none was put", async () => {
    await onDisk();
    expect(await getFile("workspaces/w1/uploads/none/a.txt")).toBeNull();
  });

  it("never reaches outside FILES_DIR", () => {
    expect(() => diskPath("../etc/passwd", "/data/files")).toThrow("Not a file key");
    expect(() => diskPath("workspaces/../../etc/passwd", "/data/files")).toThrow("Not a file key");
    expect(() => diskPath("/etc/passwd", "/data/files")).toThrow("Not a file key");
    expect(() => diskPath("", "/data/files")).toThrow("Not a file key");
    expect(diskPath("workspaces/w1/uploads/u1/a.pdf", "/data/files")).toBe("/data/files/workspaces/w1/uploads/u1/a.pdf");
  });

  it("says where files are kept", async () => {
    await onDisk();
    expect(storagePlace()).toBe(`on this server's disk (${dir})`);
  });
});

describe("files in S3", () => {
  // A stand-in for S3: keeps what is PUT, answers GET and DELETE, and records each request's signature and headers.
  function stand() {
    const kept = new Map<string, { body: Uint8Array; mime: string }>();
    const seen: { method: string; url: string; auth: string | null }[] = [];
    const fetch = vi.fn(async (req: Request) => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.get("authorization") });
      if (req.method === "PUT") kept.set(req.url, { body: new Uint8Array(await req.arrayBuffer()), mime: req.headers.get("content-type")! });
      if (req.method === "DELETE") kept.delete(req.url);
      if (req.method === "GET") {
        const f = kept.get(req.url);
        return f ? new Response(f.body as Uint8Array<ArrayBuffer>, { headers: { "content-type": f.mime } }) : new Response("NoSuchKey", { status: 404 });
      }
      return new Response(null, { status: req.method === "DELETE" ? 204 : 200 });
    });
    vi.stubGlobal("fetch", fetch);
    return { kept, seen };
  }
  const env = { FILES_S3_BUCKET: "bike-files", FILES_S3_REGION: "ap-south-1", S3_ACCESS_KEY_ID: "AKIATEST", S3_SECRET_ACCESS_KEY: "secret" };
  afterEach(() => vi.unstubAllGlobals());

  it("keeps, reads back and removes a file, every request signed for the bucket's region", async () => {
    const { seen } = stand();
    const s3 = storageFrom(env);
    expect(s3.place()).toBe("in bike-files (ap-south-1)");
    await s3.put("companies/acme/uploads/u1", new Uint8Array([1, 2, 3]), "application/pdf");
    expect(seen[0]!.url).toBe("https://s3.ap-south-1.amazonaws.com/bike-files/companies/acme/uploads/u1");
    expect(seen[0]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIATEST\/\d{8}\/ap-south-1\/s3\/aws4_request/);
    expect(await s3.get("companies/acme/uploads/u1")).toEqual({ body: new Uint8Array([1, 2, 3]), mime: "application/pdf" });
    await s3.remove("companies/acme/uploads/u1");
    expect(await s3.get("companies/acme/uploads/u1")).toBeNull();
  });

  it("an S3-compatible store at its own address", async () => {
    const { seen } = stand();
    await storageFrom({ ...env, FILES_S3_ENDPOINT: "http://minio:9000/" }).put("a/b", new Uint8Array([1]), "text/plain");
    expect(seen[0]!.url).toBe("http://minio:9000/bike-files/a/b");
  });

  it("refuses keys that climb out, missing keys and a refusal, in words", async () => {
    stand();
    const s3 = storageFrom(env);
    await expect(s3.put("../x", new Uint8Array([1]), "text/plain")).rejects.toThrow(/Not a file key/);
    await expect(storageFrom({ FILES_S3_BUCKET: "b" }).get("a/b")).rejects.toThrow(/S3_ACCESS_KEY_ID/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("AccessDenied", { status: 403 })));
    await expect(s3.put("a/b", new Uint8Array([1]), "text/plain")).rejects.toThrow("The file store refused the file (403).");
    expect(storageFrom({ FILES_DIR: "/data/files" }).place()).toBe("on this server's disk (/data/files)");
  });

  it("on AWS, signs with the server's own role: short-lived keys from IMDSv2, with their session token", async () => {
    const { seen } = stand();
    const s3fetch = globalThis.fetch as unknown as (r: Request) => Promise<Response>;
    const imds: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: Request | string, init?: RequestInit) => {
      const u = typeof input === "string" ? input : input.url;
      if (!u.startsWith("http://169.254.169.254/")) return s3fetch(input as Request);
      imds.push(`${init?.method ?? "GET"} ${u}`);
      const h = new Headers(init?.headers);
      if (u.endsWith("/api/token")) return new Response("tok");
      if (h.get("x-aws-ec2-metadata-token") !== "tok") return new Response(null, { status: 401 });
      if (u.endsWith("/security-credentials/")) return new Response("bike-server\n");
      const Expiration = new Date(Date.now() + 6 * 3600_000).toISOString();
      return Response.json({ AccessKeyId: "ASIAROLE", SecretAccessKey: "s", Token: "session-token", Expiration });
    }));
    const s3 = storageFrom({ FILES_S3_BUCKET: "bike-files", FILES_S3_REGION: "ap-south-1", S3_CREDENTIALS: "instance" });
    await s3.put("companies/acme/uploads/u2", new Uint8Array([1]), "text/plain");
    await s3.get("companies/acme/uploads/u2");
    expect(seen[0]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=ASIAROLE\/\d{8}\/ap-south-1\/s3\/aws4_request/);
    expect(imds).toEqual([
      "PUT http://169.254.169.254/latest/api/token",
      "GET http://169.254.169.254/latest/meta-data/iam/security-credentials/",
      "GET http://169.254.169.254/latest/meta-data/iam/security-credentials/bike-server",
    ]); // fetched once, kept until 5 minutes before they end
  });
});
