/**
 * 历史记录管理器
 * 负责管理撤销/重做栈
 */
export class HistoryManager {
    constructor() {
        this.undoStack = [];
        this.redoStack = [];
    }

    /**
     * 执行命令并加入撤销栈
     * @param {Object} command - 要执行的命令对象
     */
    execute(command) {
        command.execute();
        this.record(command);
    }

    // Previews and asynchronous resource changes are already applied at commit time.
    record(command) {
        this.undoStack.push(command);
        this.redoStack = []; // 执行新操作时清空重做栈
    }

    /**
     * 撤销上一步操作
     */
    undo() {
        return this.replay(this.undoStack, this.redoStack, 'undo');
    }

    redo() {
        return this.replay(this.redoStack, this.undoStack, 'execute');
    }

    replay(from, to, method) {
        if (this.pending || !from.length) return;
        const command = from.at(-1);
        const result = command[method]();
        if (!result?.then) {
            from.pop();
            to.push(command);
            return;
        }

        // Only move an HDR command after a successful reload. New edits invalidate redo.
        this.pending = true;
        return result.then(applied => {
            if (!applied) return;
            const index = from.indexOf(command);
            if (index < 0) return;
            const wasLast = index === from.length - 1;
            from.splice(index, 1);
            if (wasLast || method === 'execute') to.push(command);
        }).finally(() => { this.pending = false; });
    }
}
