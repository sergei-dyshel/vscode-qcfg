import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { arrayFirstOf } from "@sergei-dyshel/typescript/array";
import type { DisposableLike } from "@sergei-dyshel/vscode";
import { listen } from "@sergei-dyshel/vscode/error-handling";
import { extensions, workspace } from "vscode";
import type { ConfigSection } from "./configuration";

const logger = new ModuleLogger({ name: "ConditionalResource" });

/**
 * Automatically create/dispose resorcuce when on configuration/ changes,
 * extensions loading/unloading etc.
 */
export class ConditionalResource implements DisposableLike {
  private readonly extListener?: DisposableLike;
  private readonly configListener?: DisposableLike;
  private resource?: DisposableLike;
  private readonly logger: InstanceLogger;

  constructor(
    name: string,
    private readonly createFunc: () => DisposableLike,
    private readonly options: {
      extensionId?: string;
      configSection?: ConfigSection;
    },
  ) {
    this.logger = new InstanceLogger(name, { parent: logger });
    if (options.extensionId)
      this.extListener = listen(extensions.onDidChange, () => {
        this.checkResource();
      });
    if (options.configSection)
      this.configListener = listen(
        workspace.onDidChangeConfiguration,
        (change) => {
          if (change.affectsConfiguration(this.options.configSection!))
            this.checkResource();
        },
      );
    this.checkResource();
  }

  dispose() {
    this.extListener?.dispose();
    this.configListener?.dispose();
    this.resource?.dispose();
  }

  private checkResource() {
    if (
      this.options.extensionId &&
      arrayFirstOf(
        extensions.all,
        (ext) => ext.id === this.options.extensionId,
      ) === undefined
    ) {
      this.disposeResource();
      return;
    }
    if (
      this.options.configSection &&
      !workspace.getConfiguration().get<boolean>(this.options.configSection)
    ) {
      this.disposeResource();
      return;
    }

    if (this.resource) return;
    this.resource = this.createFunc();
    this.logger.debug("created");
  }

  private disposeResource() {
    if (this.resource) {
      this.resource.dispose();
      this.logger.debug("disposed");
    }
  }
}
