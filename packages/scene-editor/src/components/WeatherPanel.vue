<template>
  <div>
    <section>
      <h4>降水预览</h4>
      <p>仅当前编辑窗口可见，不写入场景和封面。运行时请使用应用的降雨、降雪组件或 SDK。</p>
    </section>
    <div class="presets">
      <button v-for="option in precipitationOptions" :key="option.label"
        :aria-pressed="option.rain === weather.rain.enabled && option.snow === weather.snow.enabled"
        @click="precipitation(option)">{{ option.label }}</button>
    </div>
    <section v-for="type in ['rain', 'snow']" :key="type">
      <label class="switch">
        {{ type === 'rain' ? '下雨' : '下雪' }}
        <input type="checkbox" :checked="weather[type].enabled"
          @change="change(type, 'enabled', $event.target.checked)">
      </label>
      <template v-if="weather[type].enabled">
        <EnvironmentRange v-for="control in controls[type]" :key="control.key"
          :control="control" :value="weather[type][control.key]"
          @preview="change(type, control.key, $event)" />
        <label v-if="type === 'snow'" class="switch">
          雪花颜色
          <input type="color" :value="weather.snow.color" @input="change('snow', 'color', $event.target.value)">
        </label>
      </template>
    </section>
    <div class="actions">
      <button :disabled="!draft" @click="cancel()">清除预览</button>
    </div>
  </div>
</template>

<script setup>
import { computed, shallowRef, onBeforeUnmount, watch } from 'vue';
import { PREVIEW_WEATHER } from '@meteor3d/core/src/environment/EnvironmentConfig.js';
import EnvironmentRange from './EnvironmentRange.vue';

const props = defineProps({ manager: Object });
const emit = defineEmits(['preview']);
const precipitationOptions = [
  { label: '无降水', rain: false, snow: false }, { label: '雨', rain: true, snow: false },
  { label: '雪', rain: false, snow: true }, { label: '雨夹雪', rain: true, snow: true }
];
const controls = {
  rain: [
    { key: 'count', label: '雨量', min: 100, max: 5000, step: 100 },
    { key: 'speed', label: '雨速', min: 0.5, max: 5, step: 0.1 }
  ],
  snow: [
    { key: 'count', label: '雪量', min: 100, max: 5000, step: 100 },
    { key: 'size', label: '大小', min: 0.1, max: 2, step: 0.1 },
    { key: 'speed', label: '速度', min: 0.1, max: 3, step: 0.1 },
    { key: 'opacity', label: '透明度', min: 0.1, max: 1, step: 0.05 }
  ]
};
const source = Symbol('weather-preview');
const draft = shallowRef(null);
const weather = computed(() => draft.value ?? PREVIEW_WEATHER);

function precipitation({ rain = false, snow = false }) {
  preview({
    rain: { ...weather.value.rain, enabled: rain },
    snow: { ...weather.value.snow, enabled: snow }
  });
}

function change(type, key, value) {
  preview({ ...weather.value, [type]: { ...weather.value[type], [key]: value } });
}

function preview(next) {
  draft.value = next;
  props.manager.setOverride(source, next, 'preview');
  emit('preview', weather.value.rain.enabled || weather.value.snow.enabled);
}

function cancel(manager = props.manager) {
  if (!draft.value) return;
  draft.value = null;
  manager.setOverride(source, null);
  emit('preview', false);
}

watch(() => props.manager, (_, previous) => cancel(previous));
onBeforeUnmount(() => cancel());
</script>

<style scoped>
h4 { margin:0; font-size:13px; }
.presets { display:flex; flex-wrap:wrap; gap:5px; margin-top:10px; }
.presets button { flex:1; white-space:nowrap; }
</style>
