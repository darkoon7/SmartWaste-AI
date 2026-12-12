import { Box } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { CSS3DObject, CSS3DRenderer } from "three/addons/renderers/CSS3DRenderer.js";
import {
  type CameraInfo, CATEGORY, type Category, type Config, displayPose, dropDirection, isCategory, ORDER, type Pose, servoStep, type SystemState,
} from "./model";
import { FrontDecal } from "./Decals";
import { ScreenCard } from "./ScreenCard";
import { Message } from "./ui";

// The "Benne IA" machine of the user's concept, in 3D. Units are roughly decimetres; y is up and +z faces the viewer,
// so a screen direction d (degrees clockwise from east, as in the 2D twin) sits at (cos d, sin d) on the floor.
const W = 2.4; // body width and depth
const BASE_H = 0.18;
const BODY_H = 1.75;
const BEVEL = 0.03;
const TOP = BASE_H + BODY_H;
const WELL_R = 1.04;
const BIN_IN = 0.24, BIN_OUT = 0.98, BIN_H = 0.36, WALL = 0.04, GAP = 0.025;
const FLOOR_Y = TOP - 0.42;
const PIVOT_Y = TOP + 0.16;
const SPEED = 120; // deg/s, the simulator's sim_speed_deg_s in config/settings.json
const FALL_S = 0.55;
const PLATE_SPOT = new THREE.Vector3(0, 0.09, 0);
const VIEW_DIR = new THREE.Vector3(-0.85, 0.8, 1).normalize(); // high enough to see into the bins
const FONT = '"Geist Variable", system-ui, sans-serif';
// Physical bin colours (light-theme primitives in styles.css): the machine does not change with the page theme.
const BIN_VAR: Record<Category, string> = {
  plastic: "--cobalt-600", paper_cardboard: "--ochre-600", metal: "--yellow-500", other: "--charcoal-700",
};
const ON_PLATE = new Set(["OBJECT_DETECTED", "ANALYZING", "CLASSIFIED", "UNCERTAIN", "ROTATING", "TILTING"]);
const IN_BIN = new Set(["RETURNING", "COMPLETED"]);
const HAS_RESULT = new Set(["CLASSIFIED", "ROTATING", "TILTING", "RETURNING", "COMPLETED"]);

const rad = THREE.MathUtils.degToRad;
const deg = THREE.MathUtils.radToDeg;
/** Shape point at radius r and screen direction d; shapes are laid on the floor by rotateX(-90°), which maps v to -z. */
const at = (r: number, d: number) => new THREE.Vector2(r * Math.cos(rad(d)), -r * Math.sin(rad(d)));

function sector(d: number, rIn: number, rOut: number, gap: number) {
  const s = new THREE.Shape();
  const ao = deg(Math.asin(gap / rOut)), ai = deg(Math.asin(gap / rIn)), n = 24;
  for (let i = 0; i <= n; i++) {
    const p = at(rOut, d - 45 + ao + ((90 - 2 * ao) * i) / n);
    if (i) s.lineTo(p.x, p.y);
    else s.moveTo(p.x, p.y);
  }
  for (let i = n; i >= 0; i--) {
    const p = at(rIn, d - 45 + ai + ((90 - 2 * ai) * i) / n);
    s.lineTo(p.x, p.y);
  }
  return s;
}

function roundedRect(w: number, h: number, r: number) {
  const into = new THREE.Shape();
  const x = w / 2, y = h / 2;
  into.moveTo(-x + r, -y);
  into.lineTo(x - r, -y);
  into.quadraticCurveTo(x, -y, x, -y + r);
  into.lineTo(x, y - r);
  into.quadraticCurveTo(x, y, x - r, y);
  into.lineTo(-x + r, y);
  into.quadraticCurveTo(-x, y, -x, y - r);
  into.lineTo(-x, -y + r);
  into.quadraticCurveTo(-x, -y, -x + r, -y);
  return into;
}

/** Extrudes a floor-plan shape upward from y0. */
function slab(shape: THREE.Shape, depth: number, y0: number, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 48, // the well is one arc: few segments would poke into it
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const redraw = () => {
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    draw(g, w, h);
    texture.needsUpdate = true;
  };
  redraw();
  return { texture, redraw };
}

/** Live 3D view of the machine: the plate turns to the bin, levels before turning back, and the waste drops in. */
export function Machine3D({ sys, config, camera }: {
  sys: SystemState; config: Config; camera: CameraInfo | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  // The machine's screen is real DOM (the animated flyer card), placed on the 3D screen by a CSS3D layer.
  const [cardEl] = useState(() => document.createElement("div"));
  const [frontEl] = useState(() => document.createElement("div"));
  const live = useRef(sys);
  live.current = sys;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    const css = getComputedStyle(document.documentElement);
    const hex = (v: string) => css.getPropertyValue(v).trim() || "#888";
    const binHex = Object.fromEntries(ORDER.map((c) => [c, hex(BIN_VAR[c])])) as Record<Category, string>;
    const leaf = hex("--leaf-500");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const home = config.home;

    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const textures: THREE.Texture[] = [];
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.75;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdde5de, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(2.5, 7, 4.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0xdce8ff, 0.9); // cool back light: separates the white body from the background
    rim.position.set(-4, 3.5, -4.5);
    scene.add(rim);

    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = scene, shadow = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const mat = (color: THREE.ColorRepresentation, roughness = 0.4, metalness = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });
    // Faint grain in the roughness: real moulded plastic never reflects like a perfect mirror.
    const grain = canvasTexture(256, 256, (g, w, h) => {
      const img = g.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = 150 + Math.random() * 60, img.data[i + 3] = 255;
      g.putImageData(img, 0, 0);
    });
    grain.texture.colorSpace = THREE.NoColorSpace;
    grain.texture.wrapS = grain.texture.wrapT = THREE.RepeatWrapping;
    grain.texture.repeat.set(6, 6);
    textures.push(grain.texture);
    const plastic = (color: THREE.ColorRepresentation, roughness: number, clearcoat: number) =>
      new THREE.MeshPhysicalMaterial({ color, roughness, roughnessMap: grain.texture, clearcoat, clearcoatRoughness: 0.28 });
    const white = plastic("#f3f5f4", 0.42, 0.6);
    const dark = plastic("#2b2e33", 0.6, 0.15);
    const well = mat("#1f2226", 0.8);
    const steel = mat("#9aa1a8", 0.22, 0.9);
    const rubber = mat("#24272b", 0.9);
    const green = new THREE.MeshStandardMaterial({ color: leaf, emissive: leaf, emissiveIntensity: 0.5, roughness: 0.4 });

    // Ground shadow only: the page background shows through.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }));
    ground.receiveShadow = true;
    scene.add(ground);
    // Soft contact shadow: the machine sits on the floor instead of floating.
    const contact = canvasTexture(256, 256, (g, w, h) => {
      const r = g.createRadialGradient(w / 2, h / 2, w * 0.18, w / 2, h / 2, w / 2);
      r.addColorStop(0, "rgba(0,0,0,.55)");
      r.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, w, h);
    });
    textures.push(contact.texture);
    const contactShadow = add(new THREE.PlaneGeometry(W * 1.7, W * 1.7).rotateX(-Math.PI / 2).translate(0, 0.002, 0),
      new THREE.MeshBasicMaterial({ map: contact.texture, transparent: true, depthWrite: false }), scene, false);
    contactShadow.receiveShadow = false;

    // Body: a rounded white block with a round well for the four bins, on a dark plinth.
    const body = roundedRect(W - 2 * BEVEL, W - 2 * BEVEL, 0.3);
    body.holes.push(new THREE.Path().absarc(0, 0, WELL_R + BEVEL, 0, Math.PI * 2, false));
    add(slab(body, BODY_H, BASE_H, BEVEL), white);
    add(new RoundedBoxGeometry(W + 0.08, BASE_H, W + 0.08, 4, 0.08).translate(0, BASE_H / 2, 0), dark);
    add(new THREE.CylinderGeometry(WELL_R - 0.005, WELL_R - 0.005, TOP - FLOOR_Y, 64, 1, true)
      .translate(0, (TOP + FLOOR_Y) / 2, 0), new THREE.MeshStandardMaterial({ color: "#1f2226", roughness: 0.8, side: THREE.BackSide }), scene, false);
    add(new THREE.CircleGeometry(WELL_R, 64).rotateX(-Math.PI / 2).translate(0, FLOOR_Y - 0.005, 0), well, scene, false);
    add(new THREE.TorusGeometry(WELL_R + 0.03, 0.055, 12, 96).rotateX(Math.PI / 2).translate(0, TOP + 0.01, 0), dark);
    add(new THREE.RingGeometry(WELL_R, WELL_R + 0.16, 96).rotateX(-Math.PI / 2).translate(0, TOP + 0.002, 0), dark, scene, false);
    // The green edge of the concept, down the front-left corner.
    add(new THREE.CylinderGeometry(0.016, 0.016, BODY_H - 0.2, 8).translate(-W / 2 + 0.088, BASE_H + BODY_H / 2, W / 2 - 0.088), green, scene, false);

    // Service door on the front: seam, screws, key lock; vents on the left side (the side in view); status light.
    const seam = roundedRect(2.08, 1.6, 0.1);
    seam.holes.push(new THREE.Path(roundedRect(2.06, 1.58, 0.09).getPoints(24)));
    const flat = (shape: THREE.Shape, depth: number) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
    add(flat(seam, 0.003).translate(0, BASE_H + 0.86, W / 2 - 0.001), mat("#a9b0ad", 0.7), scene, false);
    for (const [x, y] of [[-0.95, 0.15], [0.95, 0.15], [-0.95, 1.56], [0.95, 1.56]])
      add(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 16).rotateX(Math.PI / 2).translate(x, BASE_H + y, W / 2 + 0.004), steel, scene, false);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.012, 24).rotateX(Math.PI / 2).translate(0.9, BASE_H + 0.86, W / 2 + 0.005), steel, scene, false);
    add(new THREE.BoxGeometry(0.008, 0.04, 0.004).translate(0.9, BASE_H + 0.86, W / 2 + 0.012), rubber, scene, false);
    for (let i = 0; i < 6; i++)
      add(new RoundedBoxGeometry(0.012, 0.035, 0.6, 2, 0.006).translate(-W / 2 - 0.002, BASE_H + 1.05 + i * 0.075, -0.6), rubber, scene, false);
    const ledMat = new THREE.MeshStandardMaterial({ color: leaf, emissive: leaf, emissiveIntensity: 1.5 });
    add(new THREE.SphereGeometry(0.02, 16, 12).translate(-0.9, BASE_H + 1.56, W / 2 + 0.008), ledMat, scene, false);
    // Back: service panel with a rating plate, a vent grille and the power cable down to the floor.
    const back = -W / 2 - 0.001;
    add(flat(seam, 0.003).rotateY(Math.PI).translate(0, BASE_H + 0.86, back + 0.001), mat("#a9b0ad", 0.7), scene, false);
    add(new RoundedBoxGeometry(0.5, 0.26, 0.01, 2, 0.01).translate(-0.55, BASE_H + 1.45, back), mat("#c8cdd1", 0.35, 0.6), scene, false);
    for (let i = 0; i < 8; i++)
      add(new RoundedBoxGeometry(0.7, 0.035, 0.012, 2, 0.006).translate(0.35, BASE_H + 0.95 + i * 0.075, back), rubber, scene, false);
    add(new RoundedBoxGeometry(0.16, 0.12, 0.03, 2, 0.01).translate(0.6, BASE_H + 0.3, back - 0.01), rubber);
    const cable = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.6, BASE_H + 0.3, back - 0.03), new THREE.Vector3(0.62, BASE_H + 0.1, back - 0.22),
      new THREE.Vector3(0.75, 0.03, back - 0.55), new THREE.Vector3(1.1, 0.02, back - 1.1),
    ]);
    add(new THREE.TubeGeometry(cable, 48, 0.022, 10), rubber);

    // Arm foot: a collar where the arm enters the body.
    add(new THREE.CylinderGeometry(0.15, 0.17, 0.05, 32).translate(-1.0, TOP + 0.01, -0.85), dark);

    // Bins: moulded open trays in the quadrants their servo poses drop into: rolled lip with a grip slot,
    // a darker floor and a label moulded into it.
    const binMat = {} as Record<Category, THREE.MeshPhysicalMaterial>;
    const binSpot = {} as Record<Category, THREE.Vector3>;
    const labels: (() => void)[] = [];
    const LIP = 0.025;
    // Ambient occlusion on the bin floors: darker where the floor meets a wall. Floor UVs are plan x/y in metres;
    // in this canvas a direction d sits at canvas angle d (y down), so the walls are circles and radial lines.
    const occlusion = canvasTexture(512, 512, (g, w) => {
      const k = w / 2;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, w, w);
      g.filter = "blur(10px)";
      g.strokeStyle = "rgba(40,40,40,.55)";
      g.lineWidth = 34;
      for (const r of [BIN_IN + WALL, BIN_OUT - WALL]) {
        g.beginPath();
        g.arc(k, k, r * k, 0, Math.PI * 2);
        g.stroke();
      }
      for (const c of ORDER) {
        const a = rad(dropDirection(config.bins[c], home) + 45);
        g.beginPath();
        g.moveTo(k + BIN_IN * k * Math.cos(a), k + BIN_IN * k * Math.sin(a));
        g.lineTo(k + BIN_OUT * k * Math.cos(a), k + BIN_OUT * k * Math.sin(a));
        g.stroke();
      }
    });
    occlusion.texture.repeat.set(0.5, 0.5);
    occlusion.texture.offset.set(0.5, 0.5);
    textures.push(occlusion.texture);
    for (const c of ORDER) {
      const d = dropDirection(config.bins[c], home);
      const tone = new THREE.Color(binHex[c]);
      binMat[c] = plastic(binHex[c], 0.48, 0.25);
      const walls = sector(d, BIN_IN, BIN_OUT, GAP);
      walls.holes.push(new THREE.Path(sector(d, BIN_IN + WALL, BIN_OUT - WALL, GAP + WALL).getPoints()));
      // Not shadowed by the rim: the bin colours must stay readable.
      add(slab(walls, BIN_H - LIP, FLOOR_Y, 0.012), binMat[c]).receiveShadow = false;
      const lip = sector(d, BIN_IN - 0.012, BIN_OUT + 0.012, GAP - 0.01);
      lip.holes.push(new THREE.Path(sector(d, BIN_IN + WALL + 0.02, BIN_OUT - WALL - 0.02, GAP + WALL + 0.02).getPoints()));
      add(slab(lip, LIP + 0.006, FLOOR_Y + BIN_H - LIP - 0.006, 0.01), binMat[c]).receiveShadow = false;
      const u = new THREE.Vector3(Math.cos(rad(d)), 0, Math.sin(rad(d)));
      const along = -Math.atan2(u.z, u.x) + Math.PI / 2; // turns a box's x axis along the bin's outer arc
      add(new RoundedBoxGeometry(0.24, 0.008, 0.035, 2, 0.004).rotateY(along)
        .translate(u.x * (BIN_OUT - 0.035), FLOOR_Y + BIN_H + 0.001, u.z * (BIN_OUT - 0.035)), rubber, scene, false);
      const floor = plastic(tone.clone().multiplyScalar(0.8), 0.62, 0);
      floor.map = occlusion.texture;
      add(slab(sector(d, BIN_IN, BIN_OUT, GAP), 0.03, FLOOR_Y), floor, scene, false).receiveShadow = false;
      binSpot[c] = new THREE.Vector3(0.62 * u.x, FLOOR_Y + 0.11, 0.62 * u.z);
      // Moulded label: frame and letters a deep shade of the bin (light on the dark bin), with a faint emboss highlight.
      const light = tone.r * 0.3 + tone.g * 0.59 + tone.b * 0.11 > 0.25;
      const ink = light ? "#" + tone.clone().multiplyScalar(0.42).getHexString() : "rgba(255,255,255,.85)";
      const label = canvasTexture(512, 176, (g, w, h) => {
        const text = CATEGORY[c].short.toUpperCase();
        g.font = `800 64px ${FONT}`;
        const size = Math.min(64, (64 * (w - 90)) / g.measureText(text).width);
        g.font = `800 ${size}px ${FONT}`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineWidth = 7;
        g.shadowColor = light ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.45)";
        g.shadowOffsetY = 3;
        g.shadowBlur = 2;
        g.strokeStyle = g.fillStyle = ink;
        g.beginPath();
        g.roundRect(10, 10, w - 20, h - 20, 34);
        g.stroke();
        g.fillText(text, w / 2, h / 2 + 3);
      });
      textures.push(label.texture);
      labels.push(label.redraw);
      add(new THREE.PlaneGeometry(0.5, 0.172).rotateX(-Math.PI / 2).translate(0.62 * u.x, FLOOR_Y + 0.033, 0.62 * u.z),
        new THREE.MeshStandardMaterial({ map: label.texture, transparent: true, roughness: 0.5, depthWrite: false }), scene, false);
    }

    // Plate: turns on the post (rotation servo), tilts on its hinge (tilt servo). Open at both ends so the waste slides off.
    add(new THREE.CylinderGeometry(0.11, 0.13, PIVOT_Y - 0.1 - FLOOR_Y, 32).translate(0, (PIVOT_Y - 0.1 + FLOOR_Y) / 2, 0), steel);
    const turn = new THREE.Group();
    turn.position.y = PIVOT_Y;
    scene.add(turn);
    add(new THREE.BoxGeometry(0.16, 0.06, 0.78).translate(0, -0.08, 0), dark, turn);
    for (const z of [-0.37, 0.37]) {
      add(new THREE.BoxGeometry(0.06, 0.1, 0.04).translate(0, -0.04, z), dark, turn);
      add(new THREE.CylinderGeometry(0.04, 0.04, 0.08, 16).rotateX(Math.PI / 2).translate(0, 0, z * 1.08), mat("#b8954a", 0.3, 0.8), turn);
    }
    const tilt = new THREE.Group();
    turn.add(tilt);
    add(slab(roundedRect(0.82, 0.6, 0.1), 0.035, -0.02), mat("#5e646b", 0.35, 0.7), tilt);
    for (const z of [-0.29, 0.29]) add(new RoundedBoxGeometry(0.82, 0.1, 0.035, 2, 0.015).translate(0, 0.04, z), steel, tilt);
    for (const z of [-0.16, 0, 0.16]) add(new RoundedBoxGeometry(0.66, 0.012, 0.03, 1, 0.005).translate(0, 0.021, z), rubber, tilt, false);

    // The waste: a neutral capsule, tinted with its bin colour once classified.
    const wasteMat = mat("#e3e9ee", 0.25);
    const waste = add(new THREE.CapsuleGeometry(0.075, 0.24, 6, 16).rotateZ(Math.PI / 2), wasteMat, tilt);
    waste.visible = false;
    let fall: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;

    // Arm with the screen and the camera above the plate.
    const arm = new THREE.CubicBezierCurve3(
      new THREE.Vector3(-1.0, TOP - 0.05, -0.85), new THREE.Vector3(-1.35, TOP + 1.6, -0.85),
      new THREE.Vector3(-0.95, TOP + 2.25, -0.62), new THREE.Vector3(-0.28, TOP + 2.15, -0.52),
    );
    add(new THREE.TubeGeometry(arm, 64, 0.1, 16), white);
    add(new THREE.SphereGeometry(0.1, 16, 12).translate(-0.28, TOP + 2.15, -0.52), white);
    const stripe = new THREE.CubicBezierCurve3(...[arm.v0, arm.v1, arm.v2, arm.v3].map((v) => v.clone().add(new THREE.Vector3(0, 0, 0.08))) as
      [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]);
    add(new THREE.TubeGeometry(stripe, 64, 0.026, 8), green, scene, false);

    const screen = new THREE.Group();
    screen.position.set(0.12, TOP + 2.14, -0.42);
    screen.rotation.x = -0.28;
    scene.add(screen);
    add(new RoundedBoxGeometry(1.64, 1.0, 0.08, 4, 0.04), mat("#1f2226", 0.4), screen);
    add(new THREE.PlaneGeometry(1.5, 0.879).translate(0, 0, 0.041), new THREE.MeshBasicMaterial({ color: "#0d1410" }), screen, false);
    const css3d = new CSS3DRenderer();
    css3d.domElement.className = "machine-css3d";
    el.appendChild(css3d.domElement);
    cardEl.className = "sc-host";
    const card = new CSS3DObject(cardEl);
    cardEl.style.pointerEvents = "none"; // drags go through to the orbit controls
    cardEl.style.backfaceVisibility = "hidden"; // seen from behind, the screen shows its back, not a mirrored card
    card.scale.setScalar(1.5 / 1280); // the card is laid out at 1280 px wide
    card.position.z = 0.043;
    screen.add(card);
    // Decal on the front door: the brand and the slogan (the mascot lives on the screen).
    const decal = (node: HTMLDivElement, width: number, px: number) => {
      node.style.pointerEvents = "none";
      node.style.backfaceVisibility = "hidden";
      const o = new CSS3DObject(node);
      o.scale.setScalar(width / px);
      scene.add(o);
      return o;
    };
    const front = decal(frontEl, 1.25, 700);
    front.position.set(0, BASE_H + 0.86, W / 2 + 0.006);
    // The CSS layer is drawn over the 3D view and browsers do not reliably hide its back faces:
    // each frame, hide the HTML of any face that does not look toward the camera.
    const faces: [THREE.Object3D, HTMLElement][] = [[card, cardEl], [front, frontEl]];
    const normal = new THREE.Vector3(), toCam = new THREE.Vector3(), at3 = new THREE.Vector3();

    const camPos = new THREE.Vector3(0.12, TOP + 1.52, -0.3);
    add(new THREE.CylinderGeometry(0.075, 0.09, 0.12, 24).translate(camPos.x, camPos.y, camPos.z), mat("#2b2e33", 0.35, 0.4));
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 12).translate(camPos.x, camPos.y + 0.13, camPos.z - 0.04), mat("#2b2e33", 0.35, 0.4)); // stem to the screen
    add(new THREE.CircleGeometry(0.04, 24).rotateX(Math.PI / 2).translate(camPos.x, camPos.y - 0.062, camPos.z), mat("#050607", 0.04, 0.9), scene, false);
    const ringMat = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.6 });
    add(new THREE.TorusGeometry(0.058, 0.012, 8, 32).rotateX(Math.PI / 2).translate(camPos.x, camPos.y - 0.062, camPos.z), ringMat, scene, false);
    const flash = new THREE.SpotLight(0xffffff, 0, 4, 0.5, 0.7, 1.5);
    flash.position.copy(camPos);
    flash.target.position.set(0, PIVOT_Y, 0);
    scene.add(flash, flash.target);

    // Camera and orbit: framed to the whole machine, whatever the panel's shape.
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    const controls = new OrbitControls(camera, renderer.domElement);
    // Framed on the machine's bounding sphere, so no part is ever cut off.
    const box = new THREE.Box3();
    for (const o of scene.children) if (o !== ground && o !== contactShadow && (o instanceof THREE.Mesh || o instanceof THREE.Group)) box.expandByObject(o);
    const bounds = box.getBoundingSphere(new THREE.Sphere());
    controls.target.copy(bounds.center);
    Object.assign(controls, { enableDamping: true, enablePan: false, enableZoom: true, minPolarAngle: 0.25, maxPolarAngle: 1.45 });
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h);
      css3d.setSize(w, h);
      camera.aspect = w / h;
      const half = Math.min(rad(camera.fov / 2), Math.atan(Math.tan(rad(camera.fov / 2)) * camera.aspect));
      const dist = (bounds.radius * 0.8) / Math.sin(half);
      const dir = camera.position.lengthSq() ? camera.position.clone().sub(bounds.center).normalize() : VIEW_DIR;
      camera.position.copy(bounds.center).addScaledVector(dir, dist);
      controls.minDistance = dist * 0.55;
      controls.maxDistance = dist * 1.6;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    document.fonts?.ready.then(() => labels.forEach((r) => r()));

    // Showcase: while idle and untouched for a few seconds, the view turns slowly around the machine.
    let touchedAt = -Infinity;
    controls.addEventListener("start", () => { touchedAt = Infinity; });
    controls.addEventListener("end", () => { touchedAt = clock.elapsedTime; });
    controls.autoRotateSpeed = 0.7;

    // Thanks: a burst of leaves rises from the bin when a cycle completes (one set of meshes, reused).
    const leafGeo = new THREE.ShapeGeometry(new THREE.Shape().moveTo(0, 0).quadraticCurveTo(0.1, 0.1, 0, 0.22).quadraticCurveTo(-0.1, 0.1, 0, 0));
    const leaves = Array.from({ length: 16 }, (_, i) => {
      const m = new THREE.Mesh(leafGeo, new THREE.MeshBasicMaterial({ color: i % 3 ? leaf : "#7fd36b", side: THREE.DoubleSide, transparent: true }));
      m.visible = false;
      scene.add(m);
      return { m, v: new THREE.Vector3(), spin: 0 };
    });
    let burst = -1;
    let lastState = sys.state;

    let pose: Pose = { ...sys.position };
    const clock = new THREE.Clock();
    let raf = 0;
    // Off screen (scrolled away): skip the work, keep the loop alive.
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      const t = clock.elapsedTime;
      const s = live.current;
      const to = displayPose(s, home);
      pose = servoStep(pose, to, home, reduce ? Infinity : SPEED * dt);
      turn.rotation.y = -rad(pose.rotation);
      tilt.rotation.z = rad(home.tilt - pose.tilt);

      const cat = isCategory(s.category) ? s.category : null;
      for (const c of ORDER) {
        const on = c === cat && HAS_RESULT.has(s.state);
        binMat[c].emissive.set(on ? binHex[c] : "#000");
        binMat[c].emissiveIntensity = on ? 0.22 + (reduce ? 0 : 0.12 * Math.sin(t * 4)) : 0;
      }
      const scanning = s.state === "OBJECT_DETECTED" || s.state === "ANALYZING";
      flash.intensity = scanning ? 6 : 0;
      ringMat.emissiveIntensity = scanning ? 3 : 0.6;
      wasteMat.color.set(cat && HAS_RESULT.has(s.state) ? binHex[cat] : "#e3e9ee");

      // Waste: on the plate during the cycle, falls once the plate is nearly at its drop angle, then rests in the bin.
      const swing = Math.abs(to.tilt - home.tilt);
      const dropping = s.state === "TILTING" && swing > 0 && Math.abs(pose.tilt - home.tilt) >= 0.8 * swing;
      const want = dropping || IN_BIN.has(s.state) ? "bin" : ON_PLATE.has(s.state) ? "plate" : "hidden";
      if (want === "plate" && waste.parent !== tilt) {
        tilt.add(waste);
        waste.rotation.set(0, 0, 0);
        fall = null;
      }
      if (want === "plate") waste.position.copy(PLATE_SPOT);
      if (want === "bin" && waste.parent === tilt) {
        const spot = cat ? binSpot[cat] : null;
        scene.attach(waste);
        if (spot && waste.visible && !reduce) fall = { from: waste.position.clone(), to: spot.clone(), t: 0 };
        else if (spot) waste.position.copy(spot);
      }
      if (fall) {
        fall.t = Math.min(1, fall.t + dt / FALL_S);
        const k = fall.t;
        waste.position.set(
          fall.from.x + (fall.to.x - fall.from.x) * k,
          fall.from.y + (fall.to.y - fall.from.y) * k * k,
          fall.from.z + (fall.to.z - fall.from.z) * k,
        );
        waste.rotation.z += dt * 5;
        if (k === 1) fall = null;
      }
      waste.visible = want !== "hidden" && (want === "plate" || !!cat);

      if (s.state === "COMPLETED" && lastState !== "COMPLETED" && cat && !reduce) {
        burst = t;
        for (const l of leaves) {
          const a = Math.random() * Math.PI * 2;
          l.m.position.copy(binSpot[cat]).add(new THREE.Vector3(Math.cos(a) * 0.1, 0.05, Math.sin(a) * 0.1));
          l.v.set(Math.cos(a) * (0.25 + Math.random() * 0.35), 1.1 + Math.random() * 0.8, Math.sin(a) * (0.25 + Math.random() * 0.35));
          l.spin = (Math.random() - 0.5) * 9;
          l.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        }
      }
      lastState = s.state;
      const age = burst < 0 ? Infinity : t - burst;
      for (const l of leaves) {
        l.m.visible = age < 1.8;
        if (!l.m.visible) continue;
        l.v.y -= 1.6 * dt; // light leaves: slow gravity
        l.m.position.addScaledVector(l.v, dt);
        l.m.rotation.x += l.spin * dt;
        l.m.rotation.y += l.spin * 0.6 * dt;
        (l.m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (1.8 - age) / 0.6);
      }

      ledMat.emissiveIntensity = reduce ? 1.5 : s.state === "IDLE" ? 1.1 + 0.6 * Math.sin(t * 2) : Math.sin(t * 14) > 0 ? 2.4 : 0.3;
      controls.autoRotate = !reduce && s.state === "IDLE" && t - touchedAt > 6;

      controls.update();
      for (const [o, node] of faces) {
        o.getWorldPosition(at3);
        normal.set(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
        node.style.visibility = normal.dot(toCam.copy(camera.position).sub(at3)) > 0 ? "" : "hidden";
      }
      renderer.render(scene, camera);
      css3d.render(scene, camera);
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      leafGeo.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
      textures.forEach((x) => x.dispose());
      scene.environment?.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      screen.remove(card);
      css3d.domElement.remove();
    };
    // The scene is built once per machine layout; live state is read from `live` on each frame.
  }, [config]);

  if (failed)
    return <Message icon={Box} title="Vue 3D indisponible">Ce navigateur ne permet pas l'affichage 3D (WebGL).</Message>;
  const target = isCategory(sys.category) && HAS_RESULT.has(sys.state) ? CATEGORY[sys.category].label : "aucun";
  const p = displayPose(sys, config.home);
  return (
    <div ref={host} className="machine-3d" role="img"
      aria-label={`Benne en 3D : socle orienté à ${Math.round(p.rotation)}°, inclinaison ${Math.round(p.tilt)}°, bac visé : ${target}.`}>
      {createPortal(<ScreenCard sys={sys} config={config} camera={camera} />, cardEl)}
      {createPortal(<FrontDecal />, frontEl)}
    </div>
  );
}
