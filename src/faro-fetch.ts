import { reportApiCallFailed } from './faro.js';
import { mapFetchErrorToFailure, mapStatusToKind, sanitiseEndpointTemplate } from './faro-map.js';

export type FetchWithFailureReportingOptions = {
  endpoint: string;
  page?: string;
  /** A valid flow emits `<flow>_failed` instead of `api_call_failed` for this attempt. */
  flow?: string;
  fetchImpl?: typeof fetch;
};

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === 'string' ? name : '';
  }
  return '';
}

function isTimedOut(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted && errorName(signal.reason) === 'TimeoutError') {
    return true;
  }
  return errorName(error) === 'TimeoutError';
}

function abortSignalOf(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): AbortSignal | undefined {
  try {
    if (init != null && init.signal !== undefined) {
      return init.signal ?? undefined;
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      return input.signal;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function isOpaque(response: Response): boolean {
  return response.type === 'opaque' || response.type === 'opaqueredirect';
}

/** After this long, a 403 is reported without its `error` code. */
export const FORBIDDEN_BODY_TIMEOUT_MS = 3000;

async function errorCodeFromForbidden(
  response: Response,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  let text: string;
  try {
    text = await response.clone().text();
  } catch (error) {
    // The caller cancelled after it got the response. The code is unknown, and guessing
    // `server` would raise a false alert, so this attempt is not reported. An abort with a
    // custom reason rejects with that reason, so the signal is checked too.
    if (!isTimedOut(error, signal) && (signal?.aborted || errorName(error) === 'AbortError')) {
      throw error;
    }
    return undefined;
  }
  try {
    const data: unknown = JSON.parse(text);
    if (data && typeof data === 'object' && 'error' in data) {
      return typeof data.error === 'string' ? data.error : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function errorCodeInTime(
  response: Response,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, FORBIDDEN_BODY_TIMEOUT_MS, undefined);
  });
  try {
    return await Promise.race([errorCodeFromForbidden(response, signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

function isRedirectOrNotModified(response: Response): boolean {
  return response.status >= 300 && response.status < 400;
}

/** Runs up to `response.clone()` before it yields, so the caller can read the body at once. */
async function reportFailedResponse(
  response: Response,
  signal: AbortSignal | undefined,
  options: FetchWithFailureReportingOptions,
): Promise<void> {
  if (isOpaque(response) || response.ok || isRedirectOrNotModified(response)) {
    return;
  }
  const code = response.status === 403 ? await errorCodeInTime(response, signal) : undefined;
  const kind = mapStatusToKind(response.status, code);
  reportApiCallFailed(
    kind,
    response.status,
    sanitiseEndpointTemplate(options.endpoint),
    options.page,
    options.flow,
  );
}

export async function fetchWithFailureReporting(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  options: FetchWithFailureReportingOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  let response: Response;
  try {
    response = await fetchImpl(input, init);
  } catch (error) {
    try {
      const mapped = mapFetchErrorToFailure(error, {
        timedOut: isTimedOut(error, abortSignalOf(input, init)),
      });
      if (mapped) {
        reportApiCallFailed(
          mapped.kind,
          mapped.status,
          options.endpoint,
          options.page,
          options.flow,
        );
      }
    } catch {
      // reporting must never change the thrown error
    }
    throw error;
  }
  // Not awaited: a slow 403 body must not delay the caller, and reporting must never
  // change the return value.
  void reportFailedResponse(response, abortSignalOf(input, init), options).catch(() => undefined);
  return response;
}
