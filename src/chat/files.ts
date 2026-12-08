// Files a person attaches to a chat message: uploads like any other (kernel/uploads.ts), checked by kind, size, what
// they hold and, when a scanner is set, for viruses, and opened only for the person who attached them. What they hold
// is data, never instructions.
import type postgres from "postgres";
import { openOwnUpload, saveUpload, type Opened, type Who } from "../kernel/uploads.ts";

type Db = postgres.TransactionSql | postgres.Sql;
export type { Who };

export const saveFile = (tx: Db, w: Who, file: { name: string; body: Uint8Array }): Promise<{ id: string; name: string }> => saveUpload(tx, w, file);

export const openFile = (tx: Db, w: Who, id: string): Promise<Opened> => openOwnUpload(tx, w, id);
