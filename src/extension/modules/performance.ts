import { Commands, showLogChannel } from "@sergei-dyshel/vscode";
import {
  dumpPerfHistograms,
  resetPerfHistograms,
  startPerfObserver,
} from "@sergei-dyshel/node/performance";
import { baseCommandsMetadata } from "../common";

@Commands.Global({ ...baseCommandsMetadata, nameInfix: "perf" })
export class PerformanceCommands {
  @Commands.GlobalCommand({ title: "Dump performance histograms" })
  static dumpHistograms() {
    dumpPerfHistograms();
    showLogChannel();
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
