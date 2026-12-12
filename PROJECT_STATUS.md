# État du projet

Dernière mise à jour : 2026-12-11. Servos : firmware et adaptateur backend écrits, schéma de câblage et guide de fabrication du mécanisme (`docs/materiel/fabrication/guide.pdf`) ; rien n'est encore testé sur les vrais servos ni construit. ESP32-CAM sur le vrai support ; interface refaite d'après le flyer et le concept « Benne IA » de l'utilisateur, mascotte redessinée en SVG animé, vue machine 3D (`#/machine`), écrans du flyer animés sur la borne et sur l'écran de la benne 3D ; premières photos réelles et modèle affiné ; dataset élargi à 6 sources, nouveau modèle `smartwaste-cls-3-20261209-2007` en service (74,7 % contre 64 % sur des sources jamais vues par les anciens modèles ; toujours pas de mesure sur photos réelles).

## Environnement vérifié

Windows 11, Python 3.12, 3.13 et 3.14 (projet en **3.12** dans `.venv`), Node 24.15, npm 11.12, Git 2.56. Processeur Ryzen AI 5 340 avec iGPU Radeon 840M, 15 Go de RAM, **pas de GPU NVIDIA** : l'entraînement YOLO se fera sur CPU, d'où le choix d'un modèle nano et d'images en 224 px.

## Validé (avec preuve)

- Machine à états complète, décision multi-images, état `UNKNOWN`, commandes avec ID, ack et timeout, blocage après erreur, reset manuel.
- Servos simulés avec injection de pannes.
- Persistance SQLite et statistiques filtrables par mode.
- API REST + WebSocket.
- `.\scripts\test.ps1` : **22 tests passés** : 4 catégories jusqu'au bon bac puis retour home, incertain sans mouvement, prédictions contradictoires, nack et timeout puis reset, double déclenchement rejeté, persistance après réouverture, flux WebSocket, validation des entrées.
- Serveur réel (`start.ps1`) : un drop `metal` donne rotation 90°, inclinaison 45°, retour home, événement `sorted`, 3,1 s.

## Phase 2 — Dataset (validé)

`ai/prepare_dataset.py` lit 50 116 images de 3 sources publiques et produit **18 376 images**, 4 594 par classe, découpées 80/10/10 (train 14 704, val 1 836, test 1 836). Les images sont redimensionnées à 320 px maximum.

- Rejets : 12 508 doublons, 463 conflits d'étiquette, 13 images vides, 3 trop petites. 18 753 images valides sont écartées par l'équilibrage.
- Déduplication : dHash 256 bits, comparaison gloutonne avec les images gardées. La première version (64 bits + union-find) avait fusionné 2 010 images distinctes sur fond blanc, ce qui a été vu sur une planche de contrôle et corrigé. Le seuil de 12 bits supprime aussi quelques images distinctes, choix assumé : il y a un surplus de données et c'est sans risque pour l'évaluation.
- Audit de la correspondance des étiquettes (`report.json` → `label_mapping`) : polystyrène corrigé en `plastic`, plaquettes de médicaments en `other`. `Tetra Pak` et `paper_cups` restent en `paper_cardboard`.
- Auto-vérification : aucun objet ni groupe de doublons n'est réparti sur deux splits.
- `ai/capture.py` est écrit mais **pas encore testé avec une caméra**. Il n'y a encore **aucune photo du vrai plateau**, et c'est la plus grosse limite actuelle du dataset.

## Phase 2 — Entraînement (fait, images web uniquement)

`yolo26n-cls`, 224 px, CPU, 30 époques, environ 7 min par époque. Modèle : `ai/models/smartwaste-cls.pt` (version `smartwaste-cls-20261208-1622`). Rapport : `ai/evaluation/smartwaste-cls-20261208-1622.json`.

- Test (1 836 images web) : **accuracy 0,894**, F1 macro 0,894. F1 par classe : métal 0,925, papier/carton 0,910, autre 0,876, plastique 0,864. Inférence en conditions réelles : 10 à 15 ms par image.
- Premier essai réel avec l'ESP32-CAM **tenue à la main** (pas encore de support) : 40 cycles, dont 19 `UNKNOWN`. Le métal et « autre » ne sont presque jamais reconnus. Cet essai ne mesure **pas** la précision du modèle : il mélange flou de bougé, distance variable et faux déclenchements. L'écart entre images web et caméra reste probable, sans être démontré. Il faut refaire l'essai avec une caméra fixe. Plus d'époques sur les mêmes images n'aideraient pas : à l'époque 30, la validation plafonnait.
- Remède : photographier de vrais objets avec `ai/capture.py`, puis reconstruire le dataset et réentraîner. Le script lit maintenant la caméra avec le même lecteur que le backend. Arrêter le serveur avant de lancer la capture : l'ESP32 ne sert qu'un flux à la fois. Le script est **en attente du support de caméra** (0 photo prise).
- Risque relevé : si la caméra bouge, toute l'image diffère du fond enregistré. Chaque moment immobile devient alors un « objet » : de nombreux faux cycles ont été observés avec la caméra tenue à la main. **Traité** (voir Phase 2 — Boucle vision, état `shifted`), avec une limite : un petit déplacement qui change moins de 60 % de l'image n'est pas détecté.

## Phase 3 — Interfaces (première version validée)

`frontend/` : React 19, Vite 8, TypeScript, CSS simple. Pas de Tailwind ni de Recharts : graphiques en SVG. FastAPI sert le build, donc un seul serveur et un seul port.

- `#/kiosk` : écran utilisateur qui suit la machine à états (accueil, analyse, résultat, rotation, dépôt, merci, incertain, erreur, maintenance, déconnecté). Badge « Simulation » visible.
- `/` : dashboard avec jumeau numérique, état, angles commandés, dernière prédiction, indicateurs, répartition par bac, cycles par heure, contrôles de simulation (dépôts, prédictions peu sûres ou contradictoires, pannes, réarmement), historique filtrable et export CSV.
- Jumeau numérique (`Twin.tsx`) : vue de dessus, 4 bacs aux couleurs des poubelles françaises, plateau qui tourne puis s'incline, chute du déchet vers le bac. Géométrie calculée depuis `config/settings.json` (`/api/config`).
- Backend : ajout de `/api/config` et `/api/events.csv`.
- Tests : 23 backend + 4 frontend (géométrie des 4 bacs, poses affichées, écrans). Le build TypeScript passe. Contrôle visuel fait par captures Edge headless (dashboard pendant une erreur, kiosque pendant le dépôt dans le bac 3).
- Constat : `command_timeout_s` (5 s) doit rester supérieur au mouvement le plus long. À 12°/s, une rotation de 90° dépasse ce délai et passe correctement en `ERROR`.

## Phase 3b — Refonte de l'interface (validée visuellement)

Design system dans `frontend/src/styles.css` (tokens couleur clair et sombre, rayons, transitions) et `frontend/src/ui.tsx` (Card, Badge, Button, Message, Skeleton). Police Geist et icônes Lucide (`lucide-react`). Unbounded et Figtree ont été retirés. Thème système, clair ou sombre, mémorisé dans le navigateur. La couleur est réservée aux 4 bacs et aux statuts.

- Dashboard :
  - Alertes (serveur, tri bloqué avec bouton « Réarmer », caméra, objet déjà analysé).
  - Flux ESP32-CAM avec débit d'images, et cadre de la **zone de présence OpenCV** étiqueté avec la décision en cours.
  - Jumeau du mécanisme ; état du matériel (serveur, caméra, modèle, servos) ; indicateurs et graphiques filtrables par mode ; historique avec temps d'inférence ; outils de simulation repliés.
- Borne : plein écran, un écran par état (accueil, analyse, résultat avec jauge de confiance, orientation, dépôt, merci, incertain, erreur, maintenance, hors ligne). Rappel des 4 bacs, celui ciblé mis en avant. Retour à l'accueil piloté par le backend (`result_hold_s`).
- Choix d'honnêteté visibles dans l'interface :
  - Pas de « bounding box YOLO » : le modèle est un classifieur, le cadre affiché vient d'OpenCV et c'est écrit.
  - Pas de kg ni de CO₂ : la poubelle ne pèse rien. Les indicateurs « environnement » se limitent aux tris vers les bacs 1 à 3, comptés dans `events`.
  - Les servos sont marqués « non connectés » en simulation.
- Backend : `/api/camera` renvoie aussi `fps`, `source` et `region` (zone changée, entre 0 et 1). Test ajouté.
- Tests : 32 backend et 6 frontend (alertes, taux de tri, comptage du recyclable). Captures Edge headless : dashboard en 1440 px clair et sombre, 390 px (vrai viewport, via iframe), borne en 1920×1080 pendant un cycle métal.
- Bug corrigé pendant la vérification : un `localStorage` inaccessible (navigation privée, iframe) empêchait l'affichage de l'interface.
- Audit accessibilité (règles du skill ui-ux-pro-max ; son design system généré, de type page d'accueil, n'a pas été repris) :
  - Texte discret (`--text-3`) passé au contraste WCAG AA : 4,6:1 minimum en clair, 5:1 en sombre (avant : 3,4 et 4,1).
  - Plus aucun texte en 11 px (axe du graphique horaire, numéros de bac) : 12 px minimum.
  - Écran tactile (`pointer: coarse`) : boutons, filtres et bouton de thème à 44 px. Vérifié en 375 px : 44 px, aucun défilement horizontal.
  - Le badge « En direct » devient « Image figée » quand la caméra ne fournit plus d'image récente.

## Phase 3c — Palette sobre (validée visuellement)

La première version « plaque de tri » (vert bouteille, aplats saturés, police DIN) a été jugée agressive par l'utilisateur et remplacée par une palette inspirée des grandes marques de matériel : gris neutres, noir pur en sombre, un seul bleu d'accent pour les actions, couleurs système pour les 4 bacs. Une seule police, Geist (déjà embarquée) : rendu identique sur Windows, tablette et téléphone, aucune dépendance ajoutée.

- Borne : panneau neutre ; la couleur du bac ciblé n'apparaît qu'en accent (grand numéro, bord, teinte légère, icône). Animations lentes et discrètes (courbe douce, 600 à 900 ms).
- Vérifié dans le navigateur : dashboard 1440 px clair, borne pendant un dépôt simulé en clair (bac 2) et en sombre (bac 1). 8 tests frontend passés, build OK.
- Plateau du jumeau = caméra en direct : quand la caméra fournit des images fraîches, le plateau central (dashboard et borne) affiche le flux MJPEG du backend. L'image reste fixe comme la vraie caméra ; le contour du plateau tourne et s'incline par-dessus. Sans caméra, le plateau dessiné revient. Vérifié avec la webcam du PC (`"camera": "0"` le temps du test, config remise ensuite) ; **pas encore vu avec l'ESP32-CAM**. Chaque écran ouvre un flux de plus vers le backend (pas vers l'ESP32, qui n'en sert toujours qu'un).
- Finitions : la vidéo remplit le cercle entre les 4 bacs, avec un anneau et une pastille « Direct ». Bacs du jumeau en couleurs pleines ; pendant un cycle, le bac ciblé brille et les autres s'estompent. Panneau de la borne neutre avec un liseré de la couleur du bac (les teintes jaune et orange sur gris sombre donnaient du kaki).
- Correctif : `index.html` est servi avec `Cache-Control: no-cache`, sinon le navigateur (et la tablette de la borne) gardait l'ancienne interface après un nouveau build. Test ajouté. Les tests forcent aussi `camera=None` pour ne jamais ouvrir une vraie caméra.
- Ajouts : étapes du tri dans le panneau du mécanisme (détection, analyse, rotation, dépôt, retour ; arrêt en orange si incertain, en rouge si erreur), tirées de l'état réel du backend. Accueil de la borne : les trois gestes à faire, sans chiffres pour ne pas les confondre avec les bacs. Rayons réduits (10 et 12 px). Borne portrait 768×1024 sans défilement. Vérifié aussi en 375 px (aucun débordement).
- Pas fait faute de matériel ou de sécurité : flux caméra réel et cadre de présence (ESP32 hors ligne pendant le test), commandes manuelles des servos (attend l'authentification admin).- Dashboard (passe suivante) : grille « blueprint » derrière le jumeau (dashboard et borne), en bleu d'accent, avec une graduation de rapporteur (un trait tous les 5°, un long tous les 30°). La santé du matériel passe en haut, avant le direct. Chiffres refaits : « Déchets traités » en grand avec une barre de répartition triés / incertains / erreurs, puis recyclage, confiance et durée. Bande « Derniers dépôts » sous le jumeau : les 12 derniers cycles (numéro du bac si trié, ? si incertain, ! si erreur), tirés de la table `events`. Vérifié en 1440 px sombre et clair, borne 1440 px, 375 px sans débordement. 35 tests backend et 9 frontend passés, build OK.
- Caméra locale sans modifier la config : `.\scripts\start.ps1 -Camera 0` (variable `SMARTWASTE_CAMERA`, lue par `load_settings`). `config/settings.json` garde l'URL de l'ESP32-CAM. Test ajouté (36 tests backend). Vérifié : webcam connectée à 28,8 img/s, borne en direct. `.claude/` entièrement ignoré par Git (config locale de l'éditeur).
- Essai sur le vrai support (2026-12-09) : ESP32-CAM fixée sous une potence au-dessus du plateau. Collée au tube, elle ne voyait aucun réseau Wi-Fi (« network not seen among 0 networks », redémarrages en boucle) : le tube masquait l'antenne. Décalée, elle se connecte. Site lancé sur `http://smartwaste-cam.local:81/stream` : flux en direct dans le dashboard et au centre du jumeau de la borne (17 à 21 img/s), fond du plateau vide enregistré, présence `empty`. **Pas encore testé avec un objet posé.**
- Recadrage logiciel : `camera_crop` (x, y, largeur, hauteur en 0..1) dans `config/settings.json`, appliqué dès la capture. La présence, YOLO et la vidéo ne voient que le plateau. Réglé le 2026-12-09 à `[0.219, 0.146, 0.62, 0.688]` pour le support actuel : 397×330 px en VGA, plateau seul. Le flux vidéo du site est réencodé en qualité JPEG 85 (70 avant). `-Camera 0` ignore ce recadrage. À refaire si la caméra bouge. Test ajouté (37 tests backend).
- À surveiller : deux cycles `paper_cardboard` à 99,6 % ont été enregistrés à 15 h 32 avant le recadrage, sans objet connu. Le fond en papier blanc ressemble peut-être à du papier pour le modèle.

## Phase 3d — Direction « Instrument » (validée dans le navigateur, 2026-12-09)

Choix de l'utilisateur parmi trois directions (`docs/design/directions-2026-12-09.html`). Spec : `docs/superpowers/specs/2026-12-09-instrument-design.md`. Plan : `docs/superpowers/plans/2026-12-09-instrument.md`. Aucune dépendance ajoutée.

- Tokens en trois couches dans `styles.css` : primitifs, sémantiques (une seule ligne par token, `light-dark(clair, sombre)`), composants (`--on-bin`, `--z-head`). Échelles d'espacement, de typo, de rayons, d'ombre et de durées. Le thème « système » repasse en CSS pur (`color-scheme`), sans flash clair au chargement sur un écran sombre. Preuve : styles calculés de tous les éléments identiques à la version précédente, en clair, en sombre et dans les deux cas « système », borne et dashboard.
- Borne honnête au repos : « Retirez l'objet » (objet déjà analysé), « Tri en pause » si la caméra a bougé ou ne répond plus. Un cycle en cours ou une erreur passent toujours avant la caméra. Testé (`screenFor`) et vu dans le navigateur.
- Sous chaque bac de la borne, trois exemples d'objets. Une colonne sur téléphone.
- Jumeau : une annotation fine nomme le mouvement en cours (« Rotation 90° », « Inclinaison 45° », « Retour à l'horizontale »), tirée de la pose commandée. Le numéro du bac apparaît avec un léger zoom.
- Une erreur d'affichage ne laisse plus d'écran blanc : bouton « Recharger » sur le dashboard, rechargement seul après 10 s sur la borne. Vérifié avec une erreur provoquée puis retirée. Icône d'onglet et description de page ajoutées.
- Corrigés pendant la vérification : débordement horizontal à 375 et 320 px (badge de démonstration de la borne, textes pour lecteur d'écran de la bande « Derniers dépôts », badge d'état du dashboard).
- Corrigé pendant la revue de code : une main au-dessus du plateau change plus de 60 % de l'image (elle est près de l'objectif). La borne aurait affiché « Tri en pause, un responsable va recaler la caméra » pendant un dépôt normal. `shifted` exige maintenant 30 images de suite (~3 s), sinon l'état est `settling`. Tests mis à jour.
- Tests : 37 backend et 13 frontend passés, build OK. Captures : borne et dashboard en 1440, 1280, 768, 375 et 320 px, clair et sombre, pendant un dépôt simulé (bacs 1 et 2). Console sans erreur (hors erreurs provoquées).
- Non vérifié : la borne avec une vraie main et un vrai objet sous la caméra.

## Phase 3e — Design final : flyer et concept « Benne IA » (validé dans le navigateur, 2026-12-09)

Cible fixée par l'utilisateur : son flyer (6 écrans de borne) et le rendu 3D de la machine « Benne IA » (PDF `Flyer_Benne_IA.pdf`, non versionné). Remplace la direction « Instrument » pour les couleurs et la borne.

- Borne : fond menthe clair, toujours en thème clair, titres très gras vert foncé, textes du flyer. Accueil en deux temps qui alternent toutes les 6 s (« Bonjour ! » puis « Posez votre déchet »), « J'analyse votre déchet… », « Plastique reconnu » avec pastille à la couleur du bac et confiance, « Tri automatique en cours », « Merci ! » avec coche verte et feuilles. Les écrans d'honnêteté (objet déjà analysé, caméra, erreur, maintenance, hors ligne) restent, au même style. Vocabulaire : « socle ».
- Jumeau (borne et dashboard) : vue de dessus du concept. Corps blanc, anneau sombre, 4 bacs en quart de couronne avec icône et nom, puits central avec l'image de la caméra, socle qui tourne vers le bac puis s'incline. Cadre de scan menthe pendant l'analyse. Annotation du mouvement sous la machine.
- Couleurs des bacs = concept : plastique bleu, papier-carton ocre, métal jaune, autres anthracite. Texte sur chaque couleur choisi pour le contraste AA (blanc ou foncé selon le bac et le thème). Accent vert feuille. Logo : deux feuilles (onglet aussi).
- **Calibration changée** (`config/settings.json`, `bins`) : les bacs passent en quadrants comme sur le concept. Plastique 135°/135, papier-carton 45°/45, métal 45°/135, autres 135°/45 (rotation/inclinaison). Avant : 0° et 90°. Aucun servo n'est encore monté ; à recaler sur la vraie machine.
- Piège corrigé : Chrome résout `light-dark()` là où la variable est déclarée. Les tokens sémantiques sont donc redéclarés sur `.kiosk`, sinon la borne héritait des couleurs sombres sur un écran en thème sombre.
- Vérifié : cycle simulé plastique (rotation 135°, inclinaison 45°, chute, merci, retour), écrans analyse, résultat et incertain (état injecté dans la page), portrait 768×1024 sans défilement, 375 et 320 px sans débordement horizontal, dashboard clair et sombre. 37 tests backend et 13 frontend passés, build OK.
- Mascotte du flyer redessinée en SVG (`Mascot.tsx`), une pose par écran : salut à l'accueil, geste vers le socle, réflexion pendant l'analyse, pouce levé, regard vers la machine pendant le tri, saut de joie au merci, tête penchée si l'objet est inconnu, air inquiet sur les écrans d'erreur. Animations : flottement, clignement, pousse qui se balance ; les bras glissent d'une pose à l'autre. Le puits central brille en menthe à l'accueil (« posez ici »). Remplaçable par les animations de l'utilisateur s'il les envoie.
- La borne tient sur un seul écran sans défilement : la mascotte prend la place restante (272 px en 1920×1080, 143 px en 1024×768, 115 px en 1280×800). Masquée en portrait et sur téléphone en paysage. Portrait 768×1024 sans défilement, y compris l'écran « reconnu ».
- Piège corrigé : Chrome interpolait mal un contour en `color-mix()` dans l'animation (halo rouge au lieu de menthe). Couleur unie à la place.
- Pas de police arrondie (Geist 800, aucun téléchargement).
- Constat pendant l'essai (18 h) : l'image de la caméra est presque noire (luminosité moyenne 7/255), la pièce est sombre. La reconnaissance a besoin d'un éclairage du socle.

## Phase 3f — Vue machine 3D (vérifiée dans le navigateur, 2026-12-09)

Demande de l'utilisateur : voir en haut l'image de la caméra avec la détection (cadre et « Plastique 90 % »), et en bas la benne entière comme sur le concept, dont le socle tourne vers le bon bac puis se penche.

- Nouvelle page `#/machine` (`Machine.tsx`), liée depuis le dashboard (« Vue machine ») : en haut l'image en direct de l'ESP32-CAM, avec le cadre de la zone changée et l'étiquette catégorie + confiance (composant `CameraView` réutilisé), et un panneau « Détection » (catégorie, confiance, étapes, outils de simulation). En bas la benne en 3D (`Machine3D.tsx`).
- Benne 3D (three.js, ajouté avec l'accord de l'utilisateur : `three` 0.187, `@types/three` en dev) : corps blanc, socle sombre, puits rond, 4 bacs en quadrants aux couleurs et positions du concept (placés par `dropDirection` à partir de `config/settings.json`), socle sur pivot avec charnière, bras courbe avec liseré vert, écran et caméra au-dessus du socle, face avant « BENNE IA » avec la légende des bacs. Lumière d'ambiance, ombres, rotation autour à la souris ou au doigt.
- Mouvement : `servoStep` (testé) avance à 120°/s comme le simulateur et **ne tourne jamais incliné** : il remet le socle à plat, tourne, puis s'incline. Le déchet est une capsule neutre, teintée à la couleur du bac une fois classé ; il glisse et tombe dans le bac quand le socle atteint 80 % de son inclinaison, puis y reste jusqu'au retour en attente. Le bac visé s'illumine. Pendant l'analyse, l'anneau de la caméra s'allume et éclaire le socle.
- Écran de la benne : remplacé en phase 3g par les écrans animés du flyer.
- three.js est chargé seulement sur `#/machine` (`React.lazy`) : la borne et le dashboard restent légers (267 Ko contre 614 Ko pour la vue machine).
- L'image caméra garde son format 4:3 sans recadrage, sinon le cadre de détection serait décalé.
- Vérifié : cycle simulé plastique via le backend (rotation 135°, inclinaison, retour, terminé puis en attente) ; cycle métal injecté, images du rendu contrôlées à chaque étape (déchet jaune, rotation à 45°, inclinaison vers le bac métal, chute dans le bac, socle revenu à plat) ; 1920×1080, 1280×800 et 1024×768 sans défilement, 375 px sans débordement horizontal. 37 tests backend et 16 frontend passés, build OK.

## Phase 3g — Écrans du flyer animés (validés par l'utilisateur sur captures, 2026-12-09)

Demande de l'utilisateur : ses 6 écrans du flyer (01 Bonjour !, 02 Posez votre déchet, 03 J'analyse votre déchet…, 04 Plastique reconnu, 05 Tri automatique en cours, 06 Merci !) ne sont pas des vidéos ; les améliorer, les rendre plus vivants et les afficher sur l'écran de la benne.

- `FlyerArt.tsx` : les illustrations du flyer redessinées en SVG et animées en CSS (`.fa-*` dans `styles.css`). « Posez » : la main dépose la bouteille sur le socle, flèche qui pulse, bandes du socle qui brillent. « J'analyse » : deux anneaux de scan qui balaient la bouteille, coins de cadrage qui respirent. « Reconnu » : objet de la catégorie (bouteille, boîte, canette, trognon) qui flotte dans un halo à la couleur du bac. « Tri » : socle vu de dessus qui tourne vers le bon bac (directions de `config/settings.json`), s'incline, l'objet glisse dans le bac qui s'illumine. « Merci » : coche, onde et feuilles qui dérivent. Mouvement réduit respecté (règle globale `prefers-reduced-motion`).
- Borne (`Kiosk.tsx`) : l'illustration remplace la vue de dessus pour « Posez », « J'analyse », « Reconnu » et « Merci ». « Bonjour », le tri en cours et les écrans d'incident gardent la vue de dessus en direct, qui suit le vrai mécanisme. Textes, humeurs de la mascotte et alternance Bonjour/Posez exportés (`kioskView`, `moodFor`, `artFor`, `useWelcomeSwap`) pour être partagés.
- Écran de la benne 3D (`ScreenCard.tsx`) : une vraie carte HTML de 1280×750 px, posée sur l'écran 3D par `CSS3DRenderer` (module de three.js, pas de nouvelle dépendance) : logo, titre, texte, mascotte, illustration animée, pastille du bac et confiance. Pendant le tri, l'écran joue l'animation « Tri ». Écran agrandi (1,5 m de large dans la scène) pour rester lisible. La carte ne capte pas la souris : la rotation autour de la benne marche toujours.
- Benne 3D plus vivante : au repos et sans geste depuis 6 s, la vue tourne lentement autour de la machine (s'arrête au premier glissement) ; à la fin d'un tri, une gerbe de feuilles vertes jaillit du bac. Les deux sont coupés si le mouvement réduit est demandé. Gerbe vérifiée en capture headless (cycle plastique injecté) ; la rotation au repos n'a pas été vue en direct.
- Benne 3D plus réaliste : plastique moulé verni avec un léger grain (matériaux physiques), métal poli, objectif de caméra brillant ; contre-jour froid et ombre de contact au sol ; porte de service sur la face avant (joint, quatre vis, serrure), aérations sur le côté, voyant vert qui respire au repos et clignote pendant un cycle, stries antidérapantes sur le socle, collier au pied du bras. Vérifié en capture headless.
- Habillage de la benne 3D (`Decals.tsx`) : sur la porte avant, un emblème (les deux feuilles du flyer dans une boucle de recyclage), « SmartWaste AI » et le slogan du flyer « L'écran accompagne. La machine trie. », à la place de « BENNE IA » et de la légende peinte (les bacs gardent leurs noms au fond). À la demande de l'utilisateur, la mascotte n'est que sur l'écran, avec sa bulle (« Trouvé ! », « Merci, au revoir ! »…), à droite d'elle quand une illustration occupe l'écran. Corrigé : une règle de la borne cachait toutes les mascottes sur un écran en portrait, elle ne vise plus que la borne. Les deux sont du HTML posé par la couche CSS3D, comme l'écran. Vue de départ tournée vers ce côté. Vérifié en capture headless.
- Mascotte plus expressive (borne, écran et flanc de la benne) : pendant l'analyse elle réfléchit (bulles de pensée), au résultat une ampoule s'allume au-dessus de sa tête (« Trouvé ! »), à la fin elle fait au revoir de la main en sautillant. Sur l'écran de la benne, une bulle dit sa phrase (« Bonjour ! », « Hmm… je réfléchis », « Trouvé ! », « Merci, au revoir ! », « Je ne le reconnais pas… »). Un objet non reconnu reste un cas `UNKNOWN` : il n'est pas mis dans « autres » (règle d'AGENTS.md). Vérifié en capture headless.
- Arrière de la benne : panneau de service, plaque signalétique, grille d'aération, câble d'alimentation jusqu'au sol.
- Bacs moulés : rebord roulé avec fente de préhension, fond plus sombre le long des parois (occlusion ambiante peinte), étiquette moulée dans le fond (texte ajusté à la largeur, plus de « PAPIER-CARTON » coupé). Vérifié sur rendu haute résolution.
- Limite connue : la couche CSS3D est dessinée au-dessus du canvas WebGL. `backface-visibility` n'y suffit pas (l'écran et le logo se voyaient à l'envers de dos) : à chaque image, le HTML d'une face qui ne regarde pas la caméra est masqué. Vérifié de dos et de face dans le navigateur ; vue de très près sur le côté, le bras peut passer derrière la carte au lieu de devant.
- Vérifié par captures Edge headless (le panneau du navigateur était masqué) avec des états injectés : borne aux 4 écrans illustrés en 1920×1080 et en portrait 768×1024 ; carte de la benne 3D aux 6 écrans (Posez, J'analyse, Papier-carton reconnu 88 %, Tri métal, Merci, objet non reconnu). Aucun débordement horizontal en 1920, 1280, 1024, 768 et 500 px. 37 tests backend, 1 + 16 frontend passés, build OK.

## Phase 2 — Photos réelles et données élargies (2026-12-09)

- `ai/capture.py` : cadre blanc sur l'image, seule la zone du plateau (`camera_crop`) est enregistrée. Une photo trop proche de la précédente (même dHash que la déduplication) est refusée à l'écran. Changer de classe démarre un nouvel objet.
- 167 photos prises (plastique 18, papier/carton 58, métal 60, autres 31). La déduplication en garde **28** : la plupart étaient le même objet sans bouger. Il faut des objets différents, ou le même objet retourné et déplacé.
- `prepare_dataset.py` : les photos réelles vont toutes en train, répétées 10 fois (`OWN_REPEAT`). Raccourci assumé : il n'existe donc **aucun jeu de test de photos réelles**. Trois sources publiques ajoutées : viola77data/recycling-dataset (Apache-2.0 déclarée), omasteam/waste-garbage-management-dataset (MIT déclarée), dmedhi/garbage-image-classification-detection (CC BY 4.0 déclarée). Assiettes jetables et gobelets ignorés (classe ambiguë).
- Affinage du modèle web sur les photos réelles (`train.py --from`, 6 époques) : version `smartwaste-cls-2-20261209-1626`, remplacée depuis (voir plus bas). Sur l'image réelle d'une orange, l'ancien modèle disait plastique à 99,9 %, l'affiné dit « autres » à 100 %. C'est un seul exemple, pas une mesure. Sauvegardes des deux modèles dans `ai/models/`.
- Les scores sur images web ne départagent pas les modèles : le découpage train/test change à chaque reconstruction, donc un ancien modèle a pu voir en entraînement des images du nouveau test. L'ancien modèle obtient même 0,925 sur le test du 9 décembre, contre 0,907 pour l'affiné.
- Nouveau dataset (6 sources + photos réelles) : 5 056 images par classe au plus, train 16 187, val 2 019, test 2 018. 32 239 doublons retirés. Cache des sources : 3,9 Go hors projet.
- Entraînement complet depuis `yolo26n-cls` sur ce dataset (30 époques, arrêt anticipé), en priorité basse pour ne pas affamer le serveur. Sans cette priorité, le flux caméra décrochait et deux faux cycles `paper_cardboard` ont été enregistrés à 17 h 49 et 17 h 50 (heure locale). Ils sont conservés dans `events`.
- Résultat : version `smartwaste-cls-3-20261209-2007` (sauvegarde du même nom dans `ai/models/`), **en service**, serveur redémarré. Sur tout le nouveau test (2 018 images) : 0,864 de précision, F1 macro 0,864 (plastique 0,818, papier-carton 0,893, métal 0,897, autres 0,845), 12,7 ms par image sur CPU.
- Sur ce même test, l'ancien modèle obtient 0,900 et l'affiné 0,894, mais ces chiffres sont gonflés : le nouveau découpage a placé en test des images des anciennes sources que ces modèles avaient vues en entraînement. Comparaison sans fuite : seulement les 383 images de test des trois sources ajoutées le 9 décembre, qu'aucun ancien modèle n'a vues :

| Modèle | Précision | F1 macro | F1 métal | F1 plastique |
|---|---|---|---|---|
| `smartwaste-cls-20261208-1622` (web) | 0,637 | 0,596 | 0,400 | 0,567 |
| `smartwaste-cls-2-20261209-1626` (affiné) | 0,642 | 0,616 | 0,506 | 0,521 |
| `smartwaste-cls-3-20261209-2007` (nouveau) | **0,747** | **0,722** | 0,612 | 0,650 |

  Le nouveau modèle a vu en entraînement d'autres images de ces trois sources, les anciens non : la comparaison mesure surtout l'apport des nouvelles données. Elle ne dit rien de la précision sur le vrai plateau, faute de jeu de test de photos réelles.

## Phase 2 — Boucle vision (validée sans objet réel)

`backend/app/vision.py` : caméra (webcam `"0"` ou URL ESP32-CAM) lue en continu avec reconnexion, détection de présence OpenCV, classification YOLO sur `frames_per_decision` images, puis `decide` et le cycle. Activée par `"camera"` dans `config/settings.json`, sinon désactivée et le backend n'importe ni OpenCV ni torch.

- Présence : différence avec le fond du plateau vide, sur une vignette floutée en niveaux de gris. Un déclenchement exige ensuite 8 images sans mouvement (main retirée). Le fond suit la dérive lente de la lumière seulement quand le plateau est vide.
- Anti-doublon : un objet déclenche une seule fois. Nouveau déclenchement seulement si le plateau redevient vide ou si l'objet est déplacé (cas `UNCERTAIN` repositionné). Pas de déclenchement tant que le cycle n'est pas `IDLE`.
- API : `/api/camera` (état), `/api/camera.mjpg` (flux), `POST /api/camera/calibrate` (fond = plateau vide, seulement en `IDLE`). Panneau caméra dans le dashboard.
- Tests : 7 tests vision. Dont la dérive de lumière, la main en mouvement, un seul déclenchement par objet, le réarmement après retrait ou déplacement, le blocage pendant un cycle, et la boucle complète avec une fausse caméra (objet laissé 3 s, résultat : 1 analyse, 1 événement).
- Essai réel : webcam 0 connectée, présence `empty`, flux MJPEG valide (JPEG `FFD8`), recalibrage accepté. Classifieur sur un checkpoint intermédiaire : format correct, environ 45 ms par image avec l'entraînement en parallèle. **Pas encore testé avec un vrai objet posé sous la caméra.**
- Caméra déplacée ou objectif masqué : si plus de 60 % de la vignette diffère du fond (`max_area=0.6`) pendant 30 images de suite (~3 s, `shift_frames`), l'état devient `shifted`, sans aucun déclenchement. Avant, l'état est `settling` (une main qui passe). Il redevient normal quand la vue revient (main retirée), sinon après « Enregistrer le plateau vide ». Alerte dédiée dans le dashboard. Tests : décalage de 2 px d'un plateau texturé (jamais de déclenchement, retour après recalibrage), objectif masqué puis libéré (un seul déclenchement ensuite). **Pas encore essayé avec la vraie caméra.**
- Seuils de présence (`diff=28`, `area=0.02`, `still_frames=8`, `max_area=0.6`) : valeurs de départ, à régler sur le vrai plateau. Un très gros objet couvrant plus de 60 % de la vue serait vu comme `shifted`.

## Phase 4 — ESP32-CAM, partie caméra (validée sur la vraie carte)

Firmware `firmware/esp32_cam/` compilé avec le core esp32 4.0.0 (35 % de la flash) et flashé sur l'ESP32-D0WD-V3 via esptool. `arduino-cli upload` échoue avec ce programmeur, la procédure qui marche est dans le README.

- Wi-Fi : la box est en WPA2/WPA3 mixte, 2,4 GHz canal 8. Premier essai en échec (raison `201` réseau introuvable, une fois `15`) avec la carte loin de la box. À 1–2 m : connexion OK, -58 à -63 dBm. Les identifiants de `secrets.h` ont été vérifiés identiques au profil Windows, par comparaison sans affichage.
- Mesuré : `/status` répond (`camera_ok`, PSRAM présente). Flux MJPEG à environ 14 images/s côté carte (112 images en 8 s, environ 12 Ko par image VGA), environ 11 images/s reçues par le backend.
- Le lecteur FFmpeg d'OpenCV bloque sur ce flux HTTP découpé en morceaux (1 seule image reçue). Le backend lit donc le MJPEG lui-même (`split_jpegs`). Découpage vérifié : 16 images sur 16, tailles identiques au `Content-Length`. Les avertissements libjpeg « premature end of data segment » viennent de l'OV2640, sans effet.
- Faux déclenchement trouvé et corrigé : le fond était pris pendant le réglage de l'exposition. Ajout d'une attente de 3 s après chaque (re)connexion. Ensuite : 20 s sans aucun faux déclenchement.
- Coupures du Wi-Fi de plus de 1 s : la tolérance passe à 2 s.

## Phase 4b — Servos : firmware, adaptateur backend, câblage (écrits, 2026-12-10 ; pas encore sur le matériel)

Matériel choisi : 2 × MG90S, chargeur USB 5 V 3 A, interrupteur MTS-102, breadboard, condensateurs 1000 µF et 470 µF (panier shop4makers : 128 DH). Commandé, pas encore reçu.

- Firmware : `POST /servo?id=&axis=&angle=` sur le port 80, ack JSON une fois le mouvement fini. Timer LEDC 1, canaux 2 et 3 via l'API IDF (la caméra garde le timer 0). Vitesse limitée à 120°/s. Aucune impulsion au démarrage. Refus si l'on tourne sans plateau à plat, si l'on incline vers un bac sans rotation connue, si l'angle sort des limites, ou si l'`id` contient d'autres caractères que `[A-Za-z0-9_-]`. `/status` donne les angles commandés.
- **Vérifié** : le firmware compile sans erreur ni nouvel avertissement avec le compilateur du core esp32 4.0.0 (commande de compilation reprise du dernier build). `arduino-cli.exe` est bloqué par une stratégie Windows de contrôle des applications : le build complet et le flash restent à faire.
- **Flashé le 2026-12-11** sur la vraie carte (esptool 5.3.1, COM4, bouton IO0 maintenu pendant la connexion), après un correctif : le builder Arduino du core 4.0.0 plaçait ses prototypes avant `struct Axis`, d'où une déclaration anticipée `struct Axis;`. Nouveau Wi-Fi dans `secrets.h`. Vérifié : `Hash of data verified`, démarrage `ready` (mDNS `smartwaste-cam.local`), `/status` → `camera_ok:true`, `servo_timer_ok:true`, `rssi` -65 dBm, `rotation`/`tilt` null. Compiler avec `--output-dir` hors du dépôt : seul `firmware/**/build/` est ignoré, et le binaire contient le mot de passe Wi-Fi.
- Câblage de la breadboard monté, alimentation mesurée à 5 V. ESP32-CAM alimentée par la breadboard : `/status` stable (uptime croissant). Premières commandes réelles acquittées : `tilt 90` puis `rotation 0` (`ok:true`), sans redémarrage de la carte. Le mouvement vu à l'œil n'est pas encore confirmé ; test du sens (A6) à faire.
- Boucle d'essai : 26 cycles (rotation 0-90-0, inclinaison 90-135-90) sans refus ni redémarrage à 120°/s. À la demande de l'utilisateur, `SERVO_SPEED_DEG_S` passe à 600 (vitesse max du MG90S) : reflashé et vérifié au démarrage, pas encore essayé sur la breadboard (risque : pic de courant et redémarrage de la carte). Après manipulation, nappe caméra à réinsérer (`camera_ok:false`, timeouts I2C), puis `camera_ok:true` et une image `/capture` valide. Adresse DHCP passée à 192.168.1.8 ; mDNS inchangé.
- Premier essai en mode `hardware` avec le site (2026-12-11) : objet classé `metal` (0,846), puis `rotation command timeout` et passage en ERROR sans nouvelle tentative, comme prévu. Flux UXGA à 0,3-0,8 image/s. `config/settings.json` est en mode `hardware` sur le PC relié à la carte seulement ; la version du dépôt reste en `simulation`. Les tests forcent `simulation` : ils ne pilotent jamais la vraie carte.
- Caméra remise en VGA et carte reflashée sur le Wi-Fi de la maison (192.168.1.56) : `camera_ok:true`, mais **problème non résolu** : 1,5 image/s (22 images en 15 s) à -66 dBm et jusqu'à 4,9 s de réponse aux commandes servo pendant le flux (limite 5 s), contre environ 14 images/s en phase 4 avec la même résolution. Ping carte 60 ms en moyenne, 221 ms au maximum ; sans flux, `/status` répond en 0,1 à 0,65 s. La résolution seule n'explique donc pas le délai ; piste : liaison radio (position, antenne). À remesurer près de la box.
- **Non vérifié** : impulsions réelles, sens de rotation, coexistence avec le flux caméra, chutes de tension. Tout cela se vérifie avec les servos.
- Backend : `app/hardware.py` (`HttpActuators`, stdlib `urllib` dans un thread, donc aucune dépendance). Une panne réseau ou une réponse invalide devient un refus (`ok: false`), donc ERROR sans nouvelle tentative. `actuators_url` est obligatoire en mode `hardware`. Au démarrage en mode `hardware`, le backend remet le plateau à zéro (inclinaison 90°, puis rotation 0°) ; si la carte ne répond pas, il reste en ERROR jusqu'au reset manuel. Les routes `/api/simulate/*` répondent 409 en mode `hardware`.
- `.\scripts\test.ps1` : **42 tests backend et 16 tests frontend passés**. 6 nouveaux tests utilisent un faux ESP32 qui applique les mêmes refus que le firmware : remise à zéro au démarrage dans le bon ordre, cycle plastique complet par HTTP (événement `hardware`, `command_ack`), carte redémarrée qui refuse la rotation (ERROR, une seule commande, pas de nouvelle tentative, puis reset), carte injoignable au démarrage (ERROR), réponse non JSON, `actuators_url` manquant.
- Documentation : `docs/materiel/CABLAGE.md` + `cablage.svg` (schéma, ordre de mise sous tension, tests à la main) et `docs/materiel/MECANIQUE.md` (conception, couple, calibration). `mecanique.svg` montre le premier concept à roulement, abandonné.

## Phase 4c — Guide de fabrication du mécanisme (écrit le 2026-12-10, version 2 allégée le 2026-12-11 ; rien n'est encore construit)

`docs/materiel/fabrication/guide.pdf` (21 pages A4, source `guide.html`) : pièces et achats avec solutions de repli, principe, vue éclatée numérotée 1 à 18, coupe cotée, épaisseurs et plan de découpe des pièces mobiles en contreplaqué 5 mm (plaque de 290 × 260, `decoupe-bois.svg`), 4 gabarits 1:1, breadboard trou par trou, Phase A (électronique et test du sens), Phase B (8 étapes de montage), Phase C (réglage, dépannage).

- Conception : plateau tournant sur 4 patins PTFE (le servo ne porte pas le poids), unité basculante sur deux montants, axe à 95 mm, pivot M3, câble d'inclinaison par un trou Ø 10 et une fente en arc (rotation limitée à 135°). Cotes dans `dims.json`, plans générés par `make_drawings.py`, modèle 3D `modele3d.html`, rendus dans `img/`.
- Fiche câblage `docs/materiel/fabrication/cablage.pdf` (3 pages A4 : plan de breadboard, tableau des fils et A1–A4, A5–A7), imprimée depuis `guide.html?only=cablage`. Numéros de colonne 8, 9, 16 et 22 du plan de breadboard redessinés au-dessus des fils. Vérifié : 3 pages A4, aucune page qui déborde, 0 image cassée ; `guide.pdf` réexporté (21 pages).
- Dossier menuisier `docs/materiel/fabrication/menuisier.pdf` (7 pages A4) : fiche de débit avec les usinages, collages qu'il fait (colonne sur socle, plateau basculant), pièces livrées séparées, fente A/B à cocher, gabarits 1:1. Vérifié : 7 pages A4, aucune page qui déborde, 0 image cassée.
- Version 2, allégée : plus de butées (6 pièces en moins), plateau tournant à coins droits. Le plateau tournant sert de fin de course : le bout du plateau basculant s'y pose à 63,8° de penche, au-delà des 60° permis par le firmware (30–150). La limite du firmware reste donc bonne telle quelle.
- **Vérifié** : les 3 générateurs tournent sans erreur ; `make_drawings.py` calcule l'angle de fin de course et refuse moins de 62° ; rendus 3D à 60° (le plateau passe) et 66° (il traverse le plateau tournant) ; chaque rendu 3D et chaque plan a été relu sur capture (étiquettes lisibles, pas de chevauchement) ; le plan de découpe vérifie lui-même qu'aucune pièce ne déborde ni n'en chevauche une autre ; le PDF fait 21 pages, toutes en A4 (MediaBox 594,96 × 841,92 pt), et les gabarits y sont posés à 210 mm de large, donc à l'échelle 1:1 si l'on imprime en « Taille réelle ».
- **Non vérifié** : aucune pièce découpée ni montée ; le sens de rotation du servo (donc la fente A ou B) se décide au test A6 ; l'échelle sur papier se contrôle avec le carré de 50 mm du gabarit 1.

## Phase 3h — Nouveau design du site par le second développeur (fusionné dans `master` le 2026-12-12)

Branche `ameliorations-site` : menu latéral commun (`Shell.tsx`), résumé en tête de la supervision, graphiques refaits (`charts.tsx`), thème sombre par défaut, page `#/blueprint`, estimation du CO₂ (`impact.ts`).

- Corrigé avant la fusion : le CO₂ comptait les tris simulés (3,8 kg affichés pour zéro tri réel) ; il ne lit plus que les événements `hardware`. La borne ne cite plus l'ADEME pour une masse que nous supposons. Deux animations portaient le même nom qu'une autre (`ring`, `sweep`) : renommées, et un test refuse les doublons.
- Vérifié : 42 tests backend, 23 tests frontend, build, captures de la supervision et de l'écran « Merci ! » en simulation.
- Corrigé après la fusion : deux requêtes simultanées sur `/api/stats` renvoyaient parfois une erreur 500 (une seule connexion SQLite partagée par tous les threads, `backend/app/db.py`). Un verrou protège maintenant chaque accès ; `backend/tests/test_db.py` échoue sans lui. Vérifié : 43 tests backend, 600 requêtes simultanées sur le site lancé, toutes justes.
- **Non vérifié** : les chiffres ADEME dans le rapport source, le site sur un vrai téléphone (supervision vue en 375 px seulement, sans débordement), la version fusionnée avec la vraie carte. La page `#/blueprint` montre l'ancien mécanisme en bois, pas les pièces à imprimer en 3D.

## Pas encore fait

- Essai de la boucle avec de vrais déchets sous la caméra, puis réglage des seuils.
- Servos sur le vrai matériel : flasher le firmware, câbler, mesurer, calibrer (Phase 4b, code prêt).
- Configuration modifiable depuis le dashboard, test individuel des actionneurs depuis le dashboard (en attendant : `POST /servo` à la main, voir `docs/materiel/CABLAGE.md`), authentification admin. L'API écoute seulement sur 127.0.0.1 tant que l'admin n'est pas protégé, donc une tablette ne peut pas encore afficher le kiosque à distance.
- Pas de scripts séparés pour le mode matériel : le mode se choisit dans `config/settings.json`. Ctrl+C arrête `start.ps1`.

## Objectifs chiffrés (cibles, pas des résultats)

| Mesure | Cible initiale |
|---|---|
| Accuracy (jeu de test, images du vrai plateau) | ≥ 90 % |
| F1 macro, recall par classe | ≥ 0,88, aucune classe < 0,80 |
| Inférence CPU par image | < 50 ms |
| Cycle complet (dépôt → retour) | < 6 s |
| Doublons sur 100 cycles | 0 |
| Endurance simulation | 500 cycles sans erreur |

## Risques

1. **Projet dans OneDrive** : synchronisation de `.venv`, du dataset et de `node_modules`, avec lenteurs et verrous de fichiers. Recommandation : déplacer le projet vers `C:\dev\SmartWaste-AI`.
2. Dataset : l'écart entre les images web et le vrai plateau est le principal risque de précision. Il faut photographier le vrai plateau.
3. ESP32-CAM : chutes de tension avec les servos (alimentation séparée), conflit du timer LEDC avec la caméra, latence du flux Wi-Fi.
4. Pas de retour de position sur les servos : la position affichée est la position commandée, pas mesurée.
5. Ancien modèle (93,3 %, biais plastique) : historique, non réutilisé sans audit.

## Prochaine étape

1. Créer un jeu de test de photos réelles jamais vues à l'entraînement (objets différents de ceux de `ai/datasets/own/`). C'est la seule mesure qui compte pour la borne.
2. Essai réel sur la borne : un dépôt par classe avec la main, regarder les écrans animés sur la vraie tablette, vérifier qu'aucun « Tri en pause » n'apparaît, pousser la caméra pour voir `shifted`.
3. Flasher le firmware : servos (committé) et UXGA (copie de travail, non committée). Bouton IO0 + RST à faire par l'utilisateur.
4. À la réception du matériel : suivre `docs/materiel/fabrication/guide.pdf`, version 2 allégée (découpe, Phase A câblage et test du sens, Phase B montage, Phase C calibration).
