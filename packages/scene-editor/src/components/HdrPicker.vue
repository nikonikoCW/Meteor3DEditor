<template>
  <div class="picker">
    <div class="search">
      <input v-model="query" type="search" placeholder="搜索环境贴图" aria-label="搜索环境贴图">
      <button type="button" :disabled="loading" @click="refresh">刷新</button>
    </div>
    <p v-if="loading">正在读取贴图列表…</p>
    <p v-else-if="error" role="alert">列表加载失败，请刷新重试。</p>
    <p v-else-if="!assets.length">暂无 HDR，请先到资产管理上传。</p>
    <p v-else-if="!filtered.length">没有匹配的贴图</p>
    <div v-else class="list">
      <button v-for="asset in filtered" :key="asset._id" type="button"
        :aria-pressed="selected(asset)" :disabled="!getAssetUrl(asset)"
        :title="asset.originalName || asset.name" @click="choose(asset)">
        <img v-if="thumbnail(asset)" :src="thumbnail(asset)" loading="lazy" alt="" @error="$event.target.hidden = true">
        <span v-else aria-hidden="true">☁</span>
        <span class="name">{{ asset.name || asset.originalName }}</span>
        <span v-if="selected(asset)">✓</span>
      </button>
    </div>
    <p v-if="url" class="current" :title="url">当前贴图 · {{ currentName }}</p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { getAssets, getAssetUrl, getCloudAssetUrl } from '../services/assetService';

const props = defineProps({ url: String });
const emit = defineEmits(['select']);
const assets = ref([]);
const loading = ref(false);
const error = ref(false);
const query = ref('');
const filtered = computed(() => assets.value.filter(asset =>
  [asset.name, asset.originalName].some(name => name?.toLowerCase().includes(query.value.trim().toLowerCase()))
));
const selected = asset => !!props.url && [asset.url, getAssetUrl(asset)].includes(props.url);
const currentName = computed(() => assets.value.find(selected)?.name || props.url?.split('?')[0].split('/').pop());
const thumbnail = asset => asset.cloudUrls?.thumbnail || asset.cloudThumbnailUrl || getAssetUrl({ url: asset.thumbnail });

function choose(asset) {
  // Save local paths without the current host, preserve absolute cloud references.
  emit('select', getCloudAssetUrl(asset) || asset.url);
}

async function refresh() {
  loading.value = true;
  error.value = false;
  try {
    assets.value = await getAssets('hdri');
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(refresh);
</script>

<style scoped>
.search, .list button { display:flex; align-items:center; gap:7px; }
input { flex:1; min-width:0; border:1px solid #505050; background:#202020; color:#eee; padding:7px; border-radius:4px; }
.list { max-height:158px; overflow:auto; margin-top:6px; }
.list button { width:100%; text-align:left; border-color:transparent; margin:2px 0; }
.list button[aria-pressed=true] { background:#1a4268; color:#c5e4ff; }
img { width:34px; height:22px; object-fit:cover; border-radius:3px; }
.name { flex:1; }
.name, .current { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
</style>
