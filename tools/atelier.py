from math import cos, sin, pi, tau
from pathlib import Path
from random import Random

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

rng = Random(921)
bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(__file__).resolve().parents[1] / 'resources' / 'masters' / 'models'
out.mkdir(parents=True, exist_ok=True)
materials = []


def surface(name, rgb, rough=.48, metal=.62, brightness=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    node = m.node_tree.nodes.get('Principled BSDF')
    color = [((rgb >> bit & 255) / 255) ** 2.2 for bit in (16, 8, 0)] + [1]
    node.inputs['Base Color'].default_value = color
    node.inputs['Metallic'].default_value = metal
    node.inputs['Roughness'].default_value = rough
    if brightness:
        node.inputs['Emission Color'].default_value = color
        node.inputs['Emission Strength'].default_value = brightness
    materials.append(m)
    return len(materials) - 1


ink = surface('Graphite', 0x23252C)
iron = surface('Iron', 0x53616D)
alum = surface('Aluminium', 0xADB5B1, .32, .8)
shell = surface('Porcelain', 0xC8BC9D, .48, .38)
ochre = surface('Safety enamel', 0xD85E1A, .49, .41)
heat = surface('Hot metal', 0xFF530B, .37, .16, 3.8)
glass = surface('Glass', 0x28414B, .17, .75)
leaf = surface('Frond', 0x508946, .64, .03)
lime = surface('Bud', 0xABE05F, .46, .06)
wine = surface('Flower', 0xAF3843, .46, .04)
mesh = bmesh.new()


def finish(name, bevel=.009):
    global mesh
    data = bpy.data.meshes.new(name)
    for material in materials:
        data.materials.append(material)
    mesh.normal_update()
    mesh.to_mesh(data)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if bevel == 0:
        mesh.free()
        mesh = bmesh.new()
        return obj
    edges = obj.modifiers.new('Machined edges', 'BEVEL')
    edges.width = bevel
    edges.segments = 1
    edges.angle_limit = .62
    normal = obj.modifiers.new('Plate normals', 'WEIGHTED_NORMAL')
    normal.keep_sharp = True
    mesh.free()
    mesh = bmesh.new()
    return obj


def paint(verts, mat):
    for v in verts:
        for f in v.link_faces:
            f.material_index = mat


def block(mat, pos, size, angles=(0, 0, 0)):
    transform = Matrix.Translation(pos) @ Euler(angles).to_matrix().to_4x4()
    transform @= Matrix.Diagonal((*size, 1))
    paint(bmesh.ops.create_cube(mesh, size=1, matrix=transform)['verts'], mat)


def pipe(mat, a, b, r, end=None, n=12):
    delta = Vector(b) - Vector(a)
    rotation = delta.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    t = Matrix.Translation(Vector(a) + delta*.5) @ rotation
    paint(bmesh.ops.create_cone(mesh, cap_ends=True, segments=n, radius1=r,
          radius2=r if end is None else end, depth=delta.length, matrix=t)['verts'], mat)


def hose(mat, coords, r):
    # Round elbows with one shared ring at each bend.
    rows = []
    for i, point in enumerate(coords):
        d = Vector(coords[min(len(coords)-1, i+1)]) - Vector(coords[max(0, i-1)])
        q = d.to_track_quat('Z', 'Y')
        rows.append([mesh.verts.new(Vector(point) + q @ Vector((r*cos(t*tau/7), r*sin(t*tau/7), 0))) for t in range(7)])
    for a, b in zip(rows, rows[1:]):
        for j in range(7):
            mesh.faces.new((a[j-1], a[j], b[j], b[j-1])).material_index = mat



# Section outlines are in Blender coordinates. Sweep the rings with a
# parallel-transport frame, so tendons and cabling don't twist at elbows.
def loft(mat, rows, smooth=False, sealed=True):
    rings = [[mesh.verts.new(p) for p in row] for row in rows]
    if sealed:
        mesh.faces.new(list(reversed(rings[0]))).material_index = mat
        mesh.faces.new(rings[-1]).material_index = mat
    for a, b in zip(rings, rings[1:]):
        for i in range(len(a)):
            f = mesh.faces.new((a[i-1], a[i], b[i], b[i-1]))
            f.material_index = mat
            f.smooth = smooth


def sinew(mat, path, radii, n=8, ridge=0, flat=1, smooth=True):
    rows = []
    x = None
    curve = [Vector(p) for p in path]
    for i, p in enumerate(curve):
        tangent = (curve[min(i+1, len(path)-1)] - curve[max(i-1, 0)]).normalized()
        if x is None:
            x = tangent.orthogonal()
        y = tangent.cross(x).normalized()
        x = y.cross(tangent)
        r = radii[i]
        rows.append([p + (x*cos(a) + y*sin(a)*flat)*r*(1+ridge*cos(3*a)) for a in (tau*j/n for j in range(n))])
    loft(mat, rows, smooth)


def panel(mat, pos, size, angles=(0, 0, 0), cut=.28):
    transform = Matrix.Translation(pos) @ Euler(angles).to_matrix().to_4x4()
    x, y, z = [v*.5 for v in size]
    a = min(x,y)*cut
    corners = [(-x+a,-y),(x-a,-y),(x,-y+a),(x,y-a),(x-a,y),(-x+a,y),(-x,y-a),(-x,-y+a)]
    loft(mat, [[transform @ Vector((u*r,v*r,z*h)) for u,v in corners]
               for h,r in [(-1,.89),(-.78,1),(.64,1),(1,.81)]])


def pressed(mat, pos, size, angles=(0, 0, 0), cut=.28):
    """Folded badge or strap. Chamfer the outline without extra edge loops."""
    transform = Matrix.Translation(Vector(pos)) @ Euler(angles).to_matrix().to_4x4()
    x, y, z = [v*.5 for v in size]
    a = min(x,y)*cut
    corners = [(-x+a,-y),(x-a,-y),(x,-y+a),(x,y-a),(x-a,y),(-x+a,y),(-x,y-a),(-x,-y+a)]
    loft(mat, [[transform @ Vector((u*r,v*r,z*h)) for u,v in corners]
               for h,r in [(-1,1),(1,.92)]])


def save(name, colors=False):
    bpy.ops.export_scene.gltf(filepath=str(out / (name + '.glb')), export_format='GLB', export_apply=True,
                              export_animations=False, export_vertex_color='ACTIVE' if colors else 'NONE', export_texcoords=name=='marine', export_yup=True)
