import { describe, expect, it } from "vitest";

import { formatElapsed, nextSeq, timeError, timeFromDigits } from "./time";

describe("formatElapsed", () => {
  it("formats sub-minute elapsed time", () => {
    expect(formatElapsed(1703)).toBe("00:01.70");
  });

  it("formats minutes and seconds", () => {
    expect(formatElapsed(131_200)).toBe("02:11.20");
  });

  it("pads single-digit components", () => {
    expect(formatElapsed(65_010)).toBe("01:05.01");
  });

  it("rounds to the nearest centisecond", () => {
    expect(formatElapsed(1706)).toBe("00:01.71");
  });
});

describe("nextSeq", () => {
  it("starts a fresh heat at 1", () => {
    expect(nextSeq([])).toBe(1);
  });

  it("resumes one past the highest captured seq", () => {
    expect(nextSeq([1, 2, 3])).toBe(4);
  });

  it("still counts voided seqs towards the max", () => {
    expect(nextSeq([1, 2, 3, 3])).toBe(4);
  });
});

describe("timeFromDigits", () => {
  it("fills from the back as digits are typed", () => {
    // Each call is what the field holds after one more keystroke.
    expect(timeFromDigits("1")).toBe("00:00.01");
    expect(timeFromDigits("00:00.012")).toBe("00:00.12");
    expect(timeFromDigits("00:00.123")).toBe("00:01.23");
    expect(timeFromDigits("00:01.234")).toBe("00:12.34");
    expect(timeFromDigits("00:12.345")).toBe("01:23.45");
  });

  it("removes the last digit on backspace and shifts the rest back", () => {
    expect(timeFromDigits("01:23.4")).toBe("00:12.34");
  });

  it("takes only the digits of a pasted time", () => {
    expect(timeFromDigits("01:23.45")).toBe("01:23.45");
    expect(timeFromDigits("1:23.45")).toBe("01:23.45");
    expect(timeFromDigits("  1m 23,45s ")).toBe("01:23.45");
  });

  it("reads a pasted time with one decimal as a backspace would", () => {
    expect(timeFromDigits("1:23.4")).toBe("00:12.34");
  });

  it("ignores a seventh digit", () => {
    expect(timeFromDigits("12:34.567")).toBe("12:34.56");
  });

  it("does not count leading zeros towards the six digits", () => {
    expect(timeFromDigits("000012345")).toBe("01:23.45");
    expect(timeFromDigits("00:01.23456")).toBe("12:34.56");
  });

  it("reads a field with no digits, or only zeros, as no time", () => {
    expect(timeFromDigits("")).toBeNull();
    expect(timeFromDigits("   ")).toBeNull();
    expect(timeFromDigits("ab:.")).toBeNull();
    expect(timeFromDigits("0")).toBeNull();
    expect(timeFromDigits("00:00.0")).toBeNull();
  });

  it("accepts seconds of 60 or more", () => {
    expect(timeFromDigits("8345")).toBe("00:83.45");
  });
});

describe("timeError", () => {
  it("accepts seconds up to 59", () => {
    expect(timeError("00:59.99")).toBeNull();
    expect(timeError("01:00.00")).toBeNull();
    expect(timeError("01:59.99")).toBeNull();
  });

  it("accepts no time", () => {
    expect(timeError(null)).toBeNull();
  });

  it("refuses seconds of 60 or more", () => {
    expect(timeError("00:60.00")).toBe("seconds must be below 60");
    expect(timeError("01:60.00")).toBe("seconds must be below 60");
    expect(timeError("00:83.45")).toBe("seconds must be below 60");
  });

  it("refuses text that isn't mm:SS.ss", () => {
    expect(timeError("1:23.45")).toBe("time must be mm:SS.ss");
    expect(timeError("83.45")).toBe("time must be mm:SS.ss");
    expect(timeError("")).toBe("time must be mm:SS.ss");
  });
});
