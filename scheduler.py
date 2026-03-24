from __future__ import annotations

import re
from typing import Any, Tuple

_PATCHED = False
_PREFIX_RE = re.compile(
    r"^\s*\[\s*P(?:HASE)?\s*:?\s*(-?\d+)\s*(?:\|\s*#\s*(-?\d+))?\s*\]\s*(.*)$",
    re.IGNORECASE,
)


def _safe_int(value: Any, default: int | None = None) -> int | None:
    try:
        if value is None or value == "":
            return default
        return int(value)
    except Exception:
        return default


def _extract_scheduler_meta(node_info: dict[str, Any]) -> tuple[int, int]:
    """
    Read phase / priority from several possible places, ordered by reliability.

    Preferred sources:
    1. _phase_scheduler dict on prompt node (future-compatible if frontend ever preserves it)
    2. _meta.phase_scheduler dict
    3. _meta.title prefix like: [P2|#10] KSampler
    4. Fallback defaults phase=0, priority=none
    """
    phase = 0
    priority = None

    raw = node_info.get("_phase_scheduler")
    if isinstance(raw, dict):
        phase = _safe_int(raw.get("phase"), phase) or 0
        priority = _safe_int(raw.get("priority"), priority)
        return phase, priority if priority is not None else 1_000_000_000

    meta = node_info.get("_meta") or {}
    if isinstance(meta, dict):
        sched = meta.get("phase_scheduler")
        if isinstance(sched, dict):
            phase = _safe_int(sched.get("phase"), phase) or 0
            priority = _safe_int(sched.get("priority"), priority)
            return phase, priority if priority is not None else 1_000_000_000

        title = meta.get("title")
        if isinstance(title, str):
            m = _PREFIX_RE.match(title)
            if m:
                phase = _safe_int(m.group(1), 0) or 0
                priority = _safe_int(m.group(2), None)
                return phase, priority if priority is not None else 1_000_000_000

    return phase, priority if priority is not None else 1_000_000_000


def _node_sort_key(self: Any, node_id: Any) -> Tuple[int, int, int, str]:
    node_info = self.dynprompt.get_node(node_id)
    phase, priority = _extract_scheduler_meta(node_info)

    # Prefer nodes that have an explicit priority within the same phase.
    has_explicit_priority = 0 if priority != 1_000_000_000 else 1

    node_id_str = str(node_id)
    node_id_int = _safe_int(node_id, None)
    if node_id_int is None:
        node_id_int = 2_147_483_647

    return (phase, has_explicit_priority, priority, node_id_int, node_id_str)


def _patched_ux_friendly_pick_node(self: Any, node_list: list[Any]) -> Any:
    """
    Memory-friendly scheduler:
    choose the ready node with the smallest (phase, priority, id).

    This intentionally overrides ComfyUI's default UX-biased heuristics because
    the goal of this plugin is to reduce premature model loading across branches.
    """
    return min(node_list, key=lambda node_id: _node_sort_key(self, node_id))


def enable_patch() -> bool:
    global _PATCHED
    if _PATCHED:
        return True

    try:
        from comfy_execution.graph import ExecutionList
    except Exception:
        return False

    current = getattr(ExecutionList, "ux_friendly_pick_node", None)
    if current is None:
        return False

    # Keep a handle for debugging / rollback if needed.
    if not hasattr(ExecutionList, "_phase_scheduler_original_ux_friendly_pick_node"):
        ExecutionList._phase_scheduler_original_ux_friendly_pick_node = current

    ExecutionList.ux_friendly_pick_node = _patched_ux_friendly_pick_node
    _PATCHED = True
    return True
