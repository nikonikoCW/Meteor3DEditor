import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraWorldMatrix, positionGeometry, uniform, uv, vec3, vec4, screenUV, texture } from 'three/tsl';

export class RainManager {
    /**
     * @param {THREE.WebGPURenderer} renderer - Three.js 渲染器
     * @param {THREE.Scene} scene - Three.js 场景
     * @param {THREE.Camera} camera - Three.js 相机
     */
    constructor(renderer, scene, camera) {
        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;

        this.enabled = false;
        this.instancedMesh = null;
        this.rainMaterial = null;
        this.bgFBO = null;

        // 配置参数
        this.config = {
            count: 10000,       // 雨量 (粒子数量)
            speed: 2.0          // 雨速
        };

        // 常量配置
        this.MAX_INSTANCE_COUNT = 50000;  // 最大雨滴数量
        this.HEIGHT_RANGE = 20.0;         // 垂直高度范围
        this.BOX_RANGE = new THREE.Vector3(40, 20, 40);  // 包围盒范围


        this.nodes = {
            uTime: uniform(0),
            uBrightness: uniform(1),
            uSpeed: uniform(this.config.speed)
        };
        this._init();
    }

    _init() {
        const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
        geometry.instanceCount = this.config.count;
        const seeds = new Float32Array(this.MAX_INSTANCE_COUNT * 4);
        for (let i = 0; i < seeds.length; i += 4) {
            seeds[i] = Math.random() * 40;
            seeds[i + 1] = Math.random();
            seeds[i + 2] = Math.random() * 40;
            seeds[i + 3] = 0.4 + Math.random() * 0.4;
        }
        geometry.setAttribute('rainSeed', new THREE.InstancedBufferAttribute(seeds, 4));
        const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
        this.bgFBO = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType });
        this.onResize(this.renderer.domElement.clientWidth, this.renderer.domElement.clientHeight);
        const seed = attribute('rainSeed', 'vec4');
        const { uTime, uSpeed } = this.nodes;
        const xz = seed.xz.sub(cameraPosition.xz).mod(this.BOX_RANGE.x).sub(this.BOX_RANGE.x / 2);
        const y = seed.y.sub(uTime.mul(seed.w).mul(3.75).mul(uSpeed)).fract().sub(0.5).mul(this.HEIGHT_RANGE);
        const center = cameraPosition.add(vec3(xz.x, y, xz.y));
        const local = positionGeometry.mul(vec3(0.02, seed.w, 0));
        material.positionNode = center.add(cameraWorldMatrix.mul(vec4(local, 0)).xyz);

        const p = uv().sub(0.5).mul(2);
        const alpha = p.x.abs().smoothstep(0, 1).oneMinus().mul(p.y.abs().smoothstep(0.5, 1).oneMinus());
        const normal = vec3(p.x, 0, 0.5).normalize();
        const background = texture(this.bgFBO.texture, screenUV.add(normal.xy.mul(0.05)));
        const highlights = vec3(0, 0.05, 0.1).mul(alpha).add(normal.z.pow(4).mul(0.8));
        material.colorNode = background.rgb.add(highlights.mul(this.nodes.uBrightness));
        material.opacityNode = alpha;
        material.alphaTest = 0.05;
        this.rainMaterial = material;
        this.instancedMesh = new THREE.Mesh(geometry, material);
        this.instancedMesh.frustumCulled = false;
        this.instancedMesh.visible = false;
        this.instancedMesh.name = '__rain_effect__';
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

        console.log(`[RainManager] Rain effect ${enabled ? 'enabled' : 'disabled'}`);
    }

    /**
     * 更新雨效配置
     * @param {Object} config - 配置对象
     * @param {number} [config.count] - 雨量 (100-50000)
     * @param {number} [config.speed] - 速度 (0.0-10.0)
     */
    updateConfig(config) {
        if (config.count !== undefined) {
            this.config.count = Math.min(Math.max(0, Math.floor(config.count)), this.MAX_INSTANCE_COUNT);
            this.instancedMesh.geometry.instanceCount = this.config.count;
        }

        if (config.speed !== undefined) {
            this.config.speed = config.speed;
            this.nodes.uSpeed.value = config.speed;
        }

        console.log('[RainManager] Config updated:', this.config);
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

    preRender() {
        if (!this.enabled || !this.instancedMesh.visible || !this.config.count) return;
        const previous = this.renderer.getRenderTarget();
        const face = this.renderer.getActiveCubeFace();
        const level = this.renderer.getActiveMipmapLevel();
        this.instancedMesh.visible = false;
        try {
            this.renderer.setRenderTarget(this.bgFBO);
            this.renderer.render(this.scene, this.camera);
        } finally {
            this.renderer.setRenderTarget(previous, face, level);
            this.instancedMesh.visible = true;
        }
    }

    onResize(width, height) {
        const ratio = this.renderer.getPixelRatio() * 0.1;
        this.bgFBO.setSize(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
    }

    dispose() {
        if (this.instancedMesh) {
            this.scene.remove(this.instancedMesh);
            this.instancedMesh.geometry.dispose();
            this.rainMaterial.dispose();
            this.instancedMesh = null;
            this.rainMaterial = null;
        }
        if (this.bgFBO) {
            this.bgFBO.dispose();
            this.bgFBO = null;
        }
        console.log('[RainManager] Disposed');
    }
}
