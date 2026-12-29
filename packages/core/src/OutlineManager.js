import { Color, RenderPipeline } from 'three/webgpu';
import { pass, uniform, vec4 } from 'three/tsl';
import { outline } from 'three/addons/tsl/display/OutlineNode.js';

export class OutlineManager {
    constructor(renderer, scene, camera, overlayScene) {
        this.outlinedObjects = new Map();
        this.color = uniform(new Color(0x00ff00));
        this.thickness = uniform(0.1);
        this.strength = uniform(3);
        this.scenePass = pass(scene, camera);
        this.outlinePass = outline(scene, camera, {
            selectedObjects: [],
            edgeThickness: this.thickness
        });
        const { visibleEdge, hiddenEdge } = this.outlinePass;
        const edges = visibleEdge.add(hiddenEdge).mul(this.strength);
        this.pipeline = new RenderPipeline(renderer);
        const outlined = this.scenePass.getTextureNode().add(vec4(this.color.mul(edges), 0));
        // 在同一次输出转换前合成辅助层，避免再次渲染时读到上一帧的颜色缓冲。
        this.overlayPass = pass(overlayScene, camera);
        const overlay = this.overlayPass.getTextureNode();
        this.pipeline.outputNode = outlined.mul(overlay.a.oneMinus()).add(overlay);
    }

    /**
     * 启用对象描边
     * @param {THREE.Object3D} object - 目标对象
     * @param {Object} options - 配置选项
     * @param {number} [options.color=0x00ff00] - 描边颜色
     * @param {number} [options.thickness=1] - 描边粗细
     * @param {number} [options.strength=3] - 描边强度
     */
    enable(object, options = {}) {
        if (!object || !object.uuid) return false;

        // 记录对象
        this.outlinedObjects.set(object.uuid, object);

        // 更新描边列表
        this._updateOutlineList();

        // 应用样式 (如果传入)
        if (options.color !== undefined) {
            this.color.value.set(options.color);
        }
        if (options.thickness !== undefined) {
            this.thickness.value = options.thickness;
        }
        if (options.strength !== undefined) {
            this.strength.value = options.strength;
        }

        return true;
    }

    /**
     * 禁用对象描边
     * @param {THREE.Object3D} object - 目标对象，不传则清除所有
     */
    disable(object) {
        if (!object) {
            // 清除所有
            this.outlinedObjects.clear();
        } else if (object.uuid) {
            this.outlinedObjects.delete(object.uuid);
        }

        this._updateOutlineList();
        return true;
    }

    /**
     * 清除所有描边
     */
    disableAll() {
        this.outlinedObjects.clear();
        this._updateOutlineList();
    }

    /**
     * 获取当前描边对象的 Three.js 运行时 UUID 列表，仅供内部兼容。
     * @deprecated 业务层请使用 getOutlinedBIDs()。
     * @returns {string[]}
     */
    getOutlinedUUIDs() {
        return Array.from(this.outlinedObjects.keys());
    }

    /**
     * 获取当前描边对象的 BID 列表。
     * @returns {string[]}
     */
    getOutlinedBIDs() {
        return Array.from(this.outlinedObjects.values())
            .map((object) => object.userData?.bid)
            .filter(Boolean);
    }

    /**
     * 更新 OutlineNode 的选中对象列表
     */
    _updateOutlineList() {
        this.outlinePass.selectedObjects = Array.from(this.outlinedObjects.values());
    }

    /**
     * 渲染描边效果
     * 在动画循环中调用，替代 renderer.render()
     */
    render() {
        if (this.outlinedObjects.size > 0) {
            // 有描边对象时使用 节点管线渲染
            this.pipeline.render();
            return true;
        }
        return false;
    }

    /**
     * 销毁并释放资源
     */
    dispose() {
        this.outlinedObjects.clear();
        this.pipeline.dispose();
        this.scenePass.dispose();
        this.overlayPass.dispose();
        this.outlinePass.dispose();
    }
}
