type PendingAction = {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  remaining: number;
  deadline: number;
  timer?: ReturnType<typeof setTimeout>;
};

// Each installed App frame owns its action deadlines and its foreground image review.
export class BrowserAppActions {
  private pending = new Map<string, PendingAction>();
  private reviewingImage = false;
  documentVersion = 0;

  waitForResult(id: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const action: PendingAction = { resolve, reject, remaining: 30_000, deadline: 0 };
      this.pending.set(id, action);
      if (!this.reviewingImage) this.startTimer(id, action);
    });
  }

  private startTimer(id: string, action: PendingAction) {
    action.deadline = performance.now() + action.remaining;
    action.timer = setTimeout(() => {
      this.pending.delete(id);
      action.reject(new Error("Action interrupted; inspect the App before retrying"));
    }, action.remaining);
  }

  setImageReviewOpen(open: boolean) {
    if (this.reviewingImage === open) return;
    this.reviewingImage = open;
    for (const [id, action] of this.pending) {
      if (open) {
        clearTimeout(action.timer);
        action.remaining = Math.max(0, action.deadline - performance.now());
      } else {
        this.startTimer(id, action);
      }
    }
  }

  finish(id: string, value: unknown, error?: string) {
    const action = this.pending.get(id);
    if (!action) return;
    clearTimeout(action.timer);
    this.pending.delete(id);
    if (error) action.reject(new Error(error));
    else action.resolve(value);
  }

  closeDocument() {
    this.documentVersion++;
    for (const action of this.pending.values()) {
      clearTimeout(action.timer);
      action.reject(new Error("App closed; inspect saved data before retrying"));
    }
    this.pending.clear();
    this.reviewingImage = false;
  }
}
