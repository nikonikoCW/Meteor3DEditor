import * as THREE from 'three/webgpu';
import { uniform, uv, texture, vec2 } from 'three/tsl';
import { BaseEffect } from './BaseEffect.js';
import defaultScanTextureUrl from '../assets/beeNoise.png';

export class ScanEffect extends BaseEffect {
    constructor(config) {
        super(config);
        this.type = 'scan';
        this.init();
    }

    init() {
        const {
            position = { x: 0, y: 0, z: 0 },
            scale = 1,
            color = '#ff3300',
            repeat = 3.0,
            textureUrl = defaultScanTextureUrl
        } = this.config;

        // 纹理加载
        const textureLoader = new THREE.TextureLoader();
        const noiseTexture = textureLoader.load(textureUrl);
        noiseTexture.wrapS = THREE.RepeatWrapping;
        noiseTexture.wrapT = THREE.RepeatWrapping;

        // 几何体
        const geometry = new THREE.CircleGeometry(10, 32);

        const material = new THREE.MeshBasicNodeMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
        });
        const uTime = uniform(0);
        const uRepeat = uniform(repeat);
        const uColor = uniform(new THREE.Color(color));
        this.nodes = { uTime, uRepeat, uColor };
        this.texture = noiseTexture;
        const dist = uv().sub(vec2(0.5)).length();
        const radius = uTime.mul(0.5).fract().mul(0.6);
        const inner = radius.sub(0.08);
        const ring = dist.smoothstep(inner.sub(0.01), inner).sub(dist.smoothstep(radius.sub(0.01), radius));
        const gradient = dist.sub(inner).div(0.08).clamp();
        material.colorNode = uColor.mul(ring);
        material.opacityNode = gradient.mul(ring).mul(texture(noiseTexture, uv().mul(uRepeat)).r);

        this.mesh = new THREE.Mesh(geometry, material);

        // 初始变换
        this.mesh.rotation.x = -Math.PI / 2;
        this.mesh.position.set(position.x, position.y, position.z);
        this.mesh.scale.setScalar(scale);
    }

    dispose() {
        this.texture.dispose();
        super.dispose();
    }

    update(dt, time) {
        if (this.mesh && this.nodes) {
            this.nodes.uTime.value = time;
        }
    }

    setParams(params) {
        if (!this.mesh) return;
        const uniforms = this.nodes;

        if (params.color !== undefined) uniforms.uColor.value.set(params.color);
        if (params.repeat !== undefined) uniforms.uRepeat.value = params.repeat;

        if (params.position) {
            this.mesh.position.set(params.position.x, params.position.y, params.position.z);
        }
        if (params.scale !== undefined) {
            this.mesh.scale.setScalar(params.scale);
        }
    }
}
