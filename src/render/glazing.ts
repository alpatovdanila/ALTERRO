import * as T from 'three';
import { instrumentClock } from './instruments';
import { fxBackdrop, fxDepth, FX_LAYER } from './pipeline';
import { projectSkylight } from './skylight';

// Draw the contents first, then the enclosures, before steam and telegraphs.
// Neither surface writes to the depth buffer used to stop the mist.
export function transparentPane(mesh: T.Mesh, contents = false) {
  mesh.layers.set(FX_LAYER);
  mesh.renderOrder = contents ? -2 : -1;
  mesh.castShadow = false;
}

const optics = `
  uniform highp sampler2D fxDepth;
  uniform sampler2D fxBackdrop;
  uniform mat4 projectionMatrix;
  uniform vec4 aperture;
  uniform float clock, vessel;
  varying vec3 vesselPoint;
  varying vec2 paneUV;

  // The world pass is already resolved. Test the whole bilinear footprint
  // before bending a ray so a nearby rib or actor can't smear into a pane.
  vec4 transmitted(vec3 eye, vec3 n, float eta, float travel, float distanceZ) {
    ivec2 size=textureSize(fxDepth,0);
    if(size.x<=1) return vec4(0.);
    vec3 ray=refract(-eye,n,eta);
    vec2 delta=ray.xy-ray.z*eye.xy/max(.2,eye.z);
    vec2 focal=vec2(projectionMatrix[0].x,projectionMatrix[1].y)*.5*vec2(size);
    vec2 shift=delta*focal*travel/distanceZ;
    shift/=max(1.,length(shift)/(.012*float(size.y)));
    vec2 pixel=gl_FragCoord.xy+shift;
    ivec2 a=ivec2(floor(pixel-.5));
    if(any(lessThan(a,ivec2(0))) || any(greaterThanEqual(a+1,size))) return vec4(0.);
    float z=min(min(texelFetch(fxDepth,a,0).r,texelFetch(fxDepth,a+ivec2(1,0),0).r),
                min(texelFetch(fxDepth,a+ivec2(0,1),0).r,texelFetch(fxDepth,a+1,0).r));
    if(z<=gl_FragCoord.z) return vec4(0.);
    return vec4(textureLod(fxBackdrop,pixel/vec2(size),0.).rgb,1.);
  }

  // Project the same artificial sun and iris as the light on the tile.
  float sunReflection(vec3 eye,vec3 n,vec3 point) {
    vec3 ray=reflect(-eye,n)*mat3(viewMatrix);
    if(ray.y<=.1) return 0.;
    vec2 hit=point.xz+ray.xz*((16.8-point.y)/ray.y)-16.8*aperture.xy;
    vec2 uv=aperture.zw+clamp(hit,-19.5,19.5)*.00625;
    float iris=textureLod(skylight,vec2(uv.x,1.-uv.y),.85).r;
    return iris*iris*1.6;
  }

  vec3 hashCell(vec2 cell) {
    vec3 h=fract(cell.xyx*vec3(.1031,.103,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.xxy+h.yzz)*h.zyx);
  }

  // Return the local slope and coverage of one layer of spherical beads.
  // Fade them before they get smaller than a pixel.
  vec3 drops(vec2 p,float density) {
    vec3 id=hashCell(floor(p));
    vec2 uv=(fract(p)-.20-.60*id.xy)/(.069+.114*id.z);
    uv.y*=1.-.23*id.x;
    float d=dot(uv,uv);
    float amount=step(1.-density,fract(143.*id.y))*(1.-smoothstep(.58,1.,d));
    amount*=1.-smoothstep(.1,.33,length(fwidth(p)));
    return vec3(uv,1.)*amount;
  }
`;

const wetSurface = `
  vec3 worldN=normal*mat3(viewMatrix);
  vec3 point=cameraPosition-vViewPosition*mat3(viewMatrix);
  bool solution=vessel>1.5;
  float wet=0., glint=0.;
  if(solution) {
    // Strands of bubbles travel up at different speeds, disappearing at
    // the meniscus. Only the free surface catches the circulating pump wave.
    float side=1.-smoothstep(.3,.84,abs(worldN.y));
    float jitter=sin(point.z*18.+clock*2.7+point.x*4.);
    vec2 q=vec2(paneUV.x*32.,point.y*9.);
    q.y-=clock*(1.1+hashCell(vec2(floor(q.x),1.)).x*1.9);
    vec3 air=drops(q,.35);
    wet=air.z*side;
    glint=wet*max(0.,.22+air.y);
    vec2 wave=vec2(jitter,cos(point.x*16.-clock*1.67+jitter));
    worldN.xz+=wave*mix(.061,.007,side);
    float pulse=.93+.15*sin(clock*.8+point.x);
    float meniscus=1.-smoothstep(.0,.034,abs(paneUV.y-1./3.));
    totalEmissiveRadiance*=pulse*(1.+wet*.91+meniscus*.86)*mix(.38,1.,side);
  } else {
    // The dome UVs turn once around each tree. The Blender vats use
    // packed trim UVs, so wrap them by angle instead. Height is in metres.
    float u=vessel<.5 ? paneUV.x*144. : 48.*atan(vesselPoint.z,vesselPoint.x)/6.2831853;
    vec2 p=vec2(u,point.y*12.);
    vec3 bead=drops(p,.17)+.53*drops(p*2.+.27,.33);
    float band=hashCell(vec2(floor(u),.16)).z;
    float path=fract(point.y*.84+band*14.+clock*.11);
    float width=abs(fract(u)-.5-.03*sin(point.y*13.+band*7.));
    float trail=(1.-smoothstep(.015,.058,width))*step(.84,band)*smoothstep(.56,.98,path);
    wet=clamp(bead.z+trail*.27,0.,1.);
    glint=wet*(1.-smoothstep(.0,.32,length(bead.xy-vec2(-.18,.43))))+trail*.03;
    vec3 tangent=vec3(-worldN.z,0.,worldN.x);
    worldN+=.44*(tangent*bead.x+cross(tangent,worldN)*bead.y);
    roughnessFactor+=.09*trail+.03*(1.-smoothstep(.55,1.3,point.y));
  }
  normal=normalize(mat3(viewMatrix)*worldN);
`;

const refraction = `
  vec3 eye=normalize(vViewPosition);
  float grazing=1.-clamp(dot(eye,normal),0.,1.);
  float fresnel=mix(solution?.02:.04,1.,pow(grazing,5.));
  float distanceInGlass=solution?.079:(vessel<.5?.032:.029)+wet*.032;
  vec4 bent=transmitted(eye,normal,solution?.75:.658,distanceInGlass,vViewPosition.z);
  // Preserve the shafts and the colour already in the overlay. At a failed
  // depth test only the reflection and surface tint are composited.
  float scattered=opacity+wet*.025;
  float refracted=bent.a*(solution?.19:vessel<.5?.58:.23)*(1.-fresnel);
  float alpha=clamp(scattered+fresnel+refracted,0.,1.);
  vec3 tint=solution?vec3(.19,.89,.28):vec3(.94,.997,.97);
  vec3 light=totalDiffuse*scattered+totalEmissiveRadiance+bent.rgb*tint*refracted;
  light+=totalSpecular+vec3(1.,.79,.43)*fresnel*sunReflection(eye,normal,point);
  light+=vec3(.82,.98,1.)*(glint*.51+.018*wet);
  outgoingLight=light/alpha;
  diffuseColor.a=alpha;
`;

// One program for glass and culture solution, including Three's GGX
// specular response, shadowed grow lights and filtered room reflections.
export function glazing(kind: 'dome' | 'vat' | 'solution') {
  const liquid = kind === 'solution';
  const mat = new T.MeshStandardMaterial({
    color: liquid ? 0x3e782a : 0x81b3aa,
    emissive: liquid ? 0x408512 : 0,
    roughness: liquid ? 0.18 : 0.13,
    transparent: true,
    opacity: liquid ? 0.63 : 0.044,
    depthWrite: false,
    fog: false,
  });
  mat.customProgramCacheKey = () => 'orangery-glazing';
  mat.onBeforeCompile = (s) => {
    projectSkylight(s);
    Object.assign(s.uniforms, {
      fxDepth,
      fxBackdrop,
      clock: instrumentClock,
      vessel: { value: liquid ? 2 : kind === 'vat' ? 1 : 0 },
    });
    s.vertexShader =
      'varying vec3 vesselPoint; varying vec2 paneUV;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vesselPoint=position; paneUV=uv;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', optics + '\nvoid main() {')
      .replace('#include <normal_fragment_maps>', wetSurface)
      .replace('#include <opaque_fragment>', refraction + '\n#include <opaque_fragment>');
  };
  return mat;
}
