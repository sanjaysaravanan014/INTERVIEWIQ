import type { VideoPresentationTelemetry } from '../../src/types.ts';

export interface ValidatedVideoPayload {
  frames: { mimeType: string; base64Data: string; dataUrl: string }[];
  telemetry: VideoPresentationTelemetry;
}

const DATA_URL_REGEX = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export function validateVideoFrames(
  rawFrames?: string[],
  rawTelemetry?: VideoPresentationTelemetry
): ValidatedVideoPayload {
  const frames: ValidatedVideoPayload['frames'] = [];

  if (Array.isArray(rawFrames)) {
    for (const item of rawFrames.slice(0, 2)) {
      if (typeof item !== 'string' || item.length > 1_500_000) continue;
      const match = item.match(DATA_URL_REGEX);
      if (!match) continue;
      frames.push({
        mimeType: match[1],
        base64Data: match[2],
        dataUrl: item,
      });
    }
  }

  return {
    frames,
    telemetry: {
      frameCount: frames.length,
      faceVisibleRatio:
        typeof rawTelemetry?.faceVisibleRatio === 'number'
          ? Math.max(0, Math.min(1, Number(rawTelemetry.faceVisibleRatio.toFixed(2))))
          : undefined,
      brightnessLevel:
        rawTelemetry?.brightnessLevel === 'low' ||
        rawTelemetry?.brightnessLevel === 'balanced' ||
        rawTelemetry?.brightnessLevel === 'bright'
          ? rawTelemetry.brightnessLevel
          : undefined,
      cameraResolution:
        typeof rawTelemetry?.cameraResolution === 'string'
          ? rawTelemetry.cameraResolution.slice(0, 32)
          : undefined,
    },
  };
}
