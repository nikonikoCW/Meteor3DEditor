const mongoose = require('mongoose');
const validEnvironment = require('./environmentConfig');

/**
 * 场景元数据模型
 */
const SceneSchema = new mongoose.Schema({
    sceneId: {
        type: String,
        required: true,
        unique: true,
        default: 'default'
    },
    name: {
        type: String,
        required: true
    },
    description: String,
    thumbnail: String,
    isFeatured: {
        type: Boolean,
        default: false
    },
    environmentConfig: { type: mongoose.Schema.Types.Mixed, validate: validEnvironment },
    environmentUrl: String, // 环境贴图 URL (本地相对路径)
    lightingConfig: {
        enabled: Boolean,
        ambient: Number,
        hemisphere: Number,
        key: Number,
        fill: Number,
        head: Number,
        azimuth: Number,
        elevation: Number,
        exposure: Number
    },
    cameraFar: {
        type: Number,
        default: 1000000
    },
    initialView: {
        position: {
            x: Number,
            y: Number,
            z: Number
        },
        target: {
            x: Number,
            y: Number,
            z: Number
        }
    },

    // GIS 配置
    gisConfig: {
        enable: {
            type: Boolean,
            default: true
        },
        center: {
            lng: Number,
            lat: Number
        },
        size: Number, // 选框边长（米）
        bounds: {
            maxLat: Number,
            minLat: Number,
            maxLng: Number,
            minLng: Number
        },
        // 兼容旧版
        range: {
            length: Number,
            width: Number
        },
        projection: String,
        gridVisible: {
            type: Boolean,
            default: false
        },
        baseMapUrl: String, // 底图 URL
        showBaseMap: {
            type: Boolean,
            default: false
        }
    },
    nodeGraph: {
        type: mongoose.Schema.Types.Mixed,
        default: []
    },
    deletedSourceNodes: {
        type: mongoose.Schema.Types.Mixed,
        default: []
    },
    lastModified: {
        type: Date,
        default: Date.now
    },
    objectCount: {
        type: Number,
        default: 0
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('Scene', SceneSchema);
