import { jsx as _jsx } from "react/jsx-runtime";
import * as React from 'react';
import * as THREE from 'three';
import { useHeroAnimationFrame } from '@crazygl/core';
const MAX_TIERS = 8;
/* ------------------------------------------------------------------------
   Procedural studio HDRI (equirect, 1024×512).

   Vertical sky→floor gradient + scattered radial softboxes. No horizontal
   continuous structure — required because metal mode reads as a pure
   mirror, and any horizontal band would stretch into a visible stripe
   around the slab's equator. Same recipe as hero-card-stack.
   ------------------------------------------------------------------------ */
function makeStudioEnv(keyHex, fillHex) {
    const W = 1024;
    const H = 512;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0.0, '#dde6f2');
    sky.addColorStop(0.42, '#3a4663');
    sky.addColorStop(0.55, '#0d1322');
    sky.addColorStop(1.0, '#020409');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    const boxes = [
        { x: W * 0.20, y: H * 0.17, r: 260, core: '#ffffff', halo: keyHex },
        { x: W * 0.82, y: H * 0.25, r: 210, core: '#e6ecff', halo: fillHex },
        { x: W * 0.50, y: H * 0.08, r: 90, core: '#ffffff', halo: '#ffffff' },
        { x: W * 0.12, y: H * 0.37, r: 55, core: '#ffffff', halo: '#ffffff' },
        { x: W * 0.66, y: H * 0.32, r: 65, core: '#ffffff', halo: '#ffffff' },
        { x: W * 0.93, y: H * 0.42, r: 50, core: '#ffffff', halo: '#ffffff' },
        // Floor pools
        { x: W * 0.25, y: H * 0.92, r: 90, core: '#08080c', halo: '#02020400' },
        { x: W * 0.75, y: H * 0.94, r: 80, core: '#08080c', halo: '#02020400' },
    ];
    ctx.globalCompositeOperation = 'lighter';
    for (const b of boxes) {
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0.0, b.core);
        g.addColorStop(0.4, b.halo);
        const fade = b.halo.length === 9 ? b.halo.slice(0, 7) + '00' : b.halo + '00';
        g.addColorStop(1.0, fade);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
    }
    ctx.globalCompositeOperation = 'source-over';
    return cv;
}
/* ------------------------------------------------------------------------
   Soft contact-shadow canvas (radial gradient with downward bias). One
   shared texture, used under the foundation slab.
   ------------------------------------------------------------------------ */
function makeShadowCanvas() {
    const W = 512;
    const H = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2;
    const cy = H * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.45);
    g.addColorStop(0.0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    return cv;
}
/* ------------------------------------------------------------------------
   Per-slab label CanvasTexture. Crisp typography on a transparent
   background — only the text is opaque so the slab body still shows
   through everywhere else. Width/height chosen for nice DPR on the
   visible front face (~1024×256 covers a 2.6×0.35 world rect at 1440px
   render width fine).
   ------------------------------------------------------------------------ */
function makeLabelCanvas(text, color) {
    const W = 1024;
    const H = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    // A subtle bottom-left tag "marker" — a small filled circle plus the
    // tier name. Gives the slab face an "infrastructure label" feel rather
    // than just centered text.
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.arc(72, H / 2, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1.0;
    ctx.fillStyle = color;
    // Heavy weight, tight letter spacing — reads as a hardware/cloud label.
    ctx.font = '700 96px "Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text || '', 112, H / 2 + 4);
    return cv;
}
/* ------------------------------------------------------------------------
   Procedural surface canvases for the "Solid" preset.

   - makeSurfaceNormalCanvas: a faint normal map made of low-amplitude
     value noise + horizontal brushed streaks. Generates a tangent-space
     normal map (RGB = encoded XYZ, dominantly +Z = "flat" with small XY
     perturbations).
   - makeSurfaceRoughnessCanvas: greyscale roughness variation, slight
     mottling so the highlights aren't uniform.

   Both are tiny (256×256) and tile across each slab face — cheap to
   generate, GPU-friendly with REPEAT wrapping and a moderate anisotropy.
   ------------------------------------------------------------------------ */
function makeSurfaceNormalCanvas() {
    const W = 256;
    const H = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(W, H);
    const data = img.data;
    // Small deterministic value-noise grid sampled bilinearly. Heights are
    // then converted to tangent-space normals by central differences.
    const G = 32;
    const grid = new Float32Array(G * G);
    let s = 1337;
    const rand = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return (s & 0xffff) / 0xffff;
    };
    for (let i = 0; i < G * G; i++)
        grid[i] = rand();
    const sampleGrid = (u, v) => {
        const fx = u * G;
        const fy = v * G;
        const x0 = Math.floor(fx) % G;
        const y0 = Math.floor(fy) % G;
        const x1 = (x0 + 1) % G;
        const y1 = (y0 + 1) % G;
        const tx = fx - Math.floor(fx);
        const ty = fy - Math.floor(fy);
        const a = grid[y0 * G + x0];
        const b = grid[y0 * G + x1];
        const c = grid[y1 * G + x0];
        const d = grid[y1 * G + x1];
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
    };
    // Height = mixture of noise + faint horizontal brushed streaks.
    const heightAt = (x, y) => {
        const u = x / W;
        const v = y / H;
        const n = sampleGrid(u * 2.0, v * 2.0) * 0.6
            + sampleGrid(u * 6.0, v * 6.0) * 0.3
            + sampleGrid(u * 14.0, v * 14.0) * 0.1;
        // Brushed streaks: low-amplitude high-frequency sin along x.
        const streak = Math.sin(v * Math.PI * 220) * 0.04
            + Math.sin(v * Math.PI * 91) * 0.03;
        return n + streak;
    };
    const STR = 1.2; // overall normal-map strength
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const hL = heightAt((x - 1 + W) % W, y);
            const hR = heightAt((x + 1) % W, y);
            const hD = heightAt(x, (y - 1 + H) % H);
            const hU = heightAt(x, (y + 1) % H);
            // Tangent-space normal from gradients.
            const dx = (hR - hL) * STR;
            const dy = (hU - hD) * STR;
            const nx = -dx;
            const ny = -dy;
            const nz = 1.0;
            const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
            const r = ((nx / len) * 0.5 + 0.5) * 255;
            const g = ((ny / len) * 0.5 + 0.5) * 255;
            const b = ((nz / len) * 0.5 + 0.5) * 255;
            const idx = (y * W + x) * 4;
            data[idx] = r | 0;
            data[idx + 1] = g | 0;
            data[idx + 2] = b | 0;
            data[idx + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
}
function makeSurfaceRoughnessCanvas() {
    const W = 256;
    const H = 256;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(W, H);
    const data = img.data;
    let s = 991;
    const rand = () => {
        s = (s * 1103515245 + 12345) >>> 0;
        return (s & 0xffff) / 0xffff;
    };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            // Soft cloud noise via box-blur of white noise.
            let acc = 0;
            let cnt = 0;
            for (let oy = -2; oy <= 2; oy++) {
                for (let ox = -2; ox <= 2; ox++) {
                    const u = ((x + ox) + W) % W;
                    const v = ((y + oy) + H) % H;
                    const seed = ((v * W + u) * 9301 + 49297) >>> 0;
                    acc += (seed & 0xff) / 255;
                    cnt++;
                }
            }
            const n = acc / cnt;
            const mix = 0.42 + (n - 0.5) * 0.18 + (rand() - 0.5) * 0.04;
            const v = Math.max(0, Math.min(1, mix)) * 255;
            const idx = (y * W + x) * 4;
            data[idx] = v | 0;
            data[idx + 1] = v | 0;
            data[idx + 2] = v | 0;
            data[idx + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
}
/* ------------------------------------------------------------------------
   Rounded-box geometry (Three.js doesn't have an out-of-the-box
   RoundedBoxGeometry in the version we peer on, so we use an ExtrudeGeometry
   from a rounded rect outline. The result is a box with bevelled top+bottom
   AND rounded side corners — exactly the slab look we want.
   ------------------------------------------------------------------------ */
function buildSlabGeometry(width, depth, thickness, bevelRel) {
    // Build a rounded rectangle in the X–Y plane (width × depth), then
    // extrude along +Z for `thickness`. We later rotate the geometry by
    // -π/2 around X so the slab lies flat with its visible face up.
    const halfW = width / 2;
    const halfD = depth / 2;
    const shortSide = Math.min(width, depth);
    const r = Math.max(0.0001, Math.min(bevelRel * shortSide, shortSide * 0.49));
    const shape = new THREE.Shape();
    shape.moveTo(-halfW + r, -halfD);
    shape.lineTo(halfW - r, -halfD);
    shape.absarc(halfW - r, -halfD + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(halfW, halfD - r);
    shape.absarc(halfW - r, halfD - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-halfW + r, halfD);
    shape.absarc(-halfW + r, halfD - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-halfW, -halfD + r);
    shape.absarc(-halfW + r, -halfD + r, r, Math.PI, 1.5 * Math.PI, false);
    // Bevel size for the extrusion cap — keeps the top/bottom edges from
    // looking razor sharp under env reflections. We subtract the bevel from
    // the extrude depth so the FINAL total thickness (after bevel adds
    // material on both ends) equals exactly `thickness`. Without this
    // subtraction, the geometry overshoots by 2*bevelThickness and adjacent
    // slabs Z-fight at their interface.
    const capBevel = Math.min(thickness * 0.18, r * 0.6, 0.04);
    const innerDepth = Math.max(0.001, thickness - 2 * capBevel);
    const geom = new THREE.ExtrudeGeometry(shape, {
        depth: innerDepth,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: capBevel,
        bevelThickness: capBevel,
        curveSegments: 12,
    });
    // After extrusion, the geometry extends from z = -capBevel to
    // z = innerDepth + capBevel = thickness - capBevel. Centre on the
    // extrusion axis so the slab's local origin sits at its centroid:
    // translate by -(extentMin + extentMax)/2 = -(thickness - 2*capBevel)/2
    // = -innerDepth/2.
    geom.translate(0, 0, -innerDepth / 2);
    // Three.js Shape's UVs are shape-local; for the label plane (built
    // separately) we don't reuse this geometry's UVs, so no further uv
    // work is needed here.
    geom.computeVertexNormals();
    return geom;
}
/* Standard frame-rate independent exp smoothing factor for `lerp(a, b, k)`. */
function expEase(dt, rate) {
    return 1 - Math.exp(-Math.max(0.0001, dt) * rate);
}
export default function TowerStage(props) {
    const { rootRef, size, input, reducedMotion, tierCount, labels, perTierColors, useAccentColor, accentColor, slabMaterial, seamColor, seamStrength, labelColor, slabWidth, slabDepth, slabThickness, slabGap, slabBevel, towerOffsetX, towerOffsetY, autoLoop, assemblySpeed, assemblyStagger, loopInterval, bounceStrength, parallaxStrength, ambientFloat, keyColor, fillColor, envIntensity, transparentBackground, } = props;
    const canvasRef = React.useRef(null);
    const rendererRef = React.useRef(null);
    const sceneRef = React.useRef(null);
    const cameraRef = React.useRef(null);
    const towerGroupRef = React.useRef(null);
    const slabsRef = React.useRef([]);
    const envRTRef = React.useRef(null);
    const pmremRef = React.useRef(null);
    const keyLightRef = React.useRef(null);
    const fillLightRef = React.useRef(null);
    const shadowTexRef = React.useRef(null);
    const shadowMeshRef = React.useRef(null);
    const surfaceNormalTexRef = React.useRef(null);
    const surfaceRoughTexRef = React.useRef(null);
    const yawRef = React.useRef(0);
    const pitchRef = React.useRef(0);
    const elapsedRef = React.useRef(0);
    const cycleRef = React.useRef(0); // seconds into the current auto-loop cycle
    const phaseRef = React.useRef('assembling');
    const envLoadedRef = React.useRef(false);
    const startMsRef = React.useRef(0);
    // One-time renderer + scene + lights + PMREM.
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        const renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: true,
            premultipliedAlpha: false,
            powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        renderer.setClearColor(0x000000, 0);
        rendererRef.current = renderer;
        const scene = new THREE.Scene();
        scene.background = null; // NEVER assign the equirect HDRI here
        sceneRef.current = scene;
        // Camera framed so the tower fills the canvas nicely. We lookAt(0,0,0)
        // — the tower group is centred at the origin (slabs span symmetrically
        // around y=0), so the visible centroid lines up with the heading
        // (which lives at canvas vertical middle via flex alignItems: center).
        const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
        camera.position.set(0, 0.4, 8.2);
        camera.lookAt(0, 0, 0);
        cameraRef.current = camera;
        const key = new THREE.DirectionalLight(new THREE.Color(keyColor), 1.1);
        key.position.set(-2.5, 4.0, 4.5);
        scene.add(key);
        keyLightRef.current = key;
        const fill = new THREE.DirectionalLight(new THREE.Color(fillColor), 0.45);
        fill.position.set(3.0, -2.0, 2.5);
        scene.add(fill);
        fillLightRef.current = fill;
        const hemi = new THREE.HemisphereLight(0xc6d2e6, 0x10131c, 0.45);
        scene.add(hemi);
        const tower = new THREE.Group();
        scene.add(tower);
        towerGroupRef.current = tower;
        // Soft contact shadow plane below the tower, in the floor plane.
        const shCv = makeShadowCanvas();
        const shTex = new THREE.CanvasTexture(shCv);
        shTex.colorSpace = THREE.SRGBColorSpace;
        shTex.minFilter = THREE.LinearFilter;
        shTex.magFilter = THREE.LinearFilter;
        shTex.generateMipmaps = false;
        shadowTexRef.current = shTex;
        const shadowMat = new THREE.MeshBasicMaterial({
            map: shTex,
            transparent: true,
            depthWrite: false,
            opacity: 0.6,
            color: new THREE.Color(0x000000),
        });
        const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat);
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.y = -2.0;
        shadowPlane.renderOrder = -1;
        scene.add(shadowPlane);
        shadowMeshRef.current = shadowPlane;
        // Procedural surface textures (shared across all slabs in the
        // "Solid" preset). Tiny, deterministic, generated once.
        const normalCv = makeSurfaceNormalCanvas();
        const normalTex = new THREE.CanvasTexture(normalCv);
        normalTex.wrapS = THREE.RepeatWrapping;
        normalTex.wrapT = THREE.RepeatWrapping;
        normalTex.minFilter = THREE.LinearMipmapLinearFilter;
        normalTex.magFilter = THREE.LinearFilter;
        normalTex.anisotropy = 4;
        normalTex.needsUpdate = true;
        surfaceNormalTexRef.current = normalTex;
        const roughCv = makeSurfaceRoughnessCanvas();
        const roughTex = new THREE.CanvasTexture(roughCv);
        roughTex.wrapS = THREE.RepeatWrapping;
        roughTex.wrapT = THREE.RepeatWrapping;
        roughTex.minFilter = THREE.LinearMipmapLinearFilter;
        roughTex.magFilter = THREE.LinearFilter;
        roughTex.anisotropy = 4;
        roughTex.needsUpdate = true;
        surfaceRoughTexRef.current = roughTex;
        pmremRef.current = new THREE.PMREMGenerator(renderer);
        pmremRef.current.compileEquirectangularShader();
        startMsRef.current = performance.now();
        return () => {
            renderer.dispose();
            pmremRef.current?.dispose();
            pmremRef.current = null;
            envRTRef.current?.dispose();
            envRTRef.current = null;
            shadowTexRef.current?.dispose();
            shadowTexRef.current = null;
            surfaceNormalTexRef.current?.dispose();
            surfaceNormalTexRef.current = null;
            surfaceRoughTexRef.current?.dispose();
            surfaceRoughTexRef.current = null;
            shadowPlane.material.dispose();
            shadowPlane.geometry.dispose();
            for (const s of slabsRef.current) {
                s.mat.dispose();
                s.mesh.geometry.dispose();
                s.labelMesh.material.dispose();
                s.labelMesh.geometry.dispose();
                s.labelTex.dispose();
                if (s.seamMesh) {
                    s.seamMat?.dispose();
                    s.seamMesh.geometry.dispose();
                }
            }
            slabsRef.current = [];
            rendererRef.current = null;
            sceneRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // Resize.
    React.useEffect(() => {
        const renderer = rendererRef.current;
        const camera = cameraRef.current;
        if (!renderer || !camera)
            return;
        const w = Math.max(1, Math.floor(size.width));
        const h = Math.max(1, Math.floor(size.height));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }, [size.width, size.height]);
    // HDRI rebuild on key/fill change. PMREM-prefilter, assigned to
    // scene.environment ONLY (never scene.background — that would render
    // the equirect image directly to the canvas).
    React.useEffect(() => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const pmrem = pmremRef.current;
        if (!renderer || !scene || !pmrem)
            return;
        const cv = makeStudioEnv(keyColor, fillColor);
        const eqTex = new THREE.CanvasTexture(cv);
        eqTex.mapping = THREE.EquirectangularReflectionMapping;
        eqTex.colorSpace = THREE.SRGBColorSpace;
        const rt = pmrem.fromEquirectangular(eqTex);
        eqTex.dispose();
        envRTRef.current?.dispose();
        envRTRef.current = rt;
        scene.environment = rt.texture;
        envLoadedRef.current = true;
    }, [keyColor, fillColor]);
    // Live update — light colours.
    React.useEffect(() => {
        keyLightRef.current?.color.set(keyColor);
        fillLightRef.current?.color.set(fillColor);
    }, [keyColor, fillColor]);
    // Build (or rebuild) slabs. Re-run when topology / dimensions / material
    // type change. Style-only sliders (colors, intensities, seam strength)
    // mutate in place in the live-update effects below.
    React.useEffect(() => {
        const tower = towerGroupRef.current;
        if (!tower)
            return;
        const n = Math.max(3, Math.min(MAX_TIERS, Math.round(tierCount)));
        // Tear down old.
        for (const s of slabsRef.current) {
            tower.remove(s.group);
            s.mat.dispose();
            s.mesh.geometry.dispose();
            s.labelMesh.material.dispose();
            s.labelMesh.geometry.dispose();
            s.labelTex.dispose();
            if (s.seamMesh) {
                s.seamMat?.dispose();
                s.seamMesh.geometry.dispose();
            }
        }
        slabsRef.current = [];
        const slabGeom = buildSlabGeometry(slabWidth, slabDepth, slabThickness, slabBevel);
        // Rotate the extruded geometry so its visible "face" points up (+Y).
        // ExtrudeGeometry builds along +Z; we want the slab to lie flat in
        // the X–Z plane with its top normal pointing up. Three.js rotates
        // the BufferAttribute in place — apply once on the shared geometry.
        slabGeom.rotateX(-Math.PI / 2);
        // Total stack height for centering. slabSpan = N*thickness + (N-1)*gap.
        const totalH = n * slabThickness + (n - 1) * slabGap;
        const baseY = -totalH / 2 + slabThickness / 2;
        for (let i = 0; i < n; i++) {
            // i=0 is the TOP of the tower (Tier 1 = CDN by default). So Tier i
            // sits at the (n-1-i)th level from the bottom.
            const fromBottom = n - 1 - i;
            const targetY = baseY + fromBottom * (slabThickness + slabGap);
            // Material — three modes share the same MeshPhysicalMaterial shell.
            const baseColor = useAccentColor
                ? accentColor
                : (perTierColors[i] ?? perTierColors[perTierColors.length - 1] ?? '#7aa9ff');
            const matParams = (() => {
                if (slabMaterial === 'metal') {
                    return {
                        color: new THREE.Color(baseColor),
                        metalness: 1.0,
                        roughness: 0.18,
                        clearcoat: 0.5,
                        clearcoatRoughness: 0.15,
                        envMapIntensity: envIntensity,
                    };
                }
                if (slabMaterial === 'frosted') {
                    return {
                        color: new THREE.Color(baseColor),
                        metalness: 0.0,
                        roughness: 0.42,
                        transmission: 0.78,
                        thickness: slabThickness * 1.2,
                        ior: 1.45,
                        clearcoat: 0.6,
                        clearcoatRoughness: 0.25,
                        attenuationDistance: 1.8,
                        attenuationColor: new THREE.Color(baseColor),
                        envMapIntensity: envIntensity,
                    };
                }
                if (slabMaterial === 'glass') {
                    return {
                        color: new THREE.Color(baseColor),
                        metalness: 0.0,
                        roughness: 0.08,
                        transmission: 0.96,
                        thickness: slabThickness * 1.4,
                        ior: 1.5,
                        clearcoat: 1.0,
                        clearcoatRoughness: 0.05,
                        attenuationDistance: 2.0,
                        attenuationColor: new THREE.Color(baseColor),
                        specularIntensity: 1.0,
                        envMapIntensity: envIntensity,
                    };
                }
                // 'solid' — opaque PBR with procedural surface texture.
                // Concrete-tinted base color (a faint cool grey mixed with
                // the tier color) gives the slab a physical "infrastructure
                // rack" feel without losing the brand accent.
                const accent = new THREE.Color(baseColor);
                const tinted = accent.clone().lerp(new THREE.Color('#c8cdd6'), 0.35);
                return {
                    color: tinted,
                    metalness: 0.0,
                    roughness: 0.55,
                    clearcoat: 0.18,
                    clearcoatRoughness: 0.55,
                    envMapIntensity: envIntensity * 0.85,
                    sheen: 0.15,
                    sheenColor: new THREE.Color('#ffffff'),
                    sheenRoughness: 0.7,
                };
            })();
            const mat = new THREE.MeshPhysicalMaterial(matParams);
            mat.transparent = slabMaterial === 'glass' || slabMaterial === 'frosted';
            // Apply procedural surface texture in "solid" mode — subtle
            // brushed normal + roughness variation gives the slab the
            // character of a real cast/machined panel rather than a CG
            // primitive. The textures REPEAT per slab face for tactile
            // micro-detail without obvious tiling.
            if (slabMaterial === 'solid') {
                const normalTex = surfaceNormalTexRef.current;
                const roughTex = surfaceRoughTexRef.current;
                if (normalTex) {
                    mat.normalMap = normalTex;
                    mat.normalScale = new THREE.Vector2(0.18, 0.18);
                    // Repeat scaled to the slab's world size so density looks
                    // even across slabs of different dimensions.
                    normalTex.repeat.set(Math.max(1, slabWidth / 1.0), Math.max(1, slabDepth / 1.0));
                }
                if (roughTex) {
                    mat.roughnessMap = roughTex;
                }
            }
            const group = new THREE.Group();
            const mesh = new THREE.Mesh(slabGeom.clone(), mat);
            group.add(mesh);
            // Label — a thin plane sitting just above the top face of the
            // slab (y = thickness/2 + small offset). Front-facing (normal +Z)
            // so the camera looking from (0, 0.4, 8.2) sees it square-on.
            // Actually we'll attach to the FRONT face of the slab (z = depth/2)
            // so the label is visible head-on like a server-rack faceplate.
            const labelCanvas = makeLabelCanvas(labels[i] ?? '', labelColor);
            const labelTex = new THREE.CanvasTexture(labelCanvas);
            labelTex.colorSpace = THREE.SRGBColorSpace;
            labelTex.minFilter = THREE.LinearFilter;
            labelTex.magFilter = THREE.LinearFilter;
            labelTex.generateMipmaps = false;
            labelTex.anisotropy = 4;
            // Label plane width: span the slab front face; height: slab thickness.
            const labelGeom = new THREE.PlaneGeometry(slabWidth * 0.94, slabThickness * 0.78);
            const labelMat = new THREE.MeshBasicMaterial({
                map: labelTex,
                transparent: true,
                depthWrite: false,
                blending: THREE.NormalBlending,
                toneMapped: false,
            });
            const labelMesh = new THREE.Mesh(labelGeom, labelMat);
            // Slightly in FRONT of the slab's front face so it reads above
            // the glass refraction. Front face is at z = +slabDepth/2.
            labelMesh.position.set(0, 0, slabDepth / 2 + 0.002);
            group.add(labelMesh);
            // Seam — thin emissive box BELOW this slab (in the gap between
            // slab i and slab i+1). Skip the bottom slab (no gap below).
            let seamMesh = null;
            let seamMat = null;
            if (fromBottom > 0 && slabGap > 0.005) {
                const seamHeight = Math.min(slabGap * 0.32, 0.04);
                const seamGeom = new THREE.BoxGeometry(slabWidth * 0.985, seamHeight, slabDepth * 0.985);
                seamMat = new THREE.MeshBasicMaterial({
                    color: new THREE.Color(seamColor),
                    transparent: true,
                    opacity: Math.min(1.0, seamStrength),
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                    toneMapped: false,
                });
                seamMesh = new THREE.Mesh(seamGeom, seamMat);
                // Position: directly below this slab's bottom face.
                seamMesh.position.set(0, -slabThickness / 2 - slabGap / 2, 0);
                group.add(seamMesh);
            }
            // Initial pose: above the target (will drop in when releaseAt is hit).
            group.position.set(0, targetY + 2.5, 0);
            group.visible = false;
            tower.add(group);
            // Release schedule — bottom-up. fromBottom=0 is the foundation; it
            // drops first. fromBottom=n-1 is the top; drops last.
            const releaseAt = fromBottom * assemblyStagger;
            slabsRef.current.push({
                group,
                mesh,
                labelMesh,
                labelTex,
                seamMesh,
                mat,
                seamMat,
                targetY,
                currentY: targetY + 2.5,
                velocity: 0,
                releaseAt,
                visible: false,
            });
        }
        // Dispose the prototype geometry we cloned for each mesh.
        slabGeom.dispose();
        // Reset cycle state on rebuild.
        cycleRef.current = 0;
        phaseRef.current = 'assembling';
        // Position the contact shadow under the foundation.
        const shadow = shadowMeshRef.current;
        if (shadow) {
            const foundationY = baseY; // lowest slab
            shadow.position.y = foundationY - slabThickness / 2 - 0.01;
            shadow.scale.set(slabWidth * 2.0, slabDepth * 2.2, 1);
        }
    }, [
        tierCount,
        slabWidth,
        slabDepth,
        slabThickness,
        slabGap,
        slabBevel,
        slabMaterial,
        assemblyStagger,
        // labels & colors change → we rebuild because they affect texture/material
        // (cheaper alternatives would mutate-in-place; safe to keep here because
        // label+color edits are infrequent and the slab count is ≤ 8).
        labels.join(''),
        perTierColors.join(''),
        useAccentColor,
        accentColor,
        labelColor,
        seamColor,
    ]);
    // Live updates — env intensity, seam strength, transparency clear flag.
    React.useEffect(() => {
        for (const s of slabsRef.current) {
            s.mat.envMapIntensity = envIntensity;
            if (s.seamMat) {
                s.seamMat.opacity = Math.min(1.0, seamStrength);
            }
        }
    }, [envIntensity, seamStrength]);
    React.useEffect(() => {
        const renderer = rendererRef.current;
        if (!renderer)
            return;
        // Alpha = 0 always — the <crazygl-stage> CSS background provides the
        // bg color (or stays transparent). Keeping the WebGL clear at alpha=0
        // lets the CSS bg show through unchanged. The toggle is honored
        // purely via the stage's CSS style.
        renderer.setClearColor(0x000000, 0);
    }, [transparentBackground]);
    // Auto-loop schedule helpers. Total assembly span = (n-1)*stagger + 1.4s
    // (the trailing 1.4 lets the final slab finish its spring).
    const computeSchedule = React.useCallback(() => {
        const n = slabsRef.current.length;
        const stagger = assemblyStagger;
        const assembleDur = Math.max(0.2, (n - 1) * stagger + 1.4) / Math.max(0.1, assemblySpeed);
        return {
            assembleDur,
            holdDur: Math.max(0.4, loopInterval),
            disassembleDur: assembleDur * 0.8,
            gapDur: 0.4,
        };
    }, [assemblyStagger, assemblySpeed, loopInterval]);
    useHeroAnimationFrame(rootRef, ({ delta }) => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        const tower = towerGroupRef.current;
        if (!renderer || !scene || !camera || !tower)
            return;
        // Gate first paint until PMREM completes — otherwise transmission
        // materials render with no env map (≈ matte grey) for a frame.
        const now = performance.now();
        if (!envLoadedRef.current && now - startMsRef.current < 1500) {
            renderer.setClearColor(0x000000, 0);
            renderer.clear();
            return;
        }
        const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
        elapsedRef.current += dt;
        // Tower group offset.
        tower.position.x = towerOffsetX;
        tower.position.y = towerOffsetY;
        // Pointer parallax — ±~6° yaw / ±~4° pitch at parallaxStrength=1.
        // input.x/y are 0..1. In scroll mode, input.y = scroll progress and
        // input.x = 0.5; both still feed through.
        const px = (input?.x ?? 0.5) * 2 - 1;
        const py = (input?.y ?? 0.5) * 2 - 1;
        const targetYaw = -px * (Math.PI / 30) * parallaxStrength; // ±6° at strength=1
        const targetPitch = py * (Math.PI / 45) * parallaxStrength; // ±4°
        const ease = expEase(delta, 6.0);
        yawRef.current += (targetYaw - yawRef.current) * ease;
        pitchRef.current += (targetPitch - pitchRef.current) * ease;
        tower.rotation.y = yawRef.current;
        tower.rotation.x = pitchRef.current;
        const slabs = slabsRef.current;
        const N = slabs.length;
        if (N === 0) {
            renderer.render(scene, camera);
            return;
        }
        // ── Cycle progression ────────────────────────────────────────────────
        // Two modes: autoLoop=true → assemble → hold → disassemble → gap → loop.
        // autoLoop=false → scroll-driven, no schedule.
        if (autoLoop && !reducedMotion) {
            cycleRef.current += dt;
            const sched = computeSchedule();
            switch (phaseRef.current) {
                case 'assembling':
                    if (cycleRef.current >= sched.assembleDur) {
                        phaseRef.current = 'holding';
                        cycleRef.current = 0;
                    }
                    break;
                case 'holding':
                    if (cycleRef.current >= sched.holdDur) {
                        phaseRef.current = 'disassembling';
                        cycleRef.current = 0;
                    }
                    break;
                case 'disassembling':
                    if (cycleRef.current >= sched.disassembleDur) {
                        phaseRef.current = 'gap';
                        cycleRef.current = 0;
                    }
                    break;
                case 'gap':
                    if (cycleRef.current >= sched.gapDur) {
                        phaseRef.current = 'assembling';
                        cycleRef.current = 0;
                    }
                    break;
            }
        }
        else if (reducedMotion) {
            // In reduced-motion, snap to fully-assembled and hold.
            phaseRef.current = 'holding';
        }
        // Determine each slab's "released" state.
        // Assembling: bottom-up. Slab i (counting bottomUp = N-1-arrayIndex)
        // is released when cycleRef.current >= releaseAt/speed.
        // Disassembling: top-down. Same releaseAt schedule REVERSED.
        // Holding: all released.
        // Gap: all hidden.
        const speedFactor = Math.max(0.1, assemblySpeed);
        for (let i = 0; i < N; i++) {
            const s = slabs[i];
            let released = false;
            let dropY = s.targetY + 2.5; // hidden position
            if (reducedMotion) {
                // Reduced motion → static fully-assembled tower.
                released = true;
                s.currentY = s.targetY;
                s.velocity = 0;
                s.group.position.y = s.targetY;
                s.group.visible = true;
                s.group.scale.setScalar(1);
                s.mat.opacity = 1.0;
                continue;
            }
            if (autoLoop) {
                if (phaseRef.current === 'assembling') {
                    const ra = s.releaseAt / speedFactor;
                    if (cycleRef.current >= ra) {
                        released = true;
                    }
                }
                else if (phaseRef.current === 'holding') {
                    released = true;
                }
                else if (phaseRef.current === 'disassembling') {
                    // Top-down departure: the slab that arrived LAST is the
                    // first to fly away. releaseAt grows with `fromBottom`, so
                    // the top slab has the largest releaseAt. Its "leave" time
                    // in the disassemble phase is 0; the foundation leaves last.
                    const topReleaseAt = ((N - 1) * assemblyStagger) / speedFactor;
                    const leaveAt = topReleaseAt - s.releaseAt / speedFactor;
                    if (cycleRef.current >= leaveAt) {
                        // Slab releases its target → drifts up to dropY.
                        released = false;
                        dropY = s.targetY + 2.5;
                    }
                    else {
                        released = true;
                    }
                }
                else if (phaseRef.current === 'gap') {
                    released = false;
                    // Reset position to above so the next assemble phase starts clean.
                    s.currentY = s.targetY + 2.5;
                    s.velocity = 0;
                    dropY = s.targetY + 2.5;
                }
            }
            else {
                // Scroll-driven. input.y is the scroll progress (0..1 through
                // the hero). Slab `fromBottom` is released when scroll crosses
                // (fromBottom + 1) / N.
                const fromBottom = (N - 1) - i;
                const scrollY = input?.y ?? 0.5;
                // Map scroll [0..1] → assembly progress [0..1] with a touch
                // of headroom so the user doesn't need to scroll all the way
                // to the end to see the foundation.
                const progress = THREE.MathUtils.clamp(scrollY * 1.1 - 0.05, 0, 1);
                const threshold = (fromBottom + 0.5) / N;
                if (progress >= threshold)
                    released = true;
            }
            s.visible = released || s.currentY < s.targetY + 2.3;
            s.group.visible = s.visible;
            // Spring oscillator toward the active target. When released, the
            // target is targetY; when not, it's targetY + 2.5 (the hidden
            // pose). Default (bounceStrength=0) is critically damped — no
            // overshoot, a "soft thunk" landing. Higher bounceStrength
            // reduces damping so the user can dial in jelly if desired.
            //
            //   Critically damped: damping = 2 * sqrt(K*m). With m=1 here,
            //   damping_crit = 2 * sqrt(K).
            //
            //   bounceStrength=0   → damping ratio ζ ≈ 1.05 (slight over-damp)
            //   bounceStrength=1   → ζ ≈ 0.55 (visible bounce)
            //   bounceStrength=1.5 → ζ ≈ 0.32 (jelly)
            const target = released ? s.targetY : dropY;
            const K = 120 * speedFactor; // stiffness
            const critDamp = 2 * Math.sqrt(K); // critical damping
            const zeta = Math.max(0.32, 1.05 - bounceStrength * 0.5);
            const damping = critDamp * zeta;
            const a = K * (target - s.currentY) - damping * s.velocity;
            s.velocity += a * dt;
            s.currentY += s.velocity * dt;
            // Hard clamp: when bounceStrength is 0 and we're moving downward
            // to the target, never overshoot past it. This guarantees a
            // "planted" landing free of any sub-pixel oscillation residue.
            if (bounceStrength <= 0.02 && released && s.currentY < s.targetY) {
                s.currentY = s.targetY;
                s.velocity = 0;
            }
            s.group.position.y = s.currentY;
            // Ambient micro-float (only after release, only when assembled
            // "enough"). Adds a tiny bob so the tower never reads as 100%
            // static.
            if (released && Math.abs(s.currentY - s.targetY) < 0.04) {
                const phase = elapsedRef.current * 0.7 + i * 0.4;
                s.group.position.y += Math.sin(phase) * 0.012 * ambientFloat;
            }
            // Fade-in / fade-out via material opacity for translucent modes
            // only (glass/frosted). Solid and metal are opaque; we hide
            // them via the group's visibility flag only.
            if (slabMaterial === 'glass' || slabMaterial === 'frosted') {
                const distFromTarget = Math.abs(s.currentY - s.targetY);
                // Fully opaque at target; fade as the slab is far above its
                // resting place (so the entry doesn't pop).
                const op = THREE.MathUtils.clamp(1 - distFromTarget / 1.2, 0.0, 1.0);
                s.mat.opacity = released ? Math.max(op, 0.85) : op;
                s.mat.needsUpdate = false;
            }
            // Label opacity rides the slab opacity too (so the label fades
            // with the body during entry/exit).
            const labelMat = s.labelMesh.material;
            const distFromTargetL = Math.abs(s.currentY - s.targetY);
            const labelOp = THREE.MathUtils.clamp(1 - distFromTargetL / 0.8, 0.0, 1.0);
            labelMat.opacity = released ? Math.max(labelOp, 0.92) : labelOp;
            // Seam glow rides the slab opacity too (no seam in mid-air).
            if (s.seamMat) {
                const seamOp = THREE.MathUtils.clamp(1 - distFromTargetL / 0.6, 0.0, 1.0);
                s.seamMat.opacity = released
                    ? Math.min(1.0, seamStrength) * Math.max(seamOp, 0.92)
                    : Math.min(1.0, seamStrength) * seamOp;
            }
        }
        renderer.render(scene, camera);
    });
    return (_jsx("canvas", { ref: canvasRef, className: "crazygl-ist-canvas", "aria-hidden": "true" }));
}
