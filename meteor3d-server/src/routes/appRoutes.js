const express = require('express');
const multer = require('multer');
const router = express.Router();
const appController = require('../controllers/appController');

const uploadThumbnail = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 0 }
}).single('thumbnail');

// 获取应用列表
router.get('/list', appController.getAppList);

// 设置或取消精品案例
router.patch('/:id/featured', appController.updateFeaturedStatus);

// 获取应用详情
router.get('/:id/export', appController.exportApp);
router.get('/:id', appController.getApp);

// 创建应用
router.post('/import', appController.importApp);
router.post('/', appController.createApp);
router.post('/:id/thumbnail', (req, res) => {
    uploadThumbnail(req, res, (error) => {
        if (error) {
            const tooLarge = error.code === 'LIMIT_FILE_SIZE';
            return res.status(tooLarge ? 413 : 400).json({
                success: false,
                error: tooLarge ? '封面图片不能超过 3 MB' : '封面上传格式无效'
            });
        }
        return appController.uploadAppThumbnail(req, res);
    });
});

// 更新应用 (全量保存)
router.put('/:id', appController.updateApp);

// 删除应用
router.delete('/:id', appController.deleteApp);

module.exports = router;
