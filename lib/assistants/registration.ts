import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { callbackUrl, fields, json, now, single, smallBody } from './access';
import { scopes, type Scope } from './catalog';

export const clientMethods = ['none', 'client_secret_basic', 'client_secret_post'] as const;
type ClientMethod = typeof clientMethods[number];
type Registration = {
  name: string;
  redirects: string[];
  method: ClientMethod;
  refresh: boolean;
  permissions?: Scope[];
  nonce: string;
};
export const registrationPrefix = 'jac_mcp1_';
export const manualClientId = (id: string) => /^jac_[A-Za-z0-9_-]{43}$/.test(id);
export const oauthCors = {'Access-Control-Allow-Origin':'*'};
export const oauthError = (type: string, status = 400) => json({error:type}, status, oauthCors);

export function signingReady(key?: string): key is string { return !!key && key.length >= 32; }

export function mac(key: string, purpose: string, value: string) {
  return createHmac('sha256', key).update('jac/external-mcp/v1/' + purpose + '\0' + value).digest('base64url');
}
export function sameSecret(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function clientSecret(key: string, id: string) { return 'jac_secret_' + mac(key, 'client-secret', id); }

// A registered client describes its callbacks. Only an administrator's later
// consent creates a grant in D1. Anonymous registrations allocate no DB rows.
export function readRegistration(id: string, key?: string): Registration | null {
  if (!signingReady(key) || !id.startsWith(registrationPrefix) || id.length > 3600) return null;
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(id.slice(registrationPrefix.length));
  if (!match || !sameSecret(mac(key, 'registration', match[1]), match[2])) return null;
  return JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8')) as Registration;
}

export function acceptsRedirect(registration: Registration, requested: string) {
  if (registration.redirects.includes(requested)) return true;
  if (registration.method !== 'none') return false;
  // RFC 8252 allows native public clients bound to a loopback IP literal to
  // choose an available port. Scheme, address, path and query must still match.
  let target: URL;
  try { target = new URL(callbackUrl(requested)); } catch { return false; }
  if (target.protocol !== 'http:' || !['127.0.0.1','[::1]'].includes(target.hostname)) return false;
  target.port = '';
  return registration.redirects.some(raw => {
    const uri = new URL(raw);
    uri.port = '';
    return uri.href === target.href;
  });
}

export async function register(request: Request, key?: string) {
  if (!signingReady(key)) return oauthError('temporarily_unavailable', 503);
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return oauthError('invalid_client_metadata', 415);
  const raw = await smallBody(request, 8192);
  let input: Record<string, unknown>;
  try { input = JSON.parse(raw); } catch { return oauthError('invalid_client_metadata'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return oauthError('invalid_client_metadata');
  const redirects = input.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 8) return oauthError('invalid_redirect_uri');
  try {
    for (const uri of redirects) {
      if (typeof uri !== 'string') return oauthError('invalid_redirect_uri');
      callbackUrl(uri);
    }
  } catch { return oauthError('invalid_redirect_uri'); }
  const name = input.client_name ?? new URL(redirects[0]).hostname;
  const method = input.token_endpoint_auth_method ?? 'client_secret_basic';
  const grants = input.grant_types ?? ['authorization_code'];
  const responses = input.response_types ?? ['code'];
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name) ||
      !clientMethods.includes(method as ClientMethod) ||
      !Array.isArray(grants) || !grants.includes('authorization_code') || grants.some(x => !['authorization_code','refresh_token'].includes(x)) ||
      !Array.isArray(responses) || responses.length !== 1 || responses[0] !== 'code') return oauthError('invalid_client_metadata');
  if (input.scope !== undefined && typeof input.scope !== 'string') return oauthError('invalid_client_metadata');
  const requested = fields(String(input.scope ?? ''));
  if (requested.some(s => s !== 'offline_access' && !scopes.includes(s as Scope))) return oauthError('invalid_client_metadata');
  const dataScopes = scopes.filter(s => requested.includes(s));
  const record: Registration = {
    name:name.trim(), redirects:[...new Set<string>(redirects)], method:method as ClientMethod,
    refresh:grants.includes('refresh_token'), nonce:randomBytes(16).toString('base64url'),
    ...(dataScopes.length && dataScopes.length < scopes.length ? {permissions:dataScopes} : {}),
  };
  const payload = Buffer.from(JSON.stringify(record)).toString('base64url');
  const id = registrationPrefix + payload + '.' + mac(key, 'registration', payload);
  if (id.length > 3600) return oauthError('invalid_client_metadata');
  return json({client_id:id, client_id_issued_at:now(), client_name:record.name, redirect_uris:record.redirects,
    grant_types:grants, response_types:['code'], token_endpoint_auth_method:method,
    ...(input.scope ? {scope:requested.filter(s=>s!=='offline_access' || record.refresh).join(' ')} : {}),
    ...(method === 'none' ? {} : {client_secret:clientSecret(key, id), client_secret_expires_at:0})}, 201, oauthCors);
}

export type PresentedClient = {id:string; registration:Registration | null};

export function tokenClient(request: Request, form: URLSearchParams, key?: string): PresentedClient | null {
  const header = request.headers.get('Authorization');
  let id = single(form, 'client_id'), secret = single(form, 'client_secret');
  let method: ClientMethod = form.has('client_secret') ? 'client_secret_post' : 'none';
  if (header !== null) {
    const basic = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(header);
    if (!basic || header.length > 6500 || form.has('client_secret')) return null;
    try {
      const value = Buffer.from(basic[1], 'base64').toString('utf8');
      const colon = value.indexOf(':');
      if (colon < 1) return null;
      const decoded = (part: string) => decodeURIComponent(part.replace(/\+/g, ' '));
      const basicId = decoded(value.slice(0, colon));
      if (id && id !== basicId) return null;
      id = basicId;
      secret = decoded(value.slice(colon + 1));
      method = 'client_secret_basic';
    } catch { return null; }
  }
  if (manualClientId(id)) return method === 'none' ? {id, registration:null} : null;
  const registration = readRegistration(id, key);
  if (!registration || registration.method !== method) return null;
  if (method !== 'none' && (!key || !sameSecret(clientSecret(key,id), secret))) return null;
  return {id, registration};
}
