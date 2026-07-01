import * as React from 'react';
import CrazyGLWrapper, {
	useContent,
	useHeroReady,
	type HeroComponentProps,
} from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';

/* ─────────────────────────────────────────────────────────────────────────
   Infrastructure Stack Tower — translucent labelled slabs (CDN → Edge →
   API → Services → Database → Storage, configurable) stacked into a
   vertical tower. Each slab drops in tier-by-tier from the ground up with
   a critically-damped harmonic oscillator bounce; thin emissive seams glow
   between slabs; the camera parallax-tilts to pointer.

   Physics / motion statement
     - Slab material: THREE.MeshPhysicalMaterial. Glass mode = real
       `transmission` (refractive pass), `thickness`, `clearcoat`. Frosted
       softens with higher `roughness` + lower `transmission`. Metal swaps
       to `metalness=1, roughness=0.15` (Cook-Torrance microfacet). All
       three modes inherit a PMREM-prefiltered procedural HDRI so the
       reflections are physically grounded.
     - Each slab i has a `targetY` (its rest height in the tower) and an
       animated `y` driven by a per-frame oscillator:
           a = stiffness * (target - y) - damping * v
           v += a * dt
           y += v * dt
       Critically-damped-ish: with stiffness 90 and damping 12 we get a
       single visible overshoot, then settle. (Robert Bridson, "Fluid
       Simulation for CG"; the standard CSS spring formulation.)
     - The slab enters at `targetY + dropHeight` once its release time
       arrives (`releaseAt = i * stagger / speed`). Before release the slab
       hovers above the stack with opacity 0 (it's hidden).
     - Auto-loop schedule: assembly takes ~`(N-1)*stagger + 1.4` seconds,
       then `holdSeconds = loopInterval`, then disassemble in reverse,
       then loop.
     - Scroll-driven mode: slabs unlock as scroll progress crosses
       `(i+1)/N`. Smooth: each slab's release time is `i / N` of the
       hero's visible scroll range.
     - Pointer parallax: ±~6° yaw / ±~4° pitch with exponential easing
       (`lerp(current, target, 1 - exp(-dt*k))`, frame-rate independent).
     - HDRI: procedural studio (vertical sky→floor + scattered radial
       softboxes — no horizontal continuous structure per the "metal /
       mercury / chrome" entry of the algorithm catalog). PMREM-prefiltered
       and assigned to scene.environment ONLY (never scene.background).
     - Seams: thin emissive boxes between slabs. Color + intensity
       configurable.

   Coordinate spaces
     world   — three world units. Tower centred at origin; slabs span ~2.6
               wide × 0.35 tall each; the foundation sits at y = -slabsHeight/2.
     uv      — slab plane UVs (0..1), used by the label CanvasTexture map.
     u_input — wrapper pointer 0..1 (top-left origin) — converted to
               ±1 centered for the parallax target.
     scroll  — useScrollProgress is wrapper-injected via `scroll` prop; 0
               at hero top, 1 at hero bottom of the viewport.

   Click handling
     onCTAClick: string | ((e) => void) — single prop, type-dispatched at
     click time. URL string from the customizer; function callback from
     code. See the SKILL catalog "button → URL or callback" pattern.

   References
     - three.js MeshPhysicalMaterial (transmission BRDF) — examples/
       webgl_materials_physical_transmission.html.
     - "Real Shading in Unreal Engine 4" (Karis 2013) for the PBR
       microfacet background.
     - hero-card-stack for the procedural HDRI + contact shadow pattern
       this hero re-uses.
   ───────────────────────────────────────────────────────────────────────── */

const TowerStage = React.lazy(() => import('./TowerStage'));

type ContentAlign = 'start' | 'center' | 'end';
type SlabMaterial = 'solid' | 'glass' | 'frosted' | 'metal';

function InfrastructureStackTowerHero(props: HeroComponentProps) {
	const {
		size,
		input,
		seed,
		reducedMotion,
		rootRef,
		// Tiers
		tierCount = 6,
		tier1Label = 'CDN',
		tier2Label = 'Edge',
		tier3Label = 'API',
		tier4Label = 'Services',
		tier5Label = 'Database',
		tier6Label = 'Storage',
		tier7Label = 'Backup',
		tier8Label = 'Cold archive',
		// Material
		slabMaterial = 'solid' as SlabMaterial,
		useAccentColor = true,
		accentColor = '#7aa9ff',
		tier1Color = '#9ad0ff',
		tier2Color = '#7eb6ff',
		tier3Color = '#6f9cff',
		tier4Color = '#7e83ff',
		tier5Color = '#9a73ff',
		tier6Color = '#b865ff',
		tier7Color = '#d05cff',
		tier8Color = '#e652d8',
		seamColor = '#aedcff',
		seamStrength = 0.96,
		labelColor = '#ffffff',
		// Tower
		slabWidth = 1.75,
		slabDepth = 1.7,
		slabThickness = 0.35,
		slabGap = 0.08,
		slabBevel = 0.05,
		towerOffsetX = 2.4,
		towerOffsetY = 0,
		// Assembly
		autoLoop = true,
		assemblySpeed = 1.0,
		assemblyStagger = 0.32,
		loopInterval = 4.5,
		bounceStrength = 0,
		// Motion
		parallaxStrength = 0.6,
		ambientFloat = 0.35,
		// Lighting
		keyColor = '#ffffff',
		fillColor = '#a8c6ff',
		envIntensity = 1.0,
		// Layout
		contentAlign = 'start' as ContentAlign,
		paddingX = 64,
		paddingY = 48,
		// Background
		transparentBackground = false,
		bgTop = '#0b0f1c',
		bgBottom = '#02040a',
		// CTA
		showCTA = true,
		ctaLabel = 'Explore the platform',
		ctaTextColor = '#0b1018',
		ctaBgColor = '#e6efff',
		onCTAClick = '',
		// Scroll mode comes via runtime if interactivity = scroll; we read
		// runtime input.y for that. (No extra prop needed.)
	} = props as any;

	const content = useContent(props);
	const [mounted, setMounted] = React.useState(false);
	React.useEffect(() => setMounted(true), []);

	useHeroReady(props);

	const align: React.CSSProperties =
		contentAlign === 'end'
			? { justifyContent: 'flex-end', textAlign: 'right' }
			: contentAlign === 'center'
				? { justifyContent: 'center', textAlign: 'center' }
				: { justifyContent: 'flex-start', textAlign: 'left' };

	const labels = React.useMemo(
		() => [
			tier1Label, tier2Label, tier3Label, tier4Label,
			tier5Label, tier6Label, tier7Label, tier8Label,
		],
		[
			tier1Label, tier2Label, tier3Label, tier4Label,
			tier5Label, tier6Label, tier7Label, tier8Label,
		],
	);
	const colors = React.useMemo(
		() => [
			tier1Color, tier2Color, tier3Color, tier4Color,
			tier5Color, tier6Color, tier7Color, tier8Color,
		],
		[
			tier1Color, tier2Color, tier3Color, tier4Color,
			tier5Color, tier6Color, tier7Color, tier8Color,
		],
	);

	const handleCTAClick = (e: React.MouseEvent) => {
		if (typeof onCTAClick === 'function') {
			e.preventDefault();
			onCTAClick(e);
			return;
		}
		if (typeof onCTAClick === 'string' && onCTAClick.length > 0) {
			e.preventDefault();
			window.location.href = onCTAClick;
			return;
		}
		// undefined / empty → no-op
	};

	// Show the CTA button only on the 'heading' content type so custom
	// content authors can author their own CTAs without duplicates.
	const showDefaultCta = showCTA && (props as any).contentType !== 'custom';

	return (
		<>
			<crazygl-stage
				style={
					{
						position: 'absolute',
						inset: 0,
						zIndex: 0,
						overflow: 'hidden',
						background: transparentBackground
							? 'transparent'
							: `linear-gradient(180deg, ${bgTop} 0%, ${bgBottom} 100%)`,
					} as React.CSSProperties
				}
			>
				{mounted ? (
					<React.Suspense fallback={null}>
						<TowerStage
							rootRef={rootRef}
							size={size}
							input={input}
							seed={seed}
							reducedMotion={reducedMotion}
							tierCount={tierCount}
							labels={labels}
							perTierColors={colors}
							useAccentColor={useAccentColor}
							accentColor={accentColor}
							slabMaterial={slabMaterial}
							seamColor={seamColor}
							seamStrength={seamStrength}
							labelColor={labelColor}
							slabWidth={slabWidth}
							slabDepth={slabDepth}
							slabThickness={slabThickness}
							slabGap={slabGap}
							slabBevel={slabBevel}
							towerOffsetX={towerOffsetX}
							towerOffsetY={towerOffsetY}
							autoLoop={autoLoop}
							assemblySpeed={assemblySpeed}
							assemblyStagger={assemblyStagger}
							loopInterval={loopInterval}
							bounceStrength={bounceStrength}
							parallaxStrength={parallaxStrength}
							ambientFloat={ambientFloat}
							keyColor={keyColor}
							fillColor={fillColor}
							envIntensity={envIntensity}
							transparentBackground={transparentBackground}
						/>
					</React.Suspense>
				) : null}
			</crazygl-stage>
			<crazygl-content
				style={
					{
						position: 'absolute',
						inset: 0,
						display: 'flex',
						alignItems: 'center',
						zIndex: 1,
						pointerEvents: 'none',
						padding: `${paddingY}px ${paddingX}px`,
						...align,
					} as React.CSSProperties
				}
			>
				<div className="crazygl-ist-content">
					{content.node}
					{showDefaultCta ? (
						<div className="crazygl-ist-cta-row">
							<button
								type="button"
								onClick={handleCTAClick}
								className="crazygl-ist-cta"
								style={
									{
										color: ctaTextColor,
										background: ctaBgColor,
										boxShadow:
											`0 0 0 1px rgba(255,255,255,0.08), ` +
											`0 6px 24px ${accentColor}33, ` +
											`0 0 60px ${accentColor}22`,
									} as React.CSSProperties
								}
							>
								{ctaLabel}
							</button>
						</div>
					) : null}
				</div>
			</crazygl-content>
		</>
	);
}

export { metadata };
export default function InfrastructureStackTower(props: any) {
	return (
		<CrazyGLWrapper
			hero={InfrastructureStackTowerHero}
			metadata={metadata as any}
			{...props}
		/>
	);
}
