import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../electron/store/LocalStore';
import { SecretsManager } from '../electron/store/SecretsManager';
import { WebSearchProvider } from '../electron/providers/WebSearchProvider';

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'astrogildo-web-search-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('WebSearchProvider', () => {
  it('returns structured guidance without throwing when search provider is disabled', async () => {
    const dir = await createTempDir();
    const localStore = new LocalStore(dir);
    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn();
    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const response = await provider.search({ query: 'astrogildo electron' });

    expect(response.ok).toBe(false);
    expect(response.status).toBe('disabled');
    expect(response.provider).toBe('disabled');
    expect(response.results).toEqual([]);
    expect(response.message).toMatch(/Configura/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns structured guidance without throwing when active provider lacks API key', async () => {
    const dir = await createTempDir();
    const localStore = new LocalStore(dir);
    await localStore.updateSettings({ providers: { search: 'exa' } });

    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn();
    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const exaResponse = await provider.search({ query: 'electron ipc' });
    expect(exaResponse.ok).toBe(false);
    expect(exaResponse.status).toBe('missing_api_key');
    expect(exaResponse.provider).toBe('exa');
    expect(exaResponse.results).toEqual([]);
    expect(exaResponse.message).toContain('EXA_API_KEY');
    expect(exaResponse.message).toMatch(/Configura/i);

    await localStore.updateSettings({ providers: { search: 'brave' } });
    const braveResponse = await provider.search({ query: 'electron ipc' });
    expect(braveResponse.ok).toBe(false);
    expect(braveResponse.status).toBe('missing_api_key');
    expect(braveResponse.provider).toBe('brave');
    expect(braveResponse.results).toEqual([]);
    expect(braveResponse.message).toContain('BRAVE_API_KEY');
    expect(braveResponse.message).toMatch(/Configura/i);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('routes to Exa and normalizes results to standardized WebSearchResult[]', async () => {
    const dir = await createTempDir();
    await fs.writeFile(path.join(dir, '.env.local'), 'EXA_API_KEY=exa-secret-123\n', 'utf8');

    const localStore = new LocalStore(dir);
    await localStore.updateSettings({ providers: { search: 'exa' } });

    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              title: 'Electron Security Guide',
              url: 'https://www.electronjs.org/docs/latest/tutorial/security',
              highlights: ['Enable contextIsolation and sandbox for all renderer processes.'],
              publishedDate: '2025-02-10T00:00:00.000Z'
            },
            {
              title: 'Exa API Reference',
              url: 'https://docs.exa.ai/reference/search',
              text: 'Neural and keyword search endpoint.'
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const response = await provider.search({ query: 'electron security', maxResults: 3 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.exa.ai/search');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('exa-secret-123');
    expect(JSON.parse(String(init.body))).toMatchObject({
      query: 'electron security',
      numResults: 3
    });

    expect(response).toEqual({
      ok: true,
      status: 'ok',
      provider: 'exa',
      query: 'electron security',
      results: [
        {
          title: 'Electron Security Guide',
          url: 'https://www.electronjs.org/docs/latest/tutorial/security',
          snippet: 'Enable contextIsolation and sandbox for all renderer processes.',
          publishedAt: '2025-02-10T00:00:00.000Z'
        },
        {
          title: 'Exa API Reference',
          url: 'https://docs.exa.ai/reference/search',
          snippet: 'Neural and keyword search endpoint.'
        }
      ]
    });
  });

  it('routes to Brave Search and normalizes results to standardized WebSearchResult[]', async () => {
    const dir = await createTempDir();
    await fs.writeFile(path.join(dir, '.env.local'), 'BRAVE_API_KEY=brave-secret-456\n', 'utf8');

    const localStore = new LocalStore(dir);
    await localStore.updateSettings({ providers: { search: 'brave' } });

    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          web: {
            results: [
              {
                title: 'Brave Search API',
                url: 'https://brave.com/search/api/',
                description: 'Independent search index for developers.',
                page_age: '2025-01-15T12:00:00'
              },
              {
                title: 'Vitest Documentation',
                url: 'https://vitest.dev/',
                description: 'Next generation testing framework.'
              }
            ]
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const response = await provider.search({ query: 'vitest framework', maxResults: 4 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedUrl = new URL(rawUrl);
    expect(parsedUrl.origin + parsedUrl.pathname).toBe('https://api.search.brave.com/res/v1/web/search');
    expect(parsedUrl.searchParams.get('q')).toBe('vitest framework');
    expect(parsedUrl.searchParams.get('count')).toBe('4');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>)['X-Subscription-Token']).toBe('brave-secret-456');

    expect(response).toEqual({
      ok: true,
      status: 'ok',
      provider: 'brave',
      query: 'vitest framework',
      results: [
        {
          title: 'Brave Search API',
          url: 'https://brave.com/search/api/',
          snippet: 'Independent search index for developers.',
          publishedAt: '2025-01-15T12:00:00'
        },
        {
          title: 'Vitest Documentation',
          url: 'https://vitest.dev/',
          snippet: 'Next generation testing framework.'
        }
      ]
    });
  });

  it('applies runtime provider switching (exa <-> brave <-> disabled) immediately on subsequent calls', async () => {
    const dir = await createTempDir();
    await fs.writeFile(
      path.join(dir, '.env.local'),
      'EXA_API_KEY=exa-key\nBRAVE_API_KEY=brave-key\n',
      'utf8'
    );

    const localStore = new LocalStore(dir);
    await localStore.updateSettings({ providers: { search: 'exa' } });

    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.startsWith('https://api.exa.ai/search')) {
        return new Response(
          JSON.stringify({ results: [{ title: 'From Exa', url: 'https://exa.ai', text: 'Exa snippet' }] }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ web: { results: [{ title: 'From Brave', url: 'https://brave.com', description: 'Brave snippet' }] } }),
        { status: 200 }
      );
    });

    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const r1 = await provider.search({ query: 'test' });
    expect(r1.provider).toBe('exa');
    expect(r1.results[0]?.title).toBe('From Exa');

    await localStore.updateSettings({ providers: { search: 'brave' } });
    const r2 = await provider.search({ query: 'test' });
    expect(r2.provider).toBe('brave');
    expect(r2.results[0]?.title).toBe('From Brave');

    await localStore.updateSettings({ providers: { search: 'disabled' } });
    const r3 = await provider.search({ query: 'test' });
    expect(r3.ok).toBe(false);
    expect(r3.status).toBe('disabled');
    expect(r3.results).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('degrades gracefully when upstream search API returns HTTP error or network failure', async () => {
    const dir = await createTempDir();
    await fs.writeFile(path.join(dir, '.env.local'), 'EXA_API_KEY=exa-key\n', 'utf8');

    const localStore = new LocalStore(dir);
    await localStore.updateSettings({ providers: { search: 'exa' } });

    const secretsManager = new SecretsManager(path.join(dir, '.env.local'));
    await secretsManager.reload();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockRejectedValueOnce(new Error('Network down'));

    const provider = new WebSearchProvider({
      localStore,
      secretsManager,
      fetchFn: fetchMock as unknown as typeof fetch
    });

    const httpErr = await provider.search({ query: 'test' });
    expect(httpErr.ok).toBe(false);
    expect(httpErr.status).toBe('error');
    expect(httpErr.results).toEqual([]);
    expect(httpErr.message).toContain('401');

    const netErr = await provider.search({ query: 'test' });
    expect(netErr.ok).toBe(false);
    expect(netErr.status).toBe('error');
    expect(netErr.results).toEqual([]);
    expect(netErr.message).toContain('Network down');
  });
});
