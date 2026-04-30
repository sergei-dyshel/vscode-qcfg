/* TODO: use import type with TS 3.8 */
import {
  InstanceLogger,
  LogLevel,
  ModuleLogger,
} from "@sergei-dyshel/node/logging";
import { isSubPath } from "@sergei-dyshel/node/path";
import type { TRPCClient } from "@sergei-dyshel/node/trpc";
import {
  createTRPCClient,
  httpLink,
  loggerLink,
} from "@sergei-dyshel/node/trpc";
import { str } from "@sergei-dyshel/typescript";
import { filterNonNull, max } from "@sergei-dyshel/typescript/array";
import { resolve as resolvePath } from "node:path";
import { inspect, type InspectOptions } from "node:util";
import type {
  IdentifyResult,
  RemoteRouter,
} from "../extension/modules/remoteServer";

/**
 * Start of port range for connection.
 *
 * Should be changed each time RPC infra changes. Previous values: 7890, 48123
 */
const START_PORT = 9999;

const logger = new ModuleLogger({ name: "RemoteClient" });

export const PORT_RANGE = [...Array.from({ length: 10 }).keys()].map(
  (i) => i + START_PORT,
);

export class RemoteClient {
  readonly trpc: TRPCClient<RemoteRouter>;
  protected logger: InstanceLogger;

  protected constructor(
    readonly port: number,
    ignoreErrors = false,
  ) {
    this.logger = new InstanceLogger("port=" + port.toString(), {
      parent: logger,
    });
    this.trpc = createTRPCClient<RemoteRouter>({
      links: [
        loggerLink({
          logger: (opts) => {
            if (opts.direction === "up") {
              logger.debug(
                str`Sending request "${opts.path}" with input: ${opts.input}`,
              );
            } else {
              if (opts.result instanceof Error) {
                logger.log(
                  ignoreErrors && opts.result.message === "fetch failed"
                    ? LogLevel.DEBUG
                    : LogLevel.ERROR,
                  `request failed "${opts.path}" with error: ${opts.result.message}`,
                );
              } else {
                logger.debug(
                  str`received response for "${opts.path}": ${opts.result.result.data}`,
                );
              }
            }
          },
        }),
        httpLink({
          url: `http://localhost:${port}`,
        }),
      ],
    });
  }
}

export class IdentifiedClient extends RemoteClient {
  info!: IdentifyResult;

  override toString() {
    return `RemoteClient(port=${this.port})`;
  }

  [inspect.custom](_depth: unknown, options: InspectOptions) {
    return inspect({ port: this.port, ...this.info }, options);
  }

  static async connect(
    port: number,
    ignoreErrors = false,
  ): Promise<IdentifiedClient> {
    const client = new IdentifiedClient(port, ignoreErrors);
    client.info = await client.trpc.identify.query();
    if (client.info.workspaceName)
      client.logger.instance = client.info.workspaceName;
    return client;
  }
}

/**
 * Collection of clients for currently alive servers
 */
export class MultiClient {
  private constructor(public clients: IdentifiedClient[]) {
    logger.info(
      `Connected clients: ${inspect(clients, { breakLength: 1024 })}`,
    );
  }

  /** Safe version of {@link MultiClient.findByPath} */
  findByPathSafe(path: string): IdentifiedClient | undefined {
    const absPath = resolvePath(process.cwd(), path);
    for (const client of this.clients)
      for (const wsFolder of client.info.workspaceFolders ?? [])
        if (isSubPath(wsFolder, absPath)) return client;
    return undefined;
  }

  /**
   * Find client which has workspace folder that is parent of given path
   */
  findByPath(path: string, fallback?: boolean): IdentifiedClient {
    const client = this.findByPathSafe(path);
    if (!client) {
      if (fallback) return this.getFallback();
      throw new Error(
        `Could not find server with workspace folder that is parent of: ${path}`,
      );
    }
    return client;
  }

  /**
   * Get default client if exists
   */
  getDefault(): IdentifiedClient | undefined {
    const client = max(
      this.clients,
      (x, y) => x.info.setDefaultTimestamp - y.info.setDefaultTimestamp,
    );
    if (!client) return undefined;
    if (client.info.setDefaultTimestamp === 0) return undefined;
    return client;
  }

  /**
   * Get default client or any client, otherwise throw
   */
  getFallback(): IdentifiedClient {
    const client = this.getDefault();
    if (client) return client;
    // TODO: choose latest activated
    if (this.clients.length > 0) return this.clients[0];
    throw new Error("No servers running");
  }

  /**
   * Try connecting to all ports and return set of working clients
   */
  static async connect(): Promise<MultiClient> {
    const requests = PORT_RANGE.map(async (port) => {
      try {
        return await IdentifiedClient.connect(port, true /* ignoreErrors */);
      } catch {
        return undefined;
      }
    });

    const resolved = await Promise.all(requests);
    return new MultiClient(filterNonNull(resolved));
  }
}
