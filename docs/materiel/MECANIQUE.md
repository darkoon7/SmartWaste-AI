# Mécanique : plateau tournant et basculant

**Pour construire, suis le guide pas à pas : [fabrication/guide.pdf](fabrication/guide.pdf)** (source : `fabrication/guide.html`). Il contient la liste des pièces, la vue éclatée, la coupe cotée, 4 gabarits à l'échelle 1:1, le câblage de la breadboard trou par trou, les 8 étapes de montage et le réglage.

**Pour faire couper le bois par un menuisier : [fabrication/menuisier.pdf](fabrication/menuisier.pdf)** (7 pages : fiche de débit avec les perçages, ce qu'il colle et ce qu'il livre en pièces, vue d'ensemble, les 4 gabarits).

![Vue d'ensemble](fabrication/img/overview.jpg)

## Principe

Quatre bacs fixes sont posés en quadrants. Le plateau tourne d'abord vers la diagonale du bac, puis penche d'un côté ou de l'autre.

| Bac | Rotation | Inclinaison |
|---|---|---|
| Métal | 45° | 135° |
| Papier-carton | 45° | 45° |
| Plastique | 135° | 135° |
| Autres | 135° | 45° |
| Repos | 0° | 90° (à plat) |

Ces angles viennent de `config/settings.json` et seront recalés sur la vraie machine. Un cycle suit toujours cet ordre : rotation, inclinaison, pause, retour à plat, retour à 0°. Le plateau revient à plat avant chaque rotation, et le firmware refuse lui aussi une rotation tant que le plateau n'est pas à plat.

## Conception retenue

- **Colonne** de 90 × 90 × 150 mm sur un socle de 400 × 400 mm. La platine (90 × 90) porte le servo de rotation par ses oreilles, axe au centre.
- **Le servo de rotation ne porte pas le poids.** Le plateau tournant (100 × 160) glisse sur 4 patins PTFE collés sur des plots. Le dessus des patins est au niveau du dessus du palonnier croix, qui est collé sous le plateau tournant et vissé sur l'axe. Le roulement « lazy susan » du premier concept est abandonné.
- **Unité basculante.** Deux montants de 40 × 115 sont collés sur le plateau tournant, à 115 mm l'un de l'autre. L'axe d'inclinaison passe 95 mm au-dessus du plateau tournant. Le servo d'inclinaison est vissé dans le montant servo ; son palonnier double est collé et vissé sur le rebord du plateau basculant (90 × 200, rebords de 25). De l'autre côté, un boulon M3 × 25 sert de pivot.
- **Fin de course sans butée.** Vers 64° de penche, le bout du plateau basculant se pose sur le plateau tournant (calculé et vérifié par `make_drawings.py`). Le firmware limite l'inclinaison à 30–150, soit 60° de penche. Garde 40° à 140° en usage.
- **Câble du servo d'inclinaison.** Il passe par un trou Ø 10 du plateau tournant, puis par une fente en arc dans la platine (rayon 22, de 45° à 180°), puis sort par l'encoche du mur B. La rotation ne dépasse jamais 135°. Le sens de la fente (A ou B) dépend du sens de rotation du servo : c'est le test A6 du guide.
- **Caméra sur potence fixe**, 25–30 cm au-dessus du plateau, sans contact avec la partie tournante. Pas encore dessinée.
- **Surface du plateau.** Lisse pour que le déchet glisse, unie et mate pour que la détection de présence voie bien l'objet.

## Fichiers

| Fichier | Rôle |
|---|---|
| `fabrication/dims.json` | Toutes les cotes, source unique |
| `fabrication/make_drawings.py` | Génère les gabarits, la coupe, le plan de breadboard et le plan de découpe du bois (`decoupe-bois.svg`) en SVG (`python fabrication/make_drawings.py`) |
| `fabrication/menuisier.html`, `menuisier.pdf` | Dossier pour le menuisier ; même style que le guide (`print.css`) |
| `fabrication/modele3d.html` | Modèle 3D (three.js). Servir le dépôt en HTTP, puis `?v=overview`, `motion`, `exploded&g=base`, `exploded&g=tilt`, `rot`, `tilt`, `pivot` ou `step&n=1` à `8` ; `&ui=1.5` grossit les étiquettes ; `motion&tilt=60` montre une autre inclinaison |
| `fabrication/img/` | Rendus JPEG du modèle 3D utilisés par le guide |
| `fabrication/guide.html`, `guide.pdf` | Le guide de fabrication (PDF imprimé depuis Edge, A4, gabarits à 100 %) |
| `fabrication/cablage.pdf` | Les 3 pages de câblage du guide seules : `guide.html?only=cablage` ne garde que les pages marquées `data-part="cablage"` |

`mecanique.svg` montre le premier concept (roulement lazy susan) : il n'est plus à jour.

## Couple

- **Inclinaison** : un MG90 donne environ 2,2 kg·cm. Penché à 45°, un déchet au bout du plateau agit à 10 cm × cos 45° ≈ 7 cm de l'axe. Avec une marge ×2, la limite est d'environ **150 g**. Une canette pèse environ 15 g, une bouteille vide 25 g, un carton 10 à 50 g.
- **Rotation** : les patins portent le poids ; le servo ne lutte que contre le frottement et l'inertie.
- **Si c'est trop faible** : passe au MG996R. Le câblage et le code ne changent pas, mais il faut alors une alimentation 5 V 4 A, car un MG996R bloqué tire environ 2,5 A. Les gabarits, eux, sont à refaire : le MG996R est plus gros.

## Calibration

Voir la Phase C du guide. En résumé : backend arrêté, commandes à la main (voir [CABLAGE.md](CABLAGE.md#tester-les-servos-sans-le-backend)), rotation entre 0° et 135°, inclinaison entre 40° et 140°, puis report des angles dans `config/settings.json` (`home`, `bins`) et 20 cycles par bac en mode matériel.
