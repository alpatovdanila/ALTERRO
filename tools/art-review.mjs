import { mkdir, writeFile } from 'node:fs/promises';
import { play } from './harness.mjs';

// Render the actual game at a fixed simulation tick in each room. The
// inspector pose uses the same scene, lighting and postprocessing stack.
const rooms = [
  ['Crash site', 5, 321],
  ['Debris field', 3.3, 146],
  ['Breach', 2.52, 98],
  ['Cargo hold', 3, 116],
  ['Damaged hold', -2.1, 129],
  ['Crew quarters', 4.49, 88],
  ['Mess hall', 2.17, 109],
  ['Hydroponics', 5.92, 96],
  ['Engine row', 1.42, 119],
  ['Deep engines', 6.82, 129],
  ['Cooling circuit', 2.9, 76],
  ['Reactor hall', -2.1, 117],
  ['Bridge', 0.42, 116],
  ['Fire control', 2, 96],
  ['Foundry', 1, 159],
];
const folder = 'shots/v3-review';
await mkdir(folder, { recursive: true });
await play({ width: 1600, height: 900 }, true, async (p) => {
  await p.evaluate(() => {
    const a = window.__alterro;
    a.step(160);
    a.beginRun('overload', 'runandgun', 65318, 'hard');
    document.getElementById('announce').style.display = 'none';
  });
  const shaderCount = await p.evaluate(() => window.compiles);
  for (const [index, [name, z, ticks]] of rooms.entries()) {
    const n = index + 1;
    await p.evaluate(
      ([n, z, ticks]) => {
        const a = window.__alterro,
          g = a.game;
        if (n !== 1) g.loadRoom(n, false);
        g.invulnT = 90;
        const blocked = (t) => g.obstacles.some((o) => Math.hypot(o.x, o.z - t) < o.r + 0.64);
        const focus = [0, 0.85, -0.85, 1.8, -1.8, 3, -3].map((d) => d + z).find((t) => !blocked(t));
        if (focus === undefined) throw Error('Inspection point obstructed in room ' + n);
        g.playerPos.set(0, 0, focus);
        a.stage.snapCamera(focus);
        a.step(ticks);
        if (a.mode !== 'active') throw Error('Expected active combat in room ' + n);
      },
      [n, z, ticks],
    );
    await p.screenshot({ path: folder + '/' + n + '.png' });
    await p.evaluate(() => {
      const s = window.__alterro.stage,
        c = s.camera;
      const h = 17.8 / Math.tan((c.fov * Math.PI) / 360);
      c.position.set(0, h, h * 0.31);
      c.lookAt(0, 0, 0);
      document.getElementById('hud').style.visibility = 'hidden';
      s.render();
    });
    await p.screenshot({
      path: folder + '/' + n + '-plan.png',
      clip: { x: 350, y: 0, width: 900, height: 900 },
    });
    await p.evaluate(() => (document.getElementById('hud').style.visibility = ''));
    console.log(n, name);
  }
  if ((await p.evaluate(() => window.compiles)) !== shaderCount)
    throw Error('A shader compiled during capture');
});

await writeFile(
  folder + '/index.html',
  `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Alterro v3 · Art review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0e12;color:#e7e5df;font:16px system-ui}
main{max-width:1800px;margin:auto;padding:2vw 3vw}header,nav,footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
header{margin-bottom:18px}strong{font-size:13px;color:#edab6f;letter-spacing:.18em}
h1{font-size:clamp(20px,3vw,34px);line-height:1;margin:4px auto 4px 20px}
button{color:inherit;background:#1a2026;font:600 14px system-ui;cursor:pointer;padding:11px 15px;border:1px solid #343943}
button:hover{border-color:#edab6f}button[aria-pressed=true]{background:#e8ae76;color:#100e0b}
img{display:block;width:100%;height:min(73vh,53vw);object-fit:contain;background:#06080b}
nav{margin:16px 0 12px}nav button{flex:auto;padding:10px;font-variant-numeric:tabular-nums}
footer{color:#a5afb8;font-size:13px}a{color:#e8ae76;margin-left:auto}
</style>
<main><header><strong>ALTERRO / V3</strong><h1></h1>
<button id="play">Combat</button><button id="plan">Overhead</button></header>
<img alt="Room capture"><nav aria-label="Rooms"></nav>
<footer>Use the arrow keys to change rooms and Space to switch views.<a>Open full image</a></footer></main>
<script>
const rooms=${JSON.stringify(rooms.map((r) => r[0]))}, get=q=>document.querySelector(q);
let room=1,plan=false;
function select(n,mode=plan){
  room=(n+14)%15+1;plan=mode;
  get('h1').textContent=String(room).padStart(2,'0')+' / '+rooms[room-1];
  get('img').alt=rooms[room-1]+(plan?' overhead':' in combat');
  get('a').href=get('img').src=room+(plan?'-plan':'')+'.png';
  get('#plan').setAttribute('aria-pressed',plan);
  get('#play').setAttribute('aria-pressed',!plan);
  document.querySelectorAll('nav button').forEach((el,i)=>el.setAttribute('aria-pressed',i===room-1));
}
rooms.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=String(i+1).padStart(2,'0');b.title=name;
  b.onclick=()=>select(i+1);get('nav').append(b);
});
get('#plan').onclick=()=>select(room,true);
get('#play').onclick=()=>select(room,false);
document.addEventListener('keydown',e=>{
  if(e.key==='ArrowRight')select(room+1);
  if(e.key==='ArrowLeft')select(room-1);
  if(e.code==='Space'){e.preventDefault();select(room,!plan)}
});
select(1);
</script></html>`,
);
console.log(folder + '/index.html');
