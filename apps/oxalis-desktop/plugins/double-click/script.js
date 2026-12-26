// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

const IGNORED = 'a, button, input, textarea, select, img, video, audio, pre, code, [role="button"], [role="link"], [role="textbox"], [contenteditable="true"]';

const press = (message, key, shiftKey) =>
  !message.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));

document.addEventListener("dblclick", (event) => {
  if (event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey) return;
  if (!(event.target instanceof Element) || event.target.closest(IGNORED)) return;
  const message = event.target.closest('li[id^="chat-messages-"]')?.querySelector(':scope > [role="article"]');
  if (!message?.contains(event.target)) return;
  if (press(message, "e", false) || press(message, "r", event.shiftKey)) {
    getSelection()?.removeAllRanges();
  }
});
