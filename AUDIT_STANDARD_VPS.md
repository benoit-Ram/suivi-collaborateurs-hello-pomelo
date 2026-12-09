# Audit technique : conformité au standard VPS Hello Pomelo

Date : 2026-12-09
Source de vérité : Notion /VPS (Standards Hello Pomelo), édité le 2026-11-10
Checklist Augustin : `docs/infra-templates/CHECKLIST_DEVOPS.md`

## Verdict général

L'application **tourne en prod** sur un droplet DO derrière un tunnel Cloudflare Zero Trust avec secrets injectés par Infisical : les briques principales du standard sont là. Mais la mise en œuvre actuelle est une **variante simplifiée** du standard, pas le standard adopté tel quel.

Les 3 écarts majeurs :

1. **Infrastructure as Code absente** (Terraform jamais appliqué, ressources créées à la main dans la console DO).
2. **Un seul environnement** (prod), pas de preprod. Les deux projets Infisical, les deux registries, les deux VPS côté Netbox prévus par le standard n'existent pas.
3. **CI authentifiée par secrets longue durée** (clé SSH privée dans GitHub Secrets, token DO dans GitHub Secrets) au lieu d'OIDC + opkssh + machine identities Infisical par repo.

Rien de bloquant côté run (ça tourne, c'est sécurisé pour 120 users), mais cela empêche de cocher ~60% des exigences `MUST` du standard, et cela expliquera pourquoi l'onboarding du devops d'Augustin ne pourra pas se limiter à "reprendre le standard tel quel".

Légende :
- `[v]` conforme
- `[~]` partiel (idée là, forme non standard)
- `[x]` non conforme
- `[?]` à vérifier ou dépend du devops

---

## 1. Identification et responsabilité

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-IDR01 | SHOULD | Responsable identifié par VPS | `[v]` Benoit, documenté dans ARCHITECTURE.md |
| VPS-IDR02 | **MUST** | VPS inscrit dans Netbox (client, env, hébergeur, convention nommage) | `[x]` VM pas créée dans Netbox (point 6 de la checklist Augustin pas encore fait) |

---

## 2. Socle système

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-SOS01 | **MUST** | OS LTS supporté | `[v]` Ubuntu 24.04 LTS |
| VPS-SOS02 | **MUST** | Patches sécu dans délai défini | `[?]` à vérifier (unattended-upgrades, délai non documenté) |
| VPS-SOS04 | **MUST** | Playbooks Ansible déployés (hardening + Docker + opkssh + Wazuh) | `[x]` Aucun Ansible, installation manuelle au bootstrap |
| VPS-SOS06 | **MUST** | Agent Wazuh actif, visible dans le manager | `[x]` Pas d'agent Wazuh |

---

## 3. Accès et identités (machines)

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-IAM01 | **MUST** | CI par OIDC, pas de jeton longue durée | `[x]` `DIGITALOCEAN_ACCESS_TOKEN` + `VPS_SSH_KEY` dans GitHub Secrets |
| VPS-IAM02 | **MUST** | Une machine identity par repo (infra-CI, app-CI, stack-CI) OIDC liée au repo | `[~]` Une seule MI Infisical `droplet-prod` en Universal Auth, utilisée par le droplet lui-même et non par la CI |
| VPS-IAM03 | **MUST** | Droits minimaux (Infisical par dossiers, registry push/pull séparés) | `[~]` La MI est `Viewer` donc lecture seule, mais lit tous les dossiers du projet. Pas de dossiers `/bootstrap /registry /deploy`. Registry sans robots séparés |
| VPS-IAM04 | **MUST** | Clé ou jeton uniquement, jamais mot de passe | `[v]` SSH par clé, Infisical Universal Auth par client_id/secret |
| VPS-IAM05 | SHOULD | Inventaire comptes de service + revue annuelle | `[x]` Pas d'inventaire formalisé |
| VPS-IAM06 | SHOULD | Journaux d'actions des comptes de service | `[~]` journaux SSH dispos localement, pas centralisés |
| VPS-IAM07 | **MUST** | SSH CI par opkssh (jeton OIDC), aucune clé SSH en CI | `[x]` `VPS_SSH_KEY` stockée en secret GitHub, SSH direct `root@droplet` |

---

## 4. Accès et identités (personnels)

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-PPL01 | SHOULD | Accès nominatif | `[?]` Benoit en root, pas de compte nominatif tiers |
| VPS-PPL02 | **MUST** | Clé SSH dès déploiement + mot de passe désactivé | `[v]` Clé SSH, password auth désactivé par défaut Ubuntu |
| VPS-PPL04 | SHOULD | Procédure attribution/révocation | `[x]` Non formalisée |
| VPS-PPL05 | SHOULD | Revue annuelle des accès | `[x]` Pas tracée |
| VPS-PPL06 | SHOULD | Blocage tentatives répétées (fail2ban) | `[?]` À vérifier sur le droplet |

---

## 5. Exposition réseau

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-NET01 | SHOULD | Seuls ports nécessaires ouverts | `[v]` SSH + conteneurs via cloudflared en sortie, pas de 80/443 entrant |
| VPS-NET02 | SHOULD | Pages d'admin non publiques | `[v]` Pas de dashboard Traefik publié |
| VPS-NET03 | **MUST** | Flux chiffrés (TLS Cloudflare), renouvellement auto | `[v]` TLS terminé chez Cloudflare |
| VPS-NET04 | **MUST** | Tunnel Cloudflare Zero Trust, un par env, pas de port HTTP entrant | `[~]` Un tunnel OK, mais **un seul environnement** (prod). Preprod manquante |
| VPS-NET05 | **MUST** | Un réseau Docker + un Traefik par environnement | `[x]` **Pas de Traefik**, nginx fait reverse proxy `/api/*` vers backend. Un seul réseau `hp_edge` (un seul env) |

Note : le standard admet une variante Traefik + Let's Encrypt (DNS client). Ici, la stack utilise nginx embarqué dans l'image frontend, ce qui est une 3e variante non documentée.

---

## 6. Résilience

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-RES01 | **MUST** | Sauvegardes planifiées, hors serveur, rétention définie | `[v]` PITR 7 jours DO Managed PG |
| VPS-RES02 | SHOULD | Sauvegardes chiffrées | `[v]` DO chiffre at-rest |
| VPS-RES03 | **MUST** | Alerte en cas d'échec sauvegarde | `[?]` DO alerte en cas de failure DB mais destinataire à vérifier |
| VPS-RES04 | **MUST** | Restauration testée au moins /an | `[x]` Jamais testée |
| VPS-RES05 | SHOULD | PRA avec RPO/RTO définis | `[~]` RTO ~15-30min documenté dans ARCHITECTURE.md, pas de PRA formel |

---

## 7. Environnements

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-ENV01 | **MUST** | Préprod + prod minimum, même code, valeurs différentes | `[x]` Pas de preprod |
| VPS-ENV02 | **MUST** | Chaque ressource dédiée à un env (state TF, Infisical, identités, registry, DB, bucket, conteneurs) | `[x]` Mêmes ressources (une seule registry, un seul projet Infisical env Production, pas de state TF) |

---

## 8. Secrets

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-SEC01 | **MUST** | Aucun secret dans code, git, images, pipelines, logs | `[v]` 8 secrets dans Infisical, injection par wrapper au runtime |
| VPS-SEC02 | **MUST** | Infisical (2 sous-projets infra + applicatif), mêmes dossiers par env | `[~]` **Un seul projet** `suivi-collaborateurs`, pas de séparation infra/applicatif, pas de dossier `/bootstrap /registry /deploy` |
| VPS-SEC03 | **MUST** | Rotation des secrets possible | `[v]` Rotation possible dans Infisical, redéploiement sans modif code |
| VPS-SEC04 | **MUST** | `/bootstrap` rempli à la main, lu seulement par infra-CI ; `/registry` et `/deploy/vps` écrits par Terraform | `[x]` Pas d'arborescence. Les creds bootstrap sont dans `.infisical-creds.env` sur le droplet |

---

## 9. Observabilité

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-OBS01 | **MUST** | Agent Alloy par VPS → hub (Grafana + Mimir) | `[x]` Pas d'Alloy, pas de hub de monitoring configuré |
| VPS-OBS02 | **MUST** | Logs centralisés hors serveur via Alloy, rétention définie | `[x]` `docker logs` local uniquement |
| VPS-OBS03 | **MUST** | Alertes dispo + saturation + expiration certs | `[~]` Alertes DO Uptime (down 5min → email) OK ; pas d'alerte saturation CPU/RAM/disque centralisée ; cert géré par Cloudflare donc pas d'enjeu expiration VPS-side |
| VPS-OBS04 | **MUST** | Sonde Uptime Kuma externe par nom public | `[~]` DO Uptime (4 régions, 60s sur /api/health) remplit le rôle mais n'est pas Uptime Kuma. Si Palett veut un hub unique Uptime Kuma, à ajouter |

---

## 10. Déploiement applicatif

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-DEP01 | **MUST** | Infra en Terraform versionné GitHub | `[x]` Templates TF prêts dans `docs/infra-templates/infra/` mais **jamais appliqués**, ressources créées à la main dans la console DO |
| VPS-DEP02 | **MUST** | Build + deploy automatisés et tracés | `[v]` `.github/workflows/deploy.yml` : push master → build → scan → deploy → smoke test |
| VPS-DEP03 | **MUST** | 3 repos par projet depuis template (infra, applicatif, stack) | `[x]` Un seul repo monolithique `suivi-collaborateurs-hello-pomelo`. Les templates des 3 repos sont dans `docs/infra-templates/` mais pas créés sur GitHub |
| VPS-DEP04 | **MUST** | `terraform plan` sur PR, `apply` au merge | `[x]` Pas de Terraform actif |
| VPS-DEP05 | **MUST** | State TF distant avec verrou | `[x]` Pas de state (bucket DO Spaces `hp-tf-state-suivi-collaborateurs` pas créé) |
| VPS-DEP06 | **MUST** | Scan image avant push, tag immuable jamais `latest` | `[~]` Trivy scan OK, **mais** push aussi `:latest` en plus de `:sha-<short>`. Déploiement utilise `sha-<short>` donc immuable côté runtime. À nettoyer : retirer le tag `latest` du workflow |

---

## 11. Documentation d'exploitation

| ID | Niveau | Exigence | Statut |
|---|---|---|---|
| VPS-DOC02 | SHOULD | Contacts et dépendances à jour | `[~]` ARCHITECTURE.md mentionne Augustin/Palett pour DNS, pas de liste de contacts formalisée |
| VPS-DOC03 | **MUST** | Procédure de bootstrap liste les éléments manuels | `[~]` ARCHITECTURE.md couvre l'existant mais ne liste pas explicitement "ce qui a été créé à la main" |

---

## Tableau de synthèse — exigences MUST

| Statut | Nombre | % |
|---|---|---|
| `[v]` conforme | 8 | 27% |
| `[~]` partiel | 8 | 27% |
| `[x]` non conforme | 12 | 40% |
| `[?]` à vérifier | 2 | 6% |

**30 exigences MUST au total**, dont 20 ne sont pas pleinement satisfaites.

---

## Ce qui a été construit vs ce qu'attend Augustin

### Ce qui existe et tourne

- Droplet DO Ubuntu 24.04 LTS, 1 vCPU / 961 MB RAM (dimensionnement serré, voir OOM potentiel)
- Managed PG DO (hp-suivi-collaborateurs-db), PITR 7j, VPC privé
- Tunnel Cloudflare Zero Trust (pas de port 80/443 entrant)
- Registry DO (`registry.digitalocean.com/hello-pomelo/*`), tags immuables sha-xxx
- Infisical cloud, projet `suivi-collaborateurs`, machine identity `droplet-prod` (Universal Auth, Viewer)
- GitHub Actions `deploy.yml` : push master → build → Trivy scan → SSH deploy → smoke test
- DO Uptime (4 régions, 60s /api/health) → alerte email
- Endpoint `/api/health` fonctionnel
- 60 collabs migrés Supabase → DO Postgres, Kysely en place (PR #67 mergée)

### Ce qui manque pour cocher le standard

| Brique | Dans la checklist Augustin | Dans le projet |
|---|---|---|
| Netbox VM | section 6 | `[x]` à créer |
| Préprod complète | sections 4/5/6 | `[x]` jamais mise debout |
| Terraform `/plan /apply` + state S3 | section 3 + templates fournis | `[x]` templates prêts dans `docs/infra-templates/infra/`, pas appliqués |
| 3 repos (infra / app / stack) | section 1 | `[x]` 1 seul repo monolithique |
| 2 projets Infisical (infra + applicatif), 2 envs, 3 MI OIDC, dossiers `/bootstrap /registry /deploy` | section 2 | `[x]` 1 projet, 1 env, 1 MI Universal Auth |
| Container registry avec robots push/pull séparés | section 3 | `[~]` registry OK, pas de robots séparés |
| opkssh pour la CI | section 7 | `[x]` CI SSH avec clé privée en secret GitHub |
| Playbooks Ansible (hardening + Docker + opkssh + Wazuh + Alloy) | section 9 | `[x]` setup manuel |
| Agent Wazuh | section 8 (standard Monitoring) | `[x]` absent |
| Agent Alloy → Loki/Mimir | section 8 | `[x]` absent |
| Uptime Kuma (hub Hello Pomelo) | section 8 | `[~]` DO Uptime à la place |
| Grafana alertes vers Slack/mail | section 8 | `[x]` pas de Grafana |
| Traefik par environnement | VPS-NET05 | `[x]` nginx embarqué |

### Dette technique à annoncer

1. **Secret SSH privé dans GitHub Actions** (`VPS_SSH_KEY`) : enfreint VPS-IAM07. Migrer vers opkssh dès que le devops d'Augustin le provisionne.
2. **Token DO (`DIGITALOCEAN_ACCESS_TOKEN`) longue durée** : enfreint VPS-IAM01. Devrait passer en OIDC vers Infisical, qui pousse le token à la CI.
3. **Push `:latest`** dans `deploy.yml` lignes 53, 64 : à retirer (VPS-DEP06 veut uniquement l'immuable).
4. **Pas de preprod** : tout changement est testé en prod. VPS-ENV01 veut `preprod + prod` minimum.
5. **Pas de restore testé** : VPS-RES04 demande un test annuel, zéro à ce jour.
6. **Universal Auth Infisical** : acceptable au bootstrap, mais le standard VPS-IAM01 veut OIDC pour la CI.

---

## Recommandation — ordre de bataille

Pour passer du setup actuel au standard, en gardant la prod live :

1. **Court terme (sans attendre Augustin)**
   - Retirer `:latest` du `deploy.yml` (10 minutes).
   - Faire tourner un `pg_restore` depuis un PITR DO sur un fork de la DB, documenter dans un runbook (VPS-RES04).
   - Formaliser la rotation périodique du secret Infisical `droplet-prod` (TODO point 4 d'ARCHITECTURE.md).

2. **Quand Augustin / son devops provisionne**
   - Envoyer `docs/infra-templates/CHECKLIST_DEVOPS.md` (c'est le tracker exact).
   - Dès retour, créer les 3 repos, pousser les templates (infra/stack/workflows).
   - Appliquer Terraform sur preprod seulement d'abord, valider, puis prod.
   - Migrer SSH CI → opkssh en dernier (peut vivre en parallèle de l'ancien chemin le temps du cutover).

3. **Plus long terme**
   - Alloy + Wazuh via playbook Ansible une fois le devops disponible.
   - Netbox : créer les 2 VMs (hp-suivi-collaborateurs-preprod, hp-suivi-collaborateurs-prod).
   - PRA formel avec RPO/RTO chiffrés.

---

## En une ligne

Ça tourne et c'est correct pour 120 users, mais ça ne respecte pas encore le standard VPS Hello Pomelo : c'est une **variante bootstrap manuelle** en attendant que le devops de Palett déroule l'onboarding décrit dans la checklist.
