// Prisma is deprecated. This shim re-exports the HybridStorage compatibility
// client so legacy routes respond instead of crashing at import time.
// Accessing an unmigrated model throws an explicit "not migrated" error.
import { prisma as compat } from './prisma';

const unmigratedModel = (model: string) => new Proxy(
  {},
  {
    get: (_, method: string) => () => {
      throw new Error(
        `Model '${model}.${String(method)}' is not migrated to HybridStorage yet.`
      );
    },
  }
);

export const prisma = new Proxy(compat as unknown as Record<string, any>, {
  get(target, prop: string) {
    if (prop in target) return target[prop];
    return unmigratedModel(prop);
  },
});

export default prisma;
