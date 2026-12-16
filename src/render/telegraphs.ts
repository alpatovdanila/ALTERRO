import * as T from 'three';
import { getTexLib } from './textures';
import type { Game } from '../game/game';
import { BOSS_RUSH, RAM, SHOCK } from '../data/enemies';
import { HALF_D, HALF_W, sweep } from '../game/arena';
import { buildMortarOrb } from './meshes';

const plane = new T.PlaneGeometry(2, 2);
const vertexShader = `
varying vec2 p,deck;
void main(){
  p=position.xy;
  deck=(modelMatrix*vec4(position,1.)).xz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const fragmentShader = `
varying vec2 p,deck;
uniform sampler2D grain;
uniform float charge;
uniform bool lane, incendiary;
uniform float trail;
uniform vec3 ink;
void main(){
  // Long rushes and shock circles stop at the physical deck boundary.
  if(abs(deck.x)>${HALF_W.toFixed(1)} || abs(deck.y)>${HALF_D.toFixed(1)}) discard;
  if(trail>0.){
    float u=.5-.5*p.y;
    float d=abs(p.x);
    float dash=smoothstep(.03,.24,sin((u*trail-charge*3.)*6.283));
    float fade=smoothstep(0.,.09,u)*(1.-smoothstep(.88,1.,u));
    float line=.23*exp(-d*3.)+dash*(1.-smoothstep(.05,.46,d));
    gl_FragColor=vec4(ink*line*fade*.9,fade*line*.41);
    return;
  }
  float r=lane?max(abs(p.x),abs(p.y)):length(p);
  float aa=max(fwidth(r),.001);
  float rim=1.-smoothstep(.003,.009+aa,abs(r-.977));
  float fill=1.-smoothstep(.97,.98+aa,r);
  float marks=lane?p.y*24.:atan(p.y,p.x)*16.;
  float stripes=smoothstep(.36,.57,cos(marks))*smoothstep(.86,.91,r)*(1.-smoothstep(.943,.956,r));
  float falloff=smoothstep(.29,.98,r);
  float dashed=smoothstep(.61,.86,cos(marks*4.))*exp(-abs(r-.84)*156.);
  float sweep=lane?p.y*.5+.5:r;
  float wave=exp(-abs(sweep-charge)*42.);
  float mottling=clamp(.45+texture2D(grain,deck*.26).r*2.7,.58,1.);
  float a=fill*((.022+.091*charge)*mix(.64,1.22,falloff)+.29*stripes+.26*wave+.33*dashed)*mottling;
  if(incendiary && lane){
    // Moving chevrons distinguish the burning centerline from a normal ram.
    float flash=fract((p.y+.30*abs(p.x))*3.5-charge*2.);
    float arrow=(1.-smoothstep(.032,.086,abs(flash-.5)))*(1.-smoothstep(.34,.52,abs(p.x)));
    a+=fill*(.72*arrow+.10*(1.-smoothstep(.38,.54,abs(p.x))))*mottling;
  } else if(incendiary){
    float teeth=smoothstep(.04,.3,cos(marks*.5));
    a+=fill*teeth*.54*(1.-smoothstep(.012,.036+aa,abs(r-.73)));
  }
  a+=rim*.89;
  // Composite an ink edge and a luminous core in the same draw. Pure
  // additive blending loses blue warnings against pale reflective tiles.
  float outline=1.-smoothstep(.012,.021+aa,abs(r-.977));
  float shade=clamp(.72*outline+.62*a,0.,.9);
  gl_FragColor=vec4((ink+vec3(rim*.21))*a*.96,shade);
}`;

// Feed the markers from the simulation's actual remaining timers. Upgrades
// and pauses freeze every marker on the same tick as its attack.
const free: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
const spores: T.Group[] = [];
export class Telegraphs {
  private marks: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  private spore = spores.pop() ?? buildMortarOrb();
  private direction = new T.Vector3();
  private count = 0;
  constructor(private g: Game) {
    this.spore.visible = false;
    g.stage.scene.add(this.spore);
  }

  private mark(pos: T.Vector3, r: number, progress: number, color: number, dir?: T.Vector3, length = 0) {
    let m = this.marks[this.count++];
    if (!m) {
      m =
        free.pop() ??
        new T.Mesh(
          plane,
          new T.ShaderMaterial({
            uniforms: {
              grain: { value: getTexLib().grit.map },
              charge: { value: 0 },
              ink: { value: new T.Color() },
              lane: { value: false },
              incendiary: { value: false },
              trail: { value: 0 },
            },
            vertexShader,
            fragmentShader,
            transparent: true,
            blending: T.NormalBlending,
            premultipliedAlpha: true,
            depthWrite: false,
            side: T.DoubleSide,
            forceSinglePass: true,
          }),
        );
      m.layers.set(1);
      m.renderOrder = 3;
      this.marks.push(m);
      this.g.stage.scene.add(m);
    }
    const u = m.material.uniforms;
    u.charge.value = progress;
    u.lane.value = !!dir;
    u.trail.value = 0;
    u.incendiary.value = false;
    u.ink.value.setHex(color).multiplyScalar(1.48);
    m.visible = true;
    m.position.copy(pos).setY(0.094);
    m.rotation.set(-Math.PI / 2, 0, 0, 'YXZ');
    if (dir) {
      m.position.addScaledVector(dir, length / 2);
      m.rotation.y = Math.atan2(-dir.x, -dir.z);
    }
    m.scale.set(r, dir ? length / 2 : r, 1);
    return m;
  }

  warm() {
    this.mark(new T.Vector3(), 1, 0, 0xff603a);
  }
  update() {
    this.count = 0;
    this.spore.visible = false;
    for (const { source, origin, pos, time, flight, warning, radius, friendly, fireSeconds } of this.g.hazards
      .strikes) {
      const progress = 1 - time / warning;
      const ink = friendly ? 0x7becb2 : fireSeconds ? 0xffad29 : 0xff5418;
      const disk = this.mark(pos, radius, progress, friendly || fireSeconds ? ink : 0xff3518);
      disk.material.uniforms.incendiary.value = !!fireSeconds;
      if (source.hp > 0 && (!source.boss || time > flight)) {
        this.mark(origin, source.radius + 0.32, progress, ink);
        const length = this.direction.subVectors(pos, origin).length() - radius;
        if (length > 0.3) {
          const trail = this.mark(origin, 0.12, progress, ink, this.direction.normalize(), length);
          trail.material.uniforms.trail.value = length * 1.5;
        }
      }
      const t = Math.max(0, 1 - time / flight);
      this.spore.visible = true;
      this.spore.position.lerpVectors(origin, pos, t);
      this.spore.position.y = (source.boss ? 2.85 : 1.81) * (1 - t) + t * 0.16 + 9.6 * t * (1 - t);
      this.spore.scale.setScalar(0.35 + Math.min(1, progress * 4.5) * 0.67);
    }
    for (const e of this.g.enemies) {
      const b = e.boss;
      if (e.state === 'spawn') this.mark(e.pos, e.radius + 0.24, 1 - e.stateT / 0.8, 0xff772e);
      if (b?.attack === 'charge-warn')
        this.mark(
          e.pos,
          e.radius + 0.7,
          1 - b.attackT / BOSS_RUSH.windup,
          0xff4216,
          b.chargeDir,
          BOSS_RUSH.speed * BOSS_RUSH.duration,
        );
      if (b?.attack === 'slam-warn') this.mark(e.pos, 4.6, 1 - b.attackT / 0.8, 0xff4018);
      if (e.state !== 'windup' || e.frenzied) continue;
      if (e.def.behavior === 'shocker') this.mark(e.pos, SHOCK.radius, 1 - e.stateT / SHOCK.windup, 0x478eff);
      if (e.def.behavior === 'charger') {
        let d = RAM.speed * RAM.duration;
        for (const obs of this.g.obstacles) {
          const t = sweep(
            e.pos.x,
            e.pos.z,
            e.lungeDir.x * d,
            e.lungeDir.z * d,
            obs.x,
            obs.z,
            obs.r + e.radius,
          );
          if (t < 1) d *= t;
        }
        const hot = !!e.def.fireTrail;
        const lane = this.mark(
          e.pos,
          e.radius + 0.5,
          1 - e.stateT / RAM.windup,
          hot ? 0xffad29 : 0xff631f,
          e.lungeDir,
          d,
        );
        lane.material.uniforms.incendiary.value = hot;
      }
    }
    for (let i = this.count; i < this.marks.length; i++) this.marks[i].visible = false;
  }

  dispose() {
    this.spore.removeFromParent();
    spores.push(this.spore);
    for (const m of this.marks) {
      free.push(m);
      m.removeFromParent();
    }
  }
}
