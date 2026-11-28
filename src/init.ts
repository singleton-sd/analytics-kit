export type InitAnalyticsOptions = {
  websiteId: string;
};

/**
 * No-op stub. A later PR will load the official tracker against
 * `https://analytics.singletonsd.com`. This function must not inject tags,
 * touch the DOM, or make a network call.
 */
export function initAnalytics(options: InitAnalyticsOptions): void {
  void options;
}
