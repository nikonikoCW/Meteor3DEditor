import { normalizeLighting, REFERENCE_LIGHTING } from '../LightingManager.js';

// Preview-only defaults. Older scene snapshots may contain weather; never restore it.
export const PREVIEW_WEATHER = Object.freeze({
    rain: Object.freeze({ enabled: false, count: 1000, speed: 2 }),
    snow: Object.freeze({ enabled: false, count: 1000, speed: 1, size: 0.5, opacity: 0.8, color: '#ffffff' })
});

export const HDR_DEFAULTS = Object.freeze({
    rotationDeg: 0, autoRotate: false, speedDegPerSec: 1, backgroundIntensity: 1, blurriness: 0
});

export const SKY_DEFAULTS = Object.freeze({
    clouds: true, coverage: 0.3, wind: false, windSpeed: 1, quality: 'medium', visited: false
});

export const SOLAR_DEFAULTS = Object.freeze({
    intensity: 3, hemisphere: 1.5, night: 0.38, head: 0.25, exposure: 1,
    linkGaussian: true, gaussianFloor: 0.08, linkReflection: true, linkWeather: true
});

export const ENVIRONMENT_VERSIONS = [1, 2, 3, 4];
export const ENVIRONMENT_MODES = ['color', 'dynamic', 'hdr'];

export const LOCATION_DEFAULTS = Object.freeze({
    source: 'gis', longitude: 120.62, latitude: 31.32, altitudeM: 10
});

function defaultTime() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    return {
        mode: 'fixed', startUtc: today + 'T04:00:00.000Z',
        display: 'timezone', timeZone: 'Asia/Shanghai',
        speed: 0.1, autoPlay: true, loopDay: false
    };
}

export function readEnvironment(metadata = {}) {
    const config = metadata.environmentConfig;
    if (config && !ENVIRONMENT_VERSIONS.includes(config.version)) {
        throw new Error('场景环境配置版本不受支持，请升级编辑器后再打开');
    }
    const url = config ? config.sky?.hdr?.url ?? null : metadata.environmentUrl || null;
    const sky = config?.sky;
    const lighting = config?.lighting;
    const { enabled, ...manual } = normalizeLighting(lighting?.manual ?? metadata.lightingConfig);
    const result = {
        version: 4,
        profiles: structuredClone(config?.profiles ?? { color: null, dynamic: null, hdr: null }),
        sky: {
            mode: sky?.mode ?? (url ? 'hdr' : 'color'),
            color: sky?.color ?? '#000000',
            hdr: { url, ...HDR_DEFAULTS, ...sky?.hdr },
            dynamic: { ...SKY_DEFAULTS, ...sky?.dynamic, visited: sky?.mode === 'dynamic' || !!sky?.dynamic?.visited }
        },
        location: { ...LOCATION_DEFAULTS, ...config?.location },
        // The editor always opens at the saved time. SDK playback is session-only.
        time: { ...defaultTime(), ...config?.time, mode: 'fixed' },
        reflection: { source: url ? 'hdr' : 'none', intensity: 1, ...config?.reflection },
        lighting: {
            mode: lighting?.mode ?? (enabled ? 'manual' : 'off'), manual,
            solar: { ...SOLAR_DEFAULTS, ...lighting?.solar }
        }
    };
    const { profiles } = result;
    const active = result.sky.mode;
    // Keep a legacy reflection asset available in HDR mode, without loading it
    // behind a solid background or the procedural sky.
    const legacy = active !== 'hdr' && url ? { hdr: result.sky.hdr, reflection: result.reflection }
        : [profiles.color, profiles.dynamic].find(entry => entry?.hdr.url);
    if (active !== 'hdr' && !profiles.hdr && legacy) {
        profiles.hdr = {
            hdr: { ...legacy.hdr }, reflection: { ...legacy.reflection, source: 'hdr' },
            lighting: structuredClone(result.lighting)
        };
    }
    if (active !== 'color' && !profiles.color && result.lighting.mode === 'manual') {
        profiles.color = {
            hdr: { ...HDR_DEFAULTS, url: null }, reflection: { source: 'none', intensity: 1 },
            lighting: structuredClone(result.lighting)
        };
    }
    for (const mode of ENVIRONMENT_MODES) {
        if (profiles[mode]) normalizeMode(mode, profiles[mode], profiles[mode]);
    }
    normalizeMode(active, result.sky, result);
    return result;
}

// Each mode owns exactly one lighting source. Apply this on migration and
// activation so a previously saved mixed profile cannot override the sun.
function normalizeMode(mode, sky, settings) {
    if (mode === 'hdr') {
        settings.reflection.source = 'hdr';
        settings.lighting.mode = 'off';
        return;
    }
    sky.hdr = { ...HDR_DEFAULTS, url: null };
    settings.reflection = { source: 'none', intensity: 1 };
    if (mode === 'dynamic') {
        settings.lighting.mode = 'solar';
        settings.lighting.solar = { ...SOLAR_DEFAULTS };
    } else if (settings.lighting.mode === 'solar') {
        settings.lighting.mode = 'manual';
    }
}

export function manualLights(lighting) {
    return { ...lighting.manual, enabled: lighting.mode === 'manual' };
}

// Only inactive modes need a slot. Color, atmosphere, location and time each
// already have a single owner. Never snapshot playback, textures or weather.
export function modeSnapshot(config) {
    const { sky, reflection, lighting, profiles } = config;
    return structuredClone({ sky, reflection, lighting, profiles });
}

export function selectEnvironmentMode(config, mode) {
    if (!ENVIRONMENT_MODES.includes(mode)) throw new RangeError('未知环境模式');
    const next = modeSnapshot(config);
    const { sky, profiles } = next;
    if (mode === sky.mode) return next;
    profiles[sky.mode] = { hdr: sky.hdr, lighting: next.lighting, reflection: next.reflection };
    const saved = profiles[mode];
    profiles[mode] = null;
    sky.mode = mode;
    if (mode === 'dynamic') sky.dynamic.visited = true;
    if (saved) {
        sky.hdr = saved.hdr;
        next.lighting = saved.lighting;
        next.reflection = saved.reflection;
    } else {
        const { enabled, ...manual } = REFERENCE_LIGHTING;
        sky.hdr = { ...HDR_DEFAULTS, url: null };
        next.reflection = { source: 'none', intensity: 1 };
        next.lighting = { mode: 'manual', manual, solar: { ...SOLAR_DEFAULTS } };
    }
    normalizeMode(mode, sky, next);
    return next;
}
