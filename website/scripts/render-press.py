"""Render the moving parts and housing of the homepage press.
Run from the repo root with Blender 5.2 in background mode:
blender -b --factory-startup --python website/scripts/render-press.py
Only the transparent WebP layers are used by the browser.
"""
import math
import os
from pathlib import Path
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = int(os.getenv("SAMPLES", "28"))
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.render.film_transparent = True
scene.render.resolution_x = 1440
scene.render.resolution_y = 1200
scene.render.resolution_percentage = int(os.getenv("SIZE", "100"))
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.quality = 94
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world = bpy.data.worlds.new("Studio")
scene.world.color = (.19, .23, .24)
piece = "press-base"


def material(name, color, metal=0, rough=.35, glow=0, grain=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tree = m.node_tree
    bs = tree.nodes.get("Principled BSDF")
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Metallic'].default_value = metal
    bs.inputs['Roughness'].default_value = rough
    if name in ("Ink", "Check", "Lost"):
        bs.inputs["Specular IOR Level"].default_value = .06
    if glow:
        bs.inputs['Emission Color'].default_value = (*color, 1)
        bs.inputs['Emission Strength'].default_value = glow
    if grain:
        tex = tree.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = 410
        tex.inputs["Detail"].default_value = 2
        bump = tree.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = grain
        bump.inputs["Distance"].default_value = .009
        tree.links.new(tex.outputs["Fac"], bump.inputs["Height"])
        tree.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    return m


graphite = material("Anodized", (.054, .068, .08), .78, .29, grain=.12)
black = material("Rubber", (.008, .012, .015), .18, .37)
silver = material("Polished steel", (.43, .49, .52), .95, .19)
steel = material("Graphite steel", (.12, .15, .16), .91, .23)
white = material("Paper", (.98, .946, .836), 0, .74, grain=.12)
ink = material("Ink", (.001, .009, .006), .01, .7)
green = material("Check", (.004, .22, .095), 0, .65)
plastic = material("Mint", (.012, .70, .355), .15, .31, grain=.23)
edge = material("Translucent trim", (.008, .44, .22), .45, .2, .65)
led = material("Indicator", (.018, 1, .49), .05, .2, 4)
red = material("Lost", (.8, .075, .016), 0, .65)
grey = material("Imprint", (.62, .68, .69), .21, .5)


def finish(o, mat, radius=0):
    o['piece'] = piece
    o.data.materials.append(mat)
    if radius:
        bevel = o.modifiers.new("Edge", 'BEVEL')
        bevel.width = radius
        bevel.segments = 6
        bevel.harden_normals = True
        o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return o


def box(x, y, z, w, d, h, mat, radius=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    obj = bpy.context.object
    obj.dimensions = (w, d, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(obj, mat, radius)


def cylinder(x, y, z, r, h, mat, axis='Z'):
    rot = {'Z':(0,0,0), 'X':(0,math.pi/2,0), 'Y':(math.pi/2,0,0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=h,
                                      location=(x, y, z), rotation=rot)
    return finish(bpy.context.object, mat, min(h / 5, r / 6, .024))


def mesh(name, verts, faces, mat, radius=0):
    m = bpy.data.meshes.new(name)
    m.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, m)
    scene.collection.objects.link(obj)
    return finish(obj, mat, radius)


def line(name, points, r, mat):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = r
    curve.bevel_resolution = 4
    spline = curve.splines.new('POLY')
    spline.points.add(len(points)-1)
    for p, coord in zip(spline.points, points):
        p.co = (*coord, 1)
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    return finish(obj, mat)


def lettering(text, pos, size, mat, rot=(0,0,0)):
    bpy.ops.object.text_add(location=pos, rotation=rot)
    obj = bpy.context.object
    data = obj.data
    data.body = text
    data.size = size
    data.align_x = "CENTER"
    data.align_y = "CENTER"
    data.extrude = .003
    data.offset = .004
    return finish(obj, mat)


# Heavy die-cast chassis, black rubber isolation pads and chromed slot.
for x in (-1.71, 1.71):
    for y in (-1.38, 1.38):
        cylinder(x, y, .085, .29, .17, black)
box(0, 0, .225, 4.46, 3.63, .28, black, .125)
box(0, 0, .395, 4.52, 3.69, .14, steel, .065)
box(0, 0, .45, 4.46, 3.63, .059, edge, .026)
box(0, 0, .86, 4.55, 3.74, .82, graphite, .155)
box(0, 0, 1.265, 4.43, 3.62, .085, black, .035)
box(0, 0, 1.36, 4.5, 3.69, .15, steel, .07)
box(0, 0, 1.45, 4.37, 3.56, .12, graphite, .05)
box(0, 0, 1.51, 3.88, 3.18, .07, black, .034)
box(0, -1.874, .88, 3.58, .086, .5, steel, .04)
box(0, -1.926, .878, 3.46, .06, .386, black, .029)
cylinder(0, -1.975, 1.005, .092, 3.18, silver, 'X')
cylinder(0, -1.962, .743, .075, 3.18, steel, 'X')
for side in [-1, 1]:
    box(side*1.65, -1.958, .877, .14, .21, .416, graphite, .05)
    cylinder(side*1.65, -2.065, .88, .048, .018, silver, 'Y')
    cylinder(side*1.959, -1.883, .86, .086, .045, black, 'Y')
    cylinder(side*1.959, -1.908, .86, .053, .012, silver, 'Y')
    box(side*1.959, -1.917, .86, .08, .01, .018, black).rotation_euler.y = .6
    for sign in [-1, 1]:
        x, y = 2.025*side, 1.614*sign
        cylinder(x,y,1.51,.092,.025, black)
        cylinder(x,y,1.527,.072,.018,silver)
        box(x,y,1.537,.092,.016,.005, black).rotation_euler.z = -.48
for i in range(12):
    box(2.274, .182+i*.119, .865, .029, .058, .445, black, .014).rotation_euler.x = -.20
box(2.281,-1.35,.86,.036,.34,.094,black,.017)
box(2.303,-1.35,.86,.025,.268,.044,led,.01)
lettering("daedlo.", (2.281,-.537,.884), .25, grey, (math.pi/2,0,math.pi/2))

# Isolated switch and spring guides.
box(0, 0, 1.79, 2.27, 1.75, .52, steel, .1)
box(0, 0, 2, 2.06, 1.62, .36, edge, .06)
for x in (-1.46, 1.46):
    for y in (-1.13, 1.13):
        cylinder(x, y, 1.61, .26, .135, graphite)
        cylinder(x, y, 1.82, .108, .555, silver)
        spring = []
        for i in range(241):
            a = i * math.pi / 30
            spring.append((x+.167*math.cos(a), y+.167*math.sin(a), 1.666+i*.00221))
        line("Spring", spring, .035, silver)

piece = 'press-key'
# Rounded trapezoid, with a continuous wraparound lip.
def keycap(rows, mat, radius):
    verts, faces = [], []
    for z, w, d, rad in rows:
        for j, (sx, sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for i in range(17):
                a = (j+i/16)*math.pi/2
                verts.append(((w/2-rad)*sx + rad*math.cos(a),
                              (d/2-rad)*sy + rad*math.sin(a),z))
    n = 68
    for i in range(len(rows)-1):
        for j in range(n):
            k = (j+1)%n
            faces.append((i*n+j, i*n+k, (i+1)*n+k, (i+1)*n+j))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))])
    mesh("Key", verts, faces, mat, radius)


keycap([(2.06,3.98,3.29,.29),(2.18,3.98,3.29,.29)], graphite, .044)
keycap([(2.165,3.96,3.27,.28),(2.236,3.96,3.27,.28)], edge, .024)
keycap([(2.215,4.016,3.31,.31),(2.34,4.016,3.31,.31),(3.14,3.52,2.77,.4)],
       plastic, .115)
label = lettering("Save", (-.385, .01, 3.145), .897, ink)
label.data.offset = .016
# Return glyph.
arrow = [(.677, .0),(.986,.264),(.986,.066),(1.287,.066),
         (1.287,.389),(1.415,.389),(1.415,-.071),(.986,-.071),(.986,-.264)]
mesh("Return", [(x-.05,y-.06,3.151) for x,y in reversed(arrow)],
     [tuple(range(len(arrow)))],ink)

piece = 'press-paper'
# One continuous paper surface. Graphics follow the same roll profile as the sheet.
def paper_point(x, t, depth=0):
    z = .876 - .822*(1-math.cos(min(1,t/1.76)*math.pi))/2
    z += .131*max(0,t-2.1)**2
    return (x,-1.91-t,z+depth)


def patch(x,w,t,length,mat,depth=.009,tear=False):
    cols = 74 if tear else 1
    rows = max(1,math.ceil(length*44))
    verts = []
    for i in range(rows+1):
        for j in range(cols+1):
            shift = .052 if tear and i==rows and j%2 else 0
            verts.append(paper_point(x+w*(j/cols-.5),t+i*length/rows+shift,depth))
    faces = []
    for i in range(rows):
        for j in range(cols):
            k = i*(cols+1)+j
            faces.append((k,k+cols+1,k+cols+2,k+1))
    return mesh("Paper",verts,faces,mat)


sheet = patch(0,2.81,0,3.12,white,0,True)
sheet.modifiers.new("Stock","SOLIDIFY").thickness = .012
for i in range(3):
    if i == 2:
        piece = 'match'
    t = .64 + i*.462
    line("Tick",[paper_point(x,t+dy,.019) for x,dy in
                 [(-1.105,0),(-1.012,.094),(-.831,-.118)]],.039,green)
    piece = 'press-paper'
    patch(-.23,.936,t-.041,.081,ink)
    patch(.796,.53,t-.036,.072,ink)
piece = 'mismatch'
for side in [-1, 1]:
    line("Cross", [paper_point(-.974+dx, t+dx*side,.019) for dx in [-.102,.102]], .041, red)
piece = 'press-paper'
for j in range(20):
    patch(-1.102+j*.115,.062,2.005,.014,ink)
for i in range(38):
    patch(-1.045+i*.0565,.015+((i*17)%7)*.004,2.267,.482,ink)


def aim(obj, point):
    obj.rotation_euler = (Vector(point)-obj.location).to_track_quat('-Z','Y').to_euler()


def softbox(pos, power, color, size, height):
    bpy.ops.object.light_add(type="AREA",location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.color = color
    lamp.data.shape = 'RECTANGLE'
    lamp.data.size = size
    lamp.data.size_y = height
    aim(lamp, (0,0,1.34))


softbox((-3,-3,8),640,(1,.965,.9),5,4)
softbox((5,3,5),980,(.24,1,.75),4,.72)
softbox((-4,4,4),795,(.55,.86,1),4,.6)
softbox((5,-4,2.8),125,(.68,.77,1),3,.8)
softbox((0,-.52,1.9),32,(.05,1,.58),2.65,1.25)
bpy.ops.object.camera_add(location=(6,-12.5,9.5))
cam = bpy.context.object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 8.08
aim(cam, (0,-1.12,1.31))
scene.camera = cam

for name in os.getenv("LAYERS","press-base press-key press-paper press-lost").split():
    for obj in scene.objects:
        if 'piece' in obj:
            part = obj['piece']
            lost = name == "press-lost"
            allowed = {name}
            if name == "press-paper" or lost:
                allowed.update(["press-paper", "mismatch" if lost else "match"])
            obj.hide_render = part == ("match" if lost else "mismatch")
            obj.visible_camera = part in allowed or name == "proof"
    scene.render.filepath = str(Path(os.getenv("DEST","website/public")).resolve() / (name+".webp"))
    bpy.ops.render.render(write_still=True)
