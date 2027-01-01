import { MathUtils } from 'three';
import { manualLights } from './EnvironmentConfig.js';
import { SolarEphemeris } from './SolarEphemeris.js';

export function effectiveCoverage(sky) {
    return sky.mode === 'dynamic' && sky.dynamic.clouds ? sky.dynamic.coverage : 0;
}

// All multipliers are absolute, never relative to the preceding frame.
export function computeSolarLighting(sunWorld, coverage, solar) {
    const [x, y, z] = sunWorld;
    const day = MathUtils.smoothstep(y, -0.12, 0.18);
    const direct = MathUtils.smoothstep(y, 0, 0.15);
    return {
        day, direction: sunWorld,
        azimuth: MathUtils.radToDeg(Math.atan2(x, z)),
        elevation: MathUtils.radToDeg(Math.asin(MathUtils.clamp(y, -1, 1))),
        key: solar.intensity * direct * (1 - 0.6 * coverage),
        warmth: 1 - MathUtils.smoothstep(y, 0, 0.4),
        hemisphere: MathUtils.lerp(solar.night, solar.hemisphere, day),
        head: solar.head * day,
        exposure: solar.exposure,
        reflection: solar.linkReflection ? day : 1,
        gaussian: solar.linkGaussian ? MathUtils.lerp(solar.gaussianFloor, 1, day) : 1,
        weather: solar.linkWeather ? 0.06 + 0.94 * day : 1
    };
}

// Older viewers only understand a static light rig. Use the saved start, never playback progress.
export function compatibilityLights({ lighting, sky, location, time }) {
    if (lighting.mode !== 'solar') return manualLights(lighting);
    const { sunWorld } = new SolarEphemeris().sample(Date.parse(time.startUtc), location, { x: 0, y: 0, z: 0 });
    const { key, hemisphere, head, azimuth, elevation, exposure } =
        computeSolarLighting(sunWorld, effectiveCoverage(sky), lighting.solar);
    return { enabled: true, ambient: 0, fill: 0, key, hemisphere, head, azimuth, elevation, exposure };
}
