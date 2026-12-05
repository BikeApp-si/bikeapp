import { asPage } from "@/server/auth/kernel-call";
import { download, orNotFound } from "@/server/auth/download";
import { NAMES, statementHtml, statementTables } from "@/server/books/statements";
import type { Statement } from "@/server/kernel/books/statement-tables";
import { reportPdf } from "@/server/report/pdf";

// A statement as a PDF (0.7, A5), for anyone who may see the books.
export async function GET(req: Request, { params }: { params: Promise<{ ws: string; which: string }> }) {
  const { ws, which } = await params;
  const q = new URL(req.url).searchParams;
  const span = { from: q.get("from") ?? "", to: q.get("to") ?? "" };
  return orNotFound(async () => {
    const html = await asPage(ws, async (tx, ctx) => statementHtml(tx, which as Statement, span, await statementTables(tx, ctx, which, span)));
    return download({ name: `${NAMES[which as Statement]} ${span.from} to ${span.to}.pdf`, mime: "application/pdf", body: await reportPdf(html) });
  });
}
