/**
 * Resolves on a later macrotask. Uses MessageChannel so it avoids setTimeout's
 * 4 ms clamp and keeps making progress in background tabs.
 */
export function yieldFrame(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise<void>((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        ch.port2.close();
        resolve();
      };
      ch.port2.postMessage(undefined);
    });
  }
  return new Promise<void>((resolve) => { setTimeout(resolve, 0); });
}
