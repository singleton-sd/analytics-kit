type FaroPageMeta = {
  url?: string;
};

type FaroSendItem = {
  meta?: {
    page?: FaroPageMeta;
  };
};

export function faroBeforeSend<T>(item: T): T {
  if (!item || typeof item !== 'object') {
    return item;
  }
  const page = (item as FaroSendItem).meta?.page;
  if (!page) {
    return item;
  }
  const url = page.url;
  if (typeof url !== 'string') {
    return item;
  }
  try {
    const parsed = new URL(url);
    const isWeb = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    page.url = isWeb ? `${parsed.origin}${parsed.pathname}` : '';
  } catch {
    page.url = '';
  }
  return item;
}
