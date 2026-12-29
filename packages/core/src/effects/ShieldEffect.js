import * as THREE from 'three/webgpu';
import { uniform, uv, texture, normalGeometry, normalView, positionGeometry, positionViewDirection, mix } from 'three/tsl';
import { BaseEffect } from './BaseEffect.js';
import defaultNoiseTextureUrl from '../assets/noise.jpg';

export class ShieldEffect extends BaseEffect {
    constructor(config) {
        super(config);
        this.type = 'shield';
        this.init();
    }

    init() {
        const {
            position = { x: 0, y: 0, z: 0 },
            scale = 1,
            color = '#00aa00',
            rimColor = '#00ff00',
            textureUrl = defaultNoiseTextureUrl
        } = this.config;

        const textureLoader = new THREE.TextureLoader();
        const noiseTexture = textureLoader.load(textureUrl);

        noiseTexture.wrapS = THREE.RepeatWrapping;
        noiseTexture.wrapT = THREE.RepeatWrapping;

        const material = new THREE.MeshBasicNodeMaterial({
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
        });
        const uTime = uniform(0);
        const uShieldColor = uniform(new THREE.Color(color));
        const uRimColor = uniform(new THREE.Color(rimColor));
        const uFresnelPower = uniform(this.config.fresnelPower ?? 2);
        const uDisplacementStrength = uniform(this.config.displacementStrength ?? 0);
        this.nodes = { uTime, uShieldColor, uRimColor, uFresnelPower, uDisplacementStrength };
        this.texture = noiseTexture;
        const noise = texture(noiseTexture, uv().add(uTime.mul(0.1))).level(0).r;
        material.positionNode = positionGeometry.add(normalGeometry.mul(noise).mul(uDisplacementStrength));
        const rim = normalView.dot(positionViewDirection).oneMinus().clamp().pow(uFresnelPower);
        material.colorNode = mix(uShieldColor, uRimColor, rim);
        material.opacityNode = rim.mul(1.5).add(noise.mul(0.3));

        const geometry = new THREE.SphereGeometry(1, 64, 64);
        this.mesh = new THREE.Mesh(geometry, material);

        this.mesh.position.set(position.x, position.y, position.z);
        this.mesh.scale.set(scale, scale, scale);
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

        if (params.color !== undefined) uniforms.uShieldColor.value.set(params.color);
        if (params.rimColor !== undefined) uniforms.uRimColor.value.set(params.rimColor);
        if (params.fresnelPower !== undefined) uniforms.uFresnelPower.value = params.fresnelPower;
        if (params.displacementStrength !== undefined) uniforms.uDisplacementStrength.value = params.displacementStrength;

        if (params.position) {
            this.mesh.position.set(params.position.x, params.position.y, params.position.z);
        }
        if (params.scale) {
            this.mesh.scale.set(params.scale, params.scale, params.scale);
        }
    }
}
