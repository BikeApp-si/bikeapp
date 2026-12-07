// An uploaded file, opened for whoever may see it (Bike 1's app/ws/[ws]/(app)/files/[id]/route.ts): the person who
// uploaded it, or anyone who can see a row that holds it, as the kernel decides. PDFs and images open in the
// browser; Word, Excel, CSV, Markdown and zip files download.
import { KernelError } from "../../kernel/company.ts";
import { asPerson } from "../../kernel/reads.ts";
import { openUpload } from "../../kernel/uploads.ts";
import { company, person, type RouteDef } from "../routes.ts";

const inline = (mime: string) => mime === "application/pdf" || mime.startsWith("image/");

export const fileRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/files/:id",
    access: "person",
    handle: async (c, d) => {
      const file = await asPerson(d.sql, company(c).address, person(c).id, d.now(), (call) => openUpload(call, c.req.param("id") ?? "")).catch((e) =>
        e instanceof KernelError ? null : Promise.reject(e),
      );
      if (!file) return c.text("That file doesn't exist, or you can't see it.", 404);
      const name = encodeURIComponent(file.name);
      return c.body(file.body as Uint8Array<ArrayBuffer>, 200, {
        "Content-Type": file.mime,
        "Content-Disposition": `${inline(file.mime) ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      });
    },
  },
];
