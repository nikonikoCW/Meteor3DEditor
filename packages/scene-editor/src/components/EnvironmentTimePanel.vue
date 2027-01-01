<template>
  <section>
    <label class="switch">
      <span>时间</span>
      <output>{{ clock }}</output>
    </label>
    <input class="timeline" aria-label="时间轴" :aria-valuetext="clock" type="range"
      min="0" max="1439" step="1" :value="minutes"
      @input="seek($event.target.valueAsNumber, false)"
      @change="seek($event.target.valueAsNumber, true)"
      @pointercancel="cancel" @blur="cancel">
    <div class="ticks" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:59</span></div>
    <p v-if="error" role="alert">{{ error }}</p>
    <label class="switch location">跟随 GIS 中心
      <input type="checkbox" :checked="location.source === 'gis'"
        @change="$emit('location', { ...location, source: $event.target.checked ? 'gis' : 'manual' })">
    </label>
    <p v-if="location.source === 'gis' && !manager.gisAvailable">GIS 未启用，使用备用位置。</p>
    <p>经度 {{ location.longitude.toFixed(4) }}° · 纬度 {{ location.latitude.toFixed(4) }}°</p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { wallTime, parseWallTime } from '@meteor3d/core/src/environment/EnvironmentClock.js';

const props = defineProps({ manager: Object, config: Object });
const emit = defineEmits(['time', 'location']);
const location = computed(() => props.config.location);
const time = computed(() => props.config.time);
const saved = computed(() => wallTime(Date.parse(time.value.startUtc), time.value, location.value.longitude));
const draft = ref(null);
const error = ref('');
const minutes = computed(() => draft.value ?? saved.value.minutes);
const clock = computed(() => [Math.floor(minutes.value / 60), minutes.value % 60]
  .map(n => String(n).padStart(2, '0')).join(':'));

function cancel() {
  draft.value = null;
  props.manager.previewUtc = null;
}

function seek(value, commit) {
  error.value = '';
  try {
    const utc = parseWallTime(saved.value.date, value, time.value, location.value.longitude);
    if (commit) {
      cancel();
      emit('time', { ...time.value, mode: 'fixed', startUtc: new Date(utc).toISOString() });
    } else {
      draft.value = value;
      props.manager.previewUtc = utc;
    }
  } catch (err) {
    error.value = err.message;
    cancel();
  }
}

onBeforeUnmount(cancel);
</script>

<style scoped>
output { color:#91caff; font-size:20px; font-variant-numeric:tabular-nums; }
.timeline { width:100%; margin:12px 0 4px; accent-color:#409eff; }
.ticks { display:flex; justify-content:space-between; color:#aaa; font-size:10px; }
.location { margin-top:16px; border-top:1px solid #414141; padding-top:12px; }
</style>
