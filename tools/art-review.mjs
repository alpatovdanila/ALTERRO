import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { play } from './harness.mjs';

// Render the actual game at a fixed simulation tick in each room. The
// inspector pose uses the same scene, lighting and postprocessing stack.
const rooms = [
  ['Crash Site', 5, 321, 'Hatchback', -2.9, 2.9, 5.7],
  ['Debris Field', 6.5, 146, 'DropBell', -2, 2.4, 4.6],
  ['Hull Breach', 2.52, 98, 'AirCart', -2, 2.1, 3.6],
  ['Cargo Hold', 6, 116, 'LiftTruck', 0.3, 2.4, 5.1],
  ['Ruptured Hold', 4.2, 129, 'CryoCrate', -2, 2.4, 4.6],
  ['Crew Quarters', 4.49, 96, 'KitBag', 1.4, 2, 3.4],
  ['Mess Hall', 2.17, 109, 'TeaUrn', 1.7, 1.8, 3.7],
  ['Hydroponics', 5.92, 96, 'Heliotrope', 1.6, 3.6, 4.2],
  ['Engine Room', 1.42, 119, 'Governor', -1.6, 2.9, 4],
  ['Turbine Bay', 6.82, 129, 'Impeller', 1.2, 1.44, 3.8],
  ['Cooling Loop', 2.9, 76, 'Chiller', 2.7, 2.1, 4.6],
  ['Reactor Hall', -2.35, 117, 'LeadCase', -1.7, 2.8, 4.8],
  ['Bridge', 0.42, 116, 'Globe', -2.1, 2.6, 4.6],
  ['Fire Control', 2, 65, 'HotRound', -4.4, 2.6, 3.6],
  ['Foundry Dock', 1, 159, 'LoadClaw', -2.1, 0.2, 4.8],
];
// Sight lines through the set, including the space above the combat camera.
const inside = [
  [0, 1.8, 14, 1, 3, -12],
  [-7.3, 3.2, 13.35, -2.9, 0.51, 9.6],
  [-8, 2.1, -0.87, -12.25, 1.63, -3],
  [1, 2.2, -1, -2.81, 3.8, -10.65],
  [-4.7, 2.68, -6.23, -6.7, 1.08, -10.7],
  [0, 1.6, 10, -7, 1.4, 5.5],
  [0, 2.3, 1, -5.22, 0.96, -7.7],
  [3.8, 1.42, 12.26, 6.24, 9.41, -14.55],
  [3.4, 2.3, 8, 1.83, 1.4, 4.5],
  [1, 3.8, 6, 3.82, 0, 2.78],
  [3, 2.3, 4, 0, 0.7, -1],
  [2.4, 2.4, 3.6, 0, 2, -7],
  [1.8, 2.25, 3, 0, 2, -10],
  [6.1, 2.56, -2.2, 11.57, 1.3, 0.34],
  [4, 2.7, -8, 8.9, 1.55, -13.27],
];
const brief = await readFile('docs/v3.5-aftermath.md', 'utf8');
const stories = brief
  .split(/^## /m)
  .slice(1, rooms.length + 1)
  .map((part, i) => {
    const [title, intro, a, b, palette] = part.trim().split(/\r?\n/).filter(Boolean);
    if (!title.includes(rooms[i][0]) || !a.startsWith('* ') || !b.startsWith('* ') || !palette)
      throw Error('Check the room brief for ' + rooms[i][0]);
    return [title.split(' — ')[1], intro, a.slice(2), b.slice(2), palette];
  });
const folder = 'shots/v3.5-review';
await mkdir(folder, { recursive: true });
async function capture(p) {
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
    await p.evaluate(([asset, dx, dy, dz]) => {
      const { stage: s } = window.__alterro;
      const parts = s.roomGroup.getObjectsByProperty('name', asset);
      const mesh = parts.at(asset === 'KitBag' || asset === 'LeadCase' ? -1 : 0);
      if (!mesh) throw Error('Missing focal prop ' + asset);
      mesh.geometry.computeBoundingBox();
      const target = mesh.localToWorld(mesh.geometry.boundingBox.getCenter(mesh.position.clone()));
      s.camera.position.copy(target);
      s.camera.position.x += dx;
      s.camera.position.y += dy;
      s.camera.position.z += dz;
      s.camera.lookAt(target);
      s.render();
    }, rooms[index].slice(3));
    await p.screenshot({ path: folder + '/' + n + '-detail.png' });
    await p.evaluate(([x, y, z, tx, ty, tz]) => {
      const { stage: s } = window.__alterro;
      s.camera.position.set(x, y, z);
      s.camera.lookAt(tx, ty, tz);
      s.render();
    }, inside[index]);
    await p.screenshot({ path: folder + '/' + n + '-inside.png' });
    await p.evaluate(() => (document.getElementById('hud').style.visibility = ''));
    console.log(n, name);
  }
  if ((await p.evaluate(() => window.compiles)) !== shaderCount)
    throw Error('A shader compiled during capture');
}

if (!process.argv.includes('--gallery-only')) await play({ width: 1600, height: 900 }, true, capture);

// Keep any previous captures intact. The optional comparison is available
// locally if a v3 capture exists for every room and both matching views.
const files = (path, suffixes) =>
  Promise.all(rooms.flatMap((_, i) => suffixes.map((s) => access(path + '/' + (i + 1) + s + '.png'))));
const [, compare] = await Promise.all([
  files(folder, ['', '-plan', '-inside', '-detail']),
  files('shots/v3-review', ['', '-plan']).then(
    () => true,
    () => false,
  ),
]);

await writeFile(
  folder + '/index.html',
  `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Alterro v3.5 · Aftermath</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0e12;color:#e7e5df;font:16px system-ui}
main{max-width:1800px;margin:auto;padding:2vw 3vw}header,nav,footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
header{margin-bottom:18px}strong{font-size:13px;color:#edab6f;letter-spacing:.18em}
h1{font-size:clamp(20px,3vw,34px);line-height:1;margin:4px auto 4px 20px}
button{color:inherit;background:#1a2026;font:600 14px system-ui;cursor:pointer;padding:11px 15px;border:1px solid #343943}
button:hover{border-color:#edab6f}button[aria-pressed=true]{background:#e8ae76;color:#100e0b}
img{display:block;width:100%;height:min(73vh,53vw);object-fit:contain;background:#06080b}
figure{margin:0;position:relative}#pair{display:flex;gap:6px}figure{flex:1;min-width:0}
#pair.split img{height:min(71vh,46vw)}#pair.split.combat img{height:min(71vh,26vw)}
figcaption{display:none}.split figcaption{display:block;font:bold 12px system-ui;letter-spacing:.18em;color:#edab6f;margin:0 0 8px}
@media(max-width:820px){#pair.split{display:block}#pair.split img,#pair.split.combat img{height:51vw;margin-bottom:12px}#pair.split:not(.combat) img{height:69vw}}
nav{margin:16px 0 12px}nav button{flex:auto;padding:10px;font-variant-numeric:tabular-nums}
footer{color:#a5afb8;font-size:13px}a{color:#e8ae76;margin-left:auto}
article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(345px,100%),1fr));gap:1.6em;margin-top:22px;border-top:1px solid #343943;padding:22px 0;line-height:1.55;color:#b9c3cf}
h2{color:#edab6f;margin:0 0 .4em;font-size:20px}p{margin:0 0 .6em}
</style>
<main><header><strong>ALTERRO / V3.5</strong><h1></h1>
<button id="play">Combat</button><button id="plan">Overhead</button><button id="inside">Inside</button><button id="detail">Detail</button>
<button id="compare" ${compare ? '' : 'hidden'}>Compare v3</button></header>
<div id="pair"><figure hidden id="before"><figcaption>V3 · ARCHIVE</figcaption><img alt="Earlier capture"></figure>
<figure><figcaption>V3.5 · AFTERMATH</figcaption><img id="current" alt="Room capture"></figure></div><nav aria-label="Rooms"></nav>
<footer>Use the arrow keys to change rooms and Space to switch views.<a>Open full image</a></footer>
<article><section><h2 id="story"></h2><p></p></section><section><h2>Clues</h2><p></p><p></p></section><section><h2>Art direction</h2><p></p></section></article></main>
<script>
const rooms=${JSON.stringify(rooms.map((r) => r[0]))}, get=q=>document.querySelector(q);
const views=['play','plan','inside','detail'];
const stories=${JSON.stringify(stories)};
let room=1,view=0,split=false;
function select(n,mode=view){
  room=(n+14)%15+1;view=mode;
  get('h1').textContent=String(room).padStart(2,'0')+' / '+rooms[room-1];
  if(view>1)split=false;
  get('#current').alt=rooms[room-1]+' '+views[view];
  document.querySelectorAll('#story, article p').forEach((el,i)=>el.textContent=stories[room-1][i]);
  const file=room+(view?'-'+views[view]:'')+'.png';
  get('a').href=get('#current').src=file;
  get('#pair').className=split?(view?'split':'split combat'):'';
  get('#before').hidden=!split;
  get('#compare').setAttribute('aria-pressed',split);
  if(split)get('#before img').src='../v3-review/'+file;
  views.forEach((v,i)=>get('#'+v).setAttribute('aria-pressed',view===i));
  document.querySelectorAll('nav button').forEach((el,i)=>el.setAttribute('aria-pressed',i===room-1));
}
rooms.forEach((name,i)=>{
  const b=document.createElement('button');b.textContent=String(i+1).padStart(2,'0');b.title=name;
  b.onclick=()=>select(i+1);get('nav').append(b);
});
views.forEach((v,i)=>get('#'+v).onclick=()=>select(room,i));
get('#compare').onclick=()=>{split=!split;select(room,view>1?0:view)};
document.addEventListener('keydown',e=>{
  if(e.key==='ArrowRight')select(room+1);
  if(e.key==='ArrowLeft')select(room-1);
  if(e.code==='Space'){e.preventDefault();select(room,(view+1)%views.length)}
});
select(1);
</script></html>`,
);
console.log(folder + '/index.html');
