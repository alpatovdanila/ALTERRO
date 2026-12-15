import * as T from 'three';
import { getTexLib } from './textures';
import type { Game } from '../game/game';
import { sweep } from '../game/arena';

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
uniform bool lane;
uniform vec3 ink;
void main(){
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
  a+=rim*.89;
  gl_FragColor=vec4((ink+vec3(rim*.24))*a,.96);
}`;

// Feed the markers from the simulation's actual remaining timers. Upgrades
// and pauses freeze every marker on the same tick as its attack.
const free: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
export class Telegraphs {
  private marks: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  private count = 0;
  constructor(private g: Game) {}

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
            },
            vertexShader,
            fragmentShader,
            transparent: true,
            blending: T.AdditiveBlending,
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
    u.ink.value.setHex(color).multiplyScalar(1.48);
    m.visible = true;
    m.position.copy(pos).setY(0.063);
    m.rotation.set(-Math.PI / 2, 0, 0, 'YXZ');
    if (dir) {
      m.position.addScaledVector(dir, length / 2);
      m.rotation.y = Math.atan2(-dir.x, -dir.z);
    }
    m.scale.set(r, dir ? length / 2 : r, 1);
  }

  warm() {
    this.mark(new T.Vector3(), 1, 0, 0xff603a);
  }
  update() {
    this.count = 0;
    for (const strike of this.g.hazards.strikes)
      this.mark(strike.pos, this.g.rules.radius, 1 - strike.time / this.g.rules.warning, 0xff3518);
    for (const e of this.g.enemies) {
      const b = e.boss;
      if (e.state === 'spawn') this.mark(e.pos, e.radius + 0.24, 1 - e.stateT / 0.8, 0xff772e);
      if (b?.attack === 'charge-warn')
        this.mark(e.pos, e.radius + 0.7, 1 - b.attackT / 0.7, 0xff4216, b.chargeDir, 10);
      if (b?.attack === 'slam-warn') this.mark(e.pos, 4.6, 1 - b.attackT / 0.8, 0xff4018);
      if (e.state !== 'windup' || e.frenzied) continue;
      if (e.def.behavior === 'shocker')
        this.mark(e.pos, (e.def.range ?? 5) + 1.5, 1 - e.stateT / 0.9, 0x765dff);
      if (e.def.behavior === 'charger') {
        let d = 8.82;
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
        this.mark(e.pos, e.radius + 0.5, 1 - e.stateT / 0.9, 0xff631f, e.lungeDir, d);
      }
    }
    for (let i = this.count; i < this.marks.length; i++) this.marks[i].visible = false;
  }

  dispose() {
    for (const m of this.marks) {
      free.push(m);
      m.removeFromParent();
    }
  }
}
