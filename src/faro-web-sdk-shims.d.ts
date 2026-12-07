declare module '@grafana/faro-web-sdk/dist/esm/transports/fetch/transport.js' {
  export class FetchTransport {
    constructor(options: { url: string });
    name: string;
    send(items: unknown): Promise<void>;
  }
}

declare module '@grafana/faro-web-sdk/dist/esm/metas/page/meta.js' {
  export function createPageMeta(options?: {
    generatePageId?: (location: Location) => string;
    initialPageMeta?: { url?: string; id?: string };
  }): () => { page: { url?: string; id?: string } };
}
