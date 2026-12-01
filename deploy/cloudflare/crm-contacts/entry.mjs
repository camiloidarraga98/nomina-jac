import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import {cleanCopy} from './copy.mjs';
import {includeContactProfile} from './client.mjs';
import {styles, contactView, originals} from 'jac-contact-assets';

const view = '/assets/jac-eventos-empresario-v3.js', stylesheet = '/assets/jac-ficha-empresario-v3.css';
const cache = new Map();
export default {
  ...application,
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname, original = originals[path];
    if (env.JAC_READY !== '1' || (!original && path !== view && path !== stylesheet)) return application.fetch(request, env, ctx);
    const headers = {'Content-Type':path === stylesheet ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8',
      'Cache-Control':'public, max-age=86400', 'X-Content-Type-Options':'nosniff'};
    if (request.method === 'HEAD') return new Response(null, {headers});
    if (request.method !== 'GET') return new Response(null, {status:405, headers:{Allow:'GET, HEAD'}});
    if (path === view || path === stylesheet) return new Response(path === view ? contactView : styles, {headers});
    try {
      if (!cache.has(path)) cache.set(path, (async () => {
        const assetURL = new URL(original, url.origin);
        const response = original.startsWith('/assets/jac-')
          ? await application.fetch(new Request(assetURL),env,ctx) : await env.ASSETS.fetch(assetURL.href);
        if (!response.ok || (response.headers.get('Cache-Control') || '').includes('no-store')) throw Error('Activo no disponible');
        const text = await response.text();
        return cleanCopy(original === '/assets/jac-empresarios-crm-v2.js' ? includeContactProfile(text) : text);
      })());
      return new Response(await cache.get(path), {headers});
    } catch {
      cache.delete(path);
      console.error('No se pudo preparar la vista de JAC', path);
      // Explicit URL query bypasses the import map so the last working module stays reachable.
      const fallback = JSON.stringify(original + '?original');
      return new Response('export * from '+fallback+';export {default} from '+fallback+';',
        {headers:{...headers,'Cache-Control':'no-store'}});
    }
  }
};
