<template>
  <div class="scene-settings-panel">
    <h3>场景配置</h3>
    
    <div class="section">
      <h4>基本信息</h4>
      <div class="prop-row">
        <label>场景名称</label>
        <input type="text" v-model="editorStore.sceneMetadata.name" placeholder="输入场景名称">
      </div>
      <div class="prop-row">
        <label>描述</label>
        <textarea v-model="editorStore.sceneMetadata.description" rows="3" placeholder="场景描述..."></textarea>
      </div>
    </div>

    <div class="section">
      <h4>环境设置</h4>
      <div class="prop-row">
        <label>背景色</label>
        <input type="color" v-model="sceneConfig.backgroundColor">
      </div>
      <div class="prop-row">
        <label>相机可视距离 (Far)</label>
        <input type="number" v-model.number="editorStore.sceneMetadata.cameraFar" @change="onCameraFarChange" step="1000" min="100">
      </div>
    </div>

    <div class="section">
      <h4>光照设置</h4>
      <div class="prop-row switch-row">
        <label for="manual-lighting-enabled">手动光照</label>
        <div class="switch-container">
          <label class="switch">
            <input id="manual-lighting-enabled" type="checkbox" v-model="lightingConfig.enabled"
              :disabled="!lightingReady" @change="onLightingChange">
            <span class="slider lighting-switch"></span>
          </label>
          <span class="switch-label">{{ lightingConfig.enabled ? '开启' : '关闭' }}</span>
        </div>
      </div>
      <div v-if="lightingConfig.enabled">
      <label v-for="control in LIGHTING_CONTROLS" :key="control.key" class="lighting-control">
        <span>{{ control.label }}</span>
        <output class="panel-range-value">{{ lightingConfig[control.key].toFixed(control.step === 1 ? 0 : 1) }}</output>
        <input type="range" v-model.number="lightingConfig[control.key]"
          :min="control.min" :max="control.max" :step="control.step"
          :disabled="!lightingReady" @input="onLightingChange">
      </label>
      <div class="lighting-actions">
        <button :disabled="!lightingReady" @click="applyLighting(REFERENCE_LIGHTING)">应用参考光照</button>
        <button :disabled="!lightingReady" @click="applyLighting(DEFAULT_LIGHTING)">重置光照</button>
      </div>
      <div class="hint">拖动即时生效，点击保存场景后保留。重置将灯光强度归零、曝光恢复 1.0，保持总开关开启。</div>
      </div>
      <div v-else class="hint">手动光照已关闭，曝光恢复 1.0，环境贴图不受影响。开启后可调整参数。</div>
    </div>

    <div class="section">
      <h4>初始视角</h4>
      <div class="hint view-hint">
        保存场景初始视角，并将当前画面更新为场景封面
      </div>
      <button
        class="save-view-btn"
        :disabled="isSavingInitialView"
        @click="onSaveInitialView"
      >
        {{ isSavingInitialView ? '保存中...' : '保存视角并更新封面' }}
      </button>
      <div class="view-status">
        {{ editorStore.sceneMetadata.initialView ? '已设置初始视角' : '尚未设置初始视角' }}
      </div>
    </div>

    <div class="section">
      <h4>调试设置</h4>
      <div class="prop-row switch-row">
        <label>性能监视器</label>
        <div class="switch-container">
          <label class="switch">
            <input type="checkbox" v-model="showStats" @change="onStatsToggle">
            <span class="slider"></span>
          </label>
          <span class="switch-label">{{ showStats ? '开启' : '关闭' }}</span>
        </div>
      </div>
      <div class="hint" v-if="showStats">
        在场景右上角显示 FPS 和渲染延迟
      </div>

      <div class="prop-row switch-row" style="margin-top: 12px;">
        <label>三角形统计</label>
        <div class="switch-container">
          <label class="switch">
            <input type="checkbox" v-model="showTriangleStats" @change="onTriangleStatsToggle">
            <span class="slider"></span>
          </label>
          <span class="switch-label">{{ showTriangleStats ? '开启' : '关闭' }}</span>
        </div>
      </div>
      <div class="stats-display" v-if="showTriangleStats">
        <div class="stats-row">
          <span class="stats-label">每帧三角形折算数</span>
          <span class="stats-value">{{ triangleStats.rendered.toLocaleString() }}</span>
        </div>
        <div class="stats-row">
          <span class="stats-label">场景几何三角形</span>
          <span class="stats-value">{{ triangleStats.total.toLocaleString() }}</span>
        </div>
        <div class="stats-row">
          <span class="stats-label">Draw Calls</span>
          <span class="stats-value">{{ triangleStats.drawCalls.toLocaleString() }}</span>
        </div>
        <div class="stats-row">
          <span class="stats-label">纹理数量</span>
          <span class="stats-value">{{ triangleStats.textureCount.toLocaleString() }}</span>
        </div>
        <div class="hint">每帧统计包含额外绘制，线框也按索引折算，因此可能高于场景面数。</div>
      </div>

      <div class="prop-row switch-row" style="margin-top: 12px;">
        <label>坐标轴</label>
        <div class="switch-container">
          <label class="switch">
            <input type="checkbox" v-model="showAxes" @change="onAxesToggle">
            <span class="slider"></span>
          </label>
          <span class="switch-label">{{ showAxes ? '开启' : '关闭' }}</span>
        </div>
      </div>
      <div class="hint" v-if="showAxes">
        显示 XYZ 坐标轴（红=X 绿=Y 蓝=Z）
      </div>

      <div class="prop-row switch-row" style="margin-top: 12px;">
        <label>BVH 可视化</label>
        <div class="switch-container">
          <label class="switch">
            <input type="checkbox" v-model="showBVH" @change="onBVHToggle">
            <span class="slider"></span>
          </label>
          <span class="switch-label">{{ showBVH ? '开启' : '关闭' }}</span>
        </div>
      </div>
      <div class="bvh-depth-control" v-if="showBVH">
        <div class="depth-row">
          <span class="depth-label">显示深度</span>
          <span class="depth-value panel-range-value">{{ bvhDepth }}</span>
        </div>
        <input type="range" aria-label="BVH 显示深度" v-model.number="bvhDepth" @input="onBVHDepthChange" min="1" max="20" step="1">
        <div class="hint">调整 BVH 包围盒显示的层级深度</div>
      </div>
    </div>
    
    <div class="debug-info">
      <small>这里是场景级别的全局配置</small>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onBeforeUnmount, onMounted } from 'vue';
import { useEditorStore } from '../stores/editorStore';
import { saveInitialView, uploadSceneThumbnail } from '../services/sceneService';
import { message } from '../utils/message';
import { LIGHTING_CONTROLS, DEFAULT_LIGHTING, REFERENCE_LIGHTING } from '@meteor3d/core/src/LightingManager.js';

const editorStore = useEditorStore();
const isSavingInitialView = ref(false);

// 模拟的场景配置数据，未来应该连接到 Store (部分暂未接入后端的数据)
const sceneConfig = reactive({
  backgroundColor: '#000000'
});

const lightingConfig = reactive({ ...DEFAULT_LIGHTING });
const lightingReady = ref(false);
const syncLighting = () => {
  const manager = window.editor?.sceneManager?.lightingManager;
  lightingReady.value = !!manager;
  if (manager) Object.assign(lightingConfig, manager.getConfig());
};
const onLightingChange = () => {
  window.editor?.sceneManager?.lightingManager?.setConfig(lightingConfig);
};
const applyLighting = (config) => {
  // 参数预设只更新滑块值，总开关由用户独立控制。
  for (const { key } of LIGHTING_CONTROLS) {
    lightingConfig[key] = config[key];
  }
  onLightingChange();
};

// 性能监视器开关状态
const showStats = ref(false);

// 三角形统计开关状态
const showTriangleStats = ref(false);

// 三角形统计数据
const triangleStats = reactive({
  rendered: 0,
  total: 0,
  drawCalls: 0,
  textureCount: 0
});

// 坐标轴开关状态
const showAxes = ref(false);

// BVH 可视化开关状态
const showBVH = ref(false);

// BVH 显示深度
const bvhDepth = ref(10);

// 切换性能监视器
const onStatsToggle = () => {
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.toggleStats(showStats.value);
  }
};

// 修改相机视距
const onCameraFarChange = () => {
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.setCameraFar(editorStore.sceneMetadata.cameraFar);
  }
};

const captureCurrentView = (sceneManager) => {
  const renderer = sceneManager.renderer;
  const canvas = renderer?.domElement;
  if (!renderer || !canvas) {
    return Promise.reject(new Error('渲染画布不可用'));
  }

  // WebGL 未开启 preserveDrawingBuffer，因此在导出前同步渲染当前视角。
  renderer.render(sceneManager.scene, sceneManager.camera);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('截图内容为空'));
      }
    }, 'image/png');
  });
};

const onSaveInitialView = async () => {
  const sceneManager = window.editor?.sceneManager;
  const sceneId = window.editor?.persistenceManager?.currentSceneId;

  if (!sceneManager || !sceneId) {
    message.error('编辑器尚未初始化');
    return;
  }

  isSavingInitialView.value = true;
  const currentView = sceneManager.getView();
  let thumbnailBlob = null;
  let screenshotError = null;

  try {
    try {
      thumbnailBlob = await captureCurrentView(sceneManager);
    } catch (error) {
      screenshotError = error;
      console.error('当前视角截图失败:', error);
    }

    const savedView = await saveInitialView(sceneId, currentView);
    editorStore.setSceneMetadata({ initialView: savedView });

    if (!thumbnailBlob) {
      message.warning(`初始视角已保存，但封面截图失败：${screenshotError.message}`);
      return;
    }

    try {
      const thumbnail = await uploadSceneThumbnail(sceneId, thumbnailBlob);
      editorStore.setSceneMetadata({ thumbnail });
      message.success('初始视角和场景封面已保存');
    } catch (error) {
      message.warning(`初始视角已保存，但场景封面保存失败：${error.message}`);
    }
  } catch (error) {
    message.error(`初始视角保存失败：${error.message}`);
  } finally {
    isSavingInitialView.value = false;
  }
};

onMounted(() => {
  window.addEventListener('editor-ready', syncLighting);
  syncLighting();
  if (window.editor && window.editor.sceneManager) {
    // 首次如果不存在值，则初始化一次
    if (!editorStore.sceneMetadata.cameraFar) {
      editorStore.setSceneMetadata({ cameraFar: window.editor.sceneManager.getCameraFar() });
    }
  }
});

// 切换三角形统计
const onTriangleStatsToggle = () => {
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.toggleTriangleStats(
      showTriangleStats.value,
      (stats) => {
        triangleStats.rendered = stats.rendered;
        triangleStats.total = stats.total;
        triangleStats.drawCalls = stats.drawCalls;
        triangleStats.textureCount = stats.textureCount;
      },
      100
    );
  }
};

// 切换坐标轴显示
const onAxesToggle = () => {
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.setAxesHelper(showAxes.value, 10);
  }
};

// 切换 BVH 可视化
const onBVHToggle = () => {
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.setBVHHelper(showBVH.value, bvhDepth.value);
  }
};

// 更新 BVH 深度
const onBVHDepthChange = () => {
  if (window.editor && window.editor.sceneManager && showBVH.value) {
    window.editor.sceneManager.updateBVHDepth(bvhDepth.value);
  }
};

// 组件卸载时关闭统计和 BVH Helper
onBeforeUnmount(() => {
  window.removeEventListener('editor-ready', syncLighting);
  if (window.editor && window.editor.sceneManager) {
    window.editor.sceneManager.toggleTriangleStats(false);
    window.editor.sceneManager.setBVHHelper(false);
  }
});
</script>

<style scoped>
.scene-settings-panel {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  background: #222;
  color: white;
  padding: 15px;
  overflow-y: auto;
}

h3 {
  margin: 0 0 20px 0;
  font-size: 16px;
  color: #fff;
  border-bottom: 1px solid #444;
  padding-bottom: 10px;
}

.lighting-control {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  margin: 14px 0;
  font-size: 12px;
  color: #aaa;
}



.lighting-control input { grid-column: 1 / -1; }

.lighting-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.switch input:checked + .lighting-switch {
  background-color: #0066cc;
}

input:focus-visible + .lighting-switch {
  outline: 2px solid #8bbcf0;
  outline-offset: 2px;
}

input:disabled + .lighting-switch {
  opacity: 0.4;
  cursor: not-allowed;
}

.lighting-actions button {
  padding: 6px 8px;
  background: #29476b;
  border: 1px solid #59799f;
  border-radius: 3px;
  color: white;
  cursor: pointer;
  font-size: 12px;
}

.lighting-actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.section {
  margin-bottom: 20px;
  background: #2a2a2a;
  padding: 10px;
  border-radius: 4px;
}

h4 {
  margin: 0 0 10px 0;
  font-size: 12px;
  color: #888;
  font-weight: normal;
  text-transform: uppercase;
}

.prop-row {
  display: flex;
  flex-direction: column;
  margin-bottom: 12px;
}

.prop-row label {
  font-size: 12px;
  color: #aaa;
  margin-bottom: 4px;
}

input[type="text"],
input[type="number"],
textarea {
  background: #333;
  border: 1px solid #444;
  color: white;
  padding: 6px 8px;
  border-radius: 3px;
  font-size: 12px;
  width: 100%;
}

textarea {
  resize: vertical;
}

input:focus,
textarea:focus {
  border-color: #0066cc;
  outline: none;
}

input[type="color"] {
  width: 100%;
  height: 30px;
  padding: 0;
  border: none;
  cursor: pointer;
}

.view-hint {
  margin: 0 0 10px;
  padding: 0;
  line-height: 1.5;
}

.save-view-btn {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid #3d7fbd;
  border-radius: 3px;
  background: #28649c;
  color: #fff;
  font-size: 12px;
  cursor: pointer;
}

.save-view-btn:hover:not(:disabled) {
  background: #3478b8;
}

.save-view-btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.view-status {
  margin-top: 8px;
  color: #777;
  font-size: 10px;
  text-align: center;
}

.debug-info {
  margin-top: 20px;
  color: #444;
  font-size: 10px;
  text-align: center;
}

/* Switch 开关样式 */
.switch-row {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.switch-row > label {
  margin-bottom: 0;
}

.switch-container {
  display: flex;
  align-items: center;
  gap: 8px;
}

.switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 20px;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #444;
  transition: 0.3s;
  border-radius: 20px;
}

.slider:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 3px;
  bottom: 3px;
  background-color: white;
  transition: 0.3s;
  border-radius: 50%;
}

input:checked + .slider {
  background-color: #4CAF50;
}

input:checked + .slider:before {
  transform: translateX(20px);
}

.switch-label {
  font-size: 11px;
  color: #888;
  min-width: 30px;
}

.hint {
  font-size: 10px;
  color: #666;
  margin-top: 4px;
  padding-left: 4px;
}

/* 三角形统计显示样式 */
.stats-display {
  margin-top: 8px;
  padding: 8px;
  background: #1a1a1a;
  border-radius: 4px;
  border: 1px solid #333;
}

.stats-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
}

.stats-row:not(:last-child) {
  border-bottom: 1px solid #333;
}

.stats-label {
  font-size: 11px;
  color: #888;
}

.stats-value {
  font-size: 12px;
  color: #4CAF50;
  font-weight: 500;
  font-family: 'Consolas', 'Monaco', monospace;
}

/* BVH 深度控制样式 */
.bvh-depth-control {
  margin-top: 8px;
  padding: 8px;
  background: #1a1a1a;
  border-radius: 4px;
  border: 1px solid #333;
}

.depth-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}

.depth-label {
  font-size: 11px;
  color: #888;
}


</style>
