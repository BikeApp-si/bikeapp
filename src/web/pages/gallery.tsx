// The live component gallery (F8): every part of the page kit, drawn by the same functions the pages use, on the root
// address while developing (not in production). A look changes in kit.tsx and shows here first.
import type { Child } from "hono/jsx";
import { SYSTEM_COLORS, type SystemPage } from "../../lib/system-colors.ts";
import { CAP_COLOR_ORDER, CAP_COLORS } from "../../lib/cap-colors.ts";
import { AddressInput, AuthHeading, BikeMark, Button, CodeBoxes, Divider, Document, ErrorText, Field, inputClass, linkClass, Muted, Note, PrimaryButton, Sidebar, TopBar } from "../kit.tsx";
import { Icon, SystemIcon } from "../icons.tsx";
import type { RouteDef } from "../routes.ts";

function Item({ name, children }: { name: string; children?: Child }) {
  return (
    <section class="flex flex-col gap-3 border-b border-line py-6">
      <h2 class="m-0 text-[15px] font-medium text-muted">{name}</h2>
      <div class="flex flex-wrap items-start gap-4">{children}</div>
    </section>
  );
}

export function Gallery() {
  const apps = ["Contracts", "Hiring", "Spend", "Time off"].map((name, i) => ({ id: name.toLowerCase(), name, icon: ["file-pen-line", "user-plus", "wallet", "calendar"][i]!, color: CAP_COLORS[CAP_COLOR_ORDER[i]!], waiting: i === 1 ? 2 : 0 }));
  return (
    <Document title="Gallery · Bike" scripts={["code-boxes.js"]}>
      <main class="mx-auto max-w-[1100px] px-8 py-10">
        <div class="flex items-center gap-3">
          <BikeMark size={32} />
          <h1 class="m-0 text-[28px] font-semibold tracking-[-0.02em]">The page kit</h1>
        </div>
        <Item name="Buttons">
          <div class="w-[200px]">
            <PrimaryButton type="button">Continue</PrimaryButton>
          </div>
          <div class="w-[200px]">
            <PrimaryButton type="button" disabled>
              Verify
            </PrimaryButton>
          </div>
          <Button>
            <Icon name="plus" /> New
          </Button>
          <a href="#" class={linkClass}>
            A link
          </a>
        </Item>
        <Item name="Fields">
          <div class="flex w-[360px] flex-col gap-4">
            <Field label="Work email">
              <input class={inputClass} value="wade@fernwood.dev" />
            </Field>
            <Field label="Company name" hint="Next, you’ll pick your company’s Bike address.">
              <input class={inputClass} />
            </Field>
            <Field label="Address">
              <AddressInput name="address" value="fernwood" domain="bikeapp.si" />
            </Field>
            <ErrorText>That code doesn’t match. 4 tries left before we send a new one.</ErrorText>
            <Muted>We’ll email you a 6-character code. No password to remember.</Muted>
          </div>
        </Item>
        <Item name="The code">
          <CodeBoxes />
          <CodeBoxes wrong />
        </Item>
        <Item name="The sign-in card">
          <section class="flex w-[380px] flex-col gap-4 rounded-[12px] border border-line bg-white p-8">
            <AuthHeading title="Welcome back">Sign in to your company’s Bike</AuthHeading>
            <Divider />
            <Note icon="shield">Letters and numbers, not case-sensitive. You can paste the whole code.</Note>
          </section>
        </Item>
        <Item name="Bike's own pages">
          {(Object.keys(SYSTEM_COLORS) as SystemPage[]).map((p) => (
            <span class="inline-flex items-center gap-1.5 text-[14.5px] text-nav">
              <SystemIcon page={p} /> {p}
            </span>
          ))}
        </Item>
        <Item name="App colours">
          {CAP_COLOR_ORDER.map((c) => (
            <span class="inline-flex items-center gap-1.5 text-[14.5px] text-nav">
              <Icon name="layout-grid" color={CAP_COLORS[c]} /> {c}
            </span>
          ))}
        </Item>
        <Item name="The frame">
          <div class="flex h-[520px] w-full overflow-hidden rounded-[8px] border border-line">
            <Sidebar company="Fernwood Labs" peopleCount={14} person={{ name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }} apps={apps} toDo={2} path="/a/contracts" />
            <div class="flex min-w-0 flex-1 flex-col">
              <TopBar title="Contracts" icon={<Icon name="file-pen-line" color={apps[0]!.color} />}>
                <Button>
                  <Icon name="plus" /> New contract
                </Button>
              </TopBar>
            </div>
          </div>
        </Item>
      </main>
    </Document>
  );
}

export const galleryRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/kit", // bikeapp.si/gallery is the app sets (F17)
    access: "root",
    handle: (c, d) => (d.production ? c.notFound() : c.html(<Gallery />)),
  },
];
