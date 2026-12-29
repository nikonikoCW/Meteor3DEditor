const FORMAT = 'meteor3d-app';
const TYPES = new Set([
    'Scene', 'ECharts', 'Button', 'Image', 'Text', 'Clock', 'Panel', 'MetricCard', 'AIBrain',
    'Label3D', 'VideoMonitor', 'Tour', 'Stats', 'Outline', 'Highlight', 'Camera',
    'Rain', 'Snow', 'Shield', 'Scan', 'Billboard', 'CameraControl', 'CenterRotate'
]);
const ACTIONS = new Set(['enable', 'disable', 'toggle']);
const PRIVATE_KEYS = new Set(['apitoken', 'apikey', '__proto__', 'constructor', 'prototype']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function copyData(value) {
    if (Array.isArray(value)) return value.map(copyData);
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !PRIVATE_KEYS.has(key.toLowerCase()))
        .map(([key, item]) => [key, copyData(item)]));
}

function packApp(app) {
    const widgets = app.widgets ?? [];
    const ids = new Set(widgets.map(widget => widget.id));
    return {
        format: FORMAT,
        version: 1,
        app: {
            name: app.name,
            description: app.description || '',
            canvas: {
                width: app.canvas?.width ?? 1920,
                height: app.canvas?.height ?? 1080,
                background: app.canvas?.background ?? '#1a1a1a'
            },
            widgets: widgets.map(widget => ({
                id: widget.id,
                type: widget.type,
                name: widget.name || '',
                position: { x: widget.position?.x ?? 0, y: widget.position?.y ?? 0 },
                size: { width: widget.size?.width ?? 200, height: widget.size?.height ?? 150 },
                rotation: widget.rotation ?? 0,
                enabled: widget.enabled ?? (widget.visible !== false),
                data: copyData(widget.data ?? {}),
                interactions: (widget.interactions || [])
                    .filter(rule => widget.type === 'Button' && rule?.event === 'click'
                        && ACTIONS.has(rule.action) && ids.has(rule.target))
                    .map(({ event, target, action }) => ({ event, target, action }))
            }))
        }
    };
}

function validSize(size) {
    return isObject(size) && Number.isFinite(size.width) && size.width > 0
        && Number.isFinite(size.height) && size.height > 0;
}

function requireField(condition, message) {
    if (!condition) throw new TypeError(message);
}

function unpackApp(file) {
    requireField(file?.format === FORMAT && file.version === 1, '请选择版本 1 的 Meteor3D 应用文件。');
    const { app } = file;
    requireField(typeof app?.name === 'string' && app.name.trim(), '应用名称不能为空。');
    requireField(app.description === undefined || typeof app.description === 'string', '应用描述应为字符串。');
    requireField(validSize(app.canvas) && typeof app.canvas.background === 'string', '画布宽高应为正数，并提供背景色。');
    requireField(Array.isArray(app.widgets), '组件列表应为数组。');
    const ids = new Set();
    for (const [index, widget] of app.widgets.entries()) {
        const label = `第 ${index + 1} 个组件`;
        requireField(typeof widget?.id === 'string' && widget.id.trim() && !ids.has(widget.id), `${label}的 ID 为空或重复。`);
        ids.add(widget.id);
        requireField(TYPES.has(widget.type), `${label}的类型不受支持。`);
        requireField(widget.name === undefined || typeof widget.name === 'string', `${label}的名称应为字符串。`);
        requireField(validSize(widget.size) && Number.isFinite(widget.position?.x) && Number.isFinite(widget.position?.y), `${label}的坐标或尺寸无效。`);
        requireField(Number.isFinite(widget.rotation) && typeof widget.enabled === 'boolean', `${label}的旋转角度或启用状态无效。`);
        requireField(isObject(widget.data) && Array.isArray(widget.interactions), `${label}的数据或联动格式无效。`);
        requireField(widget.data.defaultEnabled === undefined || typeof widget.data.defaultEnabled === 'boolean', `${label}的默认启用状态应为布尔值。`);
        if (widget.type === 'ECharts') {
            requireField(widget.data.code === undefined || typeof widget.data.code === 'string', `${label}的图表代码应为字符串。`);
        }
    }
    for (const widget of app.widgets) {
        requireField(widget.interactions.every(rule => widget.type === 'Button' && rule?.event === 'click'
            && ACTIONS.has(rule.action) && ids.has(rule.target)), `组件「${widget.id}」有无效的联动规则。`);
    }
    return packApp(app).app;
}

function hasActiveContent(app) {
    return app.widgets.some(({ type, data }) =>
        (type === 'ECharts' && data.code?.trim())
        || (type === 'Label3D' && (data.labelConfig?.template || data.labelConfig?.style)));
}

module.exports = { packApp, unpackApp, hasActiveContent };
