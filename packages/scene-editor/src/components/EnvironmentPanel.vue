<template>
  <div class="environment">
    <header><h3>环境</h3><span v-if="previewing">天气预览中</span></header>
    <p v-if="!manager">正在恢复场景…</p>
    <template v-else>
      <div class="modes main" role="group" aria-label="环境模式">
        <button v-for="(label, mode) in modes" :key="mode" :aria-pressed="skyMode === mode"
          @click="switchMode(mode)">{{ label }}</button>
      </div>
      <p v-if="loading" role="status">正在加载 HDR，完成后切换…</p>
      <div v-if="failure" role="alert">
        <p>贴图加载失败，原设置已保留。</p>
        <button @click="selectHdr(failure)">重试</button>
        <button @click="cancelSelection">取消</button>
      </div>
      <section v-if="choosingHdr">
        <h4>选择 HDR 环境贴图</h4>
        <p>选好贴图后切换。当前仍为{{ modes[skyMode] }}。</p>
        <HdrPicker v-if="active" @select="selectHdr" />
        <button @click="cancelSelection">返回当前环境</button>
      </section>
      <template v-else>
        <nav>
          <button v-for="name in tabs" :key="name"
            :aria-pressed="tab === name" @click="tab = name">{{ name }}</button>
        </nav>
      </template>
    </template>
    <div id="environment-sky" v-if="manager && !choosingHdr && tab === '设置'">
      <template v-if="skyMode === 'color'">
        <section>
          <label class="switch">背景色
            <input type="color" :value="config.sky.color" @input="color($event.target.value, false)"
              @change="color($event.target.value, true)">
          </label>
        </section>
        <section>
          <label class="switch">启用灯光
            <input type="checkbox" :checked="config.lighting.mode === 'manual'"
              @change="commitLighting({ ...config.lighting, mode: $event.target.checked ? 'manual' : 'off' })">
          </label>
          <p v-if="unlit" class="notice">没有光照，地图和普通材质会变黑。</p>
          <template v-if="config.lighting.mode === 'manual'">
            <div class="presets">
              <button v-for="(values, name) in rigs" :key="name" @click="preset(values)">{{ name }}</button>
            </div>
            <EnvironmentRange v-for="control in LIGHTING_CONTROLS" :key="control.key"
              :control="control" :value="config.lighting.manual[control.key]"
              @preview="light(control.key, $event, false)" @commit="light(control.key, $event, true)" />
            <div class="actions">
              <button @click="preset(DEFAULT_LIGHTING)">重置光照</button>
            </div>
            <p>重置会将灯光强度归零，曝光恢复为 1.0。</p>
          </template>
        </section>
      </template>

      <template v-else-if="skyMode === 'dynamic'">
        <EnvironmentTimePanel v-if="active" :manager="manager" :config="config"
          @time="commitTime" @location="commitLocation" />
        <section>
          <h4>天空与云层</h4>
          <p v-if="status.state === 'loading'" role="status">正在加载大气、云层与星空…</p>
          <div v-if="status.state === 'fallback'" role="alert">
            <p>{{ status.message }}。已使用备用背景，保留动态天空设置。</p>
            <button @click="manager.startSky()">重试动态天空</button>
          </div>
          <label class="switch">天空画质
            <select :value="config.sky.dynamic.quality" @change="dynamic('quality', $event.target.value)">
              <option v-for="(text, key) in qualities" :key="key" :value="key">{{ text }}</option>
            </select>
          </label>
          <p v-if="status.state === 'ready'">实际画质 {{ qualities[status.quality] }}
            · {{ status.width }} × {{ status.height }}{{ status.limited ? '（已限制分辨率）' : '' }}</p>
          <div class="actions">
            <button v-for="(amount, label) in cloudPresets" :key="label"
              :aria-pressed="config.sky.dynamic.clouds && config.sky.dynamic.coverage === amount"
              @click="presetClouds(amount)">{{ label }}</button>
          </div>
          <label class="switch">体积云
            <input type="checkbox" :checked="config.sky.dynamic.clouds" @change="dynamic('clouds', $event.target.checked)">
          </label>
          <template v-if="config.sky.dynamic.clouds">
            <EnvironmentRange :control="coverage" :value="Math.round(config.sky.dynamic.coverage * 100)"
              @preview="dynamic('coverage', $event / 100, false)" @commit="dynamic('coverage', $event / 100)" />
            <label class="switch">云层移动
              <input type="checkbox" :checked="config.sky.dynamic.wind" @change="dynamic('wind', $event.target.checked)">
            </label>
            <EnvironmentRange v-if="config.sky.dynamic.wind" :control="windSpeed" :value="config.sky.dynamic.windSpeed"
              @preview="dynamic('windSpeed', $event, false)" @commit="dynamic('windSpeed', $event)" />
          </template>
        </section>
      </template>

      <section v-else-if="skyMode === 'hdr'">
        <h4>HDR 贴图</h4>
        <HdrPicker v-if="active" :url="config.sky.hdr.url" @select="selectHdr" />
        <EnvironmentRange v-for="control in backgroundControls" :key="control.key"
          :control="control" :value="config.sky.hdr[control.key]"
          @preview="adjust(control.key, $event, false)" @commit="adjust(control.key, $event, true)" />
        <EnvironmentRange :control="intensity" :value="config.reflection.intensity"
          @preview="adjust('intensity', $event, false)" @commit="adjust('intensity', $event, true)" />
        <EnvironmentRange :control="rotation" :value="config.sky.hdr.rotationDeg"
          @preview="adjust('rotationDeg', $event, false)" @commit="adjust('rotationDeg', $event, true)" />
        <label class="switch">自动旋转
          <input type="checkbox" :checked="config.sky.hdr.autoRotate"
            @change="toggleRotation($event.target.checked)">
        </label>
        <template v-if="config.sky.hdr.autoRotate">
          <EnvironmentRange :control="speed" :value="config.sky.hdr.speedDegPerSec"
            @preview="adjust('speedDegPerSec', $event, false)" @commit="adjust('speedDegPerSec', $event, true)" />
          <p>负值反转，0 暂停。重开场景从设定的水平角度开始。</p>
        </template>
        <div class="actions">
          <button @click="resetHdr">重置参数</button>
          <button @click="clearHdr">清除贴图</button>
        </div>
        <p>清除贴图将恢复纯色环境，保留原资产。</p>
      </section>
    </div>
    <WeatherPanel v-if="manager" v-show="!choosingHdr && tab === '天气预览'" :manager="manager"
      @preview="previewing = $event" />
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowRef } from 'vue';
import { LIGHTING_CONTROLS, DEFAULT_LIGHTING, REFERENCE_LIGHTING } from '@meteor3d/core/src/LightingManager.js';
import { HDR_DEFAULTS, modeSnapshot, selectEnvironmentMode } from '@meteor3d/core/src/environment/EnvironmentConfig.js';
import HdrPicker from './HdrPicker.vue';
import EnvironmentRange from './EnvironmentRange.vue';
import EnvironmentTimePanel from './EnvironmentTimePanel.vue';
import WeatherPanel from './WeatherPanel.vue';
import { message } from '../utils/message';

defineProps({ active: Boolean });
const tab = ref('设置');
const manager = shallowRef(null);
const config = shallowRef(null);
const previewing = ref(false);
const skyMode = computed(() => config.value?.sky.mode);
const choosingHdr = ref(false);
const modes = { color: '纯色环境', dynamic: '动态天空', hdr: 'HDR 环境' };
const tabs = ['设置', '天气预览'];
const cloudPresets = { 晴朗: 0.15, 多云: 0.5, 阴天: 0.9 };
const rigs = {
  标准: REFERENCE_LIGHTING,
  工业: { ...REFERENCE_LIGHTING, ambient: 0.45, key: 4, head: 0.8, elevation: 65 },
  柔和: { ...REFERENCE_LIGHTING, ambient: 1.2, key: 1.2, fill: 1, head: 0.6 },
  高对比: { ...REFERENCE_LIGHTING, ambient: 0.2, hemisphere: 0.7, key: 5, fill: 0.4, head: 0.2 }
};
const qualities = { low: '低', medium: '中', high: '高', ultra: '极高' };
const coverage = { label: '云量（%）', min: 0, max: 100, step: 1 };
const windSpeed = { label: '风速倍率', min: 0, max: 4, step: 0.1 };
const status = shallowRef({});
const syncStatus = value => { status.value = value; };
const unlit = computed(() => {
  const { mode, manual } = config.value.lighting;
  return mode === 'off' || !['ambient', 'hemisphere', 'key', 'fill', 'head'].some(key => manual[key] > 0);
});
const loading = ref(false);
const failure = shallowRef(null);
const backgroundControls = [
  { key: 'backgroundIntensity', label: '背景亮度', min: 0, max: 5, step: 0.1 },
  { key: 'blurriness', label: '背景模糊', min: 0, max: 1, step: 0.01 }
];
const rotation = { label: '水平旋转（°）', min: -180, max: 180, step: 1 };
const speed = { label: '旋转速度（°/秒）', min: -30, max: 30, step: 0.1 };
const intensity = { label: '环境强度', min: 0, max: 5, step: 0.1 };
let editor;
let selection = 0;

function sync(next) {
  const switched = skyMode.value !== next.sky.mode;
  config.value = next;
  if (switched) {
    tab.value = '设置';
    choosingHdr.value = false;
  }
}

function connect() {
  if (!window.editor?.sceneManager || editor === window.editor) return;
  disconnect();
  editor = window.editor;
  manager.value = editor.sceneManager.environmentManager;
  sync(manager.value.getConfig());
  syncStatus(manager.value.status);
  editor.sceneManager.on('environment-status', syncStatus);
  editor.sceneManager.on('environment-changed', sync);
}
onMounted(() => {
  window.addEventListener('editor-ready', connect);
  connect();
});
function disconnect() {
  selection++;
  editor?.sceneManager.off('environment-changed', sync);
  editor?.sceneManager.off('environment-status', syncStatus);
}
onBeforeUnmount(() => {
  window.removeEventListener('editor-ready', connect);
  disconnect();
});

// Record one edit at release, even if hundreds of preview events were rendered.
function record(before, after, apply) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  editor.historyManager.record({ execute: () => apply(after), undo: () => apply(before) });
}

function commitLighting(lighting) {
  const env = manager.value;
  record(env.getConfig().lighting, lighting, value => env.setLighting(value));
  env.setLighting(lighting);
}

function preset({ enabled, ...manual }) {
  commitLighting({ ...config.value.lighting, mode: 'manual', manual });
}

function light(key, value, commit) {
  const next = manager.value.getConfig();
  next.lighting.manual[key] = value;
  if (commit) commitLighting(next.lighting);
  else {
    manager.value.applyLighting(next.lighting);
    config.value = next;
  }
}

function skySnapshot() {
  const { sky, reflection } = manager.value.getConfig();
  return { sky, reflection };
}

async function applySky(next, beforeCommit) {
  const token = ++selection;
  const env = manager.value;
  loading.value = true;
  failure.value = null;
  try {
    return await env.setSky(next, beforeCommit);
  } catch {
    if (token === selection) {
      if (!beforeCommit) message.error('贴图加载失败，无法恢复该操作，请重试');
      else failure.value = next.sky.hdr.url;
    }
    return false;
  } finally {
    if (token === selection) loading.value = false;
  }
}

function changeSkySettings(next) {
  const env = manager.value;
  const before = skySnapshot();
  env.setSkySettings(next);
  record(before, next, value => env.setSkySettings(value));
}

async function changeSky(next) {
  const env = manager.value;
  // 换图期间仍可编辑，撤销应回到贴图生效前最后一次提交的状态。
  const snapshot = next.profiles ? () => modeSnapshot(env.getConfig()) : skySnapshot;
  let before;
  if (await applySky(next, () => { before = snapshot(); })) {
    record(before, snapshot(), value => applySky(value));
  }
}

function commitTime(time) {
  const env = manager.value;
  const before = env.getConfig().time;
  env.setTimeConfig(time);
  record(before, time, value => env.setTimeConfig(value));
}

function commitLocation(location) {
  const env = manager.value;
  record(env.getConfig().location, location, value => env.setLocation(value));
  env.setLocation(location);
}

function dynamic(key, value, commit = true) {
  const next = skySnapshot();
  next.sky.dynamic[key] = value;
  previewSky(next, commit);
}

function presetClouds(coverage) {
  const next = skySnapshot();
  Object.assign(next.sky.dynamic, { clouds: true, coverage });
  changeSkySettings(next);
}

function cancelSelection() {
  manager.value.cancelSkyRequest();
  selection++;
  loading.value = false;
  failure.value = null;
  choosingHdr.value = false;
}

function switchMode(mode) {
  cancelSelection();
  tab.value = '设置';
  if (mode === skyMode.value) return;
  const next = selectEnvironmentMode(manager.value.getConfig(), mode);
  if (mode === 'hdr' && !next.sky.hdr.url) {
    choosingHdr.value = true;
    return;
  }
  changeSky(next);
}

function selectHdr(url) {
  const next = skyMode.value === 'hdr' ? skySnapshot() : selectEnvironmentMode(manager.value.getConfig(), 'hdr');
  next.sky.hdr.url = url;
  changeSky(next);
}

function clearHdr() {
  const next = selectEnvironmentMode(manager.value.getConfig(), 'color');
  next.profiles.hdr = null;
  changeSky(next);
}

function resetHdr() {
  const next = skySnapshot();
  Object.assign(next.sky.hdr, HDR_DEFAULTS);
  next.reflection.intensity = 1;
  changeSkySettings(next);
}

function toggleRotation(enabled) {
  const next = skySnapshot();
  next.sky.hdr.autoRotate = enabled;
  // Stop at the visible angle instead of snapping back to the starting position.
  if (!enabled) next.sky.hdr.rotationDeg = Math.round(manager.value.angleDeg);
  changeSkySettings(next);
}

function previewSky(next, commit) {
  if (commit) return changeSkySettings(next);
  manager.value.applySky(next);
  config.value = { ...config.value, ...next };
}

function adjust(key, value, commit) {
  const next = skySnapshot();
  if (key === 'intensity') next.reflection.intensity = value;
  else next.sky.hdr[key] = value;
  previewSky(next, commit);
}

function color(value, commit) {
  const next = skySnapshot();
  next.sky.color = value;
  previewSky(next, commit);
}
</script>

<style scoped>
.environment {
  box-sizing:border-box; height:100%; padding:14px; overflow-y:auto; scrollbar-width:thin; scrollbar-gutter:stable;
  color-scheme:dark; color:#ddd; background:#222; font-size:12px;
}
header, .environment :deep(.switch), nav, .modes, .environment :deep(.actions) {
  display:flex; align-items:center; justify-content:space-between; gap:6px;
}
header span, .environment p.notice { color:#ffca80; }
h3 { font-size:16px; margin:0; color:white; }
h4 { font-size:12px; margin:0 0 10px; color:#ccc; }
nav, .environment :deep(.actions) { margin:12px 0; }
.environment :deep(section) { padding:11px; border-radius:6px; background:#2c2c2c; margin:12px 0; }
.environment :deep(button) { background:#373737; border:1px solid #484848; color:#ddd; font-size:12px; border-radius:4px; padding:6px 8px; cursor:pointer; }
.environment :deep(button:hover:not(:disabled)) { border-color:#739fce; }
.environment :deep(button:disabled) { opacity:0.5; cursor:default; }
nav button, .modes button, .environment :deep(.actions button) { flex:1; }
.environment :deep(button[aria-pressed=true]) { color:white; background:#095fae; border-color:#277ddd; }
.main { margin-top:14px; }
.main button, .environment nav button { padding:7px 2px; white-space:nowrap; }
.environment nav button { border:0; background:none; }
.environment nav button:hover { background:#333; }
.environment nav button[aria-pressed=true] { color:#89c7ff; background:#23384c; }
.environment :deep(.presets) { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; margin-top:10px; }
.environment :deep(.presets button) { padding:6px 2px; white-space:nowrap; }
.environment :deep(p) { color:#aaa; margin:9px 0 0; line-height:1.6; text-wrap-style:pretty; }
.environment :deep(.switch) { font-size:13px; cursor:pointer; }
.environment :deep(input[type=checkbox]) { width:16px; height:16px; margin:0; accent-color:#167cda; }
.environment :deep(input[type=color]) { width:64px; height:26px; border:0; padding:0; background:none; cursor:pointer; }
.environment :deep(select), .environment :deep(input:not([type=checkbox]):not([type=color]):not([type=range])) {
  color-scheme:dark; color:#eee; border:1px solid #555; border-radius:4px; background:#222; padding:5px; font:inherit;
}
[role=alert] + .switch, p + label, .environment :deep(.range + label.switch) { margin-top:11px; }
.environment :deep(.picker) { margin:10px 0; }
.environment [role=alert] p { color:#ffae99; margin-bottom:6px; }
.environment [role=alert] button + button { margin-left:6px; }
</style>
