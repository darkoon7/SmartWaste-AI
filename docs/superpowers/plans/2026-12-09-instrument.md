# Direction « Instrument » : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** appliquer la direction A à la borne et au dashboard : écrans honnêtes, exemples d'objets, annotations du
jumeau, robustesse, tokens en couches.

**Architecture :** toute décision d'affichage reste dans `frontend/src/model.ts`, en fonctions pures testées par
vitest. Les composants (`Kiosk.tsx`, `Twin.tsx`) ne font que rendre. Le style vit dans `styles.css`, en tokens.

**Tech stack :** React 19, Vite, TypeScript, CSS pur, lucide-react, Geist auto-hébergée. Tests : vitest (logique
pure, sans DOM), pytest pour le backend.

**Spec :** `docs/superpowers/specs/2026-12-09-instrument-design.md`

## Global Constraints

- Aucune nouvelle dépendance npm ni Python.
- Textes de l'interface en français, sans point d'exclamation, chiffres mesurés seulement (voix : précise, calme, honnête).
- Code et identifiants en anglais.
- `UNKNOWN` n'est jamais converti en `other` ; un cas incertain ne fait jamais bouger le plateau (rien à changer, ne pas casser).
- Aucun état ni chiffre affiché qui ne vienne du backend.
- Contraste du texte ≥ 4,5:1 en clair et en sombre ; focus visible ; `prefers-reduced-motion` respecté.
- Palette, typo (Geist) et accent bleu inchangés.
- Tests : `cd frontend; npm test` (vitest) et `.\scripts\test.ps1` (suite complète). Build : `cd frontend; npm run build`.

## Review Focus

1. Un cycle en cours avec un objet sur le plateau : la présence vaut `occupied` ou `settling` pendant `ANALYZING`.
   La borne doit afficher l'écran du cycle, jamais « Retirez l'objet ». Test en tâche 2.
2. Les états transitoires de la caméra (`starting`, `warming_up`, `settling`, `ready`) au repos : la borne reste sur
   l'accueil, sans clignoter vers un avertissement. Test en tâche 2.
3. Caméra désactivée (`enabled: false`, mode simulation sans caméra) : accueil normal. Test en tâche 2.
4. `ERROR` avec la caméra coupée : l'écran d'erreur l'emporte. Test en tâche 2.
5. Inclinaison sous la position de repos (bac côté ouest) : l'annotation affiche un angle positif. Test en tâche 4.

---

### Task 1: Tokens en trois couches, rendu identique

**Files:**
- Modify: `frontend/src/styles.css:1-80` (bloc `:root` et thèmes)
- Modify: `frontend/src/theme.ts` (`applyTheme`)
- Test: `frontend/src/model.test.ts` n'est pas concerné ; la preuve est une comparaison de styles calculés.

**Interfaces:**
- Produces : tokens sémantiques inchangés de nom (`--bg`, `--surface`, `--surface-2`, `--line`, `--line-strong`,
  `--text`, `--text-2`, `--text-3`, `--accent`, `--on-accent`, `--focus`, `--ok`, `--warn`, `--danger`, `--info`,
  `--bin-*`, `--font`, `--r-sm`, `--r-md`, `--r-lg`, `--ease`). Nouveaux : `--r-xl: 14px`, `--r-pill: 999px`,
  `--dur-fast: 150ms`, `--dur: 300ms`, `--dur-slow: 500ms`, `--dur-move: 750ms`, `--z-head: 10`,
  `--space-1..8` (4, 8, 12, 16, 24, 32, 48, 64 px). `--on-bin: #1d1d1f` remplace les `#1d1d1f` codés en dur sur les
  pastilles de bac.

- [ ] **Step 1: Capturer les styles calculés avant le changement.** Build, servir, puis dans le navigateur
  (dashboard `#/` et borne `#/kiosk`, thème clair puis sombre) exécuter :
  ```js
  JSON.stringify([...document.querySelectorAll("body *")].map(e => { const s = getComputedStyle(e);
    return [e.tagName, e.className.baseVal ?? e.className, s.color, s.backgroundColor, s.borderColor, s.borderRadius,
      s.fill, s.stroke, s.fontSize, s.fontWeight, s.zIndex, s.transitionDuration]; }))
  ```
  Enregistrer les 4 sorties dans le scratchpad.
- [ ] **Step 2: Réécrire `:root`.** Couche 1 : primitifs nommés par valeur (`--gray-50: #f5f5f7`, …, `--blue-600:
  #0071e3`, `--blue-400: #2997ff`, etc.). Couche 2 : sémantiques qui pointent vers les primitifs, un bloc clair
  et un seul bloc sombre `:root[data-theme="dark"]`. Couche 3 : jetons de composants (`--on-bin`, `--z-head`).
  Supprimer le bloc dupliqué `@media (prefers-color-scheme: dark)`. Documenter en commentaire les points de rupture
  utilisés (1100, 720, 480 px), car les variables ne marchent pas dans `@media`.
- [ ] **Step 3: `applyTheme("system")` résout le thème.** Il pose `data-theme` d'après
  `matchMedia("(prefers-color-scheme: dark)")` et suit ses changements (un seul écouteur, retiré quand la
  préférence n'est plus « system »). Le bouton de thème garde ses trois positions.
- [ ] **Step 4: Remplacer les littéraux répétés** par les tokens : rayons 14px et 999px, durées 150/300/500/750 ms,
  `z-index: 10`, `#1d1d1f` sur les pastilles et numéros de bac.
- [ ] **Step 5: Vérifier.** `npm run build`, recharger, refaire les 4 captures du Step 1, comparer.
  Attendu : identiques. Seule différence acceptée : aucune.
- [ ] **Step 6: Commit.** `git add frontend/src/styles.css frontend/src/theme.ts docs/` puis
  `refactor(ui): three-layer design tokens, one dark palette`.

### Task 2: Écrans honnêtes de la borne

**Files:**
- Modify: `frontend/src/model.ts` (`Screen`, `screenFor`)
- Modify: `frontend/src/Kiosk.tsx` (vues)
- Test: `frontend/src/model.test.ts`

**Interfaces:**
- Produces : `type Screen` gagne `"occupied" | "shifted" | "camera"`.
  `screenFor(state: string, camera?: CameraInfo | null): Screen`. Les appels existants à un argument restent valides.

- [ ] **Step 1: Test qui échoue.**
  ```ts
  it("tells the public why nothing happens while the machine is idle", () => {
    const cam = (presence: string, connected = true) => ({ enabled: true, connected, presence });
    expect(screenFor("IDLE", cam("occupied"))).toBe("occupied");
    expect(screenFor("IDLE", cam("shifted"))).toBe("shifted");
    expect(screenFor("IDLE", cam("empty", false))).toBe("camera");
    expect(screenFor("IDLE", cam("camera_offline"))).toBe("camera");
    for (const p of ["empty", "starting", "warming_up", "settling", "ready"]) expect(screenFor("IDLE", cam(p))).toBe("welcome");
    expect(screenFor("IDLE", { enabled: false, presence: "occupied" })).toBe("welcome");
    expect(screenFor("IDLE", null)).toBe("welcome");
  });
  it("never lets the camera hide a running cycle or an error", () => {
    expect(screenFor("ANALYZING", { enabled: true, connected: true, presence: "occupied" })).toBe("analyzing");
    expect(screenFor("ERROR", { enabled: true, connected: false })).toBe("error");
  });
  ```
- [ ] **Step 2:** `cd frontend; npx vitest run src/model.test.ts`. Attendu : FAIL sur `"occupied"`.
- [ ] **Step 3: Implémenter.** La caméra ne compte que si `state === "IDLE"` et `camera?.enabled`. Ordre :
  `camera` (si `!isLive(camera)`), puis `shifted`, puis `occupied`, sinon `welcome`.
- [ ] **Step 4: Vues de `Kiosk.tsx`** (passer `camera` à `screenFor`). Textes exacts :
  - `occupied` : icône `Hand`, « Retirez l'objet », « Il a déjà été analysé. Retirez-le pour un nouveau dépôt. », ton `warn`.
  - `shifted` : icône `ScanEye`, « Tri en pause », « La caméra ne voit plus le plateau comme prévu. Un responsable va la recaler. », ton `warn`.
  - `camera` : icône `CameraOff`, « Tri en pause », « La caméra ne répond plus. Reconnexion automatique, le plateau reste immobile. », ton `warn`.
- [ ] **Step 5:** `npx vitest run` : PASS. `npm run build` : sans erreur.
- [ ] **Step 6: Commit** `feat(kiosk): explain occupied plate, moved or lost camera`.

### Task 3: Exemples d'objets sous chaque bac

**Files:**
- Modify: `frontend/src/model.ts` (`CATEGORY`)
- Modify: `frontend/src/Kiosk.tsx` (liste `.kiosk-bins`)
- Modify: `frontend/src/styles.css` (`.kiosk-bins`)
- Test: `frontend/src/model.test.ts`

**Interfaces:**
- Produces : `CATEGORY[c].examples: string`.

- [ ] **Step 1: Test qui échoue.**
  ```ts
  it("names two or three everyday objects per bin", () => {
    for (const c of ORDER) {
      const n = CATEGORY[c].examples.split(", ").length;
      expect(n).toBeGreaterThanOrEqual(2); expect(n).toBeLessThanOrEqual(3);
    }
  });
  ```
- [ ] **Step 2:** `npx vitest run src/model.test.ts` : FAIL (`examples` indéfini).
- [ ] **Step 3: Valeurs.** plastic : « Bouteilles, pots, films » ; paper_cardboard : « Journaux, cartons,
  enveloppes » ; metal : « Canettes, conserves, capsules » ; other : « Restes de repas, mouchoirs, vaisselle cassée ».
- [ ] **Step 4: Rendu.** Dans chaque `li`, sous le nom, un `<small>` avec `examples` (couleur `--text-2`, 14 px,
  pas de troncature). Le `li` passe en deux lignes ; hauteur mini 72 px conservée. À 375 px, grille 2×2 existante.
- [ ] **Step 5:** tests PASS, build OK.
- [ ] **Step 6: Commit** `feat(kiosk): everyday examples under each bin`.

### Task 4: Annotation du mouvement et apparition du numéro

**Files:**
- Modify: `frontend/src/model.ts` (nouvelle fonction)
- Modify: `frontend/src/Twin.tsx` (groupe d'annotation)
- Modify: `frontend/src/styles.css` (`.twin-note`, `@keyframes settle`)
- Test: `frontend/src/model.test.ts`

**Interfaces:**
- Consumes : `displayPose(s, home)`.
- Produces : `moveNote(s: SystemState, home: Pose): string | null`.

- [ ] **Step 1: Test qui échoue.**
  ```ts
  it("annotates only the moves the plate is making", () => {
    const home = { rotation: 0, tilt: 90 };
    const at = (state: string, target?: Pose) => ({ state, position: home, target });
    expect(moveNote(at("ROTATING", { rotation: 180, tilt: 45 }), home)).toBe("Rotation 180°");
    expect(moveNote(at("TILTING", { rotation: 180, tilt: 45 }), home)).toBe("Inclinaison 45°");
    expect(moveNote(at("TILTING", { rotation: 0, tilt: 135 }), home)).toBe("Inclinaison 45°");
    expect(moveNote(at("RETURNING"), home)).toBe("Retour à l'horizontale");
    expect(moveNote(at("IDLE"), home)).toBeNull();
    expect(moveNote(at("UNCERTAIN"), home)).toBeNull();
  });
  ```
- [ ] **Step 2:** FAIL (`moveNote` non exporté).
- [ ] **Step 3: Implémenter** à partir de `displayPose`, angles arrondis, inclinaison en valeur absolue par rapport à `home.tilt`.
- [ ] **Step 4: Rendu SVG.** Quand `moveNote` n'est pas nul : trait coudé fin (1,5) de (42, -42) à (70, -138) puis
  horizontal jusqu'à 186, texte aligné à droite au-dessus, 20 px, poids 600, couleur `--text`, `aria-hidden`
  (le `aria-label` du SVG décrit déjà la pose). Apparition en fondu 150 ms.
- [ ] **Step 5: Numéro du bac.** `@keyframes settle` passe de `translateY(16px)` à `scale(0.92)`, opacité 0 vers 1,
  700 ms, `var(--ease)`. Le bloc `prefers-reduced-motion` existant l'annule déjà.
- [ ] **Step 6:** tests PASS, build OK.
- [ ] **Step 7: Commit** `feat(twin): annotate rotation and tilt, settle the bin number`.

### Task 5: Robustesse et chrome du document

**Files:**
- Create: `frontend/src/ErrorBoundary.tsx`
- Modify: `frontend/src/main.tsx`
- Create: `frontend/public/favicon.svg`
- Modify: `frontend/index.html`

**Interfaces:**
- Produces : `class ErrorBoundary extends Component<{ kiosk: boolean; children: ReactNode }>`.

- [ ] **Step 1: `ErrorBoundary`.** Classe React (`getDerivedStateFromError`, `componentDidCatch` qui fait
  `console.error`). Rendu d'erreur avec `Message` de `ui.tsx`, icône `OctagonAlert`, ton `danger` :
  borne : « Affichage interrompu », « La borne redémarre dans quelques secondes. », puis `location.reload()` après
  10 s ; dashboard : « Affichage interrompu », « Rechargez la page. Les données enregistrées ne sont pas touchées. »
  et un `Button` « Recharger ».
- [ ] **Step 2:** `main.tsx` enveloppe `<Kiosk />` et `<Dashboard />` avec `kiosk` vrai ou faux.
- [ ] **Step 3: Favicon.** `public/favicon.svg` reprend `Logo.tsx` avec les couleurs claires en dur (le SVG
  d'onglet ne lit pas les variables CSS). `index.html` : `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`
  et `<meta name="description" content="Borne de tri des déchets par vision : plastique, papier et carton, métal, autres.">`.
- [ ] **Step 4: Vérifier.** Ajouter temporairement `throw new Error("test")` dans `Recent` (Dashboard.tsx), build,
  constater l'écran d'erreur et le bouton ; puis dans `Kiosk`, constater le rechargement après 10 s. Retirer le
  `throw`, rebuild. `GET /favicon.svg` renvoie 200 et `image/svg+xml`.
- [ ] **Step 5: Commit** `feat(ui): error boundary, favicon, page description`.

### Task 6: Vérification, revue, docs

**Files:**
- Modify: `PROJECT_STATUS.md`, `README.md` (section interface)

- [ ] **Step 1: Suite complète.** `.\scripts\test.ps1` : tous verts. `npm run build` : sans erreur ni avertissement TypeScript.
- [ ] **Step 2: Parcours réel.** Serveur en marche, dépôt simulé de chaque catégorie, captures de la borne et du
  dashboard à 1440, 768 et 375 px, en clair et en sombre (12 captures), plus 320 px pour la borne. Console sans
  erreur. Contrôler : texte non coupé, numéro du bac, annotation, exemples lisibles, focus visible au clavier.
- [ ] **Step 3: Revue de code** (skill `engineering:code-review`) sur le diff des tâches 1 à 5 ; corriger ce qui est confirmé.
- [ ] **Step 4: Docs.** `PROJECT_STATUS.md` : ce qui est fait et vérifié. `README.md` : direction Instrument, tokens,
  comment lancer et tester l'interface.
- [ ] **Step 5: Commit** `docs: instrument direction status`.
