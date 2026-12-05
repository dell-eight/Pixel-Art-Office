// Pocket Engineer thumbnail (see pocket_engineer_thumbnail_design_guide): a dedicated composition built from the FILM'S OWN drawing
// code, so the object, proportions, materials and mechanism are exactly the video's. Charcoal ground (#171B22), bigger subject,
// no captions / labels / scope / progress bar, a 2-5 word title (white, ONE orange word), optional orange glow on the key part.
// No image-generation service.
//
//   node reel-thumb.mjs <film folder> <opts.json> [out.png = <film folder>/thumbnail.png]
//     opts: { t, zoom=1.3, dy=0, dx=0 (camera shift; negative moves the subject left), glow:[x,y]?, words:["NOISE","ERASES","NOISE?"], orange:1, titleY=330 }
//     Title AND subject must sit in the grid-safe band y 300-1620: profile grids show only the 3:4 / 4:5 centre of the cover.
//   node reel-thumb.mjs <film folder> --probe <outDir> <t1> <t2> ...     contact frames (no title) to choose t, zoom, glow
//
// Pick t at a moment where the cutaway and the key part show, away from part-label pills (those are drawn as shapes) and dissolves.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { createRequire } from 'node:module';
const args = process.argv.slice(2), dir = args[0], probe = args[1] === '--probe';
const o = probe ? { probeDir: args[2], times: args.slice(3).map(Number) } : JSON.parse(fs.readFileSync(args[1], 'utf8'));
const out = probe ? null : (args[2] || path.join(dir, 'thumbnail.png'));
const LIB = process.env.LEMO_LIB || path.join(process.env.HOME || process.env.USERPROFILE, 'lemo-opuscar');
const { chromium } = createRequire(path.join(LIB, 'package.json'))('playwright-core');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ttf': 'font/ttf' };
const srv = http.createServer((q, r) => { const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; r.end(); return; }
    if (f.endsWith('index.html')) d = Buffer.from(d.toString().replace(/AIR = '#[0-9A-Fa-f]{6}'/, "AIR = '#168BFF'"));   // guide palette: electric blue for sound / air
    r.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(d); }); });
await new Promise(r => srv.listen(0, r));
const exe = process.env.PLAYWRIGHT_CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe }); const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
page.on('pageerror', e => console.error('PAGE ERROR', e.message));
await page.goto(`http://localhost:${srv.address().port}/index.html`); await page.waitForFunction(() => window.READY === true, null, { timeout: 60000 });

// 1. strip everything that is not the machine, 2. charcoal ground, 3. camera zoom: all by overriding the film's own functions
await page.evaluate(o => {
  window.NO_LABELS = true;   // pages built on the studio shell: no part-label pills (older pages ignore this flag)
  const proto = CanvasRenderingContext2D.prototype, fill = proto.fillText, stroke = proto.strokeText, fr = proto.fillRect;
  window.__txt = { fill, stroke }; let on = false; window.__allowText = v => { on = v; };
  proto.fillText = function (...a) { if (on) fill.apply(this, a); }; proto.strokeText = function (...a) { if (on) stroke.apply(this, a); };   // no captions, hooks, labels
  proto.fillRect = function (x, y, w, h) { if (y === 118 && h <= 8 && w <= 1080) return; return fr.apply(this, arguments); };               // no progress bar
  const z = o.zoom ?? 1.3, dy = o.dy ?? 0, dx = o.dx ?? 0, ctx0 = document.querySelector('canvas').getContext('2d');
  // painted in screen space: films that call ground() inside their camera transform would otherwise leave the old frame at the edges
  const charcoal = c => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); const gr = c.createRadialGradient(540, 1000, 80, 540, 1000, 1300); gr.addColorStop(0, '#2B343E'); gr.addColorStop(.55, '#1D232B'); gr.addColorStop(1, '#171B22'); c.fillStyle = gr; c.fillRect(0, 0, 1080, 1920); c.restore(); };
  const set = (n, f) => { try { eval(`${n} = f`); } catch (e) { } };
  const has = n => { try { return typeof eval(n) === 'function'; } catch (e) { return false; } };
  if (has('scope')) set('scope', () => {});
  if (has('overlays')) set('overlays', () => {});
  if (has('ground')) set('ground', () => charcoal(ctx0));
  if (has('bg')) set('bg', c => charcoal(c));
  if (has('camAt')) { const f0 = eval('camAt'); set('camAt', (i, t) => { const [x, y, s] = f0(i, t); return [x - dx, y - dy, s * z]; }); }      // shot-based films
  else if (has('cam')) { const f0 = eval('cam'); set('cam', t => { const [x, y, s] = f0(t); return [x - dx, y - dy, s * z]; }); }               // headphones, jack
  else if (has('camFor')) { const f0 = eval('camFor'); set('camFor', (k, t) => { const c = f0(k, t); return { ...c, cx: c.cx - dx, cy: c.cy - dy, s: c.s * z }; }); }   // tape measure v2 ({cx,cy,s}; extra fields such as E kept)
  if (has('renderScene')) { const f0 = eval('renderScene'); set('renderScene', (t, v, m) => f0(t, [v[0] - dx, v[1] - dy, v[2] * z, (v[3] || 1010)], m)); }   // kettle
}, o);

const cv = page.locator('canvas').first();
if (probe) {
  fs.mkdirSync(o.probeDir, { recursive: true });
  for (const t of o.times) { await page.evaluate(t => window.render(t), t); await cv.screenshot({ path: path.join(o.probeDir, `t${t}.png`) }); }
} else {
  await page.evaluate(o => {
    window.render(o.t); const g = document.querySelector('canvas').getContext('2d');
    if (o.glow) { const [gx, gy] = o.glow, gr = g.createRadialGradient(gx, gy, 10, gx, gy, 260); gr.addColorStop(0, 'rgba(255,90,31,.9)'); gr.addColorStop(.25, 'rgba(255,90,31,.6)'); gr.addColorStop(1, 'rgba(255,90,31,0)');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(0, 0, 1080, 1920); g.globalCompositeOperation = 'source-over'; }   // key part glow
    window.__allowText(true);   // title: 2-5 words, white, one orange word, kept clear of the mechanism
    const words = o.words, lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)), words.slice(Math.ceil(words.length / 2))] : words.map(w => [w]);
    const wid = (l, s) => { g.font = `800 ${s}px Mont`; return g.measureText(l.join(' ')).width; };
    let size = 170; while (size > 60 && Math.max(...lines.map(l => wid(l, size))) > 900) size -= 4;
    // grid-safe: profile grids crop a 9:16 cover to its centre (IG / TikTok 3:4 = y 240-1680, FB feed 4:5 = y 285-1635),
    // so the title starts inside that band, never in the top 285 px
    let idx = 0; const y0 = o.titleY ?? 330;
    lines.forEach((l, li) => { g.font = `800 ${size}px Mont`; g.textBaseline = 'top'; g.textAlign = 'left'; g.lineJoin = 'round';
      const sp = g.measureText(' ').width; let x = (1080 - wid(l, size)) / 2; const y = y0 + li * size * 1.06;
      for (const w of l) { g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowOffsetY = 8; g.lineWidth = 18; g.strokeStyle = '#000'; g.strokeText(w, x, y);
        g.shadowColor = 'transparent'; g.fillStyle = idx === o.orange ? '#FF5A1F' : '#F4F4F0'; g.fillText(w, x, y); x += g.measureText(w).width + sp; idx++; } });
  }, o);
  await cv.screenshot({ path: out }); console.log('wrote', out);
}
await browser.close(); srv.close();
