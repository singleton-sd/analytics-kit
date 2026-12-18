import { reportApiCallFailed } from './faro.js';
import { mapFetchErrorToFailure, mapStatusToKind, sanitiseEndpointTemplate } from './faro-map.js';

export type FetchWithFailureReportingOptions = {
  endpoint: string;
  page?: string;
  /** When set, emit `<flow>_failed` and suppress `api_call_failed` for this attempt. */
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

async function errorCodeFromForbidden(response: Response): Promise<string | undefined> {
  try {
    const cloned = response.clone();
    const data: unknown = await cloned.json();
    if (data && typeof data === 'object' && 'error' in data) {
      const code = (data as { error?: unknown }).error;
      return typeof code === 'string' ? code : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function reportFailedResponse(
  response: Response,
  options: FetchWithFailureReportingOptions,
): Promise<void> {
  if (isOpaque(response) || response.ok) {
    return;
  }
  const code = response.status === 403 ? await errorCodeFromForbidden(response) : undefined;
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
  try {
    await reportFailedResponse(response, options);
  } catch {
    // reporting must never change the return value
  }
  return response;
}
