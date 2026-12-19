/** Handled-error compensation, not a crash-safe or concurrent transaction. */
export class StorageTransaction {
  private undos: Array<() => Promise<unknown>> = [];

  // Register before writing: an adapter may persist and then throw.
  undo(action: () => Promise<unknown>) { this.undos.push(action); }

  async rollback(): Promise<string[]> {
    const errors: string[] = [];
    for (const undo of this.undos.reverse()) {
      try { await undo(); }
      catch (error) {
        console.error('Storage rollback failed:', error);
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    this.undos = [];
    return errors;
  }
}
