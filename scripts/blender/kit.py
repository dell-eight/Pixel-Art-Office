"""
Stylized 3D Cutaway Explainer Kit for Blender (Headless 30fps Renderer)
Pixel-Art Office / Build-Up Explainer Pipeline
"""

import bpy
import math
import os
from mathutils import Vector, Euler

def clear_scene():
    """Removes all objects, meshes, curves, lights, and materials to start clean."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    main_col = bpy.data.collections.new("SceneCollection")
    bpy.context.scene.collection.children.link(main_col)
    return main_col

def set_keyframe_interpolation(action, interpolation='BEZIER'):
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

def get_or_create_material(name, color=(0.8, 0.8, 0.8, 1.0), roughness=0.4, metallic=0.0, transmission=0.0, emission=None, emission_strength=1.0, total_frames=900, specular=0.5):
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

    # 1. Glossy, semi-translucent layered blue water (#1AA3E8) with subtle noise wave normal map
    if name in ("AquiferWater", "StylizedWater"):
        water_color = (0.102, 0.639, 0.910, 1.0) # #1AA3E8
        for inp in bsdf.inputs:
            n = inp.name
            if n == 'Base Color':
                inp.default_value = water_color
            elif n == 'Roughness':
                inp.default_value = 0.10
            elif n == 'Metallic':
                inp.default_value = 0.0
            elif n in ('Transmission Weight', 'Transmission'):
                inp.default_value = 0.50
            elif n in ('Specular IOR Level', 'Specular'):
                inp.default_value = 0.85
            elif n == 'IOR':
                inp.default_value = 1.333
            elif n in ('Emission Color', 'Emission'):
                inp.default_value = (0.04, 0.35, 0.65, 1.0)
            elif n == 'Emission Strength':
                inp.default_value = 0.22

        # Procedural ripple bump with animated phase offset for living water surface
        tex_coord = tree.nodes.new('ShaderNodeTexCoord')
        wave = tree.nodes.new('ShaderNodeTexWave')
        wave.wave_type = 'RINGS'
        if 'Scale' in wave.inputs:
            wave.inputs['Scale'].default_value = 4.2
        if 'Distortion' in wave.inputs:
            wave.inputs['Distortion'].default_value = 1.8
        if 'Detail' in wave.inputs:
            wave.inputs['Detail'].default_value = 2.0
        if 'Phase Offset' in wave.inputs:
            phase_inp = wave.inputs['Phase Offset']
            phase_inp.keyframe_insert('default_value', frame=1)
            phase_inp.default_value = 24.0
            phase_inp.keyframe_insert('default_value', frame=total_frames)
            if tree.animation_data and tree.animation_data.action:
                set_keyframe_interpolation(tree.animation_data.action, 'LINEAR')

        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.22
        bump.inputs['Distance'].default_value = 0.06
        tree.links.new(tex_coord.outputs['Object'], wave.inputs['Vector'])
        tree.links.new(wave.outputs['Color'], bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

        if hasattr(mat, 'blend_method'):
            try:
                mat.blend_method = 'BLEND'
            except Exception:
                pass
        if hasattr(mat, 'use_screen_refraction'):
            mat.use_screen_refraction = True
        return mat

    # 2. Smooth, bright, glossy cyan-blue water core (#18B8FF) with scrolling white flow chevrons (zero EEVEE noise/grain)
    if name == "PipeFlowWater":
        tc = tree.nodes.new('ShaderNodeTexCoord')
        mapping = tree.nodes.new('ShaderNodeMapping')
        wave = tree.nodes.new('ShaderNodeTexWave')
        wave.wave_type = 'BANDS'
        if 'Scale' in wave.inputs: wave.inputs['Scale'].default_value = 14.0
        if 'Distortion' in wave.inputs: wave.inputs['Distortion'].default_value = 2.0
        voro = tree.nodes.new('ShaderNodeTexVoronoi')
        if 'Scale' in voro.inputs: voro.inputs['Scale'].default_value = 20.0
        math_add = tree.nodes.new('ShaderNodeMath')
        math_add.operation = 'ADD'
        math_mult = tree.nodes.new('ShaderNodeMath')
        math_mult.operation = 'MULTIPLY'
        math_mult.inputs[1].default_value = 0.45
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (0.094, 0.722, 1.0, 1.0) # #18B8FF bright glossy cyan
        e1 = ramp.color_ramp.elements.new(0.65)
        e1.color = (0.15, 0.80, 1.0, 1.0) # vibrant aqua body
        ramp.color_ramp.elements[2].position = 0.88
        ramp.color_ramp.elements[2].color = (1.0, 1.0, 1.0, 1.0) # crisp white flow chevron/bubble

        tree.links.new(tc.outputs['Generated'], mapping.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], wave.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], voro.inputs['Vector'])
        tree.links.new(wave.outputs['Color'], math_add.inputs[0])
        tree.links.new(voro.outputs['Distance'], math_add.inputs[1])
        tree.links.new(math_add.outputs['Value'], math_mult.inputs[0])
        tree.links.new(math_mult.outputs['Value'], ramp.inputs['Fac'])
        tree.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
        for inp in bsdf.inputs:
            if inp.name in ('Emission Color', 'Emission'):
                tree.links.new(ramp.outputs['Color'], inp)
            elif inp.name == 'Emission Strength':
                inp.default_value = 0.35
            elif inp.name == 'Roughness':
                inp.default_value = 0.08
            elif inp.name in ('Transmission Weight', 'Transmission'):
                inp.default_value = 0.0  # ZERO transmission = zero dither/static noise
            elif inp.name in ('Specular IOR Level', 'Specular'):
                inp.default_value = 0.95

        # Keyframe continuous scroll along pipe curve length
        loc_input = mapping.inputs['Location']
        loc_input.keyframe_insert('default_value', index=0, frame=1)
        loc_input.default_value[0] = -32.0
        loc_input.keyframe_insert('default_value', index=0, frame=total_frames)
        if tree.animation_data and tree.animation_data.action:
            set_keyframe_interpolation(tree.animation_data.action, 'LINEAR')

        if hasattr(mat, 'blend_method'):
            try:
                mat.blend_method = 'OPAQUE'
            except Exception:
                pass
        return mat

    # 2b. Clean dark metallic pipe channel material (solid PBR metal, zero glass static)
    if name == "PipeMetallic":
        if 'Base Color' in bsdf.inputs:
            bsdf.inputs['Base Color'].default_value = (0.20, 0.23, 0.28, 1.0)
        if 'Roughness' in bsdf.inputs:
            bsdf.inputs['Roughness'].default_value = 0.25
        if 'Metallic' in bsdf.inputs:
            bsdf.inputs['Metallic'].default_value = 0.92
        return mat

    # 2c. Glossy, semi-translucent layered blue water (#1AA3E8) with animated wave streaks and bright cyan meniscus
    if name in ("PenstockCyanWater", "CyanWaterFlow"):
        water_color = (0.102, 0.639, 0.910, 1.0) # #1AA3E8
        for inp in bsdf.inputs:
            if inp.name == 'Base Color':
                inp.default_value = water_color
            elif inp.name == 'Roughness':
                inp.default_value = 0.12 # glossy
            elif inp.name == 'Metallic':
                inp.default_value = 0.0
            elif inp.name in ('Transmission Weight', 'Transmission'):
                inp.default_value = 0.50 # semi-translucent depth!
            elif inp.name in ('Specular IOR Level', 'Specular'):
                inp.default_value = 0.85
            elif inp.name == 'IOR':
                inp.default_value = 1.333
            elif inp.name in ('Emission Color', 'Emission'):
                inp.default_value = (0.04, 0.35, 0.65, 1.0)
            elif inp.name == 'Emission Strength':
                inp.default_value = 0.22

        tc = tree.nodes.new('ShaderNodeTexCoord')
        mapping = tree.nodes.new('ShaderNodeMapping')
        wave = tree.nodes.new('ShaderNodeTexWave')
        wave.wave_type = 'BANDS'
        if 'Scale' in wave.inputs: wave.inputs['Scale'].default_value = 8.0
        noise = tree.nodes.new('ShaderNodeTexNoise')
        if 'Scale' in noise.inputs: noise.inputs['Scale'].default_value = 14.0
        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.20
        bump.inputs['Distance'].default_value = 0.04

        ramp = tree.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (0.08, 0.45, 0.80, 0.85) # deep layered blue
        ramp.color_ramp.elements[1].position = 0.68
        ramp.color_ramp.elements[1].color = (0.25, 0.82, 1.0, 0.95) # bright cyan meniscus highlight

        tree.links.new(tc.outputs['Generated'], mapping.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], wave.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
        tree.links.new(wave.outputs['Color'], ramp.inputs['Fac'])
        tree.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
        tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

        loc_inp = mapping.inputs['Location']
        loc_inp.keyframe_insert('default_value', index=0, frame=1)
        loc_inp.default_value[0] = -24.0
        loc_inp.keyframe_insert('default_value', index=0, frame=total_frames)
        if tree.animation_data and tree.animation_data.action:
            set_keyframe_interpolation(tree.animation_data.action, 'LINEAR')

        if hasattr(mat, 'blend_method'):
            try:
                mat.blend_method = 'BLEND'
            except Exception:
                pass
        return mat

    # 2d. Clean warm-yellow emissive window light (#FFE066, Emission strength 4.0 when energized)
    if name == "HouseWindowGlow":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color':
                inp.default_value = (1.0, 0.88, 0.40, 1.0) # #FFE066
            elif inp.name == 'Roughness':
                inp.default_value = 0.15
            elif inp.name in ('Emission Color', 'Emission'):
                inp.default_value = (1.0, 0.88, 0.40, 1.0) # warm golden yellow
            elif inp.name == 'Emission Strength':
                inp.default_value = 0.0 # switches ON at Beat 4
        return mat

    # 3. Bright White Surface Foam / Meniscus Rim
    if name == "FoamWhite":
        for inp in bsdf.inputs:
            n = inp.name
            if n == 'Base Color':
                inp.default_value = (1.0, 1.0, 1.0, 1.0)
            elif n == 'Roughness':
                inp.default_value = 0.2
            elif n in ('Emission Color', 'Emission'):
                inp.default_value = (1.0, 1.0, 1.0, 1.0)
            elif n == 'Emission Strength':
                inp.default_value = 0.55
        return mat

    # 4. Vibrant Multi-Scale PBR Grass Material with Soft Subtle Bump
    if name == "GrassMat":
        tex_coord = tree.nodes.new('ShaderNodeTexCoord')
        noise = tree.nodes.new('ShaderNodeTexNoise')
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        bump = tree.nodes.new('ShaderNodeBump')
        ramp.color_ramp.elements[0].position = 0.25
        ramp.color_ramp.elements[0].color = (0.16, 0.62, 0.24, 1.0) # deep lush emerald green
        ramp.color_ramp.elements[1].position = 0.75
        ramp.color_ramp.elements[1].color = (0.28, 0.76, 0.35, 1.0) # sunny bright green highlight
        if 'Scale' in noise.inputs: noise.inputs['Scale'].default_value = 18.0
        if 'Detail' in noise.inputs: noise.inputs['Detail'].default_value = 3.0
        bump.inputs['Strength'].default_value = 0.15
        bump.inputs['Distance'].default_value = 0.04
        tree.links.new(tex_coord.outputs['Object'], noise.inputs['Vector'])
        tree.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
        tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        tree.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
        tree.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
        for inp in bsdf.inputs:
            if inp.name == 'Roughness': inp.default_value = 0.55
        return mat

    # 5. Photographic CC0 Soil Material (Poly Haven brown_mud_03 Diffuse + Normal + Roughness)
    if name in ("SoilPBR", "BedrockMat", "TopsoilMat", "ClaySoilMat"):
        repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        tex_dir = os.path.join(repo_root, "assets", "blender", "textures")
        soil_diff = os.path.join(tex_dir, "soil_diff_1k.jpg")
        soil_nor = os.path.join(tex_dir, "soil_nor_1k.jpg")
        soil_rough = os.path.join(tex_dir, "soil_rough_1k.jpg")

        if os.path.exists(soil_diff):
            tc = tree.nodes.new('ShaderNodeTexCoord')
            mapping = tree.nodes.new('ShaderNodeMapping')
            # Crisp, granular high-frequency earth scale (matching reference diorama depth)
            mapping.inputs['Scale'].default_value = (2.8, 2.8, 2.8)
            tree.links.new(tc.outputs['Object'], mapping.inputs['Vector'])

            img_diff = bpy.data.images.load(soil_diff, check_existing=True)
            node_diff = tree.nodes.new('ShaderNodeTexImage')
            node_diff.image = img_diff
            node_diff.extension = 'REPEAT'
            node_diff.projection = 'BOX'
            node_diff.projection_blend = 0.25
            tree.links.new(mapping.outputs['Vector'], node_diff.inputs['Vector'])

            # Vertical depth gradient: warm sunlit brown near surface (#6B472B) to deep dark earth at bottom (#2A180D)
            sep = tree.nodes.new('ShaderNodeSeparateXYZ')
            tree.links.new(tc.outputs['Object'], sep.inputs['Vector'])
            map_range = tree.nodes.new('ShaderNodeMapRange')
            map_range.inputs['From Min'].default_value = -4.5
            map_range.inputs['From Max'].default_value = 0.0
            map_range.inputs['To Min'].default_value = 0.0
            map_range.inputs['To Max'].default_value = 1.0
            tree.links.new(sep.outputs['Z'], map_range.inputs['Value'])

            grad_ramp = tree.nodes.new('ShaderNodeValToRGB')
            grad_ramp.color_ramp.elements[0].position = 0.0
            grad_ramp.color_ramp.elements[0].color = (0.165, 0.094, 0.051, 1.0) # #2A180D deep dark earth
            grad_ramp.color_ramp.elements[1].position = 1.0
            grad_ramp.color_ramp.elements[1].color = (0.420, 0.278, 0.169, 1.0) # #6B472B warm sunlit brown
            tree.links.new(map_range.outputs['Result'], grad_ramp.inputs['Fac'])

            # Mix vertical gradient with diffuse texture
            tint_mix = tree.nodes.new('ShaderNodeMix')
            tint_mix.data_type = 'RGBA'
            tint_mix.blend_type = 'MULTIPLY'
            tint_mix.inputs['Factor'].default_value = 0.82
            tree.links.new(grad_ramp.outputs['Color'], tint_mix.inputs[6])
            tree.links.new(node_diff.outputs['Color'], tint_mix.inputs[7])

            # Soft Ambient Occlusion contact shadow under dam & powerhouse slabs
            ao_node = tree.nodes.new('ShaderNodeAmbientOcclusion')
            ao_node.inputs['Distance'].default_value = 0.50
            ao_mix = tree.nodes.new('ShaderNodeMix')
            ao_mix.data_type = 'RGBA'
            ao_mix.blend_type = 'MULTIPLY'
            ao_mix.inputs['Factor'].default_value = 0.40
            tree.links.new(tint_mix.outputs[2], ao_mix.inputs[6])
            tree.links.new(ao_node.outputs['Color'], ao_mix.inputs[7])
            tree.links.new(ao_mix.outputs[2], bsdf.inputs['Base Color'])

            if os.path.exists(soil_rough):
                img_rough = bpy.data.images.load(soil_rough, check_existing=True)
                img_rough.colorspace_settings.name = 'Non-Color'
                node_rough = tree.nodes.new('ShaderNodeTexImage')
                node_rough.image = img_rough
                node_rough.extension = 'REPEAT'
                node_rough.projection = 'BOX'
                node_rough.projection_blend = 0.25
                tree.links.new(mapping.outputs['Vector'], node_rough.inputs['Vector'])
                for inp in bsdf.inputs:
                    if inp.name == 'Roughness':
                        tree.links.new(node_rough.outputs['Color'], inp)

            if os.path.exists(soil_nor):
                img_nor = bpy.data.images.load(soil_nor, check_existing=True)
                img_nor.colorspace_settings.name = 'Non-Color'
                node_nor = tree.nodes.new('ShaderNodeTexImage')
                node_nor.image = img_nor
                node_nor.extension = 'REPEAT'
                node_nor.projection = 'BOX'
                node_nor.projection_blend = 0.25
                norm_map = tree.nodes.new('ShaderNodeNormalMap')
                norm_map.inputs['Strength'].default_value = 2.40 # Deep tactile surface relief
                tree.links.new(mapping.outputs['Vector'], node_nor.inputs['Vector'])
                tree.links.new(node_nor.outputs['Color'], norm_map.inputs['Color'])

                # Multi-scale procedural rocky/clay noise bump for 3D earth cliff relief
                noise_bump = tree.nodes.new('ShaderNodeTexNoise')
                noise_bump.inputs['Scale'].default_value = 9.0
                noise_bump.inputs['Detail'].default_value = 3.5
                noise_bump.inputs['Roughness'].default_value = 0.65
                bump_node = tree.nodes.new('ShaderNodeBump')
                bump_node.inputs['Strength'].default_value = 0.35
                bump_node.inputs['Distance'].default_value = 0.08
                tree.links.new(mapping.outputs['Vector'], noise_bump.inputs['Vector'])
                tree.links.new(noise_bump.outputs['Fac'], bump_node.inputs['Height'])
                tree.links.new(norm_map.outputs['Normal'], bump_node.inputs['Normal'])
                tree.links.new(bump_node.outputs['Normal'], bsdf.inputs['Normal'])
            return mat

    # 6. Photographic CC0 Weathered Concrete Material (Poly Haven concrete_wall_008)
    if name in ("ConcreteDam", "ConcretePBR", "TowerConcrete"):
        repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        tex_dir = os.path.join(repo_root, "assets", "blender", "textures")
        conc_diff = os.path.join(tex_dir, "concrete_diff_1k.jpg")
        conc_nor = os.path.join(tex_dir, "concrete_nor_1k.jpg")
        conc_rough = os.path.join(tex_dir, "concrete_rough_1k.jpg")

        if os.path.exists(conc_diff):
            tc = tree.nodes.new('ShaderNodeTexCoord')
            mapping = tree.nodes.new('ShaderNodeMapping')
            mapping.inputs['Scale'].default_value = (1.2, 1.2, 1.2)
            tree.links.new(tc.outputs['Object'], mapping.inputs['Vector'])

            img_diff = bpy.data.images.load(conc_diff, check_existing=True)
            node_diff = tree.nodes.new('ShaderNodeTexImage')
            node_diff.image = img_diff
            node_diff.extension = 'REPEAT'
            node_diff.projection = 'BOX'
            node_diff.projection_blend = 0.20
            tree.links.new(mapping.outputs['Vector'], node_diff.inputs['Vector'])
            tree.links.new(node_diff.outputs['Color'], bsdf.inputs['Base Color'])

            if os.path.exists(conc_rough):
                img_rough = bpy.data.images.load(conc_rough, check_existing=True)
                img_rough.colorspace_settings.name = 'Non-Color'
                node_rough = tree.nodes.new('ShaderNodeTexImage')
                node_rough.image = img_rough
                node_rough.extension = 'REPEAT'
                node_rough.projection = 'BOX'
                node_rough.projection_blend = 0.20
                tree.links.new(mapping.outputs['Vector'], node_rough.inputs['Vector'])
                for inp in bsdf.inputs:
                    if inp.name == 'Roughness':
                        tree.links.new(node_rough.outputs['Color'], inp)

            if os.path.exists(conc_nor):
                img_nor = bpy.data.images.load(conc_nor, check_existing=True)
                img_nor.colorspace_settings.name = 'Non-Color'
                node_nor = tree.nodes.new('ShaderNodeTexImage')
                node_nor.image = img_nor
                node_nor.extension = 'REPEAT'
                node_nor.projection = 'BOX'
                node_nor.projection_blend = 0.20
                norm_map = tree.nodes.new('ShaderNodeNormalMap')
                norm_map.inputs['Strength'].default_value = 0.90
                tree.links.new(mapping.outputs['Vector'], node_nor.inputs['Vector'])
                tree.links.new(node_nor.outputs['Color'], norm_map.inputs['Color'])
                tree.links.new(norm_map.outputs['Normal'], bsdf.inputs['Normal'])
            return mat

    # 7. Crisp thick light-gray concrete cut rim (#E0E5EB)
    if name == "ConcreteCutRim":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.88, 0.90, 0.92, 1.0) # #E0E5EB
            elif inp.name == 'Roughness': inp.default_value = 0.28
            elif inp.name in ('Specular IOR Level', 'Specular'): inp.default_value = 0.75
        return mat

    # 8. Deep dark charcoal cutaway chamber interior wall (#171C24)
    if name == "ChamberDarkWall":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.08, 0.10, 0.13, 1.0) # #171C24
            elif inp.name == 'Roughness': inp.default_value = 0.72
        return mat

    # 9. Industrial Gunmetal Steel (#2E3540) for penstock pipe
    if name in ("GunmetalSteel", "PenstockSteel"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.18, 0.208, 0.251, 1.0) # #2E3540
            elif inp.name == 'Roughness': inp.default_value = 0.35
            elif inp.name == 'Metallic': inp.default_value = 0.85
        return mat

    # 10. Dark-Iron Flange Rings (#1F242B)
    if name in ("DarkIronFlange", "FlangeDark"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.122, 0.141, 0.169, 1.0) # #1F242B
            elif inp.name == 'Roughness': inp.default_value = 0.45
            elif inp.name == 'Metallic': inp.default_value = 0.85
        return mat

    # 11. Pelton Wheel Brass / Gold (#D4AF37 / #E5A93C)
    if name in ("PeltonGold", "TurbineBrass"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.898, 0.663, 0.235, 1.0) # #E5A93C
            elif inp.name == 'Roughness': inp.default_value = 0.18
            elif inp.name == 'Metallic': inp.default_value = 0.88
        return mat

    # 12. Bright Copper Stator Windings (#D97706) with warm energy glow
    if name in ("CopperCoil", "CopperWindings"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.851, 0.467, 0.024, 1.0) # #D97706
            elif inp.name == 'Roughness': inp.default_value = 0.22
            elif inp.name == 'Metallic': inp.default_value = 0.88
            elif inp.name in ('Emission Color', 'Emission'): inp.default_value = (0.95, 0.52, 0.05, 1.0)
            elif inp.name == 'Emission Strength': inp.default_value = 1.35
        return mat

    # 13. Slate-Blue Stator Housing (#34495E)
    if name in ("StatorSlateBlue", "StatorFrame"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.204, 0.286, 0.369, 1.0) # #34495E
            elif inp.name == 'Roughness': inp.default_value = 0.35
            elif inp.name == 'Metallic': inp.default_value = 0.82
        return mat

    # 14. Slotted Laminated Steel Rotor Core (#7F8C8D)
    if name in ("RotorLaminatedSteel", "TurbineSteel"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.498, 0.549, 0.553, 1.0) # #7F8C8D
            elif inp.name == 'Roughness': inp.default_value = 0.25
            elif inp.name == 'Metallic': inp.default_value = 0.90
        return mat

    # 15. Glazed Terracotta Ceramic Insulator Bushing (#8B3A2B)
    if name in ("CeramicBushing", "BushingCeramic"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.545, 0.227, 0.169, 1.0) # #8B3A2B
            elif inp.name == 'Roughness': inp.default_value = 0.12
            elif inp.name in ('Specular IOR Level', 'Specular'): inp.default_value = 0.90
        return mat

    # 16. Steel Lattice Transmission Tower (#708090)
    if name in ("LatticeSteel", "PylonSteel"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.439, 0.502, 0.565, 1.0) # #708090
            elif inp.name == 'Roughness': inp.default_value = 0.32
            elif inp.name == 'Metallic': inp.default_value = 0.88
        return mat

    # 17. Distant Mountain Haze (#3A4B5C)
    if name == "MountainHaze":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.227, 0.294, 0.361, 1.0) # #3A4B5C
            elif inp.name == 'Roughness': inp.default_value = 0.85
        return mat

    # 18. Dam Crest Asphalt Roadway (#2B2E33)
    if name == "DamRoadway":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.169, 0.180, 0.200, 1.0) # #2B2E33
            elif inp.name == 'Roughness': inp.default_value = 0.80
        return mat

    # 19. High-contrast safety-crimson / orange hero accent
    if name in ("TurbineHubCrimson", "IntakeCrimson"):
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.90, 0.22, 0.08, 1.0)
            elif inp.name == 'Roughness': inp.default_value = 0.22
            elif inp.name == 'Metallic': inp.default_value = 0.25
        return mat

    # 20. Polished mirror turbine runner blades
    if name == "TurbineBladeSteel":
        for inp in bsdf.inputs:
            if inp.name == 'Base Color': inp.default_value = (0.90, 0.92, 0.96, 1.0)
            elif inp.name == 'Roughness': inp.default_value = 0.12
            elif inp.name == 'Metallic': inp.default_value = 0.98
        return mat

    for inp in bsdf.inputs:
        n = inp.name
        if n == 'Base Color':
            inp.default_value = color
        elif n == 'Roughness':
            inp.default_value = roughness
        elif n == 'Metallic':
            inp.default_value = metallic
        elif n in ('Transmission Weight', 'Transmission'):
            inp.default_value = transmission
        elif n in ('Specular IOR Level', 'Specular'):
            inp.default_value = specular
        elif n in ('Emission Color', 'Emission') and emission:
            inp.default_value = emission
        elif n == 'Emission Strength' and emission:
            inp.default_value = emission_strength

    if transmission > 0.05:
        if hasattr(mat, 'blend_method'):
            try:
                mat.blend_method = 'BLEND'
            except Exception:
                pass
        if hasattr(mat, 'use_screen_refraction'):
            mat.use_screen_refraction = True

    return mat

def import_glb_asset(glb_name, name, location=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), rotation=(0.0, 0.0, 0.0), target_height=None, parent=None):
    """
    Imports a stylized CC0 .glb asset from assets/blender/models/<glb_name>,
    normalizes hierarchy under an Empty root, optionally normalizes mesh height
    to target_height (e.g. 2.4 units for house), sets scale/origin/location,
    and returns the root object.
    """
    repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    filename = glb_name if glb_name.endswith(".glb") else f"{glb_name}.glb"
    glb_path = os.path.join(repo_root, "assets", "blender", "models", filename)
    if not os.path.isfile(glb_path):
        print(f"[kit.py] GLB asset not found at {glb_path}, falling back to procedural generation...")
        return None

    existing_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glb_path)
    new_objs = [o for o in bpy.data.objects if o not in existing_objs]
    if not new_objs:
        return None

    # Calculate unscaled mesh height if target_height specified
    final_scale = list(scale)
    if target_height is not None and target_height > 0:
        mesh_objs = [o for o in new_objs if o.type == 'MESH']
        if mesh_objs:
            min_z = min(v[2] for o in mesh_objs for v in o.bound_box)
            max_z = max(v[2] for o in mesh_objs for v in o.bound_box)
            current_h = max_z - min_z
            if current_h > 0.01:
                factor = target_height / current_h
                final_scale = [s * factor for s in final_scale]

    root = bpy.data.objects.new(name, None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = location
    root.scale = tuple(final_scale)
    root.rotation_euler = rotation
    if parent:
        root.parent = parent

    for obj in new_objs:
        if obj.parent is None or obj.parent not in new_objs:
            obj.parent = root

    return root

def load_and_fit_glb(filepath, target_center=(0.0, 0.0, 0.0), max_box_size=(1.0, 1.0, 1.0), rotation_euler=(0.0, 0.0, 0.0), parent=None, name="FAL_Asset", override_material=None):
    """
    Imports an AI-generated or CC0 .glb asset from assets/glb_cache or assets/blender/models,
    packs all embedded textures (zero magenta/missing textures),
    computes its exact combined world bounding box, uniformly scales it to fit
    inside max_box_size with a 15% safety margin (factor = 0.85), and centers its pivot cleanly
    at target_center so it NEVER clips through any chamber wall, floor, or soil.
    """
    repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if not os.path.isabs(filepath):
        candidates = [
            os.path.join(repo_root, "assets", "glb_cache", filepath if filepath.endswith(".glb") else f"{filepath}.glb"),
            os.path.join(repo_root, "assets", "blender", "models", filepath if filepath.endswith(".glb") else f"{filepath}.glb"),
        ]
        resolved = next((c for c in candidates if os.path.isfile(c)), None)
        if resolved:
            filepath = resolved
        else:
            filepath = candidates[0]

    if not os.path.isfile(filepath):
        print(f"[kit.py:load_and_fit_glb] Asset not found at {filepath}, skipping...")
        return None

    existing_objs = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=filepath)
    new_objs = [o for o in bpy.data.objects if o not in existing_objs]
    if not new_objs:
        return None

    # Pack embedded textures
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass

    bpy.context.view_layer.update()

    mesh_objs = [o for o in new_objs if o.type == 'MESH']
    if not mesh_objs:
        mesh_objs = new_objs

    if override_material:
        for o in mesh_objs:
            if hasattr(o, "data") and hasattr(o.data, "materials"):
                o.data.materials.clear()
                o.data.materials.append(override_material)

    # Compute combined world bounding box across all meshes
    min_co = [float('inf'), float('inf'), float('inf')]
    max_co = [float('-inf'), float('-inf'), float('-inf')]

    for o in mesh_objs:
        for v in o.bound_box:
            world_v = o.matrix_world @ Vector(v)
            for axis in range(3):
                min_co[axis] = min(min_co[axis], world_v[axis])
                max_co[axis] = max(max_co[axis], world_v[axis])

    size_x = max(0.001, max_co[0] - min_co[0])
    size_y = max(0.001, max_co[1] - min_co[1])
    size_z = max(0.001, max_co[2] - min_co[2])

    center_x = (min_co[0] + max_co[0]) * 0.5
    center_y = (min_co[1] + max_co[1]) * 0.5
    center_z = (min_co[2] + max_co[2]) * 0.5

    # Uniform scale factor to fit inside max_box_size with 15% safety margin
    scale_x = (max_box_size[0] * 0.85) / size_x
    scale_y = (max_box_size[1] * 0.85) / size_y
    scale_z = (max_box_size[2] * 0.85) / size_z
    fit_scale = min(scale_x, scale_y, scale_z)

    # Create root object at target_center
    root = bpy.data.objects.new(name, None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = target_center
    root.rotation_euler = rotation_euler
    if parent:
        root.parent = parent

    # Reparent top-level new objects under root, centering their local pivot
    for obj in new_objs:
        if obj.parent is None or obj.parent not in new_objs:
            obj.location.x -= center_x
            obj.location.y -= center_y
            obj.location.z -= center_z
            obj.scale = (obj.scale.x * fit_scale, obj.scale.y * fit_scale, obj.scale.z * fit_scale)
            obj.parent = root

    print(f"[kit.py:load_and_fit_glb] Loaded {os.path.basename(filepath)}: center={target_center}, fit_scale={fit_scale:.4f}")
    return root

def validate_scene_textures_and_materials():
    """
    Blender-side pre-render validation:
    1. Checks every image in bpy.data.images; reloads or replaces if missing.
    2. Inspects every material in bpy.data.materials; if an image texture node
       has no valid image or has (0, 0) size, disconnects the link to Base Color
       and falls back to a clean stylized PBR color.
    3. Asserts zero bright-magenta (missing texture) artifacts can render.
    """
    repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    models_dir = os.path.join(repo_root, "assets", "blender", "models")
    colormap_fallback = os.path.join(models_dir, "Textures", "colormap.png")
    if not os.path.exists(colormap_fallback):
        colormap_fallback = os.path.join(models_dir, "colormap.png")

    for img in bpy.data.images:
        if img.size[0] == 0 or img.size[1] == 0 or not img.has_data:
            if os.path.exists(colormap_fallback):
                img.filepath = colormap_fallback
                try:
                    img.reload()
                except Exception:
                    pass

    # Inspect all materials
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        tree = mat.node_tree
        bsdf = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        for node in list(tree.nodes):
            if node.type == 'TEX_IMAGE':
                img = node.image
                is_invalid = img is None or img.size[0] == 0 or img.size[1] == 0 or not img.has_data
                if is_invalid:
                    print(f"[kit.py] Found invalid/missing texture on material '{mat.name}' (node '{node.name}'). Falling back to clean PBR color.")
                    for link in list(tree.links):
                        if link.from_node == node:
                            tree.links.remove(link)
                    if bsdf and 'Base Color' in bsdf.inputs:
                        # Clean warm stylized color fallback
                        bsdf.inputs['Base Color'].default_value = (0.85, 0.80, 0.74, 1.0)
                        if 'Roughness' in bsdf.inputs:
                            bsdf.inputs['Roughness'].default_value = 0.45

def add_beveled_box(name, location, dimensions, material=None, parent=None, collection=None):
    """Creates a stylized cube scaled to dimensions with beveled edges."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(scale=True)
    
    # Add subtle bevel modifier for soft stylized edges
    bevel = obj.modifiers.new(name="Bevel", type='BEVEL')
    min_dim = min(dimensions)
    bevel.width = max(0.01, min(0.05, min_dim * 0.1))
    bevel.segments = 2
    bevel.limit_method = 'ANGLE'
    bevel.angle_limit = math.radians(35)
    
    if material:
        obj.data.materials.append(material)
    if parent:
        obj.parent = parent
    return obj

def add_beveled_cylinder(name, location, radius, height, material=None, parent=None, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=radius, depth=height, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    for p in obj.data.polygons:
        p.use_smooth = True
    edge_split = obj.modifiers.new(name="EdgeSplit", type='EDGE_SPLIT')
    edge_split.split_angle = math.radians(35)
    bevel = obj.modifiers.new(name="Bevel", type='BEVEL')
    bevel.width = max(0.01, min(0.04, radius * 0.1))
    bevel.segments = 2
    if material:
        obj.data.materials.append(material)
    if parent:
        obj.parent = parent
    return obj

def build_environment(total_frames=900, engine='BLENDER_EEVEE', is_hydro=False):
    """Sets up vertical 9:16 1080x1920 30fps scene, warm daylight, clouds, and subterranean cutaway diorama."""
    scene = bpy.context.scene
    col = bpy.context.scene.collection.children[0]
    
    # Render settings
    scene.render.engine = engine
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    scene.render.fps = 30
    scene.frame_start = 1
    scene.frame_end = total_frames

    # EEVEE speed & sample settings (8 samples: crystal-clear clean diorama, ultra fast 30fps rendering)
    if hasattr(scene, 'eevee'):
        if hasattr(scene.eevee, 'taa_render_samples'):
            scene.eevee.taa_render_samples = 8
        if hasattr(scene.eevee, 'use_gtao'):
            scene.eevee.use_gtao = True
        if hasattr(scene.eevee, 'use_fast_gi'):
            scene.eevee.use_fast_gi = True
            try:
                scene.eevee.fast_gi_method = 'AMBIENT_OCCLUSION_ONLY'
            except Exception:
                pass
        if hasattr(scene.eevee, 'use_raytracing'):
            scene.eevee.use_raytracing = True
        if hasattr(scene.eevee, 'use_shadows'):
            scene.eevee.use_shadows = True
    
    # Color management: clean bright vibrant with medium high contrast
    scene.display_settings.display_device = 'sRGB'
    if hasattr(scene.view_settings, 'view_transform'):
        valid_views = [v.name for v in scene.view_settings.bl_rna.properties['view_transform'].enum_items]
        if 'AgX' in valid_views:
            scene.view_settings.view_transform = 'AgX'
        elif 'Filmic' in valid_views:
            scene.view_settings.view_transform = 'Filmic'
    if hasattr(scene.view_settings, 'look'):
        valid_looks = [l.name for l in scene.view_settings.bl_rna.properties['look'].enum_items]
        if 'AgX - Medium High Contrast' in valid_looks:
            scene.view_settings.look = 'AgX - Medium High Contrast'
        elif 'Medium High Contrast' in valid_looks:
            scene.view_settings.look = 'Medium High Contrast'

    # Sun Light (Key Light: warm golden daylight, driving crisp shadows & rich contrast)
    sun_data = bpy.data.lights.new(name="SunKey", type='SUN')
    sun_data.energy = 4.0
    sun_data.color = (1.0, 0.96, 0.90)
    sun_data.angle = math.radians(12) # crisp soft shadows
    sun_obj = bpy.data.objects.new(name="SunKey", object_data=sun_data)
    col.objects.link(sun_obj)
    sun_obj.location = (4.0, -8.0, 10.0)
    sun_obj.rotation_euler = (math.radians(52), math.radians(18), math.radians(-38))

    # Sky Fill Light (Soft cool blue ambient light)
    fill_data = bpy.data.lights.new(name="SkyFill", type='SUN')
    fill_data.energy = 1.6
    fill_data.color = (0.70, 0.85, 1.0)
    fill_obj = bpy.data.objects.new(name="SkyFill", object_data=fill_data)
    col.objects.link(fill_obj)
    fill_obj.location = (-6.0, 6.0, 8.0)
    fill_obj.rotation_euler = (math.radians(45), math.radians(-20), math.radians(140))

    # Subtle Rim Light (Back rim light for crisp diorama object contours)
    rim_data = bpy.data.lights.new(name="SunRim", type='SUN')
    rim_data.energy = 1.4
    rim_data.color = (1.0, 0.95, 0.90)
    rim_obj = bpy.data.objects.new(name="SunRim", object_data=rim_data)
    col.objects.link(rim_obj)
    rim_obj.location = (2.0, 8.0, 6.0)
    rim_obj.rotation_euler = (math.radians(-50), math.radians(20), math.radians(160))

    # World Sky Shader with Light Path Is Camera Ray (Poly Haven bright daytime sky HDRI + ambient fill control)
    world = bpy.context.scene.world
    if not world:
        world = bpy.data.worlds.new("World")
        bpy.context.scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()

    out = tree.nodes.new(type='ShaderNodeOutputWorld')
    repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    hdri_path = os.path.join(repo_root, "assets", "blender", "hdri", "kloofendal_48d_partly_cloudy_puresky_1k.hdr")

    light_path = tree.nodes.new(type='ShaderNodeLightPath')
    mix_shader = tree.nodes.new(type='ShaderNodeMixShader')

    # Visual HDRI background for camera rays (Strength = 1.0, bright vivid sky)
    bg_cam = tree.nodes.new(type='ShaderNodeBackground')
    bg_cam.inputs['Strength'].default_value = 1.0

    # Ambient lighting fill for scene (Strength = 0.45 so crisp warm Sun shadows still pop)
    bg_ambient = tree.nodes.new(type='ShaderNodeBackground')
    bg_ambient.inputs['Strength'].default_value = 0.45

    if os.path.exists(hdri_path):
        env_tex = tree.nodes.new(type='ShaderNodeTexEnvironment')
        env_tex.image = bpy.data.images.load(hdri_path)
        tex_coord = tree.nodes.new(type='ShaderNodeTexCoord')
        mapping = tree.nodes.new(type='ShaderNodeMapping')
        mapping.inputs['Rotation'].default_value = (0, 0, math.radians(110))
        tree.links.new(tex_coord.outputs['Generated'], mapping.inputs['Vector'])
        tree.links.new(mapping.outputs['Vector'], env_tex.inputs['Vector'])
        tree.links.new(env_tex.outputs['Color'], bg_cam.inputs['Color'])
        tree.links.new(env_tex.outputs['Color'], bg_ambient.inputs['Color'])
    else:
        bg_cam.inputs['Color'].default_value = (0.22, 0.68, 0.98, 1.0)
        bg_ambient.inputs['Color'].default_value = (0.75, 0.88, 1.0, 1.0)

    tree.links.new(light_path.outputs['Is Camera Ray'], mix_shader.inputs['Fac'])
    tree.links.new(bg_ambient.outputs['Background'], mix_shader.inputs[1])
    tree.links.new(bg_cam.outputs['Background'], mix_shader.inputs[2])
    tree.links.new(mix_shader.outputs['Shader'], out.inputs['Surface'])

    # Distant background: soft atmospheric sky horizon with gentle low rolling hills
    if is_hydro:
        mountain_mat = get_or_create_material("MountainHaze")
        # Soft low rolling horizon hill line at Y = 14.0 (zero paper-cutout triangular peaks)
        m_mesh = bpy.data.meshes.new("DistantHorizon_Mesh")
        x_pts = [-12.0, -8.0, -4.0, 0.0, 4.0, 8.0, 12.0]
        z_pts = [ 0.9,   1.3,  0.8,  1.2, 0.7, 1.1,  0.8]
        verts = []
        for y_coord in (14.0, 15.5):
            for xp, zp in zip(x_pts, z_pts):
                verts.append((xp, y_coord, zp))
            for xp in reversed(x_pts):
                verts.append((xp, y_coord, -1.5))
        n_pts = len(x_pts)
        faces = [
            tuple(range(2 * n_pts)),
            tuple(range(4 * n_pts - 1, 2 * n_pts - 1, -1))
        ]
        m_mesh.from_pydata(verts, [], faces)
        m_mesh.update()
        m_obj = bpy.data.objects.new("DistantHorizon_Ridge", m_mesh)
        col.objects.link(m_obj)
        m_mesh.materials.append(mountain_mat)
        if hasattr(m_obj, 'visible_shadow'):
            m_obj.visible_shadow = False
    else:
        hills_mat = get_or_create_material("HillsMat", color=(0.32, 0.64, 0.36, 1.0), roughness=0.65)
        for hi, (hx, hy, hz, hrx, hry, hrz) in enumerate([
            (-4.2, 3.8, 0.8, 4.2, 2.5, 1.8),
            (0.6, 4.2, 1.1, 4.6, 2.8, 2.1),
            (4.8, 3.9, 0.7, 4.0, 2.5, 1.6),
        ]):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1.0, location=(hx, hy, hz))
            hill = bpy.context.active_object
            hill.name = f"BgHill_{hi}"
            hill.scale = (hrx, hry, hrz)
            for p in hill.data.polygons:
                p.use_smooth = True
            hill.data.materials.append(hills_mat)
            if hasattr(hill, 'visible_shadow'):
                hill.visible_shadow = False

    # Soft background Kenney trees & fences behind the diorama (Y = +2.0 to +3.5)
    bg_props = [
        ("tree.glb", "BgTree_1", (-3.5, 2.8, 0.0), (1.1, 1.1, 1.1)),
        ("tree_oak.glb", "BgTree_2", (-1.2, 3.2, 0.0), (1.0, 1.0, 1.0)),
        ("tree.glb", "BgTree_3", (5.2, 2.8, 0.0), (1.2, 1.2, 1.2)),
    ]
    if not is_hydro:
        bg_props.extend([
            ("fence.glb", "BgFence_1", (1.2, 2.2, 0.0), (1.3, 1.3, 1.3)),
            ("fence.glb", "BgFence_2", (2.6, 2.2, 0.0), (1.3, 1.3, 1.3)),
        ])
    for mname, obj_name, loc, sc in bg_props:
        p_obj = import_glb_asset(mname, obj_name, location=loc, scale=sc)
        if p_obj:
            for child in [p_obj] + list(p_obj.children_recursive):
                if hasattr(child, 'visible_shadow'):
                    child.visible_shadow = False

    # Subterranean Cutaway Diorama Base (Full-Bleed 9:16)
    base_root = bpy.data.objects.new("DioramaBase", None)
    col.objects.link(base_root)

    grass_mat = get_or_create_material("GrassMat", color=(0.20, 0.68, 0.30, 1.0), roughness=0.55)
    soil_pbr_mat = get_or_create_material("SoilPBR")

    # 1. Surface Grass layer with gentle forward overhang lip (Z: -0.12 to 0.0)
    if is_hydro:
        # Grass on left mountain (x < -1.8) and right house lawn (x > 2.4)
        add_beveled_box("Layer_Grass_Left", (-5.4, 1.24, -0.06), (7.2, 2.76, 0.12), grass_mat, base_root)
        add_beveled_cylinder("Grass_OverhangLip_Left", (-5.4, -0.06, -0.06), radius=0.06, height=7.2, material=grass_mat, parent=base_root, rotation=(0, math.radians(90), 0))
        add_beveled_box("Layer_Grass_Right", (5.7, 1.24, -0.06), (6.6, 2.76, 0.12), grass_mat, base_root)
        add_beveled_cylinder("Grass_OverhangLip_Right", (5.7, -0.06, -0.06), radius=0.06, height=6.6, material=grass_mat, parent=base_root, rotation=(0, math.radians(90), 0))
        # Riverbank grass trim along downstream ground
        add_beveled_box("Riverbank_GrassTrim", (1.8, 1.10, -0.06), (1.4, 2.4, 0.12), grass_mat, base_root)

        # 2. Continuous SEAMLESS Subterranean PBR Soil Cross-Section:
        # ONE single monolithic sub-soil block (x: -9.0 to +9.0, z: -0.42 down to -20.0)
        # Eliminates ALL vertical seams under the dam, excavation, or powerhouse!
        add_beveled_box("Layer_Soil_ContinuousBase", (0.0, 1.3, -10.21), (18.0, 2.6, 19.58), soil_pbr_mat, base_root)
        # Top shoulder slabs up to surface (z = -0.42 to 0.0):
        # Left mountain shoulder (x: -9.0 to -1.8)
        add_beveled_box("Layer_Soil_LeftShoulder", (-5.4, 1.3, -0.21), (7.2, 2.6, 0.42), soil_pbr_mat, base_root)
        # Right lawn shoulder (x: 2.4 to 9.0)
        add_beveled_box("Layer_Soil_RightShoulder", (5.7, 1.3, -0.21), (6.6, 2.6, 0.42), soil_pbr_mat, base_root)
    else:
        add_beveled_box("Layer_Grass", (0.0, 1.24, -0.06), (18.0, 2.76, 0.12), grass_mat, base_root)
        add_beveled_cylinder("Grass_OverhangLip", (0.0, -0.06, -0.06), radius=0.06, height=18.0, material=grass_mat, parent=base_root, rotation=(0, math.radians(90), 0))
        add_beveled_box("Layer_ContinuousSoil", (0.0, 1.3, -10.06), (18.0, 2.6, 19.88), soil_pbr_mat, base_root)

    # Tactile low-poly embedded stones flush into the soil cross-section
    strata_rock_coords = [
        (-4.4, 0.0, -1.4, 0.35), (-3.2, 0.0, -1.8, 0.40), (-2.4, 0.0, -2.1, 0.30),
        (2.6, 0.0, -3.2, 0.35), (3.6, 0.0, -1.9, 0.38),
        (-0.4, 0.0, -4.5, 0.48), (3.0, 0.0, -4.8, 0.42), (-2.0, 0.0, -5.5, 0.52),
        (1.2, 0.0, -6.2, 0.48), (-1.0, 0.0, -7.0, 0.55), (2.2, 0.0, -7.8, 0.50)
    ]
    for ri, (rx, ry, rz, rscale) in enumerate(strata_rock_coords):
        if is_hydro and (-1.8 <= rx <= 2.4 and rz > -1.2):
            continue
        m_name = "rock_small.glb" if ri % 2 == 0 else "rock_large.glb"
        import_glb_asset(m_name, f"StrataRock_{ri}", location=(rx, ry, rz), scale=(rscale, 0.05, rscale), parent=base_root)

    # Natural rocks along the riverbank edge (keeping clear of transformer, pylon, and cables)
    if is_hydro:
        river_rocks = [
            ("rock_small.glb", "RiverRock_1", (1.45, 1.45, -0.36), 0.32),
            ("rock_large.glb", "RiverRock_2", (2.05, 1.55, -0.36), 0.38),
            ("rock_small.glb", "RiverRock_3", (2.55, 1.45, -0.36), 0.30),
        ]
        for rm, rname, rloc, rsc in river_rocks:
            import_glb_asset(rm, rname, location=rloc, scale=(rsc, rsc, rsc), parent=base_root)
    else:
        add_beveled_box("Layer_Grass", (0.0, 1.24, -0.06), (18.0, 2.76, 0.12), grass_mat, base_root)
        add_beveled_cylinder("Grass_OverhangLip", (0.0, -0.06, -0.06), radius=0.06, height=18.0, material=grass_mat, parent=base_root, rotation=(0, math.radians(90), 0))
        add_beveled_box("Layer_ContinuousSoil", (0.0, 1.3, -10.06), (18.0, 2.6, 19.88), soil_pbr_mat, base_root)

    # Tactile low-poly embedded stones flush into the soil cross-section
    strata_rock_coords = [
        (-4.4, 0.0, -1.4, 0.35), (-3.2, 0.0, -1.8, 0.40), (-2.4, 0.0, -2.1, 0.30),
        (2.6, 0.0, -3.2, 0.35), (3.6, 0.0, -1.9, 0.38),
        (-0.4, 0.0, -4.5, 0.48), (3.0, 0.0, -4.8, 0.42), (-2.0, 0.0, -5.5, 0.52),
        (1.2, 0.0, -6.2, 0.48), (-1.0, 0.0, -7.0, 0.55), (2.2, 0.0, -7.8, 0.50)
    ]
    for ri, (rx, ry, rz, rscale) in enumerate(strata_rock_coords):
        if is_hydro and (-1.8 <= rx <= 2.4 and rz > -1.2):
            continue
        m_name = "rock_small.glb" if ri % 2 == 0 else "rock_large.glb"
        import_glb_asset(m_name, f"StrataRock_{ri}", location=(rx, ry, rz), scale=(rscale, 0.05, rscale), parent=base_root)

    # Stylized grass tufts along front lip (only on left mountain and right house lawn, never in excavation)
    grass_tuft_mat = get_or_create_material("GrassTuftMat", color=(0.28, 0.78, 0.36, 1.0), roughness=0.5)
    tuft_xs = [-4.2, -2.8, 2.8, 4.4] if is_hydro else [-4.2, -2.8, -1.6, 0.2, 1.4, 2.8, 4.4]
    for ti, tx in enumerate(tuft_xs):
        add_beveled_box(f"GrassTuft_{ti}", (tx, -0.06, 0.04), (0.16, 0.06, 0.10), grass_tuft_mat, base_root)

    # Stylized low-poly trees and rounded bushes from CC0 .glb library
    tree_foliage_mat = get_or_create_material("TreeFoliage", color=(0.18, 0.62, 0.25, 1.0), roughness=0.45)
    tree_trunk_mat = get_or_create_material("TreeTrunk", color=(0.36, 0.22, 0.14, 1.0), roughness=0.6)
    bush_mat = get_or_create_material("BushGreen", color=(0.24, 0.70, 0.32, 1.0), roughness=0.5)

    def add_tree(tx, ty, tz, scale=1.0):
        t_obj = import_glb_asset("tree.glb", f"Tree_{tx}_{ty}", location=(tx, ty, tz), scale=(scale, scale, scale), parent=base_root)
        if not t_obj:
            t_obj = import_glb_asset("tree_oak.glb", f"Tree_{tx}_{ty}", location=(tx, ty, tz), scale=(scale, scale, scale), parent=base_root)

    def add_bush(bx, by, bz, scale=0.7):
        import_glb_asset("bush.glb", f"Bush_{bx}", location=(bx, by, bz), scale=(scale, scale, scale), parent=base_root)

    add_tree(-3.5, 1.6, 0.0, scale=1.1)
    if not is_hydro:
        add_tree(2.2, 1.8, 0.0, scale=1.25)
    add_bush(-1.4, 0.9, 0.0, scale=0.75)
    add_bush(5.3, 0.7, 0.0, scale=0.85)

    if not is_hydro:
        # Stepping stones to house entrance
        stepping_coords = [(4.15, -0.60, 0.015), (4.30, -0.75, 0.015), (4.45, -0.90, 0.015)]
        for si, spos in enumerate(stepping_coords):
            import_glb_asset("rock_small.glb", f"SteppingStone_{si}", location=spos, scale=(0.35, 0.04, 0.25), parent=base_root)

        # Organic Dark-Rock Subterranean Aquifer Cavern (Kenney cavern.glb rimmed with Kenney boulders)
        water_mat = get_or_create_material("AquiferWater", total_frames=total_frames)
        cavern_mesh = import_glb_asset("cavern.glb", "AquiferCavernMesh", location=(-3.8, 0.45, -3.6), scale=(2.8, 1.9, 2.8), parent=base_root)
        cavern_block = import_glb_asset("cavern_block.glb", "AquiferCavernBlock", location=(-3.8, 0.20, -3.6), scale=(2.6, 1.6, 2.6), parent=base_root)

        # Natural dark-rock arch rimmed with real Kenney boulders
        cavern_rim_rocks = [
            (-4.9, 0.0, -2.6, 0.55), (-4.3, 0.0, -2.4, 0.48), (-3.4, 0.0, -2.4, 0.52),
            (-2.7, 0.0, -2.6, 0.55), (-5.0, 0.0, -3.6, 0.65), (-2.6, 0.0, -3.6, 0.65),
            (-4.9, 0.0, -4.6, 0.70), (-2.7, 0.0, -4.6, 0.70)
        ]
        for c_i, (cx, cy, cz, cs) in enumerate(cavern_rim_rocks):
            m_name = "rock_large.glb" if c_i % 2 == 0 else "rock_small.glb"
            import_glb_asset(m_name, f"CavernRim_{c_i}", location=(cx, cy, cz), scale=(cs, 0.10, cs), parent=base_root)

        # Translucent glowing water pool nestled naturally inside the cavern
        add_beveled_box("AquiferWaterPool", (-3.8, 0.02, -3.8), (2.2, 0.32, 2.2), water_mat, base_root)

        # Crisp bright white foam rim at aquifer water surface
        foam_mat = get_or_create_material("FoamWhite")
        add_beveled_box("Aquifer_FoamRim", (-3.8, 0.02, -2.70), (2.24, 0.34, 0.04), foam_mat, base_root)

        # Aquifer well casing ring lining & strainer
        casing_mat = get_or_create_material("WellCasing", color=(0.42, 0.44, 0.48, 1.0), roughness=0.45, metallic=0.75)
        add_beveled_cylinder("WellCasing", (-3.8, 0.04, -2.4), radius=0.28, height=1.6, material=casing_mat, parent=base_root)
        add_beveled_cylinder("WellStrainer", (-3.8, 0.04, -3.5), radius=0.24, height=1.0, material=casing_mat, parent=base_root)

    return {"sun": sun_obj, "base": base_root}

def apply_spring_drop_animation(obj, start_frame, target_z=0.0):
    """Calm in-place ease-out reveal animation (NEVER falling from above)."""
    obj.animation_data_create()
    
    # Stay permanently anchored at target_z (zero vertical displacement/drop)
    obj.location.z = target_z
    obj.keyframe_insert("location", frame=1)
    
    # In-place ease-out pop-scale (0.001 -> 1.05 -> 1.0)
    obj.scale = (0.001, 0.001, 0.001)
    obj.keyframe_insert("scale", frame=max(1, start_frame - 1))
    
    # Frame start: begins pop-in
    obj.scale = (0.01, 0.01, 0.01)
    obj.keyframe_insert("scale", frame=start_frame)
    
    # Frame +8: Subtle overshoot (scale 1.05)
    obj.scale = (1.05, 1.05, 1.05)
    obj.keyframe_insert("scale", frame=start_frame + 8)
    
    # Frame +11: Settles cleanly at exact scale 1.0
    obj.scale = (1.0, 1.0, 1.0)
    obj.keyframe_insert("scale", frame=start_frame + 11)

    if obj.animation_data and obj.animation_data.action:
        set_keyframe_interpolation(obj.animation_data.action, 'BEZIER')

def add_house(x=3.8, y=0.0, z=0.0, start_frame=1):
    """Real Kenney suburban house .glb with gabled roof, chimney, doors, windows, and running kitchen tap."""
    col = bpy.context.scene.collection.children[0]
    water_mat = get_or_create_material("AquiferWater")
    foam_mat = get_or_create_material("FoamWhite")
    chrome_mat = get_or_create_material("ChromeSink", color=(0.92, 0.94, 0.96, 1.0), roughness=0.15, metallic=0.92)
    counter_mat = get_or_create_material("WoodCounter", color=(0.58, 0.38, 0.22, 1.0), roughness=0.35)
    steel_mat = get_or_create_material("TowerSteel", color=(0.42, 0.58, 0.72, 1.0), roughness=0.35, metallic=0.8)

    # Import genuine Kenney suburban house .glb cleanly seated on the grass (scale 2.2 for realistic diorama proportion)
    root = import_glb_asset("house.glb", "HouseRoot", location=(x, y, z), scale=(2.2, 2.2, 2.2))
    if not root:
        root = bpy.data.objects.new("HouseRoot", None)
        col.objects.link(root)
        root.location = (x, y, z)

    # Flanged foundation collar where the underground pipe riser cleanly enters into the house
    add_beveled_cylinder("HouseRiserCollar", (-0.2, 0.0, 0.06), radius=0.14, height=0.12, material=steel_mat, parent=root)

    # Outdoor / Kitchen counter and sink fixture cleanly connected to the riser
    add_beveled_box("Kitchen_Counter", (-0.4, 0.0, 0.45), (0.9, 0.55, 0.85), counter_mat, root)
    add_beveled_box("Kitchen_SinkBasin", (-0.4, 0.0, 0.88), (0.45, 0.38, 0.12), chrome_mat, root)

    # Curved Gooseneck Faucet / Tap (curves up from counter and points into sink)
    faucet_curve = bpy.data.curves.new("FaucetCurve", type='CURVE')
    faucet_curve.dimensions = '3D'
    faucet_curve.bevel_depth = 0.035
    faucet_curve.bevel_resolution = 4
    spline = faucet_curve.splines.new('BEZIER')
    spline.bezier_points.add(2)
    spline.bezier_points[0].co = (-0.4, 0.12, 0.88)
    spline.bezier_points[1].co = (-0.4, 0.12, 1.25)
    spline.bezier_points[2].co = (-0.4, 0.0, 1.15)
    for p in spline.bezier_points:
        p.handle_left_type = 'AUTO'
        p.handle_right_type = 'AUTO'
    faucet_obj = bpy.data.objects.new("Kitchen_FaucetTap", faucet_curve)
    faucet_curve.materials.append(chrome_mat)
    col.objects.link(faucet_obj)
    faucet_obj.parent = root

    # Tap Valve Handle
    add_beveled_box("Faucet_Handle", (-0.32, 0.12, 1.18), (0.08, 0.08, 0.04), chrome_mat, root)

    # Warm interior point light
    light_data = bpy.data.lights.new(name="KitchenInteriorLight", type='POINT')
    light_data.energy = 24.0
    light_data.color = (1.0, 0.93, 0.78)
    light_data.shadow_soft_size = 0.25
    light_obj = bpy.data.objects.new("KitchenInteriorLight", object_data=light_data)
    col.objects.link(light_obj)
    light_obj.location = (-0.4, 0.0, 1.5)
    light_obj.parent = root

    # Animated Water stream flowing from faucet into sink basin when connected
    faucet_water = add_beveled_cylinder("FaucetWaterStream", (-0.4, 0.0, 0.98), radius=0.025, height=0.25, material=water_mat, parent=root)
    faucet_water.scale = (0.0, 0.0, 0.0)
    faucet_water.keyframe_insert("scale", frame=max(1, start_frame + 16))
    faucet_water.scale = (1.0, 1.0, 1.0)
    faucet_water.keyframe_insert("scale", frame=start_frame + 24)

    # Sink Water Basin pool and bright white splash foam
    sink_water = add_beveled_box("Sink_WaterPool", (-0.4, 0.0, 0.84), (0.32, 0.26, 0.03), water_mat, root)
    sink_foam = add_beveled_box("Sink_FoamImpact", (-0.4, 0.0, 0.86), (0.16, 0.14, 0.02), foam_mat, root)
    for sf in (sink_water, sink_foam):
        sf.scale = (0.0, 0.0, 0.0)
        sf.keyframe_insert("scale", frame=max(1, start_frame + 18))
        sf.scale = (1.0, 1.0, 1.0)
        sf.keyframe_insert("scale", frame=start_frame + 26)

    # Drop-in animation for house
    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_water_tower(x=-0.5, y=0.0, z=0.0, start_frame=1):
    """Multi-part stylized water tower: concrete equipment pad, flanged base collar, truss legs, riser, tank, conical roof."""
    root = bpy.data.objects.new("WaterTowerRoot", None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = (x, y, z)

    steel_mat = get_or_create_material("TowerSteel", color=(0.42, 0.58, 0.72, 1.0), roughness=0.35, metallic=0.8)
    tank_mat = get_or_create_material("TowerTank", color=(0.88, 0.92, 0.96, 1.0), roughness=0.3, metallic=0.5)
    concrete_mat = get_or_create_material("TowerConcrete", color=(0.68, 0.70, 0.72, 1.0), roughness=0.7)
    accent_mat = get_or_create_material("TowerOrange", color=(0.95, 0.45, 0.15, 1.0), roughness=0.4)

    # 0. Solid Concrete Ground Equipment Pad
    add_beveled_box("TowerPad", (0.0, 0.0, 0.04), (2.2, 1.8, 0.08), concrete_mat, root)

    # 1. 4 Concrete Pier Footings
    leg_coords = [(-0.85, -0.65), (0.85, -0.65), (-0.85, 0.65), (0.85, 0.65)]
    for i, (lx, ly) in enumerate(leg_coords):
        add_beveled_box(f"TowerFooting_{i}", (lx, ly, 0.14), (0.35, 0.35, 0.25), concrete_mat, root)

    # 2. 4 Angled Steel Truss Legs (from footings up to tank base at Z=2.8)
    for i, (lx, ly) in enumerate(leg_coords):
        top_x = lx * 0.7
        top_y = ly * 0.7
        mid_x = (lx + top_x) / 2
        mid_y = (ly + top_y) / 2
        add_beveled_cylinder(f"TowerLeg_{i}", (mid_x, mid_y, 1.45), radius=0.07, height=2.65, material=steel_mat, parent=root)

    # 3. Horizontal and Diagonal Bracing Rings
    add_beveled_cylinder("TowerBraceRing_1", (0.0, 0.0, 1.0), radius=0.88, height=0.06, material=steel_mat, parent=root)
    add_beveled_cylinder("TowerBraceRing_2", (0.0, 0.0, 2.0), radius=0.72, height=0.06, material=steel_mat, parent=root)

    # 4. Central Riser Pipe cleanly anchored through flanged base collar on the ground pad
    add_beveled_cylinder("TowerBaseCollar", (0.0, 0.0, 0.06), radius=0.28, height=0.12, material=steel_mat, parent=root)
    add_beveled_cylinder("TowerCenterRiser", (0.0, 0.0, 1.4), radius=0.15, height=2.8, material=accent_mat, parent=root)

    # 5. Elevated Cylindrical Tank (Z: 2.8 to 4.4, Radius: 1.15)
    # Steel tank body shell (offset slightly back so front cutaway viewing window exposes interior)
    add_beveled_cylinder("TowerTankBody", (0.0, 0.12, 3.6), radius=1.15, height=1.6, material=tank_mat, parent=root)

    # Front Cutaway Viewing Window facing camera (-Y direction) so interior water is 100% visible
    window_mat = get_or_create_material("TowerGlass", color=(0.85, 0.95, 1.0, 0.4), roughness=0.08, transmission=0.85)
    add_beveled_box("Tower_FrontCutawayWindow", (0.0, -0.92, 3.6), (1.5, 0.06, 1.3), window_mat, root)
    add_beveled_box("Tower_WindowFrameTop", (0.0, -0.92, 4.30), (1.6, 0.08, 0.08), steel_mat, root)
    add_beveled_box("Tower_WindowFrameBottom", (0.0, -0.92, 2.90), (1.6, 0.08, 0.08), steel_mat, root)
    add_beveled_box("Tower_WindowFrameLeft", (-0.78, -0.92, 3.6), (0.08, 0.08, 1.4), steel_mat, root)
    add_beveled_box("Tower_WindowFrameRight", (0.78, -0.92, 3.6), (0.08, 0.08, 1.4), steel_mat, root)

    # Animated rising translucent glowing water level inside the tank (now clearly visible through front cutaway window!)
    water_mat = get_or_create_material("AquiferWater")
    water_level = add_beveled_cylinder("TowerWaterLevel", (0.0, 0.0, 3.55), radius=1.05, height=1.3, material=water_mat, parent=root)
    water_level.scale = (1.0, 1.0, 0.0)
    water_level.location.z = 2.9
    water_level.keyframe_insert("scale", frame=max(1, start_frame + 16))
    water_level.keyframe_insert("location", frame=max(1, start_frame + 16))
    water_level.scale = (1.0, 1.0, 1.0)
    water_level.location.z = 3.55
    water_level.keyframe_insert("scale", frame=start_frame + 45)
    water_level.keyframe_insert("location", frame=start_frame + 45)

    # Bright white surface foam / meniscus ring rising with water level
    foam_mat = get_or_create_material("FoamWhite")
    add_beveled_cylinder("Tower_WaterFoamRing", (0.0, 0.0, 0.64), radius=1.06, height=0.035, material=foam_mat, parent=water_level)

    # Tank Steel Support Ring & Ribs
    add_beveled_cylinder("TowerTankRing_Bottom", (0.0, 0.0, 2.85), radius=1.22, height=0.08, material=steel_mat, parent=root)
    add_beveled_cylinder("TowerTankRing_Top", (0.0, 0.0, 4.35), radius=1.22, height=0.08, material=steel_mat, parent=root)

    # 6. Conical Roof with Beacon
    bpy.ops.mesh.primitive_cone_add(radius1=1.25, radius2=0.0, depth=0.75, location=(0.0, 0.0, 4.8))
    roof = bpy.context.active_object
    roof.name = "TowerConicalRoof"
    roof.data.materials.append(steel_mat)
    roof.parent = root

    add_beveled_cylinder("TowerBeacon", (0.0, 0.0, 5.25), radius=0.06, height=0.2, material=accent_mat, parent=root)

    # 7. Side Access Ladder
    add_beveled_box("TowerLadder", (0.85, 0.0, 2.2), (0.08, 0.28, 4.2), steel_mat, root)

    # Spring bounce drop-in animation
    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_pump(x=-2.2, y=0.0, z=0.0, start_frame=1):
    """Stylized booster pump station with Kenney industrial pressure tank, motor fins, volute, and brass gauges."""
    root = bpy.data.objects.new("PumpRoot", None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = (x, y, z)

    motor_mat = get_or_create_material("PumpMotorTeal", color=(0.08, 0.58, 0.55, 1.0), roughness=0.35, metallic=0.6)
    casing_mat = get_or_create_material("PumpCastIron", color=(0.25, 0.28, 0.32, 1.0), roughness=0.4, metallic=0.7)
    brass_mat = get_or_create_material("PumpBrass", color=(0.88, 0.72, 0.22, 1.0), roughness=0.25, metallic=0.88)
    pad_mat = get_or_create_material("PumpPad", color=(0.65, 0.67, 0.70, 1.0), roughness=0.7)

    # Concrete Equipment Pad
    add_beveled_box("Pump_Pad", (0.0, 0.0, 0.08), (1.6, 1.0, 0.16), pad_mat, root)

    # Import genuine Kenney industrial pressure tank onto pad
    import_glb_asset("tank.glb", "PumpPressureTank", location=(-0.35, 0.0, 0.25), scale=(0.7, 0.7, 0.7), parent=root)

    # Cylindrical Electric Motor Housing (horizontal)
    add_beveled_cylinder("Pump_Motor", (0.05, 0.0, 0.48), radius=0.24, height=0.55, material=motor_mat, parent=root, rotation=(0, math.radians(90), 0))

    # Cooling Fins along motor
    for fi in range(3):
        fx = -0.05 + fi * 0.10
        add_beveled_cylinder(f"Pump_Fin_{fi}", (fx, 0.0, 0.48), radius=0.28, height=0.025, material=casing_mat, parent=root, rotation=(0, math.radians(90), 0))

    # Centrifugal Volute Impeller Housing
    add_beveled_cylinder("Pump_Volute", (0.42, 0.0, 0.48), radius=0.32, height=0.28, material=casing_mat, parent=root, rotation=(math.radians(90), 0, 0))

    # Suction and Discharge Flanged Necks
    add_beveled_cylinder("Pump_FlangeIn", (0.42, 0.0, 0.24), radius=0.16, height=0.16, material=casing_mat, parent=root)
    add_beveled_cylinder("Pump_FlangeOut", (0.42, 0.0, 0.76), radius=0.16, height=0.22, material=casing_mat, parent=root)

    # Brass Pressure Gauge with Dial Face
    add_beveled_cylinder("Pump_GaugeStem", (0.24, 0.0, 0.72), radius=0.025, height=0.20, material=brass_mat, parent=root)
    add_beveled_cylinder("Pump_GaugeDial", (0.24, 0.0, 0.86), radius=0.09, height=0.05, material=brass_mat, parent=root, rotation=(math.radians(90), 0, 0))

    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_valve(x=1.5, y=0.0, z=-1.2, start_frame=1):
    """Inline gate valve with bolted flanges, rising stem, and bright orange handwheel."""
    root = bpy.data.objects.new("ValveRoot", None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = (x, y, z)

    body_mat = get_or_create_material("ValveBody", color=(0.28, 0.32, 0.38, 1.0), roughness=0.45, metallic=0.7)
    wheel_mat = get_or_create_material("ValveOrangeWheel", color=(0.95, 0.40, 0.08, 1.0), roughness=0.35)
    stem_mat = get_or_create_material("ValveStem", color=(0.85, 0.88, 0.92, 1.0), roughness=0.2, metallic=0.9)

    # Main Valve Body (spherical / beveled junction)
    add_beveled_cylinder("Valve_Body", (0.0, 0.0, 0.0), radius=0.22, height=0.32, material=body_mat, parent=root, rotation=(0, math.radians(90), 0))
    # Bolted Flanges on both sides
    add_beveled_cylinder("Valve_FlangeL", (-0.18, 0.0, 0.0), radius=0.26, height=0.06, material=body_mat, parent=root, rotation=(0, math.radians(90), 0))
    add_beveled_cylinder("Valve_FlangeR", (0.18, 0.0, 0.0), radius=0.26, height=0.06, material=body_mat, parent=root, rotation=(0, math.radians(90), 0))

    # Valve Bonnet & Rising Stem
    add_beveled_cylinder("Valve_Bonnet", (0.0, 0.0, 0.22), radius=0.14, height=0.2, material=body_mat, parent=root)
    add_beveled_cylinder("Valve_Stem", (0.0, 0.0, 0.42), radius=0.04, height=0.35, material=stem_mat, parent=root)

    # Orange Spoke Handwheel (torus / ring with spokes)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.24, minor_radius=0.035, location=(0.0, 0.0, 0.58))
    wheel = bpy.context.active_object
    wheel.name = "Valve_Handwheel"
    wheel.data.materials.append(wheel_mat)
    wheel.parent = root

    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_hydrant(x=2.0, y=0.0, z=0.0, start_frame=1):
    """Bright red municipal fire hydrant with side nozzle caps and top bonnet."""
    root = import_glb_asset("hydrant.glb", "HydrantRoot", location=(x, y, z), scale=(1.0, 1.0, 1.0))
    if root:
        apply_spring_drop_animation(root, start_frame, target_z=z)
        return root

    # Procedural fallback
    root = bpy.data.objects.new("HydrantRoot", None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = (x, y, z)

    red_mat = get_or_create_material("HydrantRed", color=(0.88, 0.12, 0.12, 1.0), roughness=0.35, metallic=0.3)
    brass_mat = get_or_create_material("HydrantBrass", color=(0.88, 0.72, 0.22, 1.0), roughness=0.3, metallic=0.85)

    # Base flange
    add_beveled_cylinder("Hydrant_BaseFlange", (0.0, 0.0, 0.05), radius=0.22, height=0.1, material=red_mat, parent=root)
    # Barrel body
    add_beveled_cylinder("Hydrant_Barrel", (0.0, 0.0, 0.45), radius=0.16, height=0.75, material=red_mat, parent=root)
    # Top bonnet & pentagon operating nut
    add_beveled_cylinder("Hydrant_Bonnet", (0.0, 0.0, 0.88), radius=0.18, height=0.14, material=red_mat, parent=root)
    add_beveled_cylinder("Hydrant_Nut", (0.0, 0.0, 0.98), radius=0.06, height=0.1, material=brass_mat, parent=root)

    # Side hose nozzle caps
    add_beveled_cylinder("Hydrant_NozzleL", (-0.18, 0.0, 0.52), radius=0.08, height=0.12, material=brass_mat, parent=root, rotation=(0, math.radians(90), 0))
    add_beveled_cylinder("Hydrant_NozzleR", (0.18, 0.0, 0.52), radius=0.08, height=0.12, material=brass_mat, parent=root, rotation=(0, math.radians(90), 0))

    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_flanged_t_collar(x=2.0, y=0.0, z=-1.2, start_frame=1):
    """Flanged T-fitting collar eliminating coplanar Z-fighting at hydrant riser / main pipe junction."""
    root = bpy.data.objects.new("T_Collar_Root", None)
    col = bpy.context.scene.collection.children[0]
    col.objects.link(root)
    root.location = (x, y, z)

    collar_mat = get_or_create_material("CollarCastIron", color=(0.28, 0.32, 0.38, 1.0), roughness=0.4, metallic=0.75)
    flange_mat = get_or_create_material("FlangeDark", color=(0.32, 0.36, 0.42, 1.0), roughness=0.4, metallic=0.85)

    # Horizontal sleeve cylinder along X encasing horizontal distribution main (radius 0.13 > 0.095 pipe)
    add_beveled_cylinder("T_Collar_HorizSleeve", (0.0, 0.0, 0.0), radius=0.135, height=0.44, material=collar_mat, parent=root, rotation=(0, math.radians(90), 0))
    # Vertical neck collar along Z encasing hydrant riser (radius 0.115 > 0.075 pipe)
    add_beveled_cylinder("T_Collar_VertNeck", (0.0, 0.0, 0.10), radius=0.115, height=0.22, material=collar_mat, parent=root)
    # 3 Flanged bolted rings at ends of T
    add_beveled_cylinder("T_Flange_L", (-0.20, 0.0, 0.0), radius=0.165, height=0.05, material=flange_mat, parent=root, rotation=(0, math.radians(90), 0))
    add_beveled_cylinder("T_Flange_R", (0.20, 0.0, 0.0), radius=0.165, height=0.05, material=flange_mat, parent=root, rotation=(0, math.radians(90), 0))
    add_beveled_cylinder("T_Flange_Top", (0.0, 0.0, 0.20), radius=0.150, height=0.05, material=flange_mat, parent=root)

    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_pipe_path(name, points, radius=0.09, start_frame=1, end_frame=30, material_name="PipeMetallic"):
    """
    Creates a 3D Bézier open-front half-cutaway dark metallic pipe channel with smooth elbows and flange rings.
    Zero glass noise / TV static: provides an open, crisp metallic cradle exposing the glowing cyan water stream.
    """
    col = bpy.context.scene.collection.children[0]
    curve_data = bpy.data.curves.new(f"{name}_Curve", type='CURVE')
    curve_data.dimensions = '3D'
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 6
    curve_data.fill_mode = 'HALF'  # open-front half-cutaway metallic channel

    spline = curve_data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.bezier_points[i].co = Vector(pt)
        spline.bezier_points[i].handle_left_type = 'AUTO'
        spline.bezier_points[i].handle_right_type = 'AUTO'

    curve_obj = bpy.data.objects.new(name, curve_data)
    metal_mat = get_or_create_material(
        material_name if material_name != "PipeClearGlass" else "PipeMetallic",
        color=(0.20, 0.23, 0.28, 1.0),
        roughness=0.25,
        metallic=0.92
    )
    curve_data.materials.append(metal_mat)
    col.objects.link(curve_obj)

    # Extrusion keyframes: 0.0 -> 1.0
    curve_data.bevel_factor_end = 0.0
    curve_data.keyframe_insert(data_path='bevel_factor_end', frame=max(1, start_frame))
    curve_data.bevel_factor_end = 1.0
    curve_data.keyframe_insert(data_path='bevel_factor_end', frame=max(start_frame + 1, end_frame))

    if curve_data.animation_data and curve_data.animation_data.action:
        set_keyframe_interpolation(curve_data.animation_data.action, 'BEZIER')

    # Add small aesthetic flange rings at interior joints
    flange_mat = get_or_create_material("FlangeDark", color=(0.32, 0.36, 0.42, 1.0), roughness=0.4, metallic=0.85)
    for i in range(1, len(points) - 1):
        pt = points[i]
        flange = add_beveled_cylinder(f"{name}_Flange_{i}", pt, radius=radius * 1.35, height=radius * 0.6, material=flange_mat, parent=curve_obj)
        progress_frame = int(start_frame + (end_frame - start_frame) * (i / (len(points) - 1)))
        flange.scale = (0, 0, 0)
        flange.keyframe_insert("scale", frame=max(1, progress_frame - 1))
        flange.scale = (1, 1, 1)
        flange.keyframe_insert("scale", frame=progress_frame + 4)

    return curve_obj

def add_water_flow(name, points, radius=0.075, start_frame=90, total_frames=900):
    """
    Animated bright glossy cyan water core (#18B8FF) with scrolling bright white/aqua flow streaks and bubbles.
    Travels snugly inside the open-front metallic pipe channel with zero misalignment and zero glass noise.
    """
    col = bpy.context.scene.collection.children[0]
    water_curve_data = bpy.data.curves.new(f"{name}_FlowCurve", type='CURVE')
    water_curve_data.dimensions = '3D'
    water_curve_data.bevel_depth = radius
    water_curve_data.bevel_resolution = 6
    water_curve_data.fill_mode = 'FULL'

    spline = water_curve_data.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, pt in enumerate(points):
        spline.bezier_points[i].co = Vector(pt)
        spline.bezier_points[i].handle_left_type = 'AUTO'
        spline.bezier_points[i].handle_right_type = 'AUTO'

    water_obj = bpy.data.objects.new(f"{name}_FlowObj", water_curve_data)
    water_flow_mat = get_or_create_material("PipeFlowWater", total_frames=total_frames)
    water_curve_data.materials.append(water_flow_mat)
    col.objects.link(water_obj)

    # Initial flow fill animation from 0.0 to 1.0
    fill_end_frame = min(total_frames, start_frame + 28)
    water_curve_data.bevel_factor_end = 0.0
    water_curve_data.keyframe_insert(data_path='bevel_factor_end', frame=max(1, start_frame))
    water_curve_data.bevel_factor_end = 1.0
    water_curve_data.keyframe_insert(data_path='bevel_factor_end', frame=fill_end_frame)

    if water_curve_data.animation_data and water_curve_data.animation_data.action:
        set_keyframe_interpolation(water_curve_data.animation_data.action, 'BEZIER')

    return water_obj

def add_cutaway_chamber(name, location, dimensions, wall_thickness=0.18, concrete_mat=None, dark_interior_mat=None, rim_mat=None, parent=None, has_left_wall=True):
    """
    Creates an open-front (-Y) architectural cutaway chamber:
    - Back wall, ceiling, floor, left and right walls in deep dark charcoal (#222830).
    - Exterior structure in weathered concrete PBR.
    - Crisp thick light-gray cut rim (#D2D6DC) framing the rectangular cutaway aperture.
    - Front face (-Y) is fully open to camera.
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new(name, None)
    col.objects.link(root)
    root.location = location
    if parent:
        root.parent = parent

    cx, cy, cz = 0.0, 0.0, 0.0
    w, d, h = dimensions
    t = wall_thickness

    # Back interior wall (deep dark charcoal #222830)
    add_beveled_box(f"{name}_BackWall", (cx, cy + d/2 + t/2, cz), (w + 2*t, t, h + 2*t), dark_interior_mat, root)
    # Left interior wall (if closed)
    if has_left_wall:
        add_beveled_box(f"{name}_LeftWall", (cx - w/2 - t/2, cy, cz), (t, d, h + 2*t), dark_interior_mat, root)
    # Right interior wall
    add_beveled_box(f"{name}_RightWall", (cx + w/2 + t/2, cy, cz), (t, d, h + 2*t), dark_interior_mat, root)
    # Top ceiling
    add_beveled_box(f"{name}_Ceiling", (cx, cy, cz + h/2 + t/2), (w, d, t), dark_interior_mat, root)
    # Bottom floor
    add_beveled_box(f"{name}_Floor", (cx, cy, cz - h/2 - t/2), (w, d, t), dark_interior_mat, root)

    # Crisp thick light-gray cut rim (#D2D6DC) framing the open front face
    rim_y = cy - d/2
    if has_left_wall:
        add_beveled_box(f"{name}_RimL", (cx - w/2 - t/2, rim_y, cz), (t, 0.05, h + 2*t), rim_mat, root)
    add_beveled_box(f"{name}_RimR", (cx + w/2 + t/2, rim_y, cz), (t, 0.05, h + 2*t), rim_mat, root)
    add_beveled_box(f"{name}_RimT", (cx, rim_y, cz + h/2 + t/2), (w, 0.05, t), rim_mat, root)
    add_beveled_box(f"{name}_RimB", (cx, rim_y, cz - h/2 - t/2), (w, 0.05, t), rim_mat, root)

    return root

def add_hydro_dam(x=-1.5, y=0.0, z=0.0, start_frame=1, total_frames=900):
    """
    Classic sloped concrete gravity dam trapezoid (wider base, narrower crest with road/guardrails)
    + deep clear blue reservoir + open sliced intake gate in concrete wall (ZERO fake white boxes or rooftop crates).
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new("Dam_Root", None)
    col.objects.link(root)
    root.location = (x, y, z)

    concrete_mat = get_or_create_material("ConcreteDam")
    dark_mat = get_or_create_material("ChamberDarkWall")
    rim_mat = get_or_create_material("ConcreteCutRim")
    road_mat = get_or_create_material("DamRoadway")
    water_mat = get_or_create_material("AquiferWater", total_frames=total_frames)
    foam_mat = get_or_create_material("FoamWhite")
    gate_mat = get_or_create_material("IntakeCrimson")
    steel_mat = get_or_create_material("TrashRackSteel", color=(0.82, 0.86, 0.90, 1.0), roughness=0.22, metallic=0.95)

    # 1. Classic trapezoidal concrete gravity dam:
    # Upstream vertical face at x = -0.3 (relative to root at -1.5 -> world x = -1.8)
    # Downstream face slopes down to x = 1.0 (world x = -0.5)
    # Foundation extends down to z = -0.35 inside excavation zone
    dam_mesh = bpy.data.meshes.new("Dam_TrapezoidMesh")
    # Vertices for trapezoidal prism (extruded along Y from 0.0 to 2.2)
    verts = [
        (-0.3, 0.0, -0.35), (1.0, 0.0, -0.35), (0.3, 0.0, 3.6), (-0.3, 0.0, 3.6),
        (-0.3, 2.2, -0.35), (1.0, 2.2, -0.35), (0.3, 2.2, 3.6), (-0.3, 2.2, 3.6),
    ]
    faces = [
        (0, 1, 2, 3), # front face (-Y)
        (7, 6, 5, 4), # back face (+Y)
        (0, 4, 7, 3), # upstream vertical face
        (1, 5, 6, 2), # downstream sloped face
        (3, 2, 6, 7), # top crest
        (0, 1, 5, 4), # bottom base
    ]
    dam_mesh.from_pydata(verts, [], faces)
    dam_mesh.update()
    dam_obj = bpy.data.objects.new("Dam_GravityBody", dam_mesh)
    col.objects.link(dam_obj)
    dam_obj.parent = root
    dam_mesh.materials.append(concrete_mat)

    # 2. Dam crest roadway & safety parapets (world z = 3.6)
    add_beveled_box("Dam_CrestRoad", (0.0, 1.1, 3.62), (0.62, 2.2, 0.04), road_mat, root)
    add_beveled_box("Dam_Parapet_Upstream", (-0.31, 1.1, 3.75), (0.06, 2.2, 0.24), rim_mat, root)
    add_beveled_box("Dam_Parapet_Downstream", (0.31, 1.1, 3.75), (0.06, 2.2, 0.24), rim_mat, root)

    # 3. Upstream Reservoir Water Body (rises to Z = 2.8 behind dam wall, flush at y = 0.02)
    water_pool = add_beveled_box("Reservoir_WaterPool", (-3.3, 1.1, 1.4), (6.0, 2.2, 2.8), water_mat, root)
    # Water surface foam line along dam upstream face
    add_beveled_box("Reservoir_FoamCrest", (-0.32, 0.05, 2.78), (0.08, 0.1, 0.04), foam_mat, root)

    # 4. Sliced open full-width horizontal water intake tunnel carved all the way through concrete dam (x: -0.65 to 1.05, z = 1.50):
    cyan_water_mat = get_or_create_material("PenstockCyanWater", total_frames=total_frames)
    add_beveled_box("Tunnel_Ceiling", (0.20, 0.25, 1.74), (1.70, 0.50, 0.08), concrete_mat, root)
    add_beveled_box("Tunnel_Floor", (0.20, 0.25, 1.26), (1.70, 0.50, 0.08), concrete_mat, root)
    add_beveled_box("Tunnel_BackWall", (0.20, 0.48, 1.50), (1.70, 0.06, 0.40), dark_mat, root)
    add_beveled_box("Tunnel_RimTop", (0.20, -0.01, 1.76), (1.72, 0.05, 0.05), rim_mat, root)
    add_beveled_box("Tunnel_RimBottom", (0.20, -0.01, 1.24), (1.72, 0.05, 0.05), rim_mat, root)
    add_beveled_box("Tunnel_WaterStream", (0.20, 0.20, 1.42), (1.70, 0.38, 0.24), cyan_water_mat, root)
    for bi in range(5):
        add_beveled_cylinder(f"Intake_Bar_{bi}", (-0.28, 0.06 + bi * 0.07, 1.50), radius=0.018, height=0.38, material=steel_mat, parent=root)

    # Water rise animation
    water_pool.scale = (1.0, 1.0, 0.2)
    water_pool.keyframe_insert("scale", frame=max(1, start_frame))
    water_pool.scale = (1.0, 1.0, 1.0)
    water_pool.keyframe_insert("scale", frame=min(total_frames, start_frame + 35))
    if water_pool.animation_data and water_pool.animation_data.action:
        set_keyframe_interpolation(water_pool.animation_data.action, 'BEZIER')

    # Dam is permanently anchored in place from frame 1 (zero vertical drop)
    return root

def add_trash_rack(x=-1.75, y=0.0, z=2.2, start_frame=1):
    """
    Heavy steel trash rack grate bolted onto the upstream face to stop floating debris + prominent intake gate tower.
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new("TrashRack_Root", None)
    col.objects.link(root)
    root.location = (x, y, z)

    steel_mat = get_or_create_material("TrashRackSteel", color=(0.78, 0.84, 0.90, 1.0), roughness=0.22, metallic=0.95)
    frame_mat = get_or_create_material("TrashRackFrame", color=(0.28, 0.32, 0.38, 1.0), roughness=0.35, metallic=0.85)
    gate_mat = get_or_create_material("IntakeCrimson")
    boom_mat = get_or_create_material("DebrisBoomOrange", color=(0.98, 0.48, 0.10, 1.0), roughness=0.4)

    # 1. Outer perimeter mounting frame at front cutaway face
    add_beveled_box("TrashRack_Frame", (0.0, -0.08, 0.0), (0.28, 0.35, 1.35), frame_mat, root)

    # 2. Six vertical bright galvanized steel bar grates (bold, unmistakable)
    for bi in range(6):
        by = -0.18 + bi * 0.07
        add_beveled_cylinder(f"RackBar_{bi}", (0.10, by, 0.0), radius=0.022, height=1.25, material=steel_mat, parent=root)

    # 3. Horizontal tie bars
    for ti in (-0.45, 0.0, 0.45):
        add_beveled_cylinder(f"TieBar_{ti}", (0.10, -0.05, ti), radius=0.022, height=0.55, material=steel_mat, parent=root, rotation=(0, math.radians(90), 0))

    # 4. Prominent Intake Gate Hoist Gantry & Control House on dam crest (bold silhouette)
    add_beveled_box("IntakeGate_Tower", (0.28, 0.1, 1.85), (0.75, 1.1, 0.95), gate_mat, root)
    add_beveled_box("IntakeGate_Roof", (0.28, 0.1, 2.38), (0.90, 1.25, 0.14), frame_mat, root)
    add_beveled_cylinder("Gate_StemRod", (0.28, 0.1, 0.95), radius=0.045, height=1.5, material=steel_mat, parent=root)
    add_beveled_cylinder("Gate_HoistDrum", (0.28, 0.1, 1.85), radius=0.18, height=0.8, material=steel_mat, parent=root, rotation=(0, math.radians(90), 0))

    # 5. Floating orange debris log-boom along reservoir water line
    add_beveled_cylinder("Debris_Boom", (-0.85, 0.2, 0.72), radius=0.085, height=1.8, material=boom_mat, parent=root, rotation=(0, math.radians(90), 0))

    apply_spring_drop_animation(root, start_frame, target_z=z)
    return root

def add_penstock_tunnel(x=-0.5, y=0.0, z=1.2, start_frame=1):
    """
    Sliced-open diagonal penstock pressure channel in dark gunmetal steel (#2E3540)
    with bottom/back U-channel only (front -Y completely open), 3 dark-iron flange brackets (#1F242B),
    and deep bright cyan-blue water core (#0096FF) connecting seamlessly into turbine chamber.
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new("Penstock_Root", None)
    col.objects.link(root)
    root.location = (x, y, z)

    gunmetal_mat = get_or_create_material("GunmetalSteel")
    flange_mat = get_or_create_material("DarkIronFlange")
    concrete_mat = get_or_create_material("ConcreteDam")
    cyan_water_mat = get_or_create_material("PenstockCyanWater")

    # Slope parameters: from dam tunnel exit [-0.50, 0.35, 0.30] to turbine runner outer blades [0.96, 0.55, -0.68]
    p_start = Vector((-0.50, 0.35, 0.30))
    p_end = Vector((0.96, 0.55, -0.68))
    vec = p_end - p_start
    length = vec.length
    mid = (p_start + p_end) * 0.5
    pitch_angle = math.atan2(vec.z, vec.x)
    yaw_angle = math.atan2(vec.y, vec.x)
    rot_slope = (0, -pitch_angle + math.pi/2, yaw_angle)

    # 1. Sleek concrete support pier saddles positioned strictly underneath the sloping pipe
    s1 = p_start + vec * 0.35
    add_beveled_box("Penstock_Saddle_1", (s1.x, s1.y + 0.08, s1.z - 0.30), (0.22, 0.30, 0.26), concrete_mat, root)
    s2 = p_start + vec * 0.75
    add_beveled_box("Penstock_Saddle_2", (s2.x, s2.y + 0.08, s2.z - 0.30), (0.22, 0.30, 0.26), concrete_mat, root)

    # 2. Dark gunmetal steel U-channel cradle on bottom and back ONLY (#2E3540)
    add_beveled_cylinder("Penstock_TroughCradle", (mid.x, mid.y + 0.06, mid.z), radius=0.16, height=length, material=gunmetal_mat, parent=root, rotation=rot_slope)

    # 3. 3 Bold dark-iron flange brackets along the slope
    for fi, frac in enumerate([0.22, 0.50, 0.78]):
        f_pos = p_start + vec * frac
        add_beveled_cylinder(f"Penstock_Flange_{fi}", (f_pos.x, f_pos.y + 0.04, f_pos.z), radius=0.19, height=0.06, material=flange_mat, parent=root, rotation=rot_slope)

    # 4. Deep bright cyan-blue water core (#1AA3E8, semi-translucent) positioned forward facing camera
    add_beveled_cylinder("Penstock_WaterCore", (mid.x, mid.y - 0.02, mid.z), radius=0.13, height=length * 1.02, material=cyan_water_mat, parent=root, rotation=rot_slope)

    # 5. Small animated white foam/bubble spheres moving along penstock flow path
    foam_mat = get_or_create_material("FoamWhite")
    for bi in range(8):
        frac = 0.08 + bi * 0.11
        b_pos = p_start + vec * frac + Vector((0.0, -0.02, 0.0))
        b_obj = add_beveled_box(f"Penstock_Bubble_{bi}", (b_pos.x, b_pos.y, b_pos.z), (0.050, 0.050, 0.050), foam_mat, root)
        b_obj.location = b_pos
        b_obj.keyframe_insert("location", frame=1)
        b_obj.location = b_pos + vec * 0.10
        b_obj.keyframe_insert("location", frame=45)
        b_obj.location = b_pos
        b_obj.keyframe_insert("location", frame=90)
        if b_obj.animation_data and b_obj.animation_data.action:
            set_keyframe_interpolation(b_obj.animation_data.action, 'LINEAR')

    # Calm in-place reveal (zero vertical drop from sky)
    if start_frame > 1:
        root.scale = (0.001, 0.001, 0.001)
        root.keyframe_insert("scale", frame=max(1, start_frame - 1))
        root.scale = (1.05, 1.05, 1.05)
        root.keyframe_insert("scale", frame=start_frame + 7)
        root.scale = (1.0, 1.0, 1.0)
        root.keyframe_insert("scale", frame=start_frame + 10)
        if root.animation_data and root.animation_data.action:
            set_keyframe_interpolation(root.animation_data.action, 'BEZIER')
    return root

def add_hydro_turbine(x=0.8, y=0.0, z=0.3, start_frame=1, total_frames=900):
    """
    Open-front powerhouse cutaway chamber with large 8-blade brass/gold Pelton runner wheel (radius filling ~65% of chamber),
    water jet hitting curved blades, thick polished steel vertical drive shaft running straight up through concrete collar,
    and tailrace discharge channel.
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new("Turbine_Root", None)
    col.objects.link(root)
    root.location = (x, y, z)

    concrete_mat = get_or_create_material("ConcreteDam")
    dark_mat = get_or_create_material("ChamberDarkWall")
    rim_mat = get_or_create_material("ConcreteCutRim")
    gold_mat = get_or_create_material("PeltonGold")
    gunmetal_mat = get_or_create_material("GunmetalSteel")
    shaft_mat = get_or_create_material("ChromeSink", color=(0.95, 0.95, 0.98, 1.0), roughness=0.10, metallic=0.98)
    water_mat = get_or_create_material("AquiferWater")
    flow_mat = get_or_create_material("PipeFlowWater")

    # 1. Clean cutaway chamber: concrete slab floor, dark interior (#171C24), #E0E5EB rim
    # Pit sits at x: [-0.7, 0.7], y: [0.0, 1.3], z: [-0.65, 0.75] (height = 1.4m)
    # Extended floor slab supporting full tailrace basin
    add_beveled_box("Turbine_FloorSlab", (0.35, 0.65, -0.72), (2.20, 1.30, 0.14), concrete_mat, root)
    # Ceiling slab with circular collar opening for drive shaft (z = 0.75 -> world z = 1.05)
    add_beveled_box("Turbine_CeilingSlab", (0.0, 0.65, 0.82), (1.50, 1.30, 0.14), concrete_mat, root)
    # Back interior wall in deep dark charcoal
    add_beveled_box("Turbine_BackWall", (0.0, 1.32, 0.05), (1.50, 0.06, 1.42), dark_mat, root)
    # Right interior wall
    add_beveled_box("Turbine_RightWall", (0.76, 0.65, 0.05), (0.06, 1.30, 1.42), dark_mat, root)
    # Left interior wall with open aperture for incoming penstock water stream
    add_beveled_box("Turbine_LeftWall_Up", (-0.76, 0.65, 0.58), (0.06, 1.30, 0.34), dark_mat, root)
    add_beveled_box("Turbine_LeftWall_Down", (-0.76, 0.65, -0.45), (0.06, 1.30, 0.40), dark_mat, root)
    # Front aperture rims (#E0E5EB) framing the cutaway view
    add_beveled_box("Turbine_RimTop", (0.0, -0.01, 0.77), (1.54, 0.05, 0.06), rim_mat, root)
    add_beveled_box("Turbine_RimBottom", (0.35, -0.01, -0.67), (2.24, 0.05, 0.06), rim_mat, root)
    add_beveled_box("Turbine_RimRight", (0.76, -0.01, 0.05), (0.06, 0.05, 1.48), rim_mat, root)

    # 2. Hero Hydro Turbine Runner Wheel (AI-generated fal.ai Trellis .glb with bounding-box auto-fit)
    runner = load_and_fit_glb(
        "hydro_turbine_runner",
        target_center=(0.0, 0.55, 0.05),
        max_box_size=(0.95, 0.85, 0.95),
        rotation_euler=(0.0, 0.0, 0.0),
        parent=root,
        name="TurbineRunner_GLB",
        override_material=gold_mat
    )

    if runner is None:
        # Procedural fallback
        runner = bpy.data.objects.new("Pelton_Runner", None)
        col.objects.link(runner)
        runner.parent = root
        runner.location = (0.0, 0.55, 0.05)
        add_beveled_cylinder("Pelton_Hub", (0.0, 0.0, 0.0), radius=0.38, height=0.12, material=gold_mat, parent=runner, rotation=(math.radians(90), 0, 0))
        for bi in range(8):
            angle = bi * (math.pi / 4.0)
            bx = math.cos(angle) * 0.38
            bz = math.sin(angle) * 0.38
            b_obj = add_beveled_box(f"Pelton_Bucket_{bi}", (bx, 0.0, bz), (0.16, 0.14, 0.15), gold_mat, runner)
            b_obj.rotation_euler = (0.0, -angle, 0.0)

    # 3. Cast-iron gearbox casing + thick polished steel vertical drive shaft rising to generator
    add_beveled_box("Turbine_Gearbox", (0.0, 0.55, 0.05), (0.32, 0.32, 0.32), gunmetal_mat, root)
    add_beveled_cylinder("DriveShaft_Shaft", (0.0, 0.55, 0.65), radius=0.085, height=1.10, material=shaft_mat, parent=root)
    # Ceiling shaft collar ring
    add_beveled_cylinder("DriveShaft_CeilingCollar", (0.0, 0.55, 0.82), radius=0.15, height=0.18, material=gunmetal_mat, parent=root)

    # 4. Continuous in-plane runner spin animation around real hub Y-axis on Beats 3–4 (zero coin-flipping!)
    runner.rotation_euler.y = 0.0
    runner.keyframe_insert("rotation_euler", index=1, frame=max(1, start_frame))
    spin_duration_sec = max(1.0, (total_frames - start_frame) / 30.0)
    runner.rotation_euler.y = spin_duration_sec * math.pi * 8.0
    runner.keyframe_insert("rotation_euler", index=1, frame=total_frames)
    if runner.animation_data and runner.animation_data.action:
        set_keyframe_interpolation(runner.animation_data.action, 'LINEAR')

    # Calm in-place pop-scale for runner wheel if entering at start_frame
    if start_frame > 1:
        runner.scale = (0.001, 0.001, 0.001)
        runner.keyframe_insert("scale", frame=max(1, start_frame - 1))
        runner.scale = (1.05, 1.05, 1.05)
        runner.keyframe_insert("scale", frame=start_frame + 7)
        runner.scale = (1.0, 1.0, 1.0)
        runner.keyframe_insert("scale", frame=start_frame + 10)

    # 5. Full bottom basin cleanly filled with cyan tailrace water draining right (zero tiny white squares)
    cyan_water_mat = get_or_create_material("PenstockCyanWater", total_frames=total_frames)
    add_beveled_box("Tailrace_BasinWater", (0.35, 0.65, -0.60), (2.18, 1.26, 0.12), cyan_water_mat, root)

    # 6. Animated foam spray & splashing droplets off turbine runner into tailrace basin
    foam_mat = get_or_create_material("FoamWhite")
    for si, (sx, sy, sz, r_sz) in enumerate([
        (-0.30, 0.55, 0.22, 0.045),
        (-0.25, 0.55, 0.14, 0.038),
        (-0.20, 0.55, 0.04, 0.042),
        (-0.15, 0.55, -0.15, 0.036),
        (-0.08, 0.55, -0.35, 0.044),
        (0.05, 0.55, -0.52, 0.048),
    ]):
        sp = add_beveled_box(f"Turbine_Spray_{si}", (sx, sy, sz), (r_sz, r_sz, r_sz), foam_mat, root)
        sp.location.z = sz
        sp.keyframe_insert("location", index=2, frame=1)
        sp.location.z = sz - 0.06
        sp.keyframe_insert("location", index=2, frame=20)
        sp.location.z = sz
        sp.keyframe_insert("location", index=2, frame=40)
        if sp.animation_data and sp.animation_data.action:
            set_keyframe_interpolation(sp.animation_data.action, 'LINEAR')

    # Chamber structure is permanently anchored at frame 1 (zero vertical drop)
    return root

def add_generator_and_house(x=0.8, y=0.0, z=0.0, start_frame=1, total_frames=900):
    """
    Beat 4: Stepped concrete powerhouse room with industrial cylindrical generator:
    visible bright copper stator windings (#D97706), slotted steel rotor core spinning on vertical shaft,
    bolted blue/gray outer stator cutaway, transformer with ribbed cooling fins & ceramic bushings,
    full uncropped steel lattice transmission tower, thick sagging catenary power cables,
    and Kenney suburban house on right lawn with warm glowing yellow windows.
    """
    col = bpy.context.scene.collection.children[0]
    root = bpy.data.objects.new("GeneratorHouse_Root", None)
    col.objects.link(root)
    root.location = (x, y, z)

    concrete_mat = get_or_create_material("ConcreteDam")
    dark_mat = get_or_create_material("ChamberDarkWall")
    rim_mat = get_or_create_material("ConcreteCutRim")
    stator_mat = get_or_create_material("StatorSlateBlue")
    copper_mat = get_or_create_material("CopperCoil")
    rotor_mat = get_or_create_material("RotorLaminatedSteel")
    bushing_mat = get_or_create_material("CeramicBushing")
    pylon_mat = get_or_create_material("LatticeSteel")
    steel_mat = get_or_create_material("GunmetalSteel")
    cable_mat = get_or_create_material("PowerCableDark", color=(0.12, 0.14, 0.16, 1.0), roughness=0.55)

    # 1. Stepped concrete powerhouse room (world x: 0.1 to 1.5, z: 1.05 to 2.35)
    # Concrete floor deck (z = 1.05)
    add_beveled_box("Powerhouse_FloorDeck", (0.0, 0.65, 1.10), (1.50, 1.30, 0.10), concrete_mat, root)
    # Concrete roof (z = 2.35)
    add_beveled_box("Powerhouse_Roof", (0.0, 0.65, 2.35), (1.50, 1.30, 0.10), concrete_mat, root)
    # Dark charcoal back wall (#222830)
    add_beveled_box("Powerhouse_BackWall", (0.0, 1.32, 1.72), (1.50, 0.06, 1.20), dark_mat, root)
    # Right interior wall
    add_beveled_box("Powerhouse_RightWall", (0.76, 0.65, 1.72), (0.06, 1.30, 1.20), dark_mat, root)
    # Framing cut rims (#D2D6DC)
    add_beveled_box("Powerhouse_RimTop", (0.0, -0.01, 2.36), (1.54, 0.05, 0.06), rim_mat, root)
    add_beveled_box("Powerhouse_RimBottom", (0.0, -0.01, 1.12), (1.54, 0.05, 0.06), rim_mat, root)
    add_beveled_box("Powerhouse_RimRight", (0.76, -0.01, 1.74), (0.06, 0.05, 1.28), rim_mat, root)

    # 2. Industrial Cylindrical Generator (fal.ai Trellis AI-generated .glb with bounding-box auto-fit)
    glb_gen = load_and_fit_glb(
        "hydro_copper_generator",
        target_center=(0.0, 0.65, 1.70),
        max_box_size=(1.10, 0.90, 0.95),
        rotation_euler=(0.0, 0.0, 0.0),
        parent=root,
        name="GLB_CopperGenerator"
    )
    if glb_gen is None:
        add_beveled_box("Gen_StatorBack", (0.0, 0.95, 1.65), (0.64, 0.16, 0.56), stator_mat, root)
        add_beveled_box("Gen_StatorLeft", (-0.42, 0.75, 1.65), (0.16, 0.44, 0.56), stator_mat, root)
        add_beveled_box("Gen_StatorRight", (0.42, 0.75, 1.65), (0.16, 0.44, 0.56), stator_mat, root)
        add_beveled_box("Gen_CutRim_L", (-0.48, 0.55, 1.65), (0.06, 0.04, 0.58), rim_mat, root)
        add_beveled_box("Gen_CutRim_R", (0.48, 0.55, 1.65), (0.06, 0.04, 0.58), rim_mat, root)
        for ci in range(12):
            angle = ci * (math.pi / 6.0)
            cx = math.cos(angle) * 0.38
            cy = math.sin(angle) * 0.38
            add_beveled_box(f"Stator_CopperCoil_{ci}", (cx, 0.55 + cy, 1.65), (0.10, 0.08, 0.44), copper_mat, root)
        rotor = bpy.data.objects.new("Gen_RotorAssembly", None)
        col.objects.link(rotor)
        rotor.parent = root
        rotor.location = (0.0, 0.55, 1.65)
        add_beveled_cylinder("Rotor_Drum", (0.0, 0.0, 0.0), radius=0.24, height=0.50, material=rotor_mat, parent=rotor)
        for pi in range(8):
            angle = pi * (math.pi / 4.0)
            px = math.cos(angle) * 0.28
            py = math.sin(angle) * 0.28
            add_beveled_box(f"Rotor_Pole_{pi}", (px, py, 0.0), (0.10, 0.08, 0.40), copper_mat, rotor)
        add_beveled_cylinder("Gen_ExciterDome", (0.0, 0.55, 2.05), radius=0.18, height=0.16, material=stator_mat, parent=root)
        rotor.rotation_euler.z = 0.0
        rotor.keyframe_insert("rotation_euler", index=2, frame=max(1, start_frame))
        spin_duration_sec = max(1.0, (total_frames - start_frame) / 30.0)
        rotor.rotation_euler.z = spin_duration_sec * math.pi * 8.0
        rotor.keyframe_insert("rotation_euler", index=2, frame=total_frames)
        if rotor.animation_data and rotor.animation_data.action:
            set_keyframe_interpolation(rotor.animation_data.action, 'LINEAR')

    # 3. Outdoor Step-Up Transformer (fal.ai Trellis AI-generated .glb with bounding-box auto-fit)
    trans_x = 1.25
    add_beveled_box("Trans_Pad", (trans_x, 0.60, 0.06), (0.65, 0.65, 0.12), concrete_mat, root)
    glb_trans = load_and_fit_glb(
        "power_transformer",
        target_center=(trans_x, 0.60, 0.45),
        max_box_size=(0.65, 0.65, 0.70),
        rotation_euler=(0.0, 0.0, 0.0),
        parent=root,
        name="GLB_PowerTransformer"
    )
    if glb_trans is None:
        add_beveled_box("Trans_Tank", (trans_x, 0.60, 0.40), (0.58, 0.52, 0.58), stator_mat, root)
        for fi in range(4):
            f_offset = -0.16 + fi * 0.10
            add_beveled_box(f"Trans_Fin_L_{fi}", (trans_x - 0.34, 0.60 + f_offset, 0.40), (0.05, 0.06, 0.46), stator_mat, root)
            add_beveled_box(f"Trans_Fin_R_{fi}", (trans_x + 0.34, 0.60 + f_offset, 0.40), (0.05, 0.06, 0.46), stator_mat, root)
        add_beveled_cylinder("Trans_Conservator", (trans_x, 0.60, 0.76), radius=0.08, height=0.44, material=steel_mat, parent=root, rotation=(0, math.radians(90), 0))
        for bi, bx_off in enumerate([-0.16, 0.0, 0.16]):
            add_beveled_cylinder(f"Trans_Bushing_{bi}", (trans_x + bx_off, 0.60, 0.88), radius=0.038, height=0.24, material=bushing_mat, parent=root)

    # 4. Steel Lattice Transmission Tower (fal.ai Trellis AI-generated .glb in open air)
    pylon_x = 2.25
    for cx_off, cy_off in [(-0.18, -0.18), (0.18, -0.18), (-0.18, 0.18), (0.18, 0.18)]:
        add_beveled_box(f"Pylon_Footing_{cx_off}_{cy_off}", (pylon_x + cx_off, 0.60 + cy_off, 0.05), (0.12, 0.12, 0.10), concrete_mat, root)

    glb_pylon = load_and_fit_glb(
        "transmission_pylon",
        target_center=(pylon_x, 0.60, 1.25),
        max_box_size=(0.85, 0.65, 2.30),
        rotation_euler=(0.0, 0.0, 0.0),
        parent=root,
        name="GLB_TransmissionPylon"
    )
    if glb_pylon is None:
        for lx_off, ly_off in [(-0.18, -0.18), (0.18, -0.18), (-0.18, 0.18), (0.18, 0.18)]:
            add_beveled_cylinder(f"Pylon_Leg_{lx_off}_{ly_off}", (pylon_x + lx_off * 0.7, 0.60 + ly_off * 0.7, 1.30), radius=0.024, height=2.50, material=pylon_mat, parent=root)
        for zi in [0.70, 1.30, 1.90]:
            add_beveled_box(f"Pylon_Girt_{zi}", (pylon_x, 0.60, zi), (0.32, 0.32, 0.04), pylon_mat, root)
        add_beveled_box("Pylon_CrossArm", (pylon_x, 0.60, 2.40), (1.10, 0.08, 0.08), pylon_mat, root)
        for ix in [-0.42, 0.42]:
            add_beveled_cylinder(f"Pylon_SuspensionIns_{ix}", (pylon_x + ix, 0.60, 2.26), radius=0.028, height=0.20, material=bushing_mat, parent=root)

    # 5. Clean, 100% static sagging black catenary power cables: Generator -> Transformer -> Pylon -> House
    house_x = 3.65
    catenary_pts = [
        Vector((0.0, 0.65, 2.15)),
        Vector((trans_x, 0.60, 0.85)),
        Vector((pylon_x - 0.38, 0.60, 2.25)),
        Vector((pylon_x + 0.38, 0.60, 2.25)),
        Vector(((pylon_x + 0.38 + house_x) * 0.5, 0.65, 1.70)),
        Vector((house_x - 0.35, 0.65, 1.65)),
    ]
    cable_curve = bpy.data.curves.new("PowerCatenaryCable", type='CURVE')
    cable_curve.dimensions = '3D'
    cable_curve.bevel_depth = 0.020
    cable_curve.bevel_resolution = 4
    c_spline = cable_curve.splines.new('BEZIER')
    c_spline.bezier_points.add(len(catenary_pts) - 1)
    for i, pt in enumerate(catenary_pts):
        c_spline.bezier_points[i].co = pt
        c_spline.bezier_points[i].handle_left_type = 'AUTO'
        c_spline.bezier_points[i].handle_right_type = 'AUTO'
    cable_obj = bpy.data.objects.new("PowerCatenaryCableObj", cable_curve)
    cable_curve.materials.append(cable_mat)
    col.objects.link(cable_obj)
    cable_obj.parent = root

    # 6. Realistic Two-Story Suburban House (fal.ai Trellis AI-generated .glb with terracotta roof & shutters)
    glb_house = load_and_fit_glb(
        "suburban_house_realistic",
        target_center=(house_x, 0.70, 0.95),
        max_box_size=(1.85, 1.85, 1.90),
        rotation_euler=(0.0, 0.0, 0.0),
        parent=root,
        name="GLB_SuburbanHouseRealistic"
    )
    if glb_house is None:
        import_glb_asset("house.glb", "SuburbanHouse_Hero", location=(house_x, 0.70, 0.0), target_height=2.0, parent=root)

    # 7. Warm-yellow emissive window light overlay (#FFE066, Emission strength 4.0) switching ON at Beat 4
    window_glow_mat = get_or_create_material("HouseWindowGlow")
    for wi, (wx, wz, ww, wh) in enumerate([
        (-0.42, 0.48, 0.30, 0.34),
        (0.42, 0.48, 0.30, 0.34),
        (-0.42, 1.15, 0.30, 0.34),
        (0.42, 1.15, 0.30, 0.34),
        (0.0, 1.22, 0.26, 0.30),
    ]):
        add_beveled_box(f"House_WindowOverlay_{wi}", (house_x + wx, 0.06, wz), (ww, 0.04, wh), window_glow_mat, root)

    # Keyframe window light emission strength from 0.0 to 4.0 at start_frame
    if window_glow_mat.node_tree:
        for node in window_glow_mat.node_tree.nodes:
            if node.type == 'BSDF_PRINCIPLED' and 'Emission Strength' in node.inputs:
                es = node.inputs['Emission Strength']
                es.keyframe_insert("default_value", frame=max(1, start_frame - 1))
                es.default_value = 4.0
                es.keyframe_insert("default_value", frame=min(total_frames, start_frame + 6))

    light_data = bpy.data.lights.new(name="HouseGridPowerLight", type='POINT')
    light_data.color = (1.0, 0.88, 0.45) # warm golden light
    light_data.energy = 0.0
    light_data.shadow_soft_size = 0.35
    light_obj = bpy.data.objects.new("HouseGridPowerLight", object_data=light_data)
    col.objects.link(light_obj)
    light_obj.parent = root
    light_obj.location = (house_x, 0.45, 1.05)

    light_data.keyframe_insert("energy", frame=max(1, start_frame - 1))
    light_data.energy = 85.0
    light_data.keyframe_insert("energy", frame=min(total_frames, start_frame + 6))

    # In-place pop reveal for generator & transformer hero parts (zero tumbling, zero sky-drop)
    for hero_obj in [glb_gen, glb_trans]:
        if hero_obj and start_frame > 1:
            hero_obj.scale = (0.001, 0.001, 0.001)
            hero_obj.keyframe_insert("scale", frame=max(1, start_frame - 1))
            hero_obj.scale = (1.05, 1.05, 1.05)
            hero_obj.keyframe_insert("scale", frame=start_frame + 7)
            hero_obj.scale = (1.0, 1.0, 1.0)
            hero_obj.keyframe_insert("scale", frame=start_frame + 10)
            if hero_obj.animation_data and hero_obj.animation_data.action:
                set_keyframe_interpolation(hero_obj.animation_data.action, 'BEZIER')

    # Powerhouse structure, pylon, cables, and house remain 100% stationary from frame 1
    return root

def setup_camera_rig(beats, total_frames=900):
    """
    Cinematic Beat-by-Beat Camera Choreography:
    - Subtle 8°–11° elevated downward pitch (so viewers see top of river, dam crest, grass, and house yard
      at the same time as the vertical cutaway slice).
    - Extreme close-ups filling 70–85% of the 9:16 vertical frame on hero mechanisms before pulling back.
    - 45mm lens for crisp orthographic/architectural diorama framing with zero wide-angle fish-eye distortion.
    - Smooth Bezier pull-back on final beat to wide 3/4 hero panorama.
    """
    col = bpy.context.scene.collection.children[0]

    target = bpy.data.objects.new("CameraTarget", None)
    target.empty_display_type = 'SPHERE'
    target.empty_display_size = 0.3
    col.objects.link(target)

    cam_data = bpy.data.cameras.new("BuildUpCamera")
    cam_data.sensor_fit = 'HORIZONTAL'
    cam_data.sensor_width = 36.0
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("BuildUpCamera", cam_data)
    col.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    tt = cam_obj.constraints.new(type='TRACK_TO')
    tt.target = target
    tt.track_axis = 'TRACK_NEGATIVE_Z'
    tt.up_axis = 'UP_Y'

    # 10.0° downward pitch factor = tan(10.0°) ≈ 0.1763
    pitch_ratio = 0.1763

    beat_count = len(beats)
    first_b = beats[0] if beat_count > 0 else {}
    f0 = Vector(first_b.get("focus_pos", [-1.15, 0.35, 1.70]))
    f0_dist = 3.85 if beat_count <= 5 else 4.2
    target.location = f0
    target.keyframe_insert("location", frame=1)
    cam_obj.location = Vector((f0.x, -f0_dist, f0.z + f0_dist * pitch_ratio))
    cam_obj.keyframe_insert("location", frame=1)

    wide_target = Vector((2.35, 0.45, 1.20))
    wide_dist = 4.45
    wide_cam_pos = Vector((2.35, -wide_dist, 1.20 + wide_dist * pitch_ratio))

    for i, beat in enumerate(beats):
        b_start = beat.get("start_frame", 1)
        b_end = beat.get("end_frame", b_start + 150)
        focus = Vector(beat.get("focus_pos", [0.0, 0.0, 0.0]))

        # Calculate hero close-up distance
        if beat_count <= 5:
            # 4-Beat Mode: Smooth cinematic progression with zero scale jumping
            if i == 0:
                dist = 3.85 # Complete gravity dam, reservoir water & crest
            elif i == 1:
                dist = 2.85 # Full sloping penstock tunnel & rushing water
            elif i == 2:
                dist = 2.30 # Complete powerhouse chamber with spinning gold turbine runner
            else:
                dist = 4.45 # Crisp 65–75% frame fill on Powerhouse, Transformer, Pylon & Lit Suburban House
        else:
            # 8-Beat Production Mode
            if i == 0: dist = 4.2
            elif i == 1: dist = 3.2
            elif i == 2: dist = 2.8
            elif i == 3: dist = 2.0
            elif i == 4: dist = 2.2
            elif i == 5: dist = 2.0
            elif i == 6: dist = 2.8
            else: dist = 4.8

        cam_p = Vector((focus.x, -dist, focus.z + dist * pitch_ratio))

        if i == 0:
            hold_end = max(1, b_end - 16)
            target.location = f0 + Vector((0.04, 0.02, 0.02))
            target.keyframe_insert("location", frame=hold_end)
            cam_obj.location = Vector((f0.x, -f0_dist, f0.z + f0_dist * pitch_ratio)) + Vector((0.05, 0.08, 0.03))
            cam_obj.keyframe_insert("location", frame=hold_end)
        elif i < beat_count - 1:
            glide_frames = 38
            # Smooth ease-in-out Bezier glide (minimum 35 frames)
            target.keyframe_insert("location", frame=b_start)
            cam_obj.keyframe_insert("location", frame=b_start)

            glide_end = min(total_frames, b_start + glide_frames)
            target.location = focus
            target.keyframe_insert("location", frame=glide_end)
            cam_obj.location = cam_p
            cam_obj.keyframe_insert("location", frame=glide_end)

            hold_end = max(glide_end + 10, b_end - 16)
            target.location = focus + Vector((0.03, 0.01, 0.02))
            target.keyframe_insert("location", frame=hold_end)
            cam_obj.location = cam_p + Vector((0.04, 0.06, 0.02))
            cam_obj.keyframe_insert("location", frame=hold_end)
        else:
            # Final beat: Smooth Bezier ease-in glide into full Beat 4 framing
            glide_frames = 38
            target.keyframe_insert("location", frame=b_start)
            cam_obj.keyframe_insert("location", frame=b_start)

            glide_end = min(total_frames, b_start + glide_frames)
            target.location = wide_target
            target.keyframe_insert("location", frame=glide_end)
            cam_obj.location = wide_cam_pos
            cam_obj.keyframe_insert("location", frame=glide_end)

    # Steady final tail hold on wide hero shot
    target.location = wide_target + Vector((0.02, 0.01, 0.01))
    target.keyframe_insert("location", frame=total_frames)
    cam_obj.location = wide_cam_pos + Vector((0.03, 0.04, 0.02))
    cam_obj.keyframe_insert("location", frame=total_frames)

    for obj in (target, cam_obj):
        if obj.animation_data and obj.animation_data.action:
            set_keyframe_interpolation(obj.animation_data.action, 'BEZIER')

    return {"camera": cam_obj, "target": target}
