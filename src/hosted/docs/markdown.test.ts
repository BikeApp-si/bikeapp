import { describe, expect, it } from "vitest";
import { markdownBlocks } from "./markdown.ts";

// The open Bike's guides as docs blocks (O5b).
describe("a guide in Markdown", () => {
  const md = `# Install Bike

Bike runs on one machine.

## Install

1. Fetch the files:

   \`\`\`sh
   curl -O compose.yaml
   \`\`\`

2. Fill in \`.env\`, and see [AI](ai.md) and [HTTPS](#https).
3. Start it:
   it takes a minute.

- One **bullet**, see [GitHub](https://github.com/BikeApp-si/bikeapp).
`;
  const { title, lead, blocks } = markdownBlocks(md, { "ai.md": "/docs/ai" });

  it("keeps its title, leads with its first paragraph", () => {
    expect(title).toBe("Install Bike");
    expect(lead).toBe("Bike runs on one machine.");
  });

  it("keeps headings, numbered steps around a command, lists and inline marks", () => {
    expect(blocks).toEqual([
      { kind: "h2", text: "Install" },
      { kind: "list", items: ["Fetch the files:"], ordered: true, start: 1 },
      { kind: "code", text: "curl -O compose.yaml" },
      { kind: "list", items: ["Fill in `.env`, and see [AI](/docs/ai) and HTTPS.", "Start it: it takes a minute."], ordered: true, start: 2 },
      { kind: "list", items: ["One **bullet**, see [GitHub](https://github.com/BikeApp-si/bikeapp)."] },
    ]);
  });
});
