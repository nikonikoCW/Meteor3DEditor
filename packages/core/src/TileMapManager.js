import * as THREE from 'three';
import { ClippingGroup } from 'three/webgpu';
import { GisUtils } from './utils/GisUtils.js';

// Imagery and labels share the same diffuse response, including HDR lighting.
// Keep depth and raycasting intact even when all light sources are off.
export function mapMaterial(map, overlay = false) {
    return new THREE.MeshStandardMaterial({
        map, roughness: 1, metalness: 0, side: THREE.DoubleSide,
        transparent: overlay, depthWrite: !overlay, depthFunc: THREE.LessEqualDepth
    });
}

export class TileMapManager {
    constructor(scene, geoSystem) {
        this.scene = scene;
        this.geoSystem = geoSystem; // Layer 1 dependency
        this.mapGroup = new ClippingGroup();
        this.scene.add(this.mapGroup);

        this.tiles = new Map(); // key: "z_x_y", value: Mesh or { loading: true }
        this.zoom = 18; // Default high resolution
        this.clippingEnabled = true;
        this.requests = new AbortController();

        // Tianditu Token
        this.token = 'd3940c4f1d55fdfb8b053ad7f1e0c80d';
    }

    /**
     * Initialize or update the map configuration
     * @param {number} sizeMeters Size of the viewing box
     * @param {boolean} clippingEnabled Whether to clip the map to the box
     */
    updateMap(sizeMeters, clippingEnabled = true) {
        this.setClipping(clippingEnabled);

        // 1. Get Center from GeoSystem (Source of Truth)
        // We no longer pass lon/lat here, we trust the GeoSystem's center
        const centerMercator = this.geoSystem.centerMercator;
        const scale = this.geoSystem.mercatorToLocalScale || 1;

        // 2. Determine Tile Range and Optimal Zoom
        const halfSize = sizeMeters / 2;
        const halfMercatorSize = halfSize / scale;
        const minX = centerMercator.x - halfMercatorSize;
        const maxX = centerMercator.x + halfMercatorSize;
        const minY = centerMercator.y - halfMercatorSize;
        const maxY = centerMercator.y + halfMercatorSize;

        // Auto-calculate Zoom to keep tile count reasonable (LOD)
        this.zoom = this.calculateOptimalZoom(minX, maxX, minY, maxY);
        console.log(`[TileMapManager] Auto-Zoom set to: ${this.zoom}`);

        this.minTile = GisUtils.webMercatorToTile(minX, maxY, this.zoom); // Top-Left
        this.maxTile = GisUtils.webMercatorToTile(maxX, minY, this.zoom); // Bottom-Right

        // 3. Setup Clipping Planes
        const clippingPlanes = [
            new THREE.Plane(new THREE.Vector3(1, 0, 0), halfSize),
            new THREE.Plane(new THREE.Vector3(-1, 0, 0), halfSize),
            new THREE.Plane(new THREE.Vector3(0, 0, 1), halfSize),
            new THREE.Plane(new THREE.Vector3(0, 0, -1), halfSize)
        ];

        this.mapGroup.clippingPlanes = clippingPlanes;

        // Clear old tiles when configuration changes
        this.clearMap();
    }

    setClipping(enabled) {
        this.clippingEnabled = enabled;
        this.mapGroup.enabled = enabled;
    }

    setVisible(visible) {
        this.mapGroup.visible = visible;
        if (!visible) this.clearMap();
    }

    /**
     * Update visible tiles based on camera frustum
     * @param {THREE.Camera} camera 
     */
    update(camera) {
        if (!this.mapGroup.visible || !this.minTile || !this.maxTile) return;

        // Update Frustum
        const frustum = new THREE.Frustum();
        const projScreenMatrix = new THREE.Matrix4();
        projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projScreenMatrix, camera.coordinateSystem, camera.reversedDepth);

        // Check all potential tiles
        for (let x = this.minTile.x; x <= this.maxTile.x; x++) {
            for (let y = this.minTile.y; y <= this.maxTile.y; y++) {
                const key = `${this.zoom}_${x}_${y}`;

                const existing = this.tiles.get(key);
                if (existing && (!existing.retryAt || existing.retryAt > performance.now())) continue;

                // Check Visibility
                const bounds = GisUtils.tileToWebMercator(x, y, this.zoom);
                const scale = this.geoSystem.mercatorToLocalScale || 1;
                const tileMinX = (bounds.minX - this.geoSystem.centerMercator.x) * scale;
                const tileMaxX = (bounds.maxX - this.geoSystem.centerMercator.x) * scale;
                const tileMinZ = -(bounds.maxY - this.geoSystem.centerMercator.y) * scale; // Top (larger Y) -> Smaller Z (negative)
                const tileMaxZ = -(bounds.minY - this.geoSystem.centerMercator.y) * scale; // Bottom (smaller Y) -> Larger Z

                // Create AABB for the tile (flat box)
                const box = new THREE.Box3(
                    new THREE.Vector3(tileMinX, -1, tileMinZ), // min
                    new THREE.Vector3(tileMaxX, 1, tileMaxZ)   // max
                );

                if (frustum.intersectsBox(box)) {
                    this.loadTile(x, y, key, tileMinX, tileMaxX, tileMinZ, tileMaxZ);
                }
            }
        }
    }

    async loadTexture(layer, x, y, signal) {
        const url = `https://t0.tianditu.gov.cn/${layer}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer.split('_')[0]}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX=${this.zoom}&TILEROW=${y}&TILECOL=${x}&tk=${this.token}`;
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error('WMTS HTTP ' + response.status);
        const image = await createImageBitmap(await response.blob(), {
            imageOrientation: 'flipY', premultiplyAlpha: 'none'
        });
        // 清图可能发生在异步解码期间。
        if (signal.aborted) {
            image.close();
            return null;
        }
        const texture = new THREE.Texture(image);
        texture.flipY = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        texture.addEventListener('dispose', () => image.close());
        return texture;
    }

    async loadTile(x, y, key, minX, maxX, minZ, maxZ) {
        const { signal } = this.requests;
        this.tiles.set(key, { loading: true });
        try {
            const map = await this.loadTexture('img_w', x, y, signal);
            if (!map || signal.aborted) return map?.dispose();

            const geometry = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ).rotateX(-Math.PI / 2);
            const mesh = new THREE.Mesh(geometry, mapMaterial(map));
            mesh.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
            this.mapGroup.add(mesh);
            this.tiles.set(key, mesh);

            const annotation = await this.loadTexture('cia_w', x, y, signal);
            if (!annotation || signal.aborted) return annotation?.dispose();
            // 对数深度下微小偏移会使斜视的注记出现条纹。共用底图的顶点和变换，
            // 在透明通道允许等深度通过，仍由近处的建筑遮挡注记。
            const labels = new THREE.Mesh(geometry, mapMaterial(annotation, true));
            mesh.add(labels);
        } catch (error) {
            if (signal.aborted) return;
            // 注记失败保留影像，影像失败限频重试，避免每帧重发。
            if (this.tiles.get(key)?.loading) this.tiles.set(key, { retryAt: performance.now() + 5000 });
            console.warn('[TileMapManager] 瓦片加载失败', key, error);
        }
    }

    calculateOptimalZoom(minX, maxX, minY, maxY) {
        const MAX_TILES = 100; // Target max visible tiles
        let zoom = 18;

        while (zoom > 10) {
            const minTile = GisUtils.webMercatorToTile(minX, maxY, zoom);
            const maxTile = GisUtils.webMercatorToTile(maxX, minY, zoom);
            const cols = maxTile.x - minTile.x + 1;
            const rows = maxTile.y - minTile.y + 1;

            if (cols * rows <= MAX_TILES) {
                break;
            }
            zoom--;
        }
        return zoom;
    }

    clearMap() {
        this.requests.abort();
        this.requests = new AbortController();
        for (const tile of this.mapGroup.children) {
            tile.geometry.dispose(); // 影像和注记共用平面
            tile.traverse(mesh => {
                mesh.material.map.dispose();
                mesh.material.dispose();
            });
        }
        this.mapGroup.clear();
        this.tiles.clear();
    }

    dispose() {
        this.setVisible(false);
        this.scene.remove(this.mapGroup);
    }
}
