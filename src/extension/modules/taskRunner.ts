import { Dictionary } from "@buzz-dee/typescript-collections";
import { InstanceLogger, ModuleLogger } from "@sergei-dyshel/node/logging";
import { str } from "@sergei-dyshel/typescript";
import { assert } from "@sergei-dyshel/typescript/error";
import type { DisposableLike } from "@sergei-dyshel/vscode";
import { BuiltinCommand } from "@sergei-dyshel/vscode";
import {
  listen,
  reportAsyncErrors,
} from "@sergei-dyshel/vscode/error-handling";
import type {
  ExtensionContext,
  StatusBarItem,
  Task,
  TaskEndEvent,
  TaskExecution,
  TaskProcessEndEvent,
  TaskProcessStartEvent,
  Terminal,
} from "vscode";
import { tasks, TaskScope, window } from "vscode";
import { MessageDialog } from "../utils/messageDialog";
import { PromiseContextHolder } from "./async";
import { Modules } from "@sergei-dyshel/vscode";
import { registerSyncTemporaryCommand } from "./utils";

const logger = new ModuleLogger({ name: "taskRun" });

export enum State {
  INITIALIZED,
  WAITING,
  EXECUTED,
  RUNNING,
  PROCESS_STARTED,
  PROCESS_ENDED,
  DONE,
  ABORTED,
}

/**
 * Two tasks with same descriptor can not run at the same time.
 *
 * TODO: While VSCode allows similiar tasks (e.g. same tasks in different
 * folders) to run together, onDid* events of them may receive same execution
 * object so we can't differentitate between them. That's why tasks potentially
 * having same execution object must have same descriptor so they won't run
 * together.
 */
class TaskDescriptor {
  name: string;
  constructor(task: Task) {
    this.name = task.name;
  }

  isEqual(other: TaskDescriptor) {
    return this.name === other.name;
  }

  toString() {
    return this.name;
  }
}

/**
 * What to do when there is already running task with same `TaskDescriptor`.
 */
export enum TaskConfilictPolicy {
  /** Abort current task */
  ABORT_CURRENT = "Abort current",
  /** Queue current task after the one currently running */
  WAIT = "Wait",
  /** Cancel currently runninig task and run this task instead */
  CANCEL_PREVIOUS = "Cancel previous",
}

export class TaskRun {
  state: State;
  execution?: TaskExecution;
  exitCode?: number;
  pid?: number;
  terminal?: Terminal;
  cancelled = false;
  status?: StatusBarItem;
  statusCmdDisposable?: DisposableLike;
  desc: TaskDescriptor;

  constructor(public task: Task) {
    this.state = State.INITIALIZED;
    this.logger = new InstanceLogger(task.name, { parent: logger });
    this.desc = new TaskDescriptor(task);
  }

  /**
   * Start the task, resolving a conflict with a running one per the policy.
   */
  async start(conflictPolicy?: TaskConfilictPolicy): Promise<void> {
    const previous = allRuns.getValue(this.desc);
    if (previous) {
      conflictPolicy ??= await MessageDialog.showModal(
        MessageDialog.WARNING,
        `Task "${this.task.name} is already running. Would like to wait for it, cancel it or abort?`,
        [
          TaskConfilictPolicy.WAIT,
          TaskConfilictPolicy.CANCEL_PREVIOUS,
          TaskConfilictPolicy.ABORT_CURRENT,
        ],
      );
      switch (conflictPolicy) {
        case undefined:
        case TaskConfilictPolicy.ABORT_CURRENT:
          this.state = State.ABORTED;
          throw new Error(`Task "${this.task.name}" aborted`);
        case TaskConfilictPolicy.CANCEL_PREVIOUS:
          this.state = State.WAITING;
          await previous.cancel();
          break;
        case TaskConfilictPolicy.WAIT:
          this.state = State.WAITING;
          await previous.wait();
          break;
      }
    }
    allRuns.setValue(this.desc, this);
    this.state = State.EXECUTED;
    this.logger.debug("Executing");
    try {
      this.execution = await tasks.executeTask(this.task);
    } catch (err: unknown) {
      this.logger.debug(str`executeTask failed: ${err}`);
      allRuns.remove(this.desc);
      return;
    }
    this.state = State.RUNNING;
    this.logger.debug("Started");
  }

  async wait(): Promise<void> {
    if (this.waitingPromise) return this.waitingPromise;
    this.waitingPromise = new Promise(
      (resolve: () => void, reject: (err: Error) => void) => {
        this.waitingContext = { resolve, reject };
      },
    );
    return this.waitingPromise;
  }

  async waitForStart() {
    return this.waitForStartContextHolder.create().promise;
  }

  async cancel() {
    assert(
      this.state === State.RUNNING || this.state === State.PROCESS_STARTED,
      `Can not cancel task in state ${State[this.state]}`,
    );
    this.logger.info("Cancelled");
    this.cancelled = true;
    this.execution!.terminate();
    try {
      await this.wait();
    } catch (err: unknown) {
      if (err instanceof TaskCancelledError) return;
      throw err;
    }
  }

  static activate(context: ExtensionContext) {
    context.subscriptions.push(
      listen(tasks.onDidEndTaskProcess, this.onDidEndTaskProcess),
      listen(tasks.onDidStartTaskProcess, this.onDidStartTaskProcess),
      listen(tasks.onDidEndTask, this.onDidEndTask),
    );
  }

  static findRunningTask(task: Task): TaskRun | undefined {
    for (const run of allRuns.values())
      if (run.task.name === task.name) return run;
    return undefined;
  }

  // Private

  private static onDidEndTaskProcess(event: TaskProcessEndEvent) {
    const self = allRuns.getValue(new TaskDescriptor(event.execution.task));
    if (!self) return;
    self.exitCode = event.exitCode;
    self.state = State.PROCESS_ENDED;
    if (self.statusCmdDisposable) self.statusCmdDisposable.dispose();
    if (self.status) self.status.dispose();
    self.logger.info(`Process ended with exitCode ${self.exitCode}`);
  }

  private static async onDidStartTaskProcess(event: TaskProcessStartEvent) {
    const self = allRuns.getValue(new TaskDescriptor(event.execution.task));
    if (!self) return;
    self.pid = event.processId;
    self.state = State.PROCESS_STARTED;
    self.logger.info(`Process started with pid ${self.pid}`);
    self.terminal = await findTerminalByPid(self.pid);
    if (!self.task.isBackground) {
      self.status = window.createStatusBarItem();

      const { command, disposable } = registerSyncTemporaryCommand(() => {
        if (self.terminal) self.terminal.show();
      });
      self.status.text =
        self.task.scope &&
        self.task.scope !== TaskScope.Global &&
        self.task.scope !== TaskScope.Workspace
          ? `$(tools)${self.task.name} (${self.task.scope.name})`
          : "$(tools)" + self.task.name;
      self.status.command = command;
      self.statusCmdDisposable = disposable;
      self.status.show();
    }
    if (self.terminal && window.activeTerminal === self.terminal) {
      reportAsyncErrors(BuiltinCommand.terminalScrollToBottom());
    }
    self.waitForStartContextHolder.context?.resolve();
  }

  private static onDidEndTask(event: TaskEndEvent) {
    const self = allRuns.getValue(new TaskDescriptor(event.execution.task));
    if (!self) return;
    self.state = State.DONE;
    if (self.waitingContext) {
      if (self.cancelled) {
        self.logger.debug("Ended (cancelled)");
        self.waitingContext.reject(new TaskCancelledError(self.task.name));
      } else {
        self.logger.debug("Ended");
        self.waitingContext.resolve();
      }
    }
    allRuns.remove(self.desc);
  }

  private readonly logger: InstanceLogger;
  // REFACTOR: use PromiseContext
  private waitingPromise?: Promise<void>;
  private waitingContext?: {
    resolve: () => void;
    reject: (err: Error) => void;
  };

  private readonly waitForStartContextHolder = new PromiseContextHolder<void>();
}

async function findTerminalByPid(pid: number): Promise<Terminal | undefined> {
  for (const terminal of window.terminals)
    if ((await terminal.processId) === pid) return terminal;
  return undefined;
}

export class TaskCancelledError extends Error {
  constructor(taskName: string) {
    super(`Task ${taskName} was cancelled`);
  }

  override name = "TaskCancelledError";
}

function activate(context: ExtensionContext) {
  TaskRun.activate(context);
}

Modules.register(activate);

const allRuns = new Dictionary<TaskDescriptor, TaskRun>();
