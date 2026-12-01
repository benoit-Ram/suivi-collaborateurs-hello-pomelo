# Guide Collaborateur — Suivi Collaborateurs Hello Pomelo

URL : https://rh.pomelo-dev.fr/collab

Portail personnel. Connexion Google avec ton compte @hello-pomelo.com.

---

## 🏠 Accueil

Première page après connexion.

**Carte profil** — ta photo, poste, équipe, compétences (ajoutables/retirables en direct).

**Bloc « À faire aujourd'hui »** (apparaît dès qu'il y a quelque chose) :
- ⭐ **Évaluations à remplir** — cliquable, mène à l'onglet dédié
- 🔔 **Demandes de congés en attente** (si tu es manager)

**Stats** — staffing annuel, objectifs en cours / atteints, solde de congés.

**Objectifs d'équipe** — ceux partagés par ton équipe (définis par l'admin).

**Objectifs individuels** — les 3 derniers en cours.

---

## 🚀 Mes missions

Ton staffing projet par projet.

- **Matrice annuelle** — projets × semaines, intensité de couleur selon le taux
- **Vue table** — détail par assignment : projet, client, TJM, période, taux
- **Filtre année** — bascule entre 2024, 2025, 2026…
- **Impersonation admin** — si tu es admin, tu peux voir le staffing d'un autre collab via le sélecteur

Les données viennent d'abord de **Napta** (import quotidien automatique) puis sont enrichies de ce que l'app gère nativement.

---

## ⏱️ Feuille de temps

Grille hebdomadaire à la Napta.

**Mode à venir** — lorsqu'un assignment natif existe sur ta semaine. Pour chaque jour :
- **Prévisionnel** (grisé) — ce qui était staffé
- **Réel** (éditable) — ce que tu as fait
- **Statut par ligne** — à compléter / enregistré / en attente / approuvé

**Navigation** — Semaine précédente / Cette semaine / Semaine suivante.

**Si pas encore d'assignment natif** — message clair qui t'invite à saisir dans Napta en attendant la bascule complète.

---

## ⭐ Mes évaluations

Noter les collègues avec qui tu as travaillé cette année.

**Critères (notation sur 4)**
- Qualité
- Autonomie
- Communication
- Délais

**Règle importante** — une note extrême (1 ou 4) exige une **justification écrite** d'au moins 10 caractères (bloc en haut du modal, obligatoire pour valider). Un contre-exemple est proposé en placeholder pour aider à formuler.

**Bouton Valider désactivé** tant que la justification n'est pas complète — plus de refus silencieux après clic.

---

## 🏢 Ma BU *(si tu appartiens à une BU)*

Visible par **toute l'équipe** d'une BU (pas seulement le directeur).

**4 KPI année** — Effectif, Projets actifs, Jours prévus, **CA piloté** *(directeur BU seulement)*.

**Calendrier de staffing** — pivot consultant × 12 mois de l'année, avec coloration :
- 🟡 Jaune < 50 % du mois
- 🟢 Vert 50 – 120 %
- 🔵 Bleu sur-staffing

Seuls les **projets facturables** sont comptés (projets internes exclus).

**Équipe** — cartes des collabs rattachés à ta BU.

**Projets** — liste avec statut, dates. TJM et budget visibles uniquement pour le directeur.

**Finances cachées pour les non-directeurs** — bandeau 🔒 explicite.

---

## 📊 Rapport *(si tu as un périmètre)*

Apparaît si tu es **owner / co-owner d'un projet, directeur BU, ou responsable d'un client**.

Vue analytique filtrée automatiquement sur **ton périmètre** (projets dont tu es responsable).

**Mêmes fonctionnalités qu'en vue admin** : drill-down Client → Projets → Équipes, filtres multi-select, colonnes KPI personnalisables, export CSV.

---

## 🎯 Mes objectifs *(si l'admin l'a activé)*

- Vue de tes objectifs individuels (statut, progression, échéance, historique)
- **Demande de progression** — bouton pour proposer une mise à jour à ton manager / admin qui valide

---

## 🏖️ Mes congés

- **Formulaire de demande** — type (congé payé / RTT / sans solde / formation / maladie), dates, commentaire
- **Historique** — toutes tes demandes, statut en couleur
- **Solde** — mis à jour en temps réel, acquis au 1er de chaque mois
- **Calendrier équipe** — vue de l'équipe (si tu es manager, tu vois tes managés ; sinon toi + tes directs)

**Notifications** — tes demandes approuvées/refusées apparaissent dans la cloche 🔔 en haut à droite.

---

## 👔 Management *(si tu as des managés)*

Pour chaque managé :
- **Objectifs** — créer, modifier, suivre la progression
- **Congés** — approuver / refuser les demandes en attente (motif obligatoire pour refuser)

**Validation en attente** — badge orange sur l'onglet avec le nombre.

---

## Fonctionnalités transversales

- **Cloche notifications** 🔔 — demandes en attente, congés acceptés/refusés, objectifs modifiés
- **Guide PDF** 📖 — bouton en haut, télécharge ce document
- **Changement de collab** *(admin uniquement)* — sélecteur en haut pour voir le portail d'un autre collab sans impersonation réelle
- **Mobile** — tous les onglets scrollables horizontalement, interface adaptée

---

## Qui voit quoi

| Rôle | Ce que tu vois |
|---|---|
| Collab lambda | Mes missions, Feuille de temps, Mes évaluations, Ma BU, Mes congés |
| Collab avec objectifs activés | + Mes objectifs |
| Manager | + Management |
| Directeur de BU | + Ma BU avec CA piloté + Rapport filtré |
| Owner / co-owner de projet | + Rapport filtré sur ses projets |
| Responsable d'un client | + Rapport filtré sur les projets du client |
| Admin / Super-admin | + bouton 🛠️ Admin pour basculer sur `/admin`, + bouton « Voir comme » pour impersonner |

---

## En cas de question

Message Slack #tech-rh ou email à Benoit de Rambuteau.
