import * as T from 'three';
import { grain } from './grain';
import { instrumentClock } from './instruments';
import { weather } from './patina';
import { group, instanceFittings, metal, panel, rod, spindle } from './kit';

// Midpoints and half-vectors in deck space. The same three channels cut
// the deck and place the return pipes, including the offset governor.
export const pistonBanks: [number[], number][] = [
  [[-6.5, 6.5], -10.5],
  [[1.83], 4.5],
];
export function channels(x: number) {
  return pistonBanks.flatMap(([xs, z]) =>
    xs.map((end) => {
      const dx = end - x,
        dz = z + 3,
        span = Math.hypot(dx, dz);
      const scale = 0.5 - 0.88 / span;
      return new T.Vector4((x + end) * 0.5, (z - 3) * 0.5, dx * scale, dz * scale);
    }),
  );
}

export function engineReturns(root: T.Group, x: number) {
  const kit = group(root);
  const copper = metal(0xe59a50, 0.26, 0.88);
  const lining = metal(0x171f20, 0.81, 0.22);
  for (const ch of channels(x)) {
    const half = Math.hypot(ch.z, ch.w);
    const run = group(kit, ch.x, 0, ch.y);
    run.rotation.y = Math.atan2(ch.z, ch.w);
    panel(run, lining, 0, -0.478, 0, 0.99, 0.064, half * 2 + 0.064);
    for (const s of [-1, 1]) {
      panel(run, lining, s * 0.483, -0.225, 0, 0.058, 0.446, half * 2 + 0.064);
      panel(run, lining, 0, -0.225, s * (half + 0.014), 0.903, 0.446, 0.044);
      const u = s * 0.21;
      const count = Math.ceil(half / 1.48);
      for (let i = 0; i < count; i++) {
        const a = -half + (2 * half * i) / count,
          b = -half + (2 * half * (i + 1)) / count;
        rod(run, s === 1 ? copper : 0x5ba797, 0.165, [u, -0.246, a + 0.058], [u, -0.246, b - 0.058]);
        if (i) rod(run, 0xd1ae70, 0.193, [u, -0.246, a - 0.058], [u, -0.246, a + 0.058]);
      }
      for (const v of [-1, 1]) {
        rod(run, 0x69717a, 0.194, [u, -0.246, v * (half - 0.058)], [u, -0.246, v * (half - 0.008)]);
      }
    }
    // Narrow steel treads span the recess at deck height.
    const bars = Math.ceil((2 * half) / 0.37);
    for (let i = 0; i < bars; i++) {
      panel(
        run,
        i % 5 === 0 ? 0xc68a39 : 0x566067,
        0,
        -0.023,
        -half + (i + 0.5) * ((2 * half) / bars),
        0.906,
        0.046,
        i % 5 === 0 ? 0.103 : 0.056,
      );
    }
  }
  instanceFittings(kit);
  for (const child of kit.children) child.castShadow = false;
}

// The crown of the pipe is bare where the de-icing rail sits. Ice nucleates
// on the lower curve with a granular front and polished melt at the edge.
export function chilledPipe() {
  const m = weather(new T.MeshStandardMaterial({ color: 0x52768b, roughness: 0.36, metalness: 0.89 }));
  const underlying = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'return-ice';
  m.onBeforeCompile = (s, r) => {
    underlying.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
        float rime=1.-smoothstep(.31,.43,scaleColor.r+.41*scuff+.26*grain.b+.53*abs(localMetal.x));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.85,.96)*(.84+grain.b),rime);
        metal*=1.-rime;
        grit+=grain.xy*rime*.74;
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.7,rime);
      `,
    );
  };
  return m;
}

// The pipe bends stay behind the piston sweep. The inlets end on the same
// side as the cabinet, with pressure and return picked out in separate metals.
export function bypass(kit: T.Group, x: number, z: number) {
  for (const s of [-1, 1]) {
    const copper = s === 1 ? 0xc58545 : 0x749e9d;
    const run: T.Vector3Tuple[] = [
      [x + s * 1.12, 1.12, z - 0.56],
      [x + s * 1.12, 1.63, z - 0.56],
      [x + s * 0.94, 1.81, z - 0.56],
      [x + s * 0.38, 1.81, z - 0.56],
      [x + s * 0.2, 1.63, z - 0.56],
      [x + s * 0.2, 1.12, z - 0.56],
    ];
    for (let i = 1; i < run.length; i++) rod(kit, copper, 0.083, run[i - 1], run[i]);
    for (const i of [1, 2, 3, 4]) {
      const [u, h, v] = run[i];
      spindle(kit, 0x43484e, u, h, v, 0.107, 0.166);
    }
    for (const off of [1.12, 0.2]) {
      spindle(kit, 0x343a3b, x + s * off, 1.19, z - 0.56, 0.127, 0.144);
      spindle(kit, 0xcca25f, x + s * off, 1.31, z - 0.56, 0.096, 0.051);
    }
  }
}

export function containment(root: T.Group) {
  const coil = group(root, 0, 0, -7);
  const winding = metal(0xbd784b, 0.31, 0.89);
  const porcelain = new T.MeshStandardMaterial({ color: 0xb2c3ad, roughness: 0.26 });
  porcelain.userData.substrate = grain.glaze;
  const turn = 2 * Math.PI;
  for (let i = 0; i < 12; i++) {
    const sector = group(coil);
    sector.rotation.y = ((i + 0.5) * turn) / 12;
    // Keep alternating copper windings and ceramic isolators clear of the six cage posts.
    for (const y of [0.7, 1.65, 2.75, 3.75]) {
      panel(sector, porcelain, 0, y, 1.036, 0.258, 0.108, 0.295);
      panel(sector, winding, 0, y, 1.236, 0.25, 0.143, 0.124);
    }
    for (const y of [1.1, 2.2, 3.3]) {
      panel(sector, winding, 0, y, 1.398, 0.178, 0.65, 0.082);
      panel(sector, 0x243037, 0, y, 1.319, 0.144, 0.172, 0.076);
    }
  }
  instanceFittings(coil);
}

// The flush chart table and the sighting consoles track the same contact.
// The deck uses a cold phosphor so hostile fire stays legible above it.
export const bearingPlot = `
  vec3 scopeReadout(vec2 p,float time){
    float d=length(p);
    float a=atan(p.y,p.x);
    vec2 axis=abs(p);
    float tick=step(.92,cos(48.*a))*step(.74,d)*step(d,.85);
    float crosshair=1.-smoothstep(.005,.019,min(axis.x,axis.y));
    float circles=1.-smoothstep(.003,.018,min(abs(d-.75),abs(d-.43)));
    float flash=pow(fract((a+time*1.24)*.15915),6.)*step(d,.75);
    vec2 lock=abs(p-.53*vec2(cos(.61*time),sin(.61*time)));
    float reticle=1.-smoothstep(.004,.022,abs(max(lock.x,lock.y)-.107));
    float rail=step(1.13,axis.x)*step(axis.x,1.8)*step(axis.y,.74);
    float tab=step(.47,fract(p.y*8.))*step(axis.x,1.57+.22*sin(floor(p.y*8.)+time*.97));
    float base=.61*tick+.42*crosshair+.47*circles+.98*flash+rail*(.11+.54*tab);
    return vec3(base,reticle,1.-smoothstep(.008,.025,length(lock)));
  }
`;

export const plottingDeck = `
  if(theme==14.){
    vec2 q=(worldXZ-vec2(.15,-3.45))*vec2(1.,-1.);
    vec2 frame=abs(q)-vec2(3.41,2.95);
    float edge=max(max(frame.x,frame.y),(frame.x+frame.y+.41)*.707);
    if(edge<.2){
      vec2 grid=abs(fract(q*1.89)-.5);
      float glass=1.-smoothstep(-.02,.0,edge);
      float rim=1.-smoothstep(.054,.084,abs(edge-.1));
      vec3 brass=mix(vec3(.032),vec3(.39,.21,.076),rim)*(.64+.92*scour);
      vec3 readout=scopeReadout(q/3.,workClock);
      vec3 screen=vec3(.011,.041,.046)*(.77+.24*scour);
      float line=1.-smoothstep(.002,.021,min(grid.x,grid.y));
      diffuseColor.rgb=mix(brass,screen,glass);
      totalEmissiveRadiance+=glass*(vec3(.081,.335,.325)*(.79*readout.x+.078*line)
                       +vec3(.61,.78,.62)*(.68*readout.y+readout.z));
      slope*=.22-.19*glass;
      polish=mix(.44,.27,glass);
    }
  }
`;

// Gapped pouring channels feed both halves of the rotary casting bed.
// Steel crossbars sit at deck height, the moving melt is below their slots.
export const hotDeck = `
  if(theme==15.){
    vec2 p=abs(worldXZ);
    float line=abs(p.y-2.37-.27*(p.x-5.));
    float race=abs(length(p)-6.22);
    float slot=min(line+max(0.,5.38-p.x),race);
    float band=1.-smoothstep(.36,.44,slot);
    float bars=step(.24,fract((line<race?p.x:atan(p.y,p.x)*6.22)*3.9));
    float aperture=bars*(1.-smoothstep(.261,.285,slot));
    float flow=texture2D(grit,vec2(p.x-.38*workClock,p.y)*.32).g;
    float crust=smoothstep(.04,.31,flow+.38*scour);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.083,.071)*(.49+scour),band);
    totalEmissiveRadiance+=vec3(1.,.173,.014)*(aperture*(.29+1.31*crust)+.11*exp(-2.1*slot));
    slope*=1.-.83*band;
    polish=mix(polish,.38,band);
  }
`;

// One recessed tracking plate beside each row of torpedoes. The bearing
// sweep and lead indicator use the same game clock as the launcher lamps.
export function fireControl(root: T.Group) {
  const bezel = group(root);
  const scope = new T.ShaderMaterial({
    uniforms: { time: instrumentClock },
    vertexShader: `
      varying vec2 uvPanel;
      void main(){ uvPanel=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }
    `,
    fragmentShader: `
      varying vec2 uvPanel;
      uniform float time;
      ${bearingPlot}
      void main(){
        vec3 readout=scopeReadout((uvPanel-.5)*vec2(4.,2.),time);
        gl_FragColor=vec4(vec3(.047,.012,.007)+readout.x*vec3(.87,.244,.064)+(readout.y+readout.z)*vec3(2.,1.62,.94),1.);
      }
    `,
  });
  const plate = new T.PlaneGeometry(3.83, 1.91);
  for (const sx of [-1, 1]) {
    const stand = group(bezel, sx * 11.74, 1.29, 0.34);
    stand.rotation.y = (-sx * Math.PI) / 2;
    panel(stand, 0x191c24, 0, 0, 0, 4.21, 2.21, 0.32);
    for (const k of [-1, 1]) {
      panel(stand, 0xaa5438, k * 2, 0, 0.2295, 0.102, 2.12, 0.139);
      for (let j = 0; j < 4; j++)
        panel(stand, 0x78838f, k * 1.83, 1.014 - j * 0.666, 0.1755, 0.076, 0.056, 0.031);
    }
    const display = new T.Mesh(plate, scope);
    display.rotation.y = stand.rotation.y;
    display.position.set(sx * 11.57, 1.29, 0.34);
    root.add(display);
  }
  const lectern = group(bezel, -3.52, 0, 9.52);
  panel(lectern, 0x293139, 0, 0.45, 0, 1.59, 0.9, 0.98);
  const tilt = group(lectern, 0, 0, -0.05);
  tilt.rotation.x = -1.05;
  const pin = new T.Vector3(0, -0.32, -0.127).applyQuaternion(tilt.quaternion);
  tilt.position.y = 0.966 - pin.y;
  rod(tilt, 0x98633b, 0.066, [-0.76, -0.32, -0.127], [0.76, -0.32, -0.127]);
  panel(tilt, 0x1e1e21, 0, 0, 0, 1.83, 0.953, 0.123);
  const repeater = new T.Mesh(plate, scope);
  repeater.scale.setScalar(0.43);
  repeater.rotation.x = tilt.rotation.x;
  repeater.position
    .copy(lectern.position)
    .add(tilt.position)
    .add(new T.Vector3(0, 0, 0.066).applyQuaternion(tilt.quaternion));
  root.add(repeater);
  instanceFittings(bezel);
}
