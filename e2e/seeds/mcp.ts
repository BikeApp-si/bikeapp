// Bike's MCP server (M36): its own Fernwood, since a row is added through a key.
import { fernwood, type Seed } from "../seed.ts";

export default { "fernwood-mcp": fernwood } satisfies Record<string, Seed>;
