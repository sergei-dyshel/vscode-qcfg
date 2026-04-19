import { assert, assertNotNull } from "@sergei-dyshel/typescript/error";
import {
  createHistogram,
  performance,
  PerformanceObserver,
  type RecordableHistogram,
} from "node:perf_hooks";
import { RootLogger } from "@sergei-dyshel/node/logging";
import type { AnyFunction } from "@sergei-dyshel/typescript/types";

const logger = RootLogger.get();

const histograms: Record<string, RecordableHistogram> = {};

export function perfTimerify<T extends AnyFunction>(fn: T): T {
  // eslint-disable-next-line @typescript-eslint/ban-types
  const func = fn as Function;
  const histogram = createHistogram();
  histograms[func.name] = histogram;
  return performance.timerify(fn, { histogram });
}

export function perfTimerifyMethod(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  target: any,
  property: string,
  descriptor?: PropertyDescriptor,
) {
  assertNotNull(descriptor);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const func = descriptor.value;
  assert(typeof func === "function");
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const className: string = target.constructor.name;
  const methodName = property;
  const histogram = createHistogram();
  histograms[`${className}.${methodName}`] = histogram;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  descriptor.value = performance.timerify(func, {
    histogram,
  });
}

export function startPerfObserver() {
  logger.info("Starting performance observer");
  const obs = new PerformanceObserver((list) => {
    const entry = list.getEntries()[0];
    logger.debug(
      `Function "${entry.name}" took ${entry.duration.toFixed(2)} ms`,
    );
  });
  obs.observe({ entryTypes: ["function"] });
}

export function dumpPerfHistograms() {
  // eslint-disable-next-line guard-for-in
  for (const name in histograms) {
    const histogram = histograms[name];
    const data = Object.entries({
      count: histogram.count,
      avg: histogram.mean,
      min: histogram.min,
      p50: histogram.percentile(50),
      p90: histogram.percentile(90),
      p99: histogram.percentile(99),
      p100: histogram.max,
    } as const)
      .map(([key, value]) =>
        key === "count"
          ? `${key} ${value}`
          : `${key} ${(value / 1000000).toFixed(2)} ms`,
      )
      .join(", ");
    logger.info(`${name}: ${data}`);
  }
}

export function resetPerfHistograms() {
  for (const histogram of Object.values(histograms)) {
    histogram.reset();
  }
}
