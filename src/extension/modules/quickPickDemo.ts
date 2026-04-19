import {
  createSeparatedQuickPickItems,
  GenericQuickPick,
  PersistentInputHistoryQuickPick,
  PersistentStringQuickPick,
} from "@sergei-dyshel/vscode";
import type { ExtensionContext } from "vscode";
import { window } from "vscode";
import { ModuleLogger } from "@sergei-dyshel/node/logging";
import { str } from "@sergei-dyshel/typescript";
import {
  registerAsyncCommandWrapped,
  registerSyncCommandWrapped,
} from "./exception";
import { showLogChannel } from "@sergei-dyshel/vscode";
import { Modules } from "./module";

const logger = new ModuleLogger({ name: "quickPickDemo" });

async function demoOrigShowQuickPick() {
  showLogChannel();
  const selected = await window.showQuickPick(["one", "two", "three"], {
    // canPickMany: true,
    onDidSelectItem: (item: string) => {
      logger.debug(`onDidSelect ${item}`);
    },
  });
  if (selected) logger.debug(`Selected ${selected}`);
  else logger.debug("cancelled");
}

async function demoPersistentStringQuickPick() {
  const qp = new PersistentStringQuickPick("demoPersistentStringQuickPick", [
    "one",
    "two",
    "three",
    "four",
  ]);
  const selected = await qp.select();
  logger.debug(`selected ${selected}`);
}

function demoOrigQuickPick() {
  showLogChannel();
  const qp = window.createQuickPick();
  qp.items = createSeparatedQuickPickItems({
    small: ["one", "two", "tree"].map((label) => ({ label })),
    big: ["eleven", "twelve", "thirteen", "twenty one", "twenty"].map(
      (label) => ({ label }),
    ),
  });
  qp.activeItems = [qp.items[1]];
  qp.selectedItems = [qp.items[1]];
  qp.ignoreFocusOut = true;
  qp.sortByLabel = false;
  qp.enabled = false;
  // qp.canSelectMany = true;
  qp.onDidChangeActive((active) => {
    logger.debug(str`active ${active}`);
  });
  qp.onDidChangeSelection((selection) => {
    logger.debug(str`selection ${selection}`);
  });
  qp.onDidAccept(() => {
    logger.debug(
      str`accepted active: ${qp.activeItems} selected: ${qp.selectedItems} value: ${qp.value}`,
    );
  });
  qp.onDidHide(() => {
    logger.debug("hidden");
  });
  qp.show();
}

async function demoGenericQuickPick() {
  const qp = new GenericQuickPick<string>(
    (value: string) => ({
      label: value,
      detail: value,
    }),
    ["one", "two", "three"],
  );
  qp.selectedItems = ["two"];
  qp.selectedItem = "two";
  qp.activeItem = "two";
  qp.onDidActivateItem = (val) => {
    logger.debug(`activated ${val}`);
  };
  const selected = await qp.select();
  if (selected) {
    logger.debug(`selected ${selected}`);
  } else {
    logger.debug("cancelled");
  }
}

async function demoStringHistory() {
  const qp = new PersistentInputHistoryQuickPick("demoStringHistory");
  const selected = await qp.select();
  if (selected) logger.debug(`selected ${selected}`);
  else logger.debug("cancelled");
}

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    registerAsyncCommandWrapped(
      "qcfg.demo.origShowQuickPick",
      demoOrigShowQuickPick,
    ),
    registerSyncCommandWrapped("qcfg.demo.origQuickPick", demoOrigQuickPick),
    registerAsyncCommandWrapped(
      "qcfg.demo.genericQuickPick",
      demoGenericQuickPick,
    ),
    registerAsyncCommandWrapped(
      "qcfg.demo.stringHistoryQuickPick",
      demoStringHistory,
    ),
    registerAsyncCommandWrapped(
      "qcfg.demo.demoPersistentStringQuickPick",
      demoPersistentStringQuickPick,
    ),
  );
}

Modules.register(activate);
