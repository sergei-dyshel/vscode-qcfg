import {
  dumpPerfHistograms,
  resetPerfHistograms,
  startPerfObserver,
} from "../../library/performance";
import { Commands } from "@sergei-dyshel/vscode";
import { showLog } from "./logging";
import { baseCommandsMetadata } from "../common";

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "perf" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class PerformanceCommands {
  @Commands.GlobalCommand({ title: "Dump performance histograms" })
  static dumpHistograms() {
    dumpPerfHistograms();
    showLog();
  }

  @Commands.GlobalCommand({ title: "Start performance observer" })
  static startObserver() {
    startPerfObserver();
  }

  @Commands.GlobalCommand({ title: "Reset performance histograms" })
  static resetHistograms() {
    resetPerfHistograms();
  }
}
