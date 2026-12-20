import fs from 'node:fs/promises';
import path from 'node:path';
import type { Protocol } from 'electron';

export const ASSET_PROTOCOL_SCHEME = 'app-asset';
export const ASSET_PROTOCOL_HOST = 'data';

export class AssetPathError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'AssetPathError';
    this.statusCode = statusCode;
  }
}

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

/**
 * Converts a relative path inside `data/` to an `app-asset://` URL.
 */
export function toAssetUrl(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `${ASSET_PROTOCOL_SCHEME}://${ASSET_PROTOCOL_HOST}/${normalized}`;
}

function isInsideRoot(rootDir: string, targetPath: string): boolean {
  const relative = path.relative(rootDir, targetPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Resolves an `app-asset://` URL strictly within `dataDir`, rejecting any
 * path traversal, drive-letter injection, null bytes, or symlink escape.
 */
export async function resolveAssetFilePath(dataDir: string, requestUrl: string): Promise<string> {
  if (!requestUrl || requestUrl.includes('\0')) {
    throw new AssetPathError('Invalid asset URL');
  }

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    throw new AssetPathError('Malformed asset URL');
  }

  if (parsed.protocol !== `${ASSET_PROTOCOL_SCHEME}:`) {
    throw new AssetPathError(`Disallowed protocol: ${parsed.protocol}`);
  }

  if (parsed.hostname && parsed.hostname !== ASSET_PROTOCOL_HOST) {
    throw new AssetPathError(`Disallowed asset host: ${parsed.hostname}`);
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    throw new AssetPathError('Malformed percent-encoding in asset URL');
  }

  if (
    decodedPath.includes('\0') ||
    decodedPath.includes('\\') ||
    /^[a-zA-Z]:/.test(decodedPath.replace(/^\/+/, ''))
  ) {
    throw new AssetPathError('Disallowed path characters in asset URL');
  }

  const rawSegments = decodedPath.split('/').filter((segment) => segment.length > 0);
  if (rawSegments.length === 0) {
    throw new AssetPathError('Empty asset path');
  }

  for (const segment of rawSegments) {
    if (segment === '.' || segment === '..' || /^[a-zA-Z]:/.test(segment)) {
      throw new AssetPathError(`Path traversal blocked: ${decodedPath}`);
    }
  }

  const resolvedRoot = path.resolve(dataDir);
  const resolvedTarget = path.resolve(resolvedRoot, ...rawSegments);

  if (!isInsideRoot(resolvedRoot, resolvedTarget)) {
    throw new AssetPathError(`Path traversal blocked: ${decodedPath}`);
  }

  const realRoot = await fs.realpath(resolvedRoot).catch(() => resolvedRoot);
  try {
    const realTarget = await fs.realpath(resolvedTarget);
    if (!isInsideRoot(realRoot, realTarget)) {
      throw new AssetPathError(`Symlink escape blocked: ${decodedPath}`);
    }
  } catch (error) {
    if (error instanceof AssetPathError) {
      throw error;
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new AssetPathError(`Asset not found: ${decodedPath}`, 404);
    }
    throw error;
  }

  return resolvedTarget;
}

/**
 * Must be called before `app.whenReady()` so Chromium treats `app-asset://`
 * as a standard, secure scheme compatible with `img-src` and `fetch`.
 */
export function registerPrivilegedAssetScheme(
  protocol: Pick<Protocol, 'registerSchemesAsPrivileged'>
): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true
      }
    }
  ]);
}

/**
 * Registers the `app-asset://` protocol handler in Electron Main, serving files
 * exclusively from inside the resolved `data/` directory.
 */
export function registerAssetProtocolHandler(
  protocol: Pick<Protocol, 'handle'>,
  dataDir: string
): void {
  protocol.handle(ASSET_PROTOCOL_SCHEME, async (request) => {
    try {
      const filePath = await resolveAssetFilePath(dataDir, request.url);
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'X-Content-Type-Options': 'nosniff'
        }
      });
    } catch (error) {
      if (error instanceof AssetPathError) {
        return new Response(error.message, { status: error.statusCode });
      }
      return new Response('Internal asset error', { status: 500 });
    }
  });
}
