// The site's look (Dec 8): the F home page's rules, as chosen (marketing/bike-home-g/index.html): black folds with the
// logo's red-to-blue glows, white bands with dark text, Geist, Bike's blue. Every page carries them.
export const THEME_CSS = `.gradl{background:linear-gradient(90deg,#8FD0FF 0%,#1E90FF 60%,#4F7CFF 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.grad{background:linear-gradient(90deg,#8FD0FF 0%,#1E90FF 60%,#4F7CFF 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.bold{background:linear-gradient(90deg,#FF1E46 0%,#C23BD4 30%,#7C5CFF 55%,#1E90FF 80%,#8FD0FF 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.r2b{background:linear-gradient(90deg,#FF1E46 0%,#7C5CFF 50%,#1E90FF 100%)}.r2b:hover{filter:brightness(1.1)}
.fold{background-color:#05070D;background-image:radial-gradient(260px 190px at 50% 0%,rgba(30,144,255,0.28),transparent 75%),radial-gradient(70% 600px at 30% 0%,rgba(255,30,70,0.46),rgba(255,30,70,0.12) 48%,transparent 80%),radial-gradient(40% 420px at 100% 0%,rgba(255,30,70,0.2),transparent 75%),radial-gradient(34% 220px at 50% 360px,rgba(139,92,246,0.28),transparent 72%),radial-gradient(60% 65% at 100% 100%,rgba(0,178,255,0.45),rgba(0,178,255,0.12) 45%,transparent 78%),radial-gradient(55% 260px at 50% 100%,rgba(30,144,255,0.4),rgba(30,144,255,0.09) 45%,transparent 75%)}
.horizon{background-color:#05070D;background-image:linear-gradient(90deg,transparent,rgba(143,208,255,0.7),transparent),radial-gradient(55% 480px at 50% 100%,rgba(30,144,255,0.5),rgba(30,144,255,0.11) 45%,transparent 75%);background-size:640px 1px,100% 100%;background-position:top center,center;background-repeat:no-repeat}
.mono{font-family:'Geist Mono',ui-monospace,monospace}
.method{display:flex;flex-wrap:wrap;gap:48px;align-items:flex-start;margin-top:88px}
.mtext{flex:0 1 340px;padding-top:8px}.mshot{flex:1 1 560px;min-width:0;position:relative}
.mshot::before{content:"";position:absolute;inset:-40px -30px;z-index:0;background:radial-gradient(60% 55% at 50% 50%,rgba(30,144,255,0.14),transparent 70%);pointer-events:none}
.mshot>*{position:relative;z-index:1}
.mnum{margin:0;font-size:13.5px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#1673D1}
.mhead{margin:12px 0 0;font-size:32px;line-height:1.15;letter-spacing:-0.025em;font-weight:600;color:#0F172B}
.mbody{margin:16px 0 0;font-size:17px;line-height:1.6;color:#314158}
.win{border:1px solid #E3E6EA;border-radius:14px;overflow:hidden;background:#FFFFFF}
.winbar{display:flex;align-items:center;gap:7px;height:38px;padding:0 14px;border-bottom:1px solid #E3E6EA;background:#FFFFFF}
.winbar i{width:10px;height:10px;border-radius:50%;background:#E3E6EA}
.winbar span{flex:1;text-align:center;margin-right:44px;font-size:13px;color:#62748E}
.glass{position:absolute;inset:0;pointer-events:none;background:linear-gradient(135deg,rgba(255,255,255,0.28) 0%,rgba(255,255,255,0) 35%),linear-gradient(0deg,rgba(15,23,43,0.05) 0%,rgba(15,23,43,0) 18%)}
.opsr{position:absolute;opacity:0;pointer-events:none}
.opstabs{display:inline-flex;gap:4px;padding:4px;margin-bottom:16px;border:1px solid #E3E6EA;border-radius:999px;background:#FFFFFF}
.opstabs label{cursor:pointer;padding:8px 16px;border-radius:999px;font-size:15px;color:#314158}
.opstabs label:hover{background:#EFF7FF}
#set1:checked~.opstabs label[for=set1],#set2:checked~.opstabs label[for=set2],#ops1:checked~.opstabs label[for=ops1],#ops2:checked~.opstabs label[for=ops2],#ops3:checked~.opstabs label[for=ops3]{background:#1E90FF;color:#FFFFFF}
.pane{display:none}
#set1:checked~.s1,#set2:checked~.s2,#ops1:checked~.p1,#ops2:checked~.p2,#ops3:checked~.p3{display:block}
.agents{background-color:#FFFFFF;background-image:radial-gradient(55% 300px at 50% calc(100% - 330px),rgba(30,144,255,0.45),rgba(30,144,255,0.1) 45%,transparent 75%),linear-gradient(#05070D,#05070D);background-size:100% calc(100% - 330px),100% calc(100% - 330px);background-repeat:no-repeat;background-position:top,top;padding-bottom:110px}
.uc{margin-top:56px}
.ucchips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-bottom:28px}
.ucchips label{cursor:pointer;display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border:1px solid rgba(255,255,255,0.14);border-radius:999px;font-size:14.5px;color:rgba(255,255,255,0.75)}
.ucchips label:hover{color:#FFFFFF;border-color:rgba(255,255,255,0.3)}
.ucw{font-size:12px;letter-spacing:0.04em;color:#8FD0FF}
.ucp{display:none}
.cwin{border:1px solid rgba(255,255,255,0.14);border-radius:14px;overflow:hidden;background:#0B1020;position:relative}
.cbar{position:relative;display:flex;align-items:center;gap:8px;height:46px;padding:0 18px;background:#0B1020}
.cbar i{width:12px;height:12px;border-radius:50%}
.curl{position:absolute;left:50%;transform:translateX(-50%);width:400px;max-width:50%;height:30px;line-height:30px;border:1px solid rgba(255,255,255,0.12);border-radius:8px;background:#05070D;font-size:13.5px;color:rgba(255,255,255,0.75);text-align:center}
.ucdots{display:flex;justify-content:center;gap:8px;margin-top:22px}
.ucd{cursor:pointer;width:8px;height:8px;border-radius:999px;background:#E3E6EA}
#uc0:checked~.ucstage .ucp0{display:block}#uc0:checked~.ucchips label[for=uc0]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc0:checked~.ucchips label[for=uc0] .ucw{color:#FFFFFF;opacity:0.8}#uc0:checked~.ucdots .ucd0{width:24px;background:#1E90FF}
#uc1:checked~.ucstage .ucp1{display:block}#uc1:checked~.ucchips label[for=uc1]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc1:checked~.ucchips label[for=uc1] .ucw{color:#FFFFFF;opacity:0.8}#uc1:checked~.ucdots .ucd1{width:24px;background:#1E90FF}
#uc2:checked~.ucstage .ucp2{display:block}#uc2:checked~.ucchips label[for=uc2]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc2:checked~.ucchips label[for=uc2] .ucw{color:#FFFFFF;opacity:0.8}#uc2:checked~.ucdots .ucd2{width:24px;background:#1E90FF}
#uc3:checked~.ucstage .ucp3{display:block}#uc3:checked~.ucchips label[for=uc3]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc3:checked~.ucchips label[for=uc3] .ucw{color:#FFFFFF;opacity:0.8}#uc3:checked~.ucdots .ucd3{width:24px;background:#1E90FF}
#uc4:checked~.ucstage .ucp4{display:block}#uc4:checked~.ucchips label[for=uc4]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc4:checked~.ucchips label[for=uc4] .ucw{color:#FFFFFF;opacity:0.8}#uc4:checked~.ucdots .ucd4{width:24px;background:#1E90FF}
#uc5:checked~.ucstage .ucp5{display:block}#uc5:checked~.ucchips label[for=uc5]{background:#1E90FF;border-color:#1E90FF;color:#FFFFFF}#uc5:checked~.ucchips label[for=uc5] .ucw{color:#FFFFFF;opacity:0.8}#uc5:checked~.ucdots .ucd5{width:24px;background:#1E90FF}
.wsec{background:#FFFFFF;color:#0F172B;border-top:1px solid #E3E6EA}
.wrap{max-width:1160px;margin:0 auto;padding:100px 24px}
.lbl{margin:0;font-size:13.5px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#1673D1}
.h2{margin:14px 0 0;font-size:36px;line-height:1.15;letter-spacing:-0.025em;font-weight:600;max-width:860px}
.lede{margin:16px 0 0;font-size:17px;line-height:1.6;color:#314158;max-width:760px}
a.more{color:#1673D1;font-size:16px;font-weight:500}a.more:hover{color:#0F5CA8}
.appgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;margin-top:36px}
.appchip{border:1px solid #E3E6EA;border-radius:10px;padding:12px 16px;font-size:16px;color:#0F172B}
.unsure{display:flex;flex-wrap:wrap;gap:24px;align-items:center;justify-content:space-between;margin-top:28px;border:1px solid #BBDDFF;background:#EFF7FF;border-radius:14px;padding:24px 28px}
.unsure>div{flex:1 1 480px}
.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;margin-top:40px}
.step{border-top:1px solid #E3E6EA;padding-top:22px}
.snum{margin:0;font-size:14px;font-weight:600;color:#1673D1}
.sh{margin:10px 0 0;font-size:20px;font-weight:600;letter-spacing:-0.01em;color:#0F172B}
.sb{margin:8px 0 0;font-size:16px;line-height:1.6;color:#314158}
.feat{display:flex;flex-wrap:wrap;gap:56px;align-items:center}
.wrap>.feat+.feat{margin-top:110px}
.feat.flip{flex-direction:row-reverse}
.ftext{flex:0 1 380px}
.fh{margin:12px 0 0;font-size:32px;line-height:1.15;letter-spacing:-0.025em;font-weight:600}
.fb{margin:14px 0 0;font-size:17px;line-height:1.6;color:#314158}
.costcard{border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF;padding:28px 30px}
.frow{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:14px 0;border-top:1px solid #E3E6EA;font-size:16px;color:#314158}
.frow b{font-weight:600;color:#0F172B}.frow b.big{font-size:32px;letter-spacing:-0.02em;color:#1673D1}
.chart{border:1px solid #E3E6EA;border-radius:14px;background:#FFFFFF;padding:24px 26px}
.legend{display:flex;gap:18px;font-size:13.5px;color:#314158;margin-bottom:12px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.brow{display:flex;align-items:center;gap:14px;padding:6px 0;border-top:1px solid #F1F5F9}
.bname{flex:0 0 220px;font-size:14px;color:#0F172B}.bname span{display:block;font-size:12.5px;color:#62748E}
.btrack{flex:1;height:16px;background:linear-gradient(90deg,transparent calc(83.33% - 1px),#0F172B calc(83.33% - 1px),#0F172B 83.33%,transparent 83.33%)}
.bbar{height:100%;border-radius:4px;background:#1E90FF}
.bval{flex:0 0 52px;text-align:right;font-size:12.5px;color:#62748E}
.safe{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin-top:40px}
.scard{border:1px solid #E3E6EA;border-radius:14px;padding:24px}
.scard .sh{margin:0}
.appchip{display:flex;align-items:center;gap:12px}.appchip svg{flex:none;color:#1673D1}.more-chip{color:#1673D1;border-color:#BBDDFF;background:#EFF7FF}
.topnav{display:flex;gap:26px;font-size:15px}.topnav a{color:rgba(255,255,255,0.75)}.topnav a:hover{color:#FFFFFF}
h1.hero{margin:24px auto 0;font-size:clamp(40px,6vw,68px);line-height:1.02;letter-spacing:-0.04em;font-weight:600;max-width:920px;text-wrap:balance}
.osline{margin:28px 0 0}
.osbtn{display:inline-block;padding:1px;border-radius:999px;background:#3A3D47;transition:background .2s}
.osbtn:hover{background:#6B6F7B}
.osin{display:inline-flex;align-items:center;gap:14px;height:64px;padding:0 28px;border-radius:999px;background:#0B0D16;color:#FFFFFF;font-size:clamp(20px,2.4vw,28px);font-weight:600;letter-spacing:-0.02em}
.ostag .osin{height:auto;padding:4px 14px;gap:8px;font-size:14px;font-weight:500;letter-spacing:0}.ostag .osstars{height:20px;padding:0 8px;font-size:12px}
.osgh{color:rgba(255,255,255,0.75);font-weight:500}
.osstars{display:inline-flex;align-items:center;height:36px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,0.08);font-size:16px;font-weight:500;color:rgba(255,255,255,0.85);font-variant-numeric:tabular-nums}
h2.big.meeth{max-width:none;font-size:clamp(40px,6vw,68px);line-height:1.02;letter-spacing:-0.04em;font-weight:600;margin-bottom:28px}
.worldband{background:#FFFFFF;max-width:1120px;margin:0 auto;padding:128px 24px;text-align:center}
.wbline{margin:0;font-size:clamp(30px,4.4vw,60px);line-height:1.08;letter-spacing:-0.04em;font-weight:600}
.wbstrong,.wbquiet{display:block;text-wrap:balance}.wbstrong{color:#0F172B}.wbquiet{color:#A3AEC2}.wbnext{margin-top:0.5em}
@media (max-width:640px){.worldband{padding:72px 20px}.osin{height:54px;padding:0 20px;gap:10px}.osgh{display:none}.ostag .osgh{display:inline}}
.erplead{margin:18px 0 0;max-width:760px;font-size:19px;line-height:1.6;color:#45556C}
#erp .safe{grid-template-columns:repeat(3,minmax(0,1fr))}@media(max-width:900px){#erp .safe{grid-template-columns:1fr}}
#erp .erpcard{display:flex;align-items:center;gap:14px;padding:22px 24px}#erp .erpcard svg{flex:none}#erp .erpwide{grid-column:1/-1;justify-content:center;flex-wrap:wrap;background:#F7FAFF;border-color:#BBDDFF}#erp .erpwide .sb{margin:0}



.erpby{margin:28px 0 0;font-size:16px;color:#62748E}
.foldb{position:relative;overflow:hidden}.foldb #top{position:relative;z-index:1;padding-bottom:56px !important}
.hgrid{position:relative;z-index:1;max-width:1168px;margin:0 auto;padding:0 24px 88px;display:grid;gap:72px}
.setline{margin:0 0 24px;text-align:center;color:#FFFFFF;font-size:clamp(28px,3vw,40px);line-height:1.1;font-weight:600;letter-spacing:-0.03em}
.hpair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px}
.hcol{margin:0;min-width:0}
.hwho{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:0 0 12px;font-size:17px;font-weight:600;color:#8FD0FF}.hwho.ai{color:#F0A58A}
.hwho small{font-size:14px;font-weight:400;color:rgba(255,255,255,0.62)}
.hcap{margin:16px 0 0;font-size:16px;line-height:1.55;color:rgba(255,255,255,0.72);text-wrap:pretty}
.hcap b{display:block;font-size:20px;font-weight:600;letter-spacing:-0.015em;color:#FFFFFF}
.heroshot-win{position:relative;border-radius:14px;overflow:hidden;background:#FFFFFF;box-shadow:0 0 0 1px rgba(255,255,255,0.14),0 24px 28px -8px rgba(0,0,0,0.65)}
.heroshot-win video,.hpop video{display:block;width:100%;aspect-ratio:2000/1250;background:#FFFFFF}
.macbar{position:relative;height:38px;box-sizing:border-box;display:flex;align-items:center;gap:8px;padding:0 14px;background:#F6F6F6;border-bottom:1px solid #E4E4E4}
.macbar i{width:12px;height:12px;border-radius:50%;background:#FF5F57}.macbar i:nth-child(2){background:#FEBC2E}.macbar i:nth-child(3){background:#28C840}
.macbar span{position:absolute;left:76px;right:76px;text-align:center;font-size:13px;color:#4A4A4A;white-space:nowrap;overflow:hidden}
.hopen{position:absolute;inset:0;z-index:1;width:100%;padding:0;border:0;border-radius:14px;background:transparent;cursor:zoom-in}
.hopen:focus-visible{outline:3px solid #1E90FF;outline-offset:-3px}
.hs-pause{position:absolute;top:7px;right:10px;z-index:2;display:flex;align-items:center;justify-content:center;width:26px;height:24px;padding:0;border:1px solid #DADADA;border-radius:6px;background:#FFFFFF;color:#4A4A4A;cursor:pointer}
.hs-pause .i-play,.hs-pause[aria-pressed=true] .i-pause{display:none}.hs-pause[aria-pressed=true] .i-play{display:block}
.hpop{width:min(1280px,calc(100vw - 48px),calc((100dvh - 86px) * 1.6));max-width:none;max-height:none;margin:auto;padding:0;border:0;border-radius:14px;overflow:hidden;background:#FFFFFF}
.hpop::backdrop{background:rgba(3,5,10,0.82)}
.hclose{position:absolute;top:5px;right:8px;display:flex;align-items:center;justify-content:center;width:32px;height:28px;padding:0;border:0;border-radius:6px;background:transparent;color:#4A4A4A;cursor:pointer}
.hclose:hover{background:#E6E6E6}.hclose:focus-visible{outline:2px solid #1E90FF}
html:has(.hpop[open]){overflow:hidden}
@media (max-width:799px){.hpair{grid-template-columns:minmax(0,1fr);gap:40px}}
@media (max-width:560px){.hgrid{padding:0 12px 56px;gap:56px}.setline{margin-bottom:16px}.heroshot-win .macbar{height:28px}.heroshot-win .macbar i{width:9px;height:9px}.heroshot-win .macbar span{font-size:11px}.heroshot-win .hs-pause{top:2px}.hpop{width:calc(100vw - 16px)}}
.dlbar{display:flex;align-items:center;gap:6px;height:30px;padding:0 12px;background:#0B1020;border-bottom:1px solid rgba(255,255,255,0.1)}
.dlbar i{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,0.22)}.dlbar span{margin-left:8px;font-size:12px;color:rgba(255,255,255,0.6)}
.waylead{margin:20px auto 0;max-width:720px;font-size:19px;line-height:1.6;color:#45556C}
h2.big{margin:0 auto;font-size:clamp(32px,4.4vw,52px);line-height:1.05;letter-spacing:-0.035em;font-weight:600;max-width:900px;text-wrap:balance}
h2.final{margin:0;font-size:clamp(44px,7vw,84px);line-height:1;letter-spacing:-0.045em;font-weight:600;max-width:1050px;text-wrap:balance}
.stat{padding:20px 12px}.stat+.stat{border-left:1px solid rgba(255,255,255,0.1)}
.stat dt{font-size:24px;font-weight:600;letter-spacing:-0.02em;color:#FFFFFF}.stat dd{margin:4px 0 0;font-size:14.5px;color:#8FD0FF}
.cwin img{border-top:1px solid rgba(255,255,255,0.08)}
a:focus-visible,label:focus-visible,button:focus-visible{outline:2px solid #8FD0FF;outline-offset:2px}
@media(max-width:900px){.topnav{display:none}}
.sgrid{margin:0 auto;max-width:1040px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));border-bottom:1px solid rgba(255,255,255,0.1)}
.sgrp+.sgrp{border-left:1px solid rgba(255,255,255,0.1)}
.sg{margin:0;padding:18px 12px 0;font-size:13.5px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:rgba(255,255,255,0.55)}
.srow{margin:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.srow .stat{padding:8px 12px 20px}
@media(max-width:600px){.sgrp+.sgrp{border-left:0;border-top:1px solid rgba(255,255,255,0.1)}.srow .stat+.stat{border-top:0;border-left:1px solid rgba(255,255,255,0.1)}.srow .stat dt{font-size:20px}}
@media(max-width:600px){.wrap{padding:72px 18px}.stat+.stat{border-left:0;border-top:1px solid rgba(255,255,255,0.1)}.curl{width:auto;max-width:60%;font-size:12px}.bname{flex-basis:140px}.method{margin-top:56px}}
.opstabs{flex-wrap:wrap;max-width:100%}
.wayhead{margin-top:110px;padding:56px 32px 52px;border:1px solid #BBDDFF;border-radius:24px;text-align:center;background:radial-gradient(60% 120% at 50% 0%,rgba(30,144,255,0.14),transparent 70%),linear-gradient(180deg,#F5FAFF,#FFFFFF)}
.waynum{display:inline-flex;width:60px;height:60px;border-radius:18px;align-items:center;justify-content:center;background:linear-gradient(135deg,#FF1E46 0%,#7C5CFF 50%,#1E90FF 100%);color:#FFFFFF;font-size:24px;font-weight:700;letter-spacing:-0.02em;box-shadow:0 12px 30px rgba(30,144,255,0.25)}
.wayh{margin:20px 0 0;font-size:clamp(40px,5.6vw,64px);line-height:1.02;letter-spacing:-0.04em;font-weight:600;color:#0F172B}
.waysub{margin:12px 0 0;font-size:clamp(20px,2.6vw,28px);line-height:1.25;font-weight:500;letter-spacing:-0.02em}
.wayhead .mbody{max-width:680px;margin:18px auto 0}
.way{margin-top:64px}.way .mshot{flex:1 1 560px;min-width:0;position:relative}
.twoway{margin-top:88px;padding-top:48px;border-top:1px solid #E3E6EA}
.twogrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:28px;margin-top:28px}
.twogrid .sb{margin-bottom:16px}
.waychips{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:26px}
.waychip{display:inline-flex;align-items:center;gap:10px;padding:10px 18px;border:1px solid #E3E6EA;border-radius:999px;background:#FFFFFF;font-size:16px;font-weight:500;color:#0F172B;box-shadow:0 4px 14px rgba(15,23,43,0.05)}
.waychip svg{flex:none}
.wayname{display:flex;align-items:center;gap:10px}.wayname svg{flex:none}
#apps .waychips{margin-top:28px}.phase{margin:0 0 6px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#1673D1}
.anyai{display:flex;gap:18px;align-items:flex-start;margin-top:40px;padding:24px 28px;border:1px dashed #BBDDFF;border-radius:16px;background:#F7FAFF}.anyai svg{flex:none;margin-top:2px}.anyai .sh{margin:0}.anyai .sb{margin:4px 0 0}
.appgrid{grid-auto-rows:1fr}.appgrid .appchip{box-sizing:border-box;height:100%;min-height:72px}`;
