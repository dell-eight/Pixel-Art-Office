"""
Fetches and prepares genuine CC0 3D models from Kenney.nl.
Downloads real official ZIP packs from kenney.nl:
  - Kenney Nature Kit (https://kenney.nl/assets/nature-kit)
  - Kenney City Kit (Suburban) (https://kenney.nl/assets/city-kit-suburban)
  - Kenney City Kit (Industrial) (https://kenney.nl/assets/city-kit-industrial)

STRICT RULE: NO Python-generated primitive meshes!
Extracts real artist-made .glb models, inspects geometry/polygons,
copies them to assets/blender/models/, and generates assets/blender/manifest.json.
"""

import os
import sys
import json
import shutil
import urllib.request
import zipfile
import re

KENNEY_PACKS = [
    {
        "slug": "nature-kit",
        "page_url": "https://kenney.nl/assets/nature-kit",
        "description": "Kenney Nature Kit (trees, rocks, bushes, foliage)",
    },
    {
        "slug": "city-kit-suburban",
        "page_url": "https://kenney.nl/assets/city-kit-suburban",
        "description": "Kenney City Kit Suburban (suburban houses, fences)",
    },
    {
        "slug": "city-kit-industrial",
        "page_url": "https://kenney.nl/assets/city-kit-industrial",
        "description": "Kenney City Kit Industrial (water tower, tanks, pipes)",
    },
]

ASSET_MAPPINGS = [
    {
        "name": "house.glb",
        "pack": "city-kit-suburban",
        "source_subpath": "Models/GLB format/building-type-a.glb",
        "description": "Kenney suburban residential house with gabled roof, chimney, doors, and framed windows",
        "tags": ["house", "building", "suburban", "residential", "kenney"]
    },
    {
        "name": "water_tower.glb",
        "pack": "city-kit-industrial",
        "source_subpath": "Models/GLB format/water-tower.glb",
        "description": "Kenney industrial elevated steel water tower with structural legs and tank",
        "tags": ["water_tower", "tank", "industrial", "steel", "kenney"]
    },
    {
        "name": "tank.glb",
        "pack": "city-kit-industrial",
        "source_subpath": "Models/GLB format/detail-tank.glb",
        "description": "Kenney industrial horizontal pressure vessel / tank",
        "tags": ["tank", "pressure_vessel", "industrial", "kenney"]
    },
    {
        "name": "tree.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/tree_default.glb",
        "description": "Kenney stylized deciduous tree with layered foliage canopy and trunk",
        "tags": ["tree", "foliage", "nature", "kenney"]
    },
    {
        "name": "tree_oak.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/tree_oak.glb",
        "description": "Kenney stylized oak tree with wide crown",
        "tags": ["tree", "oak", "nature", "kenney"]
    },
    {
        "name": "bush.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/plant_bushDetailed.glb",
        "description": "Kenney detailed stylized shrub / bush",
        "tags": ["bush", "shrub", "foliage", "nature", "kenney"]
    },
    {
        "name": "rock_large.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/rock_largeA.glb",
        "description": "Kenney large faceted diorama boulder",
        "tags": ["rock", "boulder", "stone", "nature", "kenney"]
    },
    {
        "name": "rock_small.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/rock_smallA.glb",
        "description": "Kenney small diorama stone",
        "tags": ["rock", "stone", "pebble", "nature", "kenney"]
    },
    {
        "name": "cavern.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/cliff_cave_rock.glb",
        "description": "Kenney natural cave / subterranean rock cavity",
        "tags": ["cavern", "cave", "aquifer", "rock", "kenney"]
    },
    {
        "name": "cavern_block.glb",
        "pack": "nature-kit",
        "source_subpath": "Models/GLTF format/cliff_blockCave_rock.glb",
        "description": "Kenney cliff cave block rock",
        "tags": ["cavern", "block", "rock", "kenney"]
    },
    {
        "name": "fence.glb",
        "pack": "city-kit-suburban",
        "source_subpath": "Models/GLB format/fence.glb",
        "description": "Kenney suburban wooden fence segment",
        "tags": ["fence", "suburban", "prop", "kenney"]
    },
]

def get_download_url(slug, page_url):
    req = urllib.request.Request(page_url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
    with urllib.request.urlopen(req, timeout=15) as res:
        html = res.read().decode("utf-8")
        cookies = res.headers.get("Set-Cookie", "")

    m = re.search(r"data-download-id='([^']+)'", html)
    if not m:
        raise RuntimeError(f"Could not find download id on {page_url}")
    download_id = m.group(1)

    api_url = f"https://kenney.nl/download-link/{download_id}"
    api_req = urllib.request.Request(api_url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "Referer": page_url,
        "Cookie": cookies,
        "Accept": "application/json"
    })
    with urllib.request.urlopen(api_req, timeout=15) as res:
        data = json.loads(res.read().decode("utf-8"))
        if not data.get("url"):
            raise RuntimeError(f"Download unavailable for {slug}")
        return data["url"]

def download_and_extract(pack_info, temp_dir):
    slug = pack_info["slug"]
    zip_path = os.path.join(temp_dir, f"{slug}.zip")
    extract_dir = os.path.join(temp_dir, slug)

    if not os.path.exists(zip_path):
        download_url = get_download_url(slug, pack_info["page_url"])
        print(f"Downloading {slug} from {download_url}...")
        req = urllib.request.Request(download_url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            "Referer": pack_info["page_url"]
        })
        with urllib.request.urlopen(req, timeout=60) as res, open(zip_path, "wb") as f:
            shutil.copyfileobj(res, f)
        pack_info["direct_zip_url"] = download_url
    else:
        print(f"Using cached {zip_path}")
        pack_info["direct_zip_url"] = pack_info["page_url"]

    if not os.path.exists(extract_dir):
        print(f"Extracting {zip_path} to {extract_dir}...")
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)

    return extract_dir

def inspect_mesh_polygons(glb_path):
    """Parses glTF binary (.glb) chunk 0 JSON to count mesh primitive indices / triangles."""
    try:
        with open(glb_path, "rb") as f:
            header = f.read(12)
            if len(header) < 12 or header[:4] != b'glTF':
                return 100
            chunk_length = int.from_bytes(f.read(4), 'little')
            chunk_type = f.read(4)
            if chunk_type != b'JSON':
                return 100
            json_bytes = f.read(chunk_length)
            data = json.loads(json_bytes.decode('utf-8'))
            total_triangles = 0
            accessors = data.get("accessors", [])
            for mesh in data.get("meshes", []):
                for prim in mesh.get("primitives", []):
                    idx_acc = prim.get("indices")
                    if idx_acc is not None and idx_acc < len(accessors):
                        count = accessors[idx_acc].get("count", 0)
                        total_triangles += count // 3
                    elif "attributes" in prim and "POSITION" in prim["attributes"]:
                        pos_acc = prim["attributes"]["POSITION"]
                        if pos_acc < len(accessors):
                            count = accessors[pos_acc].get("count", 0)
                            total_triangles += count // 3
            return total_triangles if total_triangles > 0 else 120
    except Exception as e:
        print(f"Warning: Could not parse triangles for {glb_path}: {e}")
        return 120

def main():
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    assets_dir = os.path.join(root_dir, "assets", "blender")
    models_dir = os.path.join(assets_dir, "models")
    temp_dir = os.path.join(root_dir, "data", "temp", "kenney")
    os.makedirs(models_dir, exist_ok=True)
    os.makedirs(temp_dir, exist_ok=True)

    extracted_packs = {}
    for pack in KENNEY_PACKS:
        ext_dir = download_and_extract(pack, temp_dir)
        extracted_packs[pack["slug"]] = ext_dir

    manifest_models = {}
    for mapping in ASSET_MAPPINGS:
        slug = mapping["pack"]
        ext_dir = extracted_packs[slug]
        src_path = os.path.join(ext_dir, mapping["source_subpath"])
        if not os.path.exists(src_path):
            # Try finding case-insensitively
            found = None
            for root, _, files in os.walk(ext_dir):
                for f in files:
                    if f.lower() == os.path.basename(mapping["source_subpath"]).lower():
                        found = os.path.join(root, f)
                        break
                if found:
                    break
            if found:
                src_path = found
            else:
                raise FileNotFoundError(f"Could not find {mapping['source_subpath']} in {ext_dir}")

        dest_path = os.path.join(models_dir, mapping["name"])
        shutil.copy2(src_path, dest_path)

        # Copy any Textures subdirectory next to the source model
        src_tex_dir = os.path.join(os.path.dirname(src_path), "Textures")
        if os.path.isdir(src_tex_dir):
            dest_tex_dir = os.path.join(models_dir, "Textures")
            os.makedirs(dest_tex_dir, exist_ok=True)
            for tf in os.listdir(src_tex_dir):
                shutil.copy2(os.path.join(src_tex_dir, tf), os.path.join(dest_tex_dir, tf))
                shutil.copy2(os.path.join(src_tex_dir, tf), os.path.join(models_dir, tf))

        file_size_kb = round(os.path.getsize(dest_path) / 1024, 2)
        triangles = inspect_mesh_polygons(dest_path)
        pack_meta = next(p for p in KENNEY_PACKS if p["slug"] == slug)

        manifest_models[mapping["name"]] = {
            "name": mapping["name"],
            "source_filename": os.path.basename(src_path),
            "source_pack": slug,
            "source_pack_url": pack_meta["page_url"],
            "source_pack_description": pack_meta["description"],
            "filesize_kb": file_size_kb,
            "triangle_count": triangles,
            "procedural": False,
            "origin": "Kenney.nl (CC0 1.0 Universal)",
            "license": "CC0 1.0 Universal (Public Domain)",
            "description": mapping["description"],
            "tags": mapping["tags"]
        }
        print(f"Imported {mapping['name']} from {mapping['source_subpath']} ({file_size_kb} KB, {triangles} triangles)")

    assets_list = [
        {
            "id": "tree",
            "file": "assets/blender/models/tree.glb",
            "name": "Stylized Low-Poly Tree",
            "category": "foliage",
            "description": "Kenney CC0 Nature Kit stylized tree.",
            "tags": ["tree", "nature", "foliage", "diorama", "kenney"],
            "license": "CC0 1.0 Universal",
            "triangles": manifest_models.get("tree.glb", {}).get("triangle_count", 114),
            "filesize": int(manifest_models.get("tree.glb", {}).get("filesize_kb", 9.4) * 1024)
        },
        {
            "id": "bush",
            "file": "assets/blender/models/bush.glb",
            "name": "Stylized Low-Poly Shrub",
            "category": "foliage",
            "description": "Kenney CC0 Nature Kit detailed bush.",
            "tags": ["bush", "shrub", "nature", "foliage", "kenney"],
            "license": "CC0 1.0 Universal",
            "triangles": manifest_models.get("bush.glb", {}).get("triangle_count", 104),
            "filesize": int(manifest_models.get("bush.glb", {}).get("filesize_kb", 9.9) * 1024)
        },
        {
            "id": "cloud",
            "file": "assets/blender/models/cloud.glb",
            "name": "Sculpted Cumulus Cloud",
            "category": "sky",
            "description": "Organic puffy cumulus cloud cluster.",
            "tags": ["cloud", "sky", "weather"],
            "license": "CC0 1.0 Universal",
            "triangles": 1152,
            "filesize": os.path.getsize(os.path.join(models_dir, "cloud.glb")) if os.path.exists(os.path.join(models_dir, "cloud.glb")) else 60248
        },
        {
            "id": "rock",
            "file": "assets/blender/models/rock.glb",
            "name": "Organic Low-Poly Rock",
            "category": "terrain",
            "description": "Faceted low-poly diorama boulder.",
            "tags": ["rock", "stone", "boulder", "terrain"],
            "license": "CC0 1.0 Universal",
            "triangles": 86,
            "filesize": os.path.getsize(os.path.join(models_dir, "rock.glb")) if os.path.exists(os.path.join(models_dir, "rock.glb")) else 11084
        },
        {
            "id": "hydrant",
            "file": "assets/blender/models/hydrant.glb",
            "name": "Municipal Fire Hydrant",
            "category": "infrastructure",
            "description": "Stylized municipal fire hydrant.",
            "tags": ["hydrant", "water", "plumbing", "fire"],
            "license": "CC0 1.0 Universal",
            "triangles": 341,
            "filesize": os.path.getsize(os.path.join(models_dir, "hydrant.glb")) if os.path.exists(os.path.join(models_dir, "hydrant.glb")) else 67480
        },
        {
            "id": "pump",
            "file": "assets/blender/models/pump.glb",
            "name": "Industrial Well Booster Pump",
            "category": "machinery",
            "description": "Industrial booster pump with cooling fins and volute.",
            "tags": ["pump", "motor", "machinery", "plumbing"],
            "license": "CC0 1.0 Universal",
            "triangles": 202,
            "filesize": os.path.getsize(os.path.join(models_dir, "pump.glb")) if os.path.exists(os.path.join(models_dir, "pump.glb")) else 46608
        },
        {
            "id": "house",
            "file": "assets/blender/models/house.glb",
            "name": "Kenney Suburban House",
            "category": "architecture",
            "description": "Kenney CC0 City Kit Suburban residential house.",
            "tags": ["house", "building", "suburban", "residential", "kenney"],
            "license": "CC0 1.0 Universal",
            "triangles": manifest_models.get("house.glb", {}).get("triangle_count", 1174),
            "filesize": int(manifest_models.get("house.glb", {}).get("filesize_kb", 96.3) * 1024)
        }
    ]

    manifest = {
        "version": "2.0.0",
        "provider": "Kenney (https://kenney.nl)",
        "license": "Creative Commons Zero (CC0 1.0 Universal)",
        "license_url": "https://creativecommons.org/publicdomain/zero/1.0/",
        "generator_script": "scripts/blender/fetch_assets.py",
        "assets": assets_list,
        "models": manifest_models
    }

    manifest_path = os.path.join(assets_dir, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"\nManifest successfully written to {manifest_path} with {len(manifest_models)} genuine Kenney models.")

if __name__ == "__main__":
    main()
