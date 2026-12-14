import {
  initializeFaro,
  InternalLoggerLevel,
  defaultGlobalObjectKey,
  type Config,
  type Faro,
  type Instrumentation,
  type MetaItem,
  type Transport,
  type TransportItem,
} from '@grafana/faro-core';
// SessionInstrumentation's ESM file imports @grafana/faro-core/internal, which Node
// cannot load as a directory. The package root export works in Node and, with
// sideEffects: false, still tree-shakes away getWebInstrumentations.
import { SessionInstrumentation } from '@grafana/faro-web-sdk';
import { createPageMeta } from '@grafana/faro-web-sdk/dist/esm/metas/page/meta.js';
import { FetchTransport } from '@grafana/faro-web-sdk/dist/esm/transports/fetch/transport.js';

import { faroBeforeSend } from './faro-before-send.js';
import type { FaroEnvironment } from './faro-env.js';

export { faroBeforeSend } from './faro-before-send.js';

export type FaroSdkInitInput = {
  collectorUrl: string;
  appName: string;
  environment: FaroEnvironment;
};

const SESSION_TRACKING = {
  enabled: true,
  persistent: false,
  samplingRate: 1,
} as const;

let lastInitializeConfig: Config | undefined;

export function getLastFaroInitializeConfig(): Config | undefined {
  return lastInitializeConfig;
}

export function buildFaroInitializeConfig(input: FaroSdkInitInput): Config {
  return {
    app: {
      name: input.appName,
      environment: input.environment,
    },
    instrumentations: [new SessionInstrumentation() as Instrumentation],
    transports: [new FetchTransport({ url: input.collectorUrl }) as Transport],
    metas: [createPageMeta() as MetaItem],
    sessionTracking: { ...SESSION_TRACKING },
    dedupe: false,
    beforeSend: (item: TransportItem) => faroBeforeSend(item),
    preventGlobalExposure: true,
    isolate: true,
    parseStacktrace: () => ({ frames: [] }),
    unpatchedConsole: console,
    globalObjectKey: defaultGlobalObjectKey,
    internalLoggerLevel: InternalLoggerLevel.ERROR,
    paused: false,
  };
}

export function createFaroClient(input: FaroSdkInitInput): Faro {
  const config = buildFaroInitializeConfig(input);
  lastInitializeConfig = config;
  return initializeFaro(config);
}
