import { app } from "../../scripts/app.js";

const EXTENSION_NAME = "phase.scheduler";
const PROP_KEY = "phase_scheduler";
const BASE_TITLE_KEY = "phase_scheduler_base_title";
const PREFIX_RE = /^\s*\[\s*P(?:HASE)?\s*:?\s*(-?\d+)\s*(?:\|\s*#\s*(-?\d+))?\s*\]\s*(.*)$/i;

function ensureProps(node) {
  node.properties = node.properties || {};
  node.properties[PROP_KEY] = node.properties[PROP_KEY] || {};
  return node.properties[PROP_KEY];
}

function getStored(node) {
  node.properties = node.properties || {};
  return node.properties[PROP_KEY] || {};
}

function parseIntOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

function stripPrefix(title) {
  if (!title) return "";
  const m = String(title).match(PREFIX_RE);
  return m ? (m[3] || "") : String(title);
}

function currentNodeTitle(node) {
  return String(node.title || node.comfyClass || node.type || "Node");
}

function getBaseTitle(node) {
  node.properties = node.properties || {};
  if (node.properties[BASE_TITLE_KEY]) return node.properties[BASE_TITLE_KEY];
  const stripped = stripPrefix(currentNodeTitle(node));
  node.properties[BASE_TITLE_KEY] = stripped;
  return stripped;
}

function formatTitle(node) {
  const cfg = getStored(node);
  const base = getBaseTitle(node);
  const phase = parseIntOrNull(cfg.phase);
  const priority = parseIntOrNull(cfg.priority);

  if (phase === null && priority === null) {
    return base;
  }

  if (phase !== null && priority !== null) {
    return `[P${phase}|#${priority}] ${base}`;
  }
  if (phase !== null) {
    return `[P${phase}] ${base}`;
  }
  return `[#${priority}] ${base}`;
}

function applyNodeTitle(node) {
  node.title = formatTitle(node);
}

function markDirty() {
  try {
    app.graph?.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);
  } catch (_) {}
}

function saveNode(node) {
  applyNodeTitle(node);
  markDirty();
}

function setPhase(node, phaseValue) {
  const cfg = ensureProps(node);
  const phase = parseIntOrNull(phaseValue);
  if (phase === null) {
    delete cfg.phase;
  } else {
    cfg.phase = phase;
  }
  saveNode(node);
}

function setPriority(node, priorityValue) {
  const cfg = ensureProps(node);
  const priority = parseIntOrNull(priorityValue);
  if (priority === null) {
    delete cfg.priority;
  } else {
    cfg.priority = priority;
  }
  saveNode(node);
}

function clearScheduler(node) {
  if (!node.properties) node.properties = {};
  delete node.properties[PROP_KEY];
  const base = getBaseTitle(node);
  node.title = base;
  markDirty();
}

function getSelectedNodes() {
  const nodes = [];

  const selectedItems = app.canvas?.selectedItems;
  if (selectedItems && selectedItems.size) {
    for (const item of selectedItems.values()) {
      if (item && typeof item === "object" && (item.graph || item.inputs || item.outputs)) {
        nodes.push(item);
      }
    }
  }

  if (nodes.length === 0 && app.canvas?.selected_nodes) {
    for (const node of Object.values(app.canvas.selected_nodes)) {
      if (node) nodes.push(node);
    }
  }

  if (nodes.length === 0 && app.graph?._nodes?.length) {
    for (const node of app.graph._nodes) {
      if (node?.selected) nodes.push(node);
    }
  }

  return [...new Set(nodes)];
}

function promptForInteger(message, currentValue = "") {
  const raw = window.prompt(message, currentValue === null || currentValue === undefined ? "" : String(currentValue));
  if (raw === null) return { cancelled: true, value: null };
  const trimmed = String(raw).trim();
  if (trimmed === "") return { cancelled: false, value: null };
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    window.alert("请输入整数，或留空清除。");
    return { cancelled: true, value: null };
  }
  return { cancelled: false, value: parsed };
}

function assignSequentialPriority(nodes, start = 10, step = 10) {
  let current = start;
  const sorted = [...nodes].sort((a, b) => {
    const ai = Number.parseInt(a.id, 10);
    const bi = Number.parseInt(b.id, 10);
    if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
    return String(a.id).localeCompare(String(b.id));
  });

  for (const node of sorted) {
    const cfg = ensureProps(node);
    cfg.priority = current;
    saveNode(node);
    current += step;
  }
}

function initializeMissingPhasesByNodeId(nodes) {
  const sorted = [...nodes].sort((a, b) => {
    const ai = Number.parseInt(a.id, 10);
    const bi = Number.parseInt(b.id, 10);
    if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
    return String(a.id).localeCompare(String(b.id));
  });

  let phase = 1;
  for (const node of sorted) {
    const cfg = ensureProps(node);
    if (parseIntOrNull(cfg.phase) === null) {
      cfg.phase = phase;
      saveNode(node);
      phase += 1;
    }
  }
}

function migrateBaseTitle(node) {
  if (!node) return;
  node.properties = node.properties || {};
  if (!node.properties[BASE_TITLE_KEY]) {
    node.properties[BASE_TITLE_KEY] = stripPrefix(currentNodeTitle(node));
  }
  applyNodeTitle(node);
}

app.registerExtension({
  name: EXTENSION_NAME,

  async setup() {
    for (const node of app.graph?._nodes || []) {
      migrateBaseTitle(node);
    }
    markDirty();
  },

  loadedGraphNode(node) {
    migrateBaseTitle(node);
  },

  nodeCreated(node) {
    migrateBaseTitle(node);
  },

  getNodeMenuItems(node) {
    const cfg = getStored(node);
    const items = [];

    items.push(null);
    items.push({
      content: `Phase Scheduler / 设置阶段 (${cfg.phase ?? "未设"})`,
      callback: () => {
        const result = promptForInteger("输入执行阶段 phase。留空表示清除。", cfg.phase);
        if (!result.cancelled) setPhase(node, result.value);
      },
    });

    items.push({
      content: `Phase Scheduler / 设置组内顺序 (${cfg.priority ?? "未设"})`,
      callback: () => {
        const result = promptForInteger("输入阶段内顺序 priority。留空表示清除。", cfg.priority);
        if (!result.cancelled) setPriority(node, result.value);
      },
    });

    items.push({
      content: "Phase Scheduler / 清除本节点设置",
      callback: () => clearScheduler(node),
    });

    return items;
  },

  getCanvasMenuItems() {
    const selected = getSelectedNodes();
    if (!selected.length) return [];

    return [
      null,
      {
        content: `Phase Scheduler / 选中 ${selected.length} 个节点：设为同一阶段`,
        callback: () => {
          const result = promptForInteger("给选中的节点统一设置 phase。留空取消。", "1");
          if (result.cancelled || result.value === null) return;
          for (const node of selected) setPhase(node, result.value);
        },
      },
      {
        content: `Phase Scheduler / 选中 ${selected.length} 个节点：按 ID 自动编组内顺序`,
        callback: () => assignSequentialPriority(selected, 10, 10),
      },
      {
        content: `Phase Scheduler / 选中 ${selected.length} 个节点：清除设置`,
        callback: () => {
          for (const node of selected) clearScheduler(node);
        },
      },
      {
        content: `Phase Scheduler / 全图：给未设置阶段的节点按 ID 依次填 phase`,
        callback: () => initializeMissingPhasesByNodeId(app.graph?._nodes || []),
      },
    ];
  },
});
