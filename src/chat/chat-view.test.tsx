// A build that stopped before it finished (Dec 10: a deploy stopped one) offers Build the rest, not "send again".
import { describe, expect, it } from "vitest";
import { ChatMessages } from "./chat-view.tsx";
import type { ChatView } from "./view.ts";

const view = (kind: string): ChatView => ({
  id: "c1",
  kind,
  messages: [
    {
      id: "m1",
      from: "bike",
      text: "",
      parts: [{ kind: "status", head: ["Capability", "Status"], rows: [{ label: "People", state: "done", count: "—" }, { label: "Sales pipeline", state: "doing", count: "2,082" }] }],
      status: "working",
      at: new Date(0).toISOString(),
      stale: true,
    },
  ],
  dates: {},
  plans: {},
  working: false,
} as unknown as ChatView);

describe("a stopped reply", () => {
  it("in a build offers Build the rest", () => {
    const html = String(<ChatMessages view={view("build")} />);
    expect(html).toContain("The apps made so far are kept.");
    expect(html).toContain("Build the rest");
    expect(html).not.toContain("Send your message again");
  });
  it("elsewhere says to send again", () => {
    const html = String(<ChatMessages view={view("report")} />);
    expect(html).toContain("Send your message again to try again.");
    expect(html).not.toContain("Build the rest");
  });
});
