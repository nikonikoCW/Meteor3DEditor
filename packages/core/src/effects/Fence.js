import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { uniform, uv } from 'three/tsl';
import { BaseEffect } from './BaseEffect.js';

// Open cylinder, anchored at its base. Heights and radii are in scene units.
export class Fence extends BaseEffect {
    constructor(config = {}) {
        super({ ...config });
        this.type = 'fence';
        this.time = uniform(0);
        this.color = uniform(new Color('#00ddff'));
        this.speed = uniform(1);
        this.repeat = uniform(3);
        this.opacity = uniform(0.8);
        const material = new MeshBasicNodeMaterial({
            transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending
        });
        const height = uv().y;
        const wave = height.mul(this.repeat).sub(this.time.mul(this.speed)).fract().pow(6);
        const fade = height.oneMinus();
        material.colorNode = this.color;
        material.opacityNode = fade.mul(wave.add(0.25)).add(fade.pow(28)).mul(this.opacity);
        const geometry = new CylinderGeometry(1, 1, 1, 96, 1, true);
        geometry.translate(0, 0.5, 0);
        this.mesh = new Mesh(geometry, material);
        this.setParams(config);
    }

    update(dt, time) {
        this.time.value = time;
    }

    setParams(params) {
        Object.assign(this.config, params);
        const { position, radius = 5, height = 2, scale = 1 } = this.config;
        if (position) this.mesh.position.copy(position);
        this.mesh.scale.set(radius, height, radius).multiplyScalar(scale);
        if (params.color !== undefined) this.color.value.set(params.color);
        for (const key of ['repeat', 'speed', 'opacity']) {
            if (params[key] !== undefined) this[key].value = params[key];
        }
    }
}
