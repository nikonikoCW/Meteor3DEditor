// Validate a complete snapshot before saveScene replaces any scene objects.
const number = (min, max) => v => Number.isFinite(v) && v >= min && v <= max;
const boolean = v => typeof v === 'boolean';
const color = v => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const choice = (...choices) => v => choices.includes(v);

const shape = {
    version: choice(2),
    sky: {
        mode: choice('color', 'hdr', 'dynamic'), color,
        dynamic: {
            clouds: boolean, coverage: number(0, 1), wind: boolean, windSpeed: number(0, 4),
            quality: choice('low', 'medium', 'high', 'ultra')
        },
        hdr: {
            url: v => v === null || (typeof v === 'string' && v.trim().length > 0 &&
                !/^(?!https?:)[a-z][\w+.-]*:/i.test(v.trim())),
            rotationDeg: number(-180, 180), autoRotate: boolean, speedDegPerSec: number(-30, 30),
            backgroundIntensity: number(0, 5), blurriness: number(0, 1)
        }
    },
    reflection: { source: choice('none', 'hdr'), intensity: number(0, 5) },
    location: {
        source: choice('gis', 'manual'), longitude: number(-180, 180),
        latitude: number(-90, 90), altitudeM: number(0, 30000)
    },
    time: {
        mode: choice('fixed', 'simulated', 'realtime'),
        startUtc: v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)
            && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v,
        display: choice('timezone', 'solar'),
        timeZone: v => {
            if (typeof v !== 'string' || !v || v.length > 80) return false;
            try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; }
            catch { return false; }
        },
        speed: number(-1, 1), autoPlay: boolean, loopDay: boolean
    },
    lighting: {
        mode: choice('off', 'manual'),
        manual: {
            ambient: number(0, 5), hemisphere: number(0, 5), key: number(0, 10),
            fill: number(0, 10), head: number(0, 10), azimuth: number(-180, 180),
            elevation: number(-90, 90), exposure: number(0.1, 3)
        }
    }
};

function matches(value, rule) {
    if (typeof rule === 'function') return rule(value);
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === Object.keys(rule).length
        && Object.entries(rule).every(([key, validator]) => matches(value[key], validator));
}

// Older editors may still save P1 snapshots, but cannot overwrite newer settings.
const { time, location, sky, ...common } = shape;
const { dynamic, ...legacySky } = sky;
const legacy = { ...common, version: choice(1), sky: { ...legacySky, mode: choice('color', 'hdr') } };
const solar = {
    ...shape, version: choice(3),
    sky: { ...sky, dynamic: { ...dynamic, visited: boolean } },
    lighting: {
        ...shape.lighting, mode: choice('off', 'manual', 'solar'),
        solar: {
            intensity: number(0, 10), hemisphere: number(0, 5), night: number(0, 1),
            head: number(0, 5), exposure: number(0.1, 3),
            linkGaussian: boolean, gaussianFloor: number(0, 1), linkReflection: boolean, linkWeather: boolean
        }
    }
};

const profile = { hdr: sky.hdr, lighting: solar.lighting, reflection: shape.reflection };
const validHdr = (mode, hdr, reflection) => hdr.url !== null ||
    (mode !== 'hdr' && reflection.source === 'none');
const modes = ['color', 'dynamic', 'hdr'];
const independent = {
    ...solar, version: choice(4),
    profiles: Object.fromEntries(modes.map(mode => [mode, entry => entry === null ||
        (matches(entry, profile) && validHdr(mode, entry.hdr, entry.reflection))]))
};

module.exports = function validEnvironment(config) {
    if (!Number.isInteger(config?.version)) return false;
    const schema = [null, legacy, shape, solar, independent][config.version];
    return !!schema && matches(config, schema) && validHdr(config.sky.mode, config.sky.hdr, config.reflection)
        && (config.version !== 4 || config.profiles[config.sky.mode] === null);
};

// The incoming snapshot has already passed the strict schema check above.
module.exports.canReplace = (existing, incoming) => !existing ||
    ([1, 2, 3, 4].includes(existing.version) && incoming?.version >= existing.version);
