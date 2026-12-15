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


def mount(name,parent,pos,bevel=.004):
    obj=finish(name,bevel)
    obj.location=pos
    obj.parent=parent
    edge=obj.modifiers.get('Machined edges')
    edge.segments=2
    edge.use_clamp_overlap=False
    edge.width=bevel
    return obj


def suit(mat,sections,profile=None,smooth=False):
    # Plan view of the breastplate. Raised sternum, swept sides and spine.
    if profile is None:
        profile=[(0,-1.11),(.56,-.92),(.88,-.65),(1,-.28),(.97,.57),(.63,.91),
                 (0,1.02),(-.63,.91),(-.97,.57),(-1,-.28),(-.88,-.65),(-.56,-.92)]
    loft(mat,[[(x+u*w,y+v*d,z) for u,v in profile] for z,w,d,x,y in sections],smooth)


def shield(mat,outline,y,depth,tilt=0,wrap=0):
    # Frontal profile with a sloping bevel on each edge. Keep silhouette
    # polygons counterclockwise in the XZ plane, regardless of handedness.
    cx=sum(x for x,z in outline)/len(outline)
    cz=sum(z for x,z in outline)/len(outline)
    if sum(u*v2-v*u2 for (u,v),(u2,v2) in zip(outline,outline[1:]+outline[:1]))<0:
        outline=list(reversed(outline))
    loft(mat,[[(cx+(x-cx)*r,y-depth*t+(z-cz)*tilt+wrap*abs(x-cx),cz+(z-cz)*r) for x,z in outline]
         for r,t in [(.88,0),(1,.19),(.99,.69),(.85,1)]])


def band(m,x,y,z,w,d,h,n=16):
    loft(m,[[(x+w*r*cos(a),y+d*r*sin(a),z+h*t) for a in (i*tau/n for i in range(n))]
            for t,r in [(0,.87),(.21,1),(.78,1),(1,.89)]],True)


def screw(x,y,z,r=.012,m=titan):
    pipe(m,(x,y+.006,z),(x,y-.006,z),r,n=8)
    pipe(carbon,(x,y-.006,z),(x,y-.008,z),r*.48,n=6)


def bundle(m,points,r):
    sinew(m,points,[r]*len(points),10)


def hose_arc(s):
    for i in range(3):
        q=i*.024
        bundle(carbon if i!=1 else brass,[(s*(.23+q),-.05,.455),(s*(.27+q),-.125,.384),
                (s*(.31+q),-.127,.213),(s*(.257+q),-.062,.121)],.016)


# Pelvis, utility belt and the locking clasp.
suit(carbon,[(-.16,.155,.145,0,0),(-.044,.263,.177,0,0),(.103,.217,.151,0,0)])
shield(oxide,[(-.15,.011),(.15,.011),(.093,-.159),(0,-.194),(-.093,-.159)],-.134,.083,-.18)
band(oxide,0,0,.005,.292,.229,.129,20)
for i in range(16):
    a=tau*i/16
    panel(brass if i%4==0 else titan,(.269*cos(a),.21*sin(a),.073),(.069,.076,.089),(0,0,a))
for s in sides:
    panel(oxide,(s*.221,-.166,.026),(.127,.118,.165),(0,s*.14,s*.49))
    panel(paint,(s*.227,-.206,.065),(.131,.069,.081),(0,s*.14,s*.49))
    screw(s*.226,-.243,.056)
panel(titan,(0,-.236,.051),(.202,.063,.131))
panel(ink,(0,-.275,.051),(.146,.036,.094))
for i in [-1,0,1]:
    panel(stripe,(i*.034,-.296,.051),(.018,.012,.062),(0,.31,0))
pelvis=mount('Pelvis',None,(0,0,.89),.0025)

# Ribbed flexion joints and exposed hydraulic lines between the plates.
suit(carbon,[(0,.207,.148,0,0),(.158,.24,.188,0,0),(.45,.351,.23,0,0),(.584,.228,.184,0,0)])
for i in range(3):
    z=.067+.074*i
    w=.17+.021*i
    shield(oxide if i!=1 else titan,[(-w,z+.086),(0,z+.049),(w,z+.086),(w*.92,z),
           (0,z-.031),(-w*.92,z)],-.151-.013*i,.072,-.21,.23)
    for s in sides:
        x=s*(.192+i*.021)
        panel(ink,(x,-.044,z+.031),(.084,.201,.068),(0,-s*.2,s*.21))
        screw(s*w*.65,-.198-.012*i,z+.026,.009)
for s in sides:
    hose_arc(s)
    for i in range(4):
        screw(s*.141,-.182-i*.013,.072+.066*i,.011,brass)

# Broad sloping cuirass, separate upper mantle and asymmetric field repairs.
suit(oxide,[(.249,.243,.203,0,0),(.335,.34,.248,0,0),(.493,.395,.235,0,0),
     (.551,.372,.191,0,.016),(.588,.249,.159,0,.004)])
for s in sides:
    shield(paint,[(s*x,z) for x,z in [(.006,.317),(.065,.251),(.246,.287),(.355,.39),
           (.318,.53),(.244,.563),(.036,.5)]],-.204,.108,.125,.31)
    shield(oxide,[(s*x,z) for x,z in [(.047,.479),(.154,.491),(.336,.562),(.321,.59),
           (.223,.606),(.117,.541),(.038,.521)]],-.17,.101,.183,.21)
    for j in range(3):
        panel(ink,(s*(.246-j*.016),-.291,.395-j*.025),(.077,.024,.014),
              (.022,s*-.34,-s*.51))
    for x,z in [(.093,.323),(.213,.455),(.301,.409)]:
        screw(s*x,-.29+(.021 if x>.28 else 0),z)
    bundle(titan,[(s*.081,-.279,.294),(s*.134,-.293,.296),(s*.25,-.268,.337),
           (s*.281,-.244,.382)],.008)
    for i in range(3):
        screw(s*(.087+i*.034),-.286,.48+i*.012,.008,brass)
    panel(oxide,(s*.294,.138,.38),(.171,.158,.281),(0,.11*s,0))
    pipe(titan,(s*.207,.19,.261),(s*.232,.171,.621),.047)
    bundle(ink,[(s*.132,.188,.533),(s*.199,.21,.617),(s*.316,.123,.588),(s*.392,.098,.414)],.033)
# Enamel insignia, split keystone over the heart.
shield(brass,[(-.091,.461),(.091,.461),(.071,.355),(0,.298),(-.071,.355)],-.259,.069)
shield(ink,[(-.069,.449),(.069,.449),(.057,.367),(0,.321),(-.057,.367)],-.321,.011)
for s in sides:
    shield(chalk,[(.009*s,.426),(.049*s,.371),(.023*s,.371),(.009*s,.39)],-.335,.006)
panel(relay,(0,-.345,.352),(.023,.011,.014))
for i in range(4):
    panel(chalk,(.144+i*.022,-.318+i*.005,.418),(.012,.01,.054),(0,.31,-.27))
for i in range(3):
    band(oxide if i%2==0 else titan,0,0,.548+.046*i,.265-.024*i,.212-.012*i,.059,22)
spine=mount('Cuirass',pelvis,(0,0,.09),.0023)

# Sealed helmet with a stepped crest, twin brow, narrow amber optics and
# armoured breather. Its face is recessed behind an upturned blast collar.
suit(paint,[(-.103,.098,.117,0,-.012),(-.062,.147,.152,0,0),(.038,.171,.176,0,.007),
            (.134,.174,.181,0,.003),(.199,.142,.159,0,.016),(.234,.089,.092,0,.024),
            (.241,.048,.036,0,.041)],smooth=True)
suit(oxide,[(.099,.188,.187,0,0),(.132,.187,.196,0,0),(.148,.171,.164,0,0)])
panel(stripe,(0,.02,.22),(.067,.214,.042),(.038,0,0))
shield(carbon,[(-.161,.112),(-.103,.138),(0,.114),(.103,.138),(.161,.112),(.146,.008),
          (.056,-.042),(-.056,-.042),(-.146,.008)],-.116,.102,.13,.43)
for s in sides:
    def mirror(face):
        return [(s*x,z) for x,z in face]
    shield(glass,mirror([(.007,.062),(.134,.098),(.15,.043),(.074,.006),(.016,.004)]),-.174,.048,.03,.35)
    shield(lens,mirror([(.012,.058),(.129,.085),(.127,.061),(.047,.026),(.016,.033)]),-.201,.024,.11,.21)
    shield(titan,mirror([(.006,.102),(.103,.143),(.172,.111),(.136,.098),(.011,.072)]),-.174,.058,.26,.45)
    shield(paint,mirror([(.044,-.035),(.064,.013),(.148,.053),(.17,.028),(.142,-.068),(.076,-.086)]),
           -.147,.062,.1,.56)
    pipe(oxide,(s*.13,0,.017),(s*.192,0,.017),.094,n=18)
    pipe(brass,(s*.189,0,.017),(s*.202,0,.017),.068,n=16)
    pipe(ink,(s*.201,0,.017),(s*.209,0,.017),.044,n=12)
    panel(titan,(s*.191,.029,-.047),(.042,.083,.162),(.29,0,0))
    bundle(ink,[(s*.079,-.198,-.056),(s*.12,-.189,-.093),(s*.174,-.11,-.106),
                (s*.183,.013,-.092),(s*.14,.072,-.108)],.019)
    for j in range(3):
        panel(oxide,(s*.068,-.132+j*.041,.188+j*.012),(.021,.06,.025),(.237,.31*s,0))
    bundle(oxide,[(s*.013,-.162,.121),(s*.027,-.17,.169),(s*.049,-.129,.216),
           (s*.061,-.028,.231),(s*.04,.089,.224)],.009)
    screw(s*.102,-.207,-.028,.009,brass)
    screw(s*.132,-.185,.104,.009,brass)
shield(oxide,[(0,.051),(.083,-.014),(.068,-.104),(0,-.135),(-.068,-.104),(-.083,-.014)],-.169,.084,.085)
shield(titan,[(0,.035),(.054,-.012),(.046,-.093),(0,-.112),(-.046,-.093),(-.054,-.012)],-.242,.017)
for i in range(4):
    panel(ink,(0,-.262,-.017-i*.019),(.074,.008,.01))
head=mount('Helm',spine,(0,-.035,.737),.0014)

for s,tag in [(-1,'L'),(1,'R')]:
    # Floating shoulder guard above the servo gives a broad silhouette
    # without forcing the neck and clavicle to rotate with the forearm.
    pipe(oxide,(-s*.133,0,0),(s*.134,0,0),.165,n=24)
    suit(oxide,[(-.134,.183,.182,s*.04,0),(-.079,.224,.239,s*.045,0),(.066,.232,.247,0,0),
         (.153,.187,.191,-s*.011,.016),(.188,.109,.114,-s*.039,.013)])
    suit(stripe if s<0 else paint,[(-.065,.228,.243,s*.046,0),(-.03,.236,.258,s*.031,0),
         (.079,.239,.251,s*.009,0),(.156,.191,.213,-s*.016,.007),(.195,.126,.14,-s*.044,.007)],smooth=True)
    suit(titan,[(-.125,.224,.242,s*.053,0),(-.081,.241,.256,s*.044,0),(-.061,.234,.254,s*.042,0)],smooth=True)
    for k in range(3):
        panel(ink,(s*.221,.051*k-.074,.045),(.07,.029,.105),(0,s*.457,0))
    for k in range(2):
        panel(chalk,(s*(.099+.045*k),-.212,.039),(.034,.12,.143),(.22,s*-.17,s*.412))
    for k in range(3):
        screw(s*(-.062+k*.085),-.261+abs(k-1)*.025,-.087,.014)
    panel(oxide,(-s*.045,.032,.176),(.247,.239,.062))
    for i in range(-2,3):
        panel(carbon,(-s*.047,i*.031,.213),(.161,.017,.024))
    # Stamped brass lip with two reinforced lift points.
    for j in range(2):
        x=s*(.084+j*.103)
        y=-.188+.082*j
        bundle(titan,[(x-.029,y,.088),(x-.023,y-.024,.17),
             (x+.023,y-.024,.17),(x+.029,y,.088)],.012)
    shield(oxide,[(s*x,z) for x,z in [(-.095,-.031),(.043,-.043),(.064,.061),
           (.011,.118),(-.069,.093)]],-.242,.03,.29,.12)
    shield(titan,[(s*x,z) for x,z in [(-.075,.07),(.018,.089),(.029,.069),
           (-.015,.026),(-.029,.045),(-.069,.038)]],-.271,.011,.29,.12)
    screw(-s*.041,-.279,-.009,.013,brass)
    for k in range(4):
        panel(oxide,(s*.194,-.139+k*.085,.121),(.078,.039,.096),(0,s*.74,-.47+k*.29))
    pauldron=mount('Guard'+tag,spine,(s*.394,0,.473),.0023)

    # Biceps, forearm, wrist locking ring and individually articulated
    # knuckle guards. Elbow position leads into a pronated closed fist.
    sinew(carbon,[(0,0,0),(.031*s,0,-.106),(.052*s,.028,-.243),(.046*s,.023,-.344)],
          [.122,.159,.119,.099],14)
    for i in range(4):
        band(oxide,.039*s,.021,-.131-i*.043,.129,.135,.032)
    panel(paint,(.131*s,0,-.196),(.127,.241,.213),(.122,s*.084,0),.46)
    pipe(oxide,(-s*.084,.02,-.331),(s*.159,.02,-.331),.115,n=18)
    pipe(brass,(s*.135,.02,-.331),(s*.182,.02,-.331),.079,n=12)
    arm=mount('Arm'+tag,spine,(s*.421,0,.468),.0031)

    suit(oxide,[(-.324,.11,.105,0,0),(-.25,.148,.146,s*.01,0),(-.076,.164,.161,s*.014,0),
                (.041,.123,.123,0,0)])
    suit(paint,[(-.289,.123,.122,0,0),(-.251,.146,.159,0,0),(-.093,.168,.169,s*.016,0),
              (-.041,.149,.153,s*.016,0)])
    for j in range(4):
        panel(titan if j%2 else ink,(s*.063,-.149,-.101-j*.038),(.119,.031,.023),(.161,s*-.18,s*.32))
    bundle(brass,[(s*.123,-.079,-.048),(s*.121,-.123,-.098),
           (s*.137,-.111,-.221),(s*.103,-.063,-.294)],.013)
    for j in range(3):
        screw(s*.099,-.145,-.113-j*.047,.011)
    panel(stripe if s>0 else titan,(s*.153,-.024,-.137),(.074,.131,.273),(-.119,-s*.232,0))
    for k in range(3):
        panel(ink,(s*.19,-.021,-.051-k*.042),(.019,.059,.022))
    band(carbon,0,0,-.362,.111,.111,.089)
    band(brass,0,0,-.327,.132,.131,.031)
    band(titan,0,0,-.367,.121,.121,.026)
    for i in [-1,0,1]:
        panel(relay,(s*.044*i,-.122,-.312),(.022,.015,.013))
    panel(carbon,(0,-.017,-.429),(.197,.214,.185),(.17,.14*s,0))
    panel(oxide,(s*.076,-.023,-.422),(.087,.211,.142),(.17,.14*s,0))
    for i in range(4):
        y=-.119+i*.059
        z=-.481+.02*abs(i-1)
        sinew(ink,[(.069*s,y,z+.065),(.083*s,y,z),(.042*s,y,z-.063),(-.066*s,y,z-.043),(-.079*s,y,z+.016)],
              [.039,.041,.039,.037,.026],9)
        panel(titan,(s*.086,y,z-.009),(.061,.053,.069),(.18,s*-.29,0))
        panel(oxide,(s*.027,y,z-.079),(.102,.054,.041))
    sinew(carbon,[(-.042*s,-.072,-.367),(-.064*s,-.152,-.422),(-.113*s,-.078,-.489)], [.063,.061,.043],10)
    mount('Fist'+tag,arm,(s*.046,.021,-.336),.0021)

    # Hip to heel. Boot contact is on the sole at Z=-.443 in shank space.
    sinew(carbon,[(0,0,0),(s*.026,0,-.08),(s*.054,-.031,-.234),(s*.062,-.058,-.442)],
          [.106,.158,.146,.103],16)
    suit(paint,[(-.371,.123,.13,s*.054,-.046),(-.296,.161,.161,s*.049,-.041),
         (-.107,.159,.169,s*.029,0),(-.061,.131,.135,s*.021,0)])
    panel(oxide,(s*.162,-.022,-.196),(.121,.215,.283),(-.18,-s*.066,0))
    panel(stripe,(s*.182,-.046,-.117),(.114,.205,.048),(-.18,-s*.066,0))
    for j in range(4):
        panel(ink,(s*.083,-.183,-.131-j*.043),(.154,.035,.021),(.11,s*.041,s*.277))
    for x in (-.11,.12):
        pipe(titan,(s*.061+x,.053,-.23),(s*.061+x,-.015,-.427),.028,n=10)
    pipe(oxide,(-.065,-.057,-.446),(.196,-.057,-.446),.112,n=20) if s>0 else pipe(oxide,(-.196,-.057,-.446),(.065,-.057,-.446),.112,n=20)
    thigh=mount('Thigh'+tag,pelvis,(s*.156,0,0),.003)

    suit(oxide,[(-.358,.107,.099,s*.018,.069),(-.268,.117,.124,s*.016,.066),
                (-.094,.147,.152,s*.01,.012),(0,.121,.114,0,0)])
    shield(paint,[(-.142,-.081),(-.1,-.309),(.086,-.298),(.153,-.083),
                  (.121,.009),(-.123,.013)],-.041,.102,-.307,.211)
    shield(oxide,[(-.136,.055),(-.071,.133),(.062,.139),(.138,.068),(.109,-.067),
                  (.018,-.133),(-.102,-.078)],-.072,.137,.134,.326)
    shield(titan,[(-.095,.049),(-.059,.091),(.073,.086),(.106,.037),(.048,-.034),
           (-.054,-.034)],-.17,.048,.095,.154)
    for i in range(3):
        panel(brass if i==0 else carbon,(s*.112,-.067,-.151-i*.042),(.057,.061,.023),(.061,s*.165,s*.451))
    for side in sides:
        pipe(titan,(side*.102,.079,-.085),(side*.106,.133,-.311),.022,n=8)
    band(ink,s*.014,.041,-.345,.131,.135,.064)
    band(stripe,s*.014,.041,-.318,.134,.149,.031)
    leg=mount('Shank'+tag,thigh,(s*.061,-.058,-.446),.0021)
    panel(ink,(0,-.052,-.057),(.269,.46,.088),cut=.58)
    for j in range(8):
        panel(carbon,(0,-.232+j*.051,-.091),(.231,.036,.027),cut=.69)
    suit(oxide,[(-.055,.133,.216,0,-.046),(.022,.135,.218,0,-.055),(.093,.108,.122,0,.021)])
    shield(titan,[(-.112,.044),(-.077,.077),(.063,.074),(.116,.049),(.118,-.026),(-.116,-.026)],
           -.214,.066,.516,.336)
    for j in range(3):
        panel(paint,(0,-.146+.056*j,.056+.017*j),(.235,.051,.056),(.272,0,0))
    mount('Boot'+tag,leg,(s*.013,.057,-.341),.0028)

save('marine')
