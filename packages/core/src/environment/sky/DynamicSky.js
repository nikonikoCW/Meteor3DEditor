import { HalfFloatType, LinearFilter, Matrix4, RenderTarget, Vector2 } from 'three/webgpu';
import { screenUV, texture } from 'three/tsl';
import { skyDevice, skyTexture } from './ThreeGpuAdapter.js';
import { createPass } from './SkyPass.js';
import { toSky } from '../SolarEphemeris.js';

const presets = { low: [0.52, 1.9], medium: [0.73, 1.35], high: [1, 1], ultra: [1.2, 0.8] };

export class DynamicSky {
    constructor(renderer) {
        this.renderer = renderer;
        this.device = skyDevice(renderer);
        this.resources = new Set();
        this.abort = new AbortController();
        this.target = new RenderTarget(1, 1, {
            type: HalfFloatType, depthBuffer: false, generateMipmaps: false,
            minFilter: LinearFilter, magFilter: LinearFilter
        });
        this.node = texture(this.target.texture, screenUV);
        this.size = new Vector2();
        this.world = new Matrix4();
        this.projection = new Matrix4();
        this.wind = 0;
        this.drawCount = 0;
    }

    async init(baseUrl) {
        const { signal } = this.abort;
        const timeout = setTimeout(() => this.abort.abort(new Error('天空资源加载超时')), 30000);
        try {
            this.draw = await createPass(this.device, this.resources, signal, baseUrl);
            signal.throwIfAborted();
        } finally {
            clearTimeout(timeout);
        }
    }

    render(camera, frame, settings, seconds) {
        if (!this.draw) return;
        const { clouds, coverage, wind, windSpeed, quality } = settings;
        const [scale, step] = presets[quality];
        this.renderer.getDrawingBufferSize(this.size);
        const limit = Math.min(1, 1050 / this.size.x, 650 / this.size.y);
        this.limited = limit < 1;
        const factor = limit * scale;
        const width = Math.max(1, Math.round(this.size.x * factor));
        const height = Math.max(1, Math.round(this.size.y * factor));
        const moving = clouds && coverage > 0 && wind && windSpeed && seconds > 0;
        if (!moving && frame === this.frame && quality === this.quality && clouds === this.clouds &&
            coverage === this.coverage && width === this.target.width && height === this.target.height &&
            this.world.equals(camera.matrixWorld) && this.projection.equals(camera.projectionMatrix)) return;

        if (moving) this.wind += seconds * windSpeed;
        this.target.setSize(width, height);
        const output = skyTexture(this.renderer, this.target);
        const m = camera.matrixWorld.elements;
        const p = camera.projectionMatrix.elements;
        this.draw(output, width, height, [
            width, height, p[0], p[5], this.wind, coverage, Number(clouds), 0,
            step, frame.sidereal, p[8], p[9], ...frame.sun, 0, ...frame.eyePlanet, 0,
            ...frame.north, 0, ...frame.up, 0, ...frame.east, 0, ...frame.moon, 0, ...frame.eyeCloud, 0,
            ...toSky(m[0], m[1], m[2]), 0, ...toSky(m[4], m[5], m[6]), 0, ...toSky(-m[8], -m[9], -m[10]), 0
        ]);
        this.frame = frame;
        this.quality = quality;
        this.coverage = coverage;
        this.clouds = clouds;
        this.world.copy(camera.matrixWorld);
        this.projection.copy(camera.projectionMatrix);
        this.drawCount++;
    }

    dispose() {
        this.abort.abort();
        this.draw = null;
        for (const resource of this.resources) resource.destroy();
        this.resources.clear();
        this.target.dispose();
        this.node.dispose();
    }
}
