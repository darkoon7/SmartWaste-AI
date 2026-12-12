// #/blueprint: a 78-second blueprint film of the turn-and-tilt mechanism. Dimensions come from the fabrication
// guide (version 2: socle, colonne, platine, plateau tournant, montants, plateau basculant), bin angles from
// /api/config. The intro shows the exported 3D machine (public/blueprint/smartwaste-benne.glb) as on the website,
// on the dark site background, and turns into the blueprint as the camera zooms in.
// Every frame is a pure function of time: `#/blueprint?record` exposes window.__blueprint.seek(t) so a recorder
// can capture it frame by frame. Units: decimetres, y up; a screen direction d sits at (cos d, 0, sin d).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { api } from "./api";
import { CATEGORY, type Category, type Config, dropDirection, ORDER } from "./model";

export const DURATION = 78;
type Pose = { rotation: number; tilt: number };
const FALLBACK: Pick<Config, "home" | "bins"> = {
  home: { rotation: 0, tilt: 90 },
  bins: { plastic: { rotation: 135, tilt: 135 }, paper_cardboard: { rotation: 45, tilt: 45 },
    metal: { rotation: 45, tilt: 135 }, other: { rotation: 135, tilt: 45 } },
};

// Blueprint palette: one paper colour, one ink, one highlight; bin colours only on the bins.
const PAPER = "#0e3866";
const FILL = "#103d6d";
const FILL_HI = "#18548f";
const INK = "#e8f1ff";
const INK_2 = "#a9c2e2";
const HI = "#8be4ff";
const LEAF = "#7be08a";
const WARN = "#ffbf5e";
const BIN_INK: Record<Category, string> = { plastic: "#6fa9ff", paper_cardboard: "#e6a65c", metal: "#ffd94d", other: "#c3cad6" };
const FONT = "'Geist Variable', ui-sans-serif, system-ui, sans-serif";

const AXIS_Y = 2.7; // tilt axis: 270 mm above the socle, 95 mm above the plateau tournant
const TRAY_TOP = 2.63; // top of the tray floor (fond)
const CAM_Y = 5.3; // camera, 25-30 cm above the plate

// ---------- time helpers ----------
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const sm = (t: number, a: number, b: number) => ease(seg(t, a, b));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Visible from a to b, fading `f` seconds at each end. */
const win = (t: number, a: number, b: number, f = 0.45) => Math.min(seg(t, a, a + f), 1 - seg(t, b - f, b));
/** Piecewise value through [time, value] keys, eased between neighbours, held outside. */
function keys(t: number, k: [number, number][]) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) return lerp(k[i - 1][1], k[i][1], sm(t, k[i - 1][0], k[i][0]));
  return k[k.length - 1][1];
}

// ---------- timeline ----------
type Bins = Config["bins"];
function poseAt(t: number, bins: Bins, home: Pose): Pose {
  const m = bins.metal;
  const rotation = keys(t, [[33, home.rotation], [35, 0], [36.5, 45], [37.6, 45], [39.4, 135], [40.6, 135], [42.2, 0],
    [58.5, 0], [60.5, m.rotation], [64.3, m.rotation], [66.3, home.rotation]]);
  const tilt = keys(t, [[43, home.tilt], [44.5, home.tilt], [46, 45], [46.8, 45], [48.2, 90], [49.8, 135], [50.6, 135], [52.2, 90],
    [60.5, home.tilt], [62, m.tilt], [62.8, m.tilt], [64.3, home.tilt]]);
  return { rotation, tilt };
}
const SCENES: [number, string][] = [[0, "1/8"], [7, "2/8"], [13, "3/8"], [25, "4/8"], [33, "5/8"], [43, "6/8"], [53, "7/8"], [70, "8/8"]];
type Cap = [number, number, string, string];
const CAPTIONS: Cap[] = [
  [0.8, 7.9, "SmartWaste AI", "La poubelle qui trie toute seule. Voici comment elle bouge."],
  [8.8, 13.3, "Deux mouvements, toujours dans cet ordre", "Le plateau tourne vers le bon bac, puis il penche pour y verser le déchet."],
  [13.4, 24.8, "Vue éclatée", "Toutes les pièces du mécanisme, numérotées comme dans le guide de fabrication."],
  [25.4, 32.8, "Les cotes", "En millimètres, depuis le dessus du socle. L'axe d'inclinaison passe 95 mm au-dessus du plateau tournant."],
  [33.4, 42.8, "1 · La rotation", "Le servo 5 fait tourner le plateau 9 de 0 à 135°. Le plateau glisse sur 4 patins : le servo ne porte pas le poids."],
  [43.4, 52.8, "2 · L'inclinaison", "Le servo 13 penche le plateau basculant de 45° d'un côté ou de l'autre. En face, un boulon M3 sert de pivot."],
  [53.4, 56.2, "Un cycle · la détection", "La caméra, au-dessus du plateau, voit qu'un objet vient d'être posé."],
  [56.2, 58.6, "Un cycle · le classement", "L'IA décide sur plusieurs images. Ici, du métal."],
  [58.6, 62.9, "Un cycle · tourner, puis pencher", "Rotation 45°, puis inclinaison 135° : le déchet glisse dans le bac Métal."],
  [62.9, 66.4, "Un cycle · le retour", "Pause de 0,8 s, retour à plat, puis retour à 0°. Le plateau est toujours à plat avant de tourner."],
  [66.4, 69.9, "Et si l'IA doute ?", "Sous le seuil de confiance de 60 %, le plateau ne bouge pas : rien n'est mal trié."],
  [70.4, 74.6, "Les règles du mécanisme", ""],
];
const RULES = [
  "Le plateau revient à plat avant chaque rotation.",
  "Rotation entre 0 et 135°, inclinaison entre 40 et 140°.",
  "Un doute ne déclenche aucun mouvement.",
];

// ---------- geometry helpers (y is the bottom of boxes and vertical cylinders) ----------
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cylY = (r: number, h: number, x: number, y: number, z: number, n = 28) => new THREE.CylinderGeometry(r, r, h, n).translate(x, y + h / 2, z);
const cylZ = (r: number, z0: number, z1: number, x: number, y: number, n = 24) =>
  new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), n).rotateX(Math.PI / 2).translate(x, y, (z0 + z1) / 2);
/** Gusset: the 60 x 17.5 rectangle cut on its diagonal, standing against a montant (side = +1 servo, -1 pivot). */
function gusset(x: number, side: 1 | -1) {
  const s = new THREE.Shape().moveTo(0, 0).lineTo(0.175 * side, 0).lineTo(0, 0.6).closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x + 0.025, 1.75, 0.625 * side);
}

type Part = {
  num: string; name: string; side: -1 | 1; root: THREE.Group;
  fill: THREE.MeshBasicMaterial; line: THREE.LineBasicMaterial; explode: THREE.Vector3; hi: boolean;
};
function makePart(num: string, name: string, side: -1 | 1, geos: THREE.BufferGeometry[], explode: [number, number, number], dy = 0): Part {
  const fill = new THREE.MeshBasicMaterial({ toneMapped: false, color: FILL, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const line = new THREE.LineBasicMaterial({ toneMapped: false, color: INK, transparent: true });
  const root = new THREE.Group();
  for (const g of geos) {
    if (dy) g.translate(0, dy, 0);
    root.add(new THREE.Mesh(g, fill), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), line));
  }
  return { num, name, side, root, fill, line, explode: new THREE.Vector3(...explode), hi: false };
}

/** World position of a point on the tray, (x, y above the floor, z) in tray coordinates, for a pose. */
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();
function trayPoint(p: Pose, x: number, y: number, z: number, out = new THREE.Vector3()) {
  const phi = THREE.MathUtils.degToRad(-(p.tilt - 90));
  _m.makeRotationY(THREE.MathUtils.degToRad(-p.rotation)).multiply(_r.makeTranslation(0, AXIS_Y, 0)).multiply(_r.makeRotationZ(phi));
  return out.set(x, TRAY_TOP - AXIS_Y + y, z).applyMatrix4(_m);
}
const dirVec = (deg: number, r: number, y: number) => {
  const a = THREE.MathUtils.degToRad(deg);
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
};

// ---------- the scene ----------
function buildScene() {
  const scene = new THREE.Scene();
  const mech = new THREE.Group();
  const yaw = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.position.y = AXIS_Y;
  yaw.add(tilt);
  mech.add(yaw);
  scene.add(mech);
  const C: [number, number][] = [[0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]];
  const T = -AXIS_Y; // tilt children are modelled in world height, then moved to the axis frame
  const base: Part[] = [
    makePart("1", "Socle", -1, [box(4, 0.05, 4, 0, -0.05, 0)], [0, 0, 0]),
    makePart("2·3", "Colonne", -1, [box(0.9, 1.5, 0.05, 0, 0, 0.425), box(0.9, 1.5, 0.05, 0, 0, -0.425),
      box(0.05, 1.5, 0.8, 0.425, 0, 0), box(0.05, 1.5, 0.8, -0.425, 0, 0)], [0, 0, 0]),
    makePart("4", "Platine", 1, [box(0.9, 0.05, 0.9, 0, 1.5, 0)], [0, 0.6, 0]),
    makePart("5", "Servo de rotation", -1, [box(0.228, 0.225, 0.122, -0.057, 1.391, 0), box(0.325, 0.025, 0.122, -0.057, 1.55, 0),
      cylY(0.06, 0.04, 0, 1.616, 0), cylY(0.025, 0.03, 0, 1.656, 0)], [0, 1.3, 0]),
    makePart("6", "Plots", 1, C.map(([x, z]) => box(0.15, 0.1, 0.15, x, 1.55, z)), [0, 0.95, 0]),
    makePart("7", "Patins", 1, C.map(([x, z]) => cylY(0.07, 0.05, x, 1.65, z)), [0, 1.15, 0]),
  ];
  const turning: Part[] = [
    makePart("8", "Palonnier croix", -1, [box(0.34, 0.03, 0.05, 0, 1.67, 0), box(0.05, 0.03, 0.34, 0, 1.67, 0)], [0, 1.7, 0]),
    makePart("9", "Plateau tournant", 1, [box(1.0, 0.05, 1.6, 0, 1.7, 0)], [0, 2.15, 0]),
    makePart("10", "Montant servo", 1, [box(0.4, 1.15, 0.05, 0, 1.75, 0.6)], [0, 2.7, 0]),
    makePart("11", "Montant pivot", -1, [box(0.4, 1.15, 0.05, 0, 1.75, -0.6)], [0, 2.7, 0]),
    makePart("12", "Équerres", -1, [gusset(-0.15, 1), gusset(0.15, 1), gusset(-0.15, -1), gusset(0.15, -1)], [0, 2.7, 0]),
    makePart("13", "Servo d'inclinaison", 1, [box(0.122, 0.228, 0.225, 0, 2.529, 0.6715), box(0.122, 0.325, 0.025, 0, 2.4805, 0.6375),
      cylZ(0.06, 0.559, 0.53, 0, AXIS_Y)], [0, 2.7, 0.4]),
  ];
  const tilting: Part[] = [
    makePart("14", "Palonnier double", 1, [box(0.4, 0.06, 0.03, 0, AXIS_Y - 0.03, 0.515)], [0, 3.3, 0.35], T),
    makePart("15", "Fond", -1, [box(2.0, 0.05, 0.9, 0, 2.58, 0)], [0, 3.25, 0], T),
    makePart("16", "Rebord servo", 1, [box(2.0, 0.25, 0.05, 0, 2.58, 0.475)], [0, 3.4, 0.2], T),
    makePart("17", "Rebord pivot", -1, [box(2.0, 0.25, 0.05, 0, 2.58, -0.475)], [0, 3.4, -0.2], T),
    makePart("18", "Pivot M3", -1, [cylZ(0.015, -0.45, -0.7, 0, AXIS_Y), cylZ(0.035, -0.44, -0.45, 0, AXIS_Y, 6),
      cylZ(0.035, -0.5, -0.525, 0, AXIS_Y, 6), cylZ(0.035, -0.64, -0.665, 0, AXIS_Y, 6), cylZ(0.035, -0.665, -0.69, 0, AXIS_Y, 6)],
      [0, 3.4, -0.55], T),
  ];
  base.forEach((p) => mech.add(p.root));
  turning.forEach((p) => yaw.add(p.root));
  tilting.forEach((p) => tilt.add(p.root));
  const parts = [...base, ...turning, ...tilting];

  // Bins: 15 x 15 cm boxes, 12 cm high, where each pose drops the waste.
  const bins = {} as Record<Category, { root: THREE.Group; line: THREE.LineBasicMaterial; fill: THREE.MeshBasicMaterial; at: THREE.Vector3 }>;
  for (const c of ORDER) {
    const g = box(1.5, 1.2, 1.5, 0, 0, 0);
    const line = new THREE.LineBasicMaterial({ toneMapped: false, color: INK, transparent: true });
    const fill = new THREE.MeshBasicMaterial({ toneMapped: false, color: FILL, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const root = new THREE.Group();
    root.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), line)); // open wireframe: bins never hide each other
    scene.add(root);
    bins[c] = { root, line, fill, at: new THREE.Vector3() };
  }

  // Camera above the plate, and its field of view during a detection.
  const camLine = new THREE.LineBasicMaterial({ toneMapped: false, color: INK, transparent: true });
  const camFill = new THREE.MeshBasicMaterial({ toneMapped: false, color: FILL, transparent: true });
  const cam = new THREE.Group();
  for (const g of [box(0.3, 0.12, 0.22, 0, CAM_Y, 0), cylY(0.05, 0.06, 0, CAM_Y - 0.06, 0)])
    cam.add(new THREE.Mesh(g, camFill), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), camLine));
  scene.add(cam);
  const coneMat = new THREE.LineDashedMaterial({ toneMapped: false, color: HI, dashSize: 0.08, gapSize: 0.06, transparent: true });
  const cone = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 8 }, () => new THREE.Vector3())), coneMat);
  cone.frustumCulled = false;
  scene.add(cone);

  // The waste: a can for the sorted cycle, a crumpled ball for the uncertain one.
  const mkItem = (g: THREE.BufferGeometry, color: string) => {
    const line = new THREE.LineBasicMaterial({ toneMapped: false, color, transparent: true });
    const fill = new THREE.MeshBasicMaterial({ toneMapped: false, color: FILL_HI, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(g, fill), new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), line));
    scene.add(root);
    return { root, line, fill };
  };
  const can = mkItem(cylY(0.24, 0.66, 0, 0, 0), LEAF);
  const ball = mkItem(new THREE.IcosahedronGeometry(0.24, 1).translate(0, 0.22, 0), WARN);
  return { scene, mech, yaw, tilt, parts, bins, cam, camLine, camFill, cone, coneMat, can, ball };
}
type Built = ReturnType<typeof buildScene>;

/** The machine's screen, showing the kiosk's welcome card. */
function screenTexture() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 640;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f9f2"; g.fillRect(0, 0, 1024, 640);
  g.save(); g.translate(84, 150); g.scale(5, 5);
  g.fillStyle = "#3fae49"; g.fill(new Path2D("M11.5 21C5.5 20 1.6 15 2.2 6.6c6 .6 9.6 5.2 9.3 14.4Z"));
  g.fillStyle = "#7fd07a"; g.fill(new Path2D("M12.5 21c-.6-8.6 3.2-14.3 9.6-16 .9 8.4-2.9 14.6-9.6 16Z"));
  g.restore();
  g.fillStyle = "#163d22"; g.font = `800 120px ${FONT}`; g.fillText("Bonjour !", 84, 400);
  g.fillStyle = "#3a4a3e"; g.font = `500 44px ${FONT}`; g.fillText("Prêt à faire un geste pour la planète ?", 88, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The exported 3D machine twice: as on the website (its own materials, lit) and as blueprint linework. */
async function loadMachine(scene: THREE.Scene) {
  const gltf = await new GLTFLoader().loadAsync("/blueprint/smartwaste-benne.glb");
  const real = gltf.scene;
  const b = new THREE.Box3().setFromObject(real);
  const size = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const k = 3.6 / size.y;
  real.scale.setScalar(k);
  real.position.set(-c.x * k, -b.min.y * k - 0.05, -c.z * k);
  const lines = real.clone(true);
  const fill = new THREE.MeshBasicMaterial({ toneMapped: false, color: FILL, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const line = new THREE.LineBasicMaterial({ toneMapped: false, color: INK, transparent: true });
  const realMats = new Set<THREE.Material>();
  const screen = new THREE.MeshBasicMaterial({ map: screenTexture(), toneMapped: false });
  real.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshBasicMaterial;
    // The unlit black face is the screen: in the app a live DOM card sits on it, here the kiosk's welcome card.
    if (mat.isMeshBasicMaterial && mat.color.r < 0.02 && mat.color.g < 0.03 && mat.color.b < 0.03) m.material = screen;
    realMats.add(m.material as THREE.Material);
  });
  const meshes: THREE.Mesh[] = [];
  lines.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    m.material = fill;
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), line));
  }
  scene.add(real, lines);
  // Fades start from each material's own transparency (the bin stickers are semi-transparent).
  const realFade = [...realMats].map((m) => ({ m, transparent: m.transparent, opacity: m.opacity }));
  return { real, realFade, lines, fill, line };
}

// ---------- camera path: angle around y (deg), radius, height, target height, field of view ----------
type Cam = [number, number, number, number, number];
const CAM_KEYS: [number, Cam][] = [
  [0, [24, 11.8, 4.6, 1.75, 30]], [7.6, [62, 11.2, 4.3, 1.75, 30]], [10.6, [88, 8.6, 4.0, 2.0, 30]], [13, [106, 10.2, 4.6, 1.8, 30]],
  [15, [118, 18.5, 6.6, 3.55, 30]], [24.5, [160, 18.5, 6.6, 3.55, 30]],
  [27, [360, 11.5, 1.7, 1.45, 24]], [33, [360, 11.5, 1.7, 1.45, 24]],
  [35, [405, 9.6, 8.6, 1.5, 30]], [43, [420, 9.6, 8.6, 1.5, 30]],
  [45, [450, 11, 3.6, 2.05, 28]], [53, [450, 11, 3.6, 2.05, 28]],
  [55, [490, 13.2, 9.2, 2.45, 32]], [70, [520, 13.2, 9.2, 2.45, 32]],
  [74, [560, 14.5, 8, 2.3, 32]], [78, [578, 14.5, 8, 2.3, 32]],
];
function camAt(t: number): Cam {
  let i = 1;
  while (i < CAM_KEYS.length - 1 && t > CAM_KEYS[i][0]) i++;
  const [ta, a] = CAM_KEYS[i - 1], [tb, b] = CAM_KEYS[i];
  const k = sm(t, ta, tb);
  return a.map((v, j) => lerp(v, b[j], k)) as Cam;
}

// ---------- the film ----------
export function Blueprint() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    const record = location.hash.includes("record");
    const bg = document.createElement("canvas");
    const overlay = document.createElement("canvas");
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: record });
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NeutralToneMapping; // as the website's 3D view; blueprint materials opt out
    for (const c of [bg, renderer.domElement, overlay]) { c.className = "bp-layer"; el.appendChild(c); }
    const ctx = overlay.getContext("2d")!;
    const bctx = bg.getContext("2d")!;
    const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
    const S = buildScene();
    // The website's lighting, for the real machine of the intro (basic blueprint materials ignore it).
    const pmrem = new THREE.PMREMGenerator(renderer);
    S.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    S.scene.environmentIntensity = 0.75;
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(2.5, 7, 4.5);
    const rim = new THREE.DirectionalLight(0x30d158, 1.4); // green back light, echoing the background glow
    rim.position.set(-4, 3.5, -4.5);
    S.scene.add(new THREE.HemisphereLight(0xffffff, 0xdde5de, 0.9), sun, rim);
    let machine: Awaited<ReturnType<typeof loadMachine>> | null = null;
    let cfg: Pick<Config, "home" | "bins"> = FALLBACK;
    let W = 1, H = 1, u = 1;

    const resize = () => {
      const dpr = record ? 1 : Math.min(devicePixelRatio, 2);
      W = Math.round(el.clientWidth * dpr); H = Math.round(el.clientHeight * dpr); u = H / 1080;
      renderer.setPixelRatio(1);
      renderer.setSize(W, H, false);
      for (const c of [bg, overlay]) { c.width = W; c.height = H; }
      camera.aspect = W / H;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const placeBins = () => {
      for (const c of ORDER) {
        const d = dropDirection(cfg.bins[c], cfg.home);
        const at = dirVec(d, 1.45, 0);
        S.bins[c].at.copy(at);
        S.bins[c].root.position.copy(at);
        S.bins[c].root.rotation.y = -THREE.MathUtils.degToRad(d);
      }
    };
    placeBins();

    const proj = (v: THREE.Vector3) => {
      const p = v.clone().project(camera);
      return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, front: p.z < 1 };
    };

    // ----- 2D drawing -----
    const font = (w: number, px: number) => `${w} ${px * u}px ${FONT}`;
    const glow = (x: number, y: number, r: number, color: string, sy = 1) => {
      bctx.save(); bctx.translate(x, y); bctx.scale(1, sy);
      const g = bctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, color); g.addColorStop(1, "rgba(7,8,7,0)");
      bctx.fillStyle = g; bctx.fillRect(-r, -r, 2 * r, 2 * r);
      bctx.restore();
    };
    const drawPaper = (t: number) => {
      const k = sm(t, 7.9, 10.4); // the blueprint takes over on the zoom-in
      if (k < 1) {
        // The website's dark theme: near-black, slow green glows, a pool of light under the machine.
        bctx.fillStyle = "#070807"; bctx.fillRect(0, 0, W, H);
        glow(W * (0.5 + 0.14 * Math.cos(t * 0.42)), H * (0.5 + 0.06 * Math.sin(t * 0.6)), H * 0.85, "rgba(48,209,88,0.17)");
        glow(W * (0.18 + 0.08 * Math.sin(t * 0.3)), H * (0.2 + 0.05 * Math.cos(t * 0.37)), H * 0.6, "rgba(31,122,52,0.22)");
        glow(W * (0.85 + 0.05 * Math.cos(t * 0.33)), H * (0.8 + 0.04 * Math.sin(t * 0.45)), H * 0.5, "rgba(127,208,122,0.09)");
        const f = proj(new THREE.Vector3(0, 0, 0));
        glow(f.x, f.y, H * 0.42, "rgba(48,209,88,0.26)", 0.22);
      }
      if (k <= 0) return;
      // The blueprint opens as a circle from the machine, edged by a bright ring while it grows.
      const c = proj(new THREE.Vector3(0, 1.8, 0));
      const R = Math.max(Math.hypot(c.x, c.y), Math.hypot(W - c.x, c.y), Math.hypot(c.x, H - c.y), Math.hypot(W - c.x, H - c.y)) * k;
      bctx.save();
      bctx.beginPath(); bctx.arc(c.x, c.y, R, 0, Math.PI * 2); bctx.clip();
      bctx.fillStyle = PAPER; bctx.fillRect(0, 0, W, H);
      const step = 24 * u;
      bctx.lineWidth = 1;
      for (let i = 0, x = 0; x <= W; i++, x += step) {
        bctx.strokeStyle = i % 5 ? "rgba(255,255,255,0.045)" : "rgba(255,255,255,0.11)";
        bctx.beginPath(); bctx.moveTo(Math.round(x) + 0.5, 0); bctx.lineTo(Math.round(x) + 0.5, H); bctx.stroke();
      }
      for (let i = 0, y = 0; y <= H; i++, y += step) {
        bctx.strokeStyle = i % 5 ? "rgba(255,255,255,0.045)" : "rgba(255,255,255,0.11)";
        bctx.beginPath(); bctx.moveTo(0, Math.round(y) + 0.5); bctx.lineTo(W, Math.round(y) + 0.5); bctx.stroke();
      }
      // Drawing border, as on a printed plate.
      bctx.strokeStyle = "rgba(232,241,255,0.55)";
      bctx.lineWidth = 1.5 * u;
      const m = 28 * u;
      bctx.strokeRect(m, m, W - 2 * m, H - 2 * m);
      bctx.restore();
      if (k < 1) {
        bctx.strokeStyle = HI; bctx.lineWidth = 2.5 * u;
        bctx.shadowColor = HI; bctx.shadowBlur = 18 * u;
        bctx.beginPath(); bctx.arc(c.x, c.y, R, 0, Math.PI * 2); bctx.stroke();
        bctx.shadowBlur = 0;
      }
    };
    const line = (a: { x: number; y: number }, b: { x: number; y: number }, color = INK, w = 1.25, dash: number[] = []) => {
      ctx.strokeStyle = color; ctx.lineWidth = w * u; ctx.setLineDash(dash.map((d) => d * u));
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
    };
    const text = (s: string, x: number, y: number, f: string, color = INK, align: CanvasTextAlign = "left") => {
      ctx.font = f; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic"; ctx.fillText(s, x, y);
    };
    const wrap = (s: string, maxW: number) => {
      const out: string[] = []; let cur = "";
      for (const w of s.split(" ")) {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(next).width > maxW && cur) { out.push(cur); cur = w; } else cur = next;
      }
      if (cur) out.push(cur);
      return out;
    };
    /** Architectural tick: a short 45° slash marking where a dimension ends. */
    const tick = (p: { x: number; y: number }, color = INK) => line({ x: p.x - 6 * u, y: p.y + 6 * u }, { x: p.x + 6 * u, y: p.y - 6 * u }, color, 1.5);

    const drawCaption = (t: number) => {
      for (const [a, b, title, body] of CAPTIONS) {
        const k = win(t, a, b);
        if (k <= 0) continue;
        ctx.globalAlpha = k;
        const x = 96 * u, y0 = H - 176 * u + (1 - k) * 10 * u;
        line({ x, y: y0 - 52 * u }, { x: x + 64 * u, y: y0 - 52 * u }, LEAF, 3);
        text(title, x, y0, font(650, 44), INK);
        ctx.font = font(400, 25);
        wrap(body, 980 * u).forEach((l, i) => text(l, x, y0 + (44 + i * 34) * u, font(400, 25), INK_2));
        ctx.globalAlpha = 1;
      }
    };
    const drawTitleBlock = (t: number) => {
      const k = sm(t, 9.8, 10.9);
      if (k <= 0) return;
      const plate = [...SCENES].reverse().find(([s]) => t >= s)![1];
      ctx.globalAlpha = k;
      const w = 470 * u, h = 132 * u, x = W - 56 * u - w, y = H - 56 * u - h;
      ctx.fillStyle = "rgba(14,56,102,0.92)"; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "rgba(232,241,255,0.7)"; ctx.lineWidth = 1.5 * u; ctx.strokeRect(x, y, w, h);
      line({ x, y: y + 56 * u }, { x: x + w, y: y + 56 * u }, "rgba(232,241,255,0.45)", 1);
      line({ x, y: y + 94 * u }, { x: x + w, y: y + 94 * u }, "rgba(232,241,255,0.45)", 1);
      line({ x: x + w * 0.36, y: y + 94 * u }, { x: x + w * 0.36, y: y + h }, "rgba(232,241,255,0.45)", 1);
      line({ x: x + w * 0.68, y: y + 94 * u }, { x: x + w * 0.68, y: y + h }, "rgba(232,241,255,0.45)", 1);
      text("SmartWaste AI", x + 18 * u, y + 38 * u, font(700, 24));
      text("Plateau tournant et basculant", x + 18 * u, y + 82 * u, font(400, 18), INK_2);
      text(`Planche ${plate}`, x + 18 * u, y + 120 * u, font(500, 15), INK_2);
      text("Cotes en mm", x + w * 0.36 + 16 * u, y + 120 * u, font(500, 15), INK_2);
      text("Guide v2", x + w * 0.68 + 16 * u, y + 120 * u, font(500, 15), INK_2);
      ctx.globalAlpha = 1;
    };
    const drawCallouts = (t: number) => {
      const k = win(t, 15.2, 24.4, 0.6);
      if (k <= 0) return;
      const cx = W / 2;
      const items = S.parts.map((p, i) => {
        const c = new THREE.Box3().setFromObject(p.root).getCenter(new THREE.Vector3());
        return { p, i, a: proj(c), y: 0 };
      });
      for (const side of [-1, 1] as const) {
        const col = items.filter((it) => it.p.side === side).sort((a, b) => a.a.y - b.a.y);
        let last = -Infinity;
        for (const it of col) { it.y = Math.max(it.a.y, last + 34 * u); last = it.y; }
        const overflow = last - (H - 250 * u);
        if (overflow > 0) col.forEach((it) => { it.y -= overflow; });
      }
      for (const it of items) {
        const kk = k * seg(t, 15.4 + it.i * 0.3, 15.9 + it.i * 0.3);
        if (kk <= 0) continue;
        ctx.globalAlpha = kk;
        const lx = cx + it.p.side * 470 * u;
        line(it.a, { x: lx - it.p.side * 18 * u, y: it.y }, "rgba(139,228,255,0.85)", 1);
        line({ x: lx - it.p.side * 18 * u, y: it.y }, { x: lx, y: it.y }, "rgba(139,228,255,0.85)", 1);
        ctx.fillStyle = HI; ctx.beginPath(); ctx.arc(it.a.x, it.a.y, 3 * u, 0, Math.PI * 2); ctx.fill();
        const align = it.p.side < 0 ? "right" : "left";
        const tx = lx + it.p.side * 10 * u;
        ctx.font = font(700, 19);
        const numW = ctx.measureText(it.p.num).width;
        if (it.p.side < 0) {
          text(it.p.name, tx, it.y + 6 * u, font(450, 19), INK, align);
          ctx.font = font(450, 19);
          text(it.p.num, tx - ctx.measureText(it.p.name).width - 10 * u, it.y + 6 * u, font(700, 19), HI, align);
        } else {
          text(it.p.num, tx, it.y + 6 * u, font(700, 19), HI, align);
          text(it.p.name, tx + numW + 10 * u, it.y + 6 * u, font(450, 19), INK, align);
        }
        ctx.globalAlpha = 1;
      }
    };
    const drawDimensions = (t: number) => {
      const k = win(t, 27.3, 32.8, 0.6);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      const zL = 2.45;
      const heights: [number, string, number][] = [[0, "0  dessus du socle", 2.0], [1.55, "155  platine", 0.45], [1.75, "175  plateau tournant", 0.8], [AXIS_Y, "270  axe d'inclinaison", 0.5]];
      const top = proj(new THREE.Vector3(0, AXIS_Y, zL)), bot = proj(new THREE.Vector3(0, 0, zL));
      line(top, bot, INK, 1.25);
      for (const [y, label, z] of heights) {
        const a = proj(new THREE.Vector3(0, y, zL)), b = proj(new THREE.Vector3(0, y, z));
        line(a, b, "rgba(232,241,255,0.45)", 1, [5, 5]);
        tick(a);
        text(label, a.x - 16 * u, a.y + 7 * u, font(500, 20), INK, "right");
      }
      // 95 mm: plateau tournant to axis.
      const zR = -1.25;
      const p1 = proj(new THREE.Vector3(0, 1.75, zR)), p2 = proj(new THREE.Vector3(0, AXIS_Y, zR));
      line(p1, p2, HI, 1.5); tick(p1, HI); tick(p2, HI);
      line(proj(new THREE.Vector3(0, AXIS_Y, -0.72)), p2, "rgba(139,228,255,0.5)", 1, [5, 5]);
      line(proj(new THREE.Vector3(0, 1.75, -0.8)), p1, "rgba(139,228,255,0.5)", 1, [5, 5]);
      text("95", (p1.x + p2.x) / 2 + 14 * u, (p1.y + p2.y) / 2 + 8 * u, font(650, 24), HI);
      // 115 mm between the montants.
      const yG = 3.15;
      const m1 = proj(new THREE.Vector3(0, yG, 0.575)), m2 = proj(new THREE.Vector3(0, yG, -0.575));
      line(m1, m2, INK, 1.25); tick(m1); tick(m2);
      text("115 entre montants", (m1.x + m2.x) / 2, m1.y - 14 * u, font(500, 20), INK, "center");
      // 400 mm socle.
      const s1 = proj(new THREE.Vector3(0, -0.4, 2)), s2 = proj(new THREE.Vector3(0, -0.4, -2));
      line(s1, s2, INK, 1.25); tick(s1); tick(s2);
      text("400  socle", (s1.x + s2.x) / 2, s1.y + 30 * u, font(500, 20), INK, "center");
      ctx.globalAlpha = 1;
    };
    const drawReadouts = (t: number, p: Pose) => {
      const k = win(t, 33.6, 69.9, 0.6);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      const rows: [string, number, boolean][] = [["Rotation", p.rotation, t < 43 || t > 53], ["Inclinaison", p.tilt, t >= 43]];
      rows.forEach(([label, v, on], i) => {
        const x = 96 * u + i * 250 * u, y = 118 * u;
        text(label.toUpperCase(), x, y, font(600, 15), on ? HI : INK_2);
        ctx.font = font(650, 58);
        ctx.fillStyle = on ? INK : INK_2;
        ctx.textAlign = "left";
        ctx.fillText(`${Math.round(v)}°`, x, y + 60 * u);
      });
      ctx.globalAlpha = 1;
    };
    const drawArcs = (t: number, p: Pose) => {
      const kr = win(t, 34.6, 42.8, 0.5);
      if (kr > 0) {
        ctx.globalAlpha = kr;
        const R = 1.35, y = 1.76;
        ctx.strokeStyle = "rgba(139,228,255,0.35)"; ctx.lineWidth = 1 * u; ctx.setLineDash([4 * u, 5 * u]);
        ctx.beginPath();
        for (let a = 0; a <= 135; a += 3) { const s = proj(dirVec(a, R, y)); if (a) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }
        ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = HI; ctx.lineWidth = 3 * u; ctx.beginPath();
        for (let a = 0; a <= p.rotation; a += 1.5) { const s = proj(dirVec(a, R, y)); if (a) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }
        ctx.stroke();
        for (const a of [0, 45, 135]) {
          const s = proj(dirVec(a, R + 0.28, y));
          text(`${a}°`, s.x, s.y + 7 * u, font(600, 18), INK_2, "center");
        }
        ctx.globalAlpha = 1;
      }
      const kt = win(t, 44.6, 52.8, 0.5);
      if (kt > 0) {
        ctx.globalAlpha = kt;
        const z = 0.95, R = 1.3;
        const at = (deg: number) => proj(new THREE.Vector3(Math.cos(THREE.MathUtils.degToRad(deg)) * R, AXIS_Y + Math.sin(THREE.MathUtils.degToRad(deg)) * R, z));
        ctx.strokeStyle = "rgba(139,228,255,0.35)"; ctx.lineWidth = 1 * u; ctx.setLineDash([4 * u, 5 * u]);
        ctx.beginPath();
        for (let a = -45; a <= 45; a += 3) { const s = at(a); if (a > -45) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y); }
        ctx.stroke(); ctx.setLineDash([]);
        const phi = -(p.tilt - 90);
        const s = at(phi), c = proj(new THREE.Vector3(0, AXIS_Y, z));
        line(c, s, HI, 1.5, [6, 4]);
        ctx.fillStyle = HI; ctx.beginPath(); ctx.arc(s.x, s.y, 5 * u, 0, Math.PI * 2); ctx.fill();
        for (const [deg, label] of [[45, "45°"], [0, "90° à plat"], [-45, "135°"]] as const) {
          const q = at(deg * 1.0);
          text(label, q.x + 18 * u, q.y + 7 * u, font(600, 18), INK_2);
        }
        ctx.globalAlpha = 1;
      }
    };
    const drawBins = (t: number, target: Category | null) => {
      const k = Math.max(win(t, 53.2, 78.5, 0.8), 0);
      if (k <= 0) return;
      for (const c of ORDER) {
        const top = proj(S.bins[c].at.clone().multiplyScalar(1.25).setY(0.6));
        const out = proj(S.bins[c].at.clone().multiplyScalar(1.75).setY(0.6));
        ctx.globalAlpha = k * (target && target !== c ? 0.55 : 1);
        line(top, out, "rgba(232,241,255,0.5)", 1);
        const label = `Bac ${CATEGORY[c].bin}  ${CATEGORY[c].label}`;
        ctx.font = font(550, 19);
        ctx.fillStyle = "rgba(14,56,102,0.88)"; // a plate under the label: it stays legible over the linework
        ctx.fillRect(out.x - 14 * u, out.y - 32 * u, ctx.measureText(label).width + 40 * u, 32 * u);
        ctx.fillStyle = BIN_INK[c];
        ctx.fillRect(out.x - 6 * u, out.y - 22 * u, 12 * u, 12 * u);
        text(label, out.x + 14 * u, out.y - 11 * u, font(550, 19), INK);
        ctx.globalAlpha = 1;
      }
      const kc = win(t, 53.2, 70, 0.6);
      if (kc > 0) {
        ctx.globalAlpha = kc;
        const s = proj(new THREE.Vector3(0, CAM_Y + 0.18, 0));
        text("Caméra ESP32-CAM", s.x, s.y - 12 * u, font(550, 18), INK, "center");
        ctx.globalAlpha = 1;
      }
    };
    const drawTable = (t: number) => {
      const k = win(t, 53.6, 69.9, 0.6);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      const x = W - 96 * u - 400 * u, y = 96 * u, rh = 38 * u;
      text("Bac", x, y + 20 * u, font(600, 15), INK_2);
      text("ROTATION", x + 240 * u, y + 20 * u, font(600, 15), INK_2, "right");
      text("INCLINAISON", x + 400 * u, y + 20 * u, font(600, 15), INK_2, "right");
      line({ x, y: y + 34 * u }, { x: x + 400 * u, y: y + 34 * u }, "rgba(232,241,255,0.5)", 1);
      const active = t >= 58.6 && t < 66.4;
      ORDER.forEach((c, i) => {
        const ry = y + 34 * u + (i + 1) * rh;
        const on = active && c === "metal";
        if (on) { ctx.fillStyle = "rgba(139,228,255,0.14)"; ctx.fillRect(x - 10 * u, ry - rh + 8 * u, 420 * u, rh); }
        ctx.fillStyle = BIN_INK[c]; ctx.fillRect(x, ry - 19 * u, 11 * u, 11 * u);
        text(`${CATEGORY[c].bin}  ${CATEGORY[c].label}`, x + 22 * u, ry - 8 * u, font(on ? 650 : 450, 19), on ? INK : INK_2);
        text(`${cfg.bins[c].rotation}°`, x + 240 * u, ry - 8 * u, font(on ? 650 : 450, 19), on ? INK : INK_2, "right");
        text(`${cfg.bins[c].tilt}°`, x + 400 * u, ry - 8 * u, font(on ? 650 : 450, 19), on ? INK : INK_2, "right");
      });
      ctx.globalAlpha = 1;
    };
    const drawTag = (t: number, at: THREE.Vector3, a: number, b: number, label: string, sub: string, color: string) => {
      const k = win(t, a, b, 0.35);
      if (k <= 0) return;
      ctx.globalAlpha = k;
      const s = proj(at);
      const x = s.x + 70 * u, y = s.y - 70 * u;
      line(s, { x, y }, color, 1.25);
      ctx.font = font(650, 26);
      const w = Math.max(ctx.measureText(label).width, (ctx.font = font(450, 16), ctx.measureText(sub).width)) + 32 * u;
      ctx.fillStyle = "rgba(14,56,102,0.92)"; ctx.fillRect(x, y - 30 * u, w, 66 * u);
      ctx.strokeStyle = color; ctx.lineWidth = 1.5 * u; ctx.strokeRect(x, y - 30 * u, w, 66 * u);
      text(label, x + 16 * u, y + 2 * u, font(650, 26), INK);
      text(sub, x + 16 * u, y + 25 * u, font(450, 16), INK_2);
      ctx.globalAlpha = 1;
    };
    const leafA = new Path2D("M11.5 21C5.5 20 1.6 15 2.2 6.6c6 .6 9.6 5.2 9.3 14.4Z");
    const leafB = new Path2D("M12.5 21c-.6-8.6 3.2-14.3 9.6-16 .9 8.4-2.9 14.6-9.6 16Z");
    const drawRules = (t: number) => {
      const k = win(t, 70.6, 74.8, 0.5);
      if (k <= 0) return;
      RULES.forEach((r, i) => {
        const kk = k * seg(t, 71 + i * 0.5, 71.5 + i * 0.5);
        ctx.globalAlpha = kk;
        const x = 96 * u, y = H - 176 * u + 52 * u + i * 40 * u;
        text(`${i + 1}`, x, y, font(700, 24), LEAF);
        text(r, x + 34 * u, y, font(450, 24), INK);
      });
      ctx.globalAlpha = 1;
    };
    const drawEnd = (t: number) => {
      const k = sm(t, 74.6, 75.8);
      if (k <= 0) return;
      ctx.globalAlpha = k * 0.82;
      ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = k;
      const s = 4.2 * u, lx = W / 2 - 50 * u, ly = H / 2 - 150 * u;
      ctx.save(); ctx.translate(lx, ly); ctx.scale(s, s);
      ctx.fillStyle = LEAF; ctx.fill(leafA); ctx.fillStyle = "#b6f0b5"; ctx.fill(leafB);
      ctx.restore();
      text("SmartWaste AI", W / 2, H / 2 + 20 * u, font(700, 84), INK, "center");
      text("La poubelle qui trie toute seule, en tournant puis en penchant.", W / 2, H / 2 + 76 * u, font(400, 28), INK_2, "center");
      ctx.globalAlpha = 1;
    };

    // ----- one frame -----
    const v = new THREE.Vector3();
    const draw = (t: number) => {
      t = Math.max(0, Math.min(DURATION, t));
      const p = poseAt(t, cfg.bins, cfg.home);
      S.yaw.rotation.y = -THREE.MathUtils.degToRad(p.rotation);
      S.tilt.rotation.z = THREE.MathUtils.degToRad(-(p.tilt - 90));
      const e = sm(t, 14, 17) * (1 - sm(t, 21.8, 24.6));
      const mechA = sm(t, 10.8, 12.6);
      const hiSet = t >= 33.4 && t < 43 ? new Set(["5", "7", "8", "9"]) : t >= 43 && t < 53 ? new Set(["13", "14", "15", "16", "17", "18"]) : null;
      for (const part of S.parts) {
        part.root.position.copy(part.explode).multiplyScalar(e);
        const on = !!hiSet?.has(part.num);
        const dim = hiSet && !on;
        part.line.color.set(on ? HI : INK);
        part.line.opacity = mechA * (dim ? 0.32 : 1);
        part.fill.color.set(on ? FILL_HI : FILL);
        part.fill.opacity = mechA;
        part.root.visible = mechA > 0.01;
      }
      if (machine) {
        // Real machine -> its linework (as the paper turns blue) -> the mechanism inside (x-ray).
        const realA = 1 - sm(t, 8.6, 10.2);
        for (const f of machine.realFade) {
          const fade = f.transparent || realA < 0.999;
          if (f.m.transparent !== fade) { f.m.transparent = fade; f.m.needsUpdate = true; }
          f.m.opacity = f.opacity * realA;
        }
        machine.real.visible = realA > 0.01;
        const lineA = sm(t, 8.4, 9.8) * (1 - sm(t, 10.8, 12.6));
        machine.line.opacity = lineA; machine.fill.opacity = lineA;
        machine.lines.visible = lineA > 0.01;
      }
      // Bins, camera and waste only in the cycle and the closing shot.
      const binsA = win(t, 53.2, 78.5, 0.8);
      const target: Category | null = t >= 58.6 && t < 66.4 ? "metal" : null;
      for (const c of ORDER) {
        const b = S.bins[c];
        b.root.visible = binsA > 0.01;
        b.line.opacity = binsA * (target && target !== c ? 0.4 : 1);
        b.fill.opacity = binsA;
        b.line.color.set(target === c ? BIN_INK[c] : INK);
      }
      const camA = win(t, 53.2, 70, 0.6);
      S.cam.visible = camA > 0.01; S.camLine.opacity = camA; S.camFill.opacity = camA;
      const coneA = Math.max(win(t, 53.8, 56.2, 0.35), win(t, 66.8, 68.6, 0.35));
      S.cone.visible = coneA > 0.01;
      if (S.cone.visible) {
        const apex = new THREE.Vector3(0, CAM_Y - 0.06, 0);
        const pts: THREE.Vector3[] = [];
        for (const [x, z] of [[1, 0.45], [1, -0.45], [-1, 0.45], [-1, -0.45]]) pts.push(apex.clone(), trayPoint(p, x, 0, z));
        S.cone.geometry.setFromPoints(pts);
        S.cone.computeLineDistances();
        S.coneMat.opacity = coneA * (0.6 + 0.4 * Math.sin(t * 9));
      }
      // The can: on the tray, slides as it tilts, falls into the bin, disappears.
      const canA = win(t, 53.2, 63.4, 0.4);
      S.can.root.visible = canA > 0.01;
      S.can.line.opacity = canA; S.can.fill.opacity = canA;
      const tLeave = 61.95, tLand = 62.6;
      const dirX = cfg.bins.metal.tilt > cfg.home.tilt ? 1 : -1;
      if (t < tLeave) {
        const slide = seg(t, 61.0, tLeave) ** 2;
        trayPoint(p, dirX * 1.0 * slide, 0, 0, S.can.root.position);
        S.can.root.rotation.set(0, -THREE.MathUtils.degToRad(p.rotation), 0);
        S.can.root.rotateZ(THREE.MathUtils.degToRad(-(p.tilt - 90)));
      } else {
        const p0 = trayPoint(poseAt(tLeave, cfg.bins, cfg.home), dirX * 1.0, 0, 0);
        const p1 = S.bins.metal.at.clone().setY(0.25);
        const k = seg(t, tLeave, tLand);
        S.can.root.position.set(lerp(p0.x, p1.x, k), lerp(p0.y, p1.y, k * k), lerp(p0.z, p1.z, k));
        S.can.root.rotation.set(0, -THREE.MathUtils.degToRad(p.rotation), -THREE.MathUtils.degToRad(45 + 120 * k));
      }
      // The uncertain item: it stays put.
      const ballA = win(t, 66.5, 69.9, 0.4);
      S.ball.root.visible = ballA > 0.01;
      S.ball.line.opacity = ballA; S.ball.fill.opacity = ballA;
      trayPoint(p, 0.15, 0, 0.05, S.ball.root.position);

      // Camera path.
      const [ang, rad, h, ty, fov] = camAt(t);
      const a = THREE.MathUtils.degToRad(ang);
      camera.position.set(Math.cos(a) * rad, h, Math.sin(a) * rad);
      camera.fov = fov;
      // Lift every shot by 9 % of the frame: captions and the title block own the bottom band.
      camera.setViewOffset(W, H, 0, H * 0.09, W, H);
      camera.updateProjectionMatrix();
      camera.lookAt(0, ty, 0);
      S.scene.updateMatrixWorld();
      renderer.render(S.scene, camera);

      drawPaper(t);
      ctx.clearRect(0, 0, W, H);
      drawCallouts(t);
      drawDimensions(t);
      drawArcs(t, p);
      drawBins(t, target);
      drawReadouts(t, p);
      drawTable(t);
      drawTag(t, trayPoint(p, 0, 0.7, 0, v), 56.4, 58.6, "Métal · 93 %", "exemple · décidé sur 5 images", LEAF);
      drawTag(t, trayPoint(p, 0.15, 0.45, 0.05, v), 67.6, 69.8, "Non reconnu · 41 %", "exemple · sous le seuil de 60 %", WARN);
      drawCaption(t);
      drawRules(t);
      drawTitleBlock(t);
      drawEnd(t);
    };

    // ----- run: live loop, or frame-by-frame for the recorder -----
    let raf = 0, start = performance.now(), paused = false, pausedAt = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!paused) draw(((performance.now() - start) / 1000) % DURATION);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      e.preventDefault();
      paused = !paused;
      if (paused) pausedAt = performance.now(); else start += performance.now() - pausedAt;
    };
    const ready = (async () => {
      await Promise.all([
        api<Config>("/api/config").then((c) => { cfg = c; placeBins(); }, () => {}),
        loadMachine(S.scene).then((m) => { machine = m; }, () => {}),
        document.fonts.load(`700 40px ${FONT}`).then(() => document.fonts.ready),
      ]);
    })();
    const w = window as unknown as { __blueprint?: { ready: Promise<void>; isReady: boolean; seek: (t: number) => void; duration: number } };
    w.__blueprint = { ready, isReady: false, seek: draw, duration: DURATION };
    ready.then(() => {
      if (w.__blueprint) w.__blueprint.isReady = true;
      if (!record) { start = performance.now(); loop(); } else draw(0);
    });
    addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("keydown", onKey);
      ro.disconnect();
      renderer.dispose();
      el.replaceChildren();
      delete w.__blueprint;
    };
  }, []);
  return <div ref={host} className="blueprint" role="img" aria-label="Animation technique du mécanisme tourner-pencher de SmartWaste AI" />;
}
