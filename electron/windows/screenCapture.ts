import { desktopCapturer, screen, type Display } from 'electron';
import type { ScreenCapturePayload } from './ComputerUseBridge';
import {
  computeResizedDimensions,
  computeVirtualScreenBounds,
  resolvePhysicalBounds,
  type DisplayMetrics,
  type RectBounds
} from './coordinateMapper';

function toDisplayMetrics(display: Display): DisplayMetrics {
  let physicalBounds: RectBounds | undefined;
  try {
    if (typeof screen.dipToScreenRect === 'function') {
      physicalBounds = screen.dipToScreenRect(null, display.bounds);
    }
  } catch {
    physicalBounds = undefined;
  }

  return {
    id: display.id,
    bounds: { ...display.bounds },
    scaleFactor: display.scaleFactor,
    physicalBounds:
      physicalBounds ??
      resolvePhysicalBounds({
        bounds: display.bounds,
        scaleFactor: display.scaleFactor
      })
  };
}

/**
 * Captures the target (or cursor-focused) Windows display using Electron `desktopCapturer`,
 * resizing the image to at most 1280px on the largest side while preserving aspect ratio
 * and returning DPI-aware capture metadata + physical virtual desktop bounds.
 */
export async function captureDisplayForComputerUse(
  displayId?: number
): Promise<ScreenCapturePayload> {
  const allDisplays = screen.getAllDisplays();
  if (allDisplays.length === 0) {
    throw new Error('No displays detected for screen capture.');
  }

  const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const targetDisplay =
    (typeof displayId === 'number'
      ? allDisplays.find((d) => d.id === displayId)
      : undefined) ?? cursorDisplay ?? allDisplays[0];

  const displayMetricsList = allDisplays.map(toDisplayMetrics);
  const targetMetrics =
    displayMetricsList.find((d) => d.id === targetDisplay.id) ?? displayMetricsList[0];

  const physicalWidth = targetMetrics.physicalBounds?.width ?? targetDisplay.bounds.width;
  const physicalHeight = targetMetrics.physicalBounds?.height ?? targetDisplay.bounds.height;
  const resized = computeResizedDimensions(physicalWidth, physicalHeight);

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: resized
  });

  if (sources.length === 0) {
    throw new Error('desktopCapturer returned no screen sources.');
  }

  const matchedSource =
    sources.find((src) => src.display_id === String(targetDisplay.id)) ?? sources[0];

  const thumbnail = matchedSource.thumbnail;
  const thumbSize = thumbnail.getSize();
  const finalSize = computeResizedDimensions(thumbSize.width, thumbSize.height);
  const finalImage =
    thumbSize.width !== finalSize.width || thumbSize.height !== finalSize.height
      ? thumbnail.resize({ width: finalSize.width, height: finalSize.height, quality: 'good' })
      : thumbnail;

  const actualSize = finalImage.getSize();
  const pngBuffer = finalImage.toPNG();

  return {
    imageBase64: pngBuffer.toString('base64'),
    mimeType: 'image/png',
    metadata: {
      displayId: targetDisplay.id,
      bounds: { ...targetDisplay.bounds },
      scaleFactor: targetDisplay.scaleFactor,
      imageWidth: actualSize.width,
      imageHeight: actualSize.height,
      physicalBounds: targetMetrics.physicalBounds
    },
    virtualScreen: computeVirtualScreenBounds(displayMetricsList)
  };
}
