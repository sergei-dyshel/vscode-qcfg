import type { AnyFunction } from "./templateTypes";

/**
 * Wrap sync or async function with exception handler (both sync and async
 * exception)
 */
export function wrapWithErrorHandler<T extends AnyFunction, R>(
  func: T,
  handler: (error: unknown) => R,
): (...funcArgs: Parameters<T>) => ReturnType<T> | R {
  return (...args: Parameters<T>) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment
      const result = func(...args);
      if (!(result instanceof Promise)) return result;
      return result.catch((err: unknown) => handler(err));
    } catch (err) {
      return handler(err);
    }
  };
}
