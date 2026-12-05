import { asPage } from "@/server/auth/kernel-call";
import { download, orNotFound } from "@/server/auth/download";
import { NAMES, statementTables } from "@/server/books/statements";
import { toCsv, type Statement } from "@/server/kernel/books/statement-tables";

// A statement as CSV (0.7, A5), for anyone who may see the books.
export async function GET(req: Request, { params }: { params: Promise<{ ws: string; which: string }> }) {
  const { ws, which } = await params;
  const q = new URL(req.url).searchParams;
  const span = { from: q.get("from") ?? "", to: q.get("to") ?? "" };
  return orNotFound(async () => {
    const tables = await asPage(ws, (tx, ctx) => statementTables(tx, ctx, which, span));
    return download({ name: `${NAMES[which as Statement]} ${span.from} to ${span.to}.csv`, mime: "text/csv; charset=utf-8", body: new TextEncoder().encode(toCsv(tables)) });
  });
}
