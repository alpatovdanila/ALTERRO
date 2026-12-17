"""Build the articulated Grafted bestiary. blender -b -P tools/build_grafted.py"""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).parent))
from atelier import *
import atelier

chitin=surface('Horn',0xA67C64,.35,.04)
rind=surface('Rind',0x361C33,.52,0)
bone=surface('Ivory',0xDEC698,.47,0)
bark=surface('Crest',0x883F3B,.39,0)
olive=surface('Carapace',0x45323D,.32,.045)
hide=surface('Sinew',0x422337,.54,0)
blood=surface('Tissue',0xAC2528,.24,0)
poison=surface('Bile',0x9EBE38,.25,0)
copper=surface('Copper',0xc66e39,.34,.82)
steel=surface('Titanium',0xb4bdca,.32,.85)
amber=surface('Hazard',0xDC7622,.49,.33)
eye=surface('Iris',0xffffff)
sides=(-1,1)


def node(name, parent=None, location=(0,0,0)):
    obj=bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent=parent
    obj.location=location
    return obj


def occlusion(data):
    # Short-range contact shadow, baked into the existing vertex paint. Keep
    # joints independent so a moving arm never leaves a shadow on the torso.
    from mathutils.bvhtree import BVHTree
    from math import sqrt
    tree=BVHTree.FromPolygons([v.co for v in data.vertices],[p.vertices[:] for p in data.polygons])
    rays=[]
    for j in range(16):
        z=sqrt((j+.5)/16)
        r=sqrt(1-z*z)
        rays.append(Vector((r*cos(j*2.399963),r*sin(j*2.399963),z)))
    field=[]
    for v in data.vertices:
        normal=v.normal
        origin=v.co+normal*.002
        angle=normal.to_track_quat('Z','Y')
        blocked=0
        for direction in rays:
            t=tree.ray_cast(origin,angle@direction,.146)[3]
            if t is not None:
                blocked+=1-t/.146
        field.append((1-.75*blocked/len(rays))*(.86+.14*normal.z))
    return field


def joint(parent, name, location=(0,0,0)):
    # The glTF is split by animation pivot and by feedback channel. Store
    # enamel, bone and skin as vertex colors, one draw per moving part.
    anchor=node(parent.name+'_'+name,parent,location)
    shape=finish('skin',0)
    shape.parent=anchor
    # Keep every rigid pivot. Collapse low-curvature spans within a piece,
    # before baking occlusion and splitting vertex paint at material seams.
    # Eyes and narrow detail pieces have protected vertices.
    ratio = {'crawler':.41, 'ram':.62, 'foreman':.62, 'polyp':.55,
             'bombardier':.54, 'incendiary':.52}.get(parent.name, .43)
    if parent.name.startswith('crew'):
        ratio = .71
    if len(shape.data.polygons) > 20:
        protect = shape.vertex_groups.new(name='Eyes')
        protect.add(list({v for f in shape.data.polygons if f.material_index == eye for v in f.vertices}),1,'REPLACE')
        reduce=shape.modifiers.new('Battle distance', 'DECIMATE')
        reduce.ratio=ratio
        reduce.vertex_group=protect.name
        reduce.invert_vertex_group=True
        reduce.vertex_group_factor=10
        reduce.use_collapse_triangulate=True
        bpy.context.view_layer.objects.active=shape
        bpy.ops.object.modifier_apply(modifier=reduce.name)
        shape.vertex_groups.clear()
    data=shape.data
    colors=data.color_attributes.new(name='Surface',type='BYTE_COLOR',domain='CORNER')
    ao=None if parent.name.startswith('crew') else occlusion(data)
    for f in data.polygons:
        material=materials[f.material_index]
        inputs=material.node_tree.nodes.get('Principled BSDF').inputs
        c=inputs['Base Color'].default_value
        # Alpha is unused on these opaque meshes. Encode two 4-bit material
        # parameters there so skin, growths and metal can share a draw.
        finish_id=16*round(15*inputs['Metallic'].default_value)+round(15*inputs['Roughness'].default_value)
        for i in f.loop_indices:
            k=ao[data.loops[i].vertex_index] if ao else .84+.16*f.normal.z
            colors.data[i].color=(c[0]*k,c[1]*k,c[2]*k,finish_id/255)
        if f.material_index!=eye:
            f.material_index=ink
    return anchor


def tooth(a,b,c,r,mat=bone):
    # Curved teeth with compressed roots, a fluted spine and a hooked point.
    u,v,w=Vector(a),Vector(b),Vector(c)
    spine=[u,u.lerp(v,.56),v,v.lerp(w,.54)+(v-(u+w)*.5)*.24,w]
    sinew(mat,spine,[r*.66,r,r*.79,r*.408,.0016],6,.17,.72)


def muscle(mat,a,b,r,t=.62):
    u,v=Vector(a),Vector(b)
    bow=(v-u).orthogonal().normalized()*r*.22
    sinew(mat,[u,u.lerp(v,.19)+.48*bow,u.lerp(v,.43)+bow,u.lerp(v,.71)+.52*bow,v],
          [.59*r,.87*r,r,.74*r,r*t],9,.123,.87)


def crest(mat,origin,w,d,h):
    # Scalloped chitin: a low snout, high dorsal ridge and swept rear flanges.
    x,y,z=origin
    rows=[]
    profile=[(0,1.21),(.25,.78),(.76,.64),(1,.24),(.89,-.39),(0,-.8),
             (-.89,-.39),(-1,.24),(-.76,.64),(-.25,.78)]
    for a,b,c in [(-1,.21,-.37),(-.67,.77,-.083),(-.201,1,.063),(.53,.86,.179),(1.17,.179,.324)]:
        row=[]
        for u,v in profile:
            row.append((x+w*u*b,y+d*(a+.362*abs(u)**3*b),z+h*(c+v*b-.12*abs(u))))
        rows.append(row)
    loft(mat,rows,True)


def carapace(mat,origin,w,d,h,tilt=0):
    # Tapered pressings wrap around the actuator, leaving a chin below the
    # widest line and a recessed service surface on top.
    x,y,z=origin
    outline=[(-.38,-1),(.38,-1),(.81,-.83),(1,-.38),(.91,.67),(.56,1),
             (-.56,1),(-.91,.67),(-1,-.38),(-.81,-.83)]
    rows=[]
    for r,t,k in [(.69,-1,-.11),(1,-.48,-.065),(.986,.44,0),(.769,.936,.13),(.521,1,.123)]:
        rows.append([(x+w*r*u,y+d*(v*r+k),z+h*(t-.27*abs(u)**3)+d*v*r*tilt) for u,v in outline])
    loft(mat,rows,True)


def collar(mat,x,y,z,r,h):
    rows=[[(x+r*k*cos(a),y+r*k*sin(a),z+h*t) for a in (i*tau/12 for i in range(12))]
          for t,k in [(0,.78),(.18,1),(.85,1),(1,.83)]]
    loft(mat,rows,True)


def humanoid(kind):
    root=node(kind)
    heavy=kind=='bulwark'
    charged=kind=='wretch'
    venom=kind=='spitter'
    pigment=iron if charged else amber if heavy else olive if venom else bark
    for s,tag in [(-1,'L'),(1,'R')]:
        muscle(hide,(0,0,.03),(.045*s,-.104,-.252),.113)
        muscle(olive,(.045*s,-.104,-.223),(-.019*s,.051,-.449),.094)
        sinew(chitin if not charged else iron,[(s*.054,-.138,-.17),(s*.058,-.166,-.25),
              (s*.034,-.087,-.337),(s*.012,-.045,-.459)],[.016,.052,.038,.007],7,.13,.61)
        crest(iron if heavy else pigment,(0,-.133,-.218),.111,.079,.123)
        crest(hide,(0,-.057,-.451),.109,.168,.082)
        for t in (-1,0,1):
            tooth((.049*t,-.115,-.444),(.066*t,-.172,-.46),(.093*t,-.248,-.515),.042)
        if heavy:
            carapace(iron,(0,-.136,-.238),.111,.068,.134,-.24)
            panel(amber,(0,-.213,-.238),(.146,.016,.045))
        joint(root,'leg'+tag,(s*.144,0,.51))

    # From pelvis to nape. Each side of the chest has its own rib fan.
    sinew(hide,[(0,0,-.091),(0,.03,.07),(0,.09,.21),(0,.045,.36),(0,-.06,.53)],
          [.143,.181,.215,.306,.113],14,.081,.79)
    for i in range(5):
        h=.058+i*.092
        crest(pigment,(0,.148,h),.172+.031*i,.126,.118)
        tooth((0,.166,h),(0,.328,h+.033),(0,.36+.025*i,h+.201),.055, bone if i%2 else ink)
    if heavy:
        # The graft has grown around a freight worker's spine brace.
        for i in range(3):
            panel(iron,(0,.257,.124+i*.109),(.289+i*.042,.091,.092),(.07,0,0))
            block(amber,(0,.301,.124+i*.109),(.085,.021,.063))
    elif not charged and not venom:
        # Branching ridges follow the outside of each rib into the spine.
        for s in sides:
            for i in range(3):
                h=.088+i*.098
                sinew(bone,[(s*.028,.258,h),(s*.121,.251,h+.018),
                      (s*(.19+i*.019),.206,h+.033)],[.027,.023,.005],5)
    for s in sides:
        for i in range(4):
            h=.122+i*.068
            sinew(bone if i%2 else olive,[(s*.15,.148,h),(s*(.204+.027*i),.014,h+.034),
                   (s*(.168+.026*i),-.13,h),(s*.036,-.207,h-.064)],[.035,.056,.046,.017],7)
        muscle(blood,(s*.071,-.119,-.048),(s*.107,-.216,.314),.042)
        for i in range(3):
            y=.146-.082*i
            sinew(chitin,[(s*.041,y-.112,.482),(s*.157,y-.054,.564),
                   (s*.216,y+.054,.582),(s*.273,y+.253,.562+i*.06)],
                   [.017,.032,.029,.0018],6,.09,.63)
        if venom:
            crest(poison,(s*.198,.089,.415),.216,.24,.271)
            for i in range(4):
                x=s*(.127+i*.066)
                sinew(olive,[(x,-.096,.339),(x,-.084,.506),(x,.022,.658-.013*abs(i-1)),
                       (x,.147,.708-.027*abs(i-1)),(x,.269,.591),(x,.363,.472)],
                      [.011,.024,.021,.029,.018,.006],6,.12,.76)
            tooth((s*.246,.11,.44),(s*.33,.316,.689),(s*.281,.5,.807),.082,poison)
            # A second bank of nodules swells between the exterior ribs.
            for i in range(3):
                x=s*(.157+i*.064)
                sinew(poison,[(x,.24,.448),(x,.294,.533),(x,.295,.596)],
                      [.037,.051,.016],7,.07,.83)
        if heavy:
            carapace(iron,(s*.149,-.142,.301),.188,.141,.201,.18)
            panel(ink,(s*.144,-.249,.331),(.215,.083,.192))
            for i in range(3):
                panel(eye,(s*.144,-.293,.268+i*.061),(.156,.024,.022))
        # A run of interlocking growth plates rises past the collar.
        for i in range(4):
            x=s*(.166+.022*i)
            y=.198-.061*i
            h=.381+.032*i
            crest(chitin if i==1 else pigment,(x,y,h),.092,.153,.083)
            tooth((x,y,h),(x*1.07,y+.125,h+.104),
                  (x*1.18,y+.227,h+.123+i*.04),.038,rind if i==2 else chitin)
    torso=joint(root,'torso',(0,0,.498))
    # Bone mask, recessed sockets, split mandible, swept temples.
    crest(ink,(0,-.117,.012),.199,.186,.167)
    crest(pigment,(0,.021,.128),.224,.348,.171)
    if not heavy:
        for i in range(3):
            tooth((0,-.127+.099*i,.226),(0,.097+.099*i,.351+.027*i),
                  (0,.319+.12*i,.376+.062*i),.068 if venom else .047,poison if venom else bone)
    for s in sides:
        crest(chitin,(s*.076,-.131,.103),.116,.201,.102)
        for i in range(3):
            y=-.188+.094*i
            x=s*(.074+.014*i)
            sinew(chitin if i else bone,[(s*.014,y,.219+i*.034),(x,y+.027,.21+i*.024),
                  (x*1.63,y+.107,.175+i*.029),(x*1.82,y+.199,.199+i*.037)],
                  [.009,.029,.018,.002],6,.11,.73)
        tooth((s*.115,-.203,.082),(s*.189,-.212,.019),(s*.222,-.21,-.162),.033,chitin)
        tooth((s*.138,-.151,-.025),(s*.162,-.269,-.125),(s*.064,-.355,-.154),.059)
        tooth((s*.171,-.046,.047),(s*.24,.118,.165),(s*(.34 if heavy else .21),.267,.257),.075,pigment)
        sinew(eye,[(s*.01,-.306,.026),(s*.076,-.293,.043),(s*.176,-.229,.082)],
              [.02,.049,.004],9)
        for i in range(3):
            tooth((s*.04*(i+1),-.186,.047),(s*.04*(i+1),-.283,-.039),
                  (s*.035*(i+1),-.299,-.086),.021)
    if heavy:
        carapace(iron,(0,-.028,.168),.227,.221,.128,.218)
        carapace(amber,(0,-.046,.276),.063,.206,.041,.217)
        for t in sides:
            for j in range(3):
                x=t*(.088+j*.026)
                sinew(ink,[(x,-.116,.246),(x,-.052,.292-j*.012),
                      (x,.044,.305-j*.012),(x,.086,.275)],[.005,.011,.011,.004],5)
    head=joint(torso,'head',(0,-.135,.49))
    if venom:
        crest(poison,(0,0,0),.19,.189,.169)
        for s in sides:
            sinew(olive,[(s*.155,.073,.102),(s*.16,-.058,0),(s*.04,-.092,-.153)],[.032,.023,.014])
        joint(head,'sac',(0,-.138,-.18))

    for s,tag in [(-1,'L'),(1,'R')]:
        muscle(hide,(0,0,0),(s*.114,.061,-.271),.112)
        muscle(blood,(s*.114,.061,-.271),(s*.096,-.205,-.489),.098)
        sinew(pigment,[(s*.108,.131,-.139),(s*.136,.114,-.244),(s*.136,.017,-.317),
               (s*.124,-.082,-.414),(s*.116,-.206,-.511)],[.014,.116,.118,.123,.083],10,.167,.88)
        for t in sides:
            sinew(chitin,[(s*.159+t*.038,.106,-.183),(s*.207+t*.044,.069,-.287),
                   (s*.197+t*.044,-.039,-.375),(s*.179+t*.036,-.17,-.483)],
                  [.005,.021,.024,.007],6,.11,.8)
        crest(pigment,(0,0,0),.181,.194,.176)
        for i in range(3):
            x=s*(.113+i*.029)
            sinew(chitin if i!=1 else blood,[(x,-.087,.04),(x,.021,.132-i*.024),
              (x,.151,.157-i*.029),(x,.227,.157-i*.025)],[.008,.031,.023,.004],6,.11)
        sinew(hide,[(s*.07,-.298,-.416),(s*.08,-.166,-.272),(s*.053,-.037,-.075)],
              [.029,.038,.007],7)
        for i in range(3):
            tooth((s*.078,i*.064-.056,.083),(s*.185,i*.081-.039,.174),
                  (s*(.236+i*.021),i*.102,.217+.028*i),.051,steel if charged else bone)
        if heavy:
            carapace(iron,(0,0,.019),.229,.234,.198,.107)
            sinew(amber,[(s*.192,-.12,.03),(s*.164,-.083,.129),(s*.118,-.041,.182),
                 (s*.041,-.044,.212),(-s*.089,-.052,.189)],[.029,.027,.029,.027,.021],7)
            carapace(iron,(s*.105,-.143,-.382),.162,.184,.174,.152)
            for i in range(3):
                panel(amber if i==0 else ink,(s*.108,-.317,-.386+i*.043),(.206,.05,.024),(.21,-s*.13,0))
            for i in range(-1,2):
                panel(ink,(s*.256,-.143+i*.053,-.37),(.04,.023,.21))
        crest(ink,(s*.093,-.206,-.506),.128,.162,.11)
        for i in [-1,0,1]:
            x=i*.076+s*.102
            tooth((x,-.252,-.531),(x+i*.031,-.39,-.616),(x,-(.66 if charged else .513),-.506),.045,
                  steel if charged else bone)
        if charged:
            crest(eye,(s*.089,-.351,-.516),.052,.049,.045)
        joint(torso,'arm'+tag,(s*(.426 if heavy else .327),-.006,.364))
    if charged:
        for s in sides:
            sinew(ink,[(.125*s,0,0),(.235*s,.086,.224),(.25*s,.086,.568)],[.067,.056,.039])
            for i in range(6):
                collar(eye if i in (0,5) else copper,.25*s,.086,.261+i*.054,.084,.032)
            # The lug and coiled return wire lead back to the shoulder.
            pipe(steel,(s*.25,.086,.192),(s*.25,.086,.261),.091,n=8)
            sinew(copper,[(s*.25,.15,.235),(s*.253,.225,.173),(s*.206,.244,.068),
                  (s*.137,.152,-.012),(s*.163,.036,-.039)],[.023]*5,6)
            tooth((s*.25,.086,.514),(s*.25,.086,.58),(s*.19,.086,.71),.038,steel)
        joint(torso,'extra',(0,.258,.426))


def quadruped(machine):
    root=node('ram' if machine else 'crawler')
    if machine:
        carapace(ink,(0,0,.049),.446,.644,.287,.109)
        carapace(iron,(0,-.23,.246),.318,.336,.163,.241)
        for s in sides:
            sinew(amber,[(s*.018,-.53,.237),(s*.108,-.442,.339),
                   (s*.236,-.188,.369),(s*.234,.072,.325)],[.021,.031,.047,.006],7)
            for i in range(3):
                y=-.264+.076*i
                sinew(ink,[(s*.031,y-.04,.413+y*.143),(s*.122,y,.41+y*.143),
                       (s*.191,y+.055,.369+y*.143)],[.011,.019,.011],6)
        panel(eye,(0,-.632,.074),(.546,.124,.108))
        for i in (-1,0,1):
            panel(iron,(i*.086,-.656,-.041),(.048,.051,.113),(-.21,0,0))
        for s in sides:
            carapace(iron,(s*.314,-.436,.087),.196,.248,.302,.23)
            carapace(amber,(s*.354,-.606,.165),.116,.139,.215,.32)
            tooth((s*.334,-.552,0),(s*.408,-.791,-.157),(s*.309,-.934,-.089),.117,steel)
            for i in range(4):
                pipe(alum,(s*.412,i*.155-.196,.103),(s*.412,i*.155-.196,.317),.044,n=8)
        torso=joint(root,'torso',(0,0,.42))
        for s in sides:
            carapace(amber,(s*.164,0,.168),.159,.378,.166,-.02)
            # Seat the louver bank on one framed intake. The earlier vanes
            # were suspended above the tapered rear corners of the casting.
            panel(iron,(s*.164,.022,.313),(.256,.506,.063),(-.02,0,0))
            for i in range(6):
                block(ink,(s*.162,i*.082-.182,.357-i*.0016),(.212,.042,.044),(.29,0,0))
            for t in sides:
                pipe(steel,(s*.164+t*.114,-.222,.334),(s*.164+t*.114,.267,.324),.018,n=6)
            panel(ink,(s*.164,.324,.164),(.182,.111,.174))
            pipe(copper,(s*.164,.344,.164),(s*.164,.419,.164),.072,n=10)
            pipe(ink,(s*.164,.402,.164),(s*.164,.431,.164),.047,n=10)
            hose(copper,[(s*.197,.289,.18),(s*.212,.356,.137),(s*.279,.32,-.05)],.034)
        joint(torso,'extra',(0,.3,.11))
    else:
        crest(hide,(0,0,0),.373,.585,.292)
        for i in range(5):
            y=(i-2)*.191
            crest(olive if i%2 else bark,(0,y,.094),.41-abs(i-2)*.076,.206,.214)
            tooth((0,y,.179),(0,y+.104,.368),(0,y+.291,.416),.072)
            if 0<i<4:
                for s in sides:
                    sinew(chitin,[(s*.025,y-.034,.344),(s*.124,y+.021,.298),
                          (s*.272,y+.065,.224)],[.032,.036,.011],6,.13,.69)
        torso=joint(root,'torso',(0,0,.297))
        crest(ink,(0,0,0),.293,.249,.225)
        for s in sides:
            crest(bone,(s*.098,0,.096),.135,.25,.124)
            crest(eye,(s*.126,-.176,.025),.048,.081,.042)
            tooth((s*.12,-.149,.154),(s*.195,.032,.221),(s*.163,.273,.295),.049,chitin)
            tooth((s*.192,-.068,0),(s*.252,-.288,-.093),(s*.075,-.465,-.064),.087)
        joint(torso,'head',(0,-.457,0))
    for k in sides:
        for s,tag in [(-1,'L'),(1,'R')]:
            z=-.353 if machine else -.257
            x=s*.274
            y=k*.166
            muscle(iron if machine else hide,(0,0,0),(x,y,.126),.111)
            if machine:
                # External bridge and axle cap across the open hip.
                pipe(steel,(0,y*.15,.039),(x,y,.139),.073,n=7)
                pipe(ink,(x,y,.126),(x+s*.151,y,.126),.086,n=8)
                pipe(steel,(x+s*.143,y,.126),(x+s*.17,y,.126),.05,n=6)
                carapace(amber,(x,y,.126),.136,.16,.122)
                carapace(iron,(x*1.182,y*1.228,-.087),.117,.111,.197)
            else:
                crest(bark,(x,y,.126),.121,.177,.127)
                tooth((x*.72,y*.82,.163),(x*1.14,y*1.13,.221),
                      (x*1.43,y*1.44,.244),.057,chitin)
                sinew(bark,[(x*.79,y,.151),(x,y,.116),(x*1.36,y*1.38,.006),
                      (x*1.32,y*1.51,-.137)],[.047,.096,.082,.022],7,.14,.72)
            if machine:
                pipe(ink,(x,y,.116),(x*1.27,y*1.48,z),.086,.072)
                panel(iron,(x*1.237,y*1.49,z),(.181,.291,.16))
                pipe(steel,(x+s*.096,y,.116),(x*1.28+s*.069,y*1.48,z),.029,n=8)
            else:
                tooth((x,y,.112),(x*1.37,y*1.38,.006),(x*1.29,y*1.55,z),.099)
            # Keep each hip inside the flank but clear of jaw and intake.
            span = (.383 if k>0 else .342) if machine else .262
            joint(root,'leg'+tag+('2' if k>0 else ''),(s*span,k*(.296 if machine else .144),.42 if machine else .256))


def polyp():
    root=node('polyp')
    for i in range(11):
        a=tau*i/11
        x,y=cos(a),sin(a)
        sinew(olive if i%2 else hide,[(0,0,.283),(.29*x,.29*y,.279),(.493*x,.493*y,.088),
              (.67*x-.081*y,.67*y+.081*x,.058),(.87*x,.87*y,.021)],[.166,.164,.1,.047,.003])
        crest(bark,(.374*x,.374*y,.177),.121,.122,.125)
    joint(root,'body')
    for i in range(5):
        crest(olive if i%2 else blood,(0,0,i*.133),.416-i*.052,.392-i*.046,.159)
    stalk=joint(root,'extra',(0,0,.25))
    crest(hide,(0,0,0),.348,.345,.33)
    for i in range(10):
        a=tau*i/10
        x,z=cos(a),sin(a)
        tooth((x*.26,0,z*.29),(x*.362,-.196,.08+z*.361),(x*.256,-.454,.22+z*.27),.11,bone if i%2 else bark)
    pipe(iron,(0,-.1,.066),(0,-.421,.214),.275,.226,24)
    for i in range(12):
        a=tau*i/12
        x,z=cos(a),sin(a)
        tooth((x*.178,-.302,.152+z*.193),(x*.162,-.483,.219+z*.194),
              (x*.079,-.537,.252+z*.131),.043,chitin)
    # Dark scleral ring, a lens that looks up along the launch vector,
    # and a recessed pupil so the barrel reads from the combat camera.
    pipe(copper,(0,-.421,.214),(0,-.458,.231),.173,.147,n=16)
    pipe(eye,(0,-.458,.231),(0,-.479,.241),.145,.116,n=16)
    pipe(ink,(0,-.463,.233),(0,-.492,.248),.066,.054,n=12)
    for s in sides:
        sinew(chitin,[(s*.226,.154,.02),(s*.147,.309,.077),
              (s*.062,.362,.063),(0,.334,-.112)],[.027,.04,.021,.006],6)
    joint(stalk,'head',(0,0,.612))

def bombardier(incendiary=False):
    # A rooted colony with a luminous brood sac and an asymmetric crown of
    # recurved ribs. Its silhouette stays distinct from a forward-facing polyp.
    root=node('incendiary' if incendiary else 'bombardier')
    for i in range(9):
        a=tau*i/9
        x,y=cos(a),sin(a)
        t=.82+.17*cos(a*3)
        sinew(hide,[(0,0,.38),(.31*x,.31*y,.34),(.56*x-.09*y,.56*y+.09*x,.137),
              (t*x,t*y,.082),((t+.1)*x+.12*y,(t+.1)*y-.12*x,.014)],
              [.147,.19,.114,.063,.003],9,.19)
        crest(olive,(x*.359,y*.359,.278),.132,.18,.198)
        tooth((.49*x,.49*y,.225),(.62*x,.62*y,.28),(.72*x,.72*y,.46),.065)
    joint(root,'body')
    for i in range(5):
        crest(rind if i%2 else blood,(0,0,i*.104),.39-i*.026,.37-i*.021,.18)
    stalk=joint(root,'extra',(0,0,.33))
    for i in range(7):
        a=tau*i/7+.22
        x,y=cos(a),sin(a)
        h=.58+.24*y+.117*cos(a*3)
        b=(.57*x,.57*y,h)
        # The mineral tip shares its ring with the growing outer membrane.
        # A separate ivory splint used to poke in and out of the thin shell.
        first=len(atelier.mesh.faces)
        sinew(amber if i%2 else bark,[(.19*x,.19*y,-.115),(.432*x,.432*y,.02),
              (.54*x,.54*y,h*.51),b, (.69*x+.11*y,.69*y-.11*x,h+.283)],
              [.096,.177,.129,.072,.002],9,.19,.79)
        for f in list(atelier.mesh.faces)[first:]:
            if f.calc_center_median().z>h:
                f.material_index=bone if not incendiary else chitin
        tooth((.45*x,.45*y,.04),(.639*x,.639*y,.14),(.825*x,.825*y,.34),.097,chitin)
    if incendiary:
        # Split exhaust vanes around a bright fissure. Pulled outside the
        # normal crown so the incendiary variant reads at gameplay scale.
        for i in range(5):
            a=tau*i/5+.19
            x,y=cos(a),sin(a)
            def vent(r,z,offset=0):
                return (r*x-offset*y,r*y+offset*x,z)
            h=.87+.145*cos(a*3)
            for s in (-1,1):
                sinew(ink,[vent(.31,.04),vent(.6,.21,s*.125),vent(.74,h*.54,s*.104),
                           vent(.8,h*.92,s*.083),vent(.66,h+.18,s*.056)],
                      [.116,.129,.117,.072,.003],8,.12,.76)
            sinew(eye,[vent(.49,.11),vent(.69,.26),vent(.794,h*.61),vent(.79,h)],
                  [.068,.077,.068,.011],7,.07,.63)
        crest(amber,(0,0,.156),.478,.45,.439)
    else:
        crest(blood,(0,0,.156),.476,.44,.431)
    for i in range(9):
        a=tau*i/9
        x,y=cos(a),sin(a)
        muscle(eye,(.376*x,.376*y,.135),(.223*x,.223*y,.536),.061)
        tooth((.337*x,.337*y,.316),(.37*x,.37*y,.56),(.24*x,.24*y,.795+.115*x),.102)
    crest(eye,(0,0,.523),.268,.252,.151)
    # Splitting membrane over the light organ, asymmetric between nests.
    for i in range(5):
        a=tau*i/5+(.1 if incendiary else .49)
        x,y=cos(a),sin(a)
        sinew(rind if incendiary else blood,[(x*.32,y*.32,.23),(x*.255,y*.255,.492),
             (x*.189,y*.189,.651),(x*.074,y*.074,.683)],[.061,.046,.026,.008],6)
    joint(stalk,'head',(0,0,.456))

def shoe(pos,angles):
    frame=Matrix.Translation(pos) @ Euler(angles).to_matrix().to_4x4()
    loft(iron,[[frame@Vector((x,y,z)) for x,y in [(-.332,-.063),(-.294,-.093),(.294,-.093),
         (.332,-.063),(.332,.063),(.294,.093),(-.294,.093),(-.332,.063)]] for z in (-.066,.066)])


def foreman():
    root=node('foreman')
    panel(ink,(0,0,.549),(2.17,2.38,.68),cut=.48)
    collar(iron,0,0,.624,1.15,.42)
    for s in sides:
        x=1.135*s
        # Articulated track shoes wrapped around five bogies.
        for i in range(-2,3):
            y=i*.472
            pipe(ink,(x-.3,y,.492),(x+.3,y,.492),.394,n=12)
            pipe(iron,(x+s*.284,y,.492),(x+s*.361,y,.492),.278,n=10)
            pipe(amber,(x+s*.341,y,.492),(x+s*.388,y,.492),.152,n=8)
        for k in sides:
            for i in range(-4,5):
                shoe((x,i*.212,.491+k*.404),(0,0,s*.081))
            for i in range(7):
                a=i*pi/7+.22
                shoe((x,k*(.938+.39*sin(a)),.493+.404*cos(a)),(-k*a,0,0))
    joint(root,'chassis')
    carapace(ochre,(0,.15,.922),1.142,1.108,.831)
    for s in sides:
        carapace(iron,(s*.886,-.347,1.258),.369,.684,.611,.131)
        for k in range(3):
            x=s*(1.111+k*.046)
            sinew(amber,[(x,-.787,1.811-k*.113),(x+.063*s,-.584,1.699-k*.113),
                  (x+.097*s,-.33,1.508-k*.113)],[.032,.073,.021],6,.09,.64)
    panel(ink,(0,-.653,1.23),(1.831,.664,1.21),(.18,0,0))
    panel(eye,(0,-.946,1.24),(1.52,.213,.635),(.18,0,0))
    for i in range(-3,4):
        panel(iron,(i*.207,-1.038,1.238),(.072,.139,.862),(.18,0,0))
    carapace(iron,(0,.087,1.741),1.184,1.228,.294)
    for i in range(-4,5):
        panel(amber if abs(i)>3 else ink,(i*.198,-.195,1.966),(.135,1.337,.143),(.035,0,0))
    for s in sides:
        for i in range(4):
            panel(steel,(s*.936,-.446+i*.288,1.52),(.132,.12,.697),(.144,0,0))
        collar(ink,s*.708,.676,1.7,.224,.894)
        for i in range(4):
            collar(eye if i==3 else copper,s*.708,.676,2.071+i*.118,.25,.079)
        for i in range(3):
            pipe([amber,ink,eye][i],(s*.723,-.928-i*.09,1.66),
                 (s*.723,-1.018-i*.09,1.66),.081-i*.015,n=12)
        hose(copper,[(s*.74,.341,1.847),(s*1.058,.44,1.689),(s*1.27,.41,1.28),(s*1.428,.181,1)],.056)
        # Counter-rotating hoist races, brake housings and scarred side guards.
        panel(iron,(s*1.072,.043,.694),(.304,1.869,.671),(.13,s*.17,0),cut=.65)
        panel(copper,(s*.879,-.903,.776),(.245,.166,.732),(.21,-s*.13,0))
        for i in range(5):
            y=-.556+i*.287
            pipe(alum,(s*.934,y,1.776),(s*.934,y,1.991),.049,n=6)
        for t in (0,1):
            x=s*(.934-t*.227)
            hose(ink if t else copper,[(x,.287,1.902),(x,.427,2.127),
               (x,.856,2.074),(x,1.073,1.767),(x,1.035,1.378)],.045)
        collar(iron,s*.708,.676,2.513,.267,.119)
        collar(ink,s*.708,.676,2.597,.192,.062)
        collar(eye,s*.708,.676,2.529,.278,.043)
        for j in range(4):
            tooth((s*(.22+.161*j),-.928,.686),(s*(.261+.168*j),-1.153,.543),
                  (s*(.226+.156*j),-1.282,.239+.073*(j%3)),.123,steel if j==3 else iron)
    # Rear service access with a stepped vent bank and striped safety bars.
    panel(ink,(0,1.151,.917),(1.344,.262,.97),cut=.43)
    panel(iron,(0,1.273,.901),(1.21,.085,.815))
    for i in range(6):
        block(ink,(0,1.335,.642+i*.108),(.786,.089,.055),(-.34,0,0))
    for s in sides:
        x=s*.502
        block(amber,(x,1.338,.909),(.137,.072,.756))
        for i in range(4):
            block(ink,(x,1.375,.637+i*.184),(.141,.018,.081),(0,.47*s,0))
        hose(steel,[(s*.688,1.012,.351),(s*.776,1.167,.405),
                    (s*.799,1.153,1.019),(s*.677,.924,1.274)],.052)
    # Ringed upper bearing interrupted by two off-centre inspection windows.
    for mat,r,h in [(ink,.564,2.049),(copper,.512,2.101),(iron,.476,2.137),(ink,.375,2.166)]:
        pipe(mat,(0,-.146,h-.082),(0,-.146,h),r,n=24)
    for i in range(10):
        a=tau*i/10
        x,y=.431*cos(a),-.146+.431*sin(a)
        pipe(steel,(x,y,2.123),(x,y,2.171),.033,n=6)
        panel(iron,(.208*cos(a),-.146+.208*sin(a),2.182),(.291,.069,.061),(0,.14,a+.319))
    collar(copper,0,-.146,2.155,.145,.096)
    collar(eye,0,-.146,2.226,.087,.034)
    tower=joint(root,'torso',(0,0,.59))
    for s,tag in [(-1,'L'),(1,'R')]:
        for mat,width,r in [(ink,.467,.49),(iron,.491,.422),(amber,.504,.318),(ink,.523,.228)]:
            pipe(mat,(-width,0,0),(width,0,0),r,n=20)
        carapace(amber,(0,-.881,.033),.367,1.016,.332)
        for i in range(6):
            panel(ink,(0,-.511-i*.17,.325),(.534,.097,.149),(0,0,.26*s))
        for t in sides:
            pipe(iron,(t*.264,-.167,.229),(t*.264,-1.688,.229),.085)
            pipe(steel,(t*.264,-.868,.229),(t*.264,-1.683,.229),.097)
        carapace(iron,(0,-1.728,-.016),.459,.437,.529,.047)
        panel(ink,(0,-2.122,-.012),(.516,.113,.489))
        for i in range(4):
            panel(amber,(0,-2.156,.159-i*.105),(.44,.07,.057))
        for t in sides:
            for i in range(3):
                x=t*.321
                pipe(steel,(x,-1.7+i*.155,.119),(x,-1.7+i*.155,.486),.046,n=6)
            hose(copper,[(t*.187,-1.58,.432),(t*.218,-1.39,.571),
                  (t*.175,-.79,.587),(t*.116,-.42,.416)],.052)
            x=t*.248
            sinew(ink,[(x,-1.668,-.114),(x,-1.791,-.54),(x,-1.975,-.696)],[.236,.221,.192],8,.1,.79)
            tooth((x,-1.898,-.623),(x,-2.22,-.71),(x*.54,-2.459,-.458),.167,steel)
            pipe(copper,(x-.131,-1.77,-.519),(x+.143,-1.77,-.519),.134)
        joint(tower,'arm'+tag,(s*1.51,-.398,.989))


def crew():
    from crew_suits import suit, wear
    for variant in range(3):
        root=node('crew'+str(variant))
        suit(variant)
        anchor = joint(root,'body')
        wear(variant,anchor.children[0].data)


for archetype in ['husk','bulwark','wretch','spitter']:
    humanoid(archetype)
quadruped(False)
quadruped(True)
polyp()
bombardier()
bombardier(True)
foreman()
crew()
save('grafted',True)
