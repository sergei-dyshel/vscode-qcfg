import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { Iterator } from "@sergei-dyshel/typescript";
import { zipArrays } from "@sergei-dyshel/typescript/array";
import { assertNotNull } from "@sergei-dyshel/typescript/error";
import type { AsyncFunction } from "@sergei-dyshel/typescript/types";
import { Commands, Modules } from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import type { ExtensionContext } from "vscode";
import { baseCommandsMetadata } from "../common";

type Callback = () => Promise<void>;
type Resolve = () => void;
type Reject = (err: unknown) => void;

const logger = new ModuleLogger({ name: "PromiseQueue" });

export class PromiseQueue {
  private readonly logger: InstanceLogger;

  constructor(name: string) {
    this.logger = new InstanceLogger(name, { parent: logger });
  }

  async add(cb: Callback, name: string): Promise<void> {
    return new Promise((resolve: Resolve, reject: Reject) => {
      this.logger.trace(`enqueing "${name}"`);
      this.queue.push({ cb, resolve, reject, name });
      this.runNext();
    });
  }

  queued<T>(
    cb: (arg: T) => Promise<void>,
    name: string,
  ): (arg: T) => Promise<void> {
    return async (arg: T) => this.add(async () => cb(arg), name);
  }

  private runNext() {
    if (this.queue.length === 0 || this.busy) return;
    const entry = this.queue.shift();
    assertNotNull(entry);
    this.logger.trace(`starting "${entry.name}`);
    this.busy = true;
    try {
      // eslint-disable-next-line unicorn/prefer-await, unicorn/prefer-then-catch -- runNext stays synchronous, and errors of the first handler must not reach the second
      entry.cb().then(
        () => {
          this.busy = false;
          this.logger.trace(`finished "${entry.name}"`);
          entry.resolve();
          this.runNext();
        },
        (err: unknown) => {
          this.busy = false;
          this.logger.trace(`failed "${entry.name}"`);
          entry.reject(err);
          this.runNext();
        },
      );
    } catch (err: unknown) {
      this.busy = false;
      this.logger.trace(`failed synchronously "${entry.name}"`);
      entry.reject(err);
      this.runNext();
    }
  }

  private busy = false;

  private readonly queue: Array<{
    cb: Callback;
    resolve: Resolve;
    reject: Reject;
    name: string;
  }> = [];
}

export class PromiseContext<T> {
  constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }

  readonly promise: Promise<T>;
  resolve!: (result: T) => void;
  reject!: (err: Error) => void;
}

export class PromiseContextHolder<T> {
  create() {
    this.context ??= new PromiseContext<T>();
    return this.context;
  }

  context?: PromiseContext<T>;
}

export async function mapAsync<V, R>(
  arr: readonly V[],
  func: (v: V) => Thenable<R>,
): Promise<R[]> {
  return (sequentialAsyncByDefault ? mapAsyncSequential : mapAsyncParallel)(
    arr,
    func,
  );
}

export async function mapAsyncParallel<V, R>(
  arr: readonly V[],
  func: (v: V) => Thenable<R>,
): Promise<R[]> {
  return Promise.all(arr.map(func));
}

export async function mapAsyncSequential<V, R>(
  arr: readonly V[],
  func: (v: V) => Thenable<R>,
): Promise<R[]> {
  const result: R[] = [];
  for (const v of arr) {
    result.push(await func(v));
  }
  return result;
}

export async function setMapAsync<K, V>(
  set: Set<K>,
  func: (k: K) => Thenable<V>,
): Promise<Map<K, V>> {
  const keys = set.values().toArray();
  const values = await mapAsync(keys, func);
  return new Map<K, V>(Iterator.zip(keys, values));
}

export class MapUndefined {}

/**
 * Special (singleton) return value for functions passed to mapSome* which will
 * skip mapping for specific value.
 */
export const MAP_UNDEFINED = new MapUndefined();

/**
 * Map array through function and filter out those returned
 * {@link MAP_UNDEFINED}. Return array of [value, mapped value] pairs.
 */
export async function mapSomeAsyncAndZip<V, R>(
  arr: readonly V[],
  func: (v: V) => Thenable<R | MapUndefined>,
): Promise<Array<[V, R]>> {
  const results: Array<R | MapUndefined> = await mapAsync(arr, func);
  return zipArrays(arr, results).filter(
    (tuple) => tuple[1] !== MAP_UNDEFINED,
  ) as Array<[V, R]>;
}

/**
 * Map array through function and filter out those returned MAP_UNDEFINED.
 * Return array of mapped values.
 */
export async function mapSomeAsync<V, R>(
  arr: readonly V[],
  func: (v: V) => Promise<R | MapUndefined>,
): Promise<R[]> {
  const zip = await mapSomeAsyncAndZip(arr, func);
  return zip.map((pair) => pair[1]);
}

/**
 * Filter array through asynchronous predicate.
 */
export async function filterAsync<T>(
  arr: readonly T[],
  predicate: (v: T) => Promise<boolean>,
): Promise<T[]> {
  return mapSomeAsync<T, T>(arr, async (v: T) =>
    (await predicate(v)) ? v : MAP_UNDEFINED,
  );
}

export async function mapAsyncNoThrowAndZip<V, R>(
  arr: V[],
  func: (v: V) => Promise<R>,
  handler?: (err: unknown, v: V) => R | undefined,
): Promise<Array<[V, R]>> {
  const results: Array<R | undefined> = await mapAsync(arr, async (v: V) => {
    try {
      return await func(v);
    } catch (err: unknown) {
      if (handler) {
        const res = handler(err, v);
        if (!res) return undefined;
        return res;
      }
      return undefined;
    }
  });
  return zipArrays(arr, results).filter(
    (tuple) => tuple[1] !== undefined,
  ) as Array<[V, R]>;
}

export async function mapAsyncNoThrow<V, R>(
  arr: V[],
  func: (v: V) => Promise<R>,
  handler?: (err: unknown, v: V) => R | undefined,
): Promise<R[]> {
  const result = await mapAsyncNoThrowAndZip(arr, func, handler);
  return result.map((pair) => pair[1]);
}

/**
 * Concatenate arrays resolved from given array promises
 */
export async function concatArraysAsync<T>(
  ...promises: Array<Promise<T[]>>
): Promise<T[]> {
  if (promises.length === 0) return [];
  return (await Promise.all(promises)).flat();
}

/**
 * Create retrying version of async function
 */
export function asyncRetry<T extends AsyncFunction>(
  func: T,
  maxRetries: number,
) {
  return async (...args: Parameters<T>): Promise<Awaited<ReturnType<T>>> => {
    try {
      return await func(...args);
    } catch (err: unknown) {
      if (maxRetries === 0) throw err;
      return asyncRetry(func, maxRetries - 1)(...args);
    }
  };
}

let sequentialAsyncByDefault = false;
const asyncIsSequential = new When.UserBooleanContext("qcfgAsyncIsSequential");

function activate(_: ExtensionContext) {
  const seqStr = sequentialAsyncByDefault ? "SEQUENTIAL" : "PARALLEL";
  logger.info(`Async mapping is ${seqStr} by default`);
}

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "debug" })
export class AsyncCommands {
  @Commands.GlobalCommand({
    title: "Make mapAsync SEQUENTIAL",
    enablement: When.not(asyncIsSequential),
  })
  static async sequentialAsyncOn() {
    sequentialAsyncByDefault = true;
    await asyncIsSequential.set();
  }

  @Commands.GlobalCommand({
    title: "Make mapAsync PARALLEL",
    enablement: asyncIsSequential,
  })
  static async sequentialAsyncOf() {
    sequentialAsyncByDefault = false;
    await asyncIsSequential.unset();
  }
}

Modules.register(activate);
