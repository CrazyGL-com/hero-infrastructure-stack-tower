import * as React from 'react';
type SlabMaterial = 'solid' | 'glass' | 'frosted' | 'metal';
interface StageProps {
    rootRef: React.RefObject<HTMLElement | null>;
    size: {
        width: number;
        height: number;
        dpr: number;
    };
    input: {
        x: number;
        y: number;
        active: boolean;
        mode?: string;
    };
    seed: number;
    reducedMotion: boolean;
    tierCount: number;
    labels: string[];
    perTierColors: string[];
    useAccentColor: boolean;
    accentColor: string;
    slabMaterial: SlabMaterial;
    seamColor: string;
    seamStrength: number;
    labelColor: string;
    slabWidth: number;
    slabDepth: number;
    slabThickness: number;
    slabGap: number;
    slabBevel: number;
    towerOffsetX: number;
    towerOffsetY: number;
    autoLoop: boolean;
    assemblySpeed: number;
    assemblyStagger: number;
    loopInterval: number;
    bounceStrength: number;
    parallaxStrength: number;
    ambientFloat: number;
    keyColor: string;
    fillColor: string;
    envIntensity: number;
    transparentBackground: boolean;
}
export default function TowerStage(props: StageProps): import("react/jsx-runtime").JSX.Element;
export {};
