const App = require('../models/App');
const mongoose = require('mongoose');
const { packApp, unpackApp, hasActiveContent } = require('../services/appTransfer');
const { prepareAppThumbnail, writeAppThumbnail, removeAppThumbnail } = require('../services/appThumbnail');

function saveNewApp({ name, description, canvas, widgets }) {
    return App.create({
        appId: new mongoose.Types.ObjectId().toString(),
        name: name || '未命名应用',
        description: description || '',
        canvas: canvas || { width: 1920, height: 1080, background: '#1a1a1a' },
        widgets: widgets || []
    });
}

/**
 * 获取应用列表（支持分页）
 */
exports.getAppList = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const pageSize = parseInt(req.query.pageSize) || 10;
        const skip = (page - 1) * pageSize;
        const filter = req.query.category === 'featured' ? { isFeatured: true } : {};

        // 获取总数
        const total = await App.countDocuments(filter);

        const apps = await App.find(filter, {
            appId: 1,
            name: 1,
            description: 1,
            thumbnail: 1,
            isFeatured: 1,
            lastModified: 1,
            'canvas.width': 1,
            'canvas.height': 1
        }).sort({ lastModified: -1 })
            .skip(skip)
            .limit(pageSize);

        res.json({
            success: true,
            apps,
            pagination: {
                page,
                pageSize,
                total,
                totalPages: Math.ceil(total / pageSize)
            }
        });
    } catch (error) {
        console.error('获取应用列表失败:', error);
        res.status(500).json({
            success: false,
            error: '获取应用列表失败'
        });
    }
};

/**
 * 设置或取消应用的精品案例状态
 */
exports.updateFeaturedStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { isFeatured } = req.body || {};

        if (typeof isFeatured !== 'boolean') {
            return res.status(400).json({
                success: false,
                error: 'isFeatured 必须是布尔值'
            });
        }

        const app = await App.findOneAndUpdate(
            { appId: id },
            { isFeatured },
            { new: true }
        );

        if (!app) {
            return res.status(404).json({
                success: false,
                error: '应用不存在'
            });
        }

        res.json({
            success: true,
            message: isFeatured ? '已设为精品案例' : '已取消精品案例',
            app
        });
    } catch (error) {
        console.error('更新应用精品案例状态失败:', error.message);
        res.status(500).json({
            success: false,
            error: '更新应用精品案例状态失败: ' + error.message
        });
    }
};

/**
 * 获取应用详情
 */
exports.getApp = async (req, res) => {
    try {
        const { id } = req.params;
        const app = await App.findOne({ appId: id });

        if (!app) {
            return res.status(404).json({
                success: false,
                error: '应用不存在'
            });
        }

        res.json({
            success: true,
            app
        });
    } catch (error) {
        console.error('获取应用详情失败:', error);
        res.status(500).json({
            success: false,
            error: '获取应用详情失败'
        });
    }
};

/**
 * 创建应用
 */
exports.createApp = async (req, res) => {
    try {
        const app = await saveNewApp(req.body);

        res.json({
            success: true,
            appId: app.appId,
            app
        });
    } catch (error) {
        console.error('创建应用失败:', error.message);
        console.error('错误详情:', error);
        res.status(500).json({
            success: false,
            error: '创建应用失败: ' + error.message
        });
    }
};

exports.exportApp = async (req, res) => {
    try {
        const app = await App.findOne({ appId: req.params.id }).lean();
        if (!app) return res.status(404).json({ success: false, error: '应用不存在' });
        res.attachment(`${app.appId}.meteor3d-app.json`).json(packApp(app));
    } catch (error) {
        console.error('导出应用失败:', error);
        res.status(500).json({ success: false, error: '导出应用失败' });
    }
};

exports.importApp = async (req, res) => {
    let appData;
    try {
        appData = unpackApp(req.body?.file);
    } catch (error) {
        return res.status(400).json({ success: false, error: error.message });
    }
    if (hasActiveContent(appData) && req.body.allowActiveContent !== true) {
        return res.status(409).json({
            success: false,
            code: 'APP_IMPORT_TRUST_REQUIRED',
            error: '此文件包含图表脚本或标签模板。确认信任文件来源后再导入。'
        });
    }
    try {
        const app = await saveNewApp(appData);
        res.status(201).json({ success: true, appId: app.appId });
    } catch (error) {
        console.error('导入应用失败:', error);
        res.status(500).json({ success: false, error: '导入应用失败' });
    }
};

/**
 * 更新应用 (全量保存)
 */
exports.updateApp = async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description, canvas, widgets } = req.body;

        const app = await App.findOneAndUpdate(
            { appId: id },
            {
                $set: {
                    name,
                    description,
                    canvas,
                    widgets,
                    lastModified: new Date()
                }
            },
            { new: true }
        );

        if (!app) {
            return res.status(404).json({
                success: false,
                error: '应用不存在'
            });
        }

        res.json({
            success: true,
            app
        });
    } catch (error) {
        console.error('更新应用失败:', error.message);
        res.status(500).json({
            success: false,
            error: '更新应用失败: ' + error.message
        });
    }
};

/**
 * 替换应用封面
 */
exports.uploadAppThumbnail = async (req, res) => {
    if (!req.file) return res.status(400).json({ success: false, error: '请选择要保存的封面图片' });

    let image;
    try {
        image = await prepareAppThumbnail(req.file.buffer);
    } catch {
        return res.status(400).json({ success: false, error: '封面图片无效，请重新生成' });
    }

    let thumbnail;
    try {
        thumbnail = await writeAppThumbnail(image);
        const previous = await App.findOneAndUpdate(
            { appId: req.params.id },
            { $set: { thumbnail } },
            { returnDocument: 'before', projection: { thumbnail: 1 } }
        );
        if (!previous) {
            await removeAppThumbnail(thumbnail);
            return res.status(404).json({ success: false, error: '应用不存在' });
        }
        await removeAppThumbnail(previous.thumbnail);
        res.json({ success: true, thumbnail });
    } catch (error) {
        await removeAppThumbnail(thumbnail);
        console.error('保存应用封面失败:', error);
        res.status(500).json({ success: false, error: '保存应用封面失败' });
    }
};

/**
 * 删除应用
 */
exports.deleteApp = async (req, res) => {
    try {
        const { id } = req.params;

        const result = await App.findOneAndDelete({ appId: id });

        if (!result) {
            return res.status(404).json({
                success: false,
                error: '应用不存在'
            });
        }

        await removeAppThumbnail(result.thumbnail);
        res.json({
            success: true,
            message: '应用已删除'
        });
    } catch (error) {
        console.error('删除应用失败:', error.message);
        res.status(500).json({
            success: false,
            error: '删除应用失败: ' + error.message
        });
    }
};
