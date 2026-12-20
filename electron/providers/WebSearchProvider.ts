import { LocalStore } from '../store/LocalStore';
import { SecretsManager, type SecretKeyName } from '../store/SecretsManager';

export type SearchProviderKind = 'exa' | 'brave' | 'disabled';

const EXA_SEARCH_URL = 'https://api.exa.ai/search';
const BRAVE_SEARCH_URL = 'https://api.search.brave.com/res/v1/web/search';
const DEFAULT_MAX_RESULTS = 5;
const MAX_SNIPPET_LENGTH = 500;

function clampMaxResults(maxResults?: number): number {
  if (typeof maxResults !== 'number' || !Number.isFinite(maxResults)) {
    return DEFAULT_MAX_RESULTS;
  }
  return Math.min(10, Math.max(1, Math.trunc(maxResults)));
}

function normalizeSnippet(raw: string | undefined): string {
  if (!raw) {
    return '';
  }
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= MAX_SNIPPET_LENGTH) {
    return compact;
  }
  return `${compact.slice(0, MAX_SNIPPET_LENGTH - 1)}…`;
}

function normalizeResultItem(raw: {
  url: unknown;
  title: unknown;
  snippet: string | undefined;
  publishedAt: unknown;
}): WebSearchResult | null {
  if (typeof raw.url !== 'string' || !raw.url.trim()) {
    return null;
  }
  const url = raw.url.trim();
  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0 ? raw.title.trim() : url;
  const publishedAt =
    typeof raw.publishedAt === 'string' && raw.publishedAt.trim().length > 0
      ? raw.publishedAt.trim()
      : undefined;

  return {
    title,
    url,
    snippet: normalizeSnippet(raw.snippet),
    ...(publishedAt ? { publishedAt } : {})
  };
}

const ACTIVE_PROVIDER_META: Record<
  Exclude<SearchProviderKind, 'disabled'>,
  { keyName: SecretKeyName; label: string }
> = {
  exa: { keyName: 'EXA_API_KEY', label: 'Exa' },
  brave: { keyName: 'BRAVE_API_KEY', label: 'Brave Search' }
};

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
}

export interface WebSearchParams {
  query: string;
  maxResults?: number;
}

export type WebSearchStatus = 'ok' | 'disabled' | 'missing_api_key' | 'error';

export interface WebSearchResponse {
  ok: boolean;
  status: WebSearchStatus;
  provider: SearchProviderKind;
  query: string;
  results: WebSearchResult[];
  message?: string;
}

export interface WebSearchProviderOptions {
  localStore: LocalStore;
  secretsManager: SecretsManager;
  fetchFn?: typeof fetch;
}

/**
 * Unified Main-process web search provider routing `web_search` to Exa,
 * Brave Search, or graceful disabled/unconfigured guidance based on live
 * `LocalStore` settings and `SecretsManager`.
 */
export class WebSearchProvider {
  private readonly localStore: LocalStore;
  private readonly secretsManager: SecretsManager;
  private readonly fetchFn: typeof fetch;

  constructor(options: WebSearchProviderOptions) {
    this.localStore = options.localStore;
    this.secretsManager = options.secretsManager;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async search(params: WebSearchParams): Promise<WebSearchResponse> {
    const query = params.query.trim();
    const settings = await this.localStore.getSettings();
    const provider = settings.providers.search;

    if (provider === 'disabled') {
      return {
        ok: false,
        status: 'disabled',
        provider: 'disabled',
        query,
        results: [],
        message:
          'Busca na web está desativada nas Configurações. Selecione Exa ou Brave Search em Configurações > Provedores para habilitar.'
      };
    }

    const meta = ACTIVE_PROVIDER_META[provider];
    const apiKey = this.secretsManager.getSecret(meta.keyName);
    if (!apiKey) {
      return {
        ok: false,
        status: 'missing_api_key',
        provider,
        query,
        results: [],
        message: `Chave de API do provedor ${meta.label} (${meta.keyName}) não configurada. Adicione a chave em .env.local e recarregue em Configurações.`
      };
    }

    const maxResults = clampMaxResults(params.maxResults);

    try {
      const results =
        provider === 'exa'
          ? await this.searchExa(query, maxResults, apiKey)
          : await this.searchBrave(query, maxResults, apiKey);

      return {
        ok: true,
        status: 'ok',
        provider,
        query,
        results
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        status: 'error',
        provider,
        query,
        results: [],
        message: `Falha na busca web (${meta.label}): ${detail}`
      };
    }
  }

  private async searchExa(
    query: string,
    maxResults: number,
    apiKey: string
  ): Promise<WebSearchResult[]> {
    const response = await this.fetchFn(EXA_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        query,
        numResults: maxResults,
        contents: {
          highlights: true,
          text: { maxCharacters: MAX_SNIPPET_LENGTH }
        }
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      results?: Array<{
        title?: unknown;
        url?: unknown;
        highlights?: unknown;
        summary?: unknown;
        text?: unknown;
        publishedDate?: unknown;
      }>;
    };

    const rawResults = Array.isArray(payload.results) ? payload.results : [];
    const normalized: WebSearchResult[] = [];
    for (const item of rawResults) {
      const highlight =
        Array.isArray(item.highlights) && typeof item.highlights[0] === 'string'
          ? item.highlights[0]
          : undefined;
      const snippetSource =
        highlight ??
        (typeof item.summary === 'string' ? item.summary : undefined) ??
        (typeof item.text === 'string' ? item.text : undefined);

      const entry = normalizeResultItem({
        url: item.url,
        title: item.title,
        snippet: snippetSource,
        publishedAt: item.publishedDate
      });
      if (entry) {
        normalized.push(entry);
      }
    }
    return normalized;
  }

  private async searchBrave(
    query: string,
    maxResults: number,
    apiKey: string
  ): Promise<WebSearchResult[]> {
    const url = new URL(BRAVE_SEARCH_URL);
    url.searchParams.set('q', query);
    url.searchParams.set('count', String(maxResults));

    const response = await this.fetchFn(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      web?: {
        results?: Array<{
          title?: unknown;
          url?: unknown;
          description?: unknown;
          page_age?: unknown;
          age?: unknown;
        }>;
      };
    };

    const rawResults = Array.isArray(payload.web?.results) ? payload.web.results : [];
    const normalized: WebSearchResult[] = [];
    for (const item of rawResults) {
      const entry = normalizeResultItem({
        url: item.url,
        title: item.title,
        snippet: typeof item.description === 'string' ? item.description : undefined,
        publishedAt: item.page_age ?? item.age
      });
      if (entry) {
        normalized.push(entry);
      }
    }
    return normalized;
  }
}
