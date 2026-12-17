// Order is shared with tools/pack/grain.mjs and the Blender face palette.
export const grain = {
  brushed: 0,
  casting: 1,
  timber: 2,
  fabric: 3,
  polymer: 4,
  mineral: 5,
  glaze: 6,
  bark: 7,
} as const;

// Wrap inside each tile while preserving the original derivatives for mips.
// Fade to the mean before a subpixel repeat can cross the atlas padding.
export const grainSource = `
  uniform sampler2D microstructure;
  vec3 grainAt(float layer, vec2 uv) {
    vec2 grid=vec2(4.,2.);
    vec2 cell=vec2(mod(layer,4.),floor(layer*.25));
    vec2 st=(cell+(16.+480.*fract(uv))/512.)/grid;
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec2 k=(480./512.)/grid;
    vec3 g=textureGrad(microstructure,st,dx*k,dy*k).rgb;
    float fade=smoothstep(.04,.11,max(length(dx),length(dy)));
    return (g-.5)*vec3(2.,2.,1.)*(1.-fade);
  }
`;
