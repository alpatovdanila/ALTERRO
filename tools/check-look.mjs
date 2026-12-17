import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { play } from './harness.mjs';

const dir = 'shots/look-review';
await mkdir(dir, { recursive: true });
const variants = ['a', 'try-side', 'try-unfilled', 'try-matte', 'try-contrast', 'try-depth'];
const views = ['Street', 'Hatchback', 'StreetBin', 'Hydroponics', 'Mess', 'Engine', 'Breach'];
const viewport = { width: 1440, height: 810 };
await play(
  viewport,
  true,
  async (p) => {
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(-1100));
    });
    const initial = await p.evaluate(() => {
      const a = window.__alterro;
      a.step(160);
      a.beginRun('overload', 'runandgun', 65318, 'hard');
      const g = a.game,
        s = a.stage;
      g.invulnT = 90;
      g.playerPos.set(0, 0, 5);
      s.snapCamera(5);
      a.step(65);
      const props = ['StreetBin', 'Hatchback'].map((name) => {
        const o = s.roomGroup.getObjectByName(name);
        return { name, receives: o.receiveShadow, casts: o.castShadow, cached: s.fixedCasters.has(o) };
      });
      return { props, shaders: window.compiles };
    });
    for (const x of initial.props) assert(x.receives && x.casts && x.cached, x.name);
    const scene = () =>
      p.evaluate(() => {
        const a = window.__alterro;
        return [a.game.stats2.timeSec, ...a.stage.camera.position.toArray()];
      });
    const click = async (id) =>
      p.evaluate((id) => {
        document.querySelector('#look-' + id).click();
        window.__alterro.step(2);
      }, id);
    for (const name of views) {
      const room = { Hydroponics: 8, Mess: 7, Engine: 9, Breach: 3 }[name];
      if (room)
        await p.evaluate((n) => {
          const a = window.__alterro;
          a.game.loadRoom(n, false);
          a.game.invulnT = 90;
          a.game.playerPos.set(0, 0, 4);
          a.stage.snapCamera(4);
          a.step(45);
        }, room);
      if (name === 'StreetBin' || name === 'Hatchback')
        await p.evaluate((name) => {
          const s = window.__alterro.stage,
            o = s.roomGroup.getObjectByName(name);
          o.geometry.computeBoundingBox();
          const centre = o.localToWorld(o.geometry.boundingBox.getCenter(o.position.clone()));
          s.camera.position.copy(centre);
          const offset = name === 'StreetBin' ? [2.36, 1.56, 2.52] : [-2.9, 2.9, 5.7];
          s.camera.position.add(o.position.clone().set(...offset));
          s.camera.lookAt(centre);
          s.render();
        }, name);
      const pose = await scene();
      await p.keyboard.press('F4');
      assert.equal(await p.locator('#look-b').getAttribute('aria-pressed'), 'true');
      assert.equal(await p.inputValue('#look-ambient'), '0');
      assert.equal(await p.inputValue('#look-indirect'), '0.3');
      assert.equal(await p.inputValue('#look-specular'), '1');
      let reference;
      for (const id of [...variants, 'a']) {
        await click(id);
        if (name === 'Street' && id === 'try-depth') await p.screenshot({ path: dir + '/panel.png' });
        const data = await p.evaluate(() => {
          const s = window.__alterro.stage;
          s.render();
          return s.renderer.domElement.toDataURL('image/png').split(',')[1];
        });
        const image = Buffer.from(data, 'base64');
        if (!reference) reference = image;
        else if (id === 'a') {
          if (!image.equals(reference)) {
            await writeFile(dir + '/' + name + '-repeat.png', image);
            const error = await p.evaluate(
              async (frames) => {
                const [a, b] = await Promise.all(
                  frames.map(async (src) => {
                    const im = new Image();
                    im.src = 'data:image/png;base64,' + src;
                    await im.decode();
                    const ctx = new OffscreenCanvas(im.width, im.height).getContext('2d');
                    ctx.drawImage(im, 0, 0);
                    return ctx.getImageData(0, 0, im.width, im.height).data;
                  }),
                );
                let total = 0,
                  max = 0,
                  count = 0;
                for (let i = 0; i < a.length; i++) {
                  const d = Math.abs(a[i] - b[i]);
                  total += d;
                  max = Math.max(max, d);
                  if (d) count++;
                }
                return { mae: total / a.length, max, count };
              },
              [reference.toString('base64'), data],
            );
            console.log(name, 'repeat error', error);
            assert(error.mae < 0.02, 'A drifted in ' + name);
          }
        } else assert(!image.equals(reference), name + ' unchanged after ' + id);
        await writeFile(dir + '/' + name + '-' + id + '.png', image);
      }
      assert.deepEqual(await scene(), pose);
      await p.keyboard.press('Escape');
      console.log(name, 'frozen A/B passed');
    }
    await p.keyboard.press('F4');
    await click('try-depth');
    await p.keyboard.press('Backslash');
    assert.equal(await p.locator('#look-a').getAttribute('aria-pressed'), 'true');
    await p.keyboard.press('Backslash');
    await click('apply');
    const check = await p.evaluate(async () => {
      const a = window.__alterro;
      const saved = JSON.parse(localStorage.getItem('alterro-v35-lighting'));
      a.step(4);
      const { buildXpMote } = await import('/src/render/meshes.ts');
      const m = buildXpMote();
      m.geometry.computeBoundingBox();
      return {
        shadow: saved.shadow,
        enabled: saved.enabled,
        shaders: window.compiles,
        gem: m.geometry.boundingBox.getSize(m.position.clone()).toArray(),
      };
    });
    console.log(initial, check);
    assert.equal(check.shaders, initial.shaders);
    assert(check.enabled && check.shadow > 1);
    assert(Math.max(...check.gem) < 0.041);

    // Applying A must preserve the editable values in B, even after reload.
    await p.keyboard.press('F4');
    await p.locator('#look-ambient').focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.inputValue('#look-ambient'), '0.05');
    await click('a');
    await click('apply');
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#begin-btn', { state: 'attached', timeout: 90000 });
    await p.keyboard.press('F4');
    assert.equal(await p.locator('#look-a').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.inputValue('#look-ambient'), '1');
    await click('b');
    assert.equal(await p.inputValue('#look-ambient'), '0.05');
    await click('reset');
    assert.equal(await p.inputValue('#look-ambient'), '0');
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('alterro-v35-lighting')).ambient), 0.05);
  },
  { entry: '?lang=en' },
);

await play(
  { width: 390, height: 844 },
  true,
  async (p) => {
    await p.evaluate(() => {
      const a = window.__alterro;
      a.beginRun('overload', 'runandgun', 724, 'hard');
      a.step(35);
    });
    const click = async (id) => {
      await p.locator(id).tap();
      await p.evaluate(() => window.__alterro.step(2));
    };
    await click('#touch-pause');
    await click('#lighting-btn');
    await click('#look-try-depth');
    assert.equal(await p.locator('#look-b').getAttribute('aria-pressed'), 'true');
    await p.screenshot({ path: dir + '/phone.png' });
    await click('#look-tab-2');
    assert(await p.locator('#look-radius').isDisabled());
    await click('#look-fold');
    await click('#look-a');
    await p.setViewportSize({ width: 568, height: 320 });
    await click('#look-fold');
    for (const size of [
      { width: 568, height: 320 },
      { width: 320, height: 568 },
    ]) {
      await p.setViewportSize(size);
      const layout = await p.evaluate(() => {
        const ui = document.querySelector('#gtao-panel'),
          box = ui.getBoundingClientRect();
        return (
          box.bottom <= innerHeight + 1 &&
          box.top >= 0 &&
          ui.scrollWidth <= ui.clientWidth &&
          ui.scrollHeight <= ui.clientHeight
        );
      });
      assert(layout, 'Panel clipped at ' + size.width);
    }
    await click('#look-cancel');
    assert.equal(await p.evaluate(() => window.__alterro.mode), 'pause');
    await click('#resume-btn');
    assert.equal(await p.evaluate(() => window.__alterro.mode), 'active');
    console.log('Touch panel, orientation and paused state passed');
  },
  { mobile: true, deviceScaleFactor: 3 },
);

await writeFile(
  dir + '/index.html',
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ALTERRO / Lighting tests</title>
<style>
*{box-sizing:border-box}body{background:#0b0f14;color:#e3e5e9;font:16px system-ui;margin:2.2vw auto;width:min(95vw,1440px)}
header,nav,footer{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
h1{font-size:clamp(20px,2.3vw,32px);font-weight:550;margin:.45em auto .45em 0}
strong{font:600 13px system-ui;color:#eab16e;letter-spacing:.13em}
button{color:inherit;background:#1a222b;border:1px solid #49515b;padding:10px 13px;cursor:pointer}
button[aria-pressed=true]{color:#111820;background:#eab16e}
main{position:relative;cursor:ew-resize;touch-action:pan-y;margin:12px 0;aspect-ratio:16/9}
p{font:14px/1.5 system-ui;color:#c1cdd9;margin:.3rem 0 1rem}
img{display:block;width:100%}#alt{position:absolute;inset:0;clip-path:inset(0 0 0 var(--p))}hr{position:absolute;top:0;bottom:0;left:var(--p);margin:0;border:1px solid #ffdeb4}
span{position:absolute;top:8px;left:8px;padding:7px 12px;background:#0b0e12de;font-size:13px}
#caption{left:auto;right:8px;color:#ffdeb4}
input{width:100%;margin:0;accent-color:#eab16e}footer{margin-top:16px;color:#bdc3cc;font-size:14px}
</style>
<strong>ALTERRO &nbsp; / &nbsp; LIGHTING LAB</strong><header><h1></h1></header><p></p>
<main><img id="base" alt="Reference"><img id="alt" alt="Edited"><hr><span>A · Reference</span><span id="caption"></span></main>
<input type="range" min="0" max="100" aria-label="Comparison split"><footer><nav></nav>Drag the divider or press Space to switch between full frames.</footer>
<script>
const q=s=>document.querySelector(s), views=${JSON.stringify(views)}, ids=${JSON.stringify(variants.slice(1))};
const titles=['Crash Site','Hatchback','Street bin','Hydroponics','Mess Hall','Engine Room','Hull Breach'];
const labels=['Side light','No ambient','Less gloss','Contrast','Depth'];
const notes=[
  'The key rotates 20° and drops 9°. Watch the cast shadows change direction and length.',
  'Uniform ambient light is off. Sky and environment fill drop to 30%. Direct reflections stay at full strength.',
  'Specular highlights drop to 45% of the reference. All light sources keep their intensity.',
  'Contrast rises to 1.23 around middle grey. Lighting and exposure stay fixed.',
  'Default B combines the lower key angle and reduced fill with stronger direct light, deeper shadows and less bloom. Material highlights stay at 100%.'
];
let view=1, mode=4;
function paint(){
  q('h1').textContent=titles[view];
  q('p').textContent=notes[mode];
  q('#base').src=views[view]+'-a.png';
  q('#alt').src=views[view]+'-'+ids[mode]+'.png';
  q('#caption').textContent='B · '+labels[mode];
  for(const [name,value] of [['header',mode],['nav',view]])q(name).querySelectorAll('button').forEach((el,i)=>el.setAttribute('aria-pressed',i===value));
}
function buttons(target,labels,choose){labels.forEach((text,i)=>{const b=document.createElement('button');b.textContent=text;b.onclick=()=>{choose(i);paint()};q(target).append(b)})}
buttons('header',labels,i=>mode=i);buttons('nav',titles,i=>view=i);
const slider=q('input'), pic=q('main');
function move(v){slider.value=v;pic.style.setProperty('--p',slider.value+'%')}
function drag(e){const box=pic.getBoundingClientRect();move(100*(e.clientX-box.x)/box.width)}
pic.onpointerdown=e=>{pic.setPointerCapture(e.pointerId);drag(e)};
pic.onpointermove=e=>{if(pic.hasPointerCapture(e.pointerId))drag(e)};
pic.ondragstart=()=>false;
slider.oninput=()=>move(slider.value);
document.onkeydown=e=>{if(e.code==='Space'){e.preventDefault();if(!e.repeat)move(slider.value==0?100:0)}};
paint();move(50);
</script>`,
);
