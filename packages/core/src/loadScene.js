import { SceneManager } from './SceneManager.js';
import { getSceneTree } from './sceneTree.js';
import { PersistenceManager } from './PersistenceManager.js';

/**
 * 简化的场景加载入口
 * 用于通过 <script> 标签引入后快速加载场景
 * 
 * @param {Object} options - 配置选项
 * @param {string} options.sceneId - 场景 ID
 * @param {string} options.serverUrl - 后端服务器地址
 * @param {HTMLElement} options.container - 渲染容器元素
 * @param {Object} [options.config] - 可选的额外配置
 * @param {string} [options.config.skyAssetsBaseUrl] - 天空资源目录，默认为场景服务的 /sky/v1/
 * @param {string} [options.config.dracoPath] - 自定义 Draco 解码器路径
 * @param {boolean} [options.config.fitCamera] - 默认恢复初始视角，无记录时自动取景。true 强制自动取景，false 保留默认相机
 * @param {boolean} [options.config.forceWebGL=false] - 强制使用 WebGL2 后端
 * @param {boolean} [options.config.showGrid] - 是否显示辅助网格（默认跟随场景配置）
 * @param {boolean} [options.config.autoResize=true] - 是否自动响应容器尺寸变化
 * @returns {Promise<Meteor3DInstance>} 场景实例 API
 * 
 * @example
 * // HTML 中使用
 * <script src="meteor3d-core.umd.js"></script>
 * <script>
 *   Meteor3D.loadScene({
 *     sceneId: 'your-scene-id',
 *     serverUrl: 'https://api.meteor3d.com',
 *     container: document.getElementById('canvas')
 *   }).then(instance => {
 *     // 启用性能监视器
 *     instance.enableStats();
 *     
 *     // 控制三角形统计
 *     instance.toggleTriangleStats(true, (stats) => {
 *       console.log('渲染三角形:', stats.rendered);
 *     });
 *   });
 * </script>
 */
export async function loadScene({ sceneId, serverUrl, container, config = {} }) {
    // 创建 canvas 元素（如果容器不是 canvas）
    let canvas = container;
    const ownsCanvas = container.tagName !== 'CANVAS';
    if (ownsCanvas) {
        canvas = document.createElement('canvas');
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        container.appendChild(canvas);
    }

    let sceneManager;
    let persistenceManager;
    let resizeObserver;
    const dispose = () => {
        resizeObserver?.disconnect();
        persistenceManager?.dispose();
        sceneManager?.dispose();
        if (ownsCanvas) canvas.remove();
    };

    try {
        sceneManager = new SceneManager(canvas, { forceWebGL: config.forceWebGL });
        await sceneManager.rendererReady;

        // 从服务器获取场景数据。对外入口只负责取数和生命周期编排，
        // 实际恢复逻辑统一委托给 PersistenceManager.restoreScene。
        const response = await fetch(`${serverUrl}/api/scene/load?sceneId=${sceneId}`);
        if (!response.ok) {
            throw new Error(`Failed to load scene: ${response.statusText}`);
        }
        const responseData = await response.json();

        if (!responseData.success) {
            throw new Error(`Failed to load scene: ${responseData.message || 'Unknown error'}`);
        }

        const dracoPath = config.dracoPath || `${serverUrl}/draco/`;
        persistenceManager = new PersistenceManager(sceneManager, null, null, { dracoPath, ktx2Path: config.ktx2Path });
        const loadResult = await persistenceManager.restoreScene({
            objects: responseData.objects || [],
            metadata: responseData.metadata || {}
        }, {
            serverUrl,
            skyAssetsBaseUrl: config.skyAssetsBaseUrl,
            fitCamera: config.fitCamera,
            showGrid: config.showGrid,
            syncEditorStore: false,
            notifyFailures: false
        });

        // ========== 5. 设置窗口自适应 ==========
        if (config.autoResize !== false) {
            resizeObserver = new ResizeObserver((entries) => {
                const entry = entries[0];
                if (entry && entry.contentRect) {
                    const { width, height } = entry.contentRect;
                    sceneManager.onWindowResize(width, height);
                }
            });
            resizeObserver.observe(container);
        }

        return createMeteor3DInstance({ sceneManager, loadResult, dispose });
    } catch (error) {
        dispose();
        throw error;
    }
}

/** 创建 Meteor3D 实例 API，隐藏内部实现细节。 */
function createMeteor3DInstance({ sceneManager, loadResult, dispose }) {
    const environment = sceneManager.environmentManager;
    const initialEnvironment = environment.getConfig();
    return {
        // ========== 基础状态与事件 ==========
        /** 获取场景是否就绪 */
        get isReady() { return sceneManager.isReady; },
        /** 获取本次场景恢复报告 */
        get loadResult() { return loadResult; },
        /** 订阅事件 */
        on: (event, callback) => sceneManager.on(event, callback),
        /** 取消订阅事件 */
        off: (event, callback) => sceneManager.off(event, callback),
        /** Find a persistent scene node by BID. */
        getObjectByBid: (bid) => sceneManager.findObjectByBid(bid),
        /** 获取已注册场景节点的树形快照，变换为局部坐标。 */
        getSceneTree: () => getSceneTree(sceneManager),
        /**
         * 移动并旋转场景节点；重复调用会替换该节点正在执行的位移动画。
         * @param {string} bid - 持久化节点 BID。
         * @param {{x:number,y:number,z:number}} position - 目标局部位置，世界单位。
         * @param {{x:number,y:number,z:number}} rotation - 目标局部欧拉角，弧度。
         * @param {number} [duration=0] - 时长，毫秒；0 为立即应用。
         * @param {Object} [options={}] - 动画配置。
         * @param {'quadraticOut'|'linear'} [options.easing='quadraticOut'] - 位置与旋转共用的进度曲线。
         * @returns {boolean} 同步返回是否找到节点并启动移动，不等待动画完成。
         * @throws {TypeError|RangeError} 参数格式或数值、缓动枚举非法。
         * @example instance.moveTo(bid, position, rotation, 1000, { easing: 'linear' });
         */
        moveTo: (bid, position, rotation, duration = 0, options = {}) =>
            sceneManager.moveTo(bid, position, rotation, duration, options),

        // ========== 性能监控 ==========
        /** 启用 FPS 性能监视器 */
        enableStats: () => sceneManager.enableStats(),
        /** 禁用 FPS 性能监视器 */
        disableStats: () => sceneManager.disableStats(),
        /** 切换 FPS 监视器显隐 */
        toggleStats: (show) => sceneManager.toggleStats(show),
        /** 检查 FPS 监视器是否启用 */
        isStatsEnabled: () => sceneManager.isStatsEnabled(),

        // ========== 三角形统计 ==========
        /** 切换三角形统计显示 */
        toggleTriangleStats: (show, callback, interval) =>
            sceneManager.toggleTriangleStats(show, callback, interval),
        /** 获取当前三角形统计 */
        getTriangleStats: () => sceneManager.getTriangleStats(),
        /** 检查三角形统计是否启用 */
        isTriangleStatsEnabled: () => sceneManager.isTriangleStatsEnabled(),

        // ========== 相机控制 ==========
        /** 聚焦相机到所有场景物体 */
        fitCameraToScene: () => sceneManager.fitCameraToScene(),
        /**
         * 根据 BID 从物体局部六面之一聚焦物体
         * @param {string} bid - 场景节点的持久化 BID
         * @param {Object} [options] - 聚焦配置
         * @param {'front'|'back'|'left'|'right'|'top'|'bottom'} [options.face='front'] - 观察面
         * @param {number} [options.duration=1500] - 动画时长（毫秒）
         * @param {number} [options.padding=1.2] - 画面留白倍率
         * @param {Function} [options.onComplete] - 完成回调
         * @returns {Promise<void>}
         */
        focusObject: (bid, options) => sceneManager.focusObject(bid, options),
        /**
         * 同步开启实时跟随，替换之前的跟随并切换到 orbit；跟随期间暂停手动相机输入。
         * 设置视角、聚焦、切换控制模式、开启自动环绕、删除目标或清空场景会退出跟随。
         * @param {string} bid - 场景节点的持久化 BID。
         * @param {Object} [options={}] - 跟随配置。
         * @param {number} [options.distance=5] - 相机到模型原点（球心）的半径，世界单位，必须大于 0。
         * @param {Object} [options.rotation={}] - 相对模型坐标系的跟随角度，单位度。
         * @param {number} [options.rotation.pitch=0] - [-90,90]；负值俯视，正值仰视。
         * @param {number} [options.rotation.yaw=0] - 0 后方、90 模型右侧、180 前方。
         * @param {number} [options.rotation.roll=0] - 绕相机局部 +Z 轴的画面旋转角，不改变位置。
         * @param {number} [options.smoothing=6] - 球面转向的非负收敛率（秒的倒数）；0 为直接转向。半径固定，始终看向模型原点。
         * @returns {boolean} 成功为 true；找不到 BID 为 false，保留原跟随。
         * @throws {TypeError|RangeError|Error} 参数非法或实例已销毁。
         * @example instance.followObject('npc-bid', { distance: 8, rotation: { pitch: -30, yaw: 0, roll: 0 } });
         */
        followObject: (bid, options) => sceneManager.followObject(bid, options),
        /**
         * 同步停止跟随，保留当前视角、恢复 orbit 输入；重复调用安全。
         * @returns {boolean} 停止了已有跟随时为 true，否则为 false。
         * @example instance.stopFollowing();
         */
        stopFollowing: () => sceneManager.stopFollowing(),
        /** 手动触发尺寸调整 */
        resize: (width, height) => sceneManager.onWindowResize(width, height),
        /** 获取当前相机视角 */
        getView: (callback) => sceneManager.getView(callback),
        /** 设置相机视角 */
        setView: (options) => sceneManager.setView(options),
        /**
         * 设置相机控制模式
         * @param {'orbit'|'ghost'} mode - 控制模式
         * @param {Object} [options] - 模式选项
         * @param {boolean} [options.pointerLock] - (ghost 模式) 是否锁定鼠标
         * @returns {boolean}
         */
        setControlMode: (mode, options) => sceneManager.setControlMode(mode, options),
        /** 获取当前相机控制模式 */
        getControlMode: () => sceneManager.getControlMode(),
        /**
         * 开启或关闭相机围绕当前 OrbitControls target 自动旋转；开启时自动切换到 orbit 模式。
         * @param {boolean} enabled - 是否开启
         * @param {number} [speed] - 旋转速度，负数表示反向
         * @returns {boolean}
         * @example
         * instance.setAutoRotate(true, 2);
         * instance.setAutoRotate(false);
         */
        setAutoRotate: (enabled, speed) => sceneManager.setAutoRotate(enabled, speed),
        /** 获取自动旋转状态 */
        getAutoRotate: () => sceneManager.getAutoRotate(),

        // ========== 射线检测 API ==========
        /**
         * 场景点击事件 - 通过 on('scene-click', callback) 订阅
         * @event scene-click
         * @param {Object} data - 事件数据
         * @param {Object} data.worldPosition - 世界坐标 {x, y, z}
         * @param {Object|null} data.lngLat - 经纬度 {lng, lat, height}
         * @param {THREE.Object3D|null} data.object - 命中的对象
         * @param {THREE.Vector3|null} data.point - 精确交点
         */
        /**
         * 执行射线检测
         * @param {Object} screenPosition - 归一化屏幕坐标 {x, y} (-1到1)
         * @param {Object} options - 选项
         * @returns {THREE.Intersection[]}
         */
        raycastObjects: (screenPosition, options) => sceneManager.raycastObjects(screenPosition, options),
        /** 与地面(Y=0)相交 */
        raycastGround: (screenPosition) => sceneManager.raycastGround(screenPosition),

        // ========== GIS 坐标转换 ==========
        /** 经纬度转世界坐标 */
        lngLatToWorld: (lng, lat, height) => sceneManager.lngLatToWorld(lng, lat, height),
        /** 世界坐标转经纬度 */
        worldToLngLat: (worldPos) => sceneManager.worldToLngLat(worldPos),

        // ========== 辅助显示 ==========
        /** 设置网格辅助线 */
        setGridHelper: (visible, length, width) => sceneManager.setGridHelper(visible, length, width),
        /** 设置坐标轴辅助线 */
        setAxesHelper: (visible, size) => sceneManager.setAxesHelper(visible, size),

        // ========== 标签 API ==========
        /**
         * 创建标签
         * @param {Object} options - 配置选项
         * @param {Object} [options.position] - 世界坐标 {x, y, z}
         * @param {Object} [options.lngLat] - 经纬度 {lng, lat, height}
         * @param {string} options.content - HTML 内容
         * @param {Object} [options.style] - CSS 样式对象
         * @param {Object} [options.offset] - 屏幕像素偏移 {x, y}
         * @returns {string|null} 标签 ID
         */
        createLabel: (options) => sceneManager.labelManager.createLabel(options),
        /** 按 createLabel 返回的 ID 移除单个标签。 */
        removeLabel: (id) => sceneManager.labelManager.removeLabel(id),
        /** 获取所有标签 */
        getLabels: () => sceneManager.labelManager.getLabels(),
        /** 清除所有标签 */
        clearLabels: () => sceneManager.labelManager.clearLabels(),

        // ========== Object visibility API ==========
        /** Set whether an object is visible. */
        setObjectVisible: (bid, visible) => sceneManager.setObjectVisible(bid, visible),
        /** Show an object. */
        showObject: (bid) => sceneManager.showObject(bid),
        /** Hide an object. */
        hideObject: (bid) => sceneManager.hideObject(bid),
        /** Return the object's local visible flag, or null when not found. */
        isObjectVisible: (bid) => sceneManager.isObjectVisible(bid),

        // ========== 模型动画 ==========
        /**
         * 获取该 BID 所属模型的动画片段列表。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @returns {Array<{index: number, name: string, label: string, duration: number}>}
         */
        getAnimations: (bid) => sceneManager.getAnimations(bid),
        /**
         * 获取该 BID 所属模型的当前动画状态。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @returns {Object|null}
         */
        getAnimationState: (bid) => sceneManager.getAnimationState(bid),
        /**
         * 选择动画片段。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @param {{index?: number, name?: string}} selector - 动画片段名称或索引
         * @returns {boolean} 是否成功切换
         */
        setAnimationClip: (bid, selector) => sceneManager.setAnimationClip(bid, selector),
        /**
         * 设置动画播放速度。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @param {number} speed - 播放速度，范围为 0.1 至 3
         * @returns {boolean} 是否成功设置
         */
        setAnimationSpeed: (bid, speed) => sceneManager.setAnimationSpeed(bid, speed),
        /**
         * 开启或关闭动画；关闭时恢复模型初始姿势。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @param {boolean} enabled - 是否开启动画
         * @returns {boolean} 是否成功设置
         */
        setAnimationEnabled: (bid, enabled) => sceneManager.setAnimationEnabled(bid, enabled),
        /**
         * 播放或暂停已开启的动画；暂停时保持当前姿势。
         * @param {string} bid - 模型根节点或内部节点的持久化 BID
         * @param {boolean} playing - 是否播放动画
         * @returns {boolean} 是否成功设置
         */
        setAnimationPlaying: (bid, playing) => sceneManager.setAnimationPlaying(bid, playing),

        // ========== 描边效果 ==========
        /**
         * 启用对象描边
         * @param {string} bid - 对象 BID
         * @param {Object} [options] - 配置选项
         * @param {number} [options.color=0x00ff00] - 描边颜色
         * @param {number} [options.thickness=1] - 描边粗细
         * @param {number} [options.strength=3] - 描边强度
         * @returns {boolean}
         */
        enableOutline: (bid, options) => sceneManager.enableOutline(bid, options),
        /**
         * 禁用对象描边
         * @param {string} [bid] - 对象 BID，不传则清除所有
         * @returns {boolean}
         */
        disableOutline: (bid) => sceneManager.disableOutline(bid),
        /** 获取当前描边对象的 BID 列表 */
        getOutlinedObjects: () => sceneManager.getOutlinedObjects(),

        // ========== 高亮效果 ==========
        /**
         * 启用对象高亮
         * @param {string} bid - 对象 BID
         * @param {Object} [options] - 配置选项
         * @param {number} [options.color=0xffff00] - 高亮颜色
         * @param {number} [options.intensity=0.5] - 发光强度
         * @returns {boolean}
         */
        enableHighlight: (bid, options) => sceneManager.enableHighlight(bid, options),
        /**
         * 禁用对象高亮
         * @param {string} [bid] - 对象 BID，不传则清除所有
         * @returns {boolean}
         */
        disableHighlight: (bid) => sceneManager.disableHighlight(bid),
        /** 获取当前高亮对象的 BID 列表 */
        getHighlightedObjects: () => sceneManager.getHighlightedObjects(),

        getEnvironmentConfig: () => sceneManager.environmentManager.getConfig(),
        getEnvironmentState: () => sceneManager.environmentManager.getState(),
        // Runtime edits affect this instance only. Weather belongs to its own override sources.
        setEnvironmentMode: mode => environment.switchMode(mode),
        setCloudCoverage: coverage => environment.setCloudCoverage(coverage),
        resetEnvironment: () => environment.applySnapshot(structuredClone(initialEnvironment)),
        setTimePreset: preset => environment.setTime(environment.presetUtc(preset)),
        setTime: utc => sceneManager.environmentManager.setTime(utc),
        playTime: speed => sceneManager.environmentManager.playTime(speed),
        pauseTime: () => sceneManager.environmentManager.pauseTime(),
        retrySky: () => sceneManager.environmentManager.startSky(),

        // ========== 天气效果 ==========
        // Weather overrides exist only during this session.
        setWeatherOverride: (source, weather, layer = 'sdk') =>
            sceneManager.environmentManager.setOverride(source, weather, layer),
        /**
         * 设置下雪效果
         * @param {boolean} enabled - 是否启用
         * @param {Object} [config] - 配置选项
         * @param {number} [config.count=10000] - 雪量 (100-30000)
         * @param {number} [config.size=1.0] - 大小 (0.1-5.0)
         * @param {number} [config.speed=1.0] - 速度 (0.0-5.0)
         * @param {number} [config.opacity=0.8] - 透明度 (0.0-1.0)
         * @param {string} [config.color='#ffffff'] - 颜色
         */
        setSnow: (enabled, config) => sceneManager.setSnow(enabled, config),
        /** 更新下雪配置 */
        updateSnowConfig: (config) => sceneManager.updateSnowConfig(config),
        /** 获取下雪配置 */
        getSnowConfig: () => sceneManager.getSnowConfig(),

        /**
         * 设置下雨效果
         * @param {boolean} enabled - 是否启用
         * @param {Object} [config] - 配置选项
         * @param {number} [config.count=10000] - 雨量 (100-50000)
         * @param {number} [config.speed=2.0] - 雨速 (0.0-10.0)
         */
        setRain: (enabled, config) => sceneManager.setRain(enabled, config),
        /** 更新下雨配置 */
        updateRainConfig: (config) => sceneManager.updateRainConfig(config),
        /** 获取下雨配置 */
        getRainConfig: () => sceneManager.getRainConfig(),

        // ========== 特效系统 ==========
        /**
         * 创建特效
         * @param {string} type - 特效类型 ('shield')
         * @param {Object} config - 特效配置
         * @returns {BaseEffect} 特效实例
         */
        createEffect: (type, config) => sceneManager.vfxManager.createEffect(type, config),

        /**
         * 移除特效
         * @param {string} id - 特效 ID
         */
        removeEffect: (id) => sceneManager.vfxManager.removeEffect(id),

        /** 特效管理器 */
        vfxManager: sceneManager.vfxManager,

        /**
         * Create an image/MP4 billboard; resolves to a runtime ID when loaded.
         * @param {Object} options - {url, type?: 'image'|'video', width?: 4, height?: 2,
         * position?: {x,y,z}, rotation?: {x,y,z}, rotationUnit?: 'degrees'|'radians'}.
         * Size in world units. XYZ rotation defaults to degrees, matching editor properties.
         * options.mediaRotation is 0 (default), 90, 180 or 270 clockwise degrees viewed from the front;
         * rotates only the media, stretched to fill unchanged plane bounds.
         * For a default 1x1 editor plane, use scale.x as width and scale.y as height.
         * Fixed orientation, center anchor, +Z front, double-sided, stretched media.
         * Videos play muted and loop. HTTP(S)/blob/relative URLs; cross-origin media needs CORS.
         * Not persisted. Rejects invalid inputs, loading/playback failures or disposal.
         * @returns {Promise<string>} Runtime billboard ID.
         * @example const id = await instance.createBillboard({url: '/ad.mp4', width: 6, height: 3});
         */
        createBillboard: (options) => sceneManager.createBillboard(options),
        /** @param {string} id - Runtime ID. @returns {boolean} False if absent. */
        removeBillboard: (id) => sceneManager.removeBillboard(id),
        /** Clear all billboards and cancel pending loads; safe to call repeatedly. */
        clearBillboards: () => sceneManager.clearBillboards(),

        // ========== 流动线 API ==========
        /**
         * 创建流动线
         * @param {Object} options - 配置选项
         * @param {THREE.Vector3[]} options.points - 路径点数组
         * @param {string} options.textureUrl - 纹理图片 URL
         * @param {number} [options.width=2.0] - 线条宽度
         * @param {number} [options.radius=1.0] - 转角圆角半径
         * @param {number} [options.speed=1.0] - 流动速度
         * @param {number} [options.repeat=10.0] - 纹理重复次数
         * @param {number} [options.opacity=1.0] - 透明度
         * @returns {string} 线条 ID
         */
        createLine: (options) => sceneManager.lineManager.createLine(options),

        /**
         * 移除流动线
         * @param {string} id - 线条 ID
         */
        removeLine: (id) => sceneManager.lineManager.removeLine(id),

        /**
         * 清除所有流动线
         */
        clearLines: () => sceneManager.lineManager.clear(),

        // ========== 生命周期 ==========
        /** 销毁实例，释放资源 */
        dispose,

        // ========== 高级用法（不推荐直接使用） ==========
        /** 
         * 获取内部对象（高级用法，风险自负）
         * @deprecated 请优先使用上面的封装 API
         */
        _internal: {
            sceneManager,
            scene: sceneManager.scene,
            camera: sceneManager.camera,
            renderer: sceneManager.renderer
        }
    };
}
