import { projectSkylight } from './skylight';
import * as T from 'three';
import { getTexLib } from './textures';

// Work in metres on the individual casting. World projections would slide off
// moving pistons, detached limbs and the wreckage pushed around by explosions.
// One projection per face, continuous through the bevels, including batches
// with anisotropic scaling. The offset is stationary in the instance buffer.
function coat(shader: T.WebGLProgramParametersWithUniforms) {
  projectSkylight(shader);
  const lib = getTexLib();
  shader.uniforms.corrosion = { value: lib.rust };
  shader.uniforms.burr = { value: lib.oxideNormal };
  shader.uniforms.deposit = { value: lib.grit.map };
  const link = 'varying vec3 localMetal;\n';
  shader.vertexShader =
    link +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
    #include <begin_vertex>
    mat4 part=modelMatrix;
    localMetal=vec3(0.);
    #ifdef USE_INSTANCING
      part=modelMatrix*instanceMatrix;
      localMetal=instanceMatrix[3].xyz;
    #endif
    localMetal+=position*vec3(length(part[0].xyz),length(part[1].xyz),length(part[2].xyz));
  `,
    );
  shader.fragmentShader =
    link +
    'uniform sampler2D corrosion,burr,deposit;\n' +
    shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 uvPatina=(localMetal.xz+localMetal.y*vec2(.73,.97))*.39;
      vec3 scaleColor=texture2D(corrosion,uvPatina).rgb;
      float wear=texture2D(deposit,uvPatina*.69+vec2(.37,.13)).g;
      float scuff=smoothstep(.04,.31,wear);
      float coatLeft=smoothstep(.025,.31,scaleColor.g);
      float weave=1.-smoothstep(.06,.27,metalness);
      scuff=mix(scuff,.52,.67*weave);
      coatLeft=mix(coatLeft,.67,.72*weave);
      float silver=smoothstep(.38,.57,scaleColor.g+.17*wear);
      vec3 plated=diffuseColor.rgb;
      float lum=dot(plated,vec3(.26,.64,.1));
      vec3 oxide=mix(vec3(lum)*vec3(1.13,.77,.58),plated,.41);
      float oxidised=(1.-coatLeft)*smoothstep(.15,.55,metalness);
      plated=mix(plated,oxide,oxidised*.69);
      plated*=mix(.48,1.12,scuff)*(.69+.45*coatLeft);
      diffuseColor.rgb=mix(plated,vec3(.34,.32,.294),silver*metalness*.77);
      vec2 grit=(texture2D(burr,uvPatina).rg*2.-1.)*(1.-.67*weave);
    `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+.14*oxidised-.16*scuff-.17*silver,.25,.96);
    `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
      #include <normal_fragment_maps>
      vec3 axisX=dFdx(-vViewPosition);
      vec3 axisY=dFdy(-vViewPosition);
      vec2 du=dFdx(uvPatina);
      vec2 dv=dFdy(uvPatina);
      vec3 tangent=axisX*dv.y-axisY*du.y;
      vec3 bitangent=axisY*du.x-axisX*dv.x;
      float len=inversesqrt(max(1.e-12,max(dot(tangent,tangent),dot(bitangent,bitangent))));
      normal=normalize(normal+sign(du.x*dv.y-du.y*dv.x)*(tangent*grit.x-bitangent*grit.y)*len*.48);
    `,
      );
}

export function weather(material: T.MeshStandardMaterial) {
  if (material.onBeforeCompile === T.Material.prototype.onBeforeCompile && !material.transparent) {
    material.onBeforeCompile = coat;
    material.customProgramCacheKey = () => 'casting-wear';
    material.needsUpdate = true;
  }
  return material;
}

export function weatherParts(o: T.Object3D) {
  if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial) weather(o.material);
}
