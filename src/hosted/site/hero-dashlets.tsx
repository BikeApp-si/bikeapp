// Home version b's first fold (Dec 9): four real screens in window frames along its foot, upright, each shown
// from its top-left corner and cut by the fold's edge: Bike on the left and right (twice as large), claude.ai and
// Claude Code between them. Decoration only: the same screens are shown in full further down. Only HD:
// hd-shots.test.ts checks each one has two pixels of the file per point it is shown at.
export const DASHLETS: { src: string; where: string; label: string; width: number; height: number; zoom: number }[] = [
  { src: "app-board-focus.jpg", where: "dl-left", label: "fernwood.bikeapp.si/a/contracts", width: 1000, height: 680, zoom: 1 },
  { src: "cai-followups.jpg", where: "dl-bl", label: "claude.ai", width: 420, height: 300, zoom: 1 },
  { src: "cc-daily-focus.jpg", where: "dl-br", label: "Claude Code", width: 420, height: 300, zoom: 1 },
  { src: "bike-plan.jpg", where: "dl-right", label: "fernwood.bikeapp.si/home", width: 1000, height: 680, zoom: 1 },
];

export function HeroDashlets() {
  return (
    <div class="dashlets" aria-hidden="true">
      {DASHLETS.map((d) => (
        <div class={`dashlet ${d.where}`} style={`width:${d.width}px;height:${d.height}px`}>
          <div class="dlbar"><i></i><i></i><i></i><span>{d.label}</span></div>
          <img src={`/site/${d.src}`} alt="" />
        </div>
      ))}
    </div>
  );
}
