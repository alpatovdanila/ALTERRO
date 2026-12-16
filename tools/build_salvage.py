"""Regenerate resources/masters/models/salvage.glb with Blender 5 in background mode.

blender --background --factory-startup --python-exit-code 1 --python tools/build_salvage.py
"""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
from atelier import *
import atelier

def axial(mat, a, b, r, end=None):
    pipe(mat, (0, a, 0), (0, b, 0), r, end, 24)


# Spun, crushed intake surrounding curved rotor blades. The torn opening
# interrupts the white casing and exposes a separate inner liner.
def radial(a,r,y):
    return (cos(a)*r,y,sin(a)*r)


def rim(y,r,dent=0):
    return [radial(a,r-dent*max(0,sin(a-.13))**9,y+.45*dent*sin(3*a)) for a in (i*tau/24 for i in range(24))]


loft(iron,[rim(y,r,d) for y,r,d in [(1.02,.35,0),(.67,.538,0),(.11,.66,0),
     (-.61,.758,.051),(-.86,.773,.097),(-.962,.752,.112),(-.967,.693,.088),
     (-.834,.669,.053),(-.747,.627,.035)]],True)
for y in (.63, .77, .91):
    axial(alum, y, y+.034, .59-.54*(y-.63))
loft(ochre,[rim(-.676,.778,.065),rim(-.784,.805,.081),rim(-.841,.781,.092)],True,False)
axial(ink,-.775,-.741,.647)
axial(heat,-.783,-.775,.54)
loft(ink,[rim(-.784,.203),rim(-.9,.186),rim(-1.02,.119),rim(-1.045,.079)],True)
for i in range(20):
    a=tau*i/20
    # Each blade twists around the radial sweep.
    loft(iron if i%3 else alum,[[radial(a+b+q,yR,y+.057*t) for q,t in
        [(-.094,-.49),(.056,1),(.081,.48),(-.073,-1)]] for yR,b,y in
        [(.154,0,-.902),(.278,.044,-.879),(.49,.166,-.844),(.643,.316,-.854)]],True)
    if i in (3,4,5,6,9):
        continue
    loft(shell if i%6 else ochre,[[radial(a+q,r+dr,y) for q,dr in
          [(-.142,.017),(0,.031),(.142,.017),(.14,-.024),(-.14,-.024)]]
          for y,r in [(.366,.621),(.061,.676),(-.385,.728),(-.651,.769)]],True)
    line=[radial(a,yR,y) for yR,y in [(.593,.54),(.654,.232),(.693,.074)]]
    sinew(ink,line,[.022,.035,.038],6)
for i in range(7):
    x = -.36+i*.104
    hose((ink, ochre, iron)[i % 3], [(x, -.67, .686), (x+.04, -.44, .75+rng.random()*.16),
         (x+.066, -.12, .74+rng.random()*.2), (x-.028, .14, .75), (x-.12, .6, .54)], .027)
finish('Nacelle',0)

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
finish('Fracture',0)

# A six-wheel survey rover, leaning into a collapsed cargo cage.
def cab(z,u,v,w):
    return [(x,y*w,z) for x,y in [(u,-.52),(u+.076,-.8),(u+.236,-.992),(v-.091,-1),
            (v,-.796),(v,.796),(v-.091,1),(u+.236,.992),(u+.076,.8),(u,.52)]]


loft(ink,[cab(-.21,-1.087,1.076,.441),cab(-.071,-1.273,1.16,.582),
          cab(.154,-1.311,1.124,.551),cab(.229,-1.201,1.105,.51)],True)
loft(shell,[cab(.079,-1.263,-.318,.51),cab(.201,-1.372,-.316,.593),
            cab(.324,-1.339,-.294,.601),cab(.381,-1.291,-.285,.603)],True)
loft(glass,[cab(.381,-1.291,-.285,.603),cab(.556,-1.235,-.298,.593),cab(.7,-1.128,-.319,.541)],True)
loft(ochre,[cab(.696,-1.151,-.299,.555),cab(.736,-1.108,-.315,.545),cab(.798,-.981,-.344,.483)],True)
panel(iron,(.389,0,.313),(1.428,1.084,.294),cut=.35)
for s in (-1, 1):
    for x in (-.88, 0, .83):
        # Continuous rubber tread, recessed hub, split rim.
        def tyre(y,r):
            return [(x+r*cos(a),s*y,-.12-s*r*sin(a)) for a in (tau*i/14 for i in range(14))]
        loft(ink,[tyre(.484,.271),tyre(.531,.328),tyre(.603,.363),tyre(.738,.363),
                  tyre(.793,.324),tyre(.815,.262),tyre(.792,.213)],True)
        loft(iron,[tyre(.785,.216),tyre(.842,.202),tyre(.827,.142),tyre(.806,.119)],True)
        pipe(ochre,(x,s*.803,-.12),(x,s*.857,-.12),.101,n=10)
        for j in range(9):
            a=tau*j/9
            sinew(ink,[(x+r*cos(a+t),s*y,-.12+r*sin(a+t)) for y,r,t in
                   [(.549,.342,0),(.679,.364,.088),(.778,.337,-.016)]],[.017,.026,.014],3)
    for j in range(5):
        x=j*.25-.149
        k=.06 if j>1 else .018
        hose(iron,[(x,.522*s,.247),(x-k,.607*s,.628),(x+.028,.483*s,.874-j*.014),
                   (x+.041,0,.906-j*.018)],.039)
    hose(ink,[(-.22,s*.526,.79),(.03,s*.558,.866),(.69,s*.56,.838),(1.084,s*.52,.804)],.043)
    panel(heat,(-1.31,s*.352,.267),(.066,.133,.079),(0,0,-s*.262))
    hose(iron,[(-1.279,s*.471,.344),(-1.17,s*.468,.59),(-1.063,s*.482,.722),
               (-.459,s*.546,.791),(-.374,s*.59,.698),(-.355,s*.602,.265)],.033)
    hose(iron,[(-.761,s*.593,.359),(-.743,s*.61,.541),(-.708,s*.536,.756)],.028)
    hose(ink,[(-1.36,s*.121,.337),(-1.262,s*.146,.525),(-1.129,s*.166,.731)],.024)
for i in range(3):
    pipe(ochre,(-.196,i*.317-.317,.621),(.945,i*.317-.317,.621),.151,n=12)
    pipe(iron,(.935,i*.317-.317,.621),(.972,i*.317-.317,.621),.118,n=12)
panel(ink,(-.714,-.083,.796),(.556,.728,.043))
panel(iron,(-.728,-.24,.947),(.516,.493,.064),(.66,0,0))
for i in range(3):
    panel(alum,(-.891+i*.157,-.266,.973),(.042,.384,.067),(.66,0,0))
for j in range(3):
    hose(ink if j%2 else ochre,[(.871,.59,.78),(.681,.269,.953),(.46,.196+j*.093,.947),
         (.125,-.041+j*.114,1.02),(-.151,-.158+j*.11,.909),(-.214,-.283,.731)],.032)
finish('Rover',0)

# Vented crucible with radial fins, flanges and an open glowing throat.
for z, r, material in [(0, .98, ink), (.21, .94, iron), (.93, .95, ink), (1.32, 1.05, iron), (1.44, .925, heat)]:
    pipe(material, (0, 0, z), (0, 0, z+.13), r, n=32)
pipe(ink, (0, 0, .13), (0, 0, 1.42), .92, .99, 32)
for i in range(10):
    a=tau*i/10
    x, y = cos(a), sin(a)
    for r, z, dims, mat in [(1,.764,(.126,.31,1.22),iron), (1.08,.94,(.056,.22,.069),heat),
                             (1.01,1.486,(.238,.346,.31),ochre if i % 4 == 0 else ink)]:
        block(mat, (r*x, r*y, z), dims, (0, .068, a))
    pipe(alum, (x,y,1.603), (x,y,1.678), .057, n=6)
finish('Crucible',0)

# Folded leaf diamonds. Keep the arched silhouette at the crown,
# with a single swept petal per bud.
for i in range(14):
    a=tau*i/14
    length=rng.uniform(.25,.55)
    up=rng.uniform(.22,.58)
    def blade(t,w,h):
        return atelier.mesh.verts.new((cos(a)*length*t-sin(a)*w,sin(a)*length*t+cos(a)*w,up*h))
    p=blade(0,0,0)
    q=blade(.54,-.076,.89)
    r=blade(1,0,1)
    w=blade(.54,.076,.89)
    mid=blade(.62,0,1.08)
    for u,v in [(p,q),(q,r),(r,w),(w,p)]:
        atelier.mesh.faces.new((u,v,mid)).material_index=lime if i%5==0 else leaf
pipe(leaf,(0,0,0),(.03,.02,.57),.048,.023,5)
for i in range(5):
    a=tau*i/5
    def bud(r,s,z):
        return atelier.mesh.verts.new((.03+r*cos(a)-s*sin(a),.02+r*sin(a)+s*cos(a),z))
    base,tip=bud(0,0,.49),bud(.12,0,.66)
    left,right=bud(.084,-.056,.60),bud(.084,.056,.60)
    for tri in [(base,left,tip),(base,tip,right)]:
        atelier.mesh.faces.new(tri).material_index=wine
finish('Orchid',0)

# Staggered insulators. Leave the jacket slotted to expose the winding.
enamel=surface('Verdigris',0x39726C,.43,.48)
copper=surface('Winding',0xB57445,.35,.72)
for z,r,h,mat in [(0,.53,.28,iron),(.27,.445,.13,ink),(.38,.414,.153,copper),
                   (.51,.327,1.58,ink),(2.05,.441,.23,iron),(2.26,.396,.21,ink),
                   (2.47,.454,.187,enamel),(2.654,.366,.12,iron),(2.771,.241,.046,copper)]:
    pipe(mat,(0,0,z),(0,0,z+h),r,n=12)
# One winding. The copper bands are in its surface texture.
pipe(copper,(0,0,.56),(0,0,1.95),.354,n=14)
for i in range(6):
    a=tau*i/6
    x,y=cos(a),sin(a)
    pressed(enamel if i%2 else iron,(.394*x,.394*y,1.29),(.141,.195,1.741),(0,.068,a))
    pressed(alum,(.439*x,.439*y,.768),(.051,.123,.36),(0,.091,a))
    pressed(ink,(.458*x,.458*y,2.38),(.126,.217,.59),(0,-.17,a))
    pressed(iron,(.482*x,.482*y,.283),(.189,.163,.54),(0,-.232,a))
    pipe(alum,(.32*x,.32*y,2.731),(.32*x,.32*y,2.794),.046,n=6)
finish('Isolator',0)

def shutter(mat,pos,size,angles,cut=.28):
    transform=Matrix.Translation(pos) @ Euler(angles).to_matrix().to_4x4()
    x,y,z=[q*.5 for q in size]
    a=min(x,y)*cut
    rim=[(-x+a,-y),(x-a,-y),(x,-y+a),(x,y-a),(x-a,y),(-x+a,y),(-x,y-a),(-x,-y+a)]
    loft(mat,[[transform @ Vector((u*r,v*r,h)) for u,v in rim] for h,r in [(-z,1),(z,.87)]])


# Reactor crown, independent thermal shutters and bus connections. Open centre.
for i in range(12):
    a=tau*i/12
    x,y=cos(a),sin(a)
    for z,rad,w,h,m in [(.42,1.52,.343,.412,iron),(.641,1.407,.198,.194,copper),
                        (3.77,1.027,.417,.312,enamel),(4.025,.912,.392,.263,iron)]:
        shutter(m,(rad*x,rad*y,z),(w,2*rad*.238,h),(0,.097,a))
    pipe(alum,(.934*x,.934*y,4.089),(.934*x,.934*y,4.198),.05,n=6)
    if i%2:
        hose(copper,[(1.61*x,1.61*y,.641),(1.692*x,1.692*y,1.097),
             (1.533*x,1.533*y,1.282),(1.219*x,1.219*y,1.303)],.061)
        shutter(ink,(.769*x,.769*y,2.118),(.17,.133,3.151),(0,0,a))
        for j in range(4):
            shutter(alum if j%2 else copper,(.877*x,.877*y,1.092+j*.609),(.184,.164,.099),(0,-.227,a))
    else:
        shutter(iron,(1.242*x,1.242*y,2.263),(.261,.353,3.39),(0,-.034,a),.49)
        shutter(ink,(1.372*x,1.372*y,1.791),(.143,.199,1.924),(0,-.034,a))
        for j in range(3):
            shutter(alum,(1.414*x,1.414*y,3.411-j*.176),(.079,.302,.038),(0,-.132,a))
        for k in (-1,1):
            pipe(copper,(1.278*x-k*.19*y,1.278*y+k*.19*x,.528),
                 (1.129*x-k*.19*y,1.129*y+k*.19*x,3.792),.047)
        shutter(enamel,(1.427*x,1.427*y,.847),(.34,.317,.815),(0,-.282,a))
for z,r,mat in [(3.823,.78,ink),(3.896,.757,iron),(3.981,.727,copper),(4.063,.577,ink)]:
    pipe(mat,(0,0,z),(0,0,z+.091),r,n=32)
for i in range(16):
    a=tau*i/16
    shutter(alum,(.354*cos(a),.354*sin(a),4.161),(.446,.069,.061),(.314,0,a+.39))
pipe(iron,(0,0,4.122),(0,0,4.274),.196,.128,n=16)
finish('Condenser',0)

# Torn conduit liner. Pulled cabling hangs inside a buckled bracket.
for s in (-1,1):
    pressed(iron,(s*.665,0,0),(.103,.211,1.54),(0,s*.044,0))
for i in range(5):
    x=i*.215-.43
    z=.523-.071*i
    pressed(iron if i%2 else copper,(x,.03,z+.011),(.161,.237,.349),(0,.09,0))
    pipe(ink,(x,0,z-.161),(x,0,z-.276),.063)
    hose(copper if i==1 else ink,[(x,0,z-.167),(x-.008,-.064,z-.343),
        (x+.09,-.136,-.478+i*.053),(x+.226,-.093,-.655+i*.077),
        (.681,-.014,-.647+i*.081)],.038)
for i in range(6):
    h=.709-i*.119
    pressed(iron if i%3 else enamel,(-.119,-.171,h),(1.05,.126,.073),(.144,-.027*i,-.039*i))
finish('ServiceBreach',0)

bpy.ops.export_scene.gltf(filepath=str(out / 'salvage.glb'), export_format='GLB', export_apply=True,
                          export_animations=False, export_texcoords=False, export_yup=True)
