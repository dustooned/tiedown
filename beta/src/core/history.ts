/** Undo and redo as a stack of restore functions: each step knows how to put things back. */
export interface Step { label: string; undo: () => void; redo: () => void }

export class History {
  private done: Step[] = [];
  private undone: Step[] = [];
  constructor(private readonly limit = 60) {}
  push(step: Step): void {
    this.done.push(step);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
  }
  undo(): string | null {
    const s = this.done.pop();
    if (!s) return null;
    s.undo();
    this.undone.push(s);
    return s.label;
  }
  redo(): string | null {
    const s = this.undone.pop();
    if (!s) return null;
    s.redo();
    this.done.push(s);
    return s.label;
  }
  clear(): void { this.done = []; this.undone = []; }
}
