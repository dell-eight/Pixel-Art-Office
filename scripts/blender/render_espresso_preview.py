"""
Renders 6 beat keyframes from espresso_machine_hero.blend and combines them
into espresso_machine_preview_strip.png.
"""
import bpy
import os
import subprocess

blend_path = "C:\\Pixel-Art-Office-Data\\models\\templates\\espresso_machine_hero.blend"
output_dir = "C:\\Pixel-Art-Office-Data\\models\\templates\\espresso_frames"
os.makedirs(output_dir, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=blend_path)
scene = bpy.context.scene

# Faster preview render settings
scene.render.engine = 'BLENDER_EEVEE_NEXT' if hasattr(bpy.types, 'BLENDER_EEVEE_NEXT') else 'BLENDER_EEVEE'
scene.eevee.taa_render_samples = 8
scene.render.resolution_x = 540
scene.render.resolution_y = 960

frames = [45, 155, 300, 455, 630, 810]
rendered_images = []

for idx, f in enumerate(frames):
    scene.frame_set(f)
    out_img = os.path.join(output_dir, f"beat_{idx}.png")
    scene.render.filepath = out_img
    bpy.ops.render.render(write_still=True)
    rendered_images.append(out_img)
    print(f"Rendered beat frame {f} -> {out_img}")

# Combine with ffmpeg hstack
strip_path = "C:\\Pixel-Art-Office-Data\\models\\templates\\espresso_machine_preview_strip.png"
cmd = [
    "ffmpeg", "-y",
    "-i", rendered_images[0],
    "-i", rendered_images[1],
    "-i", rendered_images[2],
    "-i", rendered_images[3],
    "-i", rendered_images[4],
    "-i", rendered_images[5],
    "-filter_complex", "hstack=inputs=6",
    strip_path
]
subprocess.run(cmd, check=True)
print(f"Generated preview strip at: {strip_path}")
