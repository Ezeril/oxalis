// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export const TAG = "[Oxalis]";

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

const sent = new Set<string>();
let listener: (() => void) | null = null;

export async function invokeOxalis(command: string, args?: Record<string, unknown>): Promise<unknown> {
  const internals = typeof window === "undefined" ? undefined
    : (window as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  if (typeof internals?.invoke !== "function") throw new Error("commandes Tauri absentes");
  return internals.invoke(command, args);
}

export function onProblem(run: () => void): void {
  listener = run;
}

export function reason(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(/"[^"]*"?/g, "\"…\"");
}

function record(message: string, error: unknown, serious: boolean): void {
  const line = error === undefined ? message : `${message} : ${reason(error)}`;
  if (sent.has(line)) return;
  sent.add(line);
  invokeOxalis("log_problem", { message: line, serious }).then(() => {
    if (serious) listener?.();
  }, () => {});
}

export function warn(message: string, error?: unknown): void {
  console.warn(`${TAG} ${message}`, ...(error === undefined ? [] : [error]));
  record(message, error, false);
}

export function fail(message: string, error?: unknown): void {
  console.error(`${TAG} ${message}`, ...(error === undefined ? [] : [error]));
  record(message, error, true);
}
