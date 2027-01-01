import { Color, EquirectangularReflectionMapping, MathUtils, Vector3 } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { readEnvironment, manualLights, selectEnvironmentMode } from './EnvironmentConfig.js';
import { EnvironmentClock, horizonTime, parseWallTime, wallTime } from './EnvironmentClock.js';
import { computeSolarLighting, effectiveCoverage } from './EnvironmentLighting.js';
import { SolarEphemeris } from './SolarEphemeris.js';
import { DynamicSky } from './sky/DynamicSky.js';

// Committed scene settings, temporary weather and in-flight HDR loads have separate lifetimes.
export class EnvironmentManager {
    constructor(owner, loader = new HDRLoader()) {
        this.owner = owner;
        this.loader = loader;
        this.color = new Color();
        this.config = readEnvironment();
        this.lighting = this.config.lighting;
        this.gaussians = new Map();
        this.clock = new EnvironmentClock(this.config.time);
        this.ephemeris = new SolarEphemeris();
        this.eye = new Vector3();
        this.status = { state: 'idle' };
        this.timeElapsed = 0;
        this.skyReady = Promise.resolve();
        this.dynamicSky = null;
        this.hdr = this.config.sky.hdr;
        this.angleDeg = 0;
        // 正式降水沿用原有管理器的初始参数，编辑器预览通过 preview 层单独覆盖。
        this.weatherDefaults = { rain: owner.rainManager.getConfig(), snow: owner.snowManager.getConfig() };
        this.overrides = { widget: new Map(), sdk: new Map(), preview: new Map() };
        this.request = 0;
        this.texture = null;
        this.textureUrl = null;
        this.resolveUrl = url => url;
    }

    getConfig() {
        return structuredClone(this.config);
    }

    notify() {
        this.owner.emit('environment-changed', this.getConfig());
    }

    reset() {
        this.request++;
        this.releaseSky();
        this.owner.environmentUrl = null;
        this.resolveUrl = url => url;
        this.texture?.dispose();
        this.texture = null;
        this.textureUrl = null;
        this.config = readEnvironment();
        this.clock.configure(this.config.time);
        this.previewUtc = null;
        this.restoring = false;
        this.clearOverrides();
        this.applyLighting(this.config.lighting);
        this.applySky(this.config);
        this.applyWeather();
    }

    async restore(metadata, resolveUrl = url => url, skyAssetsBaseUrl) {
        this.resolveUrl = resolveUrl;
        this.assetsBase = skyAssetsBaseUrl || resolveUrl('/sky/v1/');
        this.config = readEnvironment(metadata);
        this.syncLocation();
        this.clock.configure(this.config.time);
        this.clearOverrides();
        this.angleDeg = this.config.sky.hdr.rotationDeg;
        this.applyLighting(this.config.lighting);
        this.applyWeather();
        // Preserve the original reference even on an incomplete restore.
        this.applySky(this.config);
        return this.setSky({ sky: this.config.sky, reflection: this.config.reflection });
    }

    applySky({ sky, reflection }) {
        const { scene } = this.owner;
        this.activeSky = sky;
        this.reflection = reflection;
        const dynamic = sky.mode === 'dynamic';
        const ready = dynamic && this.status.state === 'ready';
        const background = sky.mode === 'hdr' && this.texture;
        scene.backgroundNode = ready ? this.dynamicSky.node : null;
        scene.background = background || this.color.set(sky.color);
        scene.environment = background || null;
        scene.backgroundIntensity = background ? sky.hdr.backgroundIntensity : 1;
        scene.backgroundBlurriness = background ? sky.hdr.blurriness : 0;
        this.updateSolar();
        const { hdr } = sky;
        if (!hdr.autoRotate || hdr.url !== this.hdr.url || hdr.rotationDeg !== this.hdr.rotationDeg) {
            this.angleDeg = hdr.rotationDeg;
        }
        this.hdr = hdr;
        this.applyRotation();
    }

    applyRotation() {
        const { scene } = this.owner;
        const rotation = MathUtils.degToRad(this.angleDeg);
        scene.backgroundRotation.y = rotation;
        scene.environmentRotation.y = rotation;
    }

    // Advance once per animation frame, independent of the rain and outline render passes.
    update(deltaSeconds = 0) {
        const dt = this.restoring || this.skipDelta || globalThis.document?.hidden ? 0 : Math.max(0, deltaSeconds);
        this.skipDelta = false;
        if (this.previewUtc == null) this.clock.tick(dt, this.config.location.longitude);
        const frame = this.prepareSky(dt);
        this.timeElapsed += dt;
        if (this.timeElapsed >= 0.15 && this.owner.events?.['environment-time']?.length) {
            this.timeElapsed = 0;
            this.owner.emit('environment-time', this.getState(frame));
        }
        if (!this.texture || !this.hdr.autoRotate || !this.hdr.speedDegPerSec || !(dt > 0)) return;
        const next = this.angleDeg + this.hdr.speedDegPerSec * dt;
        this.angleDeg = MathUtils.euclideanModulo(next + 180, 360) - 180;
        this.applyRotation();
    }

    syncLocation() {
        const { location } = this.config;
        const gis = this.owner.gisConfig;
        const center = gis?.enable !== false && gis?.center;
        this.gisAvailable = Number.isFinite(center?.lng) && Math.abs(center.lng) <= 180 &&
            Number.isFinite(center.lat) && Math.abs(center.lat) <= 90;
        if (location.source === 'gis' && this.gisAvailable) {
            location.longitude = center.lng;
            location.latitude = center.lat;
        }
    }

    setLocation(location) {
        this.config.location = { ...location };
        this.syncLocation();
        this.notify();
    }

    setTimeConfig(time, runtime) {
        this.previewUtc = null;
        this.config.time = { ...time };
        this.clock.configure(this.config.time, runtime);
        this.notify();
    }

    // SDK playback controls affect only the live clock, never the persisted starting time.
    setTime(value) {
        const utc = value == null ? NaN : new Date(value).getTime();
        if (!Number.isFinite(utc)) throw new RangeError('时间无效');
        this.clock.configure({ ...this.config.time, mode: 'fixed' }, { utc });
    }

    presetUtc(preset) {
        const { time, location } = this.config;
        const { date } = wallTime(this.clock.utc, time, location.longitude);
        if (preset === 'noon' || preset === 'midnight') {
            return parseWallTime(date, preset === 'noon' ? 720 : 0, time, location.longitude);
        }
        if (!['sunrise', 'sunset'].includes(preset)) throw new RangeError('未知快捷时刻');
        const sun = new SolarEphemeris();
        return horizonTime(date, time, location, preset === 'sunrise',
            utc => sun.sample(utc, location, { x: 0, y: 0, z: 0 }).altitudeDeg);
    }

    playTime(speed = this.clock.speed) {
        if (!Number.isFinite(speed) || Math.abs(speed) > 1) throw new RangeError('时间速度必须在 -1 到 1 之间');
        this.clock.configure({ ...this.config.time, mode: 'simulated', speed }, { utc: this.clock.utc, playing: true });
    }

    pauseTime() {
        if (this.clock.settings.mode === 'realtime') this.setTime(this.clock.utc);
        else this.clock.playing = false;
    }

    sampleSky() {
        const camera = this.owner.camera;
        if (camera) camera.getWorldPosition(this.eye);
        return this.ephemeris.sample(this.previewUtc ?? this.clock.utc, this.config.location, this.eye);
    }

    getState(frame = this.sampleSky()) {
        const solar = this.lighting.mode === 'solar' ? this.solarAt(frame) : null;
        return {
            environmentMode: this.config.sky.mode,
            utc: this.previewUtc ?? this.clock.utc, playing: this.clock.playing && this.previewUtc == null,
            mode: this.clock.settings.mode, speed: this.clock.speed, gisAvailable: !!this.gisAvailable,
            sunAltitude: frame.altitudeDeg, sunDirection: [...frame.sunWorld], moonDirection: [...frame.moonWorld],
            lightingMode: this.lighting.mode,
            solar: solar && { ...solar, direction: [...solar.direction] },
            sky: { ...this.status }, quality: this.dynamicSky?.quality
        };
    }

    releaseSky() {
        this.owner.scene.backgroundNode = null;
        this.dynamicSky?.dispose();
        this.dynamicSky = null;
        this.skyReady = Promise.resolve();
        this.status = { state: 'idle' };
    }

    degradeSky(error) {
        this.releaseSky();
        this.status = { state: 'fallback', message: error?.message || '天空初始化失败' };
        this.applySky(this.config);
        this.owner.emit('environment-status', this.status);
        console.warn('[Meteor3D] 动态天空已降级', error);
    }

    async startSky() {
        this.releaseSky();
        if (this.config.sky.mode !== 'dynamic' || this.owner.disposed) return;
        this.status = { state: 'loading' };
        this.owner.emit('environment-status', this.status);
        let sky;
        try {
            sky = new DynamicSky(this.owner.renderer);
            this.dynamicSky = sky;
            const base = (this.assetsBase || '/sky/v1/').replace(/\/?$/, '/');
            await sky.init(new URL(base, globalThis.location?.href));
            if (this.dynamicSky !== sky) return;
            this.status = { state: 'ready' };
            this.prepareSky(0);
            this.applySky(this.config);
        } catch (error) {
            if (!sky || this.dynamicSky === sky) this.degradeSky(error);
        }
    }

    prepareSky(seconds = 0) {
        const ready = this.status.state === 'ready';
        if (!ready && this.lighting.mode !== 'solar') return;
        const frame = this.sampleSky();
        if (this.lighting.mode === 'solar') this.updateSolar(frame);
        if (!ready) return frame;
        try {
            const sky = this.dynamicSky;
            sky.render(this.owner.camera, frame, this.activeSky.dynamic, seconds);
            const { width, height } = sky.target;
            const { quality, limited } = sky;
            if (this.status.width !== width || this.status.height !== height ||
                this.status.quality !== quality || this.status.limited !== limited) {
                this.status = { state: 'ready', width, height, quality, limited };
                this.owner.emit('environment-status', this.status);
            }
        } catch (error) {
            this.degradeSky(error);
        }
        return frame;
    }

    cancelSkyRequest() {
        this.request++;
    }

    // 当前模式内的参数调整不应取消正在下载的下一张贴图。
    setSkySettings({ sky, reflection }) {
        if (sky.mode !== this.config.sky.mode || sky.hdr.url !== this.config.sky.hdr.url) {
            throw new Error('切换环境或贴图请使用 setSky');
        }
        this.config.sky = sky;
        this.config.reflection = reflection;
        this.applySky(this.config);
        this.notify();
    }

    // Only publish after successful loading. A superseded request never changes the scene.
    async setSky({ sky, reflection, lighting, profiles, time }, beforeCommit) {
        const id = ++this.request;
        const { sky: previousSky, lighting: previousLighting } = this.config;
        const url = sky.hdr.url;
        if (sky.mode === 'hdr' && !url) throw new Error('请先在场景编辑器中为 HDR 环境选择贴图');
        const needed = url && sky.mode === 'hdr';
        const resolved = needed ? this.resolveUrl(url) : null;
        let next = resolved && resolved === this.textureUrl ? this.texture : null;
        if (needed && !next) {
            try {
                next = await this.loader.loadAsync(resolved);
            } catch (error) {
                if (id !== this.request) return false;
                throw error;
            }
            if (id !== this.request) {
                next.dispose();
                return false;
            }
            next.mapping = EquirectangularReflectionMapping;
        }
        // 切入 HDR 时，离开模式的参数以加载完成时为准。恢复完整场景快照则使用快照本身。
        const edited = previousSky !== this.config.sky || previousLighting !== this.config.lighting;
        if (needed && !time && edited) {
            if (this.config.sky.mode === 'hdr') {
                sky = { ...this.config.sky, hdr: { ...this.config.sky.hdr, url } };
                reflection = this.config.reflection;
            } else {
                const latest = selectEnvironmentMode(this.config, 'hdr');
                profiles = latest.profiles;
                sky = { ...latest.sky, hdr: sky.hdr };
            }
        }
        beforeCommit?.();
        const old = this.texture;
        this.texture = next;
        this.textureUrl = resolved;
        const wasDynamic = this.config.sky.mode === 'dynamic';
        if (this.config.sky.mode !== sky.mode) this.angleDeg = sky.hdr.rotationDeg;
        if (profiles) this.config.profiles = profiles;
        this.config.sky = sky;
        this.config.reflection = reflection;
        if (lighting) {
            this.config.lighting = lighting;
            this.applyLighting(lighting);
        }
        this.owner.environmentUrl = sky.mode === 'hdr' ? resolved : null;
        if (sky.mode !== 'dynamic') this.releaseSky();
        this.applySky(this.config);
        if (sky.mode === 'dynamic' && (!wasDynamic || this.status.state === 'idle')) {
            this.skyReady = this.startSky();
        }
        if (old && old !== next) old.dispose();
        this.notify();
        return true;
    }

    async loadEnvironment(url) {
        const next = selectEnvironmentMode(this.config, 'hdr');
        next.sky.hdr.url = url;
        next.reflection.source = 'hdr';
        return await this.setSky(next) ? this.texture : null;
    }

    async switchMode(mode) {
        return this.applySnapshot(selectEnvironmentMode(this.config, mode));
    }

    async applySnapshot(snapshot) {
        const pending = this.setSky(snapshot);
        const request = this.request;
        if (!await pending || request !== this.request) return false;
        if (snapshot.time) {
            this.setLocation(snapshot.location);
            this.setTimeConfig(snapshot.time);
            this.angleDeg = snapshot.sky.hdr.rotationDeg;
            this.applyRotation();
            this.prepareSky();
        }
        await this.skyReady;
        return request === this.request;
    }

    setCloudCoverage(coverage) {
        if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1) {
            throw new RangeError('云量应在 0 到 1 之间');
        }
        if (this.config.sky.mode !== 'dynamic') throw new Error('请先切换到动态天空');
        const { sky, reflection } = this.config;
        const dynamic = { ...sky.dynamic, clouds: true, coverage };
        this.setSkySettings({ sky: { ...sky, dynamic }, reflection });
    }

    applyLighting(lighting) {
        this.lighting = lighting;
        if (lighting.mode !== 'solar') {
            this.owner.lightingManager.setConfig(manualLights(lighting), { reset: true });
        }
        this.updateSolar();
    }

    solarAt(frame) {
        const settings = this.lighting.solar;
        const coverage = effectiveCoverage(this.activeSky ?? this.config.sky);
        const cached = this.solarCache;
        if (cached?.frame !== frame || cached.settings !== settings || cached.coverage !== coverage) {
            this.solarCache = { frame, settings, coverage,
                value: computeSolarLighting(frame.sunWorld, coverage, settings) };
        }
        return this.solarCache.value;
    }

    updateSolar(frame) {
        const solar = this.lighting.mode === 'solar' ? this.solarAt(frame ?? this.sampleSky()) : null;
        const reflection = this.reflection ?? this.config.reflection;
        this.owner.scene.environmentIntensity = reflection.intensity * (solar?.reflection ?? 1);
        if (this.appliedSolar === solar) return;
        this.appliedSolar = solar;
        if (solar) this.owner.lightingManager.applySolar(solar);
        this.owner.rainManager.setBrightness(solar?.weather ?? 1);
        this.owner.snowManager.setBrightness(solar?.weather ?? 1);
        const linked = solar && this.lighting.solar.linkGaussian;
        for (const [batch, base] of this.gaussians) batch.brightness = linked ? base * solar.gaussian : base;
        if (!linked) this.gaussians.clear();
        else if (this.owner._gaussianRenderer) this.registerGaussian(this.owner._gaussianRenderer);
    }

    registerGaussian(batch) {
        if (!this.appliedSolar || !this.lighting.solar.linkGaussian || this.gaussians.has(batch)) return;
        const base = batch.brightness;
        this.gaussians.set(batch, base);
        batch.brightness = base * this.appliedSolar.gaussian;
    }

    setLighting(lighting) {
        if (this.config.sky.mode !== 'color' || !['manual', 'off'].includes(lighting.mode)) return;
        this.config.lighting = lighting;
        this.applyLighting(lighting);
        this.notify();
    }

    clearOverrides() {
        for (const layer of Object.values(this.overrides)) layer.clear();
    }

    setOverride(source, weather, layer = 'sdk') {
        if (this.owner.disposed) return;
        if (!Object.hasOwn(this.overrides, layer)) throw new RangeError('未知的天气覆盖层');
        const removed = Object.values(this.overrides).some(entries => entries.delete(source));
        if (!weather && !removed) return;
        if (weather) this.overrides[layer].set(source, weather);
        this.applyWeather();
    }

    updateWeather(type, patch) {
        if (this.owner.disposed) return;
        // SDK 增量更新只提高本次指定字段的优先级，调速时不重放之前的开关。
        const layer = this.overrides.sdk;
        for (const [key, value] of Object.entries(patch || {})) {
            if (value === undefined || !Object.hasOwn(this.weatherDefaults[type], key)) continue;
            const field = Symbol.for(`meteor3d.sdk.${type}.${key}`);
            layer.delete(field);
            layer.set(field, { [type]: { [key]: value } });
        }
        this.applyWeather();
    }

    applyWeather() {
        if (this.owner.disposed) return;
        for (const key of ['rain', 'snow']) {
            const values = { ...this.weatherDefaults[key] };
            for (const layer of Object.values(this.overrides)) {
                for (const patch of layer.values()) Object.assign(values, patch[key]);
            }
            const { enabled, ...options } = values;
            const manager = this.owner[key + 'Manager'];
            const current = manager.getConfig();
            if (enabled !== current.enabled) manager.setEnabled(enabled, options);
            else if (Object.keys(options).some(k => options[k] !== current[k])) manager.updateConfig(options);
        }
    }
}
