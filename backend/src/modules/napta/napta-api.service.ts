import { Injectable, Logger, BadRequestException } from '@nestjs/common';

/**
 * Client HTTP pour l'API d'intégration Napta (IAPI).
 *
 * Remplace progressivement l'upload CSV manuel : au lieu que l'admin
 * exporte un "Suivi individuel du staffing" depuis Napta puis l'upload
 * dans RH Pomelo, ce service appelle directement l'IAPI tous les jours
 * pour hydrater `napta_staffing`.
 *
 * Config via variables d'environnement :
 *   NAPTA_API_BASE_URL : URL racine (ex. https://app.napta.io/iapi/v1)
 *   NAPTA_API_TOKEN    : token Bearer IAPI. Si absent → sync désactivé.
 *   NAPTA_API_TIMEOUT_MS : timeout par appel (défaut 15000)
 *   NAPTA_API_PAGE_SIZE  : taille de page (défaut 100)
 *
 * Les URLs et noms de champs exacts seront finalisés une fois la doc
 * IAPI récupérée. Le mail Napta du 2026-12-07 confirme :
 *   GET projects, GET users (champ position inclus), PUT time_entries.
 * Les endpoints "assignments" / "staffing" sont à confirmer.
 */
@Injectable()
export class NaptaApiService {
  private readonly logger = new Logger(NaptaApiService.name);

  // ─── Config ───
  private get baseUrl(): string | null {
    const u = process.env.NAPTA_API_BASE_URL;
    return u && u.trim() ? u.replace(/\/$/, '') : null;
  }
  private get token(): string | null {
    const t = process.env.NAPTA_API_TOKEN;
    return t && t.trim() ? t.trim() : null;
  }
  private get timeoutMs(): number {
    const n = parseInt(process.env.NAPTA_API_TIMEOUT_MS || '15000', 10);
    return Number.isFinite(n) && n > 0 ? n : 15000;
  }
  private get pageSize(): number {
    const n = parseInt(process.env.NAPTA_API_PAGE_SIZE || '100', 10);
    return Number.isFinite(n) && n > 0 && n <= 500 ? n : 100;
  }

  /** `true` si token + base URL présents. Sans ça, le sync ne tourne pas. */
  isConfigured(): boolean {
    return !!this.baseUrl && !!this.token;
  }

  // ─── Appel HTTP de bas niveau ───
  private async request<T = any>(
    path: string,
    init: RequestInit & { query?: Record<string, any> } = {},
  ): Promise<T> {
    if (!this.isConfigured()) {
      throw new BadRequestException('NAPTA_API_BASE_URL ou NAPTA_API_TOKEN manquant');
    }
    const { query, ...rest } = init;
    const url = new URL(`${this.baseUrl}${path.startsWith('/') ? path : '/' + path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url.toString(), {
        ...rest,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${this.token}`,
          ...(rest.headers || {}),
        },
      });
      if (!res.ok) {
        // 1 retry simple sur 5xx (hors 501)
        if (res.status >= 500 && res.status !== 501) {
          const body = await res.text().catch(() => '');
          this.logger.warn(`[retry] ${rest.method || 'GET'} ${url.pathname} → ${res.status} ${body.slice(0, 200)}`);
          const res2 = await fetch(url.toString(), {
            ...rest,
            signal: controller.signal,
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${this.token}`,
              ...(rest.headers || {}),
            },
          });
          if (!res2.ok) {
            const body2 = await res2.text().catch(() => '');
            throw new Error(`Napta IAPI ${rest.method || 'GET'} ${url.pathname} → ${res2.status} ${body2.slice(0, 500)}`);
          }
          return (await res2.json()) as T;
        }
        const body = await res.text().catch(() => '');
        throw new Error(`Napta IAPI ${rest.method || 'GET'} ${url.pathname} → ${res.status} ${body.slice(0, 500)}`);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Itérateur de pages. L'IAPI Napta renvoie typiquement `{ data: [...], meta: { page, per_page, total_pages } }`
   * ou `{ results: [...], has_more: bool, next_page: N }`. Le format exact sera
   * ajusté une fois la doc confirmée — pour l'instant on tente les deux.
   */
  private async *paginate<T>(path: string, query: Record<string, any> = {}): AsyncGenerator<T[], void, void> {
    let page = 1;
    const perPage = this.pageSize;
    while (true) {
      const res: any = await this.request<any>(path, {
        query: { ...query, page, per_page: perPage },
      });
      const items: T[] =
        Array.isArray(res) ? res :
        Array.isArray(res?.data) ? res.data :
        Array.isArray(res?.results) ? res.results :
        [];
      yield items;
      if (!items.length || items.length < perPage) return;
      const totalPages = res?.meta?.total_pages ?? res?.total_pages ?? null;
      if (totalPages && page >= totalPages) return;
      if (res?.has_more === false) return;
      page++;
      if (page > 1000) {
        this.logger.warn(`paginate ${path} : plus de 1000 pages, on arrête par sécurité`);
        return;
      }
    }
  }

  // ─── Endpoints publics ───
  // NOTE : les noms de champs exacts (notamment `office` vs `bureau`, `business_unit`
  //   vs `business_unit_name`, `util_rate` vs `allocation_rate`) sont à ajuster
  //   une fois la doc en main. Les mappings vers napta_staffing resteront côté
  //   NaptaService.syncFromApi pour centraliser la normalisation.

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
   * Liste les assignments (staffing) sur la fenêtre [start, end].
   * Dates au format YYYY-MM-DD.
   *
   * L'endpoint exact est à confirmer avec la doc IAPI : les candidats sont
   *   GET /assignments?start_date=...&end_date=...
   *   GET /staffing?from=...&to=...
   *   GET /allocations?period_start=...&period_end=...
   */
  async listAssignments(start: string, end: string): Promise<NaptaApiAssignment[]> {
    const out: NaptaApiAssignment[] = [];
    for await (const page of this.paginate<NaptaApiAssignment>('/assignments', { start_date: start, end_date: end })) {
      out.push(...page);
    }
    return out;
  }
}

// ─── Types ───
// Les champs sont une hypothèse de travail. À ajuster quand on aura un échantillon
// réel de réponse IAPI.

export interface NaptaApiUser {
  id: string | number;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  position?: string | null;
  office?: string | null;
  business_unit?: string | null;
}

export interface NaptaApiProject {
  id: string | number;
  name?: string | null;
  client_name?: string | null;
  status?: string | null;
  category?: string | null;
  business_unit?: string | null;
}

export interface NaptaApiAssignment {
  id: string | number;
  user_id: string | number;
  project_id: string | number;
  assignment_title?: string | null;
  staffing_start_date?: string | null; // YYYY-MM-DD
  staffing_end_date?: string | null;
  daily_fee?: number | null;
  staffing_type?: string | null;
  // Allocation hebdo : liste [{ period, period_start_date, util_rate }]
  // ou champs plats selon le format Napta.
  periods?: Array<{
    period: string;              // ex. "2026-W01"
    period_start_date: string;   // YYYY-MM-DD du lundi
    util_rate: number;           // 0..1 (ou %, à normaliser)
  }>;
}
