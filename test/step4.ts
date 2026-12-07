// The message typed on 4a, with the synthetic pack's files (Bike 1's tests/step4.ts), shared by the tests that replay
// its recordings.
import path from "node:path";

const PACK = path.join(import.meta.dirname, "files/pack");
export const STEP4 = {
  message: "This is how we run, our policies, and an export from our old ERP. Set Bike up from these.",
  files: ["How Fernwood runs.docx", "Fernwood policies.pdf", "zoho-export.zip"].map((f) => path.join(PACK, f)),
};
