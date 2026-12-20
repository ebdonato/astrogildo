import type { AstrogildoApi } from '../../electron/preload';

declare global {
  interface Window {
    astrogildo: AstrogildoApi;
  }
}

export {};
