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
extrusion(outline,[(-.5,.93),(-.45,1),(.37,1),(.46,.93),(.5,.91),(.5,.83),(.435,.81)])
finish('Deck',0)
extrusion([(-1,-1),(-.7,-1),(-.62,-.69),(.62,-.69),(.7,-1),(1,-1),(1,1),
           (.68,1),(.62,.67),(-.62,.67),(-.68,1),(-1,1)],
          [(-.5,.88),(-.44,1),(.44,1),(.5,.88)])
finish('Girder',0)
panel(iron,(0,0,0),(1,1,1),cut=.51)
for s in (-1,1):
    for t in (-1,1):
        panel(iron,(.443*s,.347*t,0),(.126,.237,.98))
    panel(iron,(.27*s,0,.477),(.074,.801,.073))
    for j in range(5):
        panel(iron,((j-2)*.095,s*.462,-.01),(.052,.09,.532))
for j in range(-2,3):
    panel(iron,(0,j*.108,.493),(.34,.056,.076))
finish('Hatch',0)
for name, path in [('Spindle',[(-.5,.76),(-.47,.98),(-.39,1),(-.37,.87),(.35,.87),(.37,1),(.46,1),(.5,.83),(.5,.62),(.46,.6)]),
                   ('Coupling',[(-.5,.8),(-.44,1),(.35,1),(.5,.85),(.5,.57),(.3,.54)])]:
    loft(iron,[[(cos(i*tau/20)*r, sin(i*tau/20)*r, z) for i in range(20)] for z,r in path],True)
    finish(name,0)
# Ring cross section with a raised double lip. The runtime can change the
# radius without stretching the moulding itself.
profile=[(-.94,-.65),(-.67,-1),(.68,-1),(1,-.57),(1,.47),(.67,.84),
         (.46,.84),(.46,.67),(-.43,.67),(-.52,1),(-.73,1),(-.94,.76)]
loft(iron, [[(cos(a)*(1+.1*r),-.1*h,sin(a)*(1+.1*r)) for a in (i*tau/80 for i in range(80))]
            for r,h in profile+[profile[0]]], False,False)
finish('Race',0)
# A single continuous energy shell for shields, orbs and the singularity.
loft(iron,[[(cos(a)*cos(b),sin(a)*cos(b),sin(b)) for a in (tau*i/30 for i in range(30))]
           for b in (-1.566+3.132*j/18 for j in range(19))],True)
finish('Flux',0)
sinew(iron,[(0,0,-.5),(.1,0,-.31),(.14,.02,.08),(.2,.07,.29),(.34,.27,.5)],
      [.11,.115,.084,.057,.003],6,.17,.41)
finish('Blade',0)
loft(iron,[[(r*cos(a),r*sin(a),h) for a in (i*tau/7+t for i in range(7))]
         for r,h,t in [(.02,-.5,0),(.45,-.03,.12),(.39,.19,.53),(.02,.5,.75)]])
finish('Sliver',0)
sinew(iron,[(0,0,h) for h in [-.5,-.4,-.37,-.31,.45,.5]],[.05,.19,.11,.08,.006,.001],10, .28)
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
    else:
        loft(iron,rows)
    finish(name,0 if tiny else .042)

# Shoulder-mounted relic projector. The retracting ribs, saddle and shroud
# share the suit's livery, the lens carries the chosen relic's light.
panel(black,(0,.02,-.102),(.221,.384,.122),cut=.62)
panel(iron,(0,0,-.074),(.25,.39,.066))
pipe(ink,(0,.241,0),(0,-.266,0),.121,.104,24)
for k in range(8):
    a=tau*k/8
    u,v=cos(a),sin(a)
    panel(trim if k not in (2,6) else iron,(u*.101,.023,v*.101),(.034,.362,.084),(0,-a,0))
    for j in range(3):
        panel(black,(u*.122,.069+j*.042,v*.122),(.009,.021,.063),(0,-a,0))
    pipe(alum,(u*.077,-.265,v*.077),(u*.077,-.294,v*.077),.009,n=6)
for i,(y,r,d,m) in enumerate([(.226,.111,.035,ink),(.241,.093,.017,alum),(.263,.074,.034,plasma),
          (.273,.056,.033,ink),(-.162,.125,.023,ink),(-.177,.122,.009,alum),(-.223,.116,.01,plasma),
          (-.235,.108,.038,iron),(-.253,.103,.024,ink),(-.271,.096,.011,alum),(-.283,.072,.022,black),
          (-.299,.065,.008,plasma),(-.304,.049,.008,ink),(-.318,.038,.023,power)]):
    pipe(m,(0,y,0),(0,y-d,0),r,n=24)
for s in (-1,1):
    hose(ink,[(.076*s,.13,0),(.137*s,.18,-.034),(.149*s,.193,-.12),(.094*s,.122,-.174)],.02)
    panel(plasma,(s*.117,-.049,0),(.008,.123,.022))
finish('Projector',.002)
panel(ink,(0,0,0),(.438,.231,.542),cut=.46)
panel(trim,(0,.057,0),(.38,.206,.49),cut=.62)
panel(black,(0,.156,0),(.293,.054,.349))
for i in range(-2,3):
    panel(power,(0,.184,.063*i),(.21-.012*abs(i),.019,.034))
for s in (-1,1):
    x=s*.191
    pipe(iron,(x,.04,-.21),(x,.04,.289),.069,n=16)
    for i in range(7):
        pipe(alum if i%2 else ink,(x,.04,.012+i*.034),(x,.04,.031+i*.034),.076,n=16)
    pipe(plasma,(x,.04,.248),(x,.04,.269),.078,n=16)
    pipe(ink,(x,.04,.286),(x,.04,.312),.058,n=16)
    hose(iron,[(x,.04,-.189),(x,.09,-.26),(s*.058,.114,-.28),(0,0,-.21)],.024)
finish('Reactor',.003)

# First aid vial, power cell, field ration, cargo case and volatile drums.
for name,r,h,paintMat in [('Fuel',.404,1,red),('Canister',.161,.49,field),('Vial',.157,.295,red)]:
    def band(mat,z,d,radius):
        pipe(mat,(0,0,z*h),(0,0,(z+d)*h),r*radius,n=24)
    band(paintMat,.024,.98,.957)
    for z in [.015,.209,.781,.966]:
        band(black,z,.047,1.044)
        band(iron,z+.009,.024,1.057)
    band(ink,1,.031,.89)
    band(heat if name=='Fuel' else alum,1.031,.02,.674)
    band(iron,1.052,.051,.51)
    for i in range(12):
        a=i*tau/12
        if name=='Fuel':
            panel(gold,(cos(a)*r*.957,sin(a)*r*.957,h*.51),(.026,r*.165,h*.249),(.53,0,a))
        pipe(alum,(cos(a)*r*.795,sin(a)*r*.795,h*1.013),(cos(a)*r*.795,sin(a)*r*.795,h*1.049),r*.045,n=6)
    if name=='Vial':
        for a in [0,pi/2]:
            panel(power,(0,0,h*1.112),(.211,.067,.029),(0,0,a))
            for s in (-1,1):
                panel(power,(0,s*r,.148),(.231,.029,.048),(0,a,0))
    elif name=='Fuel':
        for a in [-.78,.78]:
            panel(gold,(0,0,1.108),(.3,.052,.025),(0,0,a))
        for z in (.315,.682):
            band(gold,z,.038,.985)
    else:
        band(ink,1.08,.12,.43)
        hose(iron,[(-.141,0,.45),(-.121,0,.6),(-.078,0,.612),(.082,0,.612),(.14,0,.46)],.016)
    finish(name,.004)
pipe(shell,(0,0,0),(0,0,.172),.061,.086,18)
pipe(alum,(0,0,.164),(0,0,.179),.09,n=18)
pipe(ink,(0,0,.178),(0,0,.182),.076,n=18)
hose(shell,[(.072,0,.14),(.123,0,.134),(.126,0,.089),(.108,0,.05),(.068,0,.044)],.012)
finish('Cup',.002)
panel(ink,(0,0,.231),(.556,.556,.459))
for s in [-1,1]:
    panel(iron,(0,0,.231+s*.193),(.59,.59,.075))
    for t in [-1,1]:
        panel(ochre,(s*.234,t*.234,.237),(.091,.091,.459))
        panel(alum,(s*.144,0,.244),(.053,.565,.48))
        panel(gold,(0,s*.276,.264),(.123,.023,.052))
    for i in range(-2,3):
        panel(ochre,(i*.076,s*.267,.224),(.071,.033,.279))
panel(shell,(0,0,.463),(.122,.182,.027))
finish('Crate',.004)
panel(iron,(0,0,.88),(.85,.632,1.76),cut=.62)
panel(ink,(0,-.3,1),(.548,.13,1.08))
for s in [-1,1]:
    panel(ochre,(s*.302,0,.912),(.097,.714,1.78))
    pipe(iron,(s*.531,.325,.918),(s*.531,-.393,.918),.216,n=16)
    pipe(ink,(s*.531,-.38,.918),(s*.531,-.794,.918),.1,n=16)
    hose(ink,[(s*.55,0,.971),(s*.517,0,1.32),(s*.374,0,1.53)],.066)
for i in range(8):
    panel(plasma if i>3 else alum,(0,-.374,.68+i*.105),(.319,.042,.054))
finish('Casket',.009)

save('forge')
