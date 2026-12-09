import { describe, expect, it } from "vitest";
import settings from "../../config/settings.json";
import {
  approach, servoStep,
  alertsFor, Category, CATEGORY, displayPose, moveNote, type Pose, dropDirection, isLive, ORDER, processStep, recyclableSorted, screenFor, sortRate, STEPS, tiltRatio,
} from "./model";

describe("dashboard figures and alerts", () => {
  const stats = { total: 4, avg_confidence: 0.9, avg_duration_ms: 1500, by_status: { sorted: 3, uncertain: 1 },
    sorted_by_bin: { plastic: 1, metal: 1, other: 1 } };

  it("computes rates only from recorded events", () => {
    expect(sortRate(stats)).toBe(0.75);
    expect(sortRate({ ...stats, total: 0 })).toBeNull();
    expect(recyclableSorted(stats)).toBe(2); // "other" is not a recycling stream
  });

  it("reports offline alone, then blocked sorting before camera issues", () => {
    expect(alertsFor(false, null, null).map((a) => a.title)).toEqual(["Serveur injoignable"]);
    const titles = alertsFor(true, { state: "ERROR", position: { rotation: 0, tilt: 90 }, error: "timeout" },
      { enabled: true, connected: false }).map((a) => a.title);
    expect(titles).toEqual(["Tri bloqué", "Caméra déconnectée"]);
    expect(alertsFor(true, { state: "IDLE", position: { rotation: 0, tilt: 90 } }, { enabled: false })).toEqual([]);
  });

  it("shows the live feed only with fresh frames", () => {
    expect(isLive(null)).toBe(false);
    expect(isLive({ enabled: true, connected: false })).toBe(false);
    expect(isLive({ enabled: true, connected: true, presence: "camera_offline" })).toBe(false);
    expect(isLive({ enabled: true, connected: true, presence: "empty" })).toBe(true);
  });

  it("warns when the camera view no longer matches the empty plate", () => {
    const [a] = alertsFor(true, { state: "IDLE", position: { rotation: 0, tilt: 90 } },
      { enabled: true, connected: true, presence: "shifted" });
    expect(a.title).toBe("Vue de la caméra changée");
  });
});

const home = settings.home;
const bins = settings.bins as Record<Category, { rotation: number; tilt: number }>;

describe("digital twin geometry (shipped calibration)", () => {
  it("puts the four bins in the quadrants of the machine concept", () => {
    const dirs = ORDER.map((c) => dropDirection(bins[c], home));
    // clockwise from east: plastic bottom-left, paper top-left, metal bottom-right, other top-right
    expect(dirs).toEqual([135, 225, 45, 315]);
  });

  it("shows target while moving and home while returning", () => {
    const target = bins.metal;
    const position = { rotation: 0, tilt: 90 };
    expect(displayPose({ state: "ROTATING", position, target }, home)).toEqual({ rotation: 45, tilt: 90 });
    expect(displayPose({ state: "TILTING", position, target }, home)).toEqual(target);
    expect(displayPose({ state: "RETURNING", position: target, target }, home)).toEqual(home);
    expect(displayPose({ state: "IDLE", position }, home)).toEqual(position);
  });

  it("clamps tilt ratio", () => {
    expect(tiltRatio({ rotation: 0, tilt: 45 }, home)).toBe(-1);
    expect(tiltRatio({ rotation: 0, tilt: 180 }, home)).toBe(1);
  });
});

describe("twin annotation", () => {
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
});

describe("kiosk screens", () => {
  it("maps every backend state, unknown states fail safe to error", () => {
    expect(screenFor("IDLE")).toBe("welcome");
    expect(screenFor("ANALYZING")).toBe("analyzing");
    expect(screenFor("UNCERTAIN")).toBe("uncertain");
    expect(screenFor("COMPLETED")).toBe("done");
    expect(screenFor("SOMETHING_NEW")).toBe("error");
  });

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

  it("names two or three everyday objects per bin", () => {
    for (const c of ORDER) {
      const n = CATEGORY[c].examples.split(", ").length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it("never lets the camera hide a running cycle or an error", () => {
    expect(screenFor("ANALYZING", { enabled: true, connected: true, presence: "occupied" })).toBe("analyzing");
    expect(screenFor("ERROR", { enabled: true, connected: false })).toBe("error");
  });

  it("places each state on the sorting sequence", () => {
    expect(processStep("IDLE")).toEqual({ step: -1, tone: undefined });
    expect(processStep("ANALYZING").step).toBe(1);
    expect(processStep("UNCERTAIN")).toEqual({ step: 1, tone: "warn" }); // stops at analysis, plate never moves
    expect(processStep("TILTING").step).toBe(3);
    expect(processStep("COMPLETED").step).toBe(STEPS.length);
    expect(processStep("ERROR")).toEqual({ step: -1, tone: "danger" });
  });
});

describe("approach", () => {
  it("moves at constant speed and stops on the target without overshoot", () => {
    expect(approach(0, 135, 10)).toBe(10);
    expect(approach(90, 45, 10)).toBe(80);
    expect(approach(130, 135, 10)).toBe(135);
    expect(approach(45, 45, 10)).toBe(45);
  });
});

describe("servoStep", () => {
  const home = { rotation: 0, tilt: 90 };
  it("levels the plate before turning it back home", () => {
    expect(servoStep({ rotation: 135, tilt: 135 }, home, home, 10)).toEqual({ rotation: 135, tilt: 125 });
    expect(servoStep({ rotation: 135, tilt: 90 }, home, home, 10)).toEqual({ rotation: 125, tilt: 90 });
  });
  it("turns first, then tilts toward the bin", () => {
    const bin = { rotation: 45, tilt: 45 };
    expect(servoStep(home, bin, home, 10)).toEqual({ rotation: 10, tilt: 90 });
    expect(servoStep({ rotation: 45, tilt: 90 }, bin, home, 10)).toEqual({ rotation: 45, tilt: 80 });
  });
});
