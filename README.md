# Dieline3D — 2D Dieline to 3D Folding Box

A browser-based 3D packaging visualizer that parses a flat 2D box cutting layout (dieline), constructs its 3D geometry, and animates it folding into a closed box in real time.

## Features
- **Browser-Based Upload:** Drag and drop `.png`, `.jpg`, or `.svg` dieline files (plus a built-in sample straight tuck-end carton).
- **Automated Cut & Crease Parsing:** Scans pixel data on an offscreen HTML5 Canvas to separate red cut boundaries from green/blue crease lines and extract panel dimensions.
- **Hierarchical 3D Folding:** Uses a nested parent-child `THREE.Group` pivot tree so rotating a base wall naturally carries all attached lids, dust flaps, and tuck flaps.
- **Staged Folding Animation:** Smoothly folds panels in sequence (side walls & dust flaps → main walls → top/bottom lids & tuck flaps) to prevent self-intersection.
- **Interactive Controls:** Play/Pause animation, manual fold-progress scrubber (`0%` flat ↔ `100%` closed), `OrbitControls` (rotate/zoom/pan), and material toggles (Dieline Texture, Kraft Cardboard, Matte White).

## How the Folding Math Works
1. **2D Parsing (`src/utils/dielineParser.ts`):**
   - Renders the uploaded image onto an offscreen canvas and computes horizontal and vertical projection profiles of red (cut) and green/blue (crease) pixels.
   - Extracts normalized panel widths, heights, depths, and UV coordinates so the original 2D dieline can be mapped directly onto the 3D faces.
2. **Pivot Tree Construction (`src/three/boxBuilder.ts`):**
   - Instead of rotating panels around their centers, each panel is offset inside a pivot `THREE.Group` placed **exact to its shared crease line**.
   - Panels are parented in kinematic order (e.g., `Base → Back Wall → Top Lid → Tuck Flap`). Applying a local X or Z rotation (`0` to `π/2` radians) to each pivot folds the entire structure cleanly without manual world-space matrix recalculations.

## Tech Stack
- **Frontend:** React, TypeScript, Tailwind CSS
- **3D Engine:** Three.js (`three` + `OrbitControls`)
- **2D Image Processing:** HTML5 Canvas API

## Project Structure
```text
src/
├── utils/
│   └── dielineParser.ts   # Offscreen canvas pixel scanning & panel extraction
├── three/
│   └── boxBuilder.ts      # 3D mesh generation & parent-child pivot hierarchy
├── components/
│   ├── Viewport3D.tsx     # Three.js scene, studio lighting, OrbitControls & loop
│   └── Sidebar.tsx        # Uploader, 2D dieline preview & fold controls
└── App.tsx
