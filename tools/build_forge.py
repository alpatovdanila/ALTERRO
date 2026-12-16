"""Industrial castings, fractured shale and field gear. Run with blender -b -P tools/build_forge.py."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
from atelier import *
import atelier

red = surface('Vermilion',0xCE2711,.42,.3)
gold = surface('Warning',0xF5AD25,.43,.42)
black = surface('Rubber',0x12161B,.68,.12)
trim = surface('Enamel',0x536993,.37,.45)
plasma = surface('Plasma',0x6CEAFF,.2,.1,3)
power = surface('Power',0xC6EFFF,.3,.1,4)
field = surface('Olive',0x567053,.58,.21)

# The ribbed truss, press-formed decking and folded edge trim use independent
# profiles. Parameterize their proportions at placement time in the deck plan.
def extrusion(corners, sections):
    loft(iron,[[(x*r,y*r,h) for x,y in corners] for h,r in sections])


outline=[(-.86,-1),(-.28,-1),(-.2,-.91),(.2,-.91),(.28,-1),(.86,-1),
         (1,-.86),(1,.86),(.86,1),(-.86,1),(-1,.86),(-1,-.86)]
# Fine rebates, pressed seams and hatch ribs live in the trim normal atlas.
extrusion(outline,[(-.5,.96),(.34,1),(.5,.91)])
finish('Deck',0)
pressed(iron,(0,0,0),(1,1,1),cut=.21)
finish('Trim',0)
extrusion([(-1,-1),(-.7,-1),(-.62,-.69),(.62,-.69),(.7,-1),(1,-1),(1,1),
           (.68,1),(.62,.67),(-.62,.67),(-.68,1),(-1,1)],
          [(-.5,1),(.5,.94)])
finish('Girder',0)
panel(iron,(0,0,0),(1,1,1),cut=.51)
for s in (-1,1):
    for t in (-1,1):
        pressed(iron,(.443*s,.347*t,0),(.126,.237,.98))
    pressed(iron,(.27*s,0,.477),(.074,.801,.073))
finish('Hatch',0)
for name,n,path in [
    ('Spindle',16,[(-.5,.88),(-.45,1),(-.37,.87),(.35,.87),(.39,1),(.5,.85),(.5,.62),(.46,.6)]),
    ('Coupling',16,[(-.5,.84),(.3,1),(.5,.85),(.5,.57),(.3,.54)]),
    ('Stem',7,[(-.5,.84),(-.36,1),(.5,.87)]),
    ('Washer',10,[(-.5,.82),(.32,1),(.5,.84)])]:
    loft(iron,[[(cos(i*tau/n)*r, sin(i*tau/n)*r, z) for i in range(n)] for z,r in path],True)
    finish(name,0)
# Ring cross section with a raised double lip. The runtime can change the
# radius without stretching the moulding itself.
profile=[(-.94,-.65),(.68,-1),(1,-.57),(1,.47),(.67,.84),(-.52,1),(-.94,.76)]
loft(iron, [[(cos(a)*(1+.1*r),-.1*h,sin(a)*(1+.1*r)) for a in (i*tau/48 for i in range(48))]
            for r,h in profile+[profile[0]]], False,False)
finish('Race',0)
# A single continuous energy shell for shields, orbs and the singularity.
loft(iron,[[(cos(a)*cos(b),sin(a)*cos(b),sin(b)) for a in (tau*i/20 for i in range(20))]
           for b in (-1.566+3.132*j/12 for j in range(13))],True)
finish('Flux',0)
# Luminous pellet at gameplay distance, separate from the hero's large shield.
loft(iron,[[(cos(a)*r,sin(a)*r,z) for a in (i*tau/8 for i in range(8))]
           for z,r in [(-.5,.19),(-.31,.41),(.07,.5),(.34,.38),(.5,.13)]],True)
finish('Bolt',0)
# Creased, tapered blade of dried grass. The underside shares the same skin.
rows=[]
for x,y,z,w in [(0,0,-.5,.1),(.1,0,-.22,.11),(.16,.06,.17,.07),(.34,.27,.5,.006)]:
    rows.append([atelier.mesh.verts.new((x+k*w,y+k*z*.09,z)) for k in (-1,1)])
for a,b in zip(rows,rows[1:]):
    atelier.mesh.faces.new((a[0],a[1],b[1],b[0])).material_index=iron
finish('Blade',0)
loft(iron,[[(r*cos(a),r*sin(a),h) for a in (i*tau/5+t for i in range(5))]
         for r,h,t in [(.18,-.5,0),(.45,-.03,.12),(.02,.5,.75)]])
finish('Sliver',0)
sinew(iron,[(0,0,h) for h in [-.5,-.4,-.31,.5]],[.05,.19,.08,.001],6, .28)
finish('Flare',0)
# Torn flanges, trample and chipped slate with slipped strata.
for name in ['Shrapnel','Scree','Stain']+['Cliff'+str(i) for i in range(6)]:
    tiny=name in ('Shrapnel','Scree','Stain')
    n=8 if tiny else 14
    outline=[rng.uniform(.63,1.22) for i in range(n)]
    lean=rng.uniform(-.42,.51)
    layers=[(-1,.68),(-.53,1),(.7,.82),(1,.28)] if tiny else [
        (-1,.8),(-.72,1),(-.31,.97),(-.27,.85),(.13,1),(.48,.83),(.52,.9),(.96,.75),(1,.34)]
    rows=[]
    for h,r in layers:
        row=[]
        for i,k in enumerate(outline):
            a=i*tau/n
            q=r*k*rng.uniform(.93,1.06)
            u,v=cos(a)*q,sin(a)*q
            row.append((u+lean*h,v-.17*h,h+.25*u-.13*v+rng.uniform(-.038,.038)))
        rows.append(row)
    if name=='Stain':
        face=atelier.mesh.faces.new([atelier.mesh.verts.new((x,0,y)) for x,y,z in rows[1]])
        face.material_index=iron
    elif name in ('Scree','Shrapnel'):
        # Keep the same random silhouette and seed for the large rock masters.
        loft(iron, [[row[i] for i in (0,1,3,5,6)] for row in (rows[0],rows[2])])
    else:
        loft(iron,rows)
    finish(name,0)

# A single skin per housing rather than a stack of capped cylinders.
def casting(profile,section,closed=True):
    rows=[[atelier.mesh.verts.new(p) for p in section(*params)] for mat,*params in profile]
    n=len(rows[0])
    if closed:
        atelier.mesh.faces.new(list(reversed(rows[0]))).material_index=profile[0][0]
        atelier.mesh.faces.new(rows[-1]).material_index=profile[-1][0]
    for (a,b),band in zip(zip(rows,rows[1:]),profile[1:]):
        for i in range(n):
            f=atelier.mesh.faces.new((a[i-1],a[i],b[i],b[i-1]))
            f.smooth=True
            f.material_index=band[0]


def housing(y,r,k=0):
    return [(cos(a)*r*(1+k*cos(6*a)),y,sin(a)*r*(1+k*cos(6*a))) for a in (i*tau/24 for i in range(24))]


casting([(ink,.283,.046),(plasma,.27,.078),(alum,.254,.097),(ink,.221,.112),(iron,.174,.123,.032),
         (trim,.114,.131,.071),(trim,-.074,.133,.071),(trim,-.137,.121,.046),(ink,-.166,.114),
         (alum,-.181,.119),(iron,-.212,.118),(plasma,-.229,.115),(ink,-.254,.108),
         (iron,-.281,.089),(alum,-.29,.072),(black,-.276,.065),(plasma,-.282,.053),
         (ink,-.299,.047),(power,-.321,.034)],housing)
for k in range(6):
    a=tau*k/6
    def track(r,y):
        return (r*cos(a),y,r*sin(a))
    sinew(ink,[track(.119,.176),track(.135,.108),track(.142,.017),track(.14,-.081),track(.12,-.15)],
          [.011,.024,.021,.017,.007],6,0,.7)
    sinew(plasma,[track(.153,.061),track(.154,.019),track(.15,-.078)],[.005,.008,.003],5)
for s in (-1,1):
    hose(ink,[(.076*s,.13,0),(.137*s,.18,-.034),(.149*s,.193,-.12),(.094*s,.122,-.174)],.02)
panel(black,(0,.02,-.121),(.221,.384,.122),cut=.62)
finish('Projector',0)


def pack_frame(z,w,d,cy):
    return [(w*cos(a)*(1+.29*sin(a)**2),cy+d*sin(a)*(1+.31*cos(a)**2),z) for a in (i*tau/16 for i in range(16))]


casting([(ink,-.278,.121,.093,0),(iron,-.226,.172,.143,.01),(trim,-.151,.19,.153,.01),
         (trim,.114,.206,.164,.012),(ink,.153,.208,.163,.01),(trim,.22,.187,.134,.01),
         (trim,.259,.129,.117,0),(iron,.276,.106,.091,0)],pack_frame)
for i in range(5):
    z=.126-.061*i
    w=.102-.009*abs(i-2)
    sinew(power,[(-w,.166,z),(0,.187,z-.031),(w,.166,z)],[.008,.022,.008],6,0,.57)
for s in (-1,1):
    x=s*.188
    def flue(z,r):
        return [(x+cos(a)*r,.042+sin(a)*r,z) for a in (i*tau/12 for i in range(12))]
    casting([(ink,-.216,.036),(iron,-.144,.079),(iron,.081,.087),(ink,.109,.081),(iron,.174,.076),
             (alum,.198,.083),(ink,.239,.083),(plasma,.268,.083),(iron,.304,.074),(ink,.309,.051),
             (black,.256,.039)],flue)
    hose(iron,[(x,.04,-.189),(x,.09,-.26),(s*.058,.114,-.28),(0,0,-.21)],.024)
    hose(ink,[(s*.17,.08,-.204),(s*.15,.176,-.081),(s*.142,.184,.128),(s*.123,.117,.225)],.02)
finish('Reactor',0)


# Pressed drums with a recessed bung and a hazard stripe following the shell.
for name,r,h,paintMat in [('Fuel',.404,1,red),('Canister',.161,.49,field),('Vial',.157,.295,red)]:
    fuel=name=='Fuel'
    n=18 if fuel else 10
    def drum(t,radius):
        return [(cos(a)*r*radius,sin(a)*r*radius,h*t) for a in (i*tau/n for i in range(n))]
    stripe=gold if fuel else paintMat
    if not fuel:
        casting([(ink,0,.86),(iron,.04,1.035),(paintMat,.09,.955),(paintMat,.94,.955),
                 (iron,.99,1.032),(alum,1.03,.82),(ink,1.045,.56),(iron,1.08,.44)],drum)
    else:
        casting([(ink,0,.899),(iron,.024,1.035),(iron,.066,1.035),(black,.078,.953),(paintMat,.201,.951),
             (iron,.219,1),(ink,.258,1),(paintMat,.282,.953),(stripe,.321,.953),(paintMat,.674,.953),
             (stripe,.713,.953),(paintMat,.746,.953),(iron,.771,1),(ink,.802,1),(paintMat,.82,.955),
             (paintMat,.956,.955),(iron,.978,1.032),(ink,1.029,1.032),(iron,1.037,.928),
             (black,1.011,.86),(paintMat,1.022,.699),(heat if fuel else alum,1.041,.561),
             (ink,1.065,.511),(iron,1.082,.434)],drum)
    if name=='Vial':
        for a in [0,pi/2]:
            pressed(power,(0,0,h*1.112),(.211,.067,.029),(0,0,a))
            for s in (-1,1):
                pressed(power,(0,s*r,.148),(.231,.029,.048),(0,a,0))
    elif fuel:
        for i in range(12):
            a=i*tau/12
            strip=[]
            for j in range(5):
                angle=a-.249*j/4
                strip.append([atelier.mesh.verts.new((cos(t)*r*.957,sin(t)*r*.957,.362+.068*j))
                              for t in (angle-.075,angle+.075)])
            for p,q in zip(strip,strip[1:]):
                f=atelier.mesh.faces.new([p[0],p[1],q[1],q[0]])
                f.material_index=gold
                f.smooth=True
        for a in [-.78,.78]:
            pressed(gold,(0,0,1.091),(.3,.052,.025),(0,0,a))
        for s in (-1,1):
            pipe(ink,(s*.286,.017,.999),(s*.286,.017,1.042),.044,n=8)
            pipe(alum,(s*.286,.017,1.037),(s*.286,.017,1.054),.027,n=6)
    else:
        hose(iron,[(-.141,0,.45),(-.121,0,.6),(-.078,0,.612),(.082,0,.612),(.14,0,.46)],.016)
    finish(name,0)
# Single tapered shell, rolled lip, recessed dark liquid and a swept handle.
def rim(z,r):
    return [(cos(a)*r,sin(a)*r,z) for a in (i*tau/10 for i in range(10))]
casting([(shell,0,.063),(shell,.164,.087),(alum,.181,.089),(ink,.176,.075)],rim)
sinew(shell,[(.072,0,.14),(.123,0,.132),(.119,0,.058),(.067,0,.044)],[.013,.014,.013,.012],4)
finish('Cup',0)
# Tapered transport case, integral corner ribs, latches and a recessed lid.
def case(z,w,a):
    return [(w*x,w*y,z) for x,y in [(-a,-1),(a,-1),(1,-a),(1,a),(a,1),(-a,1),(-1,a),(-1,-a)]]


casting([(ink,0,.252,.79),(iron,.035,.293,.8),(ink,.081,.293,.82),(ink,.109,.262,.74),
         (ochre,.334,.262,.74),(ink,.367,.271,.8),(iron,.397,.296,.8),(iron,.443,.296,.79),
         (ink,.468,.268,.69),(iron,.468,.229,.72),(ink,.442,.213,.74)],case)
for s in (-1,1):
    for t in (-1,1):
        sinew(iron,[(.238*s,.238*t,.012),(.247*s,.247*t,.222),(.238*s,.238*t,.44)],
              [.043,.058,.043],5,0,.8)
        pressed(ink,(s*.133,t*.269,.218),(.036,.054,.308))
    pressed(ink,(0,s*.276,.34),(.149,.047,.145),cut=.43)
    pressed(gold,(0,s*.301,.354),(.105,.029,.051))
    pressed(iron,(s*.274,0,.214),(.036,.349,.184),cut=.56)
    pressed(alum,(s*.125,0,.46),(.032,.44,.037))
pressed(shell,(0,0,.449),(.109,.192,.013))
finish('Crate',0)
panel(iron,(0,0,.88),(.85,.632,1.76),cut=.62)
panel(ink,(0,-.3,1),(.548,.13,1.08))
for s in [-1,1]:
    panel(ochre,(s*.302,0,.912),(.097,.714,1.78))
    pipe(iron,(s*.531,.325,.918),(s*.531,-.393,.918),.216,n=16)
    pipe(ink,(s*.531,-.38,.918),(s*.531,-.794,.918),.1,n=16)
    hose(ink,[(s*.55,0,.971),(s*.517,0,1.32),(s*.374,0,1.53)],.066)
for i in range(8):
    panel(plasma if i>3 else alum,(0,-.374,.68+i*.105),(.319,.042,.054))
finish('Casket',0)

save('forge')
