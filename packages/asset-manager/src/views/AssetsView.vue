<template>
  <div class="assets-view">
    <div class="header">
      <h1>📦 资产管理</h1>
      <div class="header-actions">
        <button class="upload-btn" @click="showAssetUploadDialog = true">
          <span>📤</span> 上传资产
        </button>
        <button class="cad-upload-btn" @click="showCadUploadDialog = true">
          <span>📐</span> 上传三维CAD
        </button>
        <button class="register-btn" @click="showTilesetDialog = true">
          <span>🌐</span> 注册 3D Tiles
        </button>
        <button class="register-btn" @click="showGaussianSplatDialog = true">
          <span>✨</span> 添加高斯泼溅
        </button>
      </div>
    </div>

    <div class="filter-bar">
      <button
        :class="['filter-btn', { active: currentFilter === null }]"
        @click="setFilter(null)"
      >
        全部
      </button>
      <button
        :class="['filter-btn', { active: currentFilter === 'model' }]"
        @click="setFilter('model')"
      >
        模型
      </button>
      <button
        :class="['filter-btn', { active: currentFilter === 'texture' }]"
        @click="setFilter('texture')"
      >
        贴图
      </button>
      <button
        :class="['filter-btn', { active: currentFilter === 'hdri' }]"
        @click="setFilter('hdri')"
      >
        HDRI
      </button>
      <button
        :class="['filter-btn', { active: currentFilter === 'tileset' }]"
        @click="setFilter('tileset')"
      >
        3D Tiles
      </button>
      <button
        :class="['filter-btn', { active: currentFilter === 'gaussian-splat' }]"
        @click="setFilter('gaussian-splat')"
      >
        高斯泼溅
      </button>
    </div>

    <div class="assets-grid" v-if="assets.length > 0">
      <div
        v-for="asset in filteredAssets"
        :key="asset._id"
        class="asset-card"
      >
            <div class="asset-preview">
          <img v-if="getPreviewUrl(asset)" :src="getPreviewUrl(asset)" :alt="asset.name" class="asset-thumb">
          <span v-else class="asset-icon">{{ getAssetIcon(asset.type) }}</span>
        </div>
        <div class="asset-info">
          <div class="asset-name" :title="asset.originalName">
            {{ asset.originalName }}
          </div>
          <div class="asset-meta">
            <div class="asset-meta-main">
              <span class="asset-format">{{ asset.format ? asset.format.toUpperCase() : (asset.type === 'tileset' ? '3DTILES' : '-') }}</span>
              <span v-if="asset.fileSize" class="asset-size">{{ formatFileSize(asset.fileSize) }}</span>
            </div>
            <div class="asset-status-list">
              <span v-if="asset.processingStatus && asset.processingStatus !== 'skipped'"
                    :class="['status-tag', asset.processingStatus]">
                {{ getStatusLabel(asset.processingStatus) }}
              </span>
              <span v-if="isCloudUploaded(asset)" class="status-tag cloud-uploaded">
                已上云
              </span>
            </div>
          </div>
        </div>
        <div class="asset-actions">
          <button
            v-if="asset.type === 'model'"
            class="action-btn simplify-btn"
            :disabled="asset.processingStatus !== 'ready' || simplifySubmitting"
            @click.stop="openSimplifyDialog(asset)"
            :title="asset.processingStatus === 'ready' ? '减面' : '模型处理完成后可减面'"
          >
            减面
          </button>
          <button
            v-if="asset.filePath"
            class="action-btn download-btn"
            @click.stop="handleDownload(asset)"
            title="下载"
          >
            ⬇️
          </button>
          <button
            v-if="canUploadCloud(asset) && !isCloudUploaded(asset)"
            class="action-btn cloud-btn"
            @click.stop="handleCloudUpload(asset)"
            title="上云"
          >
            上云
          </button>
          <button
            v-if="asset.processingStatus === 'failed'"
            class="action-btn retry-btn"
            @click.stop="handleReprocess(asset)"
            title="重试处理"
          >
            🔄
          </button>
          <button
            v-if="isRegisteredUrlAsset(asset)"
            class="action-btn edit-url-btn"
            @click.stop="handleEditRegisteredUrl(asset)"
            title="修改绑定 URL"
          >
            ✏️
          </button>
          <button
            class="action-btn delete-btn"
            @click.stop="handleDelete(asset)"
            title="删除"
          >
            🗑️
          </button>
        </div>
      </div>
    </div>
    <!-- 分页组件 -->
    <div class="pagination" v-if="pagination?.total > 0">
      <div class="page-size-selector">
        <span>每页</span>
        <select v-model="pagination.pageSize" @change="onPageSizeChange">
          <option :value="5">5</option>
          <option :value="10">10</option>
          <option :value="20">20</option>
          <option :value="30">30</option>
        </select>
        <span>条</span>
      </div>
      <button
        class="page-btn"
        :disabled="pagination.page <= 1"
        @click="goToPage(pagination.page - 1)"
      >
        ‹ 上一页
      </button>
      <div class="page-numbers" v-if="pagination.totalPages > 1">
        <button
          v-for="p in visiblePages"
          :key="p"
          class="page-num"
          :class="{ active: p === pagination.page }"
          @click="goToPage(p)"
        >
          {{ p }}
        </button>
      </div>
      <span v-else class="page-num active">1</span>
      <button
        class="page-btn"
        :disabled="pagination.page >= pagination.totalPages"
        @click="goToPage(pagination.page + 1)"
      >
        下一页 ›
      </button>
      <span class="page-info">共 {{ pagination.total }} 个资产</span>
    </div>

    <div v-if="assets.length === 0 && !uploading && pagination.total === 0" class="empty-state">
      <p>暂无资产</p>
      <p class="hint">点击上方"上传资产"按钮开始上传</p>
    </div>

    <!-- 上传进度提示 -->
    <div v-if="uploading" class="upload-overlay">
      <div class="upload-progress">
        <div class="spinner"></div>
        <p>{{ uploadStatus }}</p>
      </div>
    </div>

    <div v-if="showSimplifyDialog" class="dialog-overlay simplify-overlay" @click.self="closeSimplifyDialog">
      <section class="simplify-dialog" role="dialog" aria-modal="true" aria-labelledby="simplify-dialog-title">
        <header class="simplify-dialog-header">
          <div class="simplify-heading"><span class="simplify-brand-icon">◈</span><div><span class="simplify-eyebrow">LESS GEOMETRY. SAME CHARACTER.</span><h3 id="simplify-dialog-title">模型减面<span>优化几何，探索更轻的模型</span></h3></div></div>
          <div class="simplify-header-actions"><span class="simplify-engine"><i></i> 减面工作台</span><button type="button" class="simplify-dialog-close" aria-label="关闭减面弹窗" @click="closeSimplifyDialog">×</button></div>
        </header>
        <form class="simplify-dialog-body" @submit.prevent="confirmSimplify">
          <div class="simplify-workspace">
            <aside class="simplify-settings">
              <div class="simplify-section-label"><span>01 / 当前模型</span><small>GLB</small></div>
              <div class="simplify-source"><span>◈</span><div><strong :title="simplifyTarget?.name">{{ simplifyTarget?.name }}</strong><small>{{ simplifyTarget?.stats?.triangleCount?.toLocaleString() || '—' }} 三角形 · {{ simplifyTarget?.fileSize ? formatFileSize(simplifyTarget.fileSize) : '大小待统计' }}</small></div></div>
              <div class="simplify-divider"></div>
              <fieldset class="simplify-fields" :disabled="simplifySubmitting">
                <div class="simplify-section-label"><span>02 / 减面设置</span></div>
                <div class="simplify-ratio-heading"><label for="simplify-ratio">目标保留比例</label><div><input aria-label="保留面数百分比" type="number" v-model.number="simplifyForm.keepPercent" min="1" max="99" step="1" required /><span>%</span></div></div>
                <input id="simplify-ratio" class="simplify-range" type="range" v-model.number="simplifyForm.keepPercent" min="1" max="99" step="1" />
                <div class="simplify-range-labels"><span>更轻量</span><span>更多细节</span></div>
                <p class="simplify-target-count">目标约 <strong>{{ simplifyTarget?.stats?.triangleCount ? Math.max(1, Math.round(simplifyTarget.stats.triangleCount * simplifyForm.keepPercent / 100)).toLocaleString() : '—' }}</strong> 三角形</p>
                <label class="simplify-field" for="simplify-error">允许简化误差<select id="simplify-error" v-model.number="simplifyForm.errorPercent"><option :value="0.1">0.1% · 保守</option><option :value="1">1% · 均衡</option><option :value="5">5% · 更强减面</option><option :value="10">10% · 大幅减面</option></select></label>
                <p class="simplify-hint">较小误差保留更多形状，较大误差允许更强减面。</p>
                <label class="simplify-check"><input type="checkbox" v-model="simplifyForm.updatePositions" /><span>优化顶点位置<small>改善低面数形状；骨骼和形变网格保留原始位置</small></span></label>
                <details class="simplify-advanced"><summary>高级选项</summary>
                  <label class="simplify-check"><input type="checkbox" v-model="simplifyForm.lockBorder" /><span>锁定开放边界<small>保持模型拼接处，降低接缝风险</small></span></label>
                  <label class="simplify-check"><input type="checkbox" v-model="simplifyForm.permissive" /><span>允许跨属性接缝简化<small>提升减面幅度，可能改变 UV 或硬边表现</small></span></label>
                  <label class="simplify-check"><input type="checkbox" v-model="simplifyForm.quantize" /><span>量化法线与 UV<small>缩小文件，保留节点位置和变换</small></span></label>
                </details>
                <div class="simplify-divider"></div>
                <div class="simplify-section-label"><span>03 / 结果保存</span><small>新资产</small></div>
                <div class="simplify-output"><span>↳</span><strong>{{ simplifyTarget?.name }}-减面</strong></div>
                <div class="simplify-output-badges"><span>原贴图保留</span><span>Meshopt 压缩</span></div>
                <p class="simplify-hint">原资产保留。实际面数受误差、边界与属性保护约束。</p>
              </fieldset>
            </aside>
            <div class="simplify-preview-column">
              <SimplifyPreview :original-url="simplifyOriginalUrl" :result-url="simplifyResult?.url" :visible="showSimplifyDialog">
                <div class="simplify-stats">
                  <div><span>原始面数</span><strong>{{ (simplifyResult?.before ?? simplifyTarget?.stats?.triangleCount)?.toLocaleString() || '—' }}</strong></div>
                  <div><span>结果面数</span><strong>{{ simplifyResult?.after?.toLocaleString() || '—' }}</strong></div>
                  <div class="accent"><span>面数减少</span><strong>{{ simplifyResult ? simplifyResult.reduction + '%' : '—' }}</strong></div>
                  <div><span>结果大小</span><strong>{{ simplifyResult?.fileSize ? formatFileSize(simplifyResult.fileSize) : '—' }}</strong><small v-if="simplifyResult?.sizeReduction">{{ simplifyResult.sizeReduction }}</small></div>
                  <div><span>处理耗时</span><strong>{{ simplifyResult?.durationMs != null ? (simplifyResult.durationMs / 1000).toFixed(2) + ' s' : '—' }}</strong></div>
                </div>
              </SimplifyPreview>
              <div v-if="simplifyResult" class="simplify-result" role="status"><span>✓</span><div><strong>已创建 {{ simplifyResult.name }}</strong><p>{{ simplifyResult.positionUpdateSkipped ? '骨骼或形变网格已保留原始顶点位置。' : '可切换至减面结果，开启预览检查模型细节。' }}</p></div></div>
            </div>
          </div>
          <footer class="simplify-footer">
            <div class="simplify-progress"><p :class="{ error: simplifyError }" role="status"><i :class="{ busy: simplifySubmitting, done: simplifyResult }"></i>{{ simplifyError || (simplifySubmitting ? simplifyStatus : simplifyResult ? '处理完成，已保存为新资产' : '模型已就绪，设置参数后开始减面') }}</p><div class="simplify-stages"><span :class="{ done: simplifySubmitting || simplifyResult }">参数设置</span><span :class="{ active: simplifySubmitting, done: simplifyResult }">减面与压缩</span><span :class="{ done: simplifyResult }">保存新资产</span></div></div>
            <div class="simplify-footer-actions"><button type="button" class="simplify-secondary" @click="closeSimplifyDialog">{{ simplifySubmitting ? '转入后台' : '关闭' }}</button><button type="submit" class="simplify-primary" :disabled="simplifySubmitting">{{ simplifySubmitting ? '处理中…' : simplifyResult ? '再次减面' : '开始减面' }}<span>{{ simplifySubmitting ? '◌' : '→' }}</span></button></div>
          </footer>
        </form>
      </section>
    </div>

    <!-- 上传资产弹窗 -->
    <div v-if="showAssetUploadDialog" class="dialog-overlay" @click.self="closeAssetUploadDialog">
      <div class="dialog asset-upload-dialog">
        <h3>上传资产</h3>
        <div
          class="asset-upload-drop-zone"
          :class="{ dragging: assetDragOver, uploading }"
          @click="triggerFileInput"
          @dragover.prevent="assetDragOver = true"
          @dragleave.prevent="assetDragOver = false"
          @drop.prevent="handleAssetDrop"
        >
          <input
            ref="fileInput"
            type="file"
            accept=".gltf,.glb,.jpg,.jpeg,.png,.hdr,.zip"
            class="asset-upload-file-input"
            @change="handleFileSelect"
          />
          <div class="asset-upload-icon">📤</div>
          <div class="asset-upload-title">拖拽或点击上传资产文件</div>
          <div class="asset-upload-subtitle">支持 .gltf、.glb、.zip、.jpg、.png、.hdr</div>
          <div v-if="assetUploadFile" class="asset-upload-file-name" :title="assetUploadFile.name">
            {{ assetUploadFile.name }}
          </div>
        </div>
        <p v-if="uploading" class="asset-upload-status">{{ uploadStatus }}</p>
        <div class="dialog-actions">
          <button class="btn-cancel" @click="closeAssetUploadDialog" :disabled="uploading">取消</button>
        </div>
      </div>
    </div>
    <!-- 上传三维 CAD 弹窗 -->
    <div v-if="showCadUploadDialog" class="dialog-overlay" @click.self="closeCadUploadDialog">
      <div class="dialog cad-upload-dialog">
        <h3>上传三维CAD</h3>
        <div
          class="cad-drop-zone"
          :class="{ dragging: cadDragOver, uploading: cadUploading }"
          @click="triggerCadFileInput"
          @dragover.prevent="cadDragOver = true"
          @dragleave.prevent="cadDragOver = false"
          @drop.prevent="handleCadDrop"
        >
          <input
            ref="cadFileInput"
            type="file"
            accept=".step,.stp,.igs,.iges"
            class="cad-file-input"
            @change="handleCadFileSelect"
          />
          <div class="cad-drop-icon">📐</div>
          <div class="cad-drop-title">拖拽或点击上传 CAD 文件</div>
          <div class="cad-drop-subtitle">支持 .step、.stp、.igs、.iges</div>
          <div v-if="cadUploadFile" class="cad-file-name" :title="cadUploadFile.name">
            {{ cadUploadFile.name }}
          </div>
        </div>
        <p v-if="cadUploadStatus" class="cad-upload-status">{{ cadUploadStatus }}</p>
        <div class="dialog-actions">
          <button class="btn-cancel" @click="closeCadUploadDialog" :disabled="cadUploading">取消</button>
        </div>
      </div>
    </div>

    <!-- 上云弹窗 -->
    <div v-if="showAssetDialog" class="dialog-overlay" @click.self="closeAssetDialog">
      <div class="dialog cloud-dialog">
        <h3>上云确认</h3>
        <div class="cloud-dialog-body">
          <div class="cloud-file-name" :title="selectedAsset?.originalName">
            {{ selectedAsset?.originalName }}
          </div>
          <div
            class="slide-confirm"
            :class="{ confirmed: cloudSlideConfirmed }"
            :style="{ '--slide-progress': `${cloudSlideValue}%` }"
          >
            <div class="slide-fill"></div>
            <div class="slide-shine"></div>
            <div class="slide-thumb" :style="{ left: `calc(4px + ${cloudSlideValue}% - ${cloudSlideValue * 0.52}px)` }">
              <span>{{ cloudSlideConfirmed ? '✓' : '›' }}</span>
            </div>
            <span class="slide-label">
              {{ cloudSlideConfirmed ? '已确认' : '向右滑动确认上云' }}
            </span>
            <input
              class="slide-range"
              type="range"
              min="0"
              max="100"
              v-model.number="cloudSlideValue"
              :disabled="cloudSlideConfirmed"
              aria-label="向右滑动确认上云"
              @input="handleCloudSlideInput"
              @change="handleCloudSlideRelease"
            />
          </div>
        </div>
      </div>
    </div>
    <!-- 外部注册资产 URL 修改弹窗 -->
    <div v-if="showUrlEditDialog" class="dialog-overlay" @click.self="closeUrlEditDialog">
      <div class="dialog url-edit-dialog">
        <h3>修改{{ urlEditTypeLabel }}绑定 URL</h3>
        <p class="url-edit-warning">修改后资产库将使用新地址，请输入密码确认。</p>
        <div class="delete-file-name" :title="urlEditTargetAsset?.originalName">
          {{ urlEditTargetAsset?.originalName }}
        </div>
        <div class="form-group">
          <label>{{ urlEditInputLabel }}</label>
          <input
            type="text"
            v-model="urlEditValue"
            :placeholder="urlEditPlaceholder"
            autocomplete="off"
            @input="urlEditError = ''"
          />
        </div>
        <div class="form-group">
          <label>验证密码</label>
          <input
            type="password"
            v-model="urlEditPassword"
            placeholder="请输入验证密码"
            autocomplete="off"
            @input="urlEditError = ''"
            @keyup.enter="confirmRegisteredUrlUpdate"
          />
          <p v-if="urlEditError" class="delete-error">{{ urlEditError }}</p>
        </div>
        <div class="dialog-actions">
          <button class="btn-cancel" @click="closeUrlEditDialog" :disabled="urlEditSubmitting">取消</button>
          <button class="btn-primary" @click="confirmRegisteredUrlUpdate" :disabled="urlEditSubmitting || !urlEditValue.trim()">
            {{ urlEditSubmitting ? '保存中...' : '确认修改' }}
          </button>
        </div>
      </div>
    </div>
    <!-- 删除确认弹窗 -->
    <div v-if="showDeleteDialog" class="dialog-overlay" @click.self="closeDeleteDialog">
      <div class="dialog delete-dialog">
        <h3>删除确认</h3>
        <p class="delete-warning">删除后本地文件和云端文件都会被清理，请输入密码确认。</p>
        <div class="delete-file-name" :title="deleteTargetAsset?.originalName">
          {{ deleteTargetAsset?.originalName }}
        </div>
        <div class="form-group">
          <label>验证密码</label>
          <input
            type="password"
            v-model="deletePassword"
            placeholder="请输入删除密码"
            autocomplete="off"
            @keyup.enter="confirmDeleteAsset"
          />
          <p v-if="deletePasswordError" class="delete-error">{{ deletePasswordError }}</p>
        </div>
        <div class="dialog-actions">
          <button class="btn-cancel" @click="closeDeleteDialog" :disabled="deleteSubmitting">取消</button>
          <button class="btn-primary danger" @click="confirmDeleteAsset" :disabled="deleteSubmitting">
            {{ deleteSubmitting ? '删除中...' : '确认删除' }}
          </button>
        </div>
      </div>
    </div>
    <!-- 3D Tiles 注册对话框 -->
    <div v-if="showTilesetDialog" class="dialog-overlay" @click.self="showTilesetDialog = false">
      <div class="dialog">
        <h3>🌐 注册 3D Tiles</h3>

        <div class="form-group">
          <label>资产名称</label>
          <input
            type="text"
            v-model="tilesetForm.name"
            placeholder="例如：深圳建筑模型"
          />
        </div>

        <div class="form-group">
          <label>tileset.json URL</label>
          <input
            type="text"
            v-model="tilesetForm.tilesetUrl"
            placeholder="https://example.com/3dtiles/tileset.json"
          />
        </div>

        <div class="dialog-actions">
          <button class="btn-cancel" @click="showTilesetDialog = false">取消</button>
          <button class="btn-primary" @click="handleRegisterTileset" :disabled="!canRegisterTileset">
            确认注册
          </button>
        </div>
      </div>
    </div>

    <!-- 高斯泼溅添加对话框 -->
    <div v-if="showGaussianSplatDialog" class="dialog-overlay" @click.self="!gaussianSplatBusy && (showGaussianSplatDialog = false)">
      <div class="dialog gaussian-dialog" role="dialog" aria-modal="true" aria-labelledby="gaussian-dialog-title">
        <h3 id="gaussian-dialog-title">添加高斯泼溅</h3>
        <fieldset :disabled="gaussianSplatBusy" class="gaussian-form">
          <div class="gaussian-modes" role="group" aria-label="添加方式">
            <button type="button" :class="{ active: gaussianSplatMode === 'upload' }" :aria-pressed="gaussianSplatMode === 'upload'" @click="gaussianSplatMode = 'upload'">上传文件</button>
            <button type="button" :class="{ active: gaussianSplatMode === 'external' }" :aria-pressed="gaussianSplatMode === 'external'" @click="gaussianSplatMode = 'external'">注册地址</button>
          </div>
          <div class="form-group">
            <label for="gaussian-name">资产名称</label>
            <input id="gaussian-name" type="text" v-model="gaussianSplatForm.name" placeholder="例如：展厅高斯泼溅" />
          </div>
          <div v-show="gaussianSplatMode === 'upload'">
            <input ref="gaussianFileInput" type="file" accept=".splat,.ply,.spz,.ksplat,.sog,.zip,.rad" class="asset-upload-file-input" @change="handleGaussianSplatFile" />
            <div
              class="asset-upload-drop-zone gaussian-drop-zone"
              :class="{ dragging: gaussianDragOver, uploading: gaussianSplatBusy }"
              role="button"
              :tabindex="gaussianSplatBusy ? -1 : 0"
              :aria-disabled="gaussianSplatBusy"
              aria-label="选择或拖拽高斯泼溅文件"
              @click="triggerGaussianFileInput"
              @keydown.enter.prevent="triggerGaussianFileInput"
              @keydown.space.prevent="triggerGaussianFileInput"
              @dragover.prevent="!gaussianSplatBusy && (gaussianDragOver = true)"
              @dragleave.prevent="gaussianDragOver = false"
              @drop.prevent="handleGaussianSplatDrop"
            >
              <div class="asset-upload-icon">📤</div>
              <div class="asset-upload-title">{{ gaussianSplatFile ? '点击或拖拽替换文件' : '拖拽或点击上传高斯泼溅文件' }}</div>
              <div class="asset-upload-subtitle">支持 .splat、.ply、.spz、.ksplat、.sog、.zip、.rad</div>
              <div class="asset-upload-subtitle">单个文件最大 {{ MAX_SPLAT_SIZE_MB }} MB；ZIP 仅支持 SOG 格式包</div>
              <div v-if="gaussianSplatFile" class="asset-upload-file-name" :title="gaussianSplatFile.name">{{ gaussianSplatFile.name }}</div>
            </div>
          </div>
          <div v-show="gaussianSplatMode === 'external'" class="form-group">
            <label for="gaussian-url">高斯泼溅 URL</label>
            <input id="gaussian-url" type="url" v-model="gaussianSplatForm.gaussianSplatUrl" placeholder="https://example.com/splats/scene.splat" />
            <p class="gaussian-hint">支持 HTTP / HTTPS 资源地址</p>
          </div>
        </fieldset>
        <p v-if="gaussianSplatBusy" class="asset-upload-status" role="status">{{ gaussianSplatMode === 'upload' ? `正在上传 ${gaussianSplatProgress}%（完成后保存资产）` : '正在注册…' }}</p>
        <div class="dialog-actions">
          <button class="btn-cancel" @click="showGaussianSplatDialog = false" :disabled="gaussianSplatBusy">取消</button>
          <button class="btn-primary" @click="handleRegisterGaussianSplat" :disabled="!canRegisterGaussianSplat">
            {{ gaussianSplatBusy ? '提交中…' : gaussianSplatMode === 'upload' ? '确认上传' : '确认注册' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>


<script setup>
import { ref, reactive, computed, onMounted, onUnmounted } from 'vue';
import { uploadAsset, uploadCadAsset, getAssets, deleteAsset, downloadAsset, waitForProcessing, reprocessAsset, uploadThumbnail, getAssetsWithoutThumbnail, registerTileset, registerGaussianSplat, uploadGaussianSplat, updateRegisteredAssetUrl, uploadAssetToCloud, simplifyAsset } from '../services/assetService';
import { ASSET_BASE_URL } from '../config';
import { ThumbnailGenerator } from '../utils/ThumbnailGenerator';
import { message } from '../utils/message';
import SimplifyPreview from '../components/SimplifyPreview.vue';

const MAX_SPLAT_SIZE_MB = 100;
const assets = ref([]);
const showSimplifyDialog = ref(false);
const simplifyTarget = ref(null);
const defaultSimplifyForm = { keepPercent: 50, errorPercent: 1, lockBorder: false,
  updatePositions: true, permissive: false, quantize: false };
const simplifyForm = reactive({ ...defaultSimplifyForm });
const simplifyOriginalUrl = computed(() => {
  const asset = simplifyTarget.value;
  const url = asset?.cloudUrls?.compressed || asset?.processedFiles?.compressed || asset?.cloudUrls?.file || asset?.url;
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : ASSET_BASE_URL + '/' + url.replace(/\\/g, '/').replace(/^\/+/, '');
});
const simplifySubmitting = ref(false);
const simplifyStatus = ref('');
const simplifyError = ref('');
const simplifyResult = ref(null);
let viewUnmounted = false;

const openSimplifyDialog = asset => {
  if (simplifySubmitting.value || asset.processingStatus !== 'ready') return;
  simplifyTarget.value = asset;
  Object.assign(simplifyForm, defaultSimplifyForm);
  simplifyError.value = '';
  simplifyResult.value = null;
  showSimplifyDialog.value = true;
};

const closeSimplifyDialog = () => { showSimplifyDialog.value = false; };

const confirmSimplify = async () => {
  if (simplifySubmitting.value || !simplifyTarget.value) return;
  const { keepPercent, errorPercent, lockBorder } = simplifyForm;
  if (!Number.isFinite(keepPercent) || keepPercent < 1 || keepPercent > 99 ||
      !Number.isFinite(errorPercent) || errorPercent < 0 || errorPercent > 100) {
    simplifyError.value = '请检查保留比例和误差的取值范围';
    return;
  }
  simplifySubmitting.value = true;
  simplifyError.value = '';
  simplifyStatus.value = '正在提交减面任务…';
  let derived;
  try {
    derived = await simplifyAsset(simplifyTarget.value._id, {
      ratio: keepPercent / 100, error: errorPercent / 100, lockBorder,
      updatePositions: simplifyForm.updatePositions, permissive: simplifyForm.permissive,
      quantize: simplifyForm.quantize
    });
    if (viewUnmounted) return;
    simplifyStatus.value = '后台正在减面与压缩，可关闭弹窗';
    await loadAssets(1);
    const status = await waitForProcessing(derived._id, 1500, 15 * 60 * 1000);
    if (viewUnmounted) return;
    const before = status.derivation?.originalTriangles ?? simplifyTarget.value.stats?.triangleCount ?? 0;
    const after = status.derivation?.simplifiedTriangles ?? status.stats?.triangleCount ?? 0;
    simplifyResult.value = { name: derived.name, before, after,
      reduction: before > 0 ? ((1 - after / before) * 100).toFixed(1) : '—',
      fileSize: status.derivation?.resultFileSize, durationMs: status.derivation?.durationMs,
      positionUpdateSkipped: status.derivation?.positionUpdateSkipped,
      url: status.processedFiles?.compressed ? ASSET_BASE_URL + '/' + status.processedFiles.compressed.replace(/\\/g, '/').replace(/^\/+/, '') : '',
      sizeReduction: status.derivation?.sourceFileSize && status.derivation?.resultFileSize
        ? (status.derivation.resultFileSize < status.derivation.sourceFileSize ? '体积减少 ' : '体积增加 ') + Math.abs((1 - status.derivation.resultFileSize / status.derivation.sourceFileSize) * 100).toFixed(1) + '%' : '' };
    message.success(`已创建资产「${derived.name}」`);
    await loadAssets(1);
    if (status.processedFiles?.compressed && !viewUnmounted) {
      await generateAndUploadThumbnail(derived._id, status.processedFiles.compressed);
      if (!viewUnmounted) await loadAssets(1);
    }
  } catch (error) {
    if (viewUnmounted) return;
    simplifyError.value = derived && error.message === '处理超时'
      ? '等待超时，任务仍可能在后台运行，请查看资产卡片的处理状态。'
      : error.message;
    message.error(simplifyError.value);
    await loadAssets();
  } finally {
    simplifySubmitting.value = false;
  }
};
const currentFilter = ref(null);
const uploading = ref(false);
const fileInput = ref(null);
const uploadStatus = ref('正在上传...');
const showAssetUploadDialog = ref(false);
const assetUploadFile = ref(null);
const assetDragOver = ref(false);
const showAssetDialog = ref(false);
const selectedAsset = ref(null);
const cloudSlideValue = ref(0);
const cloudSlideConfirmed = ref(false);
const ASSET_CONFIRM_PASSWORD = '123456';
const showDeleteDialog = ref(false);
const deleteTargetAsset = ref(null);
const deletePassword = ref('');
const deletePasswordError = ref('');
const deleteSubmitting = ref(false);
const showUrlEditDialog = ref(false);
const urlEditTargetAsset = ref(null);
const urlEditValue = ref('');
const urlEditPassword = ref('');
const urlEditError = ref('');
const urlEditSubmitting = ref(false);
const showCadUploadDialog = ref(false);
const cadFileInput = ref(null);
const cadUploadFile = ref(null);
const cadUploading = ref(false);
const cadDragOver = ref(false);
const cadUploadStatus = ref('');

// 3D Tiles 注册状态
const showTilesetDialog = ref(false);
const tilesetForm = reactive({
  name: '',
  tilesetUrl: ''
});

// 高斯泼溅注册状态
const showGaussianSplatDialog = ref(false);
const gaussianSplatMode = ref('upload');
const gaussianSplatFile = ref(null);
const gaussianSplatBusy = ref(false);
const gaussianSplatProgress = ref(0);
const gaussianFileInput = ref(null);
const gaussianDragOver = ref(false);
const triggerGaussianFileInput = () => {
  if (!gaussianSplatBusy.value) gaussianFileInput.value?.click();
};
const selectGaussianSplatFile = (file) => {
  if (!file || gaussianSplatBusy.value) return;
  const extension = file.name.split('.').pop().toLowerCase();
  if (!['splat', 'ply', 'spz', 'ksplat', 'sog', 'zip', 'rad'].includes(extension) || !file.size || file.size > MAX_SPLAT_SIZE_MB * 1024 * 1024 || (extension === 'splat' && file.size % 32 !== 0)) {
    message.error(`请选择支持的高斯泼溅文件，最大 ${MAX_SPLAT_SIZE_MB} MB`);
    return;
  }
  gaussianSplatFile.value = file;
  if (!gaussianSplatForm.name.trim()) gaussianSplatForm.name = file.name.replace(/\.[^.]+$/, '');
};
const handleGaussianSplatFile = (event) => {
  selectGaussianSplatFile(event.target.files?.[0]);
  event.target.value = '';
};
const handleGaussianSplatDrop = (event) => {
  gaussianDragOver.value = false;
  if (gaussianSplatBusy.value) return;
  if (event.dataTransfer.files.length > 1) {
    message.error('每次请选择一个高斯泼溅文件');
    return;
  }
  selectGaussianSplatFile(event.dataTransfer.files?.[0]);
};
const gaussianSplatForm = reactive({
  name: '',
  gaussianSplatUrl: ''
});

// 分页状态
const pagination = ref({
  page: 1,
  pageSize: 10,
  total: 0,
  totalPages: 0
});

// ⚡ 性能优化：缩略图生成器单例，避免重复创建导致的资源泄漏
let thumbnailGenerator = null;

// 计算可见的页码
const visiblePages = computed(() => {
  const { page, totalPages } = pagination.value;
  const pages = [];
  const maxVisible = 5;

  let start = Math.max(1, page - Math.floor(maxVisible / 2));
  let end = Math.min(totalPages, start + maxVisible - 1);

  if (end - start + 1 < maxVisible) {
    start = Math.max(1, end - maxVisible + 1);
  }

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  return pages;
});

const filteredAssets = computed(() => {
  if (currentFilter.value === null) {
    return assets.value;
  }
  return assets.value.filter(asset => asset.type === currentFilter.value);
});

const isRegisteredUrlAsset = (asset) => ['tileset', 'gaussian-splat'].includes(asset?.type) && asset?.sourceType !== 'upload';
const urlEditTypeLabel = computed(() => urlEditTargetAsset.value?.type === 'tileset' ? ' 3D Tiles ' : '高斯泼溅');
const urlEditInputLabel = computed(() => urlEditTargetAsset.value?.type === 'tileset' ? 'tileset.json URL' : '高斯泼溅 URL');
const urlEditPlaceholder = computed(() => urlEditTargetAsset.value?.type === 'tileset'
  ? 'https://example.com/3dtiles/tileset.json'
  : 'https://example.com/splats/scene.splat');

const getRegisteredAssetUrl = (asset) => asset?.type === 'tileset'
  ? asset.tilesetUrl || ''
  : asset?.gaussianSplatUrl || '';

const handleEditRegisteredUrl = (asset) => {
  if (!isRegisteredUrlAsset(asset)) return;
  urlEditTargetAsset.value = asset;
  urlEditValue.value = getRegisteredAssetUrl(asset);
  urlEditPassword.value = '';
  urlEditError.value = '';
  showUrlEditDialog.value = true;
};

const closeUrlEditDialog = () => {
  if (urlEditSubmitting.value) return;
  showUrlEditDialog.value = false;
  urlEditTargetAsset.value = null;
  urlEditValue.value = '';
  urlEditPassword.value = '';
  urlEditError.value = '';
};

const confirmRegisteredUrlUpdate = async () => {
  const asset = urlEditTargetAsset.value;
  const nextUrl = urlEditValue.value.trim();
  if (!asset?._id || !nextUrl || urlEditSubmitting.value) return;

  if (urlEditPassword.value !== ASSET_CONFIRM_PASSWORD) {
    urlEditError.value = '密码错误，请重新输入';
    return;
  }

  urlEditSubmitting.value = true;
  try {
    const result = await updateRegisteredAssetUrl(asset._id, nextUrl);
    assets.value = assets.value.map(item => item._id === result.asset._id ? result.asset : item);
    message.success('绑定 URL 修改成功');
    showUrlEditDialog.value = false;
    urlEditTargetAsset.value = null;
    urlEditValue.value = '';
    urlEditPassword.value = '';
    urlEditError.value = '';
  } catch (error) {
    urlEditError.value = error.message || '修改绑定 URL 失败';
  } finally {
    urlEditSubmitting.value = false;
  }
};

const closeCadUploadDialog = () => {
  if (cadUploading.value) return;
  showCadUploadDialog.value = false;
  cadUploadFile.value = null;
  cadDragOver.value = false;
  cadUploadStatus.value = '';
  if (cadFileInput.value) {
    cadFileInput.value.value = '';
  }
};

const triggerCadFileInput = () => {
  if (cadUploading.value) return;
  cadFileInput.value?.click();
};

const isCadFile = (file) => {
  const ext = file?.name?.split('.').pop()?.toLowerCase();
  return ['step', 'stp', 'igs', 'iges'].includes(ext);
};

const uploadSelectedCadFile = async (file) => {
  if (!file || cadUploading.value) return;

  if (!isCadFile(file)) {
    message.error('仅支持 STEP、STP、IGS、IGES 格式');
    return;
  }

  cadUploadFile.value = file;
  cadUploading.value = true;
  cadUploadStatus.value = '正在上传 CAD 文件...';

  try {
    const result = await uploadCadAsset(file);

    if (!result.success) {
      message.error('CAD 上传失败: ' + result.message);
      return;
    }

    cadUploadStatus.value = '上传成功，后端正在转换...';
    message.success('CAD 上传成功，后端正在转换...');
    await loadAssets(1);

    waitForProcessing(result.asset._id)
      .then(async (statusResult) => {
        message.success(`资产 "${result.asset.name}" 处理完成`);

        if (!result.asset.thumbnail && statusResult.processedFiles?.compressed) {
          await generateAndUploadThumbnail(result.asset._id, statusResult.processedFiles.compressed);
        }

        loadAssets();
      })
      .catch(err => {
        message.error(`CAD 资产处理失败: ${err.message}`);
        loadAssets();
      });

    showCadUploadDialog.value = false;
  } catch (error) {
    message.error('CAD 上传失败: ' + error.message);
  } finally {
    cadUploading.value = false;
    cadUploadStatus.value = '';
    if (cadFileInput.value) {
      cadFileInput.value.value = '';
    }
  }
};

const handleCadFileSelect = (event) => {
  const file = event.target.files?.[0];
  uploadSelectedCadFile(file);
};

const handleCadDrop = (event) => {
  cadDragOver.value = false;
  const file = event.dataTransfer.files?.[0];
  uploadSelectedCadFile(file);
};

// 3D Tiles 注册表单验证
const canRegisterTileset = computed(() => {
  return tilesetForm.name.trim() && tilesetForm.tilesetUrl.trim();
});

// 高斯泼溅注册表单验证
const canRegisterGaussianSplat = computed(() => {
  if (gaussianSplatBusy.value || !gaussianSplatForm.name.trim()) return false;
  if (gaussianSplatMode.value === 'upload') return Boolean(gaussianSplatFile.value);
  try { return ['http:', 'https:'].includes(new URL(gaussianSplatForm.gaussianSplatUrl.trim()).protocol); }
  catch { return false; }
});

// 处理 3D Tiles 注册
const handleRegisterTileset = async () => {
  if (!canRegisterTileset.value) return;

  try {
    const result = await registerTileset({
      name: tilesetForm.name.trim(),
      tilesetUrl: tilesetForm.tilesetUrl.trim()
    });

    if (result.success) {
      message.success('3D Tiles 注册成功！');
      showTilesetDialog.value = false;
      // 重置表单
      tilesetForm.name = '';
      tilesetForm.tilesetUrl = '';
      // 刷新列表
      await loadAssets();
    } else {
      message.error('注册失败: ' + result.message);
    }
  } catch (error) {
    message.error('注册失败: ' + error.message);
  }
};

// 处理高斯泼溅注册
const handleRegisterGaussianSplat = async () => {
  if (!canRegisterGaussianSplat.value) return;
  gaussianSplatBusy.value = true;
  gaussianSplatProgress.value = 0;
  try {
    const result = gaussianSplatMode.value === 'upload'
      ? await uploadGaussianSplat(gaussianSplatFile.value, gaussianSplatForm.name.trim(), progress => { gaussianSplatProgress.value = progress; })
      : await registerGaussianSplat({ name: gaussianSplatForm.name.trim(), gaussianSplatUrl: gaussianSplatForm.gaussianSplatUrl.trim() });
    if (!result.success) throw new Error(result.message || '提交失败');
    message.success(gaussianSplatMode.value === 'upload' ? '高斯泼溅上传成功！' : '高斯泼溅注册成功！');
    showGaussianSplatDialog.value = false;
    gaussianSplatForm.name = '';
    gaussianSplatForm.gaussianSplatUrl = '';
    gaussianSplatFile.value = null;
    await loadAssets();
  } catch (error) {
    message.error('添加失败: ' + error.message);
  } finally {
    gaussianSplatBusy.value = false;
  }
};


const resetCloudSlide = () => {
  cloudSlideValue.value = 0;
  cloudSlideConfirmed.value = false;
};

const openAssetDialog = (asset) => {
  selectedAsset.value = asset;
  resetCloudSlide();
  showAssetDialog.value = true;
};

const closeAssetDialog = () => {
  showAssetDialog.value = false;
  selectedAsset.value = null;
  resetCloudSlide();
};
const closeAssetUploadDialog = () => {
  if (uploading.value) return;
  showAssetUploadDialog.value = false;
  assetUploadFile.value = null;
  assetDragOver.value = false;
  if (fileInput.value) {
    fileInput.value.value = '';
  }
};

const triggerFileInput = () => {
  if (uploading.value) return;
  fileInput.value?.click();
};

const isAssetUploadFile = (file) => {
  const ext = file?.name?.split('.').pop()?.toLowerCase();
  return ['gltf', 'glb', 'jpg', 'jpeg', 'png', 'hdr', 'zip'].includes(ext);
};

const uploadSelectedAssetFile = async (file) => {
  if (!file || uploading.value) return;

  if (!isAssetUploadFile(file)) {
    message.error('仅支持 GLTF、GLB、ZIP、JPG、PNG、HDR 格式');
    return;
  }

  assetUploadFile.value = file;
  uploading.value = true;
  uploadStatus.value = '正在处理...';

  try {
    let thumbnail = null;
    const ext = file.name.split('.').pop().toLowerCase();

    // 如果是模型文件，尝试生成缩略图
    if (['gltf', 'glb'].includes(ext)) {
      uploadStatus.value = '正在生成缩略图...';
      try {
        // ⚡ 使用单例实例，避免重复创建 WebGL 上下文
        if (!thumbnailGenerator) {
          thumbnailGenerator = new ThumbnailGenerator();
        }
        thumbnail = await thumbnailGenerator.generate(file);
      } catch (err) {
        console.warn('生成缩略图失败，将继续上传:', err);
      }
    }

    uploadStatus.value = '正在上传...';
    const result = await uploadAsset(file, thumbnail);

    if (result.success) {
      showAssetUploadDialog.value = false;
      assetUploadFile.value = null;
      assetDragOver.value = false;

      // 如果是模型，开始轮询处理状态
      if (result.asset.type === 'model') {
        uploadStatus.value = '正在服务器端处理...';
        // 不阻塞 UI，后台轮询
        waitForProcessing(result.asset._id)
          .then(async (statusResult) => {
            message.success(`资产 "${result.asset.name}" 处理完成`);

            // 处理完成后，检查是否需要生成缩略图
            if (!result.asset.thumbnail && statusResult.processedFiles?.compressed) {
              await generateAndUploadThumbnail(result.asset._id, statusResult.processedFiles.compressed);
            }

            loadAssets(); // 刷新列表显示最新状态
          })
          .catch(err => {
            console.error('处理失败:', err);
            message.error(`资产 "${result.asset.name}" 处理失败: ${err.message}`);
            loadAssets(); // 刷新列表显示失败状态
          });

        message.success('上传成功，正在后台处理...');
      } else {
        message.success('上传成功！');
      }
      await loadAssets();
    } else {
      message.error('上传失败: ' + result.message);
    }
  } catch (error) {
    message.error('上传失败: ' + error.message);
  } finally {
    uploading.value = false;
    if (fileInput.value) {
      fileInput.value.value = '';
    }
  }
};

const handleFileSelect = (event) => {
  const file = event.target.files?.[0];
  uploadSelectedAssetFile(file);
};

const handleAssetDrop = (event) => {
  assetDragOver.value = false;
  const file = event.dataTransfer.files?.[0];
  uploadSelectedAssetFile(file);
};
const setFilter = (type) => {
  currentFilter.value = type;
  loadAssets(1); // 切换筛选时回到第一页
};

const loadAssets = async (page = pagination.value.page) => {
  try {
    const result = await getAssets(currentFilter.value, page, pagination.value.pageSize);
    assets.value = result.assets || [];
    if (result.pagination) {
      pagination.value = result.pagination;
    }
  } catch (error) {
    console.error('加载资产失败:', error);
  }
};

const goToPage = (page) => {
  if (page < 1 || page > pagination.value.totalPages) return;
  loadAssets(page);
};

const onPageSizeChange = () => {
  loadAssets(1);
};

const handleDownload = (asset) => {
  downloadAsset(asset._id, asset.originalName);
};

const handleDelete = (asset) => {
  deleteTargetAsset.value = asset;
  deletePassword.value = '';
  deletePasswordError.value = '';
  showDeleteDialog.value = true;
};

const closeDeleteDialog = () => {
  if (deleteSubmitting.value) return;
  showDeleteDialog.value = false;
  deleteTargetAsset.value = null;
  deletePassword.value = '';
  deletePasswordError.value = '';
};

const confirmDeleteAsset = async () => {
  if (!deleteTargetAsset.value?._id || deleteSubmitting.value) return;

  if (deletePassword.value !== ASSET_CONFIRM_PASSWORD) {
    deletePasswordError.value = '密码错误，请重新输入';
    return;
  }

  deleteSubmitting.value = true;
  try {
    await deleteAsset(deleteTargetAsset.value._id);
    message.success('删除成功');
    showDeleteDialog.value = false;
    deleteTargetAsset.value = null;
    deletePassword.value = '';
    deletePasswordError.value = '';
    await loadAssets();
  } catch (error) {
    message.error('删除失败: ' + error.message);
  } finally {
    deleteSubmitting.value = false;
  }
};
const handleCloudUpload = (asset) => {
  openAssetDialog(asset);
};


const handleCloudSlideInput = () => {
  if (cloudSlideValue.value >= 96 && !cloudSlideConfirmed.value) {
    const asset = selectedAsset.value;
    cloudSlideValue.value = 100;
    cloudSlideConfirmed.value = true;

    if (!asset?._id) {
      message.error('资产信息异常，无法上云');
      return;
    }

    message.success(`资产 "${asset.originalName || ''}" 已确认，正在后台上云...`);
    window.setTimeout(() => {
      closeAssetDialog();
    }, 500);

    uploadAssetToCloud(asset._id)
      .then((result) => {
        if (result.asset) {
          assets.value = assets.value.map(item => item._id === result.asset._id ? result.asset : item);
        } else {
          loadAssets();
        }
        message.success(`资产 "${asset.originalName || ''}" 上云完成`);
      })
      .catch((error) => {
        message.error(`资产上云失败: ${error.message}`);
      });
  }
};

const handleCloudSlideRelease = () => {
  if (!cloudSlideConfirmed.value) {
    cloudSlideValue.value = 0;
  }
};
const isCloudUploaded = (asset) => {
  return Boolean(
    asset?.cloudOriginalUrl ||
    asset?.cloudThumbnailUrl ||
    asset?.cloudUrls?.file ||
    asset?.cloudUrls?.original ||
    asset?.cloudUrls?.thumbnail ||
    asset?.cloudUrls?.compressed
  );
};
const canUploadCloud = (asset) => {
  if (!asset?.filePath) return false;

  const format = asset.format?.toLowerCase();
  const uploadableFormats = ['gltf', 'glb', 'zip', 'hdr', 'jpg', 'jpeg', 'png'];
  const uploadableTypes = ['model', 'texture', 'hdri', 'gaussian-splat'];

  return uploadableFormats.includes(format) || uploadableTypes.includes(asset.type);
};
const getAssetIcon = (type) => {
  const icons = {
    model: '\ud83c\udfa8',
    texture: '\ud83d\uddbc\ufe0f',
    hdri: '\ud83c\udf05',
    effect: '\u2728',
    tileset: '\ud83c\udf10',
    'gaussian-splat': '\u2728'
  };
  return icons[type] || '\ud83d\udce6';
};

const toAssetPreviewUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;

  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  return `${ASSET_BASE_URL}${normalizedPath}`;
};

const isImageAsset = (asset) => {
  const format = asset?.format?.toLowerCase();
  return asset?.type === 'texture' || ['jpg', 'jpeg', 'png'].includes(format);
};

const getCloudPreviewUrl = (asset) => {
  return toAssetPreviewUrl(
    asset?.cloudUrls?.thumbnail ||
    asset?.cloudThumbnailUrl ||
    asset?.cloudUrls?.file ||
    asset?.cloudUrls?.original ||
    asset?.cloudOriginalUrl
  );
};

const getThumbnailUrl = (asset) => {
  return toAssetPreviewUrl(asset?.cloudUrls?.thumbnail || asset?.cloudThumbnailUrl || asset?.thumbnail);
};

const getPreviewUrl = (asset) => {
  if (isImageAsset(asset)) {
    return getCloudPreviewUrl(asset) || toAssetPreviewUrl(asset?.thumbnail || asset?.url);
  }

  return getThumbnailUrl(asset);
};

const formatFileSize = (bytes) => {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
};

const getStatusLabel = (status) => {
  const labels = {
    pending: '等待中',
    processing: '处理中',
    ready: '已就绪',
    failed: '失败',
    skipped: '已跳过'
  };
  return labels[status] || status;
};

const handleReprocess = async (asset) => {
  try {
    await reprocessAsset(asset._id);
    message.success('已提交重新处理请求');
    await loadAssets();

    // 开始轮询
    waitForProcessing(asset._id)
      .then(() => {
        message.success(`资产 "${asset.name}" 处理完成`);
        loadAssets();
      })
      .catch(err => {
        message.error(`处理失败: ${err.message}`);
        loadAssets();
      });
  } catch (error) {
    message.error('请求失败: ' + error.message);
  }
};

/**
 * 为指定资产生成并上传缩略图
 * @param {string} assetId - 资产 ID
 * @param {string} modelPath - 最终压缩模型路径
 */
const generateAndUploadThumbnail = async (assetId, modelPath) => {
  try {
    // 初始化缩略图生成器
    if (!thumbnailGenerator) {
      thumbnailGenerator = new ThumbnailGenerator();
    }

    // 规范化路径：替换反斜杠为正斜杠，确保以 / 开头
    let normalizedPath = modelPath.replace(/\\/g, '/');
    if (!normalizedPath.startsWith('/')) {
      normalizedPath = '/' + normalizedPath;
    }

    // 构建完整 URL
    const modelUrl = `${ASSET_BASE_URL}${normalizedPath}`;
    console.log('[缩略图] 加载模型 URL:', modelUrl);

    // 从 URL 生成缩略图
    const thumbnailBlob = await thumbnailGenerator.generateFromUrl(modelUrl);

    // 上传缩略图
    const result = await uploadThumbnail(assetId, thumbnailBlob);

    if (result.success) {
      console.log(`[缩略图] 资产 ${assetId} 缩略图生成成功`);
    } else {
      console.warn(`[缩略图] 资产 ${assetId} 缩略图上传失败:`, result.message);
    }
  } catch (error) {
    console.warn(`[缩略图] 资产 ${assetId} 缩略图生成失败:`, error);
  }
};

/**
 * 检查并补全缺失的缩略图 (静默执行，一次处理 1 个)
 */
const checkMissingThumbnails = async () => {
  try {
    const assetsWithoutThumbnail = await getAssetsWithoutThumbnail();

    if (assetsWithoutThumbnail.length === 0) {
      return;
    }

    console.log(`[缩略图] 发现 ${assetsWithoutThumbnail.length} 个资产缺少缩略图，开始静默生成...`);

    // 逐个处理，避免并发过多
    for (const asset of assetsWithoutThumbnail) {
      await generateAndUploadThumbnail(asset._id, asset.processedFiles.compressed);
      // 每完成一个就刷新列表
      await loadAssets();
    }
  } catch (error) {
    console.warn('[缩略图] 检查缺失缩略图失败:', error);
  }
};

onMounted(() => {
  loadAssets(1);
  // 页面加载后静默检查并生成缺失的缩略图
  checkMissingThumbnails();
});

// 🧹 组件卸载时清理资源，防止内存泄漏
onUnmounted(() => {
  viewUnmounted = true;
  if (thumbnailGenerator) {
    thumbnailGenerator.dispose();
    thumbnailGenerator = null;
  }
});
</script>

<style scoped>
.assets-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #1a1a1a;
  color: white;
}

.header {
  height: 60px;
  background: #222;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 30px;
  border-bottom: 1px solid #333;
}

.header h1 {
  font-size: 24px;
  margin: 0;
  flex: 1;
}

.upload-btn {
  padding: 10px 20px;
  background: #0066cc;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: background 0.2s;
}

.upload-btn:hover {
  background: #0052a3;
}

.cad-upload-btn {
  padding: 10px 20px;
  background: #5b5f6b;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: background 0.2s, transform 0.2s;
}

.cad-upload-btn:hover {
  background: #6d7280;
  transform: translateY(-1px);
}

.filter-bar {
  display: flex;
  gap: 10px;
  padding: 20px 30px;
  background: #1a1a1a;
  border-bottom: 1px solid #333;
}

.filter-btn {
  padding: 8px 16px;
  background: #2a2a2a;
  color: #aaa;
  border: 1px solid #444;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}

.filter-btn:hover {
  background: #333;
  color: white;
}

.filter-btn.active {
  background: #0066cc;
  color: white;
  border-color: #0066cc;
}

.assets-grid {
  flex: 1;
  padding: 30px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 20px;
  overflow-y: auto;
  align-content: start;
}

.asset-card {
  background: #2a2a2a;
  border-radius: 8px;
  overflow: hidden;
  transition: transform 0.2s, box-shadow 0.2s;
  cursor: pointer;
}

.asset-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
}

.asset-preview {
  height: 150px;
  background: #1a1a1a;
  display: flex;
  align-items: center;
  justify-content: center;
}

.asset-icon {
  font-size: 48px;
}

.asset-info {
  padding: 12px;
}

.asset-name {
  font-size: 14px;
  font-weight: 500;
  margin-bottom: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-meta {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  color: #888;
  min-width: 0;
}

.asset-meta-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.asset-format {
  flex: 0 0 auto;
  color: #aeb7c2;
  font-weight: 600;
}

.asset-size {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-status-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 20px;
}

.asset-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  padding: 0 10px 10px;
}

.action-btn {
  min-width: 28px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: white;
  transition: background 0.2s, border-color 0.2s, color 0.2s;
}

.download-btn {
  background: #264f78;
}

.simplify-btn {
  background: #57417c;
}

.simplify-btn:hover {
  background: #70549e;
}

.simplify-overlay{backdrop-filter:blur(8px);background:rgba(5,10,12,.76)}
.simplify-dialog{--simplify-accent:#b8f275;--simplify-muted:#7f939d;--simplify-line:#2b363b;width:70vw;height:70vh;max-width:1440px;max-height:94vh;min-width:min(850px,94vw);display:flex;flex-direction:column;color:#dce5e9;background:#10181c;border:1px solid #34434a;border-radius:14px;overflow:hidden;box-shadow:0 28px 100px #0009;box-sizing:border-box;font-family:Inter,"Segoe UI","Microsoft YaHei",sans-serif;color-scheme:dark}
.simplify-dialog button,.simplify-dialog input,.simplify-dialog select{font:inherit}.simplify-dialog button:disabled{opacity:.4;cursor:not-allowed}.simplify-dialog button:focus-visible,.simplify-dialog input:focus-visible,.simplify-dialog summary:focus-visible{outline:2px solid var(--simplify-accent);outline-offset:3px}
.simplify-dialog-header{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid var(--simplify-line);gap:16px}.simplify-heading{display:flex;align-items:center;gap:13px;min-width:0}.simplify-brand-icon{font-size:39px;line-height:1;color:var(--simplify-accent)}.simplify-eyebrow{font-size:8px;letter-spacing:1.8px;color:var(--simplify-accent)}.simplify-heading h3{font-size:19px;font-weight:600;margin:5px 0 0}.simplify-heading h3 span{font-size:11px;font-weight:400;color:var(--simplify-muted);margin-left:16px}.simplify-header-actions{display:flex;align-items:center;gap:20px}.simplify-engine{display:flex;align-items:center;gap:7px;font-size:10px;color:#8fa2ac;white-space:nowrap}.simplify-engine i{width:5px;height:5px;border-radius:50%;background:var(--simplify-accent)}.simplify-dialog-close{padding:0 5px;border:0;background:none;color:#8fa2ac;font-size:27px!important;cursor:pointer}.simplify-dialog-close:hover{color:white}
.simplify-dialog-body{display:flex;flex-direction:column;flex:1;min-height:0}.simplify-workspace{display:grid;grid-template-columns:268px minmax(0,1fr);gap:16px;padding:16px;flex:1;min-height:0}.simplify-settings{padding:20px;background:#161e22;border:1px solid var(--simplify-line);border-radius:10px;overflow:auto;scrollbar-width:thin;scrollbar-color:#40535d transparent}.simplify-section-label{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;letter-spacing:.4px}.simplify-section-label small{color:var(--simplify-muted);font-size:9px;font-weight:400}.simplify-source{display:flex;align-items:center;gap:12px;padding:15px 11px;background:#1b272c;border:1px solid #35474f;border-radius:7px;margin-top:14px}.simplify-source>span{font-size:31px;color:#89a7b4}.simplify-source>div{min-width:0}.simplify-source strong{display:block;font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.simplify-source small{display:block;margin-top:7px;color:var(--simplify-muted);font-size:10px;line-height:1.6}.simplify-divider{height:1px;background:var(--simplify-line);margin:20px 0}.simplify-fields{padding:0;margin:0;border:0;min-width:0}
.simplify-ratio-heading{display:flex;align-items:center;justify-content:space-between;margin:15px 0 10px;font-size:12px}.simplify-ratio-heading>div{display:flex;align-items:center;color:var(--simplify-accent)}.simplify-ratio-heading input{width:58px;border:0;background:none;color:var(--simplify-accent);font-size:29px;font-weight:500;text-align:right;appearance:textfield;padding:0}.simplify-ratio-heading input::-webkit-inner-spin-button{appearance:none}.simplify-ratio-heading span{font-size:12px;margin-left:5px}.simplify-range{width:100%;height:4px;margin:10px 0;accent-color:var(--simplify-accent);cursor:pointer}.simplify-range-labels{display:flex;justify-content:space-between;font-size:9px;color:var(--simplify-muted);margin-top:5px}.simplify-target-count{font-size:10px;color:var(--simplify-muted);margin:14px 0 19px}.simplify-target-count strong{color:#c4d3d9;font-weight:500}
.simplify-field{display:flex;flex-direction:column;gap:9px;margin-top:14px;font-size:11px;color:#bbccd3}.simplify-field input,.simplify-field select{width:100%;box-sizing:border-box;border:1px solid #3b4c55;background:#1c282e;border-radius:5px;padding:9px 10px;color:#dce5e9;font-size:12px}.simplify-input-unit{position:relative}.simplify-input-unit input{padding-right:30px}.simplify-input-unit>span{position:absolute;right:11px;top:10px;color:#8299a4;font-size:10px}.simplify-hint{font-size:10px;color:var(--simplify-muted);line-height:1.8;margin:10px 0 0}.simplify-check{display:flex;align-items:flex-start;gap:8px;font-size:11px;margin-top:16px;line-height:1.5;cursor:pointer}.simplify-check input{accent-color:var(--simplify-accent);margin:2px 0 0}.simplify-check small{display:block;font-size:9px;color:var(--simplify-muted);line-height:1.8;margin-top:3px}.simplify-advanced{border-top:1px solid var(--simplify-line);margin-top:18px;padding-top:14px}.simplify-advanced summary{font-size:11px;color:#a3b8c2;cursor:pointer}.simplify-advanced summary>span{float:right;color:#69838f;font-size:9px}.simplify-output{display:flex;gap:9px;margin-top:14px;padding:11px;background:#1b272c;border-radius:6px;font-size:11px}.simplify-output span{color:var(--simplify-accent)}.simplify-output strong{overflow-wrap:anywhere;font-weight:500}.simplify-output-badges{display:flex;gap:6px;margin-top:11px}.simplify-output-badges span{font-size:9px;padding:4px 6px;background:#1e2b25;border:1px solid #344c36;border-radius:4px;color:#a3bb8d}
.simplify-preview-column{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0}.simplify-preview-column>:first-child{flex:1;min-height:0}.simplify-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));padding:18px 14px;gap:10px;border-top:1px solid var(--simplify-line)}.simplify-stats>div{border-right:1px solid var(--simplify-line);padding-right:8px;min-width:0}.simplify-stats>div:last-child{border:0}.simplify-stats span{display:block;font-size:9px;color:var(--simplify-muted);margin-bottom:9px}.simplify-stats strong{display:block;font-size:16px;font-weight:500;white-space:nowrap}.simplify-stats .accent strong{color:var(--simplify-accent)}.simplify-stats small{display:block;color:#8ca674;font-size:9px;margin-top:6px}.simplify-result{display:flex;gap:10px;align-items:flex-start;padding:12px 15px;border:1px solid #395337;border-radius:7px;background:#1b2c21}.simplify-result>span{color:var(--simplify-accent)}.simplify-result strong{font-size:11px;font-weight:500;overflow-wrap:anywhere}.simplify-result p{font-size:10px;color:#92ac93;line-height:1.6;margin:5px 0 0}
.simplify-footer{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:15px 20px;border-top:1px solid var(--simplify-line);background:#131c20}.simplify-progress{min-width:0;flex:1}.simplify-progress p{display:flex;align-items:center;gap:8px;font-size:11px;color:#9cafb8;margin:0;line-height:1.6}.simplify-progress p.error{color:#f0a59d}.simplify-progress i{width:6px;height:6px;border-radius:50%;background:#6a808b;flex-shrink:0}.simplify-progress i.done,.simplify-progress i.busy{background:var(--simplify-accent)}.simplify-progress i.busy{animation:simplify-pulse 1.3s ease-in-out infinite}.simplify-stages{display:flex;gap:7px;margin-top:10px;max-width:360px}.simplify-stages span{flex:1;padding-top:6px;border-top:2px solid #34434b;color:#657d88;font-size:8px}.simplify-stages span.done{border-color:#78925d;color:#a3ba8c}.simplify-stages span.active{border-color:var(--simplify-accent);color:var(--simplify-accent)}.simplify-footer-actions{display:flex;gap:10px;align-items:center}.simplify-secondary{padding:11px 14px;border:1px solid #3b4b53;border-radius:6px;background:none;color:#9eb1bb;font-size:11px;cursor:pointer}.simplify-primary{display:flex;justify-content:space-between;align-items:center;gap:30px;min-width:154px;padding:12px 17px;background:var(--simplify-accent);color:#203219;border:0;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer}.simplify-primary:hover:enabled{background:#caff8f}.simplify-btn:disabled{opacity:.45;cursor:not-allowed}@keyframes simplify-pulse{50%{opacity:.35}}
@media(max-width:900px){.simplify-dialog{width:94vw;height:88vh;min-width:0}.simplify-heading h3 span,.simplify-engine{display:none}.simplify-workspace{grid-template-columns:230px minmax(0,1fr);gap:10px;padding:10px}.simplify-settings{padding:14px}.simplify-stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.simplify-stats strong{font-size:14px}.simplify-stats>div{border:0}}
@media(max-width:640px){.simplify-dialog{height:92vh}.simplify-workspace{display:flex;flex-direction:column;overflow:auto}.simplify-settings{overflow:visible;flex-shrink:0}.simplify-preview-column{min-height:420px;flex-shrink:0}.simplify-footer{align-items:stretch;flex-direction:column;gap:12px}.simplify-footer-actions{justify-content:flex-end}.simplify-heading h3{font-size:17px}.simplify-dialog-header{padding:14px}.simplify-eyebrow{font-size:7px}}

.download-btn:hover {
  background: #31699d;
}

.cloud-btn {
  background: #285d45;
  min-width: 44px;
}

.cloud-btn:hover {
  background: #347a5a;
}

.delete-btn {
  background: #7a2d2d;
}

.delete-btn:hover {
  background: #9d3838;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #666;
}

.empty-state p {
  margin: 10px 0;
  font-size: 16px;
}

.empty-state .hint {
  font-size: 14px;
  color: #888;
}

.upload-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.upload-progress {
  background: #2a2a2a;
  padding: 40px;
  border-radius: 8px;
  text-align: center;
}

.spinner {
  width: 40px;
  height: 40px;
  border: 4px solid #444;
  border-top-color: #0066cc;
  border-radius: 50%;
  animation: spin 1s linear infinite;
  margin: 0 auto 20px;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.asset-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.status-tag {
  flex: 0 0 auto;
  max-width: 100%;
  font-size: 11px;
  line-height: 1.2;
  padding: 3px 7px;
  border-radius: 4px;
  background: #444;
  color: #ccc;
  white-space: nowrap;
}

.status-tag.processing {
  background: #0066cc;
  color: white;
}

.status-tag.ready {
  background: #28a745;
  color: white;
}

.status-tag.cloud-uploaded {
  background: #1f7a8c;
  color: white;
}

.status-tag.failed {
  background: #dc3545;
  color: white;
}

.retry-btn {
  background: #72591f;
  color: #fff;
}

.retry-btn:hover {
  background: #967323;
}

/* 分页样式 */
.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 20px 30px;
  background: #1a1a1a;
  border-top: 1px solid #333;
}

.page-size-selector {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #888;
  font-size: 13px;
  margin-right: 20px;
}

.page-size-selector select {
  padding: 6px 10px;
  background: #333;
  border: 1px solid #444;
  border-radius: 4px;
  color: #ccc;
  cursor: pointer;
  font-size: 13px;
}

.page-size-selector select:hover {
  border-color: #0066cc;
}

.page-size-selector select:focus {
  outline: none;
  border-color: #0066cc;
}

.page-btn {
  padding: 8px 16px;
  background: #333;
  border: 1px solid #444;
  border-radius: 4px;
  color: #ccc;
  cursor: pointer;
  font-size: 14px;
  transition: all 0.2s;
}

.page-btn:hover:not(:disabled) {
  background: #444;
  border-color: #0066cc;
  color: white;
}

.page-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.page-numbers {
  display: flex;
  gap: 4px;
}

.page-num {
  width: 36px;
  height: 36px;
  background: #333;
  border: 1px solid #444;
  border-radius: 4px;
  color: #ccc;
  cursor: pointer;
  font-size: 14px;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
}

.page-num:hover {
  background: #444;
  color: white;
}

.page-num.active {
  background: #0066cc;
  border-color: #0066cc;
  color: white;
}

.page-info {
  color: #666;
  font-size: 13px;
  margin-left: 12px;
}

/* Header Actions */
.header-actions {
  display: flex;
  gap: 12px;
}

.register-btn {
  padding: 10px 20px;
  background: linear-gradient(135deg, #10b981, #059669);
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: all 0.2s;
}

.register-btn:hover {
  background: linear-gradient(135deg, #059669, #047857);
  transform: translateY(-1px);
}


.asset-upload-dialog {
  min-height: 300px;
}

.edit-url-btn {
  background: #5b4a8a;
}

.edit-url-btn:hover {
  background: #735eaa;
}

.asset-upload-drop-zone {
  min-height: 190px;
  border: 1px dashed #4f75a1;
  border-radius: 8px;
  background: #202b38;
  color: #dbe7f3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}

.asset-upload-drop-zone.dragging {
  border-color: #5da8ff;
  background: #1d344d;
}

.asset-upload-drop-zone.uploading {
  cursor: wait;
  opacity: 0.78;
}

.asset-upload-file-input {
  display: none;
}

.asset-upload-icon {
  font-size: 40px;
}

.asset-upload-title {
  font-size: 15px;
  font-weight: 600;
}

.asset-upload-subtitle,
.asset-upload-status {
  color: #9fb0c4;
  font-size: 13px;
}

.asset-upload-file-name {
  max-width: 100%;
  margin-top: 8px;
  padding: 7px 10px;
  background: #2d3a48;
  border: 1px solid #465b72;
  border-radius: 6px;
  color: #eef6ff;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-upload-status {
  margin: 14px 0 0;
}
.cad-upload-dialog {
  min-height: 300px;
}

.cad-drop-zone {
  min-height: 190px;
  border: 1px dashed #5b6675;
  border-radius: 8px;
  background: #24272d;
  color: #d7dde6;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}

.cad-drop-zone.dragging {
  border-color: #4ea1ff;
  background: #1e3147;
}

.cad-drop-zone.uploading {
  cursor: wait;
  opacity: 0.78;
}

.cad-file-input {
  display: none;
}

.cad-drop-icon {
  font-size: 40px;
}

.cad-drop-title {
  font-size: 15px;
  font-weight: 600;
}

.cad-drop-subtitle,
.cad-upload-status {
  color: #9aa4b2;
  font-size: 13px;
}

.cad-file-name {
  max-width: 100%;
  margin-top: 8px;
  padding: 7px 10px;
  background: #303640;
  border: 1px solid #46505e;
  border-radius: 6px;
  color: #eef3f8;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cad-upload-status {
  margin: 14px 0 0;
}

.cloud-dialog {
  min-height: 260px;
}

.cloud-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.cloud-file-name {
  min-height: 38px;
  padding: 10px 12px;
  background: #333;
  border: 1px solid #444;
  border-radius: 6px;
  color: #ddd;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slide-confirm {
  --slide-progress: 0%;
  position: relative;
  height: 56px;
  border-radius: 28px;
  overflow: hidden;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0)),
    #181c22;
  border: 1px solid #3f4a56;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    inset 0 -10px 24px rgba(0, 0, 0, 0.22),
    0 12px 30px rgba(0, 0, 0, 0.22);
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}

.slide-confirm::before {
  content: '';
  position: absolute;
  inset: 5px;
  border-radius: 23px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  pointer-events: none;
  z-index: 1;
}

.slide-confirm.confirmed {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0)),
    #11291d;
  border-color: #39d98a;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    0 0 0 1px rgba(57, 217, 138, 0.18),
    0 14px 34px rgba(16, 185, 129, 0.18);
}

.slide-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: var(--slide-progress);
  min-width: 56px;
  background:
    linear-gradient(90deg, #1f7a8c, #24b47e 70%, #39d98a);
  border-radius: inherit;
  box-shadow: 0 0 24px rgba(36, 180, 126, 0.32);
  transition: width 0.16s ease, background 0.2s ease;
}

.slide-confirm.confirmed .slide-fill {
  background: linear-gradient(90deg, #18a058, #39d98a);
}

.slide-shine {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    105deg,
    transparent 18%,
    rgba(255, 255, 255, 0.14) 34%,
    transparent 50%
  );
  background-size: 220% 100%;
  opacity: 0.55;
  animation: slide-confirm-shine 2.2s ease-in-out infinite;
  pointer-events: none;
}

.slide-confirm.confirmed .slide-shine {
  opacity: 0;
  animation: none;
}

.slide-thumb {
  position: absolute;
  top: 4px;
  left: 4px;
  width: 48px;
  height: 48px;
  border-radius: 24px;
  background:
    radial-gradient(circle at 35% 28%, #ffffff, #eaf7f2 58%, #cbeee0);
  color: #0f766e;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3;
  transition: left 0.16s ease, transform 0.16s ease, color 0.2s ease, box-shadow 0.2s ease;
  pointer-events: none;
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.32),
    inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.slide-thumb span {
  display: block;
  transform: translateY(-1px);
  font-size: 28px;
  line-height: 1;
  font-weight: 700;
}

.slide-confirm:has(.slide-range:active) .slide-thumb {
  transform: scale(0.96);
  box-shadow:
    0 7px 18px rgba(0, 0, 0, 0.36),
    inset 0 1px 0 rgba(255, 255, 255, 0.78);
}

.slide-confirm.confirmed .slide-thumb {
  color: #0f8f58;
  background: #ffffff;
}

.slide-label {
  position: absolute;
  inset: 0 58px 0 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #d8e2ea;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  pointer-events: none;
  z-index: 2;
  white-space: nowrap;
  transition: color 0.2s ease;
}

.slide-confirm.confirmed .slide-label {
  color: #effff7;
}

.slide-range {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  z-index: 4;
}

.slide-confirm:has(.slide-range:focus-visible) {
  border-color: #5eead4;
  box-shadow:
    0 0 0 3px rgba(94, 234, 212, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 12px 30px rgba(0, 0, 0, 0.22);
}

.slide-range:active {
  cursor: grabbing;
}

@keyframes slide-confirm-shine {
  0% {
    background-position: 135% 0;
  }
  55%,
  100% {
    background-position: -80% 0;
  }
}
/* Dialog */
.dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.dialog {
  background: #2a2a2a;
  border-radius: 12px;
  padding: 24px;
  width: 480px;
  max-width: 90vw;
}

.dialog h3 {
  margin: 0 0 20px 0;
  font-size: 18px;
  color: white;
}

.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  color: #aaa;
  font-size: 13px;
  margin-bottom: 6px;
}

.form-group input[type="url"],
.form-group input[type="text"],
.form-group input[type="password"] {
  width: 100%;
  padding: 10px 12px;
  background: #333;
  border: 1px solid #444;
  border-radius: 6px;
  color: white;
  font-size: 14px;
  box-sizing: border-box;
}

.form-group input[type="url"]:focus,
.form-group input[type="text"]:focus,
.form-group input[type="password"]:focus {
  outline: none;
  border-color: #0066cc;
}

.delete-dialog {
  width: 420px;
}

.delete-warning {
  margin: 0 0 14px;
  color: #f6ad55;
  font-size: 13px;
  line-height: 1.6;
}

.url-edit-dialog {
  width: 480px;
}

.url-edit-warning {
  margin: 0 0 14px;
  color: #f6ad55;
  font-size: 13px;
  line-height: 1.6;
}

.delete-file-name {
  min-height: 38px;
  padding: 10px 12px;
  margin-bottom: 16px;
  background: #333;
  border: 1px solid #4a3232;
  border-radius: 6px;
  color: #eee;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.delete-error {
  margin: 8px 0 0;
  color: #ff7b7b;
  font-size: 12px;
}

.btn-primary.danger {
  background: #dc3545;
}

.btn-primary.danger:hover:not(:disabled) {
  background: #e54857;
}
.dialog-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
  margin-top: 24px;
}

.btn-cancel {
  padding: 10px 20px;
  background: transparent;
  border: 1px solid #444;
  color: #aaa;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}

.btn-cancel:hover {
  border-color: #666;
  color: white;
}

.btn-primary {
  padding: 10px 20px;
  background: #0066cc;
  border: none;
  color: white;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
}

.btn-primary:hover:not(:disabled) {
  background: #0077dd;
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.gaussian-dialog { width: 480px; max-height: calc(100vh - 48px); overflow-y: auto; }
.gaussian-form { border: 0; padding: 0; margin: 0; min-width: 0; }
.gaussian-modes { display: flex; gap: 4px; padding: 4px; margin-bottom: 24px; border: 1px solid #444; border-radius: 8px; background: #222; }
.gaussian-modes button { flex: 1; padding: 10px 16px; border: 0; border-radius: 5px; background: transparent; color: #aaa; font: inherit; font-size: 14px; cursor: pointer; transition: background 0.2s, color 0.2s; }
.gaussian-modes button:hover:not(:disabled) { color: #fff; background: #333; }
.gaussian-modes button.active { background: #0066cc; color: white; }
.gaussian-modes button.active:hover:not(:disabled) { background: #0077dd; }
.gaussian-modes button:disabled { cursor: wait; opacity: 0.65; }
.gaussian-modes button:focus-visible, .gaussian-drop-zone:focus-visible { outline: 2px solid #5da8ff; outline-offset: 3px; }
.gaussian-drop-zone { padding: 16px; box-sizing: border-box; text-align: center; }
.gaussian-drop-zone:hover:not(.uploading) { border-color: #5da8ff; background: #1d344d; }
.gaussian-drop-zone .asset-upload-file-name { box-sizing: border-box; }
.gaussian-hint { margin: 8px 0 0; color: #9fb0c4; font-size: 13px; }
</style>
