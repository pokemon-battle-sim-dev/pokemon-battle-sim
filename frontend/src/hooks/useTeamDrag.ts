// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import {
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

/**
 * Shared drag sensors for team building.
 *
 * - PointerSensor: activates after a 6px move so a plain click on the
 *   edit/remove buttons never starts a drag.
 * - TouchSensor: activates after a short hold (180ms) with 6px tolerance so
 *   page scrolling and taps do not accidentally start a drag, while still
 *   letting touch users reorder / drop.
 * - KeyboardSensor: accessibility fallback (focus a card, use Space/arrows).
 */
export function useTeamDragSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}
