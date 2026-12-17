import { surroundShader } from './surround';

// A distant surface behind the physical walls in the two player cameras.
// Evaluate the viewing ray only where opaque depth ends in empty sky. The
// strategy camera never looks through a second shell or a ceiling mesh.
export const backdropShader = `
  uniform vec3 skyKey,skyFill;
  uniform sampler2D cladding,relief;

  float cityHash(vec2 q){
    vec3 n=fract(q.xyx*vec3(.1031,.103,.0973));
    n+=dot(n,n.yzx+33.33);
    return fract((n.x+n.y)*n.z);
  }

  vec3 skyline(vec3 sky,vec3 ray,float smoke){
    // Two tiers of apartment towers behind the street. A cylindrical
    // coordinate keeps masonry and window grids level on a camera turn.
    float turn=atan(ray.x,-ray.z)/6.2831853+.5;
    float y=ray.y/max(.04,length(ray.xz));
    if(y>.68) return sky;
    vec3 haze=mix(vec3(.094,.109,.137),vec3(.039,.042,.053),smoke);
    vec3 ashCloud=textureLod(airNoise,ray.xy*2.7,.0).rrr;
    for(int i=0;i<2;++i){
      float layer=float(i);
      float count=62.-27.*layer;
      float street=turn*count;
      float block=floor(street),u=fract(street);
      float variant=cityHash(vec2(block,layer));
      float pylon=cityHash(vec2(block+19.,layer));
      float floors=7.+floor(variant*(16.-8.*layer));
      float size=.021+.007*layer;
      float v=y/size;
      float seam=abs(u-.48);
      float fall=step(.49,pylon)*step(.45,u)*(2.+3.*variant);
      float roof=floors-fall-.27*step(.81,u);
      float holes=cityHash(vec2(floor(street*14.),layer));
      if(pylon>.34) roof-=step(.53,holes)*holes*1.77;
      if(pylon>.78) roof-=abs(.28-u)*3.47;
      float roofLine=roof;
      float mast=step(abs(u-.39),.006)*step(.69,pylon);
      roof+=mast*3.2;
      float tower=step(.042,u)*step(u,.935)*step(v,roof);
      if(tower<.5) continue;
      float windows=8.+floor(5.*pylon);
      vec2 cell=vec2((block+u)*windows,v);
      vec2 pane=abs(fract(cell)-.5);
      float window=step(pane.x,.31)*step(pane.y,.26)*step(v,roofLine-.2)*step(seam,.398);
      float ash=cityHash(floor(cell));
      float corner=.4+.53*step(u,.68)+.17*step(u,.73);
      float band=step(pane.y,.418);
      float fire=step(.928,ash)*(.6+.13*sin(beamTime*3.2+block));
      vec3 stone=mix(vec3(.047,.054,.072),vec3(.068,.049,.043),pylon*.77);
      stone*=corner*(.73+.27*band)*(.79+.28*ash)*(.64+.55*variant);
      float soot=textureLod(airNoise,cell*vec2(.227,.11),.6).r;
      float pillar=step(.466,pane.x);
      float lintel=step(.21,pane.y)*step(pane.y,.35)*step(.49,fract(cell.y));
      stone*=.66+.48*soot+.26*pillar+.22*lintel;
      stone*=1.-.86*window;
      stone*=1.-.6*step(roofLine-1.6,v)*step(.45,pylon)*holes;
      stone+=vec3(.037,.029,.022)*step(.93,fract(v*.25))*step(.7,u);
      stone+=vec3(.98,.33,.079)*window*fire;
      stone+=vec3(.79,.091,.012)*mast*step(roof-.24,v);
      float fog=.49-.36*layer+.14*smoke+.07*seam;
      sky=mix(stone,haze*(.63+.75*ashCloud),fog);
    }
    return sky;
  }

  vec3 horizon(vec3 ray) {
    vec3 sun=normalize(vec3(aperture.x,.14,aperture.y));
    vec2 azimuth=ray.xz/max(length(ray.xz),.001);
    float elevation=max(0.,ray.y);
    float phase=max(0.,dot(ray,sun));
    vec2 st=ray.xz/(elevation+.24)+beamTime*vec2(.004,.001)+float(sector)*vec2(.471,.324);
    float cover=textureLod(airNoise,st*.28,0.).r;
    float steam=textureLod(airNoise,st*.84+cover*.18,0.).r;
    float ash=smoothstep(.33,.71,cover*.75+steam*.25);
    vec3 dusk=sector==2 ? vec3(.81,.344,.154) : vec3(.24,.31,.38);
    vec3 sky=mix(dusk,skyFill*.27,smoothstep(.0,.63,elevation));
    vec3 color=sky*(.93-.74*ash);
    color+=skyKey*(.57*pow(phase,12.)+3.1*pow(phase,215.))*(1.-ash*.91);
    // Three differently eroded ridgelines below the smoke bank.
    for(int i=0;i<3;i++) {
      float layer=float(i);
      vec2 uv=azimuth*(1.38-.36*layer)+layer*vec2(.46,.13)+float(sector)*vec2(.39,.27);
      float ridge=textureLod(airNoise,uv,0.).r+.34*textureLod(airNoise,uv*4.,0.).r;
      float height=.024+(.226-.077*layer)*ridge;
      float crease=textureLod(airNoise,uv*3.2+ray.y*vec2(1.7,-1.7),0.).r;
      float fog=1.-smoothstep(.0,.118,height-ray.y);
      vec3 hill=mix(dusk*.24,vec3(.012,.009,.016),layer*.46);
      hill*=.38+.96*crease+.56*fog;
      hill+=skyKey*(.082-.024*layer)*pow(phase,6.);
      color=mix(color,hill,1.-smoothstep(height-.003,height+.003,ray.y));
    }
    if(sector==1) color=skyline(color,ray,ash);
    color+=dusk*.25*exp(-abs(ray.y-.057)*12.)*(.25+.75*steam);
    return color;
  }

  float lineAt(float d,float w) { return 1.-smoothstep(w-.013,w+.013,abs(d)); }
  ${surroundShader}

  vec3 overhead(vec3 eye,vec3 ray) {
    if(sector<=2) return horizon(ray);
    if(sector==8 || sector==13) return conservatory(eye,ray);
    bool outage=sector==3 || sector==10;
    bool warm=sector==6 || sector==7;
    float height=warm ? 5.2 : sector==15 ? 11.6 : 8.3;
    // The upper walls sit back from the rail so lamps and pipes stand proud.
    vec3 size=vec3(13.45,height,16.75);
    vec3 contact=(size-eye*sign(ray))/max(abs(ray),vec3(.00001));
    float t=min(min(contact.x,contact.z),ray.y>0.?contact.y:1e4);
    if(sector==3 || sector==11 || sector==12) {
      // Fillet the high corners, leaving the full walkable volume below.
      vec2 radii=sector==12 ? vec2(17.15,19.49) : vec2(16.6,20.);
      float roundWall=exitDistance(vec3(eye.x,0.,eye.z),vec3(ray.x,0.,ray.z),vec3(radii.x,1.,radii.y));
      if(roundWall>0.) t=min(t,roundWall);
    }
    vec3 p=eye+t*ray;
    bool roof=t==contact.y && ray.y>0.;
    vec2 wall=vec2(t==contact.x?p.z:p.x,p.y-2.2);
    if(!roof && t<min(contact.x,contact.z)) wall.x=atan(p.z,p.x)*16.;
    vec2 st=roof ? p.xz : wall;
    bool hold=sector==4 || sector==5;
    bool pipes=sector==9 || sector==10 || sector==11;
    bool circle=sector==12 || sector==15;
    if(hold) st*=vec2(.68,.76);
    if(pipes) st*=vec2(.82,.56);
    if(sector==14) st=st.yx;
    if(warm) st*=vec2(.77,1.);
    vec2 bay=abs(mod(st+vec2(1.5,1.3),vec2(3.,2.6))-vec2(1.5,1.3));
    float frame=max(lineAt(bay.x,.17),lineAt(bay.y,.12));
    float seam=max(lineAt(bay.x-.14,.018),lineAt(bay.y-.092,.016));
    float vent=lineAt(bay.y-.55,.22)*lineAt(bay.x-.78,.45);
    float slats=smoothstep(.15,.83,cos(bay.y*60.));
    float lod=clamp(log2(max(t*.1,1.)),0.,2.);
    vec3 coat=textureLod(cladding,st*.22,lod).rgb;
    vec2 normal=textureLod(relief,st*.22,lod).rg*2.-1.;
    float patina=textureLod(airNoise,st*.053,0.).r;
    vec2 id=floor((st+vec2(1.5,1.3))/vec2(3.,2.6));
    float phase=fract(dot(id,vec2(.367,.782))+float(sector)*.148);
    vec3 metal=(.058+coat)*(.63+.52*patina)*clamp(1.+normal.y*.62,.4,1.6);
    metal*=mix(1.,.32,frame)+.84*seam;
    metal*=mix(1.,.14+.68*slats,vent*step(warm?.76:.36,phase));
    float edgeDistance=min(size.x-abs(p.x),size.z-abs(p.z));
    float shadow=mix(.28,1.,smoothstep(.0,2.4,roof?edgeDistance:height-p.y));
    float pool=.46+.64*smoothstep(.15,.83,patina);
    vec3 lit=metal*(outage?.044:.13)*shadow*skyFill*pool;
    float energized=step(outage?.91:.58,phase);
    vec3 lamp=outage?vec3(.96,.108,.023):skyKey;
    float edge=lineAt(bay.y-.93,.036)*lineAt(bay.x-.64,.39);
    float glow=exp(-6.*abs(bay.y-.93))*lineAt(bay.x-.64,.56);
    lit+=lamp*(.42*edge+.031*glow)*energized;
    if(sector==9 && roof) {
      vec2 rel=p.xz-height*aperture.xy-rotor.zw;
      float r=length(rel);
      float phi=atan(rel.y,rel.x);
      float rotorLight=textureLod(skylight,lightUV(p),0.).r;
      float lip=1.-smoothstep(.0,.13,abs(rotorLight-.42));
      float fasteners=smoothstep(.86,.95,cos(40.*phi))*lineAt(r-6.76,.07);
      vec3 shroud=metal*skyFill*.11+skyKey*(lineAt(r-6.57,.045)*.72+.1*fasteners);
      vec3 blades=skyFill*(.017+.018*patina)+skyKey*.136*lip;
      vec3 inlet=mix(blades,skyKey*(.47+.77*patina),smoothstep(.43,.58,rotorLight));
      float bearing=lineAt(r-.85,.06)+lineAt(r-.53,.035);
      float bolts=smoothstep(.88,.96,cos(10.*phi))*lineAt(r-.71,.066);
      vec3 hub=skyFill*(.022+.004*patina)+skyKey*(bearing*.13+bolts*.23);
      inlet=mix(inlet,hub,1.-smoothstep(1.,1.02,r));
      lit=mix(lit,mix(shroud,inlet,1.-smoothstep(6.32,6.35,r)),1.-smoothstep(6.94,6.97,r));
    }
    if(!roof) {
      // Reinforced jambs and irregularly lit inspection windows. The
      // bridge alone has a full wrap of storm-lit observation glass.
      float jamb=lineAt(bay.x,.26);
      float slit=lineAt(bay.y-.56,.33)*lineAt(bay.x-1.08,.67);
      float window=slit*step(.69,phase)*(outage?.23:.74);
      vec3 spill=skyKey*mix(vec3(.016),vec3(.11),patina);
      lit=mix(lit,spill,window);
      lit*=1.-.54*jamb;
      if(sector==3 && p.x<-13.) {
        float crack=abs(p.z+3.1)+max(0.,p.y-2.)*.43+patina*1.3;
        lit=mix(lit,horizon(ray)*.5,1.-smoothstep(2.8,2.84,crack));
      }
    }
    // Gantry galleries stand forward of the ribbed walls. Their open
    // balustrades, under-lights and braces move in parallax on a walk.
    if(sector==4 || sector==15) {
      vec2 limit=(vec2(12.32,15.48)-eye.xz*sign(ray.xz))/max(abs(ray.xz),vec2(.0001));
      float hit=min(limit.x,limit.y);
      if(hit<t && hit>.0) {
        vec3 q=eye+ray*hit;
        float u=limit.x<limit.y ? q.z : q.x;
        float span=abs(mod(u+1.55,3.1)-1.55);
        float y=mod(q.y-2.85,3.32)-1.66;
        float slab=lineAt(y,.165);
        float post=lineAt(span,.059)*lineAt(y-.58,.66);
        float guard=max(lineAt(y-1.19,.047),lineAt(y-.68,.025));
        float support=lineAt(span+y+.23,.074)*lineAt(y+.65,.52);
        float rail=max(max(slab,post),max(support,guard));
        vec3 iron=skyFill*(.022+.028*patina);
        vec3 paint=sector==15 ? vec3(.51,.105,.026) : vec3(.61,.33,.054);
        iron=mix(iron,paint,max(guard,lineAt(y-.089,.047)));
        iron+=skyKey*lineAt(y+.103,.032)*lineAt(span-.91,.46)*.84;
        float deckY=q.y-y;
        if(deckY>=4.5 && deckY<height-1.28) lit=mix(lit,iron,rail);
      }
    }
    // A lower layer of supports shows parallax against the pressure shell.
    // Use real world dimensions so fixed rails carry through a camera pan.
    float beamHeight=height-(warm?.34:1.04);
    float along=(beamHeight-eye.y)/max(ray.y,.0001);
    if(along<t && along>0.) {
      vec2 q=eye.xz+ray.xz*along;
      float rail=abs(mod(q.y+2.6,5.2)-2.6);
      float rib=lineAt(rail,.245);
      vec3 frameColor=skyFill*(.009+.016*patina);
      vec3 cap=frameColor*(.38+1.35*lineAt(rail-.19,.033));
      if(hold || sector==14) {
        float jamb=abs(abs(q.x)-(sector==14?3.13:7.41));
        float spine=lineAt(jamb,.52);
        lit=mix(lit,frameColor+lamp*lineAt(jamb-.27,.067)*.36,spine);
      }
      if(warm){
        float trough=abs(abs(q.x)-(sector==7?4.12:2.33));
        float lens=lineAt(trough,.11)*lineAt(rail-1.53,.61);
        lit=mix(lit,frameColor+lamp*lens*.62,lineAt(trough,.33));
      }
      if(pipes){
        float duct=abs(mod(q.x+2.85,5.7)-2.85);
        float pipe=abs(duct-.51);
        float band=lineAt(rail-.62,.094);
        float gloss=exp(-19.*abs(pipe-.32));
        vec3 metalPipe=frameColor*(.73+.89*band)+lamp*(.009+.073*gloss);
        lit=mix(lit,metalPipe,lineAt(pipe,.39+.045*band));
      }
      if(circle){
        float d=length(q+vec2(0.,sector==12?2.:0.));
        float align=abs(mod(d+2.9,5.8)-2.9);
        lit=mix(lit,frameColor+lamp*lineAt(align-.33,.06)*.63,lineAt(align,.51));
      }
      lit=mix(lit,cap,rib);
    }
    return lit + skyFill*(outage?.004:.012)*smoothstep(3.,24.,t);
  }`;
