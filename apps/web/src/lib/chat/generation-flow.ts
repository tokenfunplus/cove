import type { GenerationBatch } from "@cove/api-contract";

export function terminalBatch(batch: GenerationBatch) {
  return batch.state !== "pending" && batch.state !== "streaming";
}

// A retry keeps the Batch ID. Only the same set of attempts may update its view.
export function sameAttempts(a: GenerationBatch, b: GenerationBatch) {
  return a.id === b.id && a.conversation_id === b.conversation_id &&
    a.targets.length === b.targets.length &&
    a.targets.every((target, i) =>
      target.id === b.targets[i].id && target.generation.id === b.targets[i].generation.id);
}

type Phase = "idle" | "admitting" | "running" | "stopping" | "refreshing";
type Snapshot = { phase: Phase; batch?: GenerationBatch };
type Kind = "send" | "retry" | "restore";

export class GenerationOperation {
  readonly observer = new AbortController();
  batchId?: string;
  retryGenerationId?: string;
  stop?: Promise<boolean>;
  startBrowserInference: boolean;
  onPredictFollowUp?: (id: string) => void;
  private resolveAdmission!: () => void;
  readonly admitted = new Promise<void>(resolve => { this.resolveAdmission = resolve; });

  constructor(readonly kind: Kind, public conversationId: string) {
    this.startBrowserInference = kind !== "restore";
  }

  // A stop requested during creation awaits this exact command's reply.
  // An unsuccessful admission releases the waiter without a Batch to cancel.
  admit(batchId?: string, retryGenerationId?: string) {
    this.batchId = batchId;
    this.retryGenerationId = retryGenerationId;
    this.resolveAdmission();
  }
}

// One controller per visible Chat or Answer Tools runtime. Token identity
// survives branch adoption and distinguishes retries of the very same Batch.
export class GenerationFlow {
  private snapshot: Snapshot = { phase: "idle" };
  private listeners = new Set<() => void>();
  private operation?: GenerationOperation;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  read = () => this.snapshot;
  private publish(phase: Phase, batch?: GenerationBatch) {
    this.snapshot = { phase, batch };
    for (const listener of this.listeners) listener();
  }

  get current() { return this.operation; }
  get busy() { return this.snapshot.phase !== "idle" && this.snapshot.phase !== "refreshing"; }

  begin(kind: Kind, conversationId: string) {
    if (this.busy) return;
    this.operation?.observer.abort();
    const operation = new GenerationOperation(kind, conversationId);
    this.operation = operation;
    this.publish("admitting", this.snapshot.batch);
    return operation;
  }

  owns(operation: GenerationOperation, selected: string | undefined) {
    return this.operation === operation && operation.conversationId === selected;
  }

  run(operation: GenerationOperation, batch: GenerationBatch) {
    if (!this.owns(operation, batch.conversation_id) ||
        operation.batchId !== batch.id || operation.stop) return false;
    this.publish("running", batch);
    return true;
  }

  setBatch = (next: GenerationBatch | undefined |
    ((current: GenerationBatch | undefined) => GenerationBatch | undefined)) => {
    const batch = typeof next === "function" ? next(this.snapshot.batch) : next;
    if (batch !== this.snapshot.batch) this.publish(this.snapshot.phase, batch);
  };

  stop(operation: GenerationOperation, cancel: () => Promise<boolean>) {
    if (operation.stop) return operation.stop;
    const previous = this.snapshot.phase;
    // A failed stop can resume observation, but may never initiate a new
    // browser request after the user has asked to stop.
    operation.startBrowserInference = false;
    operation.stop = operation.admitted.then(cancel).then(ok => {
      if (this.operation === operation && !ok) {
        operation.stop = undefined;
        this.publish(previous, this.snapshot.batch);
      }
      return ok;
    });
    this.publish("stopping", this.snapshot.batch);
    return operation.stop;
  }

  // A saved reply can be read again without blocking a subsequent send.
  refreshing(operation: GenerationOperation) {
    if (this.operation === operation) this.publish("refreshing", this.snapshot.batch);
  }

  finish(operation: GenerationOperation) {
    if (!operation.batchId) operation.admit();
    if (this.operation !== operation) return;
    this.operation = undefined;
    operation.observer.abort();
    this.publish("idle", this.snapshot.batch);
  }

  reset() {
    const previous = this.operation;
    this.operation = undefined;
    previous?.observer.abort();
    this.publish("idle");
  }
}
