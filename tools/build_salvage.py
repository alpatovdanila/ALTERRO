"""Regenerate resources/masters/models/salvage.glb with Blender 5 in background mode.

blender --background --factory-startup --python-exit-code 1 --python tools/build_salvage.py
"""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
from atelier import *
import atelier

def axial(mat, a, b, r, end=None):
    pipe(mat, (0, a, 0), (0, b, 0), r, end, 36)


# A separated nacelle with a crushed lip and stripped cowling.
axial(iron, -.68, .68, .76, .52)
axial(ink, .66, 1.01, .53, .36)
for y in (.63, .77, .91):
    axial(alum, y, y+.034, .59-.54*(y-.63))
axial(ochre, -.74, -.63, .81)
axial(ink, -.781, -.731, .72)
axial(heat, -.786, -.78, .506)
axial(iron, -.802, -.79, .432)
axial(ink, -.97, -.79, .11, .26)
for i in range(24):
    ang = tau*i/24
    x, z = cos(ang), sin(ang)
    block(iron if i % 3 else alum, (.405*x, -.849, .405*z), (.475, .068, .087), (.37, -ang, 0))
    if i in (4, 5, 6, 12, 13):
        continue
    block(shell if i % 5 else ochre, (.742*x, -.26, .742*z), (.07, .784, .171), (0, -ang, -.097))
    block(iron, (.77*x, -.86, .77*z), (.114, .28, .187), (0, -ang, .038))
    block(alum, (.765*x, -1.01, .765*z), (.095, .03, .107), (0, -ang, 0))
    block(ink, (.68*x, .27, .68*z), (.069, .435, .104), (0, -ang, -.16))
for i in range(9):
    x = -.42+i*.087
    hose((ink, ochre, iron)[i % 3], [(x, -.67, .74), (x+.04, -.44, .75+rng.random()*.16),
         (x+.066, -.12, .74+rng.random()*.2), (x-.028, .14, .75), (x-.12, .6, .54)], .027)
finish('Nacelle')

# Layered, buckled skin broken across its longitudinal spars.
for i in range(9):
    x = (i-4)*.218
    height = rng.uniform(1.05, 1.79)
    tilt = rng.uniform(-.17, .1)
    block(iron if i % 3 else shell, (x, .06, height/2), (.212, .16, height), (tilt, 0, 0))
    block(ink, (x-.091, -.06, height/2), (.041, .09, height+.07), (tilt, 0, 0))
    block(ochre, (x, -.174, .52), (.174, .06, .23), (.04, 0, 0))
    for j in range(3):
        block(alum, (x, -.174, .85+j*.071), (.124, .032, .027))
    pipe(iron, (x, .03, height-.13), (x+tilt, .135, height+.25), .025, .014, 7)
for z in (.286, .697, 1.13):
    block(iron, (0, -.16, z), (2, .14, .095), (0, .04, 0))
    for i in range(5):
        pipe(alum, (i*.4-.8, -.261, z), (i*.4-.8, -.219, z), .035, n=6)
for i in range(3):
    hose((ink, iron, ochre)[i], [(-.98, 0, 1.12), (-.68, -.32, 1-i*.11), (-.3, -.47, .77-i*.14),
        (.41, -.42, .65-i*.069), (.87, -.29, .9-i*.045)], .029)
finish('Fracture')

# A six-wheel survey rover, leaning into a collapsed cargo cage.
block(ink, (0, 0, 0), (2.33, 1.12, .39))
block(iron, (.32, 0, .32), (1.45, 1.08, .35))
block(shell, (-.79, 0, .33), (.91, 1.16, .74), (0, -.12, 0))
block(glass, (-.84, 0, .49), (.926, 1.186, .243), (0, -.12, 0))
block(ochre, (-.86, 0, .72), (.947, 1.2, .11), (0, -.12, 0))
for s in (-1, 1):
    for x in (-.88, 0, .83):
        pipe(ink, (x, s*.496, -.12), (x, s*.802, -.12), .346, n=18)
        pipe(iron, (x, s*.806, -.12), (x, s*.817, -.12), .234)
        pipe(ochre, (x, s*.816, -.12), (x, s*.869, -.12), .105, n=8)
        for j in range(14):
            a = tau*j/14
            block(ink, (x+.346*cos(a), s*.662, -.12+.346*sin(a)), (.059, .32, .067), (0, -a, .036))
    for j in range(6):
        x=j*.215-.2
        block(iron, (x, .548*s, .46), (.08, .09, .806))
        block(shell, (x, 0, .86), (.077, 1.14, .08))
    block(ink, (.36, s*.54, .87), (1.31, .092, .086))
    block(heat, (-1.254, s*.395, .178), (.059, .173, .124))
for i in range(4):
    block(ochre, (.4, i*.25-.375, .602), (1.26, .2, .21))
# The driver-side hatch has jammed open. The opposite window lost its seal.
panel(ink,(-.866,-.134,.792),(.737,.749,.064),(0,-.12,0))
panel(iron,(-.866,-.29,.932),(.652,.518,.088),(.66,-.12,0))
for i in range(4):
    panel(alum,(-1.122+i*.157,-.366,.943),(.042,.387,.173),(.66,-.12,0))
for s in (-1,1):
    hose(iron,[(-1.269,s*.557,.284),(-1.281,s*.59,.708),(-1.164,s*.596,.782),(-.447,s*.607,.87),
         (-.35,s*.57,.774),(-.313,s*.552,.26)],.044)
    panel(iron,(-.68,s*.593,.596),(.091,.081,.361),(0,-.17,0))
    panel(iron,(-1.282,s*.211,.472),(.098,.061,.477),(0,-.144,0))
for j in range(4):
    hose(ink if j%2 else ochre,[(.871,.59,.78),(.681,.269,.953),(.46,.196+j*.093,.947),
         (.125,-.041+j*.114,1.02),(-.151,-.158+j*.11,.909),(-.214,-.283,.731)],.032)
finish('Rover', .012)

# Vented crucible with radial fins, flanges and an open glowing throat.
for z, r, material in [(0, .98, ink), (.21, .94, iron), (.93, .95, ink), (1.32, 1.05, iron), (1.44, .925, heat)]:
    pipe(material, (0, 0, z), (0, 0, z+.13), r, n=32)
pipe(ink, (0, 0, .13), (0, 0, 1.42), .92, .99, 32)
for i in range(16):
    a=tau*i/16
    x, y = cos(a), sin(a)
    for r, z, dims, mat in [(1,.764,(.126,.31,1.22),iron), (1.08,.94,(.056,.22,.069),heat),
                             (1.01,1.486,(.238,.346,.31),ochre if i % 4 == 0 else ink)]:
        block(mat, (r*x, r*y, z), dims, (0, .068, a))
    pipe(alum, (x,y,1.603), (x,y,1.678), .057, n=6)
finish('Crucible')

# Sculpted leaves with a folded midrib, thick roots and a flower spike.
for i in range(14):
    a=tau*i/14
    length=rng.uniform(.25,.55)
    up=rng.uniform(.22,.58)
    rows=[]
    for j in range(6):
        t=j/5
        r=t*length
        width=.008+.076*sin(t*pi)
        rows.append([atelier.mesh.verts.new((cos(a)*r-sin(a)*width*k, sin(a)*r+cos(a)*width*k,
                    up*(t+.37*sin(t*pi))-.028*abs(k))) for k in (-1,0,1)])
    for u,v in zip(rows,rows[1:]):
        for k in (0,1):
            atelier.mesh.faces.new((u[k], v[k], v[k+1], u[k+1])).material_index = lime if i % 5 == 0 else leaf
pipe(leaf,(0,0,0),(.03,.02,.57),.048,.023)
for i in range(5):
    a=tau*i/5
    pipe(wine,(.03,.02,.49),(.13*cos(a),.13*sin(a),.66),.044,.026,7)
finish('Orchid', .001)

# Staggered insulators. Leave the jacket slotted to expose the winding.
enamel=surface('Verdigris',0x39726C,.43,.48)
copper=surface('Winding',0xB57445,.35,.72)
for z,r,h,mat in [(0,.53,.28,iron),(.27,.445,.13,ink),(.38,.414,.153,copper),
                   (.51,.327,1.58,ink),(2.05,.441,.23,iron),(2.26,.396,.21,ink),
                   (2.47,.454,.187,enamel),(2.654,.366,.12,iron),(2.771,.241,.046,copper)]:
    pipe(mat,(0,0,z),(0,0,z+h),r,n=12)
for i in range(11):
    z=.56+i*.133
    pipe(copper,(0,0,z),(0,0,z+.061),.354,n=16)
for i in range(6):
    a=tau*i/6
    x,y=cos(a),sin(a)
    panel(enamel if i%2 else iron,(.394*x,.394*y,1.29),(.141,.195,1.741),(0,.068,a))
    panel(alum,(.439*x,.439*y,.768),(.051,.123,.36),(0,.091,a))
    panel(ink,(.458*x,.458*y,2.38),(.126,.217,.59),(0,-.17,a))
    panel(iron,(.482*x,.482*y,.283),(.189,.163,.54),(0,-.232,a))
    pipe(alum,(.32*x,.32*y,2.731),(.32*x,.32*y,2.794),.046,n=6)
finish('Isolator',.007)

# Reactor crown, independent thermal shutters and bus connections. Open centre.
for i in range(12):
    a=tau*i/12
    x,y=cos(a),sin(a)
    for z,rad,w,h,m in [(.42,1.52,.343,.412,iron),(.641,1.407,.198,.194,copper),
                        (3.77,1.027,.417,.312,enamel),(4.025,.912,.392,.263,iron)]:
        panel(m,(rad*x,rad*y,z),(w,2*rad*.238,h),(0,.097,a))
    pipe(alum,(.934*x,.934*y,4.089),(.934*x,.934*y,4.198),.05,n=6)
    if i%2:
        hose(copper,[(1.61*x,1.61*y,.641),(1.692*x,1.692*y,1.097),
             (1.533*x,1.533*y,1.282),(1.219*x,1.219*y,1.303)],.061)
        panel(ink,(.769*x,.769*y,2.118),(.17,.133,3.151),(0,0,a))
        for j in range(6):
            panel(alum if j%2 else copper,(.877*x,.877*y,1.092+j*.402),(.184,.164,.099),(0,-.227,a))
    else:
        panel(iron,(1.242*x,1.242*y,2.263),(.261,.353,3.39),(0,-.034,a),.49)
        panel(ink,(1.372*x,1.372*y,1.791),(.143,.199,1.924),(0,-.034,a))
        for j in range(5):
            panel(alum,(1.414*x,1.414*y,3.411-j*.112),(.079,.302,.038),(0,-.132,a))
        for k in (-1,1):
            pipe(copper,(1.278*x-k*.19*y,1.278*y+k*.19*x,.528),
                 (1.129*x-k*.19*y,1.129*y+k*.19*x,3.792),.047)
        panel(enamel,(1.427*x,1.427*y,.847),(.34,.317,.815),(0,-.282,a))
for z,r,mat in [(3.823,.78,ink),(3.896,.757,iron),(3.981,.727,copper),(4.063,.577,ink)]:
    pipe(mat,(0,0,z),(0,0,z+.091),r,n=32)
for i in range(16):
    a=tau*i/16
    panel(alum,(.354*cos(a),.354*sin(a),4.161),(.446,.069,.061),(.314,0,a+.39))
pipe(iron,(0,0,4.122),(0,0,4.274),.196,.128,n=16)
finish('Condenser',.007)

# Torn conduit liner. Pulled cabling hangs inside a buckled bracket.
for s in (-1,1):
    panel(iron,(s*.665,0,0),(.103,.211,1.54),(0,s*.044,0))
for i in range(5):
    x=i*.215-.43
    z=.523-.071*i
    panel(iron if i%2 else copper,(x,.03,z+.011),(.161,.237,.349),(0,.09,0))
    pipe(ink,(x,0,z-.161),(x,0,z-.276),.063)
    hose(copper if i==1 else ink,[(x,0,z-.167),(x-.008,-.064,z-.343),
        (x+.09,-.136,-.478+i*.053),(x+.226,-.093,-.655+i*.077),
        (.681,-.014,-.647+i*.081)],.038)
for i in range(6):
    h=.709-i*.119
    panel(iron if i%3 else enamel,(-.119,-.171,h),(1.05,.126,.073),(.144,-.027*i,-.039*i))
finish('ServiceBreach',.006)

bpy.ops.export_scene.gltf(filepath=str(out / 'salvage.glb'), export_format='GLB', export_apply=True,
                          export_animations=False, export_texcoords=False, export_yup=True)
