// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export interface Hsv {
  hue: number;
  saturation: number;
  value: number;
}

export interface PickerNames {
  title: string;
  shade: string;
  hue: string;
  code: string;
}

export interface ColorPicker {
  button: HTMLButtonElement;
  panel: HTMLElement;
}

export function parseHex(text: string): string | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1]?.toLowerCase();
  if (!digits) return null;
  return `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
}

export function toHsv(hex: string): Hsv {
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];
  const value = Math.max(red, green, blue);
  const range = value - Math.min(red, green, blue);
  let hue = 0;
  if (range > 0) {
    if (value === red) hue = ((green - blue) / range + 6) % 6;
    else if (value === green) hue = (blue - red) / range + 2;
    else hue = (red - green) / range + 4;
  }
  return { hue: hue * 60, saturation: value === 0 ? 0 : range / value, value };
}

export function toHex({ hue, saturation, value }: Hsv): string {
  return `#${[5, 3, 1].map((offset) => {
    const place = (offset + hue / 60) % 6;
    const level = value - value * saturation * Math.max(0, Math.min(place, 4 - place, 1));
    return Math.round(level * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}

function limit(amount: number, max = 1): number {
  return Math.min(max, Math.max(0, amount));
}

export function moveWithKey({ hue, saturation, value }: Hsv, area: "shade" | "hue", key: string, far: boolean): Hsv | null {
  const sideways = Number(key === "ArrowRight") - Number(key === "ArrowLeft");
  const upward = Number(key === "ArrowUp") - Number(key === "ArrowDown");
  if (sideways === 0 && upward === 0) return null;
  const step = far ? 10 : 1;
  if (area === "hue") return { hue: limit(hue + (sideways + upward) * step, 360), saturation, value };
  return { hue, saturation: limit(saturation + sideways * step / 100), value: limit(value + upward * step / 100) };
}

export function pickerStyle(root: string): string {
  return `
    ${root} .oxalis-swatch { flex: none; box-sizing: border-box; width: 40px; height: 24px; padding: 0; border: 1px solid var(--input-border-default, #45464e); border-radius: 12px; }
    ${root} .oxalis-swatch:hover { filter: none; }
    ${root} .oxalis-picker { position-area: bottom span-left; position-try-fallbacks: flip-block; inset: auto; box-sizing: border-box; width: 254px; margin: 8px 0; padding: 16px; border: 1px solid var(--border-subtle, #3a3a41); border-radius: 8px; background: var(--background-surface-higher, #28282d); color: var(--text-default, #efeff0); box-shadow: 0 12px 24px rgba(0, 0, 0, .35); }
    ${root} .oxalis-picker:popover-open { display: flex; flex-direction: column; gap: 8px; }
    ${root} .oxalis-shade, ${root} .oxalis-hue { position: relative; touch-action: none; cursor: pointer; }
    ${root} .oxalis-shade { height: 150px; border-radius: 3px; background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent); }
    ${root} .oxalis-hue { height: 8px; margin: 4px 0; border-radius: 3px; background: linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00); }
    ${root} .oxalis-knob { position: absolute; box-sizing: border-box; transform: translate(-50%, -50%); pointer-events: none; }
    ${root} .oxalis-shade .oxalis-knob { width: 10px; height: 10px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 2px rgba(0, 0, 0, .6); }
    ${root} .oxalis-hue .oxalis-knob { top: 50%; width: 8px; height: 16px; border-radius: 3px; background: #fff; box-shadow: 0 0 2px rgba(0, 0, 0, .6); }
    ${root} .oxalis-code { display: flex; align-items: center; gap: 4px; margin-top: 8px; padding: 0 10px; border: 1px solid var(--input-border-default, #45464e); border-radius: 8px; background: var(--input-background-default, #1c1c1f); color: var(--text-subtle, #aaaab1); cursor: text; }
    ${root} .oxalis-code:focus-within { border-color: var(--text-link, #00b0f4); }
    ${root} .oxalis-code input[type="text"] { flex: 1; width: 0; min-width: 0; padding: 10px 0; border: 0; outline: none; background: none; font-size: 16px; }
  `;
}

function part(className: string, ...children: (Node | string)[]): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.append(...children);
  return element;
}

function slider(className: string, name: string): { area: HTMLElement; knob: HTMLElement } {
  const knob = part("oxalis-knob");
  const area = part(className, knob);
  area.tabIndex = 0;
  area.setAttribute("role", "slider");
  area.setAttribute("aria-label", name);
  return { area, knob };
}

export function showColor(button: HTMLButtonElement, color: string): void {
  button.value = color;
  button.style.background = color;
}

export function createColorPicker(names: PickerNames): ColorPicker {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "oxalis-swatch";
  button.setAttribute("aria-haspopup", "dialog");

  const shade = slider("oxalis-shade", names.shade);
  const hue = slider("oxalis-hue", names.hue);
  hue.area.setAttribute("aria-valuemin", "0");
  hue.area.setAttribute("aria-valuemax", "360");
  const code = document.createElement("input");
  code.type = "text";
  code.maxLength = 7;
  code.spellcheck = false;
  code.setAttribute("aria-label", names.code);
  const codeRow = document.createElement("label");
  codeRow.className = "oxalis-code";
  codeRow.append("#", code);

  const panel = part("oxalis-picker", shade.area, hue.area, codeRow);
  panel.popover = "auto";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", names.title);
  button.popoverTargetElement = panel;

  let color: Hsv = { hue: 0, saturation: 0, value: 0 };
  let saved = "";

  const draw = (): void => {
    const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;
    shade.area.style.backgroundColor = `hsl(${color.hue} 100% 50%)`;
    shade.knob.style.left = percent(color.saturation);
    shade.knob.style.top = percent(1 - color.value);
    shade.area.setAttribute("aria-valuenow", String(Math.round(color.saturation * 100)));
    shade.area.setAttribute("aria-valuetext", `${percent(color.saturation)}, ${percent(color.value)}`);
    hue.knob.style.left = percent(color.hue / 360);
    hue.area.setAttribute("aria-valuenow", String(Math.round(color.hue)));
  };
  const choose = (next: Hsv, hex = toHex(next)): void => {
    color = next;
    showColor(button, hex);
    draw();
    button.dispatchEvent(new Event("input"));
  };
  const commit = (): void => {
    if (button.value === saved) return;
    saved = button.value;
    button.dispatchEvent(new Event("change"));
  };
  const showCode = (): void => { code.value = button.value.slice(1); };

  const follow = (area: HTMLElement, name: "shade" | "hue", at: (x: number, y: number) => Hsv): void => {
    const move = (event: PointerEvent): void => {
      const { left, top, width, height } = area.getBoundingClientRect();
      choose(at(limit((event.clientX - left) / width), limit((event.clientY - top) / height)));
      showCode();
    };
    area.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      area.setPointerCapture(event.pointerId);
      move(event);
    });
    area.addEventListener("pointermove", (event) => { if (area.hasPointerCapture(event.pointerId)) move(event); });
    area.addEventListener("lostpointercapture", commit);
    area.addEventListener("keydown", (event) => {
      const next = moveWithKey(color, name, event.key, event.shiftKey);
      if (!next) return;
      event.preventDefault();
      choose(next);
      showCode();
    });
    area.addEventListener("keyup", commit);
  };
  follow(shade.area, "shade", (x, y) => ({ hue: color.hue, saturation: x, value: 1 - y }));
  follow(hue.area, "hue", (x) => ({ ...color, hue: x * 360 }));

  code.addEventListener("input", () => {
    const hex = code.value.length >= 6 ? parseHex(code.value) : null;
    if (hex) choose(toHsv(hex), hex);
  });
  code.addEventListener("change", () => {
    const hex = parseHex(code.value);
    if (hex && hex !== button.value) choose(toHsv(hex), hex);
    showCode();
    commit();
  });

  const closeWithEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    panel.hidePopover();
  };
  panel.addEventListener("beforetoggle", (event) => {
    if (event.newState === "open") {
      saved = button.value;
      color = toHsv(saved);
      draw();
      showCode();
      window.addEventListener("keydown", closeWithEscape, true);
    } else {
      window.removeEventListener("keydown", closeWithEscape, true);
      commit();
    }
  });
  panel.addEventListener("toggle", (event) => { if (event.newState === "open") shade.area.focus({ preventScroll: true }); });
  return { button, panel };
}
