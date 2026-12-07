import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deleteFile, diskPath, getFile, putFile, storageFrom, storagePlace } from "./storage.ts";

// Bike 1's server/files/storage.test.ts. Files on this server's disk (FILES_DIR) as Bike 1 keeps them; S3 isn't built
// in Freewheel yet (no signing package), so Bike 1's S3 settings and its PUT's length aren't here: it refuses plainly.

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
  it("are refused in plain words until S3 is built, never kept somewhere they can't be read back", async () => {
    const s3 = storageFrom({ FILES_S3_BUCKET: "bike-files", FILES_S3_REGION: "ap-south-1" });
    expect(s3.place()).toBe("in bike-files (ap-south-1)");
    await expect(s3.put("a/b.pdf", new Uint8Array([1]), "application/pdf")).rejects.toThrow(/isn't built yet/);
    expect(storageFrom({ FILES_DIR: "/data/files" }).place()).toBe("on this server's disk (/data/files)");
  });
});
