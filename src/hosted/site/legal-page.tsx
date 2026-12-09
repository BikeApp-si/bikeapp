// Terms, Privacy and Security on the root address, short and plain (Bike 1's legal-page.tsx): a title, the date it was
// last changed, a line under it, and sections of a heading and a few paragraphs: the title on the black fold, the
// sections on white.
import type { Child } from "hono/jsx";
import { PILOT_EMAIL } from "../pilot.ts";
import { INK, ON_DARK, ShotGrid, SitePage, SKY, SOFT } from "./chrome.tsx";
import type { ShotSpec } from "./shots.ts";

// shots: real screenshots under a section (Security), each with its caption.
export type LegalSection = { heading: string; paragraphs: Child[]; shots?: ShotSpec[] };

export const contact = <a href={`mailto:${PILOT_EMAIL}`}>{PILOT_EMAIL}</a>;

export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: Child; sections: LegalSection[] }) {
  return (
    <SitePage title={`${title} · Bike`}>
      <main>
        <section class="fold" style="position:relative;padding:160px 24px 72px">
          <div style="position:relative;max-width:760px;margin:0 auto">
            <h1 style="margin:0;font-size:clamp(40px,6vw,68px);line-height:1.02;font-weight:600;letter-spacing:-.04em;color:#FFFFFF">{title}</h1>
            <p style={`margin:14px 0 0;font-size:15px;color:${SKY}`}>Last updated {updated}</p>
            <p style={`margin:24px 0 0;font-size:19px;line-height:1.6;color:${ON_DARK}`}>{intro}</p>
          </div>
        </section>
        <div style="position:relative;max-width:808px;margin:0 auto;padding:24px 24px 96px">
          {sections.map((s) => (
            <section style="margin-top:40px">
              <h2 style={`margin:0;font-size:22px;font-weight:600;letter-spacing:-.01em;color:${INK}`}>{s.heading}</h2>
              {s.paragraphs.map((p) => (
                <p style={`margin:12px 0 0;font-size:16px;line-height:1.65;color:${SOFT}`}>{p}</p>
              ))}
              {s.shots ? (
                <div style="margin-top:24px">
                  <ShotGrid items={s.shots} />
                </div>
              ) : null}
            </section>
          ))}
        </div>
      </main>
    </SitePage>
  );
}
