import type { Page, BrowserContext, Locator } from "playwright";
export interface Observation<F = Record<string, unknown>> {
  connected: boolean;
  session: string;
  facts: F;
}
export interface Parameter {
  /** Password is a masked string input, cleared after manual submission.
   * Defaults and canonical recipe values remain public model metadata. */
  type: "text" | "password" | "number" | "boolean" | "select";
  label: string;
  required?: boolean;
  default?: unknown;
  options?: Array<{ value: unknown; label: string }>;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}
export interface CommandDescriptor {
  id: string;
  label: string;
  params: Record<string, Parameter>;
  changesSession?: boolean;
  /** Available only as a canonical recipe step, never as a direct command. */
  recipeOnly?: boolean;
  /**
   * Whether this command performs a business write. `false` (navigation only):
   * its effects report `not_attempted` without asking `effectStatus`. `true`: an
   * attempted run cannot report `not_attempted`; it becomes `uncertain`.
   * Undeclared commands always ask `effectStatus`.
   */
  writes?: boolean;
}
export interface Descriptor {
  id: string;
  version: string;
  label: string;
  states: Array<{
    id: string;
    label: string;
    parent?: string | null;
    support: "supported" | "planned";
  }>;
  commands: CommandDescriptor[];
  recipes: Array<{
    id: string;
    label: string;
    /** How the last step must end for the flow to pass; default `success`. */
    expects?: "success" | "validation" | "recoverable_error";
    steps: Array<{ command: string; params: Record<string, unknown> }>;
  }>;
}
export interface RecipeContext {
  readonly recipe: string;
  readonly step: number;
  readonly session: string;
}
export interface ExecutionContext {
  /** Runtime-created canonical scope for read-only model checks; absent for direct commands or legacy engines. */
  readonly recipeContext?: RecipeContext;
  boundary(): Promise<void>;
  effect<T>(fn: () => T | Promise<T>): Promise<void>;
  click(locator: Locator): Promise<void>;
  /**
   * Text fields are typed one guarded character at a time so the viewer shows
   * typing. `instant: true` enters the whole value in one guarded step, for
   * long or test-only text; the run records an `instant_fill` event.
   */
  fill(
    locator: Locator,
    value: string,
    options?: { instant?: boolean },
  ): Promise<void>;
  select(locator: Locator, value: string): Promise<void>;
  press(locator: Locator, key: string): Promise<void>;
  getSpeed(): "slow" | "normal" | "fast";
  /**
   * Record the run's first failed check. Returns false once a check is already
   * recorded or the run has finished. It does not stop the handler; throw after
   * recording to fail the step. Invalid details are omitted, never reported.
   */
  recordFailure(failure: FailedCheck): boolean;
}
export type WriteDisposition = "not_dispatched" | "dispatched" | "unknown";
/** Reviewed public value: null, boolean, finite number or 1-120 characters without markup, URLs or control characters. */
export type FailedCheckValue = string | number | boolean | null;
export interface FailedCheck {
  /** Stable public check ID, 1-64 ASCII letters/digits or . _ : - */
  check: string;
  /** Static public label, 1-120 characters. */
  label?: string;
  expected?: FailedCheckValue;
  observed?: FailedCheckValue;
  /** Match count only; never a selector or DOM. */
  locator?: { matches: number };
  /** Safe method, reviewed route label and response status; never a URL, headers or body. */
  request?: {
    method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
    route?: string;
    status?: number;
  };
  /** Integration-authored business-write dispatch disposition. */
  write: WriteDisposition;
  /** Business writes dispatched by this step, 0..16. */
  writes?: number;
}
export interface FirstFailure extends Omit<FailedCheck, "check"> {
  runId: string;
  /** Zero-based recipe step; 0 for a direct command. */
  step: number;
  command: string;
  /** Whether this step had dispatched a guarded effect when the check was recorded. */
  phase: "before_effect" | "after_effect";
  /** null when the supplied identifier was invalid; all details are then omitted. */
  check: string | null;
  detailsOmitted?: true;
}
export type EffectStatus = "saved" | "uncertain" | "rejected" | "not_attempted";
export interface OperationEffect {
  /** Stable public local ID, 1-64 ASCII letters/digits or . _ : -; never a request token or payload hash. */
  id: string;
  /** Static public label, 1-120 characters, without control characters or user data. */
  label: string;
  status: EffectStatus;
}
export interface EffectReport {
  status: EffectStatus;
  /** At most 16 operations. Malformed metadata makes the entire effect report uncertain. */
  operations?: OperationEffect[];
}
export interface FinalizationContext {
  runId: string;
  command: string;
  recipe: boolean;
  /** Runtime always supplies this; optional for legacy direct hook callers. Abort requests cooperation, not proof of completion. */
  signal?: AbortSignal;
}
export interface Finalization {
  runId: string;
  phase: "effect_evidence" | "run_cleanup";
  status: "pending" | "stalled";
  stopRequested: boolean;
}
export interface BrowserAdapter<F = Record<string, unknown>> {
  model: { id: string; version: string };
  observe(): Promise<Observation<F>>;
  handlers: Record<
    string,
    (
      params: Record<string, any>,
      execution: ExecutionContext,
    ) => Promise<unknown>
  >;
  beginRun?(context: {
    runId: string;
    command: string;
    recipe: boolean;
  }): void | Promise<void>;
  /** Always awaited after an active run, including rejection/stop/failure; only clean owned transient resources, never replay application actions. */
  endRun?(context: FinalizationContext): void | Promise<void>;
  settle?(): Promise<unknown>;
  evidence?(
    command: string,
    before: Observation<F>,
    after: Observation<F>,
  ): Promise<Record<string, unknown>>;
  effectStatus?(
    context?: FinalizationContext,
  ): EffectReport | Promise<EffectReport>;
  close?(): void | Promise<void>;
}
export interface PresentationStage {
  /** Customer-authored public metadata; captions do not establish success. */
  title: string;
  explanation?: string;
  /** Hold after a verified successful step, 0..3,600,000 ms; default 10,000. Independent of execution speed. */
  holdMs?: number;
  /** Wait for Advance even when the countdown ends. Default false. */
  manual?: boolean;
}
export type Presentation = {
  id: string;
  title: string;
  explanation?: string;
  /** Exactly one stage per canonical command/recipe step. */
  stages: PresentationStage[];
} & (
  | { recipe: string; command?: never; params?: never }
  | { command: string; params?: Record<string, unknown>; recipe?: never }
);
export interface PresentationProgress {
  id: string;
  title: string;
  status: "running" | "completed" | "halted" | "stopped";
  phase: "executing" | "holding" | "finished";
  stage: number;
  total: number;
  /** Pass this token to advancePresentation; valid only for the current hold. */
  stageId: string;
  stageTitle: string;
  explanation: string;
  holdMs: number;
  remainingMs: number;
  manual: boolean;
  reason?: string;
}
/** Visible page text when a run did not pass. Never form field or editable text. */
export interface PageEvidence {
  /** At most 500 characters, whitespace collapsed. */
  text: string;
  truncated: boolean;
  /** The completed run report keeps a JPEG with form fields masked. */
  screenshot: boolean;
}
export interface Result {
  /** The step ran to the end. It does not say the step succeeded: see `passed`. */
  ok: boolean;
  /** True only for `execution:"completed"` with outcome `success`, or the outcome its flow expects, and complete cleanup. Persistence stays in `effect`. */
  passed: boolean;
  execution: "completed" | "rejected" | "failed" | "stopped";
  runId?: string;
  /** Descriptor command/recipe ID; null for an unknown requested identifier. */
  command: string | null;
  recipe: boolean;
  startedAt: string;
  finishedAt: string;
  /** Original public failure when Stop takes terminal precedence; no successful outcome is inferred. */
  interruptionError?: { error_code: string; error: string };
  cleanupFailed?: true;
  cleanupError?: {
    error_code: "cleanup_incomplete";
    error: string;
  };
  outcome?: {
    kind: "success" | "validation" | "recoverable_error" | "unknown";
    label: string;
  };
  /** Set only when the flow expects another outcome than success. */
  expected?: "validation" | "recoverable_error";
  effect: EffectReport;
  /** First integration-recorded failed check, retained independently of events. */
  firstFailure?: FirstFailure;
  /** Present when the session keeps page evidence and the run did not pass. */
  page?: PageEvidence;
  presentation?: PresentationProgress;
  error_code?: string;
  error?: string;
}
export interface DriverEvent {
  sequence: number;
  at: string;
  runId: string | null;
  type: string;
  command?: string | null;
  recipe?: boolean;
  outcome?: string;
  execution?: string;
  error_code?: string;
  presentationId?: string;
  stage?: number;
  status?: string;
  phase?: Finalization["phase"];
  /** `instant_fill`: characters entered in one step. */
  characters?: number;
}
export interface ReportResource {
  label: string;
  owned: boolean;
  status: string;
}
export interface DriverReport {
  format: "browser-driver-report/1";
  identity: Record<string, unknown>;
  runId: string | null;
  progress: Snapshot["progress"];
  lastResult: Result | null;
  events: DriverEvent[];
  resources: ReportResource[];
  completedRunIds: string[];
  /** Completed reports dropped from memory because only the latest 16 stay. */
  completedRunsEvicted: number;
  finalization?: Finalization | null;
}
export interface CompletedRunReport
  extends Omit<
    DriverReport,
    "progress" | "completedRunIds" | "completedRunsEvicted" | "finalization"
  > {
  runId: string;
  lastResult: Result;
  /** Base64 JPEG of the viewport, form fields masked, when `lastResult.page.screenshot`. */
  screenshot?: { type: "image/jpeg"; data: string };
  eventRange: {
    first: number;
    last: number;
    retainedFirst: number;
    truncated: boolean;
  };
}
export interface Snapshot {
  connected: boolean;
  descriptor: Descriptor;
  state: { id: string } | null;
  revision: string | null;
  commands: Array<{ id: string; enabled: boolean; reason?: string }>;
  recipes: Array<{ id: string; enabled: boolean; reason?: string }>;
  display: Array<{ label: string; value: unknown }>;
  execution: string;
  busy: boolean;
  finalization?: Finalization | null;
  paused: boolean;
  speed: string;
  runId: string | null;
  /** Descriptor-owned flow identity, retained through cleanup; no command parameters. */
  activeRun: { command: string | null; recipe: boolean } | null;
  progress: { step: number; total: number; lastAction: string | null };
  lastResult: Result | null;
  identity: Record<string, unknown>;
  presentations: Array<{
    id: string;
    title: string;
    explanation: string;
    enabled: boolean;
    reason?: string;
  }>;
  presentation: PresentationProgress | null;
}
interface RunListeners {
  /**
   * Receive a copy of each completed run report as soon as it exists, including
   * runs later evicted from memory. Listener errors are ignored. Returns an
   * unsubscribe function.
   */
  onRunCompleted(listener: (report: CompletedRunReport) => void): () => void;
}
interface RunStopControl {
  /** Synchronously request cooperative Stop for this exact active run. */
  stopRun(
    runId: string,
  ): { ok: true } | { ok: false; error_code: "run_not_active"; error: string };
}
export interface DriverSession
  extends Partial<RunStopControl>,
    Partial<RunListeners> {
  startPresentation(id: string, revision: string): Promise<Result>;
  advancePresentation(stageId: string): {
    ok: boolean;
    error_code?: string;
    error?: string;
  };
  observe(): Promise<Snapshot>;
  snapshot(): Promise<Snapshot>;
  execute(
    id: string,
    params: Record<string, unknown>,
    revision: string,
  ): Promise<Result>;
  runRecipe(id: string, revision: string): Promise<Result>;
  command(request: {
    id: string;
    params?: Record<string, unknown>;
    revision: string;
    recipe?: boolean;
  }): Promise<Result>;
  pause(): { ok: boolean };
  resume(): { ok: boolean };
  stop(): { ok: boolean };
  setSpeed(value: "slow" | "normal" | "fast"): { ok: boolean };
  report(): DriverReport;
  /** A detached snapshot of one of the latest 16 completed runs; null if absent or expired. */
  report(options: { runId: string }): CompletedRunReport | null;
  /** Default 5000ms total wait; timeout retains active work/cleanup for explicit retry. */
  close(options?: { timeoutMs?: number }): Promise<void>;
}
export interface ResourceScope {
  own<T>(
    resource: T,
    options: { label: string; close: (resource: T) => void | Promise<void> },
  ): T;
  attach<T>(
    resource: T,
    options: { label: string; close?: (resource: T) => void | Promise<void> },
  ): T;
  snapshot(): Array<{ label: string; owned: boolean; status: string }>;
  setup<T>(fn: (scope: ResourceScope) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
/** Trusted CLI project. The CLI owns its browser, viewer, returned session and shutdown. */
export type DriverProject = {
  url: string;
  frontend?: FrontendIdentity;
  /**
   * Resolve once the app has drawn, for example after a heading is visible.
   * The CLI awaits it after opening the page and before any observation.
   * `signal` aborts when startup stops or the wait times out.
   */
  ready?(options: {
    page: Page;
    context: BrowserContext;
    signal: AbortSignal;
  }): unknown | Promise<unknown>;
  /** 1..120000 ms, default 15000. Needs `ready`. */
  readyTimeoutMs?: number;
} & (
  | {
      enginePath: string;
      createAdapter(options: {
        page: Page;
        context: BrowserContext;
      }): BrowserAdapter | Promise<BrowserAdapter>;
      createSession?: never;
      identity?: Record<string, unknown>;
      presentations?: Presentation[];
      /** Default true in the CLI: runs that do not pass keep page text and a masked screenshot. */
      pageEvidence?: boolean;
    }
  | {
      /** Own the facade before startup commands; abort stops startup cooperatively. */
      createSession(options: {
        page: Page;
        context: BrowserContext;
        resources: ResourceScope;
        signal: AbortSignal;
        /** Acquire a partial facade once; returning the same object transfers no duplicate ownership. */
        ownSession<T extends { close(): void | Promise<void> }>(session: T): T;
      }): DriverSession | Promise<DriverSession>;
      createAdapter?: never;
    }
);
export type CreateProject = (options: {
  resources: ResourceScope;
}) => DriverProject | Promise<DriverProject>;
export const RUNTIME_CAPABILITIES: Readonly<{ runJournal: 1 }>;
/** Awaited persistence barriers. Metadata excludes observations and command parameters. */
export interface RunJournalHooks {
  startRun(info: {
    runId: string;
    command: string | null;
    recipe: boolean;
    startedAt: string;
    identity: Record<string, unknown>;
  }): void | Promise<void>;
  beforeEffect(info: {
    runId: string;
    command: string;
    effectIndex: number;
  }): void | Promise<void>;
}
export function createDriverSession<F>(options: {
  page: Page;
  context: BrowserContext;
  enginePath: string;
  adapter: BrowserAdapter<F>;
  identity?: Record<string, unknown>;
  resources?: ResourceScope;
  runJournal?: RunJournalHooks;
  presentations?: Presentation[];
  /** 1..60000ms, default 5000; marks finalization stalled without abandoning its hook. */
  finalizationWaitMs?: number;
  /** Default false. Runs that do not pass keep page text and a masked screenshot. */
  pageEvidence?: boolean;
}): Promise<DriverSession & RunStopControl & RunListeners>;
export interface FrontendIdentity {
  name: string;
  targetOrigin: string | null;
  model: { id: string; version: string };
  /** Local evidence directory; never a credential or public report field. */
  evidenceLocation: string;
  ownership: {
    browser: "owned" | "attached" | "unknown";
    context: "owned" | "attached" | "unknown";
    application: "owned" | "attached" | "unknown";
  };
}
export function createViewer(options: {
  page: Page;
  context: BrowserContext;
  session: DriverSession;
  port?: number;
  /** Default loopback. Container listeners require an explicit publicOrigin. */
  host?: "127.0.0.1" | "0.0.0.0";
  /** Exact canonical http://127.0.0.1:PORT or http://localhost:PORT; no path.
   * Publish container ports on host loopback only. This viewer is unauthenticated. */
  publicOrigin?: string;
  frontend?: FrontendIdentity;
  /** End observation and capture if the selected tab leaves this exact HTTP(S) origin. */
  captureOrigin?: string;
  /** Offer Disconnect in an origin-bound viewer. The owner performs shutdown. */
  onDisconnect?: () => void;
}): Promise<{ url: string; close(): Promise<void> }>;
export function createResourceScope(): ResourceScope;
export function createEngineClient(
  path: string,
  options?: { timeoutMs?: number },
): {
  connected(): boolean;
  request(payload: Record<string, unknown>): Promise<Record<string, any>>;
  close(): Promise<void>;
};
export class DriverError extends Error {
  code: string;
  /** An unfinished operation still owns dependent resources; retain them until explicit cleanup retry. */
  cleanupPending?: true;
  constructor(code: string, message: string);
}
