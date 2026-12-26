// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type Resolution = "720" | "1080" | "1440" | "source";
export type FrameRate = 15 | 30 | 60;

export interface ShareChoice {
  resolution: Resolution;
  fps: FrameRate;
  audio: boolean;
}

export const DEFAULT_CHOICE: ShareChoice = { resolution: "1080", fps: 30, audio: true };

export const RESOLUTIONS: readonly { value: Resolution; label?: string }[] = [
  { value: "720", label: "720p" },
  { value: "1080", label: "1080p" },
  { value: "1440", label: "1440p" },
  { value: "source" },
];

export const FRAME_RATES: readonly FrameRate[] = [15, 30, 60];

const HEIGHTS: Record<Exclude<Resolution, "source">, number> = {
  "720": 720,
  "1080": 1080,
  "1440": 1440,
};

export function parseChoice(resolution: string, fps: string, audio: boolean): ShareChoice {
  const r = RESOLUTIONS.find((x) => x.value === resolution)?.value ?? DEFAULT_CHOICE.resolution;
  const n = Number(fps);
  const f = (FRAME_RATES as readonly number[]).includes(n) ? (n as FrameRate) : DEFAULT_CHOICE.fps;
  return { resolution: r, fps: f, audio };
}

export function buildConstraints(
  original: DisplayMediaStreamOptions | undefined,
  choice: ShareChoice,
): DisplayMediaStreamOptions {
  const video: MediaTrackConstraints =
    original && typeof original.video === "object" ? { ...original.video } : {};
  delete video.width;
  delete video.height;
  if (choice.resolution !== "source") {
    const h = HEIGHTS[choice.resolution];
    video.height = { ideal: h, max: h };
  }
  video.frameRate = { ideal: choice.fps, max: choice.fps };

  let audio: boolean | MediaTrackConstraints = false;
  if (choice.audio) {
    audio = original && typeof original.audio === "object" ? original.audio : true;
  }

  return {
    ...original,
    video,
    audio,
    systemAudio: choice.audio ? "include" : "exclude",
  } as DisplayMediaStreamOptions;
}
