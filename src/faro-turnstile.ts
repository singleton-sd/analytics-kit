export type TurnstileFailureGate = {
  beginAttempt(): boolean;
  settle(): void;
  onWidgetError(): void;
  onWidgetExpired(): void;
  onScriptLoadError(): void;
  watchScript(target: EventTarget): () => void;
};

export function createTurnstileFailureGate(options: {
  onFailure: (failure: { kind: 'turnstile'; status: 0 }) => void;
}): TurnstileFailureGate {
  let eligible = false;
  let scriptLoadFailed = false;
  let reportedThisAttempt = false;
  let blockedUntilSettle = false;

  function reportOnce(): void {
    if (!eligible || reportedThisAttempt) {
      return;
    }
    reportedThisAttempt = true;
    eligible = false;
    try {
      options.onFailure({ kind: 'turnstile', status: 0 });
    } catch {
      // onFailure must never break the caller.
    }
  }

  function onScriptLoadError(): void {
    try {
      scriptLoadFailed = true;
      if (eligible) {
        reportOnce();
        blockedUntilSettle = true;
      }
    } catch {
      // never throw
    }
  }

  return {
    beginAttempt(): boolean {
      try {
        if (blockedUntilSettle) {
          return false;
        }
        eligible = true;
        reportedThisAttempt = false;
        if (scriptLoadFailed) {
          reportOnce();
          blockedUntilSettle = true;
          return false;
        }
        return true;
      } catch {
        return true;
      }
    },
    settle(): void {
      try {
        eligible = false;
        reportedThisAttempt = false;
        blockedUntilSettle = false;
      } catch {
        // never throw
      }
    },
    onWidgetError(): void {
      try {
        reportOnce();
      } catch {
        // never throw
      }
    },
    onWidgetExpired(): void {
      try {
        reportOnce();
      } catch {
        // never throw
      }
    },
    onScriptLoadError,
    watchScript(target: EventTarget): () => void {
      const handler = (): void => {
        onScriptLoadError();
      };
      try {
        target.addEventListener('error', handler);
      } catch {
        return () => undefined;
      }
      return () => {
        try {
          target.removeEventListener('error', handler);
        } catch {
          // never throw
        }
      };
    },
  };
}
