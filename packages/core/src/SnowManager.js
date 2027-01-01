import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraWorldMatrix, positionGeometry, uniform, uv, vec3, vec4, varying } from 'three/tsl';

export class SnowManager {
    /**
     * @param {THREE.Scene} scene - Three.js 场景
     * @param {THREE.Camera} camera - Three.js 相机
     */
    constructor(scene, camera) {
        this.scene = scene;
        this.camera = camera;

        this.enabled = false;
        this.instancedMesh = null;
        this.snowMaterial = null;

        // 配置参数
        this.config = {
            count: 10000,       // 雪量 (粒子数量)
            size: 1.0,          // 雪花大小缩放
            speed: 1.0,         // 下落速度缩放
            opacity: 0.8,       // 透明度
            color: '#ffffff'    // 颜色
        };

        // 常量配置
        this.MAX_INSTANCE_COUNT = 30000;  // 最大雪花数量
        this.HEIGHT = 50.0;               // 垂直高度范围
        this.RANGE = 100.0;               // 水平范围 (XZ)


        this.nodes = {
            uTime: uniform(0),
            uBrightness: uniform(1),
            uSpeedScale: uniform(this.config.speed),
            uSizeScale: uniform(this.config.size),
            uColor: uniform(new THREE.Color(this.config.color)),
            uOpacity: uniform(this.config.opacity)
        };
        this._init();
    }

    _init() {
        const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.2, 0.2));
        geometry.instanceCount = this.config.count;
        const aSpeed = new Float32Array(this.MAX_INSTANCE_COUNT);
        const aSwayFreq = new Float32Array(this.MAX_INSTANCE_COUNT);
        const aSwayAmp = new Float32Array(this.MAX_INSTANCE_COUNT);
        const aOffset = new Float32Array(this.MAX_INSTANCE_COUNT * 3);
        const aScale = new Float32Array(this.MAX_INSTANCE_COUNT);

        for (let i = 0; i < this.MAX_INSTANCE_COUNT; i++) {
            // 随机初始位置
            const x = (Math.random() - 0.5) * this.RANGE;
            const y = (Math.random() - 0.5) * this.HEIGHT;
            const z = (Math.random() - 0.5) * this.RANGE;

            aOffset[i * 3] = x;
            aOffset[i * 3 + 1] = y;
            aOffset[i * 3 + 2] = z;

            // 随机属性
            aSpeed[i] = 2.0 + Math.random() * 3.0;       // 下落速度
            aSwayFreq[i] = 1.0 + Math.random() * 2.0;   // 摇摆频率
            aSwayAmp[i] = 0.5 + Math.random() * 1.0;    // 摇摆幅度
            aScale[i] = 0.5 + Math.random() * 1.0;      // 大小
        }

        // 添加实例属性
        geometry.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(aSpeed, 1));
        geometry.setAttribute('aSwayFreq', new THREE.InstancedBufferAttribute(aSwayFreq, 1));
        geometry.setAttribute('aSwayAmp', new THREE.InstancedBufferAttribute(aSwayAmp, 1));
        geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(aOffset, 3));
        geometry.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 1));
        const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
        const { uTime, uSpeedScale, uSizeScale, uColor, uOpacity } = this.nodes;
        const seed = attribute('aOffset', 'vec3');
        const phase = uTime.mul(attribute('aSwayFreq', 'float'));
        const sway = vec3(phase.add(seed.y).sin(), 0, phase.add(seed.x).cos()).mul(attribute('aSwayAmp', 'float'));
        const fall = uTime.mul(attribute('aSpeed', 'float')).mul(uSpeedScale);
        const bounds = vec3(this.RANGE, this.HEIGHT, this.RANGE);
        const offset = seed.sub(vec3(0, fall, 0)).sub(cameraPosition).mod(bounds).sub(bounds.mul(0.5)).add(sway);
        const local = positionGeometry.mul(attribute('aScale', 'float')).mul(uSizeScale);
        material.positionNode = cameraPosition.add(offset).add(cameraWorldMatrix.mul(vec4(local, 0)).xyz);
        const fade = offset.abs().div(bounds).smoothstep(0.36, 0.45).oneMinus();
        const visibility = varying(fade.x.mul(fade.y).mul(fade.z));
        material.colorNode = uColor.mul(this.nodes.uBrightness);
        material.opacityNode = uv().sub(0.5).length().smoothstep(0.3, 0.5).oneMinus().mul(visibility).mul(uOpacity);
        material.alphaTest = 0.01;
        material.blending = THREE.AdditiveBlending;
        this.snowMaterial = material;
        this.instancedMesh = new THREE.Mesh(geometry, material);
        this.instancedMesh.frustumCulled = false;
        this.instancedMesh.visible = false;
        this.instancedMesh.name = '__snow_effect__';
        this.instancedMesh.userData.excludeFromTriangleStats = true;
        this.instancedMesh.raycast = () => {};
        this.scene.add(this.instancedMesh);
    }

    setBrightness(value) {
        this.nodes.uBrightness.value = value;
    }

    setEnabled(enabled, config) {
        this.enabled = enabled;
        this.instancedMesh.visible = enabled;

        if (config) {
            this.updateConfig(config);
        }

        console.log(`[SnowManager] Snow effect ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 更新雪效配置
     * @param {Object} config - 配置对象
     * @param {number} [config.count] - 雪量 (100-30000)
     * @param {number} [config.size] - 大小 (0.1-5.0)
     * @param {number} [config.speed] - 速度 (0.0-5.0)
     * @param {number} [config.opacity] - 透明度 (0.0-1.0)
     * @param {string} [config.color] - 颜色 (hex string)
     */
    updateConfig(config) {
        if (config.count !== undefined) {
            this.config.count = Math.min(Math.max(0, Math.floor(config.count)), this.MAX_INSTANCE_COUNT);
            this.instancedMesh.geometry.instanceCount = this.config.count;
        }

        if (config.size !== undefined) {
            this.config.size = config.size;
            this.nodes.uSizeScale.value = config.size;
        }

        if (config.speed !== undefined) {
            this.config.speed = config.speed;
            this.nodes.uSpeedScale.value = config.speed;
        }

        if (config.opacity !== undefined) {
            this.config.opacity = config.opacity;
            this.nodes.uOpacity.value = config.opacity;
        }

        if (config.color !== undefined) {
            this.config.color = config.color;
            this.nodes.uColor.value.set(config.color);
        }

        console.log('[SnowManager] Config updated:', this.config);
    }

    /**
     * 获取当前配置
     * @returns {Object} 当前配置
     */
    getConfig() {
        return {
            enabled: this.enabled,
            ...this.config
        };
    }

    update(time) {
        if (this.enabled) this.nodes.uTime.value = time * 0.001;
    }

    dispose() {
        if (this.instancedMesh) {
            this.scene.remove(this.instancedMesh);
            this.instancedMesh.geometry.dispose();
            this.snowMaterial.dispose();
            this.instancedMesh = null;
            this.snowMaterial = null;
        }
        console.log('[SnowManager] Disposed');
    }
}
