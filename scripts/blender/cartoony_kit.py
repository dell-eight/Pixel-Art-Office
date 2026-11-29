"""
Pocket Engineer — Stylized 3D Cutaway "Lego Kit" for Blender 5.x (EEVEE 30fps)
Bright daylight cyclorama studio, warm countertop plinth, and rich multi-part
beveled mechanical modules with exact port-to-port cutaway pipes and 3D motion.
"""

import bpy
import math
import os
from mathutils import Vector

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    col = bpy.data.collections.new("PocketEngineerScene")
    bpy.context.scene.collection.children.link(col)
    return col

def _set_interp(action, interpolation='BEZIER'):
    if not action:
        return
    if hasattr(action, 'fcurves'):
        for fc in action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = interpolation
    elif hasattr(action, 'layers'):
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for fc in bag.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = interpolation

def _smooth_mesh(obj):
    if obj and obj.type == 'MESH' and obj.data:
        for p in obj.data.polygons:
            p.use_smooth = True

def _hex_to_rgba(hex_str, alpha=1.0):
    s = hex_str.lstrip('#')
    if len(s) == 6:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
        return (r, g, b, alpha)
    return (0.8, 0.8, 0.8, alpha)

def make_mat(name, hex_color="#E2E6EC", roughness=0.48, metallic=0.0, emission_hex=None, emission_strength=0.0, alpha=1.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    bsdf = None
    for n in tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            bsdf = n
            break
    if not bsdf:
        bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')

    rgba = _hex_to_rgba(hex_color, 1.0)
    for inp in bsdf.inputs:
        if inp.name == 'Base Color':
            inp.default_value = rgba
        elif inp.name == 'Roughness':
            inp.default_value = roughness
        elif inp.name == 'Metallic':
            inp.default_value = metallic
        elif inp.name == 'Alpha':
            inp.default_value = alpha
        elif inp.name in ('Specular IOR Level', 'Specular'):
            inp.default_value = 0.45
        elif inp.name in ('Emission Color', 'Emission') and emission_hex:
            inp.default_value = _hex_to_rgba(emission_hex, 1.0)
        elif inp.name == 'Emission Strength':
            inp.default_value = emission_strength

    if alpha < 1.0 and hasattr(mat, 'blend_method'):
        try:
            mat.blend_method = 'BLEND'
        except Exception:
            pass
    return mat

def setup_studio_world_and_lights(total_frames=900, samples=8, res_x=1080, res_y=1920, bg_hex="#EAF2FA"):
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = total_frames
    scene.render.fps = 30
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100

    if hasattr(scene, 'eevee') and hasattr(scene.eevee, 'taa_render_samples'):
        scene.eevee.taa_render_samples = samples

    # Bright cheerful color management (AgX -> Filmic -> Standard)
    for vt, look in [('AgX', 'AgX - Medium High Contrast'), ('Filmic', 'Medium High Contrast'), ('Standard', 'None')]:
        try:
            scene.view_settings.view_transform = vt
            if look != 'None':
                scene.view_settings.look = look
            scene.view_settings.exposure = 0.0
            break
        except Exception:
            continue

    # Soft daylight world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = _hex_to_rgba(bg_hex, 1.0)
        bg.inputs[1].default_value = 0.75

    # Seamless cyclorama backdrop plane behind machine
    bpy.ops.mesh.primitive_plane_add(size=28.0, location=(0.0, 5.5, 4.0), rotation=(math.radians(90), 0, 0))
    cyc = bpy.context.active_object
    cyc.name = "StudioCyclorama"
    cyc.data.materials.append(make_mat("CycloramaMat", "#F0F5FA", roughness=0.95))

    # 3-point daylight studio rig: warm Sun key + cool sky Fill + crisp Rim
    sun_data = bpy.data.lights.new(name="SunKey", type='SUN')
    sun_data.energy = 2.6
    sun_data.angle = math.radians(14.0)
    sun_data.color = (1.0, 0.97, 0.92)
    sun_obj = bpy.data.objects.new(name="SunKey", object_data=sun_data)
    bpy.context.collection.objects.link(sun_obj)
    sun_obj.location = (-4.0, -6.0, 9.0)
    sun_obj.rotation_euler = (math.radians(48), math.radians(12), math.radians(-28))

    def _add_area(name, loc, rot_deg, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type='AREA')
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        return lobj

    _add_area("SkyFillLight", (5.5, -6.0, 4.5), (65, 0, 42), energy=150.0, size=7.0, color=(0.86, 0.93, 1.0))
    _add_area("RimLight", (0.0, 4.8, 6.8), (-55, 0, 0), energy=130.0, size=5.0, color=(1.0, 1.0, 1.0))

def _animate_scale_in(obj, start_frame, dur_frames=10, target_scale=(1.0, 1.0, 1.0)):
    if not obj:
        return
    if start_frame <= 1:
        obj.scale = target_scale
        return
    obj.scale = (0.001, 0.001, 0.001)
    obj.keyframe_insert("scale", frame=1)
    obj.keyframe_insert("scale", frame=max(1, start_frame - 1))
    obj.scale = (target_scale[0] * 1.05, target_scale[1] * 1.05, target_scale[2] * 1.05)
    obj.keyframe_insert("scale", frame=start_frame + int(dur_frames * 0.7))
    obj.scale = target_scale
    obj.keyframe_insert("scale", frame=start_frame + dur_frames)
    if obj.animation_data and obj.animation_data.action:
        _set_interp(obj.animation_data.action, 'BEZIER')

def _make_part_box(name, loc, dim, mat, bevel=0.02, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dim
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        b = obj.modifiers.new("Bevel", 'BEVEL')
        b.width = bevel
        b.segments = 3
    _smooth_mesh(obj)
    obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj

def _make_part_cyl(name, loc, radius, depth, mat, rot_deg=(0, 0, 0), bevel=0.015, parent=None, verts=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=tuple(math.radians(a) for a in rot_deg))
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0:
        b = obj.modifiers.new("Bevel", 'BEVEL')
        b.width = bevel
        b.segments = 2
    _smooth_mesh(obj)
    obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj

def add_plinth(name="Countertop", center=(0.0, 0.0, -0.75), size=(18.0, 8.0, 1.5), color_hex="#D8C0A0"):
    mat = make_mat(f"{name}_Mat", color_hex, roughness=0.76)
    return _make_part_box(name, center, size, mat, bevel=0.06)

def styled_cutaway_housing(
    name="MachineHousing",
    center=(0.0, 0.25, 2.0),
    size=(3.8, 1.5, 4.0),
    wall_thickness=0.14,
    shell_hex="#C83E3B",
    rim_hex="#E2E6EC",
    interior_hex="#232B36",
    start_frame=1,
):
    """Colorful rounded/beveled machine housing with #E2E6EC cutaway rim, #232B36 chamber, buttons, gauge & drip tray."""
    w, d, h = size
    cx, cy, cz = center
    shell_mat = make_mat(f"{name}_ShellMat", shell_hex, roughness=0.38, metallic=0.12)
    rim_mat = make_mat("CutawayRim_E2E6EC", rim_hex, roughness=0.40)
    interior_mat = make_mat("InteriorChamber_232B36", interior_hex, roughness=0.78)
    steel_mat = make_mat("BrushedSteel_Mat", "#94A3B8", roughness=0.28, metallic=0.78)
    dark_mat = make_mat("DarkTrim_Mat", "#1E293B", roughness=0.5)

    # Outer shell with Boolean front bay
    shell = _make_part_box(name, center, size, shell_mat, bevel=0.06)
    cutter = _make_part_box(
        f"{name}_Cutter",
        (cx, cy - wall_thickness * 0.55, cz),
        (w - wall_thickness * 2.0, d - wall_thickness, h - wall_thickness * 2.0),
        rim_mat,
        bevel=0.0,
    )
    cutter.display_type = 'WIRE'
    cutter.hide_render = True
    cutter.hide_viewport = True
    bool_mod = shell.modifiers.new("CutawayBay", 'BOOLEAN')
    bool_mod.operation = 'DIFFERENCE'
    bool_mod.object = cutter

    # Recessed #232B36 interior backing
    _make_part_box(
        f"{name}_InteriorBack",
        (cx, cy + d * 0.5 - wall_thickness * 1.08, cz),
        ((w - wall_thickness * 2.0) * 0.99, 0.06, (h - wall_thickness * 2.0) * 0.99),
        interior_mat,
        bevel=0.0,
        parent=shell,
    )

    # Front #E2E6EC cutaway rim strips
    rim_d = 0.08
    rim_y = cy - d * 0.5 + rim_d * 0.35
    strips = [
        ("Top", (cx, rim_y, cz + h * 0.5 - wall_thickness * 0.5), (w, rim_d, wall_thickness)),
        ("Bottom", (cx, rim_y, cz - h * 0.5 + wall_thickness * 0.5), (w, rim_d, wall_thickness)),
        ("Left", (cx - w * 0.5 + wall_thickness * 0.5, rim_y, cz), (wall_thickness, rim_d, h)),
        ("Right", (cx + w * 0.5 - wall_thickness * 0.5, rim_y, cz), (wall_thickness, rim_d, h)),
    ]
    for sname, sloc, sdim in strips:
        _make_part_box(f"{name}_Rim{sname}", sloc, sdim, rim_mat, bevel=0.015, parent=shell)

    # Brushed-chrome top cap, cup-warmer rail & side posts
    _make_part_box(f"{name}_TopCap", (cx, cy, cz + h * 0.5 + 0.06), (w * 0.98, d * 0.96, 0.10), shell_mat, bevel=0.04, parent=shell)
    _make_part_box(f"{name}_TopTrim", (cx, cy, cz + h * 0.5 + 0.13), (w * 0.94, d * 0.90, 0.06), steel_mat, bevel=0.02, parent=shell)
    rail_z = cz + h * 0.5 + 0.24
    _make_part_box(f"{name}_CupRailBack", (cx, cy + d * 0.36, rail_z), (w * 0.88, 0.04, 0.04), steel_mat, bevel=0.01, parent=shell)
    for rx in (-w * 0.42, w * 0.42):
        _make_part_cyl(f"{name}_RailPost_{rx}", (cx + rx, cy + d * 0.36, rail_z - 0.05), 0.025, 0.10, steel_mat, bevel=0.005, parent=shell)

    # Glowing green/amber power LED buttons on top-left front
    for b_idx, b_col in enumerate(["#22C55E", "#F59E0B"]):
        _make_part_cyl(
            f"{name}_Btn_{b_idx}",
            (cx - w * 0.35 + b_idx * 0.24, cy - d * 0.5 - 0.02, cz + h * 0.5 - 0.06),
            radius=0.065, depth=0.06,
            mat=make_mat(f"BtnMat_{b_idx}", b_col, roughness=0.25, emission_hex=b_col, emission_strength=1.8),
            rot_deg=(90, 0, 0), bevel=0.01, parent=shell,
        )

    # Slim chrome exterior steam wand on the right edge
    wand_x = cx + w * 0.5 + 0.12
    _make_part_cyl(f"{name}_SteamWandArm", (wand_x, cy - 0.12, cz - 0.15), 0.035, 1.35, steel_mat, rot_deg=(12, 0, 0), bevel=0.01, parent=shell)
    _make_part_cyl(f"{name}_SteamWandGrip", (wand_x, cy - 0.16, cz + 0.18), 0.052, 0.32, dark_mat, rot_deg=(12, 0, 0), bevel=0.01, parent=shell)
    _make_part_cyl(f"{name}_SteamWandTip", (wand_x, cy - 0.27, cz - 0.82), 0.045, 0.10, steel_mat, rot_deg=(12, 0, 0), bevel=0.01, parent=shell)

    # Mini pressure gauge dial on top-right
    gauge_loc = (cx + w * 0.28, cy - d * 0.5 - 0.04, cz + h * 0.5 - 0.04)
    _make_part_cyl(f"{name}_GaugeRim", gauge_loc, 0.17, 0.08, steel_mat, rot_deg=(90, 0, 0), bevel=0.015, parent=shell)
    _make_part_cyl(f"{name}_GaugeFace", (gauge_loc[0], gauge_loc[1] - 0.03, gauge_loc[2]), 0.13, 0.03, make_mat("GaugeFaceMat", "#FFFFFF", roughness=0.3), rot_deg=(90, 0, 0), bevel=0.0, parent=shell)

    # Base drip-tray grate positioned directly underneath the right dispensing bay / ceramic mug
    drip_x = cx + w * 0.27
    drip_y = cy - d * 0.5 + 0.15
    _make_part_box(f"{name}_DripBase", (drip_x, drip_y, 0.08), (1.15, 0.72, 0.12), dark_mat, bevel=0.02, parent=shell)
    _make_part_box(f"{name}_DripGrate", (drip_x, drip_y, 0.15), (1.06, 0.64, 0.04), steel_mat, bevel=0.01, parent=shell)

    _animate_scale_in(shell, start_frame)
    return shell

# Backwards-compatible alias
add_cutaway_housing = styled_cutaway_housing

def clear_liquid_tank(name="Reservoir", location=(-1.18, 0.1, 2.55), size=(0.92, 0.85, 1.65), color_hex="#22C6FF", start_frame=1, end_frame=900):
    """Translucent glass-walled tank with lid, vibrant cyan-blue cold water volume, and rising bubbles."""
    w, d, h = size
    glass_mat = make_mat(f"{name}_Glass", "#D6F0FF", roughness=0.12, alpha=0.28)
    lid_mat = make_mat(f"{name}_Lid", "#1E293B", roughness=0.45)
    liq_mat = make_mat(f"{name}_Liquid", "#22C6FF", roughness=0.15, emission_hex="#00B8FF", emission_strength=0.42, alpha=0.90)
    bub_mat = make_mat(f"{name}_Bubble", "#FFFFFF", roughness=0.1, emission_hex="#E0F7FF", emission_strength=0.6, alpha=0.85)

    tank = _make_part_box(name, location, (w, d, h), glass_mat, bevel=0.04)
    _make_part_box(f"{name}_Lid", (location[0], location[1], location[2] + h * 0.5 + 0.05), (w * 1.04, d * 1.04, 0.1), lid_mat, bevel=0.02, parent=tank)
    _make_part_box(f"{name}_Water", (location[0], location[1], location[2] - h * 0.07), (w * 0.88, d * 0.86, h * 0.78), liq_mat, bevel=0.03, parent=tank)

    # Subtle rising bubbles inside the tank so Beat 0 is always visibly alive
    for bi in range(4):
        bx = location[0] + ((bi - 1.5) * w * 0.16)
        by = location[1] - d * 0.12
        bz0 = location[2] - h * 0.32
        bz1 = location[2] + h * 0.24
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.042, location=(bx, by, bz0))
        bub = bpy.context.active_object
        bub.name = f"{name}_Bubble_{bi}"
        _smooth_mesh(bub)
        bub.data.materials.append(bub_mat)
        bub.parent = tank
        bub.matrix_parent_inverse = tank.matrix_world.inverted()
        for lp in range(0, max(1, end_frame // 65) + 1):
            f0 = max(1, start_frame + lp * 65 - bi * 15)
            f1 = min(end_frame, f0 + 60)
            if f1 <= f0:
                continue
            bub.location = (bx, by, bz0)
            bub.keyframe_insert("location", frame=f0)
            bub.location = (bx, by, bz1)
            bub.keyframe_insert("location", frame=f1)
        if bub.animation_data and bub.animation_data.action:
            _set_interp(bub.animation_data.action, 'LINEAR')

    _animate_scale_in(tank, start_frame)
    return tank

def rotary_pump_assembly(name="RotaryPump", location=(-0.55, 0.05, 1.05), size=(0.85, 0.5, 0.85), color_hex="#F59E0B", start_frame=1, end_frame=900):
    """Bolted metallic pump housing with open front window revealing a 6-blade spinning brass impeller."""
    r = min(size[0], size[2]) * 0.48
    housing_mat = make_mat(f"{name}_HousingMat", "#64748B", roughness=0.32, metallic=0.72)
    brass_mat = make_mat(f"{name}_BrassMat", color_hex, roughness=0.28, metallic=0.75)
    blade_mat = make_mat(f"{name}_BladeMat", "#FBBF24", roughness=0.28, metallic=0.70)

    # Outer bolted ring/housing
    housing = _make_part_cyl(name, location, r * 1.15, size[1], housing_mat, rot_deg=(90, 0, 0), bevel=0.02)
    # Flanged inlet/outlet collars
    _make_part_cyl(f"{name}_InletFlange", (location[0] - r * 1.15, location[1], location[2]), r * 0.35, 0.14, brass_mat, rot_deg=(0, 90, 0), parent=housing)
    _make_part_cyl(f"{name}_OutletFlange", (location[0] + r * 1.15, location[1], location[2]), r * 0.35, 0.14, brass_mat, rot_deg=(0, 90, 0), parent=housing)

    # Spinning brass impeller in front recess
    imp_loc = (location[0], location[1] - size[1] * 0.35, location[2])
    hub = _make_part_cyl(f"{name}_ImpellerHub", imp_loc, r * 0.35, size[1] * 0.45, brass_mat, rot_deg=(90, 0, 0), parent=housing)
    for i in range(6):
        ang = (i * math.pi * 2.0) / 6.0
        bx = imp_loc[0] + math.cos(ang) * r * 0.56
        bz = imp_loc[2] + math.sin(ang) * r * 0.56
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(bx, imp_loc[1], bz))
        bl = bpy.context.active_object
        bl.name = f"{name}_Blade_{i}"
        bl.scale = (r * 0.55, size[1] * 0.32, r * 0.15)
        bl.rotation_euler = (0.0, -ang + 0.3, 0.0)
        bl.data.materials.append(blade_mat)
        _smooth_mesh(bl)
        bl.parent = hub
        bl.matrix_parent_inverse = hub.matrix_world.inverted()

    _animate_scale_in(housing, start_frame)
    add_rotor_spin(hub, start_frame=start_frame, end_frame=end_frame, deg_per_sec=180.0, axis='Y')
    return housing

def coiled_thermal_boiler(name="ThermalBoiler", location=(0.45, 0.1, 2.05), size=(0.95, 0.85, 1.35), color_hex="#B86B35", start_frame=1, end_frame=900):
    """Cutaway brushed-copper boiler cylinder with visible helical glowing heating coil and brass end caps."""
    r = size[0] * 0.46
    h = size[2]
    copper_mat = make_mat(f"{name}_CopperMat", color_hex, roughness=0.28, metallic=0.78)
    brass_mat = make_mat(f"{name}_BrassCapMat", "#D97706", roughness=0.3, metallic=0.75)

    # Copper outer shell (offset slightly back so coil is clearly visible in cutaway)
    boiler = _make_part_cyl(name, (location[0], location[1] + 0.1, location[2]), r, h, copper_mat, bevel=0.025)
    _make_part_cyl(f"{name}_TopCap", (location[0], location[1] + 0.1, location[2] + h * 0.5 + 0.04), r * 1.06, 0.1, brass_mat, parent=boiler)
    _make_part_cyl(f"{name}_BotCap", (location[0], location[1] + 0.1, location[2] - h * 0.5 - 0.04), r * 1.06, 0.1, brass_mat, parent=boiler)

    # Helical glowing heating coil in front
    coil = add_heating_coil(f"{name}_Coil", (location[0], location[1] - 0.05, location[2]), radius=r * 0.68, height=h * 0.72, turns=4, color_hex="#F97316", start_frame=1)
    coil.parent = boiler
    coil.matrix_parent_inverse = boiler.matrix_world.inverted()

    _animate_scale_in(boiler, start_frame)
    return boiler

def pressurized_group_head(name="GroupHead", location=(1.42, -0.35, 1.48), size=(0.75, 0.75, 0.55), color_hex="#94A3B8", start_frame=1):
    """Flared metallic group head + locked portafilter basket + black handle + dark coffee puck + twin spouts."""
    steel_mat = make_mat(f"{name}_Steel", color_hex, roughness=0.25, metallic=0.82)
    handle_mat = make_mat(f"{name}_Handle", "#1E293B", roughness=0.45)
    puck_mat = make_mat(f"{name}_Puck", "#3E2723", roughness=0.85)

    head = _make_part_cyl(name, (location[0], location[1], location[2] + 0.12), size[0] * 0.45, 0.24, steel_mat, bevel=0.02)
    # Portafilter basket + coffee puck
    _make_part_cyl(f"{name}_Basket", (location[0], location[1], location[2] - 0.08), size[0] * 0.42, 0.2, steel_mat, bevel=0.015, parent=head)
    _make_part_cyl(f"{name}_Puck", (location[0], location[1] - 0.03, location[2] - 0.02), size[0] * 0.36, 0.1, puck_mat, bevel=0.01, parent=head)
    # Angled handle
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.065, depth=0.68, location=(location[0] + 0.42, location[1] - 0.18, location[2] - 0.08), rotation=(math.radians(90), 0, math.radians(-22)))
    hdl = bpy.context.active_object
    hdl.name = f"{name}_PortafilterHandle"
    _smooth_mesh(hdl)
    hdl.data.materials.append(handle_mat)
    hdl.parent = head
    hdl.matrix_parent_inverse = head.matrix_world.inverted()
    # Twin spouts
    for sx in (-0.09, 0.09):
        _make_part_cyl(f"{name}_Spout_{sx}", (location[0] + sx, location[1], location[2] - 0.24), 0.032, 0.14, steel_mat, bevel=0.005, parent=head)

    _animate_scale_in(head, start_frame)
    return head

def ceramic_mug(name="CeramicMug", location=(1.42, -0.35, 0.46), size=(0.62, 0.62, 0.56), color_hex="#F8FAFC", start_frame=1, end_frame=900):
    """Beveled matte-white ceramic mug with torus-arc handle and animated rising espresso + golden crema."""
    r = size[0] * 0.48
    h = size[2]
    mug_mat = make_mat(f"{name}_Mat", color_hex, roughness=0.22)
    espresso_mat = make_mat(f"{name}_Espresso", "#4A2511", roughness=0.15)
    crema_mat = make_mat(f"{name}_Crema", "#C68B45", roughness=0.45, emission_hex="#C68B45", emission_strength=0.12)

    mug = _make_part_cyl(name, location, r, h, mug_mat, bevel=0.03)
    # Curved torus-arc handle on +X side
    bpy.ops.mesh.primitive_torus_add(major_radius=h * 0.28, minor_radius=0.045, location=(location[0] + r * 0.96, location[1], location[2]), rotation=(math.radians(90), 0, 0))
    hdl = bpy.context.active_object
    hdl.name = f"{name}_Handle"
    _smooth_mesh(hdl)
    hdl.data.materials.append(mug_mat)
    hdl.parent = mug
    hdl.matrix_parent_inverse = mug.matrix_world.inverted()

    # Rising espresso + crema fill layer inside mug
    crema = _make_part_cyl(f"{name}_CremaTop", (location[0], location[1], location[2] + h * 0.36), r * 0.88, 0.07, crema_mat, bevel=0.01, parent=mug)
    _make_part_cyl(f"{name}_EspressoFill", (location[0], location[1], location[2] + h * 0.18), r * 0.86, h * 0.34, espresso_mat, bevel=0.01, parent=crema)

    _animate_scale_in(mug, start_frame)
    return mug

def flush_tank_cutaway(name="FlushTank", location=(-1.05, 0.05, 2.35), size=(1.0, 0.85, 1.45), color_hex="#F1F5F9", start_frame=1, end_frame=900):
    """Cutaway porcelain toilet cistern with animated flush handle, hinged flapper valve, fill valve, and float ball."""
    w, d, h = size
    shell_mat = make_mat(f"{name}_Shell", color_hex, roughness=0.22)
    rim_mat = make_mat(f"{name}_Rim", "#E2E6EC", roughness=0.35)
    int_mat = make_mat(f"{name}_Interior", "#232B36", roughness=0.75)
    water_mat = make_mat(f"{name}_Water", "#22C6FF", roughness=0.12, emission_hex="#00B8FF", emission_strength=0.45, alpha=0.88)
    chrome_mat = make_mat(f"{name}_Chrome", "#CBD5E1", roughness=0.22, metallic=0.82)
    flapper_mat = make_mat(f"{name}_Flapper", "#F97316", roughness=0.4)
    float_mat = make_mat(f"{name}_Float", "#38BDF8", roughness=0.28)

    cx, cy, cz = location
    tank = _make_part_box(name, (cx, cy + d * 0.12, cz), (w, d * 0.72, h), shell_mat, bevel=0.04)
    # Recessed interior chamber + crisp cutaway rim
    _make_part_box(f"{name}_Chamber", (cx, cy - d * 0.02, cz), (w * 0.84, d * 0.56, h * 0.84), int_mat, bevel=0.02, parent=tank)
    rim_y = cy - d * 0.28
    for sname, sloc, sdim in [
        ("Top", (cx, rim_y, cz + h * 0.46), (w, 0.09, 0.08)),
        ("Bot", (cx, rim_y, cz - h * 0.46), (w, 0.09, 0.08)),
        ("L", (cx - w * 0.46, rim_y, cz), (0.08, 0.09, h)),
        ("R", (cx + w * 0.46, rim_y, cz), (0.08, 0.09, h)),
    ]:
        _make_part_box(f"{name}_Rim{sname}", sloc, sdim, rim_mat, bevel=0.01, parent=tank)

    # Tank lid
    _make_part_box(f"{name}_Lid", (cx, cy, cz + h * 0.54), (w * 1.06, d * 0.96, 0.10), shell_mat, bevel=0.03, parent=tank)

    # Blue tank water volume (drops slightly when flushed)
    water = _make_part_box(f"{name}_Water", (cx, cy - d * 0.04, cz - h * 0.08), (w * 0.78, d * 0.46, h * 0.62), water_mat, bevel=0.02, parent=tank)
    water.keyframe_insert("scale", frame=max(1, start_frame))
    water.scale = (1.0, 1.0, 0.48)
    water.keyframe_insert("scale", frame=min(end_frame, start_frame + 55))
    water.scale = (1.0, 1.0, 1.0)
    water.keyframe_insert("scale", frame=min(end_frame, start_frame + 130))

    # Fill valve standpipe + float ball on left side
    _make_part_cyl(f"{name}_FillValve", (cx - w * 0.24, cy - 0.02, cz - h * 0.05), 0.055, h * 0.68, chrome_mat, bevel=0.01, parent=tank)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.11, location=(cx - w * 0.08, cy - 0.08, cz + h * 0.18))
    flt = bpy.context.active_object
    flt.name = f"{name}_FloatBall"
    _smooth_mesh(flt)
    flt.data.materials.append(float_mat)
    flt.parent = tank
    flt.matrix_parent_inverse = tank.matrix_world.inverted()

    # Hinged flapper valve at bottom center-right drain opening (animates open/closed)
    flap_loc = (cx + w * 0.14, cy - 0.04, cz - h * 0.36)
    _make_part_cyl(f"{name}_DrainSeat", (flap_loc[0], flap_loc[1], flap_loc[2] - 0.04), 0.13, 0.08, rim_mat, bevel=0.01, parent=tank)
    flap = _make_part_cyl(f"{name}_Flapper", flap_loc, 0.12, 0.05, flapper_mat, bevel=0.01, parent=tank)
    flap.rotation_euler = (0.0, 0.0, 0.0)
    flap.keyframe_insert("rotation_euler", frame=max(1, start_frame))
    flap.rotation_euler = (0.0, math.radians(-52), 0.0)
    flap.keyframe_insert("rotation_euler", frame=min(end_frame, start_frame + 10))
    flap.keyframe_insert("rotation_euler", frame=min(end_frame, start_frame + 60))
    flap.rotation_euler = (0.0, 0.0, 0.0)
    flap.keyframe_insert("rotation_euler", frame=min(end_frame, start_frame + 85))

    # Chrome flush lever handle on upper-left front (animates press)
    lever = _make_part_box(f"{name}_FlushLever", (cx - w * 0.56, cy - d * 0.25, cz + h * 0.32), (0.24, 0.07, 0.07), chrome_mat, bevel=0.015, parent=tank)
    lever.rotation_euler = (0.0, 0.0, 0.0)
    lever.keyframe_insert("rotation_euler", frame=max(1, start_frame))
    lever.rotation_euler = (0.0, math.radians(28), 0.0)
    lever.keyframe_insert("rotation_euler", frame=min(end_frame, start_frame + 8))
    lever.rotation_euler = (0.0, 0.0, 0.0)
    lever.keyframe_insert("rotation_euler", frame=min(end_frame, start_frame + 24))

    _animate_scale_in(tank, start_frame)
    return tank

def toilet_bowl_cutaway(name="ToiletBowl", location=(0.25, -0.15, 0.95), size=(1.15, 0.9, 1.15), color_hex="#F8FAFC", start_frame=1, end_frame=900):
    """Porcelain toilet bowl sliced in half showing rim jets, standing water pool, and bottom-back trapway opening."""
    w, d, h = size
    porcelain_mat = make_mat(f"{name}_Porcelain", color_hex, roughness=0.20)
    rim_mat = make_mat(f"{name}_Rim", "#E2E6EC", roughness=0.35)
    int_mat = make_mat(f"{name}_Interior", "#232B36", roughness=0.72)
    water_mat = make_mat(f"{name}_BowlWater", "#22C6FF", roughness=0.10, emission_hex="#00B8FF", emission_strength=0.45, alpha=0.88)

    cx, cy, cz = location
    # Pedestal base + outer bowl shell
    bowl = _make_part_cyl(name, (cx, cy + 0.06, cz - h * 0.28), w * 0.34, h * 0.44, porcelain_mat, bevel=0.03)
    _make_part_cyl(f"{name}_UpperBowl", (cx, cy + 0.06, cz + h * 0.14), w * 0.48, h * 0.48, porcelain_mat, bevel=0.04, parent=bowl)
    # Recessed cutaway cavity
    _make_part_cyl(f"{name}_Cavity", (cx, cy - 0.06, cz + h * 0.12), w * 0.36, h * 0.42, int_mat, bevel=0.02, parent=bowl)
    # Crisp cutaway rim lip + rim jet ring
    _make_part_cyl(f"{name}_RimLip", (cx, cy - 0.04, cz + h * 0.37), w * 0.50, 0.08, rim_mat, bevel=0.015, parent=bowl)
    for jx in (-0.22, 0.0, 0.22):
        _make_part_cyl(f"{name}_RimJet_{jx}", (cx + jx, cy - 0.12, cz + h * 0.31), 0.04, 0.06, water_mat, bevel=0.005, parent=bowl)

    # Standing bowl water pool (pulses/drops slightly during siphon)
    pool = _make_part_cyl(f"{name}_WaterPool", (cx, cy - 0.05, cz - h * 0.02), w * 0.33, h * 0.18, water_mat, bevel=0.02, parent=bowl)
    pool.keyframe_insert("scale", frame=max(1, start_frame))
    pool.scale = (1.0, 1.0, 1.35)
    pool.keyframe_insert("scale", frame=min(end_frame, start_frame + 25))
    pool.scale = (0.78, 0.78, 0.45)
    pool.keyframe_insert("scale", frame=min(end_frame, start_frame + 75))
    pool.scale = (1.0, 1.0, 1.0)
    pool.keyframe_insert("scale", frame=min(end_frame, start_frame + 130))

    # Bottom-back trapway exit collar
    _make_part_cyl(f"{name}_TrapOutlet", (cx + w * 0.38, cy + 0.02, cz - h * 0.14), 0.14, 0.26, rim_mat, rot_deg=(0, 90, 0), bevel=0.015, parent=bowl)

    _animate_scale_in(bowl, start_frame)
    return bowl

def siphon_trapway_bend(name="SiphonTrapway", location=(1.15, -0.05, 0.95), size=(1.0, 0.4, 1.0), color_hex="#E2E6EC", water_fill=1.0, start_frame=1, end_frame=900):
    """S/U-shaped cutaway siphon trapway pipe with animatable water_fill (0..1) that rises and kicks the siphon."""
    cx, cy, cz = location
    sx, _, sz = size
    pts = [
        (cx - sx * 0.45, cy, cz - sz * 0.18),
        (cx - sx * 0.15, cy, cz - sz * 0.24),
        (cx + sx * 0.06, cy, cz + sz * 0.30),
        (cx + sx * 0.28, cy, cz - sz * 0.05),
        (cx + sx * 0.46, cy, cz - sz * 0.38),
    ]
    pipe_obj = add_open_cutaway_pipe(name, pts, radius=0.095, rim_hex=color_hex, interior_hex="#232B36", start_frame=start_frame)

    # Animated water-fill core inside the S-bend (bevel_factor_end animates 0.15 -> water_fill)
    fill_curve = bpy.data.curves.new(f"{name}_WaterFillCurve", type='CURVE')
    fill_curve.dimensions = '3D'
    sp = fill_curve.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for i, pt in enumerate(pts):
        bp = sp.bezier_points[i]
        bp.co = Vector((pt[0], pt[1] - 0.01, pt[2]))
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    fill_curve.bevel_depth = 0.065
    fill_curve.bevel_resolution = 5
    fill_curve.resolution_u = 16
    fill_obj = bpy.data.objects.new(f"{name}_WaterFill", fill_curve)
    bpy.context.collection.objects.link(fill_obj)
    fill_obj.data.materials.append(make_mat(f"{name}_WaterMat", "#18B8FF", roughness=0.08, emission_hex="#00B8FF", emission_strength=0.55, alpha=0.92))

    target_fill = max(0.05, min(1.0, float(water_fill)))
    fill_curve.bevel_factor_end = 0.15
    fill_curve.keyframe_insert("bevel_factor_end", frame=max(1, start_frame))
    fill_curve.bevel_factor_end = target_fill
    fill_curve.keyframe_insert("bevel_factor_end", frame=min(end_frame, start_frame + 45))

    _animate_scale_in(fill_obj, start_frame)
    add_flow_beads(f"{name}_SiphonBeads", pts, color_hex="#38BDF8", radius=0.058, count=8, start_frame=start_frame, end_frame=end_frame, cycles=3.2)
    return pipe_obj

def water_rush_flow(name="WaterRush", points=None, color_hex="#18B8FF", radius=0.075, count=10, start_frame=1, end_frame=900):
    """Extends cutaway pipe + flow beads with animated directional 3D water-rush arrows."""
    if not points or len(points) < 2:
        return None
    pipe = add_open_cutaway_pipe(name, points, radius=radius, start_frame=start_frame)
    add_flow_beads(f"{name}_Beads", points, color_hex=color_hex, radius=radius * 0.68, count=count, start_frame=start_frame, end_frame=end_frame, cycles=3.0)

    # Add animated 3D directional arrow cones along the flow curve
    curve_data = bpy.data.curves.new(f"{name}_ArrowPath", type='CURVE')
    curve_data.dimensions = '3D'
    curve_data.use_path = True
    spline = curve_data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, pt in enumerate(points):
        bp = spline.bezier_points[i]
        bp.co = Vector((pt[0], pt[1] - 0.025, pt[2]))
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    path_obj = bpy.data.objects.new(f"{name}_ArrowPathObj", curve_data)
    bpy.context.collection.objects.link(path_obj)

    arrow_mat = make_mat(f"{name}_ArrowMat", "#E0F7FF", roughness=0.1, emission_hex=color_hex, emission_strength=0.95)
    cycle_frames = max(18, int((end_frame - start_frame) / 2.5))
    for ai in range(3):
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=radius * 0.9, depth=radius * 2.2, location=(0, 0, 0), rotation=(0, math.radians(90), 0))
        arr = bpy.context.active_object
        arr.name = f"{name}_Arrow_{ai}"
        arr.data.materials.append(arrow_mat)
        con = arr.constraints.new(type='FOLLOW_PATH')
        con.target = path_obj
        con.use_fixed_location = True
        con.use_curve_follow = True
        if start_frame > 1:
            arr.scale = (0.001, 0.001, 0.001)
            arr.keyframe_insert("scale", frame=1)
            arr.keyframe_insert("scale", frame=max(1, start_frame - 1))
            arr.scale = (1.0, 1.0, 1.0)
            arr.keyframe_insert("scale", frame=start_frame + 2)
        phase = ai / 3.0
        for lp in range(max(1, int(math.ceil((end_frame - start_frame) / float(cycle_frames))))):
            f0 = start_frame + lp * cycle_frames - int(phase * cycle_frames)
            f1 = f0 + cycle_frames - 1
            if f1 < start_frame or f0 > end_frame:
                continue
            con.offset_factor = 0.0
            con.keyframe_insert("offset_factor", frame=max(start_frame, f0))
            con.offset_factor = 1.0
            con.keyframe_insert("offset_factor", frame=min(end_frame, f1))
        if arr.animation_data and arr.animation_data.action:
            _set_interp(arr.animation_data.action, 'LINEAR')
    return pipe

def add_beveled_part(
    name,
    shape="box",
    location=(0.0, 0.0, 1.0),
    size=(0.6, 0.6, 0.6),
    color_hex="#38BDF8",
    roughness=0.42,
    metallic=0.05,
    alpha=1.0,
    emission_hex=None,
    emission_strength=0.0,
    rotation_deg=(0.0, 0.0, 0.0),
    start_frame=1,
    end_frame=900,
    bevel_width=0.025,
):
    if shape == "tank":
        return clear_liquid_tank(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)
    if shape == "impeller":
        return rotary_pump_assembly(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)
    if shape == "coil":
        return coiled_thermal_boiler(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)
    if shape == "portafilter":
        return pressurized_group_head(name, location, size, color_hex, start_frame=start_frame)
    if shape == "cup":
        return ceramic_mug(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)
    if shape == "toilet_bowl_cutaway":
        return toilet_bowl_cutaway(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)
    if shape == "siphon_trapway_bend":
        return siphon_trapway_bend(name, location, size, color_hex, water_fill=1.0, start_frame=start_frame, end_frame=end_frame)
    if shape == "flush_tank_cutaway":
        return flush_tank_cutaway(name, location, size, color_hex, start_frame=start_frame, end_frame=end_frame)

    sx, sy, sz = size
    if shape == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.5, depth=1.0, location=location)
    elif shape == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.5, location=location)
    elif shape == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.5, radius2=0.28, depth=1.0, location=location)
    elif shape == "torus":
        bpy.ops.mesh.primitive_torus_add(major_radius=0.38, minor_radius=0.12, location=location)
    else:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)

    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (sx, sy, sz)
    obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    if shape in ("box", "cylinder", "cone") and bevel_width > 0:
        bev = obj.modifiers.new("Bevel", 'BEVEL')
        bev.width = bevel_width
        bev.segments = 3
    _smooth_mesh(obj)

    mat = make_mat(f"{name}_Mat", color_hex, roughness=roughness, metallic=metallic, emission_hex=emission_hex, emission_strength=emission_strength, alpha=alpha)
    obj.data.materials.append(mat)
    _animate_scale_in(obj, start_frame)
    return obj

def add_heating_coil(name, location, radius=0.28, height=0.65, turns=4, color_hex="#F97316", start_frame=1):
    curve_data = bpy.data.curves.new(f"{name}_Curve", type='CURVE')
    curve_data.dimensions = '3D'
    spline = curve_data.splines.new('POLY')
    steps = turns * 16
    spline.points.add(steps)
    for i in range(steps + 1):
        t = i / steps
        ang = t * turns * math.pi * 2.0
        px = location[0] + math.cos(ang) * radius
        py = location[1] + math.sin(ang) * radius
        pz = location[2] - height * 0.5 + t * height
        spline.points[i].co = (px, py, pz, 1.0)
    curve_data.bevel_depth = 0.042
    curve_data.bevel_resolution = 5
    obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(obj)
    mat = make_mat(f"{name}_Mat", color_hex, roughness=0.35, metallic=0.35, emission_hex=color_hex, emission_strength=1.6)
    obj.data.materials.append(mat)
    _animate_scale_in(obj, start_frame)
    return obj

def add_rotor_spin(obj, start_frame=1, end_frame=900, deg_per_sec=180.0, axis='Y'):
    if not obj:
        return
    dur_sec = max(0.1, (end_frame - start_frame) / 30.0)
    total_rad = math.radians(deg_per_sec * dur_sec)
    idx = {'X': 0, 'Y': 1, 'Z': 2}.get(axis.upper(), 1)
    rot = [0.0, 0.0, 0.0]
    obj.rotation_euler = tuple(rot)
    obj.keyframe_insert("rotation_euler", frame=start_frame)
    rot[idx] = total_rad
    obj.rotation_euler = tuple(rot)
    obj.keyframe_insert("rotation_euler", frame=end_frame)
    if obj.animation_data and obj.animation_data.action:
        _set_interp(obj.animation_data.action, 'LINEAR')

def add_open_cutaway_pipe(name, points, radius=0.075, rim_hex="#E2E6EC", interior_hex="#232B36", start_frame=1):
    """Port-to-port open-front cutaway half-pipe snapped directly outlet -> inlet."""
    if len(points) < 2:
        return None
    curve_data = bpy.data.curves.new(f"{name}_Curve", type='CURVE')
    curve_data.dimensions = '3D'
    spline = curve_data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, pt in enumerate(points):
        bp = spline.bezier_points[i]
        bp.co = Vector(pt)
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'

    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 5
    curve_data.resolution_u = 14

    pipe_obj = bpy.data.objects.new(name, curve_data)
    bpy.context.collection.objects.link(pipe_obj)
    pipe_obj.location = (0.0, radius * 0.45, 0.0)
    pipe_obj.data.materials.append(make_mat(f"{name}_RimMat", rim_hex, roughness=0.40, metallic=0.15))

    inner_data = curve_data.copy()
    inner_data.bevel_depth = radius * 0.78
    inner_obj = bpy.data.objects.new(f"{name}_Inner", inner_data)
    bpy.context.collection.objects.link(inner_obj)
    inner_obj.location = (0.0, radius * 0.24, 0.0)
    inner_obj.data.materials.append(make_mat(f"{name}_InnerMat", interior_hex, roughness=0.75))

    _animate_scale_in(pipe_obj, start_frame)
    _animate_scale_in(inner_obj, start_frame)
    return pipe_obj

def add_flow_beads(name, points, color_hex="#18B8FF", radius=0.065, count=10, start_frame=1, end_frame=900, cycles=2.8):
    """Dense stream of glossy 3D liquid beads (1.4x larger & glossier) animating along a Follow Path curve."""
    if len(points) < 2:
        return []
    bead_radius = radius * 1.4
    curve_data = bpy.data.curves.new(f"{name}_Path", type='CURVE')
    curve_data.dimensions = '3D'
    curve_data.use_path = True
    spline = curve_data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, pt in enumerate(points):
        bp = spline.bezier_points[i]
        bp.co = Vector((pt[0], pt[1] - 0.015, pt[2]))
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    curve_data.resolution_u = 16
    path_obj = bpy.data.objects.new(f"{name}_PathObj", curve_data)
    bpy.context.collection.objects.link(path_obj)

    bead_mat = make_mat(f"{name}_BeadMat", color_hex, roughness=0.05, metallic=0.0, emission_hex=color_hex, emission_strength=0.65)
    beads = []
    cycle_frames = max(15, int((end_frame - start_frame) / max(0.5, cycles)))

    for b in range(count):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=bead_radius, location=(0, 0, 0))
        bead = bpy.context.active_object
        bead.name = f"{name}_Bead_{b}"
        _smooth_mesh(bead)
        bead.data.materials.append(bead_mat)

        con = bead.constraints.new(type='FOLLOW_PATH')
        con.target = path_obj
        con.use_fixed_location = True

        if start_frame > 1:
            bead.scale = (0.001, 0.001, 0.001)
            bead.keyframe_insert("scale", frame=1)
            bead.keyframe_insert("scale", frame=max(1, start_frame - 1))
            bead.scale = (1.0, 1.0, 1.0)
            bead.keyframe_insert("scale", frame=start_frame + 2)

        phase = b / float(count)
        total_span = end_frame - start_frame
        num_loops = max(1, int(math.ceil(total_span / float(cycle_frames))))
        for lp in range(num_loops):
            f0 = start_frame + lp * cycle_frames - int(phase * cycle_frames)
            f1 = f0 + cycle_frames - 1
            if f1 < start_frame or f0 > end_frame:
                continue
            con.offset_factor = 0.0
            con.keyframe_insert("offset_factor", frame=max(1, f0))
            con.offset_factor = 1.0
            con.keyframe_insert("offset_factor", frame=min(end_frame, f1))

        if bead.animation_data and bead.animation_data.action:
            _set_interp(bead.animation_data.action, 'LINEAR')
        beads.append(bead)
    return beads

def add_heat_glow(name, location, radius=0.35, color_hex="#F97316", start_frame=1, end_frame=900):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=radius, location=location)
    obj = bpy.context.active_object
    obj.name = name
    _smooth_mesh(obj)
    mat = make_mat(f"{name}_GlowMat", color_hex, roughness=0.4, emission_hex=color_hex, emission_strength=2.0, alpha=0.38)
    obj.data.materials.append(mat)
    _animate_scale_in(obj, start_frame)
    for f in range(start_frame + 12, end_frame, 18):
        s = 1.12 if ((f - start_frame) // 18) % 2 == 0 else 0.92
        obj.scale = (s, s, s)
        obj.keyframe_insert("scale", frame=f)
    return obj

def add_pour_stream(name, top_pos, bottom_pos, radius=0.036, color_hex="#4A2511", start_frame=1, end_frame=900):
    h = max(0.05, top_pos[2] - bottom_pos[2])
    mid = (top_pos[0], top_pos[1], (top_pos[2] + bottom_pos[2]) * 0.5)
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=radius, depth=h, location=mid)
    stream = bpy.context.active_object
    stream.name = name
    _smooth_mesh(stream)
    stream.data.materials.append(make_mat(f"{name}_Mat", color_hex, roughness=0.15, emission_hex=color_hex, emission_strength=0.25))
    _animate_scale_in(stream, start_frame, dur_frames=8)
    return stream

def add_steam_plumes(name, origin, count=5, start_frame=1, end_frame=900):
    mat = make_mat(f"{name}_SteamMat", "#FFFFFF", roughness=0.95, alpha=0.58)
    plumes = []
    for i in range(count):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.115, location=origin)
        p = bpy.context.active_object
        p.name = f"{name}_{i}"
        _smooth_mesh(p)
        p.data.materials.append(mat)
        phase = i * 14
        f0 = start_frame + phase
        if f0 >= end_frame:
            f0 = start_frame
        p.scale = (0.001, 0.001, 0.001)
        p.keyframe_insert("scale", frame=1)
        p.keyframe_insert("scale", frame=max(1, f0 - 1))
        p.location = origin
        p.keyframe_insert("location", frame=f0)
        p.scale = (0.85, 0.85, 0.85)
        p.keyframe_insert("scale", frame=f0 + 8)
        p.location = (origin[0] + ((i % 3) - 1) * 0.12, origin[1], origin[2] + 0.72)
        p.keyframe_insert("location", frame=min(end_frame, f0 + 55))
        p.scale = (0.001, 0.001, 0.001)
        p.keyframe_insert("scale", frame=min(end_frame, f0 + 60))
        if p.animation_data and p.animation_data.action:
            _set_interp(p.animation_data.action, 'BEZIER')
        plumes.append(p)
    return plumes

def setup_camera_choreography(scenes, total_frames=900):
    """
    Slight 10 deg elevated front-isometric camera with smooth Bezier push-ins
    and clean wide pullback, keeping hero parts above lower-third captions.
    """
    cam_data = bpy.data.cameras.new("MainCamera")
    cam_data.lens = 32.0
    cam_obj = bpy.data.objects.new("MainCamera", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    target_empty = bpy.data.objects.new("CameraTarget", None)
    bpy.context.collection.objects.link(target_empty)
    con = cam_obj.constraints.new(type='TRACK_TO')
    con.target = target_empty
    con.track_axis = 'TRACK_NEGATIVE_Z'
    con.up_axis = 'UP_Y'

    for idx, sc in enumerate(scenes):
        sf = int(sc.get("start_frame", 1))
        ef = int(sc.get("end_frame", sf + 60))
        tx, ty, tz = sc.get("target", [0.0, 0.0, 1.7])
        dist = float(sc.get("distance", 10.5))
        elev = math.radians(float(sc.get("elev_deg", 10.0)))
        azim = math.radians(float(sc.get("azim_deg", -6.0 if idx % 2 == 0 else 6.0)))

        cx = tx + math.sin(azim) * dist
        cy = ty - math.cos(elev) * math.cos(azim) * dist
        cz = tz + math.sin(elev) * dist

        kf_frame = sf if idx == 0 else min(ef, sf + 16)
        target_empty.location = (tx, ty, tz)
        target_empty.keyframe_insert("location", frame=kf_frame)
        cam_obj.location = (cx, cy, cz)
        cam_obj.keyframe_insert("location", frame=kf_frame)

        # Gentle continuous push-in drift during hold so no beat is ever static-frozen
        hold_f = max(kf_frame + 5, ef - 10)
        drift_factor = 0.86 if idx == 0 else 0.94
        if idx == len(scenes) - 1:
            # Hold tight Beat 3 close-up on pouring mug + portafilter for first 70% of Beat 3, then 1.5s pullback
            hold_f = max(kf_frame + 10, sf + int((ef - sf) * 0.70), ef - 45)
            drift_factor = 0.94
        hold_dist = dist * drift_factor
        hx = tx + math.sin(azim) * hold_dist
        hy = ty - math.cos(elev) * math.cos(azim) * hold_dist
        hz = tz + math.sin(elev) * hold_dist
        target_empty.location = (tx, ty, tz)
        target_empty.keyframe_insert("location", frame=hold_f)
        cam_obj.location = (hx, hy, hz)
        cam_obj.keyframe_insert("location", frame=hold_f)

    if len(scenes) >= 2:
        last_ef = int(scenes[-1].get("end_frame", total_frames))
        pull_f = max(1, last_ef)
        target_empty.location = (0.0, 0.0, 1.85)
        target_empty.keyframe_insert("location", frame=pull_f)
        cam_obj.location = (0.0, -10.2, 3.6)
        cam_obj.keyframe_insert("location", frame=pull_f)

    for o in (cam_obj, target_empty):
        if o.animation_data and o.animation_data.action:
            _set_interp(o.animation_data.action, 'BEZIER')
    return cam_obj

def render_preview_stills(preview_frames, out_dir, res_x=540, res_y=960, samples=4):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    if hasattr(scene, 'eevee') and hasattr(scene.eevee, 'taa_render_samples'):
        scene.eevee.taa_render_samples = samples
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'

    paths = []
    for i, frame_no in enumerate(preview_frames):
        scene.frame_set(int(frame_no))
        out_path = os.path.join(out_dir, f"preview_scene{i + 1}.png")
        scene.render.filepath = os.path.abspath(out_path)
        bpy.ops.render.render(write_still=True)
        paths.append(out_path)
    return paths
