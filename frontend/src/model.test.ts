import { describe, expect, it } from "vitest";
import settings from "../../config/settings.json";
import { Category, displayPose, dropDirection, ORDER, screenFor, tiltRatio } from "./model";

const home = settings.home;
const bins = settings.bins as Record<Category, { rotation: number; tilt: number }>;

describe("digital twin geometry (shipped calibration)", () => {
  it("puts the four bins on four distinct sides", () => {
    const dirs = ORDER.map((c) => dropDirection(bins[c], home));
    expect(dirs).toEqual([180, 0, 270, 90]); // plastic west, paper east, metal north, other south
  });

  it("shows target while moving and home while returning", () => {
    const target = bins.metal;
    const position = { rotation: 0, tilt: 90 };
    expect(displayPose({ state: "ROTATING", position, target }, home)).toEqual({ rotation: 90, tilt: 90 });
    expect(displayPose({ state: "TILTING", position, target }, home)).toEqual(target);
    expect(displayPose({ state: "RETURNING", position: target, target }, home)).toEqual(home);
    expect(displayPose({ state: "IDLE", position }, home)).toEqual(position);
  });

  it("clamps tilt ratio", () => {
    expect(tiltRatio({ rotation: 0, tilt: 45 }, home)).toBe(-1);
    expect(tiltRatio({ rotation: 0, tilt: 180 }, home)).toBe(1);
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
});
