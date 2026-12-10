// The worker's runners for the chat's build path: a message becomes a plan (design), Create applies it, a CSV is
// mapped into a plan or into an app that exists. The worker calls registerChatJobs once with its database.
import type postgres from "postgres";
import { register } from "../jobs/run.ts";
import { runBuild, type BuildJob } from "./build.ts";
import { runLinks, type LinkJob } from "./build-links.ts";
import { runBuildRead, type BuildReadJob } from "./build-read.ts";
import { runCreate, type CreateJob } from "./create.ts";
import { handBuildsTo, handReportsTo, runDesign, type DesignJob } from "./design.ts";
import { runImport, type ImportJob } from "./import.ts";
import { runImportInto, type ImportIntoJob } from "./import-into.ts";
import { answerReport, reportJob, type ReportJob } from "./report.ts";
import { runUpdateNote } from "./update-note.ts";
import type { ChatJob } from "./work.ts";

export function registerChatJobs(sql: postgres.Sql): void {
  register<DesignJob>("design", (p) => runDesign(sql, p));
  register<CreateJob>("create", (p) => runCreate(sql, p));
  register<ImportJob>("import", (p) => runImport(sql, p));
  register<ImportIntoJob>("import-into", (p) => runImportInto(sql, p));
  // Several apps from documents (4a–4d): the plan, then Build all and its one question.
  register<BuildReadJob>("build-read", (p) => runBuildRead(sql, p));
  register<BuildJob>("build", (p) => runBuild(sql, p));
  // Link the rows, for a build made before links came in (Dec 10).
  register<LinkJob>("build-link", (p) => runLinks(sql, p));
  handBuildsTo(runBuildRead);
  // An update from a note, read into its preview (H1).
  register<ChatJob>("update-note", (p) => runUpdateNote(sql, p));
  // A report chat's next question, and Run again.
  register<ReportJob>("report", reportJob(sql));
  // A new chat the designer reads as a question about data is answered as a report, in the same reply (11a–11c).
  handReportsTo((db, job) => answerReport(db, { company: job.company, person: job.person, ...(job.now ? { now: new Date(job.now) } : {}) }, job.chatId, job.replyId, job.text));
}
