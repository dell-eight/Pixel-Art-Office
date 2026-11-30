// Synthesize the house sound-effect kit into the work folder (no downloads, no licensing).
// There is deliberately NO background-music generator: the series decision is "no music bed".
//   node audio.mjs <edit.json>
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
process.chdir(cfg.workDir);

const SR = 48000;
const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
const syn = (name, expr, d, post = "anull") =>
  ff(["-f", "lavfi", "-i", `aevalsrc='${expr}':d=${d}:s=${SR}`, "-af", post, "-ar", String(SR), "-ac", "2", name]);
const noise = (name, d, color, filters) =>
  ff(["-f", "lavfi", "-i", `anoisesrc=d=${d}:c=${color}:r=${SR}:a=0.9`, "-af", filters, "-ar", String(SR), "-ac", "2", name]);

// riser into a reveal
noise("sfx_riser.wav", 1.1, "pink",
  "highpass=f=450,lowpass=f=7500,tremolo=f=11:d=0.25,volume='pow(t/1.1,2.2)':eval=frame,afade=t=out:st=1.06:d=0.04");
// wipe / slice whoosh
noise("sfx_whoosh.wav", 1.0, "pink",
  "highpass=f=250,lowpass=f=6500,volume='sin(PI*min(1,t/1.0))^2':eval=frame,afade=t=in:d=0.25:curve=exp,afade=t=out:st=0.55:d=0.45,aecho=0.7:0.5:70:0.25");
// mechanical click + thunk (levers, latches, buttons)
syn("sfx_click.wav", "0.9*sin(2*PI*2400*t)*exp(-t*110)+0.55*(random(0)*2-1)*exp(-t*260)+0.7*sin(2*PI*150*t)*exp(-t*35)", 0.4);
// low hit / water dump / opening boom
syn("sfx_whump.wav", "0.9*sin(2*PI*(95-40*t)*t)*exp(-t*7)+0.25*(random(0)*2-1)*exp(-t*12)", 0.9, "lowpass=f=900");
// rushing water bed (7.4 s) - trim/extend by editing the duration here if a beat is longer
noise("sfx_rush1.wav", 7.4, "pink",
  "highpass=f=380,lowpass=f=5200,tremolo=f=9:d=0.30,tremolo=f=2.3:d=0.25,volume='min(1,t/0.7)*min(1,(7.4-t)/1.3)*(0.75+0.25*sin(2*PI*t/3.7))':eval=frame");
// jet / hiss
noise("sfx_jet.wav", 1.0, "white",
  "highpass=f=2500,lowpass=f=9000,volume='min(1,t/0.1)*min(1,(1.0-t)/0.5)':eval=frame,tremolo=f=18:d=0.25");
// filling bed, rising (5 s)
noise("sfx_fill.wav", 5.0, "pink",
  "highpass=f=300,lowpass=f=3200,tremolo=f=5:d=0.35,volume='(0.25+0.55*t/5.0)*min(1,t/0.4)*min(1,(5.0-t)/0.5)':eval=frame");
// deep gulping suction (5 s) - the payoff sound
syn("sfx_gulp.wav",
  "(0.9*sin(2*PI*(80+45*pow(0.5+0.5*sin(2*PI*3.4*t-1.6),2))*t)*pow(0.5+0.5*sin(2*PI*3.4*t-1.2),2)" +
  "+0.35*(random(0)*2-1)*pow(0.5+0.5*sin(2*PI*3.4*t-0.9),3))*min(1,t/0.7)*min(1,(5.0-t)/1.6)", 5.0, "lowpass=f=1400");
// gurgle + air break
noise("sfx_gurgle.wav", 1.3, "pink",
  "highpass=f=300,lowpass=f=1900,tremolo=f=17:d=0.7,volume='exp(-t*2.4)':eval=frame,aecho=0.6:0.5:45:0.3");
noise("sfx_air.wav", 0.5, "white",
  "highpass=f=2200,lowpass=f=8000,volume='min(1,t/0.03)*exp(-t*9)':eval=frame");
// drips + trickle (5.6 s)
syn("sfx_drips.wav",
  "(sin(2*PI*(1500+900*exp(-(t-0.5)*25))*(t-0.5))*exp(-(t-0.5)*22)*gt(t,0.5)" +
  "+sin(2*PI*(1250+800*exp(-(t-2.4)*25))*(t-2.4))*exp(-(t-2.4)*22)*gt(t,2.4)" +
  "+sin(2*PI*(1400+700*exp(-(t-4.3)*25))*(t-4.3))*exp(-(t-4.3)*22)*gt(t,4.3))*0.5", 5.6);
noise("sfx_trickle.wav", 5.6, "white",
  "highpass=f=2600,lowpass=f=7500,tremolo=f=7:d=0.6,volume='0.55*exp(-t*0.55)*min(1,t/0.3)':eval=frame");
// seal thunk, end-card ding
syn("sfx_thunk.wav", "0.95*sin(2*PI*(70-20*t)*t)*exp(-t*9)+0.35*(random(0)*2-1)*exp(-t*70)", 0.7, "lowpass=f=700");
syn("sfx_ding.wav", "(0.5*sin(2*PI*880*t)+0.3*sin(2*PI*1320*t)+0.15*sin(2*PI*1760*t))*exp(-t*3.2)*min(1,t/0.005)", 1.6);

console.log("SFX kit built in", cfg.workDir);
