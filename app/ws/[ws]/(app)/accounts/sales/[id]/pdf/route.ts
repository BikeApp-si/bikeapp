import { asPage } from "@/server/auth/kernel-call";
import { download, orNotFound } from "@/server/auth/download";
import { documentHtml } from "@/server/books/document-pdf";
import { reportPdf } from "@/server/report/pdf";

// A posted tax invoice or credit note as a PDF (0.7, A3), for anyone who may see the books.
export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; id: string }> }) {
  const { ws, id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  return orNotFound(async () => {
    const doc = await asPage(ws, (tx, ctx) => documentHtml(tx, ctx, id));
    return download({ name: doc.name, mime: "application/pdf", body: await reportPdf(doc.html) });
  });
}
