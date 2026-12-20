import { describe, expect, it } from 'vitest';
import {
  computeResizedDimensions,
  computeVirtualScreenBounds,
  mapModelPointToLogical,
  mapModelPointToVirtualDesktop,
  type CaptureMetadata,
  type DisplayMetrics
} from '../electron/windows/coordinateMapper';

describe('coordinateMapper', () => {
  it('resizes capture to max 1280px on the largest side while preserving aspect ratio', () => {
    expect(computeResizedDimensions(2560, 1440)).toEqual({ width: 1280, height: 720 });
    expect(computeResizedDimensions(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(computeResizedDimensions(1080, 1920)).toEqual({ width: 720, height: 1280 });
    // Does not upscale smaller images
    expect(computeResizedDimensions(1024, 768)).toEqual({ width: 1024, height: 768 });
  });

  it('maps model coordinates to logical display coordinates on a scaled primary monitor', () => {
    const capture: CaptureMetadata = {
      displayId: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1.5,
      imageWidth: 1280,
      imageHeight: 720
    };

    expect(mapModelPointToLogical(640, 360, capture)).toEqual({ x: 960, y: 540 });
    expect(mapModelPointToLogical(0, 0, capture)).toEqual({ x: 0, y: 0 });
    expect(mapModelPointToLogical(1280, 720, capture)).toEqual({ x: 1920, y: 1080 });
  });

  it('maps model coordinates on a secondary monitor with negative X offset and 150% DPI scaling to virtual desktop (0..65535)', () => {
    // Primary monitor: 1920x1080 @ 100% at (0,0) -> physical (0, 0, 1920, 1080)
    // Secondary monitor (left): 1280x720 logical @ 150% at (-1280, 0) -> physical (-1920, 0, 1920, 1080)
    const displays: DisplayMetrics[] = [
      {
        id: 1,
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
        scaleFactor: 1,
        physicalBounds: { x: 0, y: 0, width: 1920, height: 1080 }
      },
      {
        id: 2,
        bounds: { x: -1280, y: 0, width: 1280, height: 720 },
        scaleFactor: 1.5,
        physicalBounds: { x: -1920, y: 0, width: 1920, height: 1080 }
      }
    ];

    const virtualScreen = computeVirtualScreenBounds(displays);
    expect(virtualScreen).toEqual({ x: -1920, y: 0, width: 3840, height: 1080 });

    const capture: CaptureMetadata = {
      displayId: 2,
      bounds: { x: -1280, y: 0, width: 1280, height: 720 },
      scaleFactor: 1.5,
      imageWidth: 1280,
      imageHeight: 720,
      physicalBounds: { x: -1920, y: 0, width: 1920, height: 1080 }
    };

    // Top-left of secondary monitor -> physical (-1920, 0) -> virtual (0, 0)
    expect(mapModelPointToVirtualDesktop(0, 0, capture, virtualScreen)).toEqual({
      logicalX: -1280,
      logicalY: 0,
      physicalX: -1920,
      physicalY: 0,
      absX: 0,
      absY: 0
    });

    // Center of secondary monitor -> physical (-960, 540) -> ~25% of 3840 width, 50% of 1080 height
    const center = mapModelPointToVirtualDesktop(640, 360, capture, virtualScreen);
    expect(center.logicalX).toBe(-640);
    expect(center.logicalY).toBe(360);
    expect(center.physicalX).toBe(-960);
    expect(center.physicalY).toBe(540);
    expect(center.absX).toBe(Math.round((960 / 3839) * 65535));
    expect(center.absY).toBe(Math.round((540 / 1079) * 65535));
  });

  it('clamps out-of-range model coordinates to capture bounds and virtual desktop range', () => {
    const capture: CaptureMetadata = {
      displayId: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      scaleFactor: 1,
      imageWidth: 1280,
      imageHeight: 720,
      physicalBounds: { x: 0, y: 0, width: 1920, height: 1080 }
    };
    const virtualScreen = { x: 0, y: 0, width: 1920, height: 1080 };

    const clampedLow = mapModelPointToVirtualDesktop(-50, -10, capture, virtualScreen);
    expect(clampedLow.absX).toBe(0);
    expect(clampedLow.absY).toBe(0);

    const clampedHigh = mapModelPointToVirtualDesktop(9999, 9999, capture, virtualScreen);
    expect(clampedHigh.absX).toBe(65535);
    expect(clampedHigh.absY).toBe(65535);
  });
});
