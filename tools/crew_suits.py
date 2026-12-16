"""Fallen crew for the grafted library. X runs from boots to crown, Z is up."""
from math import atan2, cos, sin, tau
from mathutils import Vector, Matrix
import atelier
from atelier import surface, loft, pressed as panel, sinew, ink, iron, alum, shell

# The same vertex paint channel carries cloth, seams and the suit's hardware.
canvas = surface('Marine duck', 0x4C5B56)
coverall = surface('Rust canvas', 0xAE5026)
linen = surface('Flight linen', 0x9E9B82)
steel = surface('Navy ceramic', 0x3A5062)
fabric = surface('Reinforced ripstop', 0x333C40)
rubber = surface('Vulcanised rubber', 0x171C22)
web = surface('Seat webbing', 0x4D4331)
tape = surface('Rescue stripes', 0xDE9E49)
visor = surface('Visor laminate', 0x10232B)
tint = surface('Visor reflection', 0x4F7982)
seal = surface('Carmine seals', 0x8B2D23)
Z = Vector((0, 0, 1))


def profile(mat, sections, center=(0, 0, 0), roll=0, n=10, flat=.82, rumple=0):
    """Tailored cross sections (station, half width, bottom, top), rolled about the spine."""
    transform = Matrix.Rotation(roll, 3, 'X')
    rows = []
    for i, (x, w, bottom, top) in enumerate(sections):
        row = []
        for j in range(n):
            a = tau*j/n
            k = 1 + rumple * sin(a*4 + i*.98)
            y = w*cos(a)*abs(cos(a))**(flat-1)*k if cos(a) else 0
            h = sin(a)*abs(sin(a))**(flat-1)*k if sin(a) else 0
            p = Vector(center) + transform @ Vector((x, y, (bottom+top+(top-bottom)*h)*.5))
            p.z = max(.009, p.z)
            row.append(p)
        rows.append(row)
    loft(mat, rows, True)


def uniform_limb(a, b, c, textile, accent, leg=False, prone=False):
    """A continuous sleeve or trouser leg. Smaller alternating sections
    fold around the inside of a bend; no independent joint covers."""
    a, b, c = Vector(a), Vector(b), Vector(c)
    u, v = (b-a).normalized(), (c-b).normalized()
    rows = []
    stations = [
        (0, .85), (.18, 1.02), (.36, 1), (.5, .92), (.56, .96), (.61, .89),
        (.75, .86), (.81, .77), (.87, .84), (1, .77), (1.1, .74), (1.16, .69),
        (1.25, .79), (1.4, .75), (1.53, .68), (1.61, .71),
        (1.69, .65), (1.74, .69), (1.82, .64), (1.89, .65), (2, .53)]
    n = 8
    for i, (t, r) in enumerate(stations):
        f = max(0, min(1, (t-.72)/.56))
        k = f*f*(3-2*f)
        p = a.lerp(b, t) if t <= 1 else b.lerp(c, t-1)
        if 0 < f < 1:
            # Rounded inside seam even on the sharply flexed elbow.
            p = a.lerp(b, .72).lerp(b, f).lerp(b.lerp(b.lerp(c,.28), f), f)
        axis = u.lerp(v, k).normalized()
        side = Z.cross(axis).normalized()
        up = axis.cross(side)
        size = (.098 if leg else .078)*r
        row = []
        for j in range(n):
            angle = tau*j/n
            fold = sin(3*angle + t*8)*.04 + cos(5*angle + i*1.1)*.025
            width = size*(1+fold)
            q = p + side*(cos(angle)*width) + up*(sin(angle)*width*.9)
            q.z = max(.012, q.z)
            row.append(q)
        rows.append(row)
    # Adjacent loops share positions. Material boundaries lie on seams.
    rings = [[atelier.mesh.verts.new(p) for p in row] for row in rows]
    for i in range(len(rows)-1):
        m = textile
        if i in (0, 3, 17, 19): m = fabric
        if i in (4, 16): m = accent
        if leg and i in (8, 9, 10): m = fabric
        if i >= 18: m = rubber
        left, right = rings[i:i+2]
        for j in range(n):
            face = atelier.mesh.faces.new((left[j-1],left[j],right[j],right[j-1]))
            face.material_index = m
            face.smooth = True
    atelier.mesh.faces.new(list(reversed(rings[0]))).material_index = textile
    atelier.mesh.faces.new(rings[-1]).material_index = rubber
    if leg and prone:
        return
    # The patch wraps over the outside of the fabric; the rim tapers
    # to the sleeve. The reinforcement is flat, following the bend.
    frame = (u+v).normalized() if leg else u
    center = b if leg else a.lerp(b, .36)
    angle = atan2(frame.y, frame.x)
    pitch = -atan2(frame.z, frame.xy.length)
    rotation = (0, pitch, angle)
    normal = frame.cross(Z.cross(frame).normalized())
    width = .107 if leg else .112
    surface = center + normal*(.066 if leg else .063)
    panel(fabric, surface, (.144, width, .022), rotation, .48)
    if leg:
        panel(iron, surface + normal*.014, (.109, .085, .018), rotation, .63)
    else:
        panel(accent, surface + normal*.014, (.062, .069, .009), rotation, .33)


def glove(elbow, wrist, s):
    p = Vector(wrist)
    u = p - Vector(elbow)
    u.z = 0
    u.normalize()
    side = Z.cross(u)
    # Tapered palm and four independently curled fingers with staggered tips.
    rows = []
    for t, w, h in [(-.012,.037,.026),(.024,.043,.031),(.068,.048,.027),(.094,.042,.019)]:
        row = []
        for j in range(6):
            a = tau*j/6
            q = p + u*t + side*(w*cos(a)) + Z*(h*sin(a)-t*.14)
            q.z = max(.012, q.z)
            row.append(q)
        rows.append(row)
    loft(fabric, rows, True)
    for i, length in enumerate([.056, .076, .081, .069]):
        start = p + u*.081 + side*(s*(i-1.5)*.021) - Z*.014
        line = u + side*(s*(i-1.5)*.19)
        mid = start + line*(length*.53)
        end = start + line*length
        end.z = .022
        sinew(rubber, [start, mid, end], [.012,.012,.008], 4)
    thumb = p + u*.026 + side*(s*.032)
    sinew(fabric, [thumb, thumb+side*(s*.03)+u*.026-Z*.012,
                   thumb+side*(s*.035)+u*.061-Z*.023], [.017,.015,.009], 4)
    panel(ink, p+u*.039+Z*.022, (.052,.059,.012), (0,.12,atan2(u.y,u.x)), .45)


def boot(knee, ankle, s, prone):
    # A heel, instep, toe box and outsole swept towards the turned-out toes.
    p = Vector(ankle)
    axis = Vector(ankle) - Vector(knee)
    axis.z = 0
    axis.normalize()
    f = axis.cross(Z)*s
    if prone:
        f = (f*.63 + axis*.78).normalized()
        sole = Z
    else:
        f = (f*.74 + Z*.67).normalized()
        sole = axis
    across = f.cross(sole)
    for mat, sections in [
        (rubber, [(-.063,.043,.036,.055),(-.032,.065,.044,.058),
                  (.034,.063,.045,.02),(.11,.06,.044,-.007),(.157,.049,.043,-.021),(.173,.025,.038,-.029)]),
        (ink, [(-.062,.047,.063,-.04),(-.031,.066,.074,-.04),(.042,.065,.069,-.041),
               (.118,.068,.071,-.042),(.163,.057,.068,-.039),(.179,.028,.058,-.043)])]:
        rows = []
        for t, w, sole_h, top in sections:
            row = []
            for h, k in [(-1,-1),(.72,-1),(1,-.72),(1,.72),(.72,1),(-1,1)]:
                q = p + f*t + across*(k*w) + sole*((sole_h-top+h*(sole_h+top))*.5)
                q.z = max(.01,q.z)
                row.append(q)
            rows.append(row)
        loft(mat, rows, True)
    tread = Matrix((f, -across, sole)).transposed().to_euler()
    for i in range(5):
        panel(fabric, p + f*(.124-.035*i)+sole*.072, (.018,.102,.009), tread)


def helmet(variant, armor, accent):
    """Asymmetric pressure hood. The brow, rubber seal and visor share
    a curved face panel. The maintenance suit lies face down."""
    roll = [.46, 2.26, -.92][variant]
    center = Vector((.522, -.018 if variant != 2 else .032, .155))
    turn = Matrix.Rotation(roll, 3, 'X')
    def at(x, y, z):
        return center + turn @ Vector((x,y,z))
    profile(rubber, [(.326,.098,.053,.219),(.37,.105,.05,.226),(.456,.074,.071,.213)])
    profile(iron, [(.345,.117,.037,.234),(.353,.132,.029,.25),(.386,.132,.03,.254),(.392,.118,.043,.243)])
    profile(armor, [(-.139,.067,-.063,.068),(-.116,.098,-.091,.089),(-.08,.119,-.107,.11),
                    (.005,.133,-.124,.113),(.074,.131,-.109,.105),(.131,.102,-.085,.087),
                    (.163,.067,-.051,.053),(.17,.032,-.022,.028)],center,roll,n=16,flat=.78)
    if variant != 1:
        for mat, w, h, l in [(rubber,.126,.133,1), (visor,.118,.139,.88), (tint,.09,.143,.83)]:
            # Wraparound laminate with a narrow strip of reflected skylight.
            rows = []
            for x, scale in [(-.073,.74),(-.044,.98),(.029,1),(.06,.91)]:
                row=[]
                for j in range(13):
                    a = (1-j/6) * 1.17
                    station = (.039+.104*x) if mat == tint else x*l
                    row.append(at(station,w*sin(a)*scale,h*cos(a)*(.92+.08*scale)))
                rows.append(row)
            # The face is an open patch; close the back under the rim.
            for row in rows:
                row += [at((row[0]-center).x,0,.03)]
            loft(mat,rows,True)
        panel(fabric,at(-.098,0,.091),(.052,.134,.046),(roll,-.37,0),.7)
        for j in (-1,0,1):
            panel(ink,at(-.10,j*.029,.116),(.032,.014,.007),(roll,-.37,0))
    else:
        panel(rubber,(.537,0,.266),(.12,.111,.018),(0,.12,0))
        for i in range(3):
            panel(iron,(.498+.032*i,0,.278),(.016,.09,.009),(0,.12,0))
    for s in (-1,1):
        p = at(.013,s*.126,-.003)
        if p.z < .06: continue
        panel(ink,p,(.136,.028,.092),(roll,0,0),.59)
        panel(iron,at(.008,s*.143,0),(.096,.018,.079),(roll,0,0),.44)
        panel(accent,at(.01,s*.154,.002),(.031,.01,.065),(roll,0,0))
    # Crown stripe, visible even when the visor is against the deck.
    panel(accent,(.636,-.01,.237),(.055,.058,.013),(0,.43,0))


# Paired elbows/wrists and knees/ankles for each suit, in deck coordinates.
# The port and starboard silhouettes are independent, including foot roll.
poses = [
    [((.053,-.361,.08),(-.181,-.431,.048),(-.477,-.156,.128),(-.815,-.21,.084)),
     ((.111,.394,.071),(.266,.567,.052),(-.443,.219,.213),(-.764,.325,.087))],
    [((.506,-.328,.079),(.744,-.256,.049),(-.473,-.121,.097),(-.785,-.049,.082)),
     ((.054,.393,.084),(-.197,.357,.05),(-.479,.143,.093),(-.804,.221,.079))],
    [((.13,-.385,.077),(.344,-.489,.05),(-.437,.039,.159),(-.779,-.074,.089)),
     ((.484,.329,.076),(.614,.536,.053),(-.37,.37,.11),(-.685,.473,.08))],
]


def suit(variant):
    cloth, armor, accent = [(canvas,steel,tape),(coverall,shell,shell),(linen,iron,seal)][variant]
    # Pelvis, waist, rib cage, shoulder line and funnel neck.
    profile(cloth, [(-.235,.108,.028,.162),(-.186,.16,.012,.201),(-.128,.175,.012,.222),
                    (-.065,.169,.012,.217),(-.022,.144,.012,.209),(.003,.149,.01,.224),
                    (.03,.142,.011,.217),(.082,.156,.01,.244),(.123,.158,.01,.249),
                    (.208,.181,.009,.268),(.277,.203,.013,.26),(.314,.199,.018,.239),
                    (.351,.151,.029,.22),(.375,.099,.063,.193)], n=12, rumple=.046)
    for i, s in enumerate((-1,1)):
        elbow,wrist,knee,ankle = poses[variant][i]
        uniform_limb((.273,.163*s,.133),elbow,wrist,cloth,accent)
        glove(elbow,wrist,s)
        uniform_limb((-.14,.083*s,.113),knee,ankle,cloth,accent,leg=True,prone=variant == 1)
        boot(knee,ankle,s,variant == 1)
    # Sewn harness, waist webbing, textile radio pouches and worn metal catches.
    profile(ink,[(-.095,.177,.013,.224),(-.087,.184,.01,.23),(-.025,.173,.013,.23),
                 (-.018,.152,.024,.219)],n=16)
    panel(iron,(-.056,0,.231),(.068,.108,.024))
    panel(rubber,(-.056,0,.244),(.039,.065,.01))
    for s in (-1,1):
        y = s*.124
        panel(web,(-.072,y,.206),(.113,.087,.07),(-s*.41,0,0))
        panel(fabric,(-.043,y,.24),(.057,.092,.017),(-s*.41,0,0))
        panel(alum,(-.067,y,.248),(.019,.024,.012),(-s*.41,0,0))
        panel(fabric,(.172,s*.11,.23),(.365,.065,.048),(-s*.29,-.026,s*.13))
        panel(web,(.178,s*.111,.251),(.337,.045,.02),(-s*.29,-.026,s*.13))
        panel(iron,(.304,s*.127,.256),(.039,.067,.017),(-s*.29,-.026,s*.13))
    if variant == 0:
        # Overlapping angular chest plates on the security detail.
        for x, w, h in [(.056,.241,.247),(.128,.267,.266),(.22,.312,.281)]:
            panel(fabric,(x,0,h-.008),(.111,w+.014,.049),(0,-.17,0),.66)
            panel(armor,(x,0,h+.016),(.102,w,.027),(0,-.17,0),.72)
        for s in (-1,1):
            panel(steel,(.298,s*.141,.233),(.115,.108,.06),(-s*.39,.3,0),.62)
            panel(accent,(.303,s*.141,.264),(.019,.098,.011),(-s*.39,.3,0))
        panel(alum,(.226,-.059,.314),(.026,.092,.008))
    elif variant == 1:
        # Flat emergency rebreather, vent vanes, pull-tab and thermal tape.
        panel(fabric,(.178,0,.266),(.254,.249,.083),(0,-.09,0),.42)
        panel(iron,(.183,0,.306),(.23,.222,.037),(0,-.09,0),.38)
        panel(ink,(.195,-.036,.327),(.148,.111,.017),(0,-.09,0))
        for i in range(5):
            panel(fabric,(.144+i*.026,-.036,.332+i*.002),(.014,.093,.012),(0,-.28,0))
        panel(coverall,(.161,.062,.326),(.172,.046,.017),(0,-.09,0))
        panel(shell,(.244,.062,.337),(.033,.048,.009),(0,-.09,0))
    else:
        panel(ink,(.153,0,.255),(.316,.019,.027),(0,-.095,0))
        panel(fabric,(.211,.07,.274),(.128,.096,.033),(-.16,0,0))
        panel(linen,(.211,.07,.293),(.103,.081,.013),(-.16,0,0))
        panel(seal,(.211,.07,.301),(.022,.069,.007),(-.16,0,0))
        panel(seal,(.211,.07,.302),(.065,.022,.007),(-.16,0,0))
    helmet(variant,armor,accent)


def wear(variant, mesh):
    """Bake contact shading, scorch and dried stains into the suit's existing RGB."""
    color = mesh.color_attributes.active_color.data
    cx, cy = [(.293, -.127), (-.215, .116), (.09, -.125)][variant]
    for i, loop in enumerate(mesh.loops):
        x, y, z = mesh.vertices[loop.vertex_index].co
        grain = sin(x*151+y*128+z*96) * cos(x*95-y*52)
        depth = min(1, .32+4.4*z)
        d = ((x-cx)*5)**2+((y-cy)*6.5)**2
        stain = max(0, min(1, 1.24-d+.36*grain))
        scuff = .79 + .1*grain + .07*cos(x*36-y*48)
        r, g, b, _ = color[i].color
        k = depth * scuff * (1-.95*stain)
        color[i].color = (r*k+.073*stain, g*k+.004*stain, b*k+.004*stain, 1)
