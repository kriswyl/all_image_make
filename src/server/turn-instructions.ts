// Instructions are scoped to the exact active controller, never a later turn.
const pending = new WeakMap<AbortController, string[]>();
export function acceptInstructions(controller: AbortController) {
  pending.set(controller, []);
}
export function offerInstruction(controller: AbortController | undefined, text: string) {
  const items = controller && !controller.signal.aborted && pending.get(controller);
  if (!items || items.length >= 5) return false;
  items.push(text);
  return true;
}
export function takeInstructions(controller: AbortController) {
  return pending.get(controller)?.splice(0) ?? [];
}
