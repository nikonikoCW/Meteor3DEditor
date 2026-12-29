function vector({ x, y, z }) {
    return { x, y, z };
}

/** 返回独立的局部变换快照，排除灯光辅助对象等未注册节点。 */
export function getSceneTree(sceneManager) {
    function snapshot(node) {
        const children = [];
        for (const child of node.children) {
            const bid = child.userData.bid;
            if (bid && !child.userData.isInternalHelper && sceneManager.findObjectByBid(bid) === child) {
                children.push(snapshot(child));
            }
        }
        return {
            name: node.name || node.type,
            bid: node.userData.bid || '',
            position: vector(node.position),
            rotation: vector(node.rotation),
            scale: vector(node.scale),
            children
        };
    }
    return snapshot(sceneManager.scene);
}
