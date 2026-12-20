export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayMetrics {
  id: number;
  bounds: RectBounds;
  scaleFactor: number;
  physicalBounds?: RectBounds;
}

export interface CaptureMetadata {
  displayId: number;
  bounds: RectBounds;
  scaleFactor: number;
  imageWidth: number;
  imageHeight: number;
  physicalBounds?: RectBounds;
}

export interface MappedVirtualDesktopPoint {
  logicalX: number;
  logicalY: number;
  physicalX: number;
  physicalY: number;
  absX: number;
  absY: number;
}

export const MAX_CAPTURE_DIMENSION = 1280;
export const VIRTUAL_DESKTOP_MAX = 65535;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes resized dimensions with the largest side capped at `maxDimension`
 * while preserving aspect ratio and never upscaling smaller images.
 */
export function computeResizedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDimension: number = MAX_CAPTURE_DIMENSION
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new Error(`Invalid source dimensions: ${srcWidth}x${srcHeight}`);
  }
  const largest = Math.max(srcWidth, srcHeight);
  if (largest <= maxDimension) {
    return { width: Math.round(srcWidth), height: Math.round(srcHeight) };
  }
  const scale = maxDimension / largest;
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale))
  };
}

/**
 * Resolves physical pixel bounds for a display or capture metadata.
 */
export function resolvePhysicalBounds(metrics: {
  bounds: RectBounds;
  scaleFactor: number;
  physicalBounds?: RectBounds;
}): RectBounds {
  if (metrics.physicalBounds) {
    return metrics.physicalBounds;
  }
  const factor = metrics.scaleFactor > 0 ? metrics.scaleFactor : 1;
  return {
    x: Math.round(metrics.bounds.x * factor),
    y: Math.round(metrics.bounds.y * factor),
    width: Math.round(metrics.bounds.width * factor),
    height: Math.round(metrics.bounds.height * factor)
  };
}

/**
 * Computes the bounding rectangle of the physical virtual desktop across all displays.
 */
export function computeVirtualScreenBounds(displays: DisplayMetrics[]): RectBounds {
  if (displays.length === 0) {
    throw new Error('At least one display is required to compute virtual screen bounds.');
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const display of displays) {
    const phys = resolvePhysicalBounds(display);
    minX = Math.min(minX, phys.x);
    minY = Math.min(minY, phys.y);
    maxX = Math.max(maxX, phys.x + phys.width);
    maxY = Math.max(maxY, phys.y + phys.height);
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  };
}

/**
 * Converts a model `(x, y)` point in resized capture image space to logical display coordinates.
 */
export function mapModelPointToLogical(
  modelX: number,
  modelY: number,
  capture: CaptureMetadata
): { x: number; y: number } {
  const safeImageWidth = Math.max(1, capture.imageWidth);
  const safeImageHeight = Math.max(1, capture.imageHeight);
  const clampedX = clamp(modelX, 0, safeImageWidth);
  const clampedY = clamp(modelY, 0, safeImageHeight);

  return {
    x: Math.round(capture.bounds.x + (clampedX / safeImageWidth) * capture.bounds.width),
    y: Math.round(capture.bounds.y + (clampedY / safeImageHeight) * capture.bounds.height)
  };
}

/**
 * Converts a model `(x, y)` point in resized capture image space -> logical display
 * coordinates -> physical virtual desktop absolute coordinates (0..65535 for
 * `SendInput` with `MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK`).
 */
export function mapModelPointToVirtualDesktop(
  modelX: number,
  modelY: number,
  capture: CaptureMetadata,
  virtualScreen: RectBounds
): MappedVirtualDesktopPoint {
  const safeImageWidth = Math.max(1, capture.imageWidth);
  const safeImageHeight = Math.max(1, capture.imageHeight);
  const clampedX = clamp(modelX, 0, safeImageWidth);
  const clampedY = clamp(modelY, 0, safeImageHeight);

  const logical = mapModelPointToLogical(clampedX, clampedY, capture);
  const physicalBounds = resolvePhysicalBounds(capture);

  const physicalX = Math.round(
    physicalBounds.x + (clampedX / safeImageWidth) * physicalBounds.width
  );
  const physicalY = Math.round(
    physicalBounds.y + (clampedY / safeImageHeight) * physicalBounds.height
  );

  const spanX = Math.max(1, virtualScreen.width - 1);
  const spanY = Math.max(1, virtualScreen.height - 1);

  const absX = clamp(
    Math.round(((physicalX - virtualScreen.x) / spanX) * VIRTUAL_DESKTOP_MAX),
    0,
    VIRTUAL_DESKTOP_MAX
  );
  const absY = clamp(
    Math.round(((physicalY - virtualScreen.y) / spanY) * VIRTUAL_DESKTOP_MAX),
    0,
    VIRTUAL_DESKTOP_MAX
  );

  return {
    logicalX: logical.x,
    logicalY: logical.y,
    physicalX,
    physicalY,
    absX,
    absY
  };
}
