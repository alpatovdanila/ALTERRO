// A cutaway into the non-playable bays. The plan view looks down onto the
// pressure rings and service decks. Near the player, solve for the actual
// curved glass above the coaming. Both views use the same shell dimensions.
export const surroundShader = `
  bool cutaway() {
    return sector==3 || sector==4 || sector==8 || sector==11 ||
           sector==12 || sector==13 || sector==15;
  }

  vec3 shellRadius() {
    return sector==8 ? vec3(16.8,14.6,12.6) : vec3(17.3,10.6,21.3);
  }

  // Far exit through an ellipsoid. Cross the waist of the two garden
  // domes only if the sight line actually clears the nearer arch.
  float exitDistance(vec3 eye,vec3 ray,vec3 radius) {
    vec3 o=eye/radius,d=ray/radius;
    float a=max(dot(d,d),1.e-10),b=dot(o,d),c=dot(o,o)-1.;
    float discriminant=b*b-a*c;
    if(discriminant<0.) return -1.;
    return (-b+sqrt(discriminant))/a;
  }

  vec3 conservatory(vec3 eye,vec3 ray) {
    bool garden=sector==8;
    vec3 radius=shellRadius();
    vec3 centre=vec3(0.,2.2,garden ? (eye.z<0.?-8.:8.) : 0.);
    float t=exitDistance(eye-centre,ray,radius);
    if(garden && (eye.z+t*ray.z)*centre.z<0.) {
      centre.z=-centre.z;
      t=exitDistance(eye-centre,ray,radius);
    }
    vec3 p=eye+ray*t;
    vec3 q=(p-centre)/radius;
    float azimuth=atan(q.z,q.x);
    float latitude=asin(clamp(q.y,-1.,1.));
    float arc=length(q.xz)*radius.x;
    float rib=abs(mod(azimuth+.1309,.2618)-.1309)*arc;
    float hoop=abs(mod(latitude+.109,.218)-.109)*radius.y;
    float join=garden ? abs(p.z) : abs(p.y-6.7);
    float grain=textureLod(airNoise,q.xz*1.7+q.y*.45,0.).r;
    float stain=textureLod(relief,vec2(azimuth*3.82,latitude*3.),.4).g;
    vec3 glazing;
    if(garden) {
      // A brass arch at the waist of the paired houses. Refract the
      // skylight through humid green panes above a dark lower sill.
      vec3 sun=normalize(vec3(aperture.x,1.,aperture.y));
      float phase=pow(max(0.,dot(ray,sun)),8.);
      glazing=mix(vec3(.021,.068,.048),vec3(.46,.59,.35),smoothstep(.0,.79,q.y));
      glazing+=vec3(.54,.42,.18)*phase;
      glazing*=.61+.56*grain+.21*stain;
    } else {
      vec3 storm=horizon(ray)*vec3(.52,.49,.93)+vec3(.118,.042,.095);
      glazing=storm*(.73+.39*grain)+skyFill*(.018+.046*stain);
    }
    float panel=min(rib,hoop);
    float lip=lineAt(panel-.128,.032);
    vec3 metal=garden ? vec3(.134,.075,.022) : vec3(.039,.042,.091);
    metal*=.64+.68*stain+.33*grain;
    vec3 lit=mix(metal*.38,glazing,smoothstep(.071,.109,panel));
    lit+=metal*.77*lip;
    vec3 band=metal*(.33+.87*lineAt(join-.18,.047));
    band+=skyKey*.57*lineAt(join-.27,.045);
    lit=mix(lit,band,1.-smoothstep(.34,.38,join));
    float sill=1.-smoothstep(2.36,2.44,p.y);
    lit=mix(lit,metal*.34+skyKey*.53*lineAt(p.y-2.27,.032),sill);
    return lit;
  }

  // The return of a ring, collar or chamfer past the wall top.
  float boundary(vec2 p) {
    if(sector==8 || sector==13) {
      vec2 d=abs(p);
      if(sector==8) d.y-=8.;
      vec2 radius=shellRadius().xz;
      return (length(d/radius)-1.)*radius.x;
    }
    if(sector==12) return length(p*vec2(1.,.88))-17.15;
    vec2 d=abs(p)-vec2(15.7,18.3);
    if(sector==3) return max(max(d.x,d.y),(.7071*(d.x+d.y+6.6)));
    vec2 q=d+7.13;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-7.13;
  }

  vec3 serviceDeck(vec3 eye,vec3 ray) {
    bool hot=sector==15;
    vec3 lamp=hot ? vec3(.97,.192,.035) : vec3(.068,.43,.57);
    vec3 pit=lamp*(hot ? .009 : .004);
    // Each lower gangway has a different projected height. The open slots
    // and alternating crane bays expose the level below as the camera moves.
    for(int i=0;i<3;i++) {
      float level=float(i);
      vec2 p=eye.xz+ray.xz*((-8.6+level*4.06-eye.y)/ray.y);
      bool side=abs(p.x)>abs(p.y)-3.;
      float across=side ? abs(p.x) : abs(p.y)-3.;
      float along=side ? p.y : p.x;
      float bay=abs(mod(along+1.6*level,6.12)-3.06);
      float noise=textureLod(airNoise,p*.142,.8).r;
      float reliefMap=textureLod(relief,p*.22,1.).r;
      float ledge=across-18.1+level*.77;
      float span=level==2. ? .84 : 1.24;
      float grid=abs(mod(along,.37)-.185);
      float hatch=1.-smoothstep(.047,.096,grid);
      float cable=lineAt(abs(ledge)-span,.094);
      float brace=lineAt(bay,.24);
      float lampStrip=lineAt(ledge-span+.18,.062)*lineAt(bay-1.42,.84);
      float hazard=step(.49,fract((along+ledge)*1.21))*lineAt(ledge+span-.16,.07);
      float width=span+.17*brace;
      float cover=1.-smoothstep(width-.044,width+.044,abs(ledge));
      float grate=1.-.78*hatch*lineAt(ledge,span-.34);
      vec3 steel=(.021+skyFill*.075)*(.39+.83*reliefMap+.36*noise);
      steel*=.6+.7*brace+.62*cable;
      steel+=vec3(.39,.166,.024)*hazard;
      steel+=lamp*(lampStrip*.81+.16*exp(-abs(ledge-span)*3.)*noise);
      if(i==0 && hot) steel+=lamp*noise*noise*1.22;
      pit=mix(pit,steel*(.23+.28*level),cover*grate);
      float girder=lineAt(bay,.14)*lineAt(ledge+2.27,2.77);
      girder*=1.-smoothstep(14.9,15.2,abs(along));
      girder*=step(1.5,level);
      pit=mix(pit,steel*.48,girder);
    }
    return pit;
  }

  vec3 beyond(vec3 eye,vec3 ray) {
    if(ray.y>-.025) return vec3(.003);
    if(sector==4 || sector==15) return serviceDeck(eye,ray);
    vec2 p=eye.xz+ray.xz*((1.4-eye.y)/ray.y);
    float d=boundary(p);
    bool glass=sector==8 || sector==13;
    vec2 rel=p;
    if(sector==8) rel.y-=sign(p.y)*8.;
    vec2 radial=rel/(glass ? shellRadius().xz : vec2(16.8,19.1));
    float a=atan(radial.y,radial.x);
    float turn=abs(mod(a+.1309,.2618)-.1309)*15.;
    float seam=abs(mod(d+.374,.748)-.374);
    float rib=lineAt(turn,.101);
    float strut=lineAt(turn,.22);
    float band=lineAt(seam,.091);
    float rim=lineAt(d+.22,.134)+lineAt(d+.68,.081);
    float panel=textureLod(cladding,p*.14,1.).g;
    float grain=textureLod(airNoise,p*.123,.8).r;
    vec3 edge=sector==3 ? vec3(.84,.113,.034) : sector==8 ? vec3(.86,.64,.21) : skyFill;
    vec3 alloy=sector==8 ? vec3(.138,.081,.033) : skyFill*.117;
    vec3 material=alloy*(.41+panel+grain*.29);
    vec3 deep=vec3(.002,.003,.006)+skyFill*.004*grain;
    if(sector==13) deep+=vec3(.021,.004,.035)*grain*grain;
    if(sector==8) deep+=vec3(.001,.006,.003)*grain;
    if(sector==3 && p.x<-12.) {
      float crack=abs(p.y+3.)+.9*grain+textureLod(airNoise,p*.46,.5).r*.68;
      if(crack<3.57) return deep+vec3(.071,.041,.018)*grain*exp(-abs(p.x+12.)*.3);
    }
    vec3 pane=material*(.39+.72*rim+.73*band);
    if(glass) {
      vec3 tint=sector==8 ? vec3(.063,.21,.122) : vec3(.086,.119,.283);
      pane=mix(tint*(.26+.54*grain)+alloy*.24*panel,material,max(band,rim));
      if(sector==8) strut=max(strut,lineAt(p.y,.23));
    } else {
      float vent=lineAt(abs(d+1.06),.44)*step(.47,fract(a*130.));
      pane*=1.-.56*vent;
    }
    pane=mix(pane,material*(.62+rib*.56),strut);
    // Occlusion at the foot of the physical bulkhead falls inward from
    // the outer collar. Only the curved glass catches the long reflection.
    float wall=max(abs(p.x)-12.8,abs(p.y)-15.84);
    pane*=.24+.82*smoothstep(-.05,1.62,wall);
    float specular=pow(.5+.5*cos(a*3.+1.2+d*.38),18.);
    if(glass) pane+=skyKey*.114*specular*(1.-strut)*(1.-band)*smoothstep(.0,1.43,wall);
    float lamp=lineAt(d+.442,.055)*lineAt(turn-1.05,.74);
    float stud=lineAt(d+.175,.092)*rib;
    pane+=edge*(lamp*.59+.42*stud+.057*exp(-abs(d+.4)*2.5));
    float outer=1.-smoothstep(-.04,.04,d);
    return mix(deep,pane,outer);
  }
`;
