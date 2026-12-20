import { describe, expect, it } from 'vitest';
import {
  clampMascotPosition,
  resolveDisplayForPoint,
  type DisplayBounds
} from '../electron/windows/displayClamp';

const PRIMARY_DISPLAY: DisplayBounds = {
  id: 1,
  workArea: { x: 0, y: 0, width: 1920, height: 1040 }
};

const SECONDARY_DISPLAY: DisplayBounds = {
  id: 2,
  workArea: { x: 1920, y: 0, width: 2560, height: 1400 }
};

const MASCOT_SIZE = { width: 220, height: 260 };

describe('displayClamp', () => {
  it('places mascot at bottom-right of primary display with 24px margin when no position is saved', () => {
    const pos = clampMascotPosition(null, [PRIMARY_DISPLAY], MASCOT_SIZE);

    expect(pos).toEqual({
      x: 1920 - 220 - 24,
      y: 1040 - 260 - 24,
      displayId: 1
    });
  });

  it('preserves valid saved coordinates on the secondary monitor', () => {
    const saved = { x: 2400, y: 300, displayId: 2 };
    const pos = clampMascotPosition(saved, [PRIMARY_DISPLAY, SECONDARY_DISPLAY], MASCOT_SIZE);

    expect(pos).toEqual(saved);
  });

  it('clamps out-of-bounds coordinates back inside the active display workArea after DPI scale change', () => {
    // Suppose secondary monitor scaled up (logical workArea shrank from 2560x1400 to 1280x700)
    const scaledSecondary: DisplayBounds = {
      id: 2,
      workArea: { x: 1920, y: 0, width: 1280, height: 700 }
    };
    const saved = { x: 3100, y: 650, displayId: 2 };

    const pos = clampMascotPosition(saved, [PRIMARY_DISPLAY, scaledSecondary], MASCOT_SIZE);

    expect(pos).toEqual({
      x: 1920 + 1280 - 220,
      y: 0 + 700 - 260,
      displayId: 2
    });
  });

  it('falls back to primary display and clamps when saved displayId is disconnected', () => {
    const saved = { x: 2400, y: 300, displayId: 2 };

    const pos = clampMascotPosition(saved, [PRIMARY_DISPLAY], MASCOT_SIZE);

    expect(pos).toEqual({
      x: 1920 - 220,
      y: 300,
      displayId: 1
    });
  });

  it('resolves the display containing the mascot center point', () => {
    const display = resolveDisplayForPoint(
      2100,
      200,
      MASCOT_SIZE,
      [PRIMARY_DISPLAY, SECONDARY_DISPLAY]
    );

    expect(display?.id).toBe(2);
  });
});
