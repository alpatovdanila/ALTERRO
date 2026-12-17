"""Blender, metres, Z up. Pass -- sheet to inspect before packing for the web."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent))
from atelier import *
import atelier

char = surface('Charred bark', 0x403433, .92, 0)
gold = surface('Signal yellow', 0xFFB51F, .43, .04)
brass = surface('Bronze', 0xE29547, .32, .96)
red = surface('Red enamel', 0xD12E25, .39, .03)
blue = surface('Vitreous teal', 0x2F928D, .19, 0)
cold = surface('Argon', 0x4FFFEA, .22, .18, 1.7)
ice = surface('Hoarfrost', 0xBAE6F3, .24, .04)
glacier = surface('Clear ice', 0x70BFDE, .135, 0)
backlit = surface('Reflected furnace light', 0xB07651, .47, .12, 1.09)
reflector = surface('Amber witness mark', 0xE08B31, .45, .05, .94)
cloth = surface('Cotton ticking', 0x3B737C, .94, 0)
wool = surface('Wool', 0xB95535, .91, 0)
belt = surface('Hide', 0x723C28, .72, .01)
peach = surface('Blossom', 0xFF854E, .55, .01)
ruby = surface('Blossom throat', 0xBD1E46, .71, .01)
sun = surface('Pollen', 0xFFDB53, .51, .01, 1.3)
black = surface('Tread rubber', 0x191B22, .9, .02)
# These local changes leave the shared atelier defaults for other exports alone.
for index, roughness, metallic in [(glass,.115,0),(shell,.36,0),(iron,.47,.89),
        (alum,.29,.97),(ink,.48,.69),(ochre,.44,.03)]:
    node=materials[index].node_tree.nodes.get('Principled BSDF')
    node.inputs['Metallic'].default_value=metallic
    node.inputs['Roughness'].default_value=roughness
models = []


def model(name):
    bm = atelier.mesh
    # Close and orient each sweep individually. No reverse faces on the far
    # tire, mirrored jaws, petal undersides or bores of the hollow lathe parts.
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges), name
    assert min(f.calc_area() for f in bm.faces) > 1.e-9, name
    obj = finish(name, 0)
    assert not obj.data.validate(), name
    models.append(obj)


def angles(n):
    return [tau*i/n for i in range(n)]


def radial(a, r, z):
    return (cos(a)*r, sin(a)*r, z)


def lathe(mat, x, y, profile, n=16, hollow=False):
    rows = [[(x+r*cos(a), y+r*sin(a), z) for a in angles(n)] for z, r in profile]
    if not hollow:
        loft(mat, rows, True)
        return
    bm = atelier.mesh
    rings = [[bm.verts.new(p) for p in row] for row in rows]
    for i, b in enumerate(rings):
        a = rings[i-1]
        for j in range(n):
            f = bm.faces.new((a[j-1], a[j], b[j], b[j-1]))
            f.material_index = mat
            f.smooth = abs(profile[i][0]-profile[i-1][0]) > .015


def ring(mat, r, w, z, h, n=24):
    lathe(mat, 0, 0, [(z,r-w),(z,r),(z+h,r),(z+h,r-w)], n, True)


def ball(mat, xyz, r, n=10):
    x,y,z = xyz
    lathe(mat,x,y,[(z+r*sin(a),r*cos(a)) for a in [-1.41,-.89,-.39,.19,.81,1.41]], n)


def cable(mat, path, r=.025, n=6):
    sinew(mat, path, [r]*len(path), n)


def wheel(x, y, z, r, s, flat=False):
    def rim(d, k):
        return [(x+cos(a)*k*r, y+s*d*r, z+sin(a)*k*r) for a in angles(12)]
    if not flat:
        loft(black, [rim(d,k) for d,k in [(0,.75),(.1,.98),(.56,1),(.67,.84),(.68,.62)]], True)
        loft(iron,[rim(.68,.59),rim(.72,.58),rim(.73,.41)],True)
    else:
        loft(iron,[rim(d,k) for d,k in [(0,.47),(.47,.57),(.54,.44)]],True)
    h = .54 if flat else .73
    pipe(alum,(x,y+s*h*r,z),(x,y+s*(h+.12)*r,z),r*.27,n=8)


# Roadside orchard. The upper branches grow from points on the trunk, then
# shear along the direction of impact. Each radial root flattens into soil.
path=[(0,0,-.045),(-.08,.04,.32),(.03,.07,.87),(.21,.02,1.21),
      (.16,0,1.77),(.3,.03,2.1),(.24,.08,2.61),(.29,.12,2.77)]
sinew(char,path,[.39,.25,.23,.19,.136,.11,.08,.063],9,.15)
for i,a in enumerate(angles(6)):
    sinew(char,[(0,0,.37),radial(a,.27,.15),radial(a+.12,.49,.066),radial(a,.79,.016)],
          [.088,.142,.06,.014],6,.12)
    start=Vector(path[2+i%4])
    arm=[start+Vector(radial(a+t,r,h)) for t,r,h in [(0,0,0),(0,.41,.25),(.1,.63,.77),(.29,.94,.9)]]
    sinew(char,arm,[.117,.089,.057,.032],7,.13)
    fork=[arm[2],arm[2]+Vector(radial(a-1,.21,.23)),arm[2]+Vector(radial(a-.69,.26,.56))]
    sinew(char,fork,[.046,.031,.013],5)
    if i%2:
        sinew(heat,[arm[-1],arm[-1]+(arm[-1]-arm[-2])*.1],[.03,.024],6)
for i,a in enumerate(angles(9)):
    line=[Vector(p)+Vector(radial(a+t,r,0)) for p,r,t in zip(path,[.397,.24,.231,.182,.13,.106,.08],
                                                               [0,.16,.28,.13,.08,.23,.27])]
    sinew(black if i%3 else belt,line,[.044,.059,.046,.026,.031,.023,.007],5,.14)
    if i%3:
        sinew(heat,[p+Vector(radial(a,.043,0)) for p in line[1:5]],[.004,.012,.014,.003],5)
for i in [-1,1]:
    sinew(belt,[(.29+.033*i,.117,2.73),(.32+.041*i,.13,2.81),(.31+.055*i,.14,2.91+.058*i)],
          [.037,.026,.004],5)
model('CinderTree')

# Fold the roof down into the right hand pillar. Preserve the stance of
# the far axle while the near front wheel has left its brake drum exposed.
def cabin(z,left,right,w,sag=0):
    return [(x,y*w,z-sag*(1-y)*.5*(.74+.26*x)) for x,y in [
        (left+.09,-1),(right-.1,-1),(right,-.71),(right,.69),
        (right-.1,1),(left+.09,1),(left,.7),(left,-.69)]]
loft(ink,[cabin(.115,-.84,.85,.348),cabin(.28,-1.02,.92,.392)])
loft(gold,[cabin(.28,-1.02,.92,.413),cabin(.407,-.96,.94,.456),cabin(.498,-.82,.87,.433,.064)])
def crease(row):
    return [(x+(.17 if i in (0,7) else 0),y+(.098 if i==0 else 0),z-(.107 if i in (0,7) else 0))
            for i,(x,y,z) in enumerate(row)]
loft(glass,[cabin(.498,-.63,.69,.416,.064),crease(cabin(.792,-.34,.51,.356,.254))])
loft(gold,[crease(cabin(.778,-.349,.519,.366,.254)),crease(cabin(.851,-.312,.476,.32,.254))])
# Sheared fender and two concertina folds in the bonnet.
for j,x in enumerate([-.848,-.711]):
    loft(char if j==0 else ochre,[[(x+dx,y,z+h) for dx,h in [(-.075,-.036),(.074,-.039),(.031,.053),(-.029,.073)]]
                                for y,z in [(-.37,.452),(-.228,.611-j*.061),(.03,.482),(.319,.501)]])
cable(alum,[(-.54,.34,.577),(-.456,.121,.649),(-.486,.065,.61),(-.419,-.105,.563)],.009,4)
# Crooked luggage rails with mounting feet on the remaining roof section.
for y in [-.132,.207]:
    cable(ink,[(-.095,y,.638+y*.34),(-.052,y,.799+y*.34),(.315,y,.819+y*.34),(.357,y,.714+y*.34)],.021)
for x in [.034,.276]:
    pipe(alum,(x,-.135,.757+.06*x),(x,.213,.871+.06*x),.016,n=6)
pressed(ink,(-.973,-.223,.248),(.167,.566,.174),(0,.57,.29))
for s in [-1,1]:
    for x in [-.636,.617]:
        wheel(x,s*.367,.19,.19,s,x<0 and s<0)
    block(shell,(-.995,.24*s,.36),(.056,.178,.072),(0,.1,s*.08))
    block(red,(.93,s*.24,.34),(.059,.134,.061))
    cable(ink,[(.13,s*.424,.461),(.125,s*.396,.527),(.132,s*.339,.807-(.216 if s<0 else 0))],.024)
    block(ink,(.373,s*.448,.379),(.123,.038,.025))
    # Door shut lines, a sill strip and recessed indicators at road scale.
    for x in [-.363,.131,.443]:
        cable(ink,[(x,s*.393,.242),(x,s*.46,.401),(x,s*.43,.48 if s>0 else .435)],.006,4)
    cable(ink,[(-.454,s*.409,.28),(.42,s*.409,.28)],.018,5)
    block(ink,(-.097,s*.449,.385),(.096,.028,.021))
    block(ochre,(-.764,s*.452,.417),(.101,.025,.024))
    pipe(iron,(.78,s*.287,.17),(.945,s*.287,.17),.029,n=8)
    pipe(ink,(.943,s*.287,.17),(.949,s*.287,.17),.021,n=8)
    for j in range(3):
        block(alum,(.7+.059*j,.101*s,.465+.006*s),(.021,.162,.024),(0,0,.14))
pressed(iron,(-1.019,.098,.202),(.15,.834,.108),(0,.176,-.297))
loft(black,[[(-.551+cos(a)*r,-.823+sin(a)*r,z) for a in angles(12)]
            for z,r in [(.001,.118),(.031,.18),(.096,.19),(.127,.127),(.094,.094)]],True)
for i in range(6):
    block(ink,(-1.007,.043*(i-2.5),.36),(.043,.024,.085))
model('Hatchback')
# Match the 1.865 m supine crew and 1.993 m suit. 3.96 m bumper to
# bumper, 2.28 m wheelbase, 69 cm tyres including the loose near wheel.
models[-1].data.transform(Matrix.Scale(1.82,4))

# Emergency descent capsule. A continuous barrel, tapered ablative base,
# sprung shoes, an armoured window and a burst seam in the upper cladding.
lathe(ink,0,0,[(.018,.54),(.061,.78),(.18,.84),(.47,.78),(1.39,.53),(1.6,.38)],20)
for h,r,tone in [(.178,.853,ochre),(.31,.82,shell),(.451,.784,iron),(1.27,.598,ochre),(1.486,.496,shell)]:
    lathe(tone,0,0,[(h,r-.031),(h+.018,r),(h+.108,r-.024),(h+.119,r-.061)],20)
for i,a in enumerate(angles(12)):
    if i in (8,9,10): continue
    loft(shell if i not in (2,6) else ochre,[[radial(a+q,r+dr,z) for q,dr in [
        (-.246,-.027),(-.233,.007),(0,.021),(.233,.007),(.246,-.027)]]
        for z,r in [(.569,.763),(.667,.744),(1.174,.61),(1.272,.58)]])
    if i%3==0:
        pipe(brass,radial(a,.76,.635),radial(a,.909,.204),.045,n=8)
        pressed(iron,radial(a,.899,.156),(.22,.193,.111),(0,0,a))
loft(blue,[[(x,y,z) for x,y in [(-w,-d+.105),(-.58*w,-d),(.58*w,-d),(w,-d+.105),(w,-d+.19),(-w,-d+.19)]]
      for z,w,d in [(.668,.434,.785),(.724,.47,.77),(1.106,.371,.663),(1.166,.315,.631)]])
lathe(iron,0,0,[(1.6,.383),(1.68,.321),(1.696,.211)],16)
for a in angles(8):
    pipe(alum,radial(a,.273,1.69),radial(a,.273,1.726),.028,n=6)
lathe(heat,0,0,[(1.696,.144),(1.78,.121),(1.825,.077)],12)
for s in [-1,1]:
    cable(ochre,[(s*.344,-.698,.654),(s*.47,-.651,.728),
                 (s*.387,-.557,1.111),(s*.302,-.576,1.172)],.036)
    for z in [.774,.884,.994]:
        pressed(ink,(s*(.628-.26*(z-.774)),-.347,z),(.047,.154,.041),(0,-s*.238,-s*.524))
for z in [.71,.742]:
    block(shell,(0,-.774+(z-.71)*.27,z),(.341,.017,.017))
model('DropBell')

# First response cart, twin bottles. The third bay has only a cradle.
panel(red,(0,0,.238),(1.46,.79,.16))
for s in [-1,1]:
    for j in [-1,1]:
        wheel(.571*j,.28*s,.097,.097,s)
    cable(iron,[(s*.68,-.304,.312),(s*.68,.308,.32),(s*.68,.308,1.48),
                (s*.68,.19,1.56),(s*.68,-.231,1.56)],.035)
    pipe(black,(s*.68,-.291,1.56),(s*.68,-.059,1.56),.052,n=8)
for z in [.45,1.12]:
    pressed(iron,(0,.268,z),(1.34,.09,.16))
for x in [-.416,0,.416]:
    lathe(ink,x,0,[(.318,.189),(.372,.189),(.372,.164),(.318,.164)],12,True)
    if x>0: continue
    lathe(shell,x,0,[(.319,.148),(.413,.167),(1.232,.167),(1.311,.116),(1.34,.054)],14)
    lathe(red,x,0,[(.972,.17),(1.131,.17)],14)
    lathe(brass,x,0,[(1.34,.059),(1.417,.059),(1.461,.105),(1.505,.105)],10)
    pipe(ink,(x,-.06,1.38),(x,-.187,1.38),.076,n=10)
    pipe(ice,(x,-.187,1.38),(x,-.193,1.38),.063,n=10)
    cable(black,[(x+.06,0,1.392),(x+.178,-.049,1.321),(x+.19,-.17,.758),
                 (x+.071,-.22,.522),(x-.087,-.222,.644),(x-.143,-.205,1.024)],.021)
cable(belt,[(.192,.234,1.11),(.214,-.068,1.07),(.33,-.176,.862),(.506,-.233,.76)],.026)
for x in [-.416,0]:
    block(red,(x,-.197,1.386),(.081,.011,.014),(0,-.5,0))
for dx,dz in [(.213,.064),(.064,.217)]:
    block(shell,(.42,-.401,.231),(dx,.014,dz*.59))
model('AirCart')

# Three-wheel electric lift. Clear tunnel behind the mast for the carriage.
panel(ink,(.29,0,.342),(1.412,1.024,.266))
panel(gold,(.587,0,.586),(.76,1.088,.306))
for s in [-1,1]:
    wheel(-.203,.401*s,.242,.242,s)
    wheel(.82,.406*s,.21,.21,s)
    x=-.451
    pressed(iron,(x,.386*s,.999),(.132,.126,1.982))
    block(alum,(x-.073,.386*s,1.09),(.016,.052,1.66))
    pressed(ink,(-.56,.342*s,.344),(.089,.113,.543))
    loft(iron, [[(u,y+.342*s,z) for y,z in [(-.059,.024),(.059,.024),(.059,h),(-.059,h)]]
                for u,h in [(-1.257,.047),(-1.13,.089),(-.559,.112)]])
    cable(gold,[(.846,.471*s,.73),(.816,.471*s,1.616),(.721,.471*s,1.726),
                (-.208,.471*s,1.726),(-.328,.471*s,1.578),(-.328,.471*s,.456)],.043)
    block(ink,(.93,s*.46,.617),(.081,.082,.138))
for x in [-.21,.06,.334,.628]:
    block(ink,(x,0,1.746),(.112,.955,.048))
for z in [.42,1.907]:
    pressed(iron,(-.45,0,z),(.14,.686,.108))
pipe(brass,(-.455,0,.47),(-.455,0,1.14),.073,n=10)
pipe(alum,(-.455,0,1.14),(-.455,0,1.856),.041,n=10)
pressed(iron,(.289,0,.601),(.276,.328,.318))
panel(black,(.288,0,.81),(.41,.563,.134))
panel(black,(.512,0,1.024),(.131,.56,.451),(0,.21,0))
cable(iron,[(-.252,0,.468),(-.249,0,.976),(-.148,0,1.083)],.045)
lathe(black,-.142,0,[(1.078,.124),(1.078,.174),(1.12,.174),(1.12,.124)],12,True)
block(iron,(-.142,0,1.089),(.052,.272,.024))
for s in [-1,1]:
    pipe(ink,(-.465,s*.204,.468),(-.465,s*.204,1.863),.027,n=6)
    for i in range(9):
        block(alum,(-.462,s*.204,.584+i*.15),(.067,.07,.031))
    for j in range(5):
        block(black,(.954,s*(.064+j*.087),.588),(.035,.028,.161),(0,.13,0))
lathe(heat,.624,.29,[(1.77,.086),(1.881,.083),(1.913,.063)],10)
model('LiftTruck')
models[-1].data.transform(Matrix.Scale(1.16,4))

# Ruptured cold chain, a clamped, evacuated specimen cradle.
panel(iron,(0,0,.15),(2.14,1.29,.3))
for s in [-1,1]:
    panel(ochre,(s*.98,0,.78),(.16,1.16,.98))
    for j in [-1,1]:
        pressed(ink,(s*.96,j*.564,.753),(.22,.128,1.072))
    block(iron,(0,s*.508,.49),(1.82,.094,.127))
    block(alum,(0,s*.508,.919),(1.82,.058,.081))
for x in [-.589,0,.589]:
    lathe(black,x,0,[(.3,.28),(.5,.28),(.5,.215),(.3,.215)],16,True)
    if x==0: continue
    lathe(blue,x,0,[(.3,.194),(.466,.213),(.523,.26),(1.141,.26),(1.242,.172)],16)
    for j in range(5):
        a=j*tau/5
        block(alum,(x+.263*cos(a),.263*sin(a),.817),(.039,.109,.631),(0,0,a))
    for z in [.518,1.056]:
        lathe(iron,x,0,[(z,.284),(z+.086,.284)],16)
    lathe(cold,x,0,[(1.142,.245),(1.216,.223)],16)
    lathe(alum,x,0,[(1.216,.236),(1.27,.229),(1.326,.154)],16)
    pressed(ochre,(x,0,1.357),(.25,.124,.062))
for i in range(6):
    block(gold,(-.393+i*.157,-.562,.49),(.062,.014,.108),(0,.38,0))
model('CryoCrate')

# Bedding. Crosswise quilting, a folded reveal and a rounded edge over
# the mattress. Local z=0 sits on top of the upper mattress.
rows=[]
for j in range(25):
    x = -.49+j*.061
    p = .081+.019*cos(j*1.57)+.011*cos(j*.47)
    rows.append([(x,y,z) for y,z in [(-.519,-.089+.034*cos(j*.61)),(-.512,.017),
        (-.476,p*.83),(-.32,p+.017),(0,p),(.33,p+.013),(.46,p-.011),(.468,.009),
        (-.461,.007),(-.485,-.087+.034*cos(j*.61))]])
loft(cloth,rows,True)
for j in [1,3,22]:
    cable(shell,[(x,y,z+.004) for x,y,z in rows[j][:7]],.012,5)
model('Quilt')

# A soft bag with reinforced ends and separate, buckled harness.
def duffel(x,k):
    return [(x,.314*k*cos(a),.197+.198*k*sin(a)) for a in angles(12)]
loft(wool,[duffel(x,k) for x,k in [(-.42,.78),(-.365,.98),(-.18,1),(.1,.94),(.31,1),(.414,.81)]],True)
for s in [-1,1]:
    x=.237*s
    loft(belt,[duffel(x-.039,1.003),duffel(x+.039,1.008)],True)
    pressed(brass,(x,-.211,.351),(.116,.08,.046),(.51,0,0))
    pressed(ink,(x,-.221,.372),(.076,.045,.009),(.51,0,0))
    pressed(shell,(x*.19,.027*s,.386),(.18,.034,.011))
cable(belt,[(.387,-.207,.117),(.462,-.171,.138),(.462,.177,.138),(.392,.191,.117)],.024)
pressed(cloth,(.404,0,.221),(.062,.301,.134))
cable(belt,[(-.237,0,.388),(-.22,0,.492),(-.136,0,.529),(.114,0,.528),(.212,0,.497),(.237,0,.389)],.034)
model('KitBag')

# Ribbed copper tea urn with two handles and a quarter turn tap.
lathe(iron,0,0,[(0,.292),(.074,.312),(.143,.24),(.2,.21)])
lathe(brass,0,0,[(.2,.218),(.267,.312),(.497,.34),(.672,.276),(.69,.255)],20)
for a in angles(16):
    cable(brass,[radial(a,.255,.239),radial(a,.318,.287),radial(a,.341,.477),
                 radial(a,.313,.582),radial(a,.264,.678)],.013,5)
for s in [-1,1]:
    cable(ink,[(.29*s,0,.321),(.468*s,0,.41),(.49*s,0,.61),(.418*s,0,.665),(.277*s,0,.603)],.029)
lathe(alum,0,0,[(.69,.294),(.723,.301),(.791,.13),(.802,.041)])
ball(black,(0,0,.845),.056,8)
cable(brass,[(0,-.309,.364),(0,-.474,.365),(0,-.503,.321),(0,-.503,.284)],.036,8)
pipe(alum,(0,-.399,.377),(0,-.399,.457),.023,n=8)
pressed(red,(0,-.399,.476),(.191,.052,.04))
lathe(ink,0,0,[(.714,.304),(.738,.301)],20)
model('TeaUrn')
lathe(shell,0,0,[(0,.156),(.057,.188),(.139,.21),(.139,.189),(.069,.154)],12)
lathe(ochre,0,0,[(.08,.157),(.112,.175)],12)
for x,y,tone,r in [(-.093,-.012,lime,.035),(-.011,.036,wine,.044),(.07,-.081,leaf,.044),
                    (.069,.082,red,.026),(.118,-.008,lime,.023)]:
    ball(tone,(x,y,.112),r,6)
for i in [-1,1]:
    lathe(gold,.369,.084*i,[(0,.06),(.053,.081),(.097,.066),(.122,.032)],8)
    block(shell,(.369,.084*i,.123),(.066,.019,.011),(0,0,.55))
model('Supper')

# Sunflower-like alien specimen. Seven sections per curved blade, rolled
# tips and a contrasting underside. The ring sits on the rim of the vat.
ring(brass,.699,.118,0,.082)
ring(blue,.672,.056,.082,.153)
lathe(leaf,0,0,[(0,.591),(.057,.617),(.122,.36),(.193,.204)],16)
for i,a in enumerate(angles(11)):
    reach=.86+.142*cos(i*7.12)
    loft(ruby if i%2 else peach,[[radial(a+q*w,r*reach,z+dz+.069*sin(i*1.5)*r)
            for q,dz in [(-1,.03),(0,0),(1,.03),(.79,-.014),(0,-.036),(-.77,-.008)]]
         for r,z,w in [(.09,.097,.19),(.33,.216,.259),(.62,.44,.251),(.82,.56,.184),
                       (.94,.547,.081),(1,.491,.014)]],True)
lathe(gold,0,0,[(.132,.113),(.34,.281),(.431,.166),(.475,.053)],12)
for a in angles(7):
    loft(leaf,[[radial(a+q*w,r,z+h) for q,h in [(-1,0),(0,.035),(1,0),(0,-.018)]]
               for r,z,w in [(.152,.136,.09),(.531,.267,.33),(.796,.317,.194),(1.05,.268,.015)]],True)
for i,a in enumerate(angles(9)):
    pos=radial(a,.247,.537+.043*cos(i*2))
    pipe(brass,radial(a,.158,.361),pos,.019,n=5)
    ball(sun,pos,.049,6)
model('Heliotrope')

# Flyball governor. All moving parts are authored around the shaft centre.
lathe(brass,0,0,[(0,.185),(.112,.169),(.178,.088),(.71,.079),(.779,.132),(.848,.133)],12)
for s in [-1,1]:
    cable(iron,[(s*.066,0,.774),(s*.356,0,.596),(s*.53,0,.336)],.043)
    ball(brass,(s*.53,0,.336),.151,12)
    pipe(alum,(s*.08,0,.16),(s*.391,0,.541),.029,n=7)
    pipe(iron,(s*.353,-.068,.592),(s*.353,.068,.592),.061,n=8)
lathe(iron,0,0,[(.213,.131),(.296,.131)],12)
for z in [.07,.663,.809]:
    lathe(ink,0,0,[(z,.184 if z<.1 else .141),(z+.026,.184 if z<.1 else .141)],12)
model('Governor')

# An axial turbine with three missing blades, author along the vertical
# axle and rotate the mount in the engine bay. The casing stays stationary.
lathe(iron,0,0,[(-.121,.224),(.103,.246),(.162,.183),(.223,.09)],18)
for i,a in enumerate(angles(19)):
    if i in (0,1,2): continue
    loft(brass if i%4==0 else alum,[[radial(a+q+t,r,z+h) for q,h in [
        (-.087,.031),(.079,-.055),(.091,-.019),(-.072,.066)]]
        for r,t,z in [(.214,0,0),(.396,.059,.015),(.672,.173,.048),(.79,.276,.061)]])
for a in angles(6):
    pipe(brass,radial(a,.148,.168),radial(a,.148,.207),.024,n=6)
model('Impeller')
ring(ink,.958,.123,-.146,.334,28)
ring(brass,.962,.059,.188,.049,28)
for a in angles(14):
    block(iron,radial(a,.891,.211),(.081,.152,.045),(0,0,a))
    pipe(alum,radial(a,.891,.234),radial(a,.891,.259),.032,n=6)
model('Shroud')

# Finned heat exchanger cap and a skirt of uneven icicles.
lathe(blue,0,0,[(0,.323),(.63,.323),(.688,.224)],12)
for i in range(5):
    z=.071+i*.118
    lathe(alum,0,0,[(z,.319),(z,.471),(z+.041,.471),(z+.041,.319)],14,True)
for i,a in enumerate(angles(13)):
    r=.424
    pipe(ice,radial(a,r,.078),radial(a,r+.008,-.15-.47*sin(i*5)**2),.045,.006,5)
lathe(ice,0,0,[(.688,.211),(.72,.167)],12)
for a in angles(6):
    pipe(iron,radial(a,.253,.655),radial(a,.253,.708),.032,n=6)
model('Chiller')

# Lead transfer case. Half-width nest repeated three times in a row.
panel(iron,(0,0,.128),(1.803,.999,.256))
panel(ink,(0,0,.508),(1.712,.924,.506))
for s in [-1,1]:
    panel(ochre,(s*.838,0,.634),(.13,.96,.96))
    for j in [-1,1]:
        pressed(iron,(s*.836,j*.39,.726),(.22,.152,.863))
    block(brass,(0,s*.439,.685),(1.604,.099,.098))
for x in [-.491,0,.491]:
    lathe(alum,x,0,[(.761,.237),(.827,.237),(.827,.179),(.761,.179)],14,True)
block(gold,(0,-.5,.527),(.404,.024,.306))
for a in angles(3):
    block(ink,(.081*sin(a),-.515,.527+.081*cos(a)),(.086,.01,.063),(0,a,0))
model('LeadCase')
lathe(ink,0,0,[(0,.163),(.519,.163),(.615,.117)],12)
for j in range(3):
    lathe(shell,0,0,[(.056+j*.129,.174),(.137+j*.129,.174)],12)
lathe(brass,0,0,[(.431,.192),(.507,.193),(.586,.144)],12)
lathe(cold,0,0,[(.615,.101),(.661,.101)],12)
for a in angles(6):
    block(ink,radial(a,.19,.477),(.016,.038,.061),(0,0,a))
model('ControlRod')

# Chart table and a gimballed orbital pointer. Leave a gap between orbits.
lathe(ink,0,0,[(0,.921),(.124,.994),(.259,.677),(.723,.631),(.81,1.084),(.946,1.121)],24)
ring(brass,1.124,.126,.946,.133)
for i,a in enumerate(angles(36)):
    block(cold if i%3==0 else shell,radial(a,1.057,1.09),(.107 if i%3==0 else .052,.027,.022),(0,0,a))
lathe(blue,0,0,[(.946,.794),(1.039,.636),(1.168,.136)],20)
lathe(brass,0,0,[(1.168,.091),(1.917,.057)],12)
for a in angles(12):
    block(brass,radial(a,.64,.501),(.063,.094,.45),(0,-.069,a))
model('NavStand')
ring(brass,.723,.049,-.027,.054,32)
for a in angles(12):
    block(ice,radial(a,.695,.039),(.047,.031,.024),(0,0,a))
ball(sun,(.717,0,.061),.071)
for a in angles(4):
    block(brass,radial(a,.735,0),(.071,.061,.101),(0,0,a))
model('Meridian')
ball(blue,(0,0,0),.317,16)
for s in [-1,1]:
    pipe(brass,(0,0,s*.305),(0,0,s*.339),.048,n=8)
for z in [-.126,0,.126]:
    ring(cold,.326-abs(z)*.23,.019,z-.009,.018,20)
for a in angles(6):
    cable(ice,[radial(a,.323*cos(t),.323*sin(t)) for t in [-1.48,-1.18,-.79,-.397,0,.397,.79,1.18,1.48]],.008,4)
model('Globe')

# One munition, live and inert variants. Axis along local X. The rack has
# a 0.56 m pitch, including space for the fins.
for name,tone in [('HotRound',red),('ColdRound',brass)]:
    def roundBody(mat,profile):
        loft(mat,[[(x,r*cos(a),r*sin(a)) for a in angles(10)] for x,r in profile],True)
    roundBody(tone,[(-1.207,.042),(-1.131,.115),(-.849,.192),(.854,.192),(1.12,.154)])
    roundBody(ink,[(1.12,.159),(1.22,.192),(1.22,.133),(1.164,.097)])
    for d in [-.764,.748]:
        roundBody(alum,[(d-.054,.193),(d-.034,.213),(d+.041,.213),(d+.056,.193)])
    for d in [-.51,-.423,.49]:
        roundBody(ink if d>0 else shell,[(d,.194),(d+.042,.194)])
    for a in angles(4):
        loft(iron,[[(x,r*cos(a+q),r*sin(a+q)) for x,r in [(.835,.179),(1.097,.139),(1.137,.254),(1.025,.254)]]
              for q in [-.051,.051]])
    model(name)

# Suspended loading claw. Its open jaws pivot at the two visible pins.
lathe(iron,0,0,[(-.427,.359),(-.289,.46),(-.209,.443),(-.091,.19),(0,.148)],16)
for s in [-1,1]:
    panel(gold,(s*.311,0,-.45),(.292,.376,.263))
    pipe(iron,(s*.34,-.24,-.481),(s*.34,.24,-.481),.119,n=10)
    pipe(brass,(s*.34,-.255,-.481),(s*.34,-.237,-.481),.071,n=8)
    for j in [-1,1]:
        loft(ochre,[[(s*x,y+j*.147,z) for x,z in [(.312,-.478),(.469,-.43),(.79,-.826),
              (.687,-1.167),(.574,-1.106),(.598,-.856)]] for y in [-.063,.063]])
        loft(alum,[[(s*x,y+j*.147,z) for x,z in [(.574,-1.106),(.687,-1.167),(.281,-1.322),(.302,-1.27)]]
               for y in [-.063,.063]])
    pipe(iron,(s*.668,-.247,-.826),(s*.668,.247,-.826),.057,n=8)
    cable(ink,[(s*.124,.107,-.048),(s*.459,.148,-.167),(s*.616,.116,-.413),(s*.717,.1,-.737)],.038)
    pipe(alum,(s*.273,0,-.486),(s*.552,0,-.864),.062,n=8)
    pipe(iron,(s*.552,0,-.864),(s*.565,0,-1.104),.082,n=8)
model('LoadClaw')

# A machined cylinder with an actual bore and an independent piston.
# Contact at the block, clearance from the sliding surfaces throughout travel.
lathe(iron,0,0,[(0,.214),(0,.372),(.083,.384),(.133,.329),(.252,.327),
                (.287,.302),(.287,.214)],14,True)
ring(brass,.361,.042,.148,.065,14)
for a in angles(8):
    pipe(alum,radial(a,.338,.082),radial(a,.338,.133),.026,n=6)
model('Sleeve')
lathe(alum,0,0,[(0,.178),(.521,.169),(.552,.216),(.729,.226),(.76,.191)],14)
for z in [.563,.627,.691]:
    lathe(ink,0,0,[(z,.225),(z+.023,.225)],14)
lathe(brass,0,0,[(.76,.189),(.797,.161),(.797,.121),(.762,.121)],12,True)
pipe(iron,(0,0,.756),(0,0,.783),.08,n=6)
model('Plunger')

# Dial, brass bezel, scale, two hydraulic unions and a separate shut-off.
panel(ink,(0,0,.248),(.746,.18,.496))
pipe(brass,(0,-.086,.263),(0,-.171,.263),.196,n=16)
pipe(shell,(0,-.171,.263),(0,-.181,.263),.167,n=16)
for i in range(-5,6):
    a=i*.391
    block(red if i>2 else ink,(.137*sin(a),-.183,.263+.137*cos(a)),(.012,.006,.035),(0,a,0))
block(red,(.031,-.191,.305),(.017,.014,.134),(0,.637,0))
pipe(ink,(0,-.179,.263),(0,-.205,.263),.018,n=8)
for s in [-1,1]:
    pipe(brass,(s*.269,-.081,.271),(s*.269,-.138,.271),.056,n=6)
    cable(iron,[(s*.269,-.131,.271),(s*.282,-.191,.241),
                (s*.299,-.206,.134),(s*.304,-.096,.092)],.027)
model('Manometer')

# Wall-mounted bunk reading lamp. The lip guards the glass.
pressed(ink,(0,0,.118),(.188,.134,.236))
cable(brass,[(0,-.049,.14),(0,-.123,.266),(0,-.309,.364),(0,-.352,.282)],.031)
lathe(brass,0,-.351,[(.139,.182),(.171,.18),(.285,.084),(.311,.049)],12)
lathe(sun,0,-.351,[(.089,.066),(.122,.116),(.14,.116)],10)
model('BunkLamp')

# Municipal refuse cart. Continue the folded lip down into the cavity.
# The two wheels and the little front kickstand share the same ground plane.
def bin_rim(z,w,d):
    return [(x*w,y*d,z) for x,y in [(-.84,-1),(.84,-1),(1,-.82),(1,.82),
            (.84,1),(-.84,1),(-1,.82),(-1,-.82)]]
loft(blue,[bin_rim(*row) for row in [(.085,.253,.205),(.736,.312,.27),(.76,.342,.292),
        (.809,.342,.292),(.809,.291,.242),(.111,.234,.18)]])
block(ink,(0,-.157,.043),(.411,.068,.086))
for s in [-1,1]:
    loft(black,[[(x*s,.149+.109*cos(a),.109+.109*sin(a)) for a in angles(8)]
        for x in [.255,.33]])
    pipe(alum,(.33*s,.149,.109),(.343*s,.149,.109),.059,n=5)
    block(ink,(.199*s,.268,.819),(.079,.04,.063))
    for x in [.104,.216]:
        block(blue,(x*s,-.238,.413),(.027,.024,.565),(.099,0,0))
pipe(alum,(-.369,.272,.847),(.369,.272,.847),.024,n=6)
hinge=Matrix.Translation((0,.272,.848))@Euler((-.476,0,0)).to_matrix().to_4x4()
loft(ink,[[hinge@Vector((x,y-.282,z)) for x,y,z in bin_rim(*row)]
     for row in [(-.031,.361,.305),(.017,.361,.305),(.058,.301,.252)]])
block(blue,hinge@Vector((0,-.582,.014)),(.273,.069,.042),(-.476,0,0))
for x in [-.187,0,.187]:
    block(shell,(x,-.296,.785),(.091,.009,.038))
# The sealed carton rests on the rubbish. Its tape touches the lifted lid.
loft(black,[bin_rim(.111,.23,.175),bin_rim(.6116,.26,.216)])
block(belt,hinge@Vector((-.045,-.232,-.182)),(.396,.231,.288),(-.476,0,0))
block(ochre,hinge@Vector((-.045,-.232,-.0345)),(.091,.231,.007),(-.476,0,0))
# A gathered bag with a twisted knot and a loose tipped drink can.
loft(black,[[(x+r*cos(a)*(1+.09*sin(4*a+t)),y+r*sin(a)*(1+.13*cos(3*a+t)),z)
             for a in angles(9)] for x,y,z,r,t in [
    (.606,-.08,0,.165,0),(.612,-.079,.077,.226,.59),(.598,-.088,.276,.203,1.3),
    (.551,-.093,.393,.146,1.7),(.511,-.101,.492,.032,2.7),(.537,-.125,.554,.078,3.8)]])
pipe(gold,(.509,-.1,.481),(.515,-.106,.507),.044,n=5)
def tin(x,r):
    return [(x,-.403+r*cos(a),.047+r*sin(a)) for a in angles(8)]
loft(red,[tin(x,r) for x,r in [(-.352,.036),(-.327,.047),(-.207,.047),(-.191,.035)]])
block(shell,(-.267,-.4441,.064),(.082,.002,.029),(-.393,0,0))
loft(alum,[tin(-.191,.039),tin(-.182,.039)])
block(ink,(-.1795,-.414,.052),(.005,.021,.022))
model('StreetBin')

# Bent street standard. The impact kinks the shaft low down. The lamp arm
# and the defaced route marker remain attached above the crease.
lathe(iron,0,0,[(0,.228),(.076,.244),(.136,.161),(.537,.114),(.587,.132),(.632,.096)],10)
for a in angles(4):
    pipe(alum,radial(a,.201,.102),radial(a,.201,.134),.023,n=6)
block(ink,(0,-.142,.3),(.137,.031,.217),(-.117,0,0))
for z in [.259,.306,.353]:
    block(alum,(0,-.158+.117*(z-.3),z),(.094,.013,.017))
mast=[(0,0,.632),(0,0,.858),(.042,0,.945),(.23,0,1.147),
      (.518,0,2.79),(.624,0,3.054),(.793,0,3.191),(1.136,0,3.191)]
sinew(iron,mast,[.096,.092,.069,.085,.064,.061,.058,.055],8)
for z,mat in [(.656,gold),(.754,ochre)]:
    pipe(mat,(0,0,z),(0,0,z+.065),.097,n=8)
pipe(ink,(.331,0,1.721),(.42,0,2.231),.098,n=8)
def marker(mat,shape,y,h):
    rot=Euler((0,.17,0)).to_matrix()
    loft(mat,[[Vector((.377,d,1.981))+rot@Vector((x,0,z)) for x,z in shape] for d in [y,y+h]])
marker(alum,[(-.95,0),(-.709,-.202),(.38,-.202),(.38,.202),(-.709,.202)],-.144,.047)
marker(blue,[(-.903,0),(-.69,-.171),(.346,-.171),(.346,.171),(-.69,.171)],-.153,.009)
marker(shell,[(-.812,0),(-.62,-.13),(-.62,-.034),(-.274,-.034),
       (-.274,.034),(-.62,.034),(-.62,.13)],-.155,.002)
marker(shell,[(-.13,.061),(-.082,.061),(-.082,-.114),(-.013,-.114),
              (-.013,.115),(-.091,.115)],-.163,.01)
marker(shell,[(.061,.115),(.266,.115),(.155,-.114),(.086,-.114),
              (.169,.058),(.061,.058)],-.163,.01)
marker(red,[(-.652,.192),(-.558,.146),(-.466,.043),(-.329,.148),(-.243,.172),
    (-.418,-.003),(-.279,-.189),(-.372,-.143),(-.476,-.047),
    (-.604,-.166),(-.683,-.167),(-.513,.002)],-.16,.005)
# Recessed diffuser and retaining ribs below the pressed reflector.
panel(ink,(1.403,0,3.196),(.722,.396,.12))
pressed(gold,(1.403,0,3.118),(.736,.411,.036))
pressed(sun,(1.44,0,3.066),(.538,.321,.068))
for x in [1.279,1.435,1.591]:
    block(iron,(x,0,3.025),(.018,.28,.014))
for x in [1.261,1.388,1.515]:
    block(iron,(x,0,3.268),(.052,.232,.024))
model('StreetLamp')

# Bypass fans beneath the return deck. Sweep the fan tips backward,
# twisting the vanes from their steep root angle to the low pitch at the rim.
# The shaft rests on the journal at -.87 m and the hub ends .208 m below deck.
lathe(iron,0,0,[(-.869,.179),(-.57,.196),(-.535,.452),(-.34,.436),(-.27,.316),(-.208,.133)],24)
for a in angles(9):
    rows=[]
    for r,t,width,pitch,h in [(.42,0,.165,.099,-.437),(.83,.051,.23,.123,-.421),
                               (1.39,.151,.236,.088,-.406),(1.755,.317,.194,.073,-.364)]:
        rows.append([radial(a+t+q*width,r,h+pitch*lift) for q,lift in
                    [(-1,.89),(.0,-.43),(1,-1),(1,-.53),(.0,.11),(-1,1.26)]])
    loft(reflector if a==0 else alum,rows)
for a in angles(8):
    pipe(brass,radial(a,.345,-.327),radial(a,.345,-.26),.041,n=6)
model('DuctRotor')
ring(ink,1.88,.066,-1.03,1.032,44)
ring(ochre,1.987,.148,-.038,.052,44)
ring(alum,1.856,.046,-.034,.049,44)
lathe(backlit,0,0,[(-1.04,1.85),(-.991,1.85)],44)
lathe(iron,0,0,[(-.998,.283),(-.87,.213)],16)
for r in [.86,1.46,1.712]:
    ring(heat,r,.061,-.994,.04,40)
for i in range(-9,10):
    y=i*.187
    half=(1.824**2-y*y)**.5
    block(iron,(0,y,-.016),(2*half,.031,.046))
for i in [-1,0,1]:
    x=i*.89
    half=(1.824**2-x*x)**.5
    block(ink,(x,0,-.079),(.102,2*half,.06))
model('DuctGrille')

# Crescent torn through the ship's passenger deck. The remaining windows
# open on the canyon and cables bow under their own weight.
def frame_arc(mat,y,span,start,stop,r,w):
    loft(mat,[[(r0*cos(a),y+dy,.25+r0*sin(a)) for r0,dy in
               [(r-w,-span),(r,-span),(r,span),(r-w,span)]]
               for a in [start+(stop-start)*i/14 for i in range(15)]])
for y in [-1.093,1.093]:
    frame_arc(iron,y,.11,-.197,2.44 if y<0 else 2.71,2.91,.307)
    frame_arc(ochre,y,.126,.069,2.18,2.798,.068)
for i in range(10):
    a=-.1+i*.265
    def cross(mat,r,x,y1,y2):
        block(mat,(r*cos(a),(y1+y2)*.5,.25+r*sin(a)),(.146,y2-y1,x),(0,-a,0))
    cross(alum,2.735,.129,-1,1)
    if i<6 or i==8: cross(shell,2.886,.72,-1.09,1.09)
    else:
        for s in [-1,1]: cross(shell,2.886,.72,s*.79-.25,s*.79+.25)
    if i in (0,1,2): cross(red,2.967,.746,-1.09,1.09)
for s in [-1,1]:
    cable(ink,[(.42,1.04*s,2.96),(-.72,.92*s,2.68),(-1.04,.71*s,1.77),(-.26,.66*s,.74)],.069)
    pipe(brass,(-.26,.66*s,.74),(-.14,.66*s,.528),.034,n=6)
model('HullRib')

# Frost beard draped from the return line. Individual hanging icicles
# surround a soft blue ridge at the current condensation line.
for i in range(9):
    x=(i-4)*.095
    h=.168+.12*(1+sin(i*4.68))
    lathe(ice if i%3==0 else glacier,x,0,[(-h,.006),(-h*.4,.043),(0,.065),(.06,.046)],6)
pipe(ice,(-.436,0,.03),(.436,0,.03),.078,n=8)
model('Rime')

# Deflated drag chute on the escape pod. Radial seams gather at the
# collapsed vent. Fold, slack and perimeter length vary along each gore.
silk=surface('Ripstop',0xDDD9BF,.79,0)
signal=surface('Rescue panel',0xD84917,.76,0)
for i in range(10):
    rows=[]
    for k in range(9):
        f=k/8
        row=[]
        for j in range(5):
            u=(i+j*.25)*.1
            a=(u-.5)*1.13
            r=1.87+f*(2.84+.25*cos(u*24)+.118*sin(u*55))+.128*sin(f*11+u*5)
            fold=.043*sin(f*8+u*21)**2+.078*sin(j*pi/4)**2
            z=.009+(.32+.68*sin(pi*f))*fold+.014*sin(f*17+u*62)**2
            row.append((sin(a)*r,-cos(a)*r,z))
        rows.append(row+[(x,y,z-.008) for x,y,z in reversed(row)])
    loft(signal if i%3!=1 else silk,rows)
    if i%2==0:
        x,y,z=rows[0][2]
        cable(shell,[(.42*x,-.548,.176),(.84*x,-1.37,.012),(x,y,z-.003)],.011,4)
model('Parachute')


def sheet():
    """Inspection contact sheet with one common view and one scale per part."""
    scene=bpy.context.scene
    cam=bpy.data.objects.new('Inspection',bpy.data.cameras.new('Ortho'))
    bpy.context.collection.objects.link(cam)
    cam.data.type='ORTHO'
    cam.data.ortho_scale=24
    cam.location=(0,0,35)
    scene.camera=cam
    scene.render.engine='BLENDER_WORKBENCH'
    shade=scene.display.shading
    shade.light='STUDIO'
    shade.color_type='MATERIAL'
    shade.show_cavity=True
    shade.cavity_type='BOTH'
    shade.curvature_ridge_factor=1.6
    shade.curvature_valley_factor=1.65
    for m in materials:
        m.diffuse_color=m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value
    for i,o in enumerate(models):
        angle=Euler((-.89,0,0)).to_matrix() @ Euler((0,0,-.52)).to_matrix()
        pts=[angle@v.co for v in o.data.vertices]
        lo=Vector(map(min,zip(*pts)))
        hi=Vector(map(max,zip(*pts)))
        k=3.48/max((hi-lo).xy)
        o.matrix_world=Matrix.Translation(Vector((i%6*4-10,10-4*(i//6),0))-(lo+hi)*.5*k) @ angle.to_4x4() @ Matrix.Scale(k,4)
        print(i,o.name,len(o.data.loop_triangles))
    scene.render.resolution_x,scene.render.resolution_y=1800,1800
    scene.render.resolution_percentage=100
    scene.render.filepath=str(out.parents[2]/'shots'/'aftermath-sheet.png')
    bpy.ops.render.render(write_still=True)


def pack():
    # Flatten the palette to one draw per unique part. UV carries the
    # roughness (negative for luminous inserts) and the metal fraction.
    # Opaque paint uses the spare colour channel to address the eight
    # engraved microstructure tiles. Keep the centre of each quantisation bin.
    substrate={alum:0,brass:0,cloth:3,wool:3,black:4,belt:4,ice:6,glacier:6,glass:6,silk:3,signal:3,
        shell:6,blue:6,char:7,leaf:4,lime:4,wine:4,peach:4,ruby:4}
    palette=[]
    for i,mat in enumerate(materials):
        shader=mat.node_tree.nodes.get('Principled BSDF').inputs
        palette.append(((*shader['Base Color'].default_value[:3],(substrate.get(i,1)+.5)/8),
            -shader['Emission Strength'].default_value if shader['Emission Strength'].default_value else shader['Roughness'].default_value,
            1-shader['Metallic'].default_value))
    paint=bpy.data.materials.new('Aftermath')
    for o in models:
        m=o.data
        uv=m.uv_layers.new(name='Surface')
        colors=m.color_attributes.new(name='Lacquer',type='FLOAT_COLOR',domain='CORNER')
        for f in m.polygons:
            rgb,u,v=palette[f.material_index]
            for i in f.loop_indices:
                colors.data[i].color=rgb
                uv.data[i].uv=(u,v)
            f.material_index=0
        m.materials.clear()
        m.materials.append(paint)
        print(o.name,len(m.loop_triangles))
    bpy.ops.export_scene.gltf(filepath=str(out/'aftermath.glb'),export_format='GLB',export_apply=True,
        export_animations=False,export_vertex_color='ACTIVE',export_texcoords=True,export_yup=True)


if 'sheet' in sys.argv:
    sheet()
else:
    pack()
