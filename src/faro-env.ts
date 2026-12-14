export type FaroEnvironment = 'production' | 'preview' | 'dev';

export type ResolveFaroEnvironmentInput = {
  hostname?: string;
  pathname?: string;
  productionHostnames: readonly string[];
  isProductionBuild?: boolean;
};

function trimTrailingDots(value: string): string {
  return value.replace(/\.+$/, '');
}

function normaliseHostname(hostname: string): string {
  return trimTrailingDots(hostname.trim().toLowerCase());
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function isDevHostname(hostname: string | undefined): boolean {
  if (hostname === undefined) {
    return true;
  }
  const normalised = normaliseHostname(hostname);
  if (normalised === '') {
    return true;
  }
  const unbracketed = stripIpv6Brackets(normalised);
  if (normalised === 'localhost' || normalised.endsWith('.localhost')) {
    return true;
  }
  if (unbracketed === '127.0.0.1' || unbracketed === '0.0.0.0' || unbracketed === '::1') {
    return true;
  }
  return false;
}

function allowlistHostnames(productionHostnames: readonly string[]): Set<string> {
  const allowed = new Set<string>();
  if (!Array.isArray(productionHostnames)) {
    return allowed;
  }
  for (const entry of productionHostnames) {
    if (typeof entry !== 'string') {
      continue;
    }
    const normalised = normaliseHostname(entry);
    if (normalised) {
      allowed.add(normalised);
    }
  }
  return allowed;
}

export function resolveFaroEnvironment(input: ResolveFaroEnvironmentInput): FaroEnvironment {
  if (input.isProductionBuild === false) {
    return 'dev';
  }
  if (isDevHostname(input.hostname)) {
    return 'dev';
  }
  const pathname = typeof input.pathname === 'string' ? input.pathname : '';
  if (pathname.startsWith('/pr-preview/')) {
    return 'preview';
  }
  const hostname = normaliseHostname(input.hostname ?? '');
  if (allowlistHostnames(input.productionHostnames).has(hostname)) {
    return 'production';
  }
  return 'preview';
}
