# Direction « Instrument » : borne et dashboard

Date : 2026-12-09. Choix de l'utilisateur : direction A, parmi les trois de `docs/design/directions-2026-12-09.html`.

## Intention

Faire de SmartWaste un appareil de mesure précis et calme. Le jumeau numérique, dessiné comme un plan technique,
est le héros ; tout le reste se tait. Le public de la borne doit comprendre en deux secondes quoi faire et ce que
fait la machine. L'opérateur du dashboard doit voir l'état réel sans rien d'inventé.

## Objectifs

- La borne ne ment jamais : un objet resté sur le plateau, une caméra déplacée ou coupée ont chacun leur écran.
  Aujourd'hui, la borne affiche « Déposez votre déchet » dans ces trois cas.
- La borne apprend le tri : deux ou trois exemples d'objets sous chaque bac, idée reprise de la direction B.
- Le jumeau annote le mouvement : pendant la rotation et l'inclinaison, un trait fin relie le plateau à l'angle
  commandé.
- Un seul effet marquant : l'apparition du grand numéro du bac.
- Une erreur d'affichage n'éteint pas la borne : elle affiche un message, puis se recharge seule.
- Les tokens du design system sont organisés en couches (primitifs, puis sémantiques, puis composants), sans
  changer le rendu.

## Non-objectifs

- Tailwind, shadcn/ui, GSAP ou toute nouvelle dépendance : le CSS pur suffit et `AGENTS.md` l'exige.
- SEO et Open Graph : le site est servi en local (127.0.0.1).
- Arabe et RTL : l'interface est en français uniquement.
- Fusion des deux flux vidéo du dashboard : le gain est faible en local, pour un code plus complexe.

## Anti-objectifs (un échec même si « ça marche »)

- Une statistique, un état ou une position affichés sans venir du backend.
- Une animation décorative qui tourne en continu.
- Un rendu qui change les couleurs ou l'ambiance validées (palette sobre, Geist, un seul bleu d'accent).
- Un contraste sous 4,5:1 pour un texte, ou un focus invisible.

## Approches envisagées

A. Instrument (retenue). B. Signalétique (rejetée : trop proche des aplats saturés refusés le 2026-12-08 ; seule
l'idée des exemples d'objets est gardée). C. Salle de contrôle (rejetée : texte posé sur la vidéo illisible sur
un plateau blanc).

## Conception

- **Écrans de la borne** : `screenFor(state, camera)` dans `model.ts` (logique pure, testée). Quand le cycle est
  `IDLE` : caméra activée mais coupée ou figée, écran « camera » ; présence `shifted`, écran « shifted » ; présence
  `occupied`, écran « occupied ». Sinon, les écrans existants. Textes : ceux de la planche des directions.
- **Exemples d'objets** : champ `examples` dans `CATEGORY` (`model.ts`), affiché sous le nom de chaque bac.
- **Annotations du jumeau** : groupe SVG affiché seulement en `ROTATING`, `TILTING` et `RETURNING`. Il contient un
  trait coudé et l'angle commandé (« Rotation 90° », « Inclinaison 45° »), tirés de `displayPose`.
- **Numéro du bac** : une apparition (opacité et échelle, 700 ms, courbe douce) ; aucune sous
  `prefers-reduced-motion`.
- **Robustesse** : `ErrorBoundary` dans `main.tsx`. Sur la borne, rechargement automatique après 10 s ; sur le
  dashboard, un bouton « Recharger ».
- **Icône d'onglet** : `frontend/public/favicon.svg`, reprise du logo, et une `meta description`.
- **Tokens** : `styles.css`, `:root` en trois couches. Ajout des échelles d'espacement, de typo, de rayons,
  d'ombres, de z-index et de durées et courbes. Les points de rupture sont documentés en commentaire, car les
  variables CSS ne marchent pas dans `@media`.

## Laissé au constructeur

Le tracé exact des annotations, les valeurs d'échelle, la formulation des exemples d'objets dans la limite de
3 objets par bac.

## Vérification

Tests unitaires de `screenFor` et des exemples. `npm run build` et la suite complète `scripts/test.ps1`.
Captures de la borne et du dashboard à 1440, 768 et 375 px, en clair et en sombre, pendant un dépôt simulé.
Console sans erreur.
