import { setFlowReporter } from './faro-flow.js';
import { resolveFaroEnvironment, type FaroEnvironment } from './faro-env.js';
import { sanitiseEndpointTemplate, type FaroFailureKind } from './faro-map.js';
import type { LeadFormType } from './leads.js';

export type { FaroEnvironment } from './faro-env.js';
export type { FaroFailureKind } from './faro-map.js';

const DEFAULT_PAGE = 'unknown';
const FLOW_NAME = /^[a-z][a-z0-9_]{0,62}$/;

export type FaroReportingOptions = {
  collectorUrl: string;
  appName: string;
  productionHostnames: readonly string[];
  defaultPage?: string;
  isProductionBuild?: boolean;
};

export type FaroFailureInput = {
  kind: FaroFailureKind;
  page: string;
  status: number | string;
};

type StoredConfig = {
  collectorUrl: string;
  appName: string;
  productionHostnames: readonly string[];
  defaultPage: string;
  isProductionBuild: boolean;
  enabled: boolean;
};

type FaroPushEvent = (
  name: string,
  attributes?: Record<string, string>,
  domain?: string,
  options?: { skipDedupe?: boolean },
) => void;

export type FaroClientLike = {
  api: {
    pushEvent: FaroPushEvent;
  };
};

export type FaroSdkInitInput = {
  collectorUrl: string;
  appName: string;
  environment: FaroEnvironment;
};

export type FaroSdkModule = {
  createFaroClient: (input: FaroSdkInitInput) => FaroClientLike;
};

type QueuedEvent = {
  name: string;
  attributes: Record<string, string>;
};

let stored: StoredConfig | undefined;
let client: FaroClientLike | undefined;
let initPromise: Promise<FaroClientLike | null> | undefined;
let queue: QueuedEvent[] = [];
let sdkLoader: (() => Promise<FaroSdkModule>) | undefined;

function presentText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function readHostnames(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function readOptions(options: FaroReportingOptions | undefined): StoredConfig {
  const collectorUrl = presentText(options?.collectorUrl) ?? '';
  const appName = presentText(options?.appName) ?? '';
  const defaultPage = presentText(options?.defaultPage) ?? DEFAULT_PAGE;
  return {
    collectorUrl,
    appName,
    productionHostnames: readHostnames(options?.productionHostnames),
    defaultPage,
    isProductionBuild: options?.isProductionBuild !== false,
    enabled: collectorUrl !== '' && appName !== '',
  };
}

function configsEqual(left: StoredConfig, right: StoredConfig): boolean {
  return (
    left.collectorUrl === right.collectorUrl &&
    left.appName === right.appName &&
    left.defaultPage === right.defaultPage &&
    left.isProductionBuild === right.isProductionBuild &&
    left.enabled === right.enabled &&
    left.productionHostnames.length === right.productionHostnames.length &&
    left.productionHostnames.every((host, index) => host === right.productionHostnames[index])
  );
}

function readEnv(name: string): string | undefined {
  try {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const value = env?.[name];
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function isFaroTestRuntime(): boolean {
  return readEnv('NODE_ENV') === 'test' || Boolean(readEnv('NODE_TEST_CONTEXT'));
}

function readLocation(): { hostname?: string; pathname?: string } {
  try {
    const location = (globalThis as { location?: { hostname?: string; pathname?: string } })
      .location;
    if (!location) {
      return {};
    }
    const result: { hostname?: string; pathname?: string } = {};
    if (typeof location.hostname === 'string') {
      result.hostname = location.hostname;
    }
    if (typeof location.pathname === 'string') {
      result.pathname = location.pathname;
    }
    return result;
  } catch {
    return {};
  }
}

function environmentForInit(config: StoredConfig): FaroEnvironment {
  if (isFaroTestRuntime()) {
    return 'dev';
  }
  return resolveFaroEnvironment({
    ...readLocation(),
    productionHostnames: config.productionHostnames,
    isProductionBuild: config.isProductionBuild,
  });
}

function hasWindow(): boolean {
  try {
    return typeof globalThis.window !== 'undefined';
  } catch {
    return false;
  }
}

function resolvePage(page?: string): string {
  return presentText(page) ?? stored?.defaultPage ?? DEFAULT_PAGE;
}

function apiCallAttributes(
  kind: FaroFailureKind,
  status: number | string,
  endpointTemplate: string,
  page?: string,
): Record<string, string> {
  return {
    kind: String(kind),
    page: resolvePage(page),
    status: String(status),
    endpoint: sanitiseEndpointTemplate(endpointTemplate),
  };
}

function flowAttributes(input: FaroFailureInput): Record<string, string> {
  return {
    kind: String(input.kind),
    page: resolvePage(input.page),
    status: String(input.status),
  };
}

function isValidFlow(flow: string): boolean {
  return FLOW_NAME.test(flow) && !flow.endsWith('_failed');
}

function pushEvent(target: FaroClientLike, name: string, attributes: Record<string, string>): void {
  try {
    target.api.pushEvent(name, attributes, undefined, { skipDedupe: true });
  } catch {
    // Faro must never break the caller.
  }
}

async function loadAndInit(): Promise<FaroClientLike | null> {
  try {
    const load = sdkLoader ?? (() => import('./faro-sdk.js'));
    const sdk = await load();
    if (!stored?.enabled) {
      return null;
    }
    const instance = sdk.createFaroClient({
      collectorUrl: stored.collectorUrl,
      appName: stored.appName,
      environment: environmentForInit(stored),
    });
    client = instance;
    const pending = queue;
    queue = [];
    for (const item of pending) {
      pushEvent(instance, item.name, item.attributes);
    }
    return instance;
  } catch {
    queue = [];
    return null;
  }
}

async function ensureClient(): Promise<FaroClientLike | null> {
  try {
    if (client) {
      return client;
    }
    if (!stored?.enabled) {
      return null;
    }
    if (!hasWindow() && sdkLoader === undefined) {
      return null;
    }
    if (initPromise) {
      return initPromise;
    }
    initPromise = loadAndInit();
    const instance = await initPromise;
    if (!instance) {
      initPromise = undefined;
    }
    return instance;
  } catch {
    initPromise = undefined;
    return null;
  }
}

function enqueue(name: string, attributes: Record<string, string>): void {
  if (!hasWindow()) {
    return;
  }
  if (client) {
    pushEvent(client, name, attributes);
    return;
  }
  queue.push({ name, attributes });
  void ensureClient().catch(() => undefined);
}

export function configureFaroReporting(options: FaroReportingOptions): void {
  try {
    const next = readOptions(options);
    if (stored && configsEqual(stored, next)) {
      return;
    }
    if (client !== undefined || initPromise !== undefined) {
      return;
    }
    stored = next;
    setFlowReporter(reportFlowFailed);
  } catch {
    // never throw
  }
}

export function reportApiCallFailed(
  kind: FaroFailureKind,
  status: number | string,
  endpointTemplate: string,
  page?: string,
  flow?: string,
): void {
  try {
    if (!stored?.enabled) {
      return;
    }
    const flowName = presentText(flow);
    if (flowName !== undefined && isValidFlow(flowName)) {
      enqueue(`${flowName}_failed`, {
        kind: String(kind),
        page: resolvePage(page),
        status: String(status),
      });
      return;
    }
    enqueue('api_call_failed', apiCallAttributes(kind, status, endpointTemplate, page));
  } catch {
    // never throw
  }
}

export function reportFlowFailed(flow: string, input: FaroFailureInput): void {
  try {
    if (!stored?.enabled) {
      return;
    }
    const flowName = presentText(flow);
    if (flowName === undefined || !isValidFlow(flowName)) {
      // No endpoint is known here, so it is '/'.
      enqueue('api_call_failed', apiCallAttributes(input.kind, input.status, '/', input.page));
      return;
    }
    enqueue(`${flowName}_failed`, flowAttributes(input));
  } catch {
    // never throw
  }
}

export function reportFormSubmitFailed(formType: LeadFormType, input: FaroFailureInput): void {
  try {
    reportFlowFailed(`${formType}_submit`, input);
  } catch {
    // never throw
  }
}

export function setFaroSdkLoaderForTests(loader?: () => Promise<FaroSdkModule>): void {
  sdkLoader = loader;
}

export function resetFaroReportingForTests(): void {
  setFlowReporter(undefined);
  stored = undefined;
  client = undefined;
  initPromise = undefined;
  queue = [];
  sdkLoader = undefined;
}

export async function flushFaroReportingForTests(): Promise<void> {
  try {
    if (initPromise) {
      await initPromise;
    }
    await Promise.resolve();
    await Promise.resolve();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 400);
    });
  } catch {
    // tests still complete
  }
}
