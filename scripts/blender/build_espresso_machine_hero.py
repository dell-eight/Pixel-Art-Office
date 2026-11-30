"""
Pocket Engineer - Espresso Machine Hero Template Generator
Builds a complete, modular, engineering-accurate 3D cutaway of a semi-automatic
espresso machine with integrated grinder in Blender 5.3.

Hierarchy:
  01 - Exterior Body
  02 - Coffee Grinder
  03 - Water System
  04 - Brewing Assembly
  05 - Steam System
  06 - Electronics
  07 - Output
  08 - Cutaway
  09 - Lighting & Camera
"""

import bpy
import math
import os
import sys

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def create_collection(name, parent=None):
    col = bpy.data.collections.new(name)
    if parent:
        parent.children.link(col)
    else:
        bpy.context.scene.collection.children.link(col)
    return col

def make_material(name, base_color=(0.8, 0.8, 0.8, 1.0), metallic=0.0, roughness=0.5,
                  transmission=0.0, emission_color=(0, 0, 0, 1), emission_strength=0.0, ior=1.45):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        if "Metallic" in bsdf.inputs:
            bsdf.inputs["Metallic"].default_value = metallic
        if "Roughness" in bsdf.inputs:
            bsdf.inputs["Roughness"].default_value = roughness
        if "Transmission Weight" in bsdf.inputs:
            bsdf.inputs["Transmission Weight"].default_value = transmission
        elif "Transmission" in bsdf.inputs:
            bsdf.inputs["Transmission"].default_value = transmission
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = ior
    return mat

def build_materials():
    mats = {}
    # Brand & cutaway
    mats["orange_cut"] = make_material("M_PocketEngineer_Orange",
                                       base_color=(0.95, 0.42, 0.18, 1.0),
                                       emission_color=(0.95, 0.42, 0.18, 1.0),
                                       emission_strength=2.5)
    
    # Exterior metals & plastics
    mats["stainless"] = make_material("M_Brushed_Stainless",
                                      base_color=(0.82, 0.84, 0.86, 1.0),
                                      metallic=0.95, roughness=0.22)
    mats["polished_chrome"] = make_material("M_Polished_Chrome",
                                            base_color=(0.92, 0.94, 0.96, 1.0),
                                            metallic=0.98, roughness=0.08)
    mats["dark_graphite"] = make_material("M_Dark_Graphite",
                                          base_color=(0.14, 0.15, 0.17, 1.0),
                                          metallic=0.3, roughness=0.45)
    mats["glossy_black"] = make_material("M_Glossy_Black",
                                         base_color=(0.04, 0.04, 0.05, 1.0),
                                         metallic=0.1, roughness=0.08)
    mats["rubber"] = make_material("M_Dark_Rubber",
                                   base_color=(0.08, 0.08, 0.08, 1.0),
                                   metallic=0.0, roughness=0.8)
    
    # Transparent plastics & glass
    mats["clear_plastic"] = make_material("M_Clear_Plastic",
                                          base_color=(0.95, 0.97, 1.0, 1.0),
                                          transmission=0.92, roughness=0.08, ior=1.49)
    mats["glass_cup"] = make_material("M_Glass_Cup",
                                      base_color=(0.98, 0.99, 1.0, 1.0),
                                      transmission=0.96, roughness=0.03, ior=1.52)
    
    # Water & fluid
    mats["water_blue"] = make_material("M_Water_Blue",
                                       base_color=(0.18, 0.77, 0.94, 1.0),
                                       transmission=0.88, roughness=0.05, ior=1.33)
    
    # Heating & plumbing metals
    mats["boiler_brass"] = make_material("M_Boiler_Brass",
                                         base_color=(0.78, 0.63, 0.35, 1.0),
                                         metallic=0.92, roughness=0.28)
    mats["copper_pipe"] = make_material("M_Copper_Pipes",
                                        base_color=(0.72, 0.45, 0.20, 1.0),
                                        metallic=0.95, roughness=0.24)
    mats["heating_element"] = make_material("M_Heating_Element_Glow",
                                            base_color=(1.0, 0.4, 0.05, 1.0),
                                            emission_color=(1.0, 0.35, 0.02, 1.0),
                                            emission_strength=8.0)
    
    # Coffee
    mats["roasted_bean"] = make_material("M_Roasted_Bean",
                                         base_color=(0.24, 0.15, 0.11, 1.0),
                                         metallic=0.05, roughness=0.48)
    mats["ground_coffee"] = make_material("M_Ground_Coffee",
                                          base_color=(0.18, 0.10, 0.07, 1.0),
                                          roughness=0.92)
    mats["espresso_liquid"] = make_material("M_Espresso_Liquid",
                                            base_color=(0.16, 0.08, 0.04, 1.0),
                                            roughness=0.15)
    mats["crema"] = make_material("M_Crema",
                                  base_color=(0.78, 0.58, 0.28, 1.0),
                                  roughness=0.38)
    
    # Details & Electronics
    mats["led_blue"] = make_material("M_LED_Blue",
                                     base_color=(0.2, 0.6, 1.0, 1.0),
                                     emission_color=(0.1, 0.5, 1.0, 1.0),
                                     emission_strength=5.0)
    mats["pcb_green"] = make_material("M_PCB_Green",
                                      base_color=(0.08, 0.35, 0.12, 1.0),
                                      roughness=0.4)
    mats["steam_vapor"] = make_material("M_Steam_Vapor",
                                        base_color=(0.95, 0.95, 0.98, 1.0),
                                        emission_color=(0.9, 0.92, 0.98, 1.0),
                                        emission_strength=1.5, transmission=0.6)
    
    return mats

def link_to_col(obj, col):
    col.objects.link(obj)

def create_cylinder(name, radius, depth, location, rotation=(0,0,0), material=None, col=None):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    if material:
        obj.data.materials.append(material)
    if col:
        for c in obj.users_collection:
            c.objects.unlink(obj)
        col.objects.link(obj)
    return obj

def create_cube(name, size, location, rotation=(0,0,0), material=None, col=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if material:
        obj.data.materials.append(material)
    if col:
        for c in obj.users_collection:
            c.objects.unlink(obj)
        col.objects.link(obj)
    return obj

def build_scene():
    clear_scene()
    mats = build_materials()
    
    # 9 Collections
    c_root = bpy.context.scene.collection
    c_ext = create_collection("01 – Exterior Body", c_root)
    c_grind = create_collection("02 – Coffee Grinder", c_root)
    c_water = create_collection("03 – Water System", c_root)
    c_brew = create_collection("04 – Brewing Assembly", c_root)
    c_steam = create_collection("05 – Steam System", c_root)
    c_elec = create_collection("06 – Electronics", c_root)
    c_out = create_collection("07 – Output", c_root)
    c_cut = create_collection("08 – Cutaway", c_root)
    c_cam = create_collection("09 – Lighting & Camera", c_root)
    
    # Coordinates & Dimensions:
    # Machine Center: X=0, Y=0. Z=0 is floor.
    # Base: 0.35 W x 0.42 D x 0.055 H m
    base = create_cube("Base_Platform", (0.35, 0.42, 0.055), (0, 0, 0.0275), material=mats["stainless"], col=c_ext)
    
    # Rubber feet
    for fx, fy in [(-0.15, -0.18), (0.15, -0.18), (-0.15, 0.18), (0.15, 0.18)]:
        create_cylinder(f"Rubber_Foot_{fx}_{fy}", 0.018, 0.015, (fx, fy, 0.0075), material=mats["rubber"], col=c_ext)
        
    # Main housing: Left half solid, Right half cutaway! (Cut plane along X=0 or cutaway on X > 0)
    # Housing dimensions: 0.32 W x 0.30 D x 0.34 H, positioned at Z = 0.055 + 0.17 = 0.225
    # Left housing half (X < 0)
    housing_left = create_cube("Housing_Left_Panel", (0.16, 0.30, 0.34), (-0.08, 0.03, 0.225), material=mats["stainless"], col=c_ext)
    # Back panel
    housing_back = create_cube("Housing_Back_Panel", (0.32, 0.02, 0.34), (0.0, 0.17, 0.225), material=mats["stainless"], col=c_ext)
    # Top sloped panel
    top_cover = create_cube("Housing_Top_Cover", (0.33, 0.31, 0.02), (0.0, 0.03, 0.395), material=mats["stainless"], col=c_ext)
    
    # Cutaway orange border frames (Highlights the 50% cut slice!)
    cut_border_main = create_cube("Cutaway_Border_Orange", (0.005, 0.302, 0.342), (0.001, 0.03, 0.225), material=mats["orange_cut"], col=c_cut)
    cut_border_top = create_cube("Cutaway_Border_Top", (0.162, 0.005, 0.022), (0.08, -0.12, 0.395), material=mats["orange_cut"], col=c_cut)
    
    # --- 02 Coffee Grinder ---
    # Position: Upper section (X = -0.06, Y = -0.02, Z = 0.40)
    # Transparent hopper
    hopper = create_cylinder("Bean_Hopper_Body", 0.068, 0.14, (-0.06, -0.02, 0.47), material=mats["clear_plastic"], col=c_grind)
    hopper_lid = create_cylinder("Bean_Hopper_Lid", 0.072, 0.015, (-0.06, -0.02, 0.545), material=mats["glossy_black"], col=c_grind)
    hopper_funnel = create_cylinder("Bean_Hopper_Funnel", 0.045, 0.04, (-0.06, -0.02, 0.38), material=mats["clear_plastic"], col=c_grind)
    
    # Coffee beans inside hopper (individual irregular oval shapes)
    for i in range(16):
        angle = i * (2 * math.pi / 16)
        r = 0.025 + (i % 3) * 0.012
        bx = -0.06 + math.cos(angle) * r
        by = -0.02 + math.sin(angle) * r
        bz = 0.42 + (i % 5) * 0.022
        bean = create_cylinder(f"Coffee_Bean_{i}", 0.007, 0.012, (bx, by, bz),
                               rotation=(math.radians(25 * (i % 4)), math.radians(18 * i), 0),
                               material=mats["roasted_bean"], col=c_grind)
    
    # Grinder assembly: Stationary upper ring + Rotating conical lower burr
    grind_chamber = create_cylinder("Grinder_Chamber", 0.048, 0.08, (-0.06, -0.02, 0.31), material=mats["dark_graphite"], col=c_grind)
    upper_burr = create_cylinder("Upper_Burr_Ring", 0.042, 0.025, (-0.06, -0.02, 0.33), material=mats["polished_chrome"], col=c_grind)
    lower_burr = create_cylinder("Lower_Conical_Burr", 0.036, 0.03, (-0.06, -0.02, 0.30), material=mats["polished_chrome"], col=c_grind)
    grinder_motor = create_cylinder("Grinder_Drive_Motor", 0.035, 0.07, (-0.06, 0.06, 0.28), rotation=(math.radians(90), 0, 0), material=mats["dark_graphite"], col=c_grind)
    ground_chute = create_cylinder("Ground_Coffee_Chute", 0.016, 0.05, (-0.06, -0.08, 0.25), rotation=(math.radians(25), 0, 0), material=mats["polished_chrome"], col=c_grind)
    
    # --- 03 Water System ---
    # Water reservoir (rear right: X=0.08, Y=0.09, Z=0.25)
    res_tank = create_cube("Water_Reservoir_Tank", (0.11, 0.11, 0.24), (0.08, 0.09, 0.24), material=mats["clear_plastic"], col=c_water)
    res_water = create_cube("Water_Reservoir_Water", (0.102, 0.102, 0.19), (0.08, 0.09, 0.215), material=mats["water_blue"], col=c_water)
    res_lid = create_cube("Water_Reservoir_Lid", (0.115, 0.115, 0.015), (0.08, 0.09, 0.365), material=mats["glossy_black"], col=c_water)
    
    # Ulka Vibratory Pump (lower middle: X=0.06, Y=0.0, Z=0.10)
    pump_body = create_cylinder("Pump_Ulka_Vibratory", 0.028, 0.11, (0.06, -0.01, 0.10), rotation=(0, math.radians(90), 0), material=mats["dark_graphite"], col=c_water)
    pump_fitting_in = create_cylinder("Pump_Fitting_Inlet", 0.012, 0.02, (0.01, -0.01, 0.10), rotation=(0, math.radians(90), 0), material=mats["polished_chrome"], col=c_water)
    pump_fitting_out = create_cylinder("Pump_Fitting_Outlet", 0.012, 0.025, (0.115, -0.01, 0.10), rotation=(0, math.radians(90), 0), material=mats["boiler_brass"], col=c_water)
    
    # Brass Boiler (central-right: X=0.07, Y=-0.08, Z=0.23)
    boiler_vessel = create_cylinder("Boiler_Vessel_Brass", 0.058, 0.13, (0.07, -0.08, 0.23), material=mats["boiler_brass"], col=c_water)
    boiler_water = create_cylinder("Boiler_Internal_Water", 0.052, 0.11, (0.07, -0.08, 0.23), material=mats["water_blue"], col=c_water)
    # Glowing electric heating coil inside boiler
    heating_coil = create_cylinder("Boiler_Heating_Element_Coil", 0.038, 0.09, (0.07, -0.08, 0.23), material=mats["heating_element"], col=c_water)
    
    # Interconnected Plumbing Network:
    # 1. Reservoir to Pump intake (Blue transparent tubing)
    pipe_intake = create_cylinder("Pipe_Intake_Res_To_Pump", 0.006, 0.12, (0.05, 0.04, 0.10), rotation=(math.radians(90), 0, 0), material=mats["water_blue"], col=c_water)
    # 2. Pump to Boiler inlet (High pressure copper pipe)
    pipe_pump_boiler = create_cylinder("Pipe_Pump_To_Boiler", 0.005, 0.14, (0.09, -0.04, 0.16), rotation=(math.radians(45), 0, 0), material=mats["copper_pipe"], col=c_water)
    # 3. Boiler to Brew Group (Insulated copper pipe with brass hex nuts)
    pipe_boiler_group = create_cylinder("Pipe_Boiler_To_Group", 0.006, 0.15, (0.0, -0.13, 0.22), rotation=(0, math.radians(90), 0), material=mats["copper_pipe"], col=c_water)
    
    # --- 04 Brewing Assembly ---
    # Group head (Front-left: X=-0.07, Y=-0.14, Z=0.19)
    group_housing = create_cylinder("Group_Head_Housing", 0.046, 0.05, (-0.07, -0.14, 0.19), material=mats["polished_chrome"], col=c_brew)
    dispersion_block = create_cylinder("Group_Dispersion_Block", 0.038, 0.015, (-0.07, -0.14, 0.18), material=mats["boiler_brass"], col=c_brew)
    shower_screen = create_cylinder("Group_Shower_Screen", 0.036, 0.003, (-0.07, -0.14, 0.17), material=mats["polished_chrome"], col=c_brew)
    
    # Portafilter Assembly
    portafilter_basket = create_cylinder("Portafilter_Basket", 0.037, 0.032, (-0.07, -0.14, 0.15), material=mats["polished_chrome"], col=c_brew)
    coffee_puck = create_cylinder("Coffee_Puck_Tamped", 0.035, 0.018, (-0.07, -0.14, 0.152), material=mats["ground_coffee"], col=c_brew)
    portafilter_handle = create_cylinder("Portafilter_Handle", 0.014, 0.13, (-0.07, -0.25, 0.145), rotation=(math.radians(90), 0, 0), material=mats["glossy_black"], col=c_brew)
    portafilter_spout_l = create_cylinder("Portafilter_Spout_L", 0.005, 0.022, (-0.078, -0.14, 0.125), rotation=(math.radians(15), 0, 0), material=mats["polished_chrome"], col=c_brew)
    portafilter_spout_r = create_cylinder("Portafilter_Spout_R", 0.005, 0.022, (-0.062, -0.14, 0.125), rotation=(math.radians(-15), 0, 0), material=mats["polished_chrome"], col=c_brew)
    
    # Extraction Stream
    stream_l = create_cylinder("Extraction_Stream_L", 0.0025, 0.045, (-0.078, -0.14, 0.095), material=mats["espresso_liquid"], col=c_brew)
    stream_r = create_cylinder("Extraction_Stream_R", 0.0025, 0.045, (-0.062, -0.14, 0.095), material=mats["espresso_liquid"], col=c_brew)
    
    # --- 05 Steam System ---
    # Position: Right side (X = 0.15, Y = -0.12, Z = 0.22)
    steam_ball_joint = create_cylinder("Steam_Ball_Joint", 0.014, 0.018, (0.15, -0.12, 0.23), material=mats["polished_chrome"], col=c_steam)
    steam_wand_upper = create_cylinder("Steam_Wand_Upper", 0.005, 0.08, (0.15, -0.14, 0.19), rotation=(math.radians(20), 0, 0), material=mats["polished_chrome"], col=c_steam)
    steam_wand_lower = create_cylinder("Steam_Wand_Lower", 0.005, 0.09, (0.15, -0.16, 0.12), rotation=(math.radians(-15), 0, 0), material=mats["polished_chrome"], col=c_steam)
    steam_nozzle = create_cylinder("Steam_Nozzle_Tip", 0.007, 0.016, (0.15, -0.17, 0.08), material=mats["polished_chrome"], col=c_steam)
    steam_cloud = create_cylinder("Steam_Vapor_Cloud", 0.028, 0.06, (0.15, -0.18, 0.05), material=mats["steam_vapor"], col=c_steam)
    
    # --- 06 Electronics & Control ---
    control_panel = create_cube("Control_Panel_Fascia", (0.318, 0.008, 0.09), (0.0, -0.124, 0.32), material=mats["glossy_black"], col=c_elec)
    # Analog 0-15 Bar Pressure Gauge
    pressure_gauge = create_cylinder("Gauge_Pressure_15Bar", 0.024, 0.012, (-0.01, -0.128, 0.32), rotation=(math.radians(90), 0, 0), material=mats["polished_chrome"], col=c_elec)
    gauge_needle = create_cylinder("Gauge_Needle_Red", 0.0015, 0.02, (-0.01, -0.134, 0.32), rotation=(0, 0, math.radians(45)), material=mats["orange_cut"], col=c_elec)
    # Buttons
    btn_power = create_cylinder("Btn_Power", 0.01, 0.008, (-0.09, -0.128, 0.32), rotation=(math.radians(90), 0, 0), material=mats["led_blue"], col=c_elec)
    btn_brew = create_cylinder("Btn_Brew", 0.01, 0.008, (-0.06, -0.128, 0.32), rotation=(math.radians(90), 0, 0), material=mats["led_blue"], col=c_elec)
    rotary_knob = create_cylinder("Rotary_Steam_Knob", 0.018, 0.016, (0.08, -0.128, 0.32), rotation=(math.radians(90), 0, 0), material=mats["polished_chrome"], col=c_elec)
    
    # Internal Chassis & PCB
    pcb = create_cube("Internal_PCB_Controller", (0.08, 0.06, 0.004), (0.08, 0.02, 0.16), material=mats["pcb_green"], col=c_elec)
    
    # --- 07 Output: Cup & Drip Tray ---
    drip_basin = create_cube("Drip_Tray_Basin", (0.33, 0.16, 0.04), (0.0, -0.14, 0.045), material=mats["stainless"], col=c_out)
    drip_grate = create_cube("Drip_Tray_Grate", (0.32, 0.15, 0.004), (0.0, -0.14, 0.066), material=mats["polished_chrome"], col=c_out)
    
    # Glass espresso cup
    cup_body = create_cylinder("Espresso_Cup_Glass", 0.028, 0.055, (-0.07, -0.14, 0.093), material=mats["glass_cup"], col=c_out)
    cup_espresso = create_cylinder("Espresso_Liquid_Layer", 0.025, 0.030, (-0.07, -0.14, 0.082), material=mats["espresso_liquid"], col=c_out)
    cup_crema = create_cylinder("Espresso_Crema_Top", 0.0252, 0.006, (-0.07, -0.14, 0.098), material=mats["crema"], col=c_out)
    
    # --- 09 Lighting, Backdrop & Camera Rig ---
    # Studio Backdrop
    backdrop = create_cube("Studio_Backdrop_Floor", (3.0, 3.0, 0.01), (0.0, 0.0, -0.005), material=mats["dark_graphite"], col=c_cam)
    
    # Three-point studio lighting
    bpy.ops.object.light_add(type='AREA', radius=0.6, location=(0.6, -0.7, 0.8))
    key_light = bpy.context.active_object
    key_light.name = "Key_Light"
    key_light.data.energy = 85.0
    key_light.data.color = (1.0, 0.96, 0.92)
    link_to_col(key_light, c_cam)
    bpy.context.scene.collection.objects.unlink(key_light)
    
    bpy.ops.object.light_add(type='AREA', radius=0.8, location=(-0.7, -0.5, 0.6))
    fill_light = bpy.context.active_object
    fill_light.name = "Fill_Light"
    fill_light.data.energy = 35.0
    fill_light.data.color = (0.88, 0.92, 1.0)
    link_to_col(fill_light, c_cam)
    bpy.context.scene.collection.objects.unlink(fill_light)
    
    bpy.ops.object.light_add(type='SPOT', radius=0.2, location=(0.0, 0.7, 0.8))
    rim_light = bpy.context.active_object
    rim_light.name = "Rim_Light"
    rim_light.data.energy = 110.0
    rim_light.data.spot_size = math.radians(65)
    link_to_col(rim_light, c_cam)
    bpy.context.scene.collection.objects.unlink(rim_light)
    
    # Hero Camera & Target Rig
    cam_target = bpy.data.objects.new("Camera_Target", None)
    cam_target.location = (0.0, -0.05, 0.23)
    link_to_col(cam_target, c_cam)
    
    cam_data = bpy.data.cameras.new("HeroCamera")
    cam_data.lens = 52.0
    cam_data.dof.use_dof = False
    hero_cam = bpy.data.objects.new("HeroCamera", cam_data)
    hero_cam.location = (0.35, -0.65, 0.42)
    link_to_col(hero_cam, c_cam)
    bpy.context.scene.camera = hero_cam
    
    # Track to constraint
    track = hero_cam.constraints.new(type='TRACK_TO')
    track.target = cam_target
    track.track_axis = 'TRACK_NEGATIVE_Z'
    track.up_axis = 'UP_Y'
    
    # --- Animation & Timeline Markers ---
    # Total frames: 900 (30.0s @ 30 fps)
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 900
    scene.render.fps = 30
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    
    # Color management AgX
    scene.view_settings.view_transform = 'AgX' if 'AgX' in [c.name for c in bpy.types.ColorManagedViewSettings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    scene.view_settings.look = 'Medium High Contrast'
    
    # Add timeline markers
    beats = [
        ("BEAT_0_HOOK", 1),
        ("BEAT_1_GRIND", 91),
        ("BEAT_2_PRESSURE_HEAT", 226),
        ("BEAT_3_EXTRACTION", 376),
        ("BEAT_4_CREMA_POUR", 541),
        ("BEAT_5_REVEAL_PAYOFF", 721)
    ]
    for b_name, b_frame in beats:
        scene.timeline_markers.new(b_name, frame=b_frame)
        
    # Animate Lower Burr Rotation during Beat 1 (frames 91..225)
    lower_burr.rotation_mode = 'XYZ'
    lower_burr.keyframe_insert(data_path="rotation_euler", frame=90)
    lower_burr.rotation_euler.z = math.radians(1440) # 4 full turns
    lower_burr.keyframe_insert(data_path="rotation_euler", frame=225)
    
    # Animate Heating Coil Glow during Beat 2 (frames 226..375)
    # Animate Pressure Gauge Needle during Beat 2..3 (rises from 0 to 9 bar)
    gauge_needle.rotation_mode = 'XYZ'
    gauge_needle.keyframe_insert(data_path="rotation_euler", frame=225)
    gauge_needle.rotation_euler.z = math.radians(115) # 9 bar mark
    gauge_needle.keyframe_insert(data_path="rotation_euler", frame=350)
    
    # Animate Espresso Stream scale & Crema rise during Beat 3..4 (frames 376..720)
    cup_crema.scale = (0.01, 0.01, 0.01)
    cup_crema.keyframe_insert(data_path="scale", frame=375)
    cup_crema.scale = (1.0, 1.0, 1.0)
    cup_crema.keyframe_insert(data_path="scale", frame=540)
    
    # Animate Camera movements across the beats
    # Beat 0 (Hook): 3/4 front wide push in
    hero_cam.keyframe_insert(data_path="location", frame=1)
    hero_cam.location = (0.28, -0.52, 0.35)
    hero_cam.keyframe_insert(data_path="location", frame=90)
    
    # Beat 1 (Grinder close-up): Frame 91..225
    cam_target.keyframe_insert(data_path="location", frame=90)
    cam_target.location = (-0.06, -0.02, 0.36) # on grinder
    cam_target.keyframe_insert(data_path="location", frame=120)
    
    hero_cam.location = (0.05, -0.32, 0.44)
    hero_cam.keyframe_insert(data_path="location", frame=150)
    
    # Beat 2 (Boiler & Pump close-up): Frame 226..375
    cam_target.location = (0.07, -0.06, 0.20) # on boiler & pump
    cam_target.keyframe_insert(data_path="location", frame=260)
    hero_cam.location = (0.30, -0.36, 0.28)
    hero_cam.keyframe_insert(data_path="location", frame=300)
    
    # Beat 3 & 4 (Brew group & cup extraction): Frame 376..720
    cam_target.location = (-0.07, -0.14, 0.13) # on cup & group
    cam_target.keyframe_insert(data_path="location", frame=420)
    hero_cam.location = (0.08, -0.36, 0.16)
    hero_cam.keyframe_insert(data_path="location", frame=500)
    
    # Beat 5 (Reveal & pullback): Frame 721..900
    cam_target.location = (0.0, -0.05, 0.23)
    cam_target.keyframe_insert(data_path="location", frame=780)
    hero_cam.location = (0.38, -0.72, 0.46) # wide pullback
    hero_cam.keyframe_insert(data_path="location", frame=900)
    
    print("Espresso machine hero template built successfully!")

if __name__ == "__main__":
    build_scene()
    
    out_blend = "C:\\Pixel-Art-Office-Data\\models\\templates\\espresso_machine_hero.blend"
    os.makedirs(os.path.dirname(out_blend), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    print(f"Saved blend file to: {out_blend}")
