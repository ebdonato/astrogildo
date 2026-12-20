export interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayBounds {
  id: number;
  workArea: WorkArea;
}

export interface MascotSize {
  width: number;
  height: number;
}

export interface MascotPosition {
  x: number;
  y: number;
  displayId: number;
}

const DEFAULT_MARGIN_PX = 24;

function clampNumber(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }
  return Math.min(Math.max(value, min), max);
}

/**
 * Resolves which active display contains the center of the MascotWindow,
 * falling back to the first display if none contains it directly.
 */
export function resolveDisplayForPoint(
  x: number,
  y: number,
  mascotSize: MascotSize,
  displays: readonly DisplayBounds[]
): DisplayBounds | undefined {
  if (displays.length === 0) {
    return undefined;
  }

  const centerX = x + mascotSize.width / 2;
  const centerY = y + mascotSize.height / 2;

  const matching = displays.find(({ workArea }) => {
    return (
      centerX >= workArea.x &&
      centerX < workArea.x + workArea.width &&
      centerY >= workArea.y &&
      centerY < workArea.y + workArea.height
    );
  });

  if (matching) {
    return matching;
  }

  // Fallback to the nearest display center if dragged slightly outside all workAreas
  let nearest = displays[0];
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const display of displays) {
    const dx = centerX - (display.workArea.x + display.workArea.width / 2);
    const dy = centerY - (display.workArea.y + display.workArea.height / 2);
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      nearest = display;
    }
  }
  return nearest;
}

/**
 * Clamps saved or default MascotWindow coordinates inside an active display's workArea.
 */
export function clampMascotPosition(
  saved: MascotPosition | null,
  displays: readonly DisplayBounds[],
  mascotSize: MascotSize
): MascotPosition {
  if (displays.length === 0) {
    return { x: 0, y: 0, displayId: 0 };
  }

  const targetDisplay =
    (saved ? displays.find((d) => d.id === saved.displayId) : undefined) ?? displays[0];

  const { workArea } = targetDisplay;
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - mascotSize.width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - mascotSize.height);

  const rawX = saved ? saved.x : workArea.x + workArea.width - mascotSize.width - DEFAULT_MARGIN_PX;
  const rawY = saved ? saved.y : workArea.y + workArea.height - mascotSize.height - DEFAULT_MARGIN_PX;

  return {
    x: Math.round(clampNumber(rawX, workArea.x, maxX)),
    y: Math.round(clampNumber(rawY, workArea.y, maxY)),
    displayId: targetDisplay.id
  };
}
