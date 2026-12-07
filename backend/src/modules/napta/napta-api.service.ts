import { Injectable, Logger, BadRequestException } from '@nestjs/common';

/**
 * Client HTTP pour l'API d'intégration Napta (IAPI).
 *
 * Base URL : https://api.napta.io/integration/v1
 * Doc : https://api.napta.io/integration/v1/documentation/open
 *
 * Auth : OAuth2 client credentials.
 *   POST https://login.napta.io/oauth/token
 *   grant_type=client_credentials, client_id, client_secret, audience=integration
 *   → access_token (valide 2h, à réutiliser, limite 200 tokens/jour).
 *
 * Config via ENV :
 *   NAPTA_API_BASE_URL     (défaut https://api.napta.io/integration/v1)
 *   NAPTA_OAUTH_URL        (défaut https://login.napta.io/oauth/token)
 *   NAPTA_CLIENT_ID        (obligatoire pour que le sync tourne)
 *   NAPTA_CLIENT_SECRET    (idem)
 *   NAPTA_API_TIMEOUT_MS   (défaut 15000)
 *   NAPTA_API_PAGE_SIZE    (défaut 500, max 500)
 *
 * Pagination : cursor-based.
 *   GET /resource?pagination[limit]=500 → { data: [...], pagination: { next_cursor, has_more_available, total_count } }
 *   Call suivant : ?pagination[limit]=500&pagination[cursor]=<next_cursor>
 *
 * Rate limits : 100 req/10s, 50 000/jour, 750 000/mois. 429 géré avec backoff.
 */
@Injectable()
export class NaptaApiService {
  private readonly logger = new Logger(NaptaApiService.name);
  private cachedToken: { access_token: string; expires_at: number } | null = null;

  // ─── Config ───
  private get baseUrl(): string {
    const u = process.env.NAPTA_API_BASE_URL || 'https://api.napta.io/integration/v1';
    return u.replace(/\/$/, '');
  }
  private get oauthUrl(): string {
    return process.env.NAPTA_OAUTH_URL || 'https://login.napta.io/oauth/token';
  }
  private get clientId(): string | null {
    const v = process.env.NAPTA_CLIENT_ID;
    return v && v.trim() ? v.trim() : null;
  }
  private get clientSecret(): string | null {
    const v = process.env.NAPTA_CLIENT_SECRET;
    return v && v.trim() ? v.trim() : null;
  }
  private get timeoutMs(): number {
    const n = parseInt(process.env.NAPTA_API_TIMEOUT_MS || '15000', 10);
    return Number.isFinite(n) && n > 0 ? n : 15000;
  }
  private get pageSize(): number {
    const n = parseInt(process.env.NAPTA_API_PAGE_SIZE || '500', 10);
    return Number.isFinite(n) && n > 0 && n <= 500 ? n : 500;
  }

  /** `true` si client_id + client_secret présents. Sans ça, le sync ne tourne pas. */
  isConfigured(): boolean {
    return !!this.clientId && !!this.clientSecret;
  }

  // ─── OAuth2 : récupère un token, le met en cache 90% de sa durée de vie ───
  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && this.cachedToken.expires_at > now + 60_000) {
      return this.cachedToken.access_token;
    }
    if (!this.isConfigured()) {
      throw new BadRequestException('NAPTA_CLIENT_ID / NAPTA_CLIENT_SECRET manquants');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.oauthUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          grant_type: 'client_credentials',
          client_id: this.clientId,
          client_secret: this.clientSecret,
          audience: 'integration',
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Napta OAuth ${res.status} : ${body.slice(0, 300)}`);
      }
      const json: any = await res.json();
      const ttl = Number(json.expires_in || 7200) * 1000;
      const token = String(json.access_token || '');
      if (!token) throw new Error('Napta OAuth : access_token manquant');
      this.cachedToken = { access_token: token, expires_at: now + Math.floor(ttl * 0.9) };
      this.logger.log(`[oauth] Napta token obtenu (ttl ${Math.round(ttl / 60000)}min)`);
      return token;
    } finally {
      clearTimeout(timer);
    }
  }

  // ─── Appel HTTP de bas niveau avec backoff 429 ───
  private async request<T = any>(path: string, query?: Record<string, any>): Promise<T> {
    const url = new URL(`${this.baseUrl}${path.startsWith('/') ? path : '/' + path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      }
    }
    const token = await this.getAccessToken();
    for (let attempt = 0; attempt < 4; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (res.ok) return (await res.json()) as T;
        // 429 : attendre le Retry-After (secondes) ou backoff exponentiel
        if (res.status === 429) {
          const ra = parseInt(res.headers.get('retry-after') || '', 10);
          const waitMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(2000 * (attempt + 1), 10000);
          this.logger.warn(`[rate-limit] 429 sur ${url.pathname}, attend ${waitMs}ms (tentative ${attempt + 1}/4)`);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        // 5xx : backoff court puis retry (max 2 fois)
        if (res.status >= 500 && attempt < 2) {
          const waitMs = 500 * (attempt + 1);
          this.logger.warn(`[retry] ${res.status} sur ${url.pathname}, attend ${waitMs}ms`);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        const body = await res.text().catch(() => '');
        throw new Error(`Napta IAPI GET ${url.pathname} → ${res.status} ${body.slice(0, 500)}`);
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`Napta IAPI GET ${url.pathname} : trop de tentatives`);
  }

  // ─── Pagination cursor Napta ───
  // Format : { data: [...], pagination: { next_cursor, has_more_available, total_count } }
  private async *paginate<T>(path: string, query: Record<string, any> = {}): AsyncGenerator<T[], void, void> {
    const limit = this.pageSize;
    let cursor: string | null = null;
    let pages = 0;
    while (true) {
      const q: Record<string, any> = { ...query, 'pagination[limit]': limit };
      if (cursor) q['pagination[cursor]'] = cursor;
      const res: any = await this.request<any>(path, q);
      const items: T[] = Array.isArray(res?.data) ? res.data : [];
      yield items;
      cursor = res?.pagination?.next_cursor ?? null;
      const hasMore = res?.pagination?.has_more_available === true;
      if (!hasMore || !cursor || !items.length) return;
      pages++;
      if (pages > 1000) {
        this.logger.warn(`paginate ${path} : plus de 1000 pages, on arrête par sécurité`);
        return;
      }
    }
  }

  // ─── Endpoints publics ───

  async listAllUsers(): Promise<NaptaApiUser[]> {
    const out: NaptaApiUser[] = [];
    for await (const page of this.paginate<NaptaApiUser>('/users')) out.push(...page);
    return out;
  }

  async listAllProjects(): Promise<NaptaApiProject[]> {
    const out: NaptaApiProject[] = [];
    for await (const page of this.paginate<NaptaApiProject>('/projects')) out.push(...page);
    return out;
  }

  /**
   * Liste les assignments sur une fenêtre.
   * Napta filtre par date sur les periods : `date[ge]` / `date[le]` (format YYYY-MM-DD).
   */
  async listAssignments(start: string, end: string): Promise<NaptaApiAssignment[]> {
    const out: NaptaApiAssignment[] = [];
    for await (const page of this.paginate<NaptaApiAssignment>('/assignments', {
      'date[ge]': start,
      'date[le]': end,
    })) {
      out.push(...page);
    }
    return out;
  }
}

// ─── Types ───
// Format IAPI : { id: { napta_id, external_id }, <flat fields>, <inline relations> }.
// Les reference fields (position, business_unit, location, client) sont renvoyés
// en texte (name) par défaut — on ne passe pas `field[as]=identifier` pour l'instant.

export interface NaptaId {
  napta_id: number;
  external_id?: string | null;
}

export interface NaptaApiUser {
  id: NaptaId;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  position?: string | null;            // name
  business_unit?: string | null;       // name
  location?: string | null;            // name
  group?: string | null;
  active?: boolean;
  direct_managers?: Array<{ napta_id: number; external_id?: string | null; email?: string | null }>;
}

export interface NaptaApiProject {
  id: NaptaId;
  name?: string | null;
  client?: string | null;              // name
  category?: string | null;
  status?: string | null;
  kanban_column?: string | null;
  business_units?: string[] | null;    // au pluriel côté projects d'après le guide
}

export interface NaptaApiAssignment {
  id: NaptaId;
  user?: NaptaId & { email?: string | null };
  project?: NaptaId & { name?: string | null };
  assignment_title?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  daily_fee?: number | null;
  staffing_type?: string | null;
  periods?: Array<{
    period?: string;                   // ex. "2026-W01" si présent
    start_date?: string;               // YYYY-MM-DD (lundi)
    end_date?: string;                 // YYYY-MM-DD (dimanche)
    workload?: number;                 // 0..1 ou 0..100, à normaliser côté sync
    util_rate?: number;                // alias possible selon version
    status?: string;                   // forecast / confirmed / etc.
  }>;
}
