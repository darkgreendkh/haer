/** Manages console debug hooks on a target object (e.g. window), clearing prior keys on scene switch. */
export class DebugHooks {
  private readonly keys: string[] = [];

  constructor(private readonly target: Record<string, unknown>) {}

  install(hooks: Record<string, unknown>): void {
    this.clear();
    for (const [key, value] of Object.entries(hooks)) {
      this.target[key] = value;
      this.keys.push(key);
    }
  }

  clear(): void {
    for (const key of this.keys) delete this.target[key];
    this.keys.length = 0;
  }
}
