import { close, openSync, write } from "node:fs";
import { basename } from "node:path";
import { logger, TextLogHandler } from "./logging";

export class StreamHandler extends TextLogHandler {
  constructor(
    name: string,
    private readonly stream: NodeJS.WritableStream,
  ) {
    super(name);
  }

  append(formattedMsg: string) {
    this.stream.write(formattedMsg + "\n");
  }
}

export class FileHandler extends TextLogHandler {
  private fd: number | undefined;

  constructor(public fileName: string) {
    super("File " + basename(fileName));
    this.fd = openSync(this.fileName, "w");
  }

  append(formattedMsg: string) {
    if (!this.fd) return;
    write(this.fd, formattedMsg + "\n", (error) => {
      if (error) {
        logger.error("Could not write to log file, closing the file");
        close(this.fd!, () => {});
        this.fd = undefined;
      }
    });
  }
}
