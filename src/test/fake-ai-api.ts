// A tiny in-process mock of the AI REST routes (SPEC-AI §2.2, §4.1, §5,
// §6.3) behind a real ApiClient: tests assert on the requests it saw.

import { createClient, type ApiClient } from '../lib/api.ts';

export interface SeenRequest {
  method: string;
  path: string;
  body: any;
  token: string | null;
}

type Handler = (req: SeenRequest) => { status: number; body?: unknown } | Promise<{ status: number; body?: unknown }>;

export class FakeAIApi {
  seen: SeenRequest[] = [];
  routes = new Map<string, Handler>();
  readonly client: ApiClient;

  constructor(readonly serverUrl = 'https://lumi.example') {
    this.client = createClient(serverUrl, () => 'sess-tok', { fetch: this.fetch as typeof fetch });
  }

  on(route: string, h: Handler | { status: number; body?: unknown }): this {
    this.routes.set(route, typeof h === 'function' ? h : () => h);
    return this;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const req: SeenRequest = {
      method,
      path: url.pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      token: headers['X-Lumi-Token'] ?? null,
    };
    this.seen.push(req);
    const h = this.routes.get(`${method} ${url.pathname}`);
    if (!h) return respond(404, { error: 'not_found' });
    const r = await h(req);
    return respond(r.status, r.body);
  };

  calls(route: string): SeenRequest[] {
    return this.seen.filter((r) => `${r.method} ${r.path}` === route);
  }
}

function respond(status: number, body: unknown): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
