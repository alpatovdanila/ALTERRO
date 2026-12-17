"""Alterro deep-space recovery armor. Rebuild with blender -b -P tools/build_marine.py.

Z is up, -Y faces forward. Named joints are the anchors for contact-driven
leg articulation, torso twist, respirator idle and projector recoil.
"""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from atelier import *
import atelier

carbon=surface('Woven seal',0x191D21,.67,.22)
oxide=surface('Anodized',0x303C43,.37,.74)
titan=surface('Titanium',0x778588,.38,.76)
paint=surface('Battleship',0x485F61,.48,.48)
stripe=surface('Division',0xCD6725,.39,.45)
chalk=surface('Stencil',0xCFBE94,.48,.14)
brass=surface('Bronze',0xA87746,.32,.72)
lens=surface('Optics',0xFF5421,.22,.11,3.8)
relay=surface('Telemetry',0x8DE4FF,.18,.09,3)
maroon=surface('Carmine',0x912D21,.39,.32)
sides=(-1,1)


def mount(name,parent,pos):
    obj=finish(name,0)
    obj.location=pos
    obj.parent=parent
    return obj


def uv(tile,u,v):
    # Three loads the external trim sheet with flipY=false; glTF flips V.
    return ((tile%4+.035+.93*u)/4, 1-(tile//4+.965-.93*v)/4)


def skin(layers,rows,tile,top=0):
    """Continuous formed shells. The rings control the silhouette, the trim sheet
    carries the edge rounds, recessed channels, fasteners and stamped louvers."""
    m=atelier.mesh
    layer=m.loops.layers.uv.verify()
    rings=[[m.verts.new(p) for p in row] for row in rows]
    n=len(rows[0])
    def face(verts,mat,coords,smooth):
        f=m.faces.new(verts)
        f.material_index=mat
        f.smooth=smooth
        for loop,coord in zip(f.loops,coords):
            loop[layer].uv=coord
    face(list(reversed(rings[0])),layers[0],[uv(0,0,0)]*n,False)
    for k,(a,b) in enumerate(zip(rings,rings[1:])):
        for j in range(n):
            i=(j+1)%n
            face((a[j],a[i],b[i],b[j]),layers[k],
                 [uv(tile,x/n,y/(len(rows)-1)) for x,y in [(j,k),(j+1,k),(j+1,k+1),(j,k+1)]],True)
    row=rows[-1]
    lo=[min(p[i] for p in row) for i in [0,1]]
    hi=[max(p[i] for p in row) for i in [0,1]]
    face(rings[-1],layers[-1],[uv(top,(x-lo[0])/(hi[0]-lo[0]),(y-lo[1])/(hi[1]-lo[1])) for x,y,z in row],False)


def shell(layers,path,tile=1,n=16,square=.79,top=0):
    def curve(t):
        return (1 if t>0 else -1)*abs(t)**square
    skin(layers,[[(x-w*curve(sin(a)),y+d*curve(cos(a)),z) for a in (i*tau/n for i in range(n))]
                 for z,w,d,x,y in path],tile,top)


def plate(mat,outline,y,depth,tile=2,bow=.02,tilt=0,wrap=0):
    # Domed breast/face shields. Model the sweep of the sheet only.
    m=atelier.mesh
    layer=m.loops.layers.uv.verify()
    if sum(a*d-b*c for (a,b),(c,d) in zip(outline,outline[1:]+outline[:1]))<0:
        outline=list(reversed(outline))
    x0,z0=map(min,zip(*outline))
    x1,z1=map(max,zip(*outline))
    cx,cz=[sum(v)/len(outline) for v in zip(*outline)]
    def at(x,z,offset):
        return m.verts.new((x,y+tilt*(z-cz)+wrap*(x-cx)**2+offset,z))
    def loc(x,z):
        return uv(tile,(x-x0)/(x1-x0),(z-z0)/(z1-z0))
    def face(verts,coords=None):
        f=m.faces.new(verts)
        f.material_index=mat
        if coords:
            f.smooth=True
            for loop,coord in zip(f.loops,coords):
                loop[layer].uv=coord
    back=[at(*p,depth) for p in outline]
    edge=[at(*p,0) for p in outline]
    center=at(cx,cz,-bow)
    face(list(reversed(back)))
    for i in range(len(edge)):
        face([back[i-1],back[i],edge[i],edge[i-1]])
        face([edge[i-1],edge[i],center],[loc(*outline[i-1]),loc(*outline[i]),loc(cx,cz)])


def line(m,path,r=.016,n=7):
    sinew(m,path,[r]*len(path),n)


shell([carbon,carbon,oxide,brass,oxide],[(-.155,.17,.138,0,0),(-.055,.265,.182,0,0),
      (.009,.287,.201,0,0),(.025,.298,.218,0,0),(.038,.298,.219,0,0),(.124,.275,.21,0,0)],3,20)
plate(oxide,[(-.125,.008),(-.096,-.128),(0,-.196),(.096,-.128),(.125,.008)],-.181,.093,7,.034,-.22)
plate(titan,[(-.12,.114),(-.098,.004),(.098,.004),(.12,.114)],-.245,.065,8,.01)
for s in sides:
    shell([oxide,oxide,paint,paint],[(-.091,.055,.052,s*.239,-.123),(-.052,.083,.073,s*.239,-.147),
          (.052,.086,.073,s*.217,-.159),(.061,.09,.078,s*.217,-.159),(.114,.08,.063,s*.217,-.159)],4,12,.54,1)
    plate(stripe,[(s*.055,.09),(s*.023,.09),(s*.012,.025),(s*.044,.025)],-.258,.01,0,0)
pelvis=mount('Pelvis',None,(0,0,.89))

# Armored abdominal scales articulate behind the breastplate.
shell([carbon]*4,[(0,.207,.148,0,0),(.158,.24,.188,0,0),(.27,.302,.211,0,0),
      (.45,.353,.236,0,0),(.584,.228,.184,0,0)],3,10)
for i in range(3):
    z=.064+.073*i
    w=.17+.021*i
    plate(oxide if i!=1 else titan,[(-w,z+.093),(0,z+.059),(w,z+.093),(w*.92,z),
          (0,z-.034),(-w*.92,z)],-.217-i*.024,.094,6,.037,-.23,1.23)
for s in sides:
    for i in range(3):
        q=i*.023
        line(brass if i==1 else oxide,[(s*(.225+q),-.05,.408),(s*(.271+q),-.128,.33),
             (s*(.279+q),-.105,.217),(s*(.244+q),-.051,.119),(s*.188,-.029,.082)],.016)
    line(titan,[(s*.132,.188,.533),(s*.199,.21,.617),(s*.316,.123,.588),(s*.392,.098,.414)],.033)
shell([oxide,oxide,paint,oxide,oxide],[(.238,.243,.208,0,0),(.317,.34,.248,0,0),(.459,.396,.247,0,0),
      (.524,.391,.209,0,.017),(.572,.333,.183,0,.012),(.593,.259,.157,0,.004)],4,20,.71,2)
for s in sides:
    # Paired swept plates tuck beneath the gorget.
    plate(paint,[(s*x,z) for x,z in [(.008,.309),(.086,.251),(.242,.283),(.338,.353),(.366,.435),
          (.312,.535),(.232,.574),(.04,.506)]],-.293,.103,5,.048,.155,1.18)
    plate(oxide,[(s*x,z) for x,z in [(.047,.479),(.154,.491),(.336,.562),(.321,.59),
          (.223,.606),(.117,.541),(.038,.521)]],-.267,.109,1,.022,.21,1.32)
    line(titan,[(s*.098,-.309,.292),(s*.172,-.321,.307),(s*.254,-.303,.339),(s*.311,-.273,.391)],.009,6)
    if s>0:
        for i in range(3):
            x=.205+.024*i
            plate(chalk,[(x,.48),(x+.011,.48),(x+.019,.512),(x+.008,.512)],-.306+i*.004,.02,0,0,.33)
plate(brass,[(-.091,.465),(.091,.465),(.071,.355),(0,.294),(-.071,.355)],-.349,.071,1,.01)
plate(carbon,[(-.065,.441),(.065,.441),(.054,.369),(0,.322),(-.054,.369)],-.362,.015,0,.004)
for s in sides:
    plate(chalk,[(.008*s,.423),(.049*s,.371),(.023*s,.371),(.008*s,.391)],-.368,.008,0,0)
plate(relay,[(-.012,.355),(0,.338),(.012,.355),(0,.368)],-.369,.009,0,0)
shell([oxide,titan,oxide,brass,oxide],[(.523,.275,.224,0,0),(.576,.269,.226,0,0),(.592,.256,.218,0,0),
      (.611,.236,.21,0,0),(.623,.234,.207,0,0),(.668,.218,.193,0,0)],3,20,.93,6)
spine=mount('Cuirass',pelvis,(0,0,.09))

# Sealed visor. The cheek sweep, temples and raised central spine carry the
# helmet silhouette when viewed from above.
shell([oxide,oxide,carbon,paint,paint,paint,paint,paint,paint],[(-.099,.098,.117,0,-.012),
      (-.065,.146,.152,0,0),(.025,.17,.176,0,.007),(.096,.183,.186,0,.006),
      (.131,.188,.19,0,.008),(.168,.171,.183,0,.008),(.203,.149,.158,0,.01),
      (.23,.108,.122,0,.021),(.244,.069,.089,0,.031),(.249,.037,.052,0,.026)],9,24,.88,2)
sinew(stripe,[(0,-.173,.132),(0,-.154,.174),(0,-.101,.221),(0,-.029,.249),
      (0,.081,.248),(0,.166,.188),(0,.188,.131)],[.018,.027,.035,.038,.034,.029,.017],8,0,.49)
plate(carbon,[(-.161,.118),(-.103,.138),(0,.113),(.103,.138),(.161,.118),(.146,.008),
      (.056,-.042),(-.056,-.042),(-.146,.008)],-.211,.097,0,.009,.12,2.1)
for s in sides:
    def mirror(face):
        return [(s*x,z) for x,z in face]
    plate(glass,mirror([(.007,.062),(.134,.098),(.15,.043),(.074,.006),(.016,.004)]),-.221,.046,0,.013,.03,1.05)
    plate(lens,mirror([(.012,.064),(.129,.085),(.127,.061),(.047,.026),(.016,.033)]),-.238,.019,0,.004,.09,1.2)
    plate(titan,mirror([(.004,.112),(.103,.158),(.172,.111),(.136,.098),(.011,.072)]),-.223,.071,1,.016,.28,2.27)
    plate(paint,mirror([(.044,-.035),(.064,.013),(.148,.053),(.17,.028),(.142,-.068),(.076,-.086)]),
          -.207,.086,7,.025,.11,1.74)
    for mat,x,r in [(oxide,.191,.095),(brass,.201,.066),(ink,.207,.049)]:
        pipe(mat,(s*(x-.027),0,.017),(s*x,0,.017),r,n=12)
    # Three protected radio slits in the ear cup and an illuminated core.
    for j in (-1,0,1):
        block(titan,(s*.209,.022*j,.017),(.006,.011,.061-.014*abs(j)))
    block(relay,(s*.213,0,.017),(.003,.009,.038))
    line(oxide,[(s*.052,-.212,-.096),(s*.115,-.199,-.108),(s*.172,-.121,-.059),(s*.171,-.051,.045)],.02)
    line(titan,[(s*.098,-.14,.121),(s*.128,-.078,.202),(s*.122,.019,.214),(s*.107,.132,.179)],.013)
plate(oxide,[(0,.043),(.083,-.014),(.068,-.104),(0,-.135),(-.068,-.104),(-.083,-.014)],-.249,.094,6,.023,.085)
plate(titan,[(0,.022),(.056,-.014),(.046,-.093),(0,-.112),(-.046,-.093),(-.056,-.014)],-.277,.041,8,.009)
mount('Helm',spine,(0,-.035,.737))

for s,tag in [(-1,'L'),(1,'R')]:
    # Dished pauldrons, low on the outside and cut away under the neck.
    rings=[]
    for z,w,d,x,k in [(-.138,.19,.207,.071,1),(-.114,.229,.246,.045,.95),(-.073,.245,.258,.042,.86),
          (-.059,.238,.252,.04,.79),(.012,.245,.266,.017,.66),(.083,.228,.248,.01,.51),
          (.143,.201,.217,-.01,.26),(.181,.157,.171,-.028,.14),(.202,.112,.129,-.043,.05),(.208,.091,.113,-.043,0)]:
        row=[]
        for i in range(24):
            a=tau*i/24
            u=-sin(a)
            v=cos(a)
            row.append((s*x+w*u*(1+.116*v*v),d*v*(1+.17*u*u),z-k*(.01*s*u+.011*cos(4*a))))
        rings.append(row)
    coat=stripe if s<0 else paint
    skin([oxide,titan,oxide,coat,coat,coat,coat,coat,oxide],rings,10,8)
    for i in range(2):
        x=.106+i*.044
        plate(chalk,mirror([(x,-.047),(x+.023,-.047),(x+.005,.091),(x-.019,.091)]),
              -.267+i*.018,.044,0,.004,.211,.17)
    plate(oxide,mirror([(-.093,-.035),(.028,-.043),(.073,.051),(.018,.126),(-.06,.094)]),
          -.273,.066,7,.021,.23,1.3)
    plate(titan,mirror([(-.067,.06),(.016,.088),(.028,.062),(-.018,.021),(-.033,.043),(-.063,.033)]),
          -.303,.03,1,.005,.23,1)
    # Rear-facing survival beacon, nested into the back of each shoulder.
    # The central bar carries relic color when seen from the follow camera.
    pressed(oxide,(s*.015,.259,.017),(.196,.094,.052),(-1.35,0,0))
    for j in (-1,0,1):
        block(relay if not j else brass,(s*.015+.056*j,.282,.022),
              (.082 if not j else .018,.016,.026),(.22,0,0))
    for k in (-1,1):
        line(oxide,[(s*.151,k*.16,.073),(s*.166,k*.121,.136),(s*.136,k*.07,.178),
                     (s*.084,k*.036,.199)],.014)
    mount('Guard'+tag,spine,(s*.394,0,.473))

    shell([oxide,carbon,oxide,paint,paint,carbon],[(-.376,.086,.091,s*.048,.02),
           (-.305,.118,.117,s*.061,.028),(-.272,.128,.131,s*.058,.023),
           (-.244,.146,.139,s*.052,.022),(-.171,.158,.146,s*.041,.016),
           (-.119,.15,.142,s*.026,.014),(0,.118,.118,0,0)],3,12)
    pipe(oxide,(-s*.073,.02,-.331),(s*.159,.02,-.331),.115,n=14)
    pipe(brass,(s*.148,.02,-.331),(s*.182,.02,-.331),.079,n=12)
    arm=mount('Arm'+tag,spine,(s*.421,0,.468))

    shell([carbon,titan,brass,oxide,paint,paint,paint,oxide,oxide],
          [(-.392,.098,.098,0,0),(-.359,.119,.119,0,0),(-.336,.125,.125,0,0),
           (-.311,.129,.129,0,0),(-.274,.137,.138,s*.009,0),(-.2,.154,.153,s*.011,0),
           (-.107,.172,.173,s*.014,0),(-.06,.162,.169,s*.016,.01),(-.031,.15,.154,s*.011,.016),
           (.028,.118,.106,0,.01)],11,16,.72,3)
    line(titan,[(s*.133,.029,-.27),(s*.158,-.016,-.214),(s*.188,-.018,-.133),(s*.151,-.049,-.038)],.017)
    plate(oxide,mirror([(-.082,-.081),(.127,-.05),(.144,-.142),(.067,-.273),
          (-.052,-.258),(-.086,-.191)]),-.177,.078,13,.021,-.207,1.5)
    line(brass,[(s*.126,-.079,-.048),(s*.128,-.123,-.098),
           (s*.134,-.111,-.221),(s*.103,-.063,-.294)],.012)
    plate(relay,[(-.037,-.307),(.037,-.307),(.031,-.323),(-.031,-.323)],-.136,.016,0,0)
    shell([carbon,oxide,carbon],[(-.512,.086,.086,0,-.013),(-.448,.112,.117,0,-.011),
          (-.409,.114,.118,0,-.012),(-.361,.093,.092,0,-.012)],12,12,.61)
    for i in range(4):
        y=-.119+i*.059
        z=-.481+.02*abs(i-1)
        sinew(ink,[(.069*s,y,z+.065),(.083*s,y,z),(.042*s,y,z-.063),(-.066*s,y,z-.043),(-.079*s,y,z+.016)],
              [.039,.041,.039,.037,.026],7)
        sinew(titan,[(s*.094,y,z+.043),(s*.107,y,z),(s*.064,y,z-.062)],
              [.026,.034,.023],6,0,.88)
    sinew(carbon,[(-.042*s,-.072,-.367),(-.064*s,-.152,-.422),(-.113*s,-.078,-.489)], [.063,.061,.043],9)
    mount('Fist'+tag,arm,(s*.046,.021,-.336))

    shell([carbon,oxide,paint,paint,paint,stripe,oxide,carbon],[(-.46,.103,.101,s*.061,-.058),
          (-.37,.124,.133,s*.054,-.046),(-.329,.148,.156,s*.054,-.046),(-.256,.169,.171,s*.048,-.033),
          (-.169,.173,.172,s*.04,-.016),(-.123,.17,.165,s*.034,-.01),(-.095,.156,.159,s*.028,0),
          (-.068,.128,.128,s*.022,0),(-.044,.101,.085,0,.013)],4,16)
    plate(oxide,mirror([(-.072,-.122),(.13,-.086),(.178,-.161),(.137,-.277),
          (.043,-.341),(-.067,-.276)]),-.201,.098,14,.022,.184,1.42)
    for x in (-.11,.12):
        pipe(titan,(s*.061+x,.053,-.23),(s*.061+x,-.015,-.427),.028,n=8)
    pipe(oxide,(-s*.065,-.057,-.446),(s*.196,-.057,-.446),.112,n=14)
    thigh=mount('Thigh'+tag,pelvis,(s*.156,0,0))

    shell([ink,stripe,oxide,oxide,paint,paint,oxide],[(-.358,.116,.117,s*.015,.057),
           (-.318,.134,.146,s*.014,.041),(-.292,.132,.141,s*.014,.041),
           (-.267,.124,.132,s*.016,.054),(-.162,.142,.156,s*.009,.019),
           (-.101,.153,.158,s*.01,.012),(-.045,.139,.142,s*.01,.006),(.008,.113,.11,0,0)],6,16)
    plate(paint,[(-.142,-.081),(-.087,-.309),(0,-.327),(.086,-.298),(.153,-.083),
          (.121,.009),(-.123,.013)],-.156,.109,13,.034,-.28,1.57)
    plate(oxide,[(-.136,.055),(-.071,.133),(.062,.139),(.138,.068),(.109,-.067),
          (.018,-.133),(-.102,-.078)],-.205,.128,2,.017,.134,1.39)
    plate(titan,[(-.095,.049),(-.059,.091),(.073,.086),(.106,.037),(.048,-.034),
          (-.054,-.034)],-.23,.036,7,.01,.095,.57)
    for side in sides:
        pipe(titan,(side*.102,.079,-.085),(side*.106,.133,-.311),.022,n=8)
    leg=mount('Shank'+tag,thigh,(s*.061,-.058,-.446))

    shell([carbon,ink,oxide,titan,paint,oxide,oxide],[(-.102,.128,.214,0,-.054),
          (-.068,.139,.231,0,-.053),(-.044,.138,.228,0,-.053),(.005,.135,.219,0,-.053),
          (.043,.132,.207,0,-.047),(.067,.126,.162,0,-.01),(.091,.118,.138,0,.004),
          (.123,.103,.109,0,.021)],12,16,.48,15)
    plate(titan,[(-.112,.044),(-.077,.063),(.063,.064),(.116,.039),(.118,-.026),(-.116,-.026)],
          -.275,.066,7,.012,.39,1.99)
    for j in range(3):
        y=-.139+j*.055
        z=.06+.017*j
        line(oxide,[(-.123,y,z-.052),(-.098,y,z),(0,y,z+.021),(.098,y,z),(.123,y,z-.052)],.017,6)
    mount('Boot'+tag,leg,(s*.013,.057,-.341))

save('marine')
