# Checklist QA après refactors de la session

Points à vérifier manuellement sur `rh.pomelo-dev.fr` après déploiement, ou en local sur `npm run dev` avec un backend branché. Les fixes sont stables côté build, cette liste cible les régressions comportementales que seul un passage utilisateur peut détecter.

## Portail collab (nouveau schéma d'onglets)

- [ ] L'accueil `/collab` affiche bien le résumé sans cliquer sur un onglet
- [ ] Les 4 onglets collab sont lisibles : Accueil, Mon travail, Mon équipe, Mes congés (si manager : 5 avec Management)
- [ ] L'onglet actif est indiqué visuellement (fond rose)
- [ ] Un clic sur l'avatar ou le nom du collab revient à l'accueil (converti en `<button>` dans ce commit)
- [ ] Fil d'Ariane affiché en haut, cohérent avec l'onglet courant
- [ ] Mon travail : les 4 sous-onglets (Évaluations, Missions, Feuilles de temps, Objectifs) fonctionnent
- [ ] Mon équipe : vue calendrier éditable au clic sur une absence, approve/refuse/delete fonctionnel
- [ ] Mon équipe : pas d'accès aux prix/TJM, seulement dates et commentaire
- [ ] Mes congés : passé en dernier dans l'ordre des onglets
- [ ] Dark mode : toggle 🌙/☀️ visible dans l'entête du portail collab, bascule bien tout

## Portail admin

- [ ] `/admin/collaborateurs` affiche la liste, le toggle `[📋 Liste] [🗂️ Organigramme]` fonctionne
- [ ] `/admin/collaborateurs?view=orga` affiche l'organigramme (ancien onglet sidebar supprimé)
- [ ] Dashboard : cartes collab (en bas) sont cliquables (converties en `<button>` dans cette session, vérifier qu'elles ouvrent toujours la fiche)
- [ ] Dashboard : alertes "congés en attente" et "suivi & objectifs" sont cliquables (idem)
- [ ] Recherche globale sidebar (Ctrl+K) : les résultats collaborateurs/clients/missions restent cliquables et naviguent (converties en `<button>`, les styles sont nouveaux : vérifier qu'ils ne décalent pas la ligne)
- [ ] Sidebar : collapse/expand ▶/◀ fonctionne, hamburger mobile ☰ aussi, dark toggle ☀️/🌙 aussi

## A11y clavier (nouveautés)

- [ ] Tab navigue correctement dans la sidebar et les boutons principaux, l'anneau rose est visible
- [ ] Les cartes du Dashboard sont focusables au clavier, Enter/Espace les ouvre
- [ ] Modal : Escape ferme, Tab tourne dans la modale sans sortir, à la fermeture le focus revient au bouton d'ouverture
- [ ] Toast de succès est lu par un lecteur d'écran (role=status/aria-live=polite, pas visible à l'œil nu)
- [ ] Les boutons ✕/🗑️/✏️ ont un tooltip plus complet au survol (test navigateur)

## Perf (vérif Chrome DevTools, onglet Network)

- [ ] Au premier `/` ou `/admin`, le JS total téléchargé approche ~86 KB gzip (vs 206 KB avant), vérifier via l'onglet Network, filter JS, "Size" en bas
- [ ] Le chunk `vendor-*.js` est séparé et mis en cache après le premier chargement (re-navigation = from disk cache)
- [ ] Au clic sur "Générer le guide Admin/Collab", le chunk `GuidePDF-*.js` (12 KB gzip) se télécharge à la volée, pas au chargement initial

## Contraste (nouveau --muted)

- [ ] Les textes secondaires gris (dates, hints, poste sous le nom, légendes) sont plus foncés qu'avant mais lisibles sur fond clair
- [ ] Dark mode : les mêmes textes restent lisibles sur fond sombre (couleur passée de rgba(255,255,255,0.6) à 0.75)

## Build & Deploy

- [x] `npm run build` passe sans warning chunk size
- [ ] Après merge master, vérifier le workflow GitHub Actions `deploy.yml` (build backend+frontend, scan Trivy, push sur droplet via SSH)
- [ ] Sur `rh.pomelo-dev.fr`, vérifier le hash des chunks dans DevTools Network (confirme qu'on sert bien la dernière version)

## Mobile

- [ ] Sidebar hamburger fonctionne sur viewport < 768px
- [ ] SubTabs scrollent horizontalement si trop d'onglets
- [ ] Modales passent en 1 colonne sous 480px
- [ ] Boutons de 32×32 élargis à 36×36 sous 720px (touch target 44×44 minimum WCAG)

---

En cas de régression : les commits de la session sont atomiques, `git revert <hash>` sur un seul suffit généralement sans toucher au reste.
