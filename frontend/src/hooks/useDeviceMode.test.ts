import { describe, expect, it } from "vitest";
import { detectDeviceMode } from "./useDeviceMode";

describe("detectDeviceMode", () => {
  it("classifies narrow phone viewports as mobile", () => {
    expect(detectDeviceMode({ width: 390, isCoarsePointer: true })).toBe("mobile");
    expect(detectDeviceMode({ width: 768, isCoarsePointer: false })).toBe("mobile");
    expect(detectDeviceMode({ width: 959, isCoarsePointer: false })).toBe("mobile");
  });

  it("classifies wide desktop viewports with fine pointers as desktop", () => {
    expect(detectDeviceMode({ width: 1280, isCoarsePointer: false })).toBe("desktop");
    expect(detectDeviceMode({ width: 1440, isCoarsePointer: false, userAgent: "Mozilla/5.0" })).toBe(
      "desktop"
    );
  });

  it("classifies touch tablets below 1024px or mobile UAs below 1200px as mobile", () => {
    expect(
      detectDeviceMode({
        width: 1000,
        isCoarsePointer: true,
        maxTouchPoints: 5,
      })
    ).toBe("mobile");
    expect(
      detectDeviceMode({
        width: 1100,
        isCoarsePointer: false,
        maxTouchPoints: 5,
        userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Mobile",
      })
    ).toBe("mobile");
  });

  it("treats wide touch laptops (>= 1200px) as desktop", () => {
    expect(
      detectDeviceMode({
        width: 1440,
        isCoarsePointer: true,
        maxTouchPoints: 10,
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      })
    ).toBe("desktop");
  });
});
