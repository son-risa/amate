const CONFIRM_GRACE_MS = 50;
const COMPOSITION_MAX_MS = 30_000;

let startedAt = Number.NEGATIVE_INFINITY;
let endedAt = Number.NEGATIVE_INFINITY;
let composingIn: EventTarget | null = null;

export function compositionStarted(now: number = Date.now(), target: EventTarget | null = null): void {
  startedAt = now;
  composingIn = target;
}

export function compositionEnded(now: number = Date.now()): void {
  startedAt = Number.NEGATIVE_INFINITY;
  composingIn = null;
  endedAt = now;
}

function latchHolds(e: KeyboardEvent, now: number): boolean {
  if (now - startedAt >= COMPOSITION_MAX_MS) return false;
  if (composingIn === null) return true;
  return e.target === composingIn;
}

export function isComposing(e: KeyboardEvent, now: number = Date.now()): boolean {
  if (e.isComposing === true) return true;
  if (latchHolds(e, now)) return true;
  return now - endedAt < CONFIRM_GRACE_MS;
}

export function confirmsComposition(e: KeyboardEvent, now: number = Date.now()): boolean {
  return (e.key === "Enter" || e.key === "Tab") && isComposing(e, now);
}

export function watchComposition(target: EventTarget): void {
  target.addEventListener("compositionstart", (e) => compositionStarted(Date.now(), e.target), true);
  target.addEventListener("compositionend", () => compositionEnded(), true);
  target.addEventListener("blur", () => compositionEnded(Number.NEGATIVE_INFINITY), true);
  target.addEventListener("focusin", () => compositionEnded(Number.NEGATIVE_INFINITY), true);
}

export function guardImplicitSubmit(e: KeyboardEvent, now: number = Date.now()): boolean {
  if (e.key !== "Enter" || !isComposing(e, now)) return false;
  e.preventDefault();
  return true;
}

if (typeof document !== "undefined") watchComposition(document);
