const fs = require('node:fs');
const fields = require('../references/widget-fields.json');

const actions = new Set(['enable', 'disable', 'toggle']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = value => Number.isFinite(value) && value > 0;
const vector = value => ['x', 'y', 'z'].every(key => Number.isFinite(value?.[key]));
const hexColor = /^#[0-9a-f]{6}$/i;

function parseJson(text) {
    try { return JSON.parse(text); } catch { return null; }
}

function validValue(value, field, key) {
    switch (field.type) {
        case 'select': return field.values.includes(value);
        case 'switch': return typeof value === 'boolean';
        case 'number':
            return Number.isFinite(value)
                && value >= (field.min ?? -Infinity)
                && value <= (field.max ?? Infinity)
                && (key !== 'zIndex' || (Number.isInteger(value) && value > 0));
        case 'color': return typeof value === 'string' && hexColor.test(value);
        case 'color-alpha': return typeof value === 'string' && (hexColor.test(value) || /^rgba?\([\d.,\s]+\)$/i.test(value));
        case 'json-editor': return Array.isArray(value);
        case 'label-editor':
            return isRecord(value) && typeof value.template === 'string'
                && typeof value.style === 'string' && Array.isArray(value.labels);
        case 'code-editor': {
            const literal = typeof value === 'string' && value.match(/^\s*option\s*=\s*([\s\S]+?)\s*;?\s*$/)?.[1];
            const option = literal && parseJson(literal);
            return isRecord(option) && !/(setTimeout|setInterval|fetch\(|XMLHttpRequest|eval\(|new Function|document\.|window\.|localStorage|sessionStorage)/.test(value);
        }
        case 'json': {
            const parsed = typeof value === 'string' && parseJson(value);
            return isRecord(parsed) && (key !== 'viewData' || (vector(parsed.position) && vector(parsed.target)));
        }
        default: return typeof value === 'string';
    }
}

function checkApp(file) {
    if (file?.format !== 'meteor3d-app' || file.version !== 1) return ['应用文件格式或版本无效。'];
    const { app } = file;
    if (typeof app?.name !== 'string' || !app.name.trim() || !Array.isArray(app.widgets)) {
        return ['应用名称或组件列表无效。'];
    }
    if ((app.description !== undefined && typeof app.description !== 'string') ||
        !positive(app.canvas?.width) || !positive(app.canvas?.height) || typeof app.canvas.background !== 'string') {
        return ['应用描述或画布配置无效。'];
    }

    const errors = [];
    const ids = new Set();
    const knownIds = new Set(app.widgets.map(widget => widget?.id));
    const sceneCount = app.widgets.filter(widget => widget?.type === 'Scene').length;
    if (sceneCount > 1) errors.push('当前编辑器的 3D 组件共享一个主场景，请保留一个 Scene。');
    for (const [index, widget] of app.widgets.entries()) {
        const label = widget?.id || `widgets[${index}]`;
        const fail = detail => errors.push(`${label}：${detail}`);
        if (typeof widget?.id !== 'string' || !widget.id.trim() || ids.has(widget.id)) fail('组件 ID 为空或重复。');
        else ids.add(widget.id);
        const definition = Object.hasOwn(fields, widget?.type) && fields[widget.type];
        if (!definition) {
            fail('组件类型未注册。');
            continue;
        }
        if (definition.placeholder) fail('这是占位组件，请选择已有行为的组件。');
        if (definition.category === '3d' && sceneCount === 0) fail('3D 组件需要一个 Scene。');
        if (typeof widget.name !== 'string' || !widget.name.trim()) fail('请填写可在组件树识别的名称。');
        const { position, size, data } = widget;
        if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y) || !positive(size?.width)
            || !positive(size?.height) || !Number.isFinite(widget.rotation)) {
            fail('位置、尺寸或旋转角度无效。');
        }
        if (!isRecord(data) || typeof widget.enabled !== 'boolean' || data.defaultEnabled !== widget.enabled) {
            fail('data.defaultEnabled 应与 enabled 一致，且两者为布尔值。');
        }
        if (isRecord(data)) {
            const editable = { ...definition.props, ...definition.data };
            for (const [key, value] of Object.entries(data)) {
                if (key === 'defaultEnabled') continue;
                if (!Object.hasOwn(editable, key)) fail(`data.${key} 没有对应的编辑面板字段。`);
                else if (!validValue(value, editable[key], key)) fail(`data.${key} 的值不符合编辑面板格式。`);
            }
        }
        if (!Array.isArray(widget.interactions) || !widget.interactions.every(rule =>
            definition.events.includes(rule?.event) && actions.has(rule.action)
            && rule.target !== widget.id && knownIds.has(rule.target))) {
            fail('联动的事件、动作或目标无效。');
        }
    }
    return errors;
}

try {
    if (!process.argv[2]) throw new Error('用法：node check-app.cjs <应用文件.json>');
    const file = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
    const errors = checkApp(file);
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`可编辑性检查通过，包含 ${file.app.widgets.length} 个组件。`);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
