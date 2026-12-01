# Guide Administrateur — Suivi Collaborateurs Hello Pomelo

URL : https://rh.pomelo-dev.fr/admin

Vue réservée aux admins et super-admins. Benoit de Rambuteau est super-admin par défaut.

---

## 🏠 Tableau de bord

Page d'accueil admin. Résume en un coup d'œil l'état de l'entreprise.

**KPI en tête de page**
- **Collaborateurs** — effectif total
- **Arrivées ce mois** — nouveaux entrants
- **Congés en attente** — demandes à traiter
- **Demandes staffing** — cliquable, mène à l'inbox dédiée
- **Staffing moyen** — pourcentage moyen de staffing sur les projets facturables (projets internes exclus). Affiche *« Source : Napta »* si aucun assignment natif n'existe encore

**Alertes actionnables**
- Congés en attente → bouton « Gérer »
- Collabs non staffés → boutons « + Staffer » et « Liste »
- Projets qui terminent dans ≤ 30 jours → bouton « Ouvrir »
- Budget projet > 90 % consommé → alerte danger
- Fins de période d'essai ≤ 30 jours → clic vers la fiche
- Objectifs expirés → clic vers la fiche
- Demandes de progression d'objectifs (manager → admin)

**Graphiques**
- **Objectifs par statut** — barres En cours / Atteint / Non atteint / En attente
- **Répartition par BU** — basé sur `collaborateurs.bu_id` (structuré, phase 1). Les collabs sans BU rattachée utilisent leur champ `equipe` en fallback. Le directeur de BU est affiché à droite de chaque barre

**Activité récente** — 10 dernières actions (création mission, modification, affectation collab…).

---

## 👥 Collaborateurs

Liste de tous les collabs.

| Action | Comment |
|---|---|
| **Ajouter** | Bouton « + Ajouter ». Prénom, nom, poste obligatoires. Peut définir bureau, équipe, contrat, type de poste, manager, CJM défaut |
| **Modifier** | Clic sur ✏️ |
| **Supprimer** | Clic sur 🗑️ — si la personne manage d'autres collabs, une popup propose de les réassigner |
| **Rechercher** | Champ en haut (nom, email, poste) |
| **Trier** | Clic sur les en-têtes (nom, poste, équipe, manager, entrée) |

**Colonne spéciale « Accès »** — un popover regroupe 3 toggles par collab :
- **Admin** — rôle administrateur (super-admin verrouillé)
- **Missions** — active l'onglet *Mes missions* dans le portail collab
- **Objectifs** — active l'onglet *Mes objectifs*

**Indicateurs visuels**
- Date d'entrée + ancienneté calculée (« 2 ans 4 mois »)
- Badge jaune **⚠ Poste à renseigner** si le poste est vide — clic ouvre l'édition

---

## 🗂️ Organigramme

Deux vues disponibles via toggle :
- **Vue visuelle** 🌳 — arbre horizontal interactif, zoom (±, molette Ctrl), pan (drag), bouton « Ajuster », surbrillance des ancêtres et descendants au hover
- **Liste** 📄 — vue textuelle hiérarchique

**Garantie 100 %** : chaque collab apparaît, même ceux avec `manager_id` pointant vers un id inexistant ou vers eux-mêmes (self-managed) — ils sont promus en racines implicites.

**Modifier une relation manager** : champ à droite, recherche par 2 lettres, assigne un manager ou laisse vide = aucun.

**Export PDF** : bouton « Exporter en PDF » — arbre complet + stats (managers, BU, racines).

---

## 🎯 Objectifs

**Individuels** — vue groupée par collaborateur. Créer, modifier, supprimer avec progression 0-100, dates début/fin, récurrence (hebdo / mensuelle). Historique complet des modifications.

**Équipe** — objectifs partagés par équipe, visibles côté portail collab dans l'onglet *Objectifs*.

---

## 🚀 Missions (vue Napta)

Vue des **projets importés depuis Napta** (`napta_staffing`). Sert à la consultation pendant la phase de transition. **Golden data** = Napta jusqu'à bascule complète.

- Liste des projets importés
- Fiches avec staffing par consultant × semaine
- Non éditable (les data viennent de Napta)

Pour modifier un projet Napta : le **matérialiser** via l'auto-import quotidien (voir ci-dessous), puis le modifier dans l'onglet *Projets*.

---

## 🎯 Projets (natifs)

Projets créés et gérés dans l'app. Après matérialisation Napta, les projets importés apparaissent ici aussi, éditables.

**Toggle de vue**
- **Groupé** 📁 (défaut) — Client → Projets. Les avant-ventes sont regroupées par référence AO
- **Liste** 📄 — vue à plat historique

**Filtres multi-select** — BU, Bureau, Catégorie + statut (En cours / Avant-vente / Terminé / Archivé) + recherche nom/client/AO.

**Création d'un projet** — wizard 3 étapes :
1. **Essentiels** — nom, client, BU, catégorie, bureau, statut, projet parent
2. **Propriétaires** — owner primaire + co-propriétaires
3. **Cadrage** — dates, TJM, budget, facturation, enveloppe jours-hommes, frais, description

**Catégories figées** (non modifiables en admin) :
- **Projet clients** — facturable, suivi complet (TJM, budget, marge)
- **Appel d'offre** — champ *Référence AO* obligatoire (nom prospect). Les lots d'un même AO sont regroupés dans la liste
- **Projet interne** — pas de variables de prix, descriptif seul. **Exclu du staffing et du CA**

**Auto-assigner les owners** — bouton 👥 en haut. Pour chaque projet sans propriétaire, assigne automatiquement :
- Owner primaire = **directeur de la BU** du projet
- Co-owners = **directeurs BU** des collabs déjà staffés sur le même client (couvre le cross-BU)

Dry-run par défaut avec plan avant application. Idempotent.

**Projets Napta sans owner** — badge discret *« NAPTA · SANS OWNER »* au lieu du vieux « Aucun owner ».

**Fiche projet** (clic sur un projet) — 3 onglets :
- **Propriétaires** — ajout/retrait, promotion primary
- **Staffing** — assignments collab × période
- **Postes** — définition des rôles attendus

---

## 📥 Demandes staffing

Inbox pour l'admin. Les owners et directeurs BU créent des demandes, l'admin tranche.

**Tabs avec compteurs** — Toutes / En attente (orange si > 0) / Acceptées / Rejetées / Annulées.

**Types de demandes**
- **Création** — nouvel assignment sur un projet
- **Modification** — change une période ou un taux
- **Suppression** — retire un assignment

**Deux formats**
- **Poste** — besoin métier (ex. Dev React senior)
- **Personne** — collab précis à assigner

**Approbation** — modal de confirmation avec récap + **détection de conflit** (> 100 % cumulé sur la période). Clic ✓ Confirmer → création automatique de l'assignment natif.

**Refus** — motif obligatoire, collab notifié.

---

## 📊 Rapport

Vue analytique du staffing et des finances. Accessible aussi aux non-admins ayant un scope (owner, directeur BU, responsable client) via leur portail collab.

**Deux modes**
- **Staffing individuel** — force le groupement par Consultant
- **Suivi financier global** — switch Client / Consultant

**Hiérarchie drill-down**
- Mode Client : Client → Projets → Consultants de l'équipe
- Mode Consultant : Consultant → Projets

Boutons « Tout déplier / Tout replier » en haut du tableau.

**Filtres**
- **Période** — presets (Cette semaine / Ce mois / Ce trimestre / Depuis janvier / Cette année) + dates libres
- **Granularité** — Jour / Semaine / Mois / Trimestre (recalcule les colonnes du pivot)
- **Référentiels** — BU / Bureau / Catégorie en multi-select (tous cochés par défaut)
- **Colonnes KPI** — Jours prévus, Jours validés, TJM moyen, CA, Coût, Marge (toggles)

**Calcul**
- Staffing = projets **facturables uniquement** (projets internes exclus)
- Combine assignments natifs + lignes Napta synthétiques
- Badges **NAPTA** / **MIXTE** par ligne selon l'origine
- CA = jours × TJM assignment (fallback mission.tjm)
- Coût = jours × CJM assignment (fallback collab.cjm_defaut)
- Marge = CA − Coût ; TJM moyen pondéré par jours

**Export CSV** — bouton en haut à droite. Séparateur `;` + BOM UTF-8 (compatible Excel FR).

**Modal « 👥 Responsables »** (admin, mode Client, ligne client) — ajout/retrait de responsables de client. Devenir responsable ouvre automatiquement le scope rapport à **tous les projets** de ce client.

---

## ⚙️ Paramètres

**Référentiels**
- **Bureaux** — CRUD (Paris, Lyon, Lille, Remote…)
- **Catégories de projet** — **🔒 figées** (Projet clients / Appel d'offre / Projet interne), non modifiables. Chaque ligne affiche sa définition
- **Business Units** — CRUD avec désignation du directeur
- **Clients** — CRUD référentiel

**Divers**
- Rôles missions, types d'absence
- Périodes de fermeture entreprise

---

## Fonctionnalités transversales

- **Recherche globale** (Ctrl+K) — collabs, missions, clients
- **Mode sombre** — toggle 🌙 en bas de la sidebar
- **Impersonation** — bouton « 👁 Voir comme » sur une fiche collab, ouvre le portail tel que ce collab le voit. L'URL `/collab?impersonate=<id>` passe tous les contextes (Ma BU, Rapport, scope) au collab visé
- **Mobile** — menu hamburger, tabs scrollables

---

## Imports Napta (quotidien automatique)

Un cron NestJS s'exécute **tous les jours à 3 h du matin (Europe/Paris)** et matérialise automatiquement les lignes `napta_staffing` de l'année courante en missions + assignments natifs.

- Idempotent — les projets et assignments déjà créés ne sont pas dupliqués
- Les nouveaux imports CSV faits la veille sont convertis durant la nuit, visibles le lendemain matin
- Les projets matérialisés deviennent éditables dans `/admin/projets` et le staffing modifiable

**Import manuel immédiat** — `POST /api/napta/materialize { year, dry_run }` pour forcer entre deux cycles de cron.
