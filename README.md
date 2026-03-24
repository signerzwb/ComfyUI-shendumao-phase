# phase 神都猫的comfyui有用小玩意
#https://space.bilibili.com/3546593401768118?spm_id_from=333.337.0.0

给 ComfyUI 用的一个轻量级调度插件：

- 前端：给节点增加 **phase（执行阶段）** 和 **priority（阶段内顺序）** 的设置菜单
- 后端：把 ComfyUI 默认的 ready-node 选择逻辑，改成按 **(phase, priority, node id)** 执行

## 适用场景

复杂工作流里有多条大模型分支，例如：

- Checkpoint A -> KSampler A -> Decode A
- Checkpoint B -> KSampler B -> Decode B
- Checkpoint C -> KSampler C -> Decode C

默认调度可能会在第一条采样链还没结束时，提前把后面分支的模型也加载起来，造成显存峰值过高。

这个插件的目标是尽量让工作流按你指定的“阶段”串行推进，减少后续大模型过早加载。

## 安装

把整个 `phase` 文件夹放到：

`ComfyUI/custom_nodes/phase`

然后重启 ComfyUI。

## 使用

### 单个节点
右键节点，会看到：

- `Phase Scheduler / 设置阶段`
- `Phase Scheduler / 设置组内顺序`
- `Phase Scheduler / 清除本节点设置`

设置后，节点标题会变成类似：

- `[P1] KSampler`
- `[P2|#10] CheckpointLoaderSimple`

这里的标题前缀不是改 node id，只是把调度信息写进标题里，方便前端显示，也方便后端从 prompt 的 `_meta.title` 中读取。

### 多选节点
选中一组节点后，右键画布可看到：

- `选中 N 个节点：设为同一阶段`
- `选中 N 个节点：按 ID 自动编组内顺序`
- `选中 N 个节点：清除设置`
- `全图：给未设置阶段的节点按 ID 依次填 phase`

## 推荐设置方式

### 四条采样链、四张图
例如：

- A 链：phase = 1
- B 链：phase = 2
- C 链：phase = 3
- D 链：phase = 4

每条链内部如果只是普通依赖关系，通常不需要设 priority。

如果某一阶段内部你还想更细控制，就再给同阶段内的节点设：

- loader = 10
- sampler = 20
- decode = 30

## 调度规则

后端在“当前所有已 ready 的节点”里，选择：

1. phase 最小
2. phase 相同则 priority 最小
3. phase/priority 都相同或未设置，则按 node id

也就是说，它不会打破依赖关系；只是改变 **当前 ready 集合里的挑选顺序**。

## 兼容性说明

这个插件通过 monkey patch `comfy_execution.graph.ExecutionList.ux_friendly_pick_node()` 工作。

当前实现基于 ComfyUI 现有执行器结构：
- `ExecutionList.stage_node_execution()` 先拿到 ready 节点
- 再调用 `ux_friendly_pick_node()` 选一个节点执行
- ComfyUI 支持通过 `WEB_DIRECTORY` 注入前端 JS 扩展

## 已知限制

1. 这个插件是 **best-effort** 方案，不能保证 100% 覆盖所有第三方节点和未来 ComfyUI 大版本改动。
2. 它依赖 ComfyUI prompt 里存在 `_meta.title`，并从标题前缀解析 phase/priority。
3. 共享输入节点（比如统一的文本编码）如果未设置 phase，默认相当于 phase 0，通常会更早运行；这一般不会影响显存，因为它们通常不是大模型加载节点。
4. 这个版本没有增加 Barrier/Fence 节点；如果你后面需要更硬的“必须上一阶段完全结束才放行下一阶段”，可以在下一版继续做。

## 参考

ComfyUI 前端扩展机制支持导出 `WEB_DIRECTORY` 并用 `app.registerExtension(...)` 注册扩展。

ComfyUI 当前执行器会先获取 ready 节点，再调用 `ux_friendly_pick_node()` 选择下一个执行节点，因此补丁这个方法可以改变 ready 节点的挑选顺序。
