import { ANALYTICS_HOST_URL, ANALYTICS_SCRIPT_PATH } from './constants.js';
import { stripPiiQueryParams } from './pii.js';

const UMAMI_BEFORE_SEND_NAME = 'ssdAnalyticsKitBeforeSend';

export type InitAnalyticsOptions = {
  websiteId: string;
  hostUrl?: string;
  domains?: string;
  autoTrack?: boolean;
};

export type TrackEventData = Record<string, string | number | boolean>;

type UmamiTracker = {
  track: (name: string, data?: TrackEventData) => void;
};

type AnalyticsWindow = Window & {
  umami?: UmamiTracker;
};

function presentText(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
}

function resolveHostUrl(hostUrl: string | undefined): string {
  return presentText(hostUrl)?.replace(/\/+$/, '') ?? ANALYTICS_HOST_URL;
}

function trackerSrc(hostUrl: string | undefined): string {
  return `${resolveHostUrl(hostUrl)}${ANALYTICS_SCRIPT_PATH}`;
}

function browserWindow(): AnalyticsWindow | undefined {
  try {
    const win = globalThis.window;
    return win === undefined ? undefined : (win as AnalyticsWindow);
  } catch {
    return undefined;
  }
}

function browserDocument(): Document | undefined {
  try {
    const doc = browserWindow()?.document ?? globalThis.document;
    return doc === undefined ? undefined : doc;
  } catch {
    return undefined;
  }
}

function scriptSrcOf(script: HTMLScriptElement): string {
  return script.getAttribute('src') ?? '';
}

function hasTrackerScript(doc: Document): boolean {
  const scripts = doc.getElementsByTagName('script');
  for (let index = 0; index < scripts.length; index += 1) {
    const script = scripts.item(index);
    if (script !== null && script.hasAttribute('data-website-id') && scriptSrcOf(script) !== '') {
      return true;
    }
  }
  return false;
}

function appendTracker(doc: Document, script: HTMLScriptElement): void {
  const parent = doc.head ?? doc.documentElement ?? doc.body;
  parent?.appendChild(script);
}

function umamiBeforeSend(_type: unknown, payload: unknown): unknown {
  try {
    if (!payload || typeof payload !== 'object') {
      return payload;
    }
    const next: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
    if (typeof next.url === 'string') {
      next.url = stripPiiQueryParams(next.url);
    }
    if (typeof next.referrer === 'string') {
      next.referrer = stripPiiQueryParams(next.referrer);
    }
    return next;
  } catch {
    return payload;
  }
}

function installUmamiBeforeSend(win: AnalyticsWindow): boolean {
  try {
    const target = win as unknown as Record<string, unknown>;
    target[UMAMI_BEFORE_SEND_NAME] = umamiBeforeSend;
    return typeof target[UMAMI_BEFORE_SEND_NAME] === 'function';
  } catch {
    return false;
  }
}

/**
 * Inject the official Umami tracker once per page. SSR, empty `websiteId`, and a
 * second call are no-ops. Never throws. Does not read or write attribution.
 */
export function initAnalytics(options: InitAnalyticsOptions): void {
  try {
    const websiteId = presentText(options.websiteId);
    if (websiteId === undefined) {
      return;
    }
    const win = browserWindow();
    const doc = browserDocument();
    if (win === undefined || doc === undefined) {
      return;
    }
    if (hasTrackerScript(doc)) {
      return;
    }

    const hookInstalled = installUmamiBeforeSend(win);
    const src = trackerSrc(options.hostUrl);
    const script = doc.createElement('script');
    script.defer = true;
    script.setAttribute('src', src);
    script.setAttribute('data-website-id', websiteId);
    if (hookInstalled) {
      script.setAttribute('data-before-send', UMAMI_BEFORE_SEND_NAME);
    } else {
      script.setAttribute('data-exclude-search', 'true');
      script.setAttribute('data-exclude-hash', 'true');
    }

    const domains = presentText(options.domains);
    if (domains !== undefined) {
      script.setAttribute('data-domains', domains);
    }
    if (options.autoTrack !== undefined) {
      script.setAttribute('data-auto-track', options.autoTrack ? 'true' : 'false');
    }

    appendTracker(doc, script);
  } catch {
    // SSR, locked-down documents, and unexpected DOM errors stay silent.
  }
}

/**
 * Call `window.umami.track` when the tracker is present. Otherwise a no-op.
 * Never throws. Does not send attribution fields.
 */
export function trackEvent(name: string, data?: TrackEventData): void {
  try {
    const eventName = presentText(name);
    if (eventName === undefined) {
      return;
    }
    const track = browserWindow()?.umami?.track;
    if (typeof track !== 'function') {
      return;
    }
    if (data === undefined) {
      track(eventName);
      return;
    }
    track(eventName, data);
  } catch {
    // Missing tracker, blocked window, or a throwing track implementation.
  }
}
