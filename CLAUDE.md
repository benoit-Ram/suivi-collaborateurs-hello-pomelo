# CLAUDE.md : Suivi Collaborateurs Hello Pomelo

## Projet

Application RH interne de Hello Pomelo, en production sur https://rh.pomelo-dev.fr (environ 120 utilisateurs).
Fonctions : objectifs, évaluations, congés, organigramme, missions et staffing (données Napta), feuilles de temps, rapport financier, page « Ma BU », annonces.
Design : charte Hello Pomelo 2026.

Le développement se fait **uniquement en ligne** (GitHub + sessions cloud Claude Code) : le poste de l'utilisateur n'a ni git ni node. Tout changement passe par une branche, une PR, puis un merge sur `master` qui déclenche le déploiement.

## Stack technique

- **Frontend** : React 19 + Vite 8, React Router 7, JSX, CSS vanilla avec variables (pas de framework CSS)
- **Backend** : NestJS 11 + TypeScript, API REST préfixée `/api`, port 4000
- **Base de données** : PostgreSQL (Managed DB DigitalOcean en prod, Postgres 17 en local via Docker), requêtée avec **Kysely** (`pg`). Supabase n'est plus utilisé.
- **Auth** : Google OAuth 2.0 (Sign-In with Google) côté front, JWT signé par le backend (`JWT_SECRET`), rôles `admin` / `super_admin` / `collab` via `auth.guard.ts`
- **Super admin** : `benoit@hello-pomelo.com` (permanent), peut gérer les rôles admin dans Paramètres
- **Impersonation admin** : `/collab?impersonate=<id>` (réservé aux admins)
- **Google Workspace** (optionnel) : mails et agenda via un service account (voir `GOOGLE_INTEGRATION.md`)
- **Tâches planifiées** : `@nestjs/schedule` (ex. cron hebdo des objectifs récurrents, matérialisation Napta nocturne)

## Structure du projet

```
backend/
  src/
    config/
      database.service.ts        # Pool pg + instance Kysely (this.database.db)
      database.types.ts          # Types des tables pour Kysely (à tenir à jour avec les migrations)
    modules/                     # Un dossier par domaine : controller + service + module
      absences, activity-log, assignments, auth, clients, collaborateurs,
      google-integration, health, missions, napta, objectif-requests, objectifs,
      projets, proprietaire-requests, referentiels, settings, staffing-requests, time-entries
    main.ts                      # Bootstrap NestJS, CORS (FRONTEND_URL), helmet, port 4000
  db/init/NN_*.sql               # Schéma + migrations SQL numérotées (ordre alphabétique)
  .env.example                   # Variables attendues

frontend/src/
  services/
    api.js                       # Fetch wrapper, auto-détecte dev/prod URL
    AuthContext.jsx              # Session Google / JWT
    DataContext.jsx              # Contexte global (collabs, absences, settings, toast)
  components/
    UI.jsx                       # Composants partagés (Avatar, Badge, StatCard, Modal, fmtDate, countWorkDays…)
    Sidebar.jsx                  # Navigation + recherche globale + dark mode toggle
    SynthesePDFModal.jsx, GuidePDF.jsx, StaffingTimeline.jsx, FiltersBar.jsx…
  pages/
    admin/                       # Dashboard, Collaborateurs, CollabProfile, Objectifs, Absences, Organigramme,
                                 # Missions, Projets, Rapport, StaffingRequests, Annonces, Settings
    collab/                      # CollabAccueil (portail collab), MyBu, components/ (onglets)
  styles/global.css              # Design system CSS (variables, dark mode, composants)
  version.js                     # GÉNÉRÉ par `npm run build` (non commité)

docs/                            # Guides utilisateurs + templates infra
ARCHITECTURE.md                  # Schéma de l'infra de prod
```

Les fichiers `*.legacy.jsx` sont d'anciennes versions conservées : ne pas les modifier.

## Commandes

```bash
npm run dev              # Lance frontend + backend en parallèle
npm run dev:frontend     # Vite dev server (port 3000, proxy /api → 4000)
npm run dev:backend      # NestJS avec ts-node (port 4000)
npm run build:frontend   # Build Vite production (génère d'abord src/version.js)
npm run build:backend    # Compile TS → dist/
docker compose up        # Stack locale complète : Postgres + backend + frontend (port 8080)
```

Installer les dépendances dans chaque sous-dossier : `cd backend && npm ci`, `cd frontend && npm ci`.

Toujours builder le frontend avec `npm run build` (pas `vite build` seul) : sinon `src/version.js` manque et le build échoue.

Il n'y a **ni tests ni lint** : la vérification minimale avant une PR est que les deux builds passent (c'est ce que fait le workflow `ci.yml`).

## Variables d'environnement (backend/.env)

Voir `backend/.env.example`. Principales :

```
DATABASE_URL=postgres://user:pass@host:5432/db
DB_SSL=false                      # true (défaut) en prod Managed DB
DB_POOL_MAX=10
JWT_SECRET=<secret long aléatoire>
GOOGLE_CLIENT_ID=<client id OAuth>
FRONTEND_URL=http://localhost:3000,https://rh.pomelo-dev.fr   # CORS, séparées par virgules
APP_URL=https://rh.pomelo-dev.fr
PORT=4000
```

En prod, les secrets sont injectés par **Infisical** au démarrage des containers. Une session cloud n'a accès ni à la base de prod ni aux secrets.

## Déploiement

- `.github/workflows/ci.yml` : sur chaque PR, `npm ci` + build backend et frontend.
- `.github/workflows/deploy.yml` : sur push sur `master` (donc au merge d'une PR), build des images Docker, scan Trivy, push sur le registry DigitalOcean, puis `pull` + `up -d` par SSH sur le droplet, et smoke test `/api/health`.
- Le frontend est servi par nginx (`frontend/nginx.conf`), qui proxifie `/api` vers le backend. L'entrée publique passe par un tunnel Cloudflare.

## Base de données et migrations

- Le schéma vit dans `backend/db/init/NN_nom.sql`. Pour une évolution de schéma : **ajouter un nouveau fichier numéroté** (idempotent : `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`…), et mettre à jour `backend/src/config/database.types.ts`.
- En local, Docker n'exécute ces scripts qu'à la **première** initialisation du volume (`docker compose down -v` pour repartir de zéro).
- **En prod, les migrations ne sont pas appliquées automatiquement** par le déploiement : elles doivent être exécutées à la main sur la Managed DB. Le signaler dans la description de chaque PR qui en ajoute une.
- `SUPABASE_MIGRATIONS.md` est l'historique de l'ancienne base Supabase : ne plus y ajouter de migration.

Tables principales : `collaborateurs`, `objectifs`, `absences`, `settings`, `business_units`, `clients`, `missions`, `assignments`, `staffing_requests`, `time_entries`, tables `napta_*`.

- La BU d'un collaborateur est `collaborateurs.bu_id` → `business_units(id)` (source unique). L'ancien champ texte `equipe` a été supprimé (migrations 14 et 15).
- Les `settings` utilisent un modèle clé-valeur JSONB (upsert sur `key`)
- La table `points_suivi` est un reste des anciens entretiens mensuels (fonction retirée) : seule la suppression d'un collaborateur y touche encore

## Conventions de code

### Backend

- Chaque module = `controller.ts` + `service.ts` + `module.ts`
- Les services injectent `DatabaseService` et requêtent avec Kysely : `this.database.db.selectFrom('table')…`, `insertInto`, `updateTable`… (helpers `sql`, `jsonArrayFrom` si besoin)
- Ressource introuvable → **404** (`NotFoundException` ou `HttpStatus.NOT_FOUND`), validation → **400** (`BadRequestException`), droits → **403**
- Les `update` renvoient l'objet mis à jour (`returningAll()` / `executeTakeFirst()`)
- Les DTOs sont typés `any` (pas de class-validator pour l'instant)
- Contrôle d'accès via le décorateur `@Roles(...)` et `auth.guard.ts`

### Frontend

- **État global** via `useData()` (DataContext) : ne PAS dupliquer l'état local, sauf dans le portail collab (`CollabAccueil`) qui a son propre chargement
- **Styles** : inline styles avec CSS variables (`var(--pink)`, `var(--navy)`, etc.), pas de CSS modules
- **Dark mode** : utiliser les variables sémantiques pour les couleurs contextuelles :
  - `var(--bg-danger)` / `var(--text-danger)` / `var(--border-danger)` : erreurs, refus
  - `var(--bg-warning)` / `var(--text-warning)` / `var(--border-warning)` : alertes, en attente
  - `var(--bg-success)` / `var(--text-success)` : approbations, validations
  - `var(--bg-info)` / `var(--text-info)` : informations, jours fériés
  - `var(--bg-accent)` / `var(--text-accent)` : sélections, highlights
  - `var(--white)`, `var(--offwhite)`, `var(--navy)`, `var(--muted)` : jamais de `'white'` ou `'#FFF'` en dur
- **Composants UI** : réutiliser ceux de `components/UI.jsx` (Avatar, Badge, StatCard, Modal, ProgressBar, EmptyState, PageHeader)
- **Fonctions utilitaires** existantes dans `UI.jsx` (ne pas recréer) :
  - `fmtDate(dateStr)` : date en JJ/MM/AAAA
  - `countWorkDays(debut, fin)` : jours ouvrés (exclut weekends + fériés français, Pâques incluse)
  - `currentMois()` : mois courant en YYYY-MM
  - `moisLabel(mois)` : « Janvier 2025 » depuis « 2025-01 »
- **Montants** dans les tableaux : `whiteSpace: 'nowrap'` + `fontVariantNumeric: 'tabular-nums'`
- **Boutons** : `.btn .btn-primary`, `.btn .btn-ghost`, `.btn .btn-danger`, `.btn .btn-navy`, `.btn-sm` pour petit
- **Export PDF** : `window.open()` + `document.write()` + `setTimeout(() => win.print(), 300)`, toujours avec un null guard pour les popups bloqués

### Gestion des erreurs

- Les appels API dans les composants sont toujours dans un `try/catch`
- `showToast('message')` (via DataContext) pour le feedback dans les pages admin
- `alert()` pour les erreurs critiques dans le portail collab (pas de toast)
- Jamais de `catch(e) {}` vide : au minimum `console.error`

### CSS et dark mode

- Le dark mode utilise `[data-theme="dark"]` sur `<html>`, toggle via Sidebar
- Les ombres s'adaptent via `--shadow-sm/md/lg`
- Les hover en dark mode utilisent `var(--hover-row)`, `var(--hover-surface)`, `var(--hover-ghost)`

## Sécurité : le dépôt est PUBLIC

- Ne jamais commiter de secret (`.env`, clés Google, JWT, tokens DigitalOcean / Infisical / Napta / Lucca, URL de base avec mot de passe). `backend/.env` est dans `.gitignore`.
- Dans la doc et les exemples, n'utiliser que des placeholders (`<…>`, `xxx`, `${VAR}`).

## Points d'attention

- Lors de la suppression d'un collaborateur manager, proposer la réassignation de ses managés ; les collaborateurs supprimés sont archivés (migration 17)
- Le staffing ne prend en compte que les projets facturables (catégories figées : Projet clients / AO / interne)
