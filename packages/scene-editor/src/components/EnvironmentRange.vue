<template>
  <label class="range">
    <span>{{ control.label }}</span>
    <output class="panel-range-value">{{ value.toFixed(decimals) }}</output>
    <input type="range" :aria-label="control.label" :value="value"
      :min="control.min" :max="control.max" :step="control.step"
      @input="$emit('preview', $event.target.valueAsNumber)"
      @change="$emit('commit', $event.target.valueAsNumber)">
  </label>
</template>

<script setup>
import { computed } from 'vue';
const props = defineProps({ control: Object, value: Number });
defineEmits(['preview', 'commit']);
const decimals = computed(() => String(props.control.step).split('.')[1]?.length ?? 0);
</script>

<style scoped>
.range { display:grid; grid-template-columns:1fr auto; align-items:center; column-gap:6px; margin-top:7px; }
input { grid-column:1/-1; }
</style>
