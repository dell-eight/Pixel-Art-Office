import sys
import os
import json
import argparse
import bpy

def get_all_fcurves(action):
    fc = []
    if hasattr(action, 'fcurves'):
        fc.extend(action.fcurves)
    if hasattr(action, 'layers'):
        for l in action.layers:
            for s in l.strips:
                if hasattr(s, 'channelbags'):
                    for cb in s.channelbags:
                        fc.extend(cb.fcurves)
    return fc

def remap_frame(f, beat_ranges):
    if not beat_ranges:
        return f
    first = beat_ranges[0]
    if f <= first[0]:
        return first[2]
    last = beat_ranges[-1]
    if f >= last[1]:
        return last[3]
    for orig_start, orig_end, new_start, new_end in beat_ranges:
        if orig_start <= f <= orig_end:
            span = orig_end - orig_start
            if span <= 0:
                return new_start
            u = (f - orig_start) / span
            return new_start + u * (new_end - new_start)
    return f

def main():
    # Find arguments after '--'
    argv = sys.argv
    if '--' in argv:
        args_list = argv[argv.index('--') + 1:]
    else:
        args_list = []

    parser = argparse.ArgumentParser(description="Retime and render hero template")
    parser.add_argument("--retime-json", required=True, help="Path to retime JSON plan")
    parser.add_argument("--out-video", required=True, help="Path to output video mp4")
    parser.add_argument("--frames-dir", default=None, help="Directory to save rendered PNG frames")
    parser.add_argument("--fps", type=int, default=30, help="Render FPS")
    parser.add_argument("--samples", type=int, default=8, help="EEVEE samples")
    parser.add_argument("--start-frame", type=int, default=None, help="Optional override start frame")
    parser.add_argument("--end-frame", type=int, default=None, help="Optional override end frame")
    args = parser.parse_args(args_list)

    retime_path = args.retime_json
    with open(retime_path, 'r', encoding='utf-8') as f:
        plan = json.load(f)

    beat_ranges = []
    for b in plan.get("beats", []):
        orig_start = float(b.get("originalStart", b.get("start", 1)))
        orig_end = float(b.get("originalEnd", b.get("end", orig_start + 1)))
        new_start = float(b.get("newStart", orig_start))
        new_end = float(b.get("newEnd", orig_end))
        beat_ranges.append((orig_start, orig_end, new_start, new_end))

    new_total_frames = int(plan.get("newTotalFrames", plan.get("totalFrames", 900)))

    # 1. Remap keyframes on all actions
    actions_modified = 0
    keyframes_modified = 0
    for action in bpy.data.actions:
        fcs = get_all_fcurves(action)
        if fcs:
            actions_modified += 1
            for fc in fcs:
                for kp in fc.keyframe_points:
                    kp.co[0] = remap_frame(kp.co[0], beat_ranges)
                    kp.handle_left[0] = remap_frame(kp.handle_left[0], beat_ranges)
                    kp.handle_right[0] = remap_frame(kp.handle_right[0], beat_ranges)
                    keyframes_modified += 1
                fc.update()

    # 2. Remap timeline markers
    for m in bpy.context.scene.timeline_markers:
        m.frame = int(round(remap_frame(m.frame, beat_ranges)))

    # 3. Configure scene rendering
    scene = bpy.context.scene
    fps = args.fps or plan.get("fps", 30)
    scene.render.fps = fps
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1920
    scene.render.resolution_percentage = 100

    frame_start = args.start_frame if args.start_frame is not None else 1
    frame_end = args.end_frame if args.end_frame is not None else new_total_frames
    scene.frame_start = frame_start
    scene.frame_end = frame_end

    if hasattr(scene, 'eevee'):
        if hasattr(scene.eevee, 'taa_render_samples'):
            scene.eevee.taa_render_samples = args.samples

    # Image sequence output configuration
    out_video = os.path.abspath(args.out_video)
    if args.frames_dir:
        frames_dir = os.path.abspath(args.frames_dir)
    else:
        frames_dir = os.path.join(os.path.dirname(out_video), "template_frames")
    os.makedirs(frames_dir, exist_ok=True)

    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    scene.render.filepath = os.path.join(frames_dir, "frame_####.png").replace("\\", "/")

    print(f"[TEMPLATE RETIME] Remapped {actions_modified} actions ({keyframes_modified} keyframes).")
    print(f"[TEMPLATE RETIME] Rendering frames {frame_start}..{frame_end} ({frame_end - frame_start + 1} frames) at {fps} fps to {frames_dir}")

    bpy.ops.render.render(animation=True)
    print(f"[TEMPLATE RETIME] Frames rendered successfully in: {frames_dir}")

if __name__ == "__main__":
    main()
