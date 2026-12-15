"""Build the articulated Grafted bestiary. blender -b -P tools/build_grafted.py"""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).parent))
from atelier import *
import atelier

chitin=surface('Horn',0x907567)
rind=surface('Rind',0x392937)
bone=surface('Ivory',0xC4AC88)
bark=surface('Crest',0x845452)
olive=surface('Carapace',0x4F4142)
hide=surface('Sinew',0x442832)
blood=surface('Tissue',0x922A26)
poison=surface('Bile',0x89994c)
copper=surface('Copper',0xae6138)
steel=surface('Titanium',0xb4bdca)
amber=surface('Hazard',0xBE6D34)
eye=surface('Iris',0xffffff)
sides=(-1,1)


def node(name, parent=None, location=(0,0,0)):
    obj=bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent=parent
    obj.location=location
    return obj


def joint(parent, name, location=(0,0,0)):
    # The glTF is split by animation pivot and by feedback channel. Store
    # enamel, bone and skin as vertex colors, one draw per moving part.
    anchor=node(parent.name+'_'+name,parent,location)
    shape=finish('skin',0)
    shape.parent=anchor
    data=shape.data
    colors=data.color_attributes.new(name='Surface',type='BYTE_COLOR',domain='CORNER')
    for f in data.polygons:
        material=materials[f.material_index]
        c=material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value
        k=.84+.16*f.normal.z
        for i in f.loop_indices:
            colors.data[i].color=(c[0]*k,c[1]*k,c[2]*k,1)
        if f.material_index!=eye:
            f.material_index=ink
    return anchor


def tooth(a,b,c,r,mat=bone):
    v=(Vector(a)+Vector(b))*.5
    sinew(mat,[a,v,b,c],[r*.76,r,r*.62,.001],7,.13,.74)


def muscle(mat,a,b,r,t=.62):
    u,v=Vector(a),Vector(b)
    sinew(mat,[u,u.lerp(v,.22),u.lerp(v,.46),u.lerp(v,.74),v],
          [.47*r,r,.92*r,.61*r,r*t],9,.084)


def crest(mat,origin,w,d,h):
    # Ridged chitin with a folded central keel and downturned front lip.
    x,y,z=origin
    rows=[]
    for a,b,c in [(-.98,.12,-.22),(-.74,.71,-.06),(-.26,1,.05),(.39,.92,.16),(.9,.49,.21),(1.2,.06,.36)]:
        row=[]
        for u,v in [(0,1.14),(.21,.91),(.66,.72),(1,.19),(.95,-.44),(.38,-.72),
                    (0,-.87),(-.38,-.72),(-.95,-.44),(-1,.19),(-.66,.72),(-.21,.91)]:
            row.append((x+w*u*b,y+d*a,z+h*(c+v*b)))
        rows.append(row)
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
        crest(iron if heavy else pigment,(0,-.133,-.218),.111,.079,.123)
        crest(hide,(0,-.057,-.451),.109,.168,.082)
        for t in (-1,0,1):
            tooth((.049*t,-.115,-.444),(.066*t,-.172,-.46),(.093*t,-.248,-.515),.042)
        if heavy:
            panel(iron,(0,-.136,-.238),(.183,.138,.187),(-.23,0,0))
            panel(amber,(0,-.213,-.238),(.146,.016,.045))
        joint(root,'leg'+tag,(s*.144,0,.51))

    # From pelvis to nape. Each side of the chest has its own rib fan.
    sinew(hide,[(0,0,-.091),(0,.03,.07),(0,.09,.21),(0,.045,.36),(0,-.06,.53)],
          [.143,.181,.215,.306,.113],14,.081,.79)
    for i in range(5):
        h=.058+i*.092
        crest(pigment,(0,.148,h),.172+.031*i,.126,.118)
        tooth((0,.166,h),(0,.328,h+.033),(0,.36+.025*i,h+.201),.055, bone if i%2 else ink)
    for s in sides:
        for i in range(4):
            h=.122+i*.068
            sinew(bone if i%2 else olive,[(s*.15,.148,h),(s*(.204+.027*i),.014,h+.034),
                   (s*(.168+.026*i),-.13,h),(s*.036,-.207,h-.064)],[.035,.056,.046,.017],7)
        muscle(blood,(s*.071,-.119,-.048),(s*.107,-.216,.314),.042)
        if venom:
            crest(poison,(s*.198,.089,.415),.216,.24,.271)
            for i in range(5):
                a=tau*i/5
                crest(olive,(s*.306+.045*cos(a),.088+.133*sin(a),.604),.044,.056,.043)
        if heavy:
            panel(iron,(s*.149,-.147,.301),(.358,.22,.346),(0,s*.14,s*.117))
            for i in range(3):
                panel(eye,(s*.144,-.264,.268+i*.061),(.156,.021,.022))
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
    crest(pigment,(0,.021,.128),.219,.289,.161)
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
            tooth((s*.04*(i+1),-.236,.019),(s*.04*(i+1),-.283,-.039),
                  (s*.035*(i+1),-.299,-.086),.021)
    if heavy:
        panel(iron,(0,-.035,.189),(.408,.406,.122),(.34,0,0))
        panel(amber,(0,-.074,.243),(.111,.337,.036),(.34,0,0))
    head=joint(torso,'head',(0,-.135,.49))
    if venom:
        crest(poison,(0,0,0),.19,.189,.169)
        for s in sides:
            sinew(olive,[(s*.155,.073,.102),(s*.16,-.058,0),(s*.04,-.092,-.153)],[.032,.023,.014])
        joint(head,'sac',(0,-.138,-.18))

    for s,tag in [(-1,'L'),(1,'R')]:
        muscle(hide,(0,0,0),(s*.114,.061,-.271),.112)
        muscle(blood,(s*.114,.061,-.271),(s*.096,-.205,-.489),.098)
        for i in range(3):
            crest(pigment,(s*.098,.034-.072*i,-.268-.068*i),.115,.096,.125)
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
            panel(iron,(0,0,.019),(.411,.401,.249),cut=.56)
            panel(amber,(0,-.04,.115),(.423,.069,.096))
            panel(iron,(s*.105,-.206,-.45),(.32,.276,.343))
            for i in range(-1,2):
                panel(ink,(s*.264,-.206+i*.053,-.456),(.04,.023,.21))
        crest(ink,(s*.093,-.206,-.506),.128,.162,.11)
        for i in [-1,0,1]:
            x=i*.076+s*.102
            tooth((x,-.252,-.531),(x+i*.031,-.39,-.616),(x,-(.66 if charged else .513),-.506),.045,
                  steel if charged else bone)
        if charged:
            crest(eye,(s*.089,-.351,-.516),.052,.049,.045)
        joint(torso,'arm'+tag,(s*.327,-.006,.364))
    if charged:
        for s in sides:
            sinew(ink,[(.125*s,0,0),(.235*s,.086,.224),(.254*s,.082,.438)],[.067,.056,.041])
            for i in range(6):
                collar(eye if i in (0,5) else copper,.25*s,.086,.261+i*.054,.084,.032)
            tooth((s*.25,.086,.514),(s*.25,.086,.58),(s*.19,.086,.71),.038,steel)
        joint(torso,'extra',(0,.154,.426))


def quadruped(machine):
    root=node('ram' if machine else 'crawler')
    if machine:
        panel(ink,(0,0,.063),(.78,1.1,.476),cut=.71)
        panel(eye,(0,-.558,.074),(.547,.116,.103))
        for s in sides:
            panel(iron,(s*.314,-.436,.032),(.378,.306,.71),(.432,s*.18,s*.12))
            panel(amber,(s*.38,-.541,.146),(.209,.171,.39),(.432,s*.18,s*.12))
            tooth((s*.334,-.445,0),(s*.426,-.673,-.109),(s*.326,-.831,-.076),.117,steel)
            for i in range(4):
                pipe(alum,(s*.412,i*.155-.196,.103),(s*.412,i*.155-.196,.317),.044,n=8)
        torso=joint(root,'torso',(0,0,.42))
        for s in sides:
            panel(amber,(s*.162,0,.189),(.282,.627,.189))
            for i in range(6):
                panel(ink,(s*.162,i*.082-.197,.29),(.216,.048,.048),(.22,0,0))
            hose(copper,[(s*.197,.289,.18),(s*.212,.356,.137),(s*.279,.32,-.05)],.034)
        joint(torso,'extra',(0,.3,.11))
    else:
        crest(hide,(0,0,0),.373,.585,.292)
        for i in range(5):
            y=(i-2)*.191
            crest(olive if i%2 else bark,(0,y,.094),.41-abs(i-2)*.076,.206,.214)
            tooth((0,y,.179),(0,y+.104,.368),(0,y+.291,.416),.072)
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
            crest(amber if machine else bark,(x,y,.126),.124,.136,.109)
            if machine:
                pipe(ink,(x,y,.116),(x*1.27,y*1.48,z),.086,.072)
                panel(iron,(x*1.237,y*1.49,z),(.181,.291,.16))
                pipe(steel,(x+s*.096,y,.116),(x*1.28+s*.069,y*1.48,z),.029,n=8)
            else:
                tooth((x,y,.112),(x*1.37,y*1.38,.006),(x*1.29,y*1.55,z),.099)
            joint(root,'leg'+tag+('2' if k>0 else ''),(s*(.342 if machine else .21),k*.296,.42 if machine else .256))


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
        tooth((x*.208,-.381,.182+z*.237),(x*.162,-.483,.219+z*.194),
              (x*.079,-.537,.252+z*.131),.043,chitin)
    pipe(eye,(0,-.421,.214),(0,-.466,.232),.131,.108,n=24)
    joint(stalk,'head',(0,0,.612))

def bombardier():
    # A rooted colony with a luminous brood sac and an asymmetric crown of
    # recurved ribs. Its silhouette stays distinct from a forward-facing polyp.
    root=node('bombardier')
    for i in range(9):
        a=tau*i/9
        x,y=cos(a),sin(a)
        t=.82+.17*cos(a*3)
        sinew(hide,[(0,0,.38),(.31*x,.31*y,.34),(.56*x-.09*y,.56*y+.09*x,.137),
              (t*x,t*y,.064),((t+.1)*x+.12*y,(t+.1)*y-.12*x,.014)],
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
        sinew(amber if i%2 else bark,[(.19*x,.19*y,-.115),(.432*x,.432*y,.02),
              (.54*x,.54*y,h*.51),b, (.69*x+.11*y,.69*y-.11*x,h+.283)],
              [.096,.177,.129,.072,.002],9,.19,.79)
        sinew(bone,[(.523*x,.523*y,.106),(.644*x,.644*y,h*.54),b],[.038,.052,.007])
        tooth((.45*x,.45*y,.04),(.639*x,.639*y,.14),(.825*x,.825*y,.34),.097,chitin)
    crest(blood,(0,0,.156),.476,.44,.431)
    for i in range(9):
        a=tau*i/9
        x,y=cos(a),sin(a)
        muscle(eye,(.376*x,.376*y,.135),(.223*x,.223*y,.536),.061)
        tooth((.337*x,.337*y,.316),(.37*x,.37*y,.56),(.24*x,.24*y,.795+.115*x),.102)
    crest(eye,(0,0,.523),.268,.252,.151)
    joint(stalk,'head',(0,0,.456))

def foreman():
    root=node('foreman')
    panel(ink,(0,0,.549),(2.17,2.38,.68),cut=.48)
    collar(iron,0,0,.624,1.15,.42)
    for s in sides:
        x=1.135*s
        # Articulated track shoes wrapped around five bogies.
        for i in range(-2,3):
            y=i*.472
            pipe(ink,(x-.3,y,.492),(x+.3,y,.492),.394,n=20)
            pipe(iron,(x+s*.284,y,.492),(x+s*.361,y,.492),.278,n=14)
            pipe(amber,(x+s*.341,y,.492),(x+s*.388,y,.492),.152,n=8)
        for k in sides:
            for i in range(-4,5):
                panel(iron,(x,i*.212,.491+k*.404),(.666,.194,.132),(0,0,s*.081))
            for i in range(7):
                a=i*pi/7+.22
                panel(iron,(x,k*(.938+.39*sin(a)),.493+.404*cos(a)),(.664,.18,.139),(-k*a,0,0))
    joint(root,'chassis')
    panel(ochre,(0,.15,.922),(1.996,1.841,1.517),cut=.42)
    panel(ink,(0,-.653,1.23),(1.831,.664,1.21),(.18,0,0))
    panel(eye,(0,-.946,1.24),(1.52,.213,.635),(.18,0,0))
    for i in range(-3,4):
        panel(iron,(i*.207,-1.038,1.238),(.072,.139,.862),(.18,0,0))
    panel(iron,(0,.087,1.791),(2.133,2.212,.357),cut=.48)
    for i in range(-4,5):
        panel(amber if abs(i)>3 else ink,(i*.198,-.195,1.966),(.135,1.337,.086),(.035,0,0))
    for s in sides:
        for i in range(4):
            panel(steel,(s*.936,-.446+i*.288,1.52),(.132,.12,.697),(.144,0,0))
        collar(ink,s*.708,.676,1.7,.224,.786)
        for i in range(4):
            collar(eye if i==3 else copper,s*.708,.676,2.071+i*.118,.25,.079)
        for i in range(3):
            pipe(eye if i==1 else amber,(s*.723,-.921,1.66),(s*.723,-1.146,1.66),.081-i*.021,n=12)
        hose(copper,[(s*.74,.341,1.847),(s*1.058,.44,1.689),(s*1.27,.41,1.28),(s*1.428,.181,1)],.056)
        # Counter-rotating hoist races, brake housings and scarred side guards.
        panel(iron,(s*1.072,.043,.694),(.304,1.869,.671),(.13,s*.17,0),cut=.65)
        panel(copper,(s*.879,-.903,.776),(.245,.166,.732),(.21,-s*.13,0))
        for i in range(5):
            y=-.556+i*.287
            pipe(alum,(s*.934,y,1.932),(s*.934,y,1.991),.049,n=6)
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
        panel(amber,(0,-.881,.033),(.659,1.717,.652),cut=.55)
        for i in range(6):
            panel(ink,(0,-.511-i*.17,.357),(.534,.097,.083),(0,0,.26*s))
        for t in sides:
            pipe(iron,(t*.264,-.167,.229),(t*.264,-1.688,.229),.085)
            pipe(steel,(t*.264,-.868,.229),(t*.264,-1.683,.229),.097)
        panel(iron,(0,-1.728,-.016),(.856,.726,.97),cut=.42)
        for i in range(4):
            panel(amber,(0,-2.083,.211-i*.105),(.511,.069,.061))
        for t in sides:
            for i in range(3):
                x=t*.321
                pipe(steel,(x,-1.7+i*.155,.384),(x,-1.7+i*.155,.486),.046,n=6)
            hose(copper,[(t*.187,-1.58,.432),(t*.218,-1.39,.571),
                  (t*.175,-.79,.587),(t*.116,-.42,.416)],.052)
            x=t*.248
            sinew(ink,[(x,-1.668,-.114),(x,-1.791,-.54),(x,-1.975,-.696)],[.236,.221,.192],8,.1,.79)
            tooth((x,-1.898,-.623),(x,-2.22,-.71),(x*.54,-2.459,-.458),.167,steel)
            pipe(copper,(x-.131,-1.77,-.519),(x+.143,-1.77,-.519),.134)
        joint(tower,'arm'+tag,(s*1.41,.138,.898))


def crew():
    # Crumpled work suits with a sealed visor, service pack and knee pads.
    for variant in range(3):
        cloth=[iron,ochre,olive][variant]
        root=node('crew'+str(variant))
        muscle(cloth,(-.232,0,.11),(.276,-.039,.137),.203,.8)
        for i in range(4):
            pipe(ink,(-.183+i*.066,-.15,.193),(-.183+i*.066,.151,.193),.026,n=7)
        for s in sides:
            panel(iron,(-.139,s*.139,.145),(.193,.086,.173),(0,.121,s*.21))
            panel(copper,(-.117,s*.185,.159),(.061,.039,.127),(0,.121,s*.21))
        panel(ink,(.045,0,.202),(.205,.27,.112))
        for i in range(3):
            panel(alum,(.045+i*.039,0,.262),(.021,.196,.016))
        pipe(iron,(.204,0,.128),(.334,0,.128),.162,n=16)
        crest(shell,(.413,-.019,.151),.155,.146,.143)
        crest(glass,(.46,-.056,.18),.133,.138,.092)
        for s in sides:
            elbow=(.106+.153*variant,s*.388,.075)
            wrist=((-.16,.493,-.044)[variant] if s<0 else .03+variant*.136,s*(.37 if variant==0 else .572),.059)
            muscle(cloth,(.199,s*.109,.151),elbow,.092)
            muscle(cloth,elbow,wrist,.067)
            crest(ink,wrist,.073,.069,.056)
            knee=(-.488,s*.119+.105*variant,.093)
            ankle=(-.827,s*(.218 if variant!=1 else .141)+variant*.109,.075)
            muscle(cloth,(-.171,s*.079,.091),knee,.111)
            muscle(cloth,knee,ankle,.084)
            crest(ink,knee,.113,.079,.095)
            crest(iron,elbow,.116,.103,.071)
            band=Vector(knee).lerp(Vector(ankle),.6)
            pipe(iron,band,band+Vector((-.046,0,0)),.091,n=9)
            crest(iron,(knee[0],knee[1],knee[2]+.057),.094,.073,.064)
            panel(ink,ankle,(.164,.109,.137),(0,.22,s*.224))
        joint(root,'body')


for archetype in ['husk','bulwark','wretch','spitter']:
    humanoid(archetype)
quadruped(False)
quadruped(True)
polyp()
bombardier()
foreman()
crew()
save('grafted',True)
