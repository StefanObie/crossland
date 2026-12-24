import { describe, expect, it } from "vitest";

import type { RunStatus, WorkingRow } from "@/lib/reconcile/join";
import { placeNotes, type OperatorNote } from "@/lib/reconcile/notes";
import { FILLED } from "@/lib/scan/position";

import {
  insertAthlete,
  insertRow,
  insertTime,
  openReconciliation,
  reconciliationPayload,
  removeAthlete,
  removeRow,
  removeTime,
  rowChanges,
  unplacedCaptures,
  voidedCapture,
  type PositionCaptureFacts,
  type TimeCaptureFacts,
} from "./reconciliation";

const names = new Map([
  [12, "Scanned Athlete"],
  [34, "Actual Athlete"],
  [56, "Added Athlete"],
]);

function position(
  id: string,
  pos: number,
  athleteNo: number | null,
  extra: Partial<PositionCaptureFacts> = {},
): PositionCaptureFacts {
  return {
    id,
    position: pos,
    athleteNo,
    voided: false,
    voidReason: null,
    ...extra,
  };
}

function time(
  id: string,
  seq: number,
  elapsedTime: string,
  extra: Partial<TimeCaptureFacts> = {},
): TimeCaptureFacts {
  return {
    id,
    seq,
    elapsedTime,
    isPlaceholder: false,
    voided: false,
    ...extra,
  };
}

describe("openReconciliation", () => {
  it("opens a saved heat from its saved Reconciliation, not from the Captures", () => {
    const rows = openReconciliation({
      saved: [
        {
          athleteNo: 34,
          runTime: "02:30.90",
          status: "ok",
          positionCaptureId: "p1",
          timeCaptureId: "t1",
        },
        {
          athleteNo: 56,
          runTime: "02:40.00",
          status: "ok",
          positionCaptureId: null,
          timeCaptureId: null,
        },
      ],
      positions: [position("p1", 1, 12)],
      times: [time("t1", 1, "02:31.10")],
      runResults: [],
      names,
    });

    expect(rows).toMatchObject([
      {
        athleteNo: 34,
        athleteName: "Actual Athlete",
        runTime: "02:30.90",
        status: "ok",
        position: { id: "p1", athleteNo: 12 },
        time: { id: "t1", elapsedTime: "02:31.10" },
      },
      {
        athleteNo: 56,
        athleteName: "Added Athlete",
        runTime: "02:40.00",
        position: null,
        time: null,
      },
    ]);
  });

  it("opens a heat saved before Reconciliations were stored from its Captures, with its Run results laid over them", () => {
    const rows = openReconciliation({
      saved: [],
      positions: [
        position("p0", 1, 99, { voided: true }),
        position("p1", 1, 12),
        position("p2", 2, 34),
      ],
      times: [time("t1", 1, "02:31.10"), time("t2", 2, "02:35.00")],
      runResults: [
        { athleteNo: 12, runTime: "02:30.90", status: "ok" },
        { athleteNo: 56, runTime: "02:40.00", status: "ok" },
      ],
      names,
    });

    expect(rows).toMatchObject([
      { athleteNo: 12, runTime: "02:30.90", position: { id: "p1" } },
      { athleteNo: 34, runTime: "02:35.00", position: { id: "p2" } },
      {
        athleteNo: 56,
        athleteName: "Added Athlete",
        runTime: "02:40.00",
        position: null,
        time: null,
        savedWithoutCapture: true,
      },
    ]);
  });
});

describe("unplacedCaptures", () => {
  it("lists the active Captures no row of the Reconciliation came from", () => {
    const positions = [
      position("p0", 2, 77, { voided: true }),
      position("p1", 1, 12),
      position("p2", 2, 34),
    ];
    const times = [time("t1", 1, "02:31.10"), time("t2", 2, "02:35.00")];
    const rows = openReconciliation({
      saved: [
        {
          athleteNo: 12,
          runTime: "02:31.10",
          status: "ok",
          positionCaptureId: "p1",
          timeCaptureId: "t1",
        },
      ],
      positions,
      times,
      runResults: [],
      names,
    });

    expect(unplacedCaptures(rows, positions, times)).toEqual({
      positions: [{ id: "p2", position: 2, athleteNo: 34 }],
      times: [
        { id: "t2", seq: 2, elapsedTime: "02:35.00", isPlaceholder: false },
      ],
    });
  });
});

describe("voidedCapture", () => {
  const savedSkipRow = {
    athleteNo: 34,
    runTime: "02:31.10",
    status: "ok" as const,
    positionCaptureId: "p1",
    timeCaptureId: "t1",
  };

  it("keeps a saved row whose Skip was later filled, and offers the Fill", () => {
    const positions = [
      position("p1", 1, null, { voided: true, voidReason: FILLED }),
      position("p1-fill", 1, 34),
    ];
    const times = [time("t1", 1, "02:31.10")];
    const rows = openReconciliation({
      saved: [savedSkipRow],
      positions,
      times,
      runResults: [],
      names,
    });

    expect(rows[0]).toMatchObject({ athleteNo: 34, runTime: "02:31.10" });
    expect(voidedCapture(rows[0], positions, times)).toEqual({
      message: "Its position capture was voided: the Skip was filled with #34.",
      replacement: { id: "p1-fill", position: 1, athleteNo: 34 },
    });
    // The Fill is offered on the row, so it isn't listed again beside it.
    expect(unplacedCaptures(rows, positions, times).positions).toEqual([]);
  });

  it("flags a saved row whose time capture was voided", () => {
    const positions = [position("p1", 1, 34)];
    const times = [time("t1", 1, "02:31.10", { voided: true })];
    const rows = openReconciliation({
      saved: [{ ...savedSkipRow }],
      positions,
      times,
      runResults: [],
      names,
    });

    expect(voidedCapture(rows[0], positions, times)).toEqual({
      message: "Its time capture was voided.",
      replacement: null,
    });
  });

  it("flags nothing when the row's Captures are active", () => {
    const positions = [position("p1", 1, 34)];
    const times = [time("t1", 1, "02:31.10")];
    const rows = openReconciliation({
      saved: [savedSkipRow],
      positions,
      times,
      runResults: [],
      names,
    });

    expect(voidedCapture(rows[0], positions, times)).toBeNull();
  });
});

describe("rowChanges", () => {
  const positions = [position("p1", 1, 12), position("p2", 2, null)];
  const times = [
    time("t1", 1, "02:31.10"),
    time("t2", 2, "00:00.00", { isPlaceholder: true }),
  ];
  const saved = (
    athleteNo: number | null,
    runTime: string | null,
    positionCaptureId: string | null,
    timeCaptureId: string | null,
  ) => ({
    athleteNo,
    runTime,
    status: "ok" as RunStatus,
    positionCaptureId,
    timeCaptureId,
  });

  function changesOf(row: ReturnType<typeof saved>) {
    const [opened] = openReconciliation({
      saved: [row],
      positions,
      times,
      runResults: [],
      names,
    });
    return rowChanges(opened);
  }

  it("shows the scanned athlete and the athlete the row was changed to", () => {
    expect(changesOf(saved(34, "02:31.10", "p1", "t1"))).toEqual([
      "Scanned #12 → #34",
    ]);
  });

  it("shows a Skip given its athlete", () => {
    expect(changesOf(saved(34, null, "p2", null))).toEqual([
      "Scanned a Skip → #34",
    ]);
  });

  it("shows the captured time and the time the row was changed to", () => {
    expect(changesOf(saved(12, "02:30.90", "p1", "t1"))).toEqual([
      "Captured 02:31.10 → 02:30.90",
    ]);
  });

  it("shows a Missed finish given its time", () => {
    expect(changesOf(saved(12, "02:40.00", "p1", "t2"))).toEqual([
      "Missed finish → 02:40.00",
    ]);
  });

  it("shows a captured time the official marked DNF", () => {
    expect(
      changesOf({ ...saved(12, null, "p1", "t1"), status: "dnf" as RunStatus }),
    ).toEqual(["Captured 02:31.10 → DNF"]);
  });

  it("shows nothing for a row that matches its Captures", () => {
    expect(changesOf(saved(12, "02:31.10", "p1", "t1"))).toEqual([]);
  });

  it("labels a row the official added", () => {
    expect(changesOf(saved(56, "02:40.00", null, null))).toEqual([
      "Added by official",
    ]);
  });

  it("labels a Run result saved before Reconciliations were stored that no Capture accounts for", () => {
    const [, , leftOver] = openReconciliation({
      saved: [],
      positions,
      times,
      runResults: [{ athleteNo: 56, runTime: "02:40.00", status: "ok" }],
      names,
    });
    expect(rowChanges(leftOver)).toEqual(["Saved, no capture"]);
  });
});

describe("reconciliationPayload", () => {
  it("saves every row in order with the Captures it came from, and a time only for an ok status", () => {
    const positions = [position("p1", 1, 12), position("p2", 2, null)];
    const times = [time("t1", 1, "02:31.10"), time("t2", 2, "02:35.00")];
    const rows = openReconciliation({
      saved: [],
      positions,
      times,
      runResults: [],
      names,
    });
    rows[0] = { ...rows[0], status: "dnf" };

    expect(reconciliationPayload(rows)).toEqual([
      {
        athlete_no: 12,
        run_time: null,
        status: "dnf",
        position_capture_id: "p1",
        time_capture_id: "t1",
      },
      {
        athlete_no: null,
        run_time: "02:35.00",
        status: "ok",
        position_capture_id: "p2",
        time_capture_id: "t2",
      },
    ]);
  });
});

describe("inserting and removing a time or an athlete", () => {
  const positions = [
    position("p1", 1, 90001),
    position("p2", 2, 90002),
    position("p3", 3, 90003),
  ];
  const times = [
    time("t1", 1, "05:01.00"),
    time("t2", 2, "05:02.00"),
    time("t3", 3, "05:03.00"),
  ];

  /** A heat of three athletes and three times, opened from its Captures. */
  function open(): WorkingRow[] {
    return openReconciliation({
      saved: [],
      positions,
      times,
      runResults: [],
      names: new Map(),
    });
  }

  /** Each row's athlete and time, with the Captures they came from. */
  function pairs(rows: WorkingRow[]) {
    return rows.map((r) => [
      r.athleteNo,
      r.position?.id ?? null,
      r.runTime,
      r.time?.id ?? null,
    ]);
  }

  describe("insertTime", () => {
    it("moves the times below down one row, past the end, and leaves the athletes", () => {
      const rows = insertTime(open(), 1);

      expect(pairs(rows)).toEqual([
        [90001, "p1", "05:01.00", "t1"],
        [90002, "p2", null, null],
        [90003, "p3", "05:02.00", "t2"],
        [null, null, "05:03.00", "t3"],
      ]);
      expect(rows.flatMap(rowChanges)).toEqual([]);
      expect(new Set(rows.map((r) => r.localId)).size).toBe(4);
    });

    it("puts an empty time after the last row in a row of its own", () => {
      expect(pairs(insertTime(open(), 3))).toEqual([
        ...pairs(open()),
        [null, null, null, null],
      ]);
    });

    it("moves a typed time and a Missed finish like any other time", () => {
      const rows = openReconciliation({
        saved: [],
        positions,
        times: [
          times[0],
          time("t2", 2, "00:00.00", { isPlaceholder: true }),
          times[2],
        ],
        runResults: [],
        names: new Map(),
      });
      rows[2] = { ...rows[2], runTime: "05:03.50" };

      const inserted = insertTime(rows, 0);

      expect(pairs(inserted)).toEqual([
        [90001, "p1", null, null],
        [90002, "p2", "05:01.00", "t1"],
        [90003, "p3", null, "t2"],
        [null, null, "05:03.50", "t3"],
      ]);
      expect(inserted.map(rowChanges)).toEqual([
        [],
        [],
        [],
        ["Captured 05:03.00 → 05:03.50"],
      ]);
    });
  });

  describe("insertAthlete", () => {
    it("moves the athletes below down one row, past the end, and leaves the times", () => {
      const rows = insertAthlete(open(), 1);

      expect(pairs(rows)).toEqual([
        [90001, "p1", "05:01.00", "t1"],
        [null, null, "05:02.00", "t2"],
        [90002, "p2", "05:03.00", "t3"],
        [90003, "p3", null, null],
      ]);
      expect(rows.flatMap(rowChanges)).toEqual([]);
    });

    it("moves a DNF with its athlete, and gives the time it leaves behind its captured value", () => {
      // A saved DNF has no time, though its row keeps the time's Capture.
      const saved = openReconciliation({
        saved: [
          {
            athleteNo: 90001,
            runTime: null,
            status: "dnf",
            positionCaptureId: "p1",
            timeCaptureId: "t1",
          },
        ],
        positions,
        times,
        runResults: [],
        names: new Map(),
      });

      const rows = insertAthlete(saved, 0);

      expect(pairs(rows)).toEqual([
        [null, null, "05:01.00", "t1"],
        [90001, "p1", null, null],
      ]);
      expect(rows.map((r) => r.status)).toEqual(["ok", "dnf"]);
      expect(rows.flatMap(rowChanges)).toEqual([]);
    });
  });

  describe("removeTime", () => {
    it("moves the times below up one row and leaves the athletes", () => {
      const rows = removeTime(open(), 0);

      expect(pairs(rows)).toEqual([
        [90001, "p1", "05:02.00", "t2"],
        [90002, "p2", "05:03.00", "t3"],
        [90003, "p3", null, null],
      ]);
      expect(rows.flatMap(rowChanges)).toEqual([]);
      expect(unplacedCaptures(rows, positions, times)).toEqual({
        positions: [],
        times: [
          { id: "t1", seq: 1, elapsedTime: "05:01.00", isPlaceholder: false },
        ],
      });
    });

    it("drops the row that insertTime added at the end", () => {
      expect(removeTime(insertTime(open(), 1), 1)).toEqual(open());
    });
  });

  describe("removeAthlete", () => {
    it("moves the athletes below up one row, each with its status, and leaves the times", () => {
      const opened = open();
      opened[1] = { ...opened[1], status: "dnf" };

      const rows = removeAthlete(opened, 0);

      expect(pairs(rows)).toEqual([
        [90002, "p2", "05:01.00", "t1"],
        [90003, "p3", "05:02.00", "t2"],
        [null, null, "05:03.00", "t3"],
      ]);
      expect(rows.map((r) => r.status)).toEqual(["dnf", "ok", "ok"]);
      expect(unplacedCaptures(rows, positions, times)).toEqual({
        positions: [{ id: "p1", position: 1, athleteNo: 90001 }],
        times: [],
      });
    });

    it("drops the row that insertAthlete added at the end", () => {
      expect(removeAthlete(insertAthlete(open(), 1), 1)).toEqual(open());
    });

    it("keeps a last row that still holds a Skip or a Missed finish", () => {
      const rows = openReconciliation({
        saved: [],
        positions: [positions[0], position("p2", 2, null)],
        times: [
          times[0],
          times[1],
          time("t3", 3, "00:00.00", { isPlaceholder: true }),
        ],
        runResults: [],
        names: new Map(),
      });

      expect(pairs(removeAthlete(rows, 0))).toEqual([
        [null, "p2", "05:01.00", "t1"],
        [null, null, "05:02.00", "t2"],
        [null, null, null, "t3"],
      ]);
    });
  });

  describe("insertRow and removeRow", () => {
    it("insert an empty row anywhere, the end included", () => {
      const empty = [null, null, null, null];
      const [first, second, third] = pairs(open());

      expect(pairs(insertRow(open(), 1))).toEqual([
        first,
        empty,
        second,
        third,
      ]);
      expect(pairs(insertRow(open(), 3))).toEqual([
        first,
        second,
        third,
        empty,
      ]);
    });

    it("remove the time and the athlete together", () => {
      const [first, , third] = pairs(open());

      expect(pairs(removeRow(open(), 1))).toEqual([first, third]);
    });

    it("drop an empty row that a removal leaves at the end", () => {
      const [first, second] = pairs(open());

      expect(pairs(removeRow(insertRow(open(), 2), 3))).toEqual([
        first,
        second,
      ]);
    });
  });

  describe("a DNF, DNS or DQ row in the middle of the heat", () => {
    const heatTimes = [
      time("t1", 1, "05:00.00"),
      time("t2", 2, "05:10.00"),
      time("t3", 3, "05:20.00"),
      time("t4", 4, "05:30.00"),
    ];
    const heatPositions = [90001, 90002, 90003, 90004, 90005].map(
      (athleteNo, i) => position(`p${i + 1}`, i + 1, athleteNo),
    );

    /** Five athletes, of whom 90003 has the status and time capture given. */
    function openWith(status: RunStatus, timeCaptureId: string | null) {
      const athlete = (athleteNo: number, captureId: string | null) => ({
        athleteNo,
        runTime: heatTimes.find((t) => t.id === captureId)?.elapsedTime ?? null,
        status: "ok" as RunStatus,
        positionCaptureId:
          heatPositions.find((p) => p.athleteNo === athleteNo)?.id ?? null,
        timeCaptureId: captureId,
      });
      return openReconciliation({
        saved: [
          athlete(90001, "t1"),
          athlete(90002, "t2"),
          { ...athlete(90003, timeCaptureId), runTime: null, status },
          athlete(90004, timeCaptureId ? "t4" : "t3"),
          athlete(90005, timeCaptureId ? null : "t4"),
        ],
        positions: heatPositions,
        times: heatTimes,
        runResults: [],
        names: new Map(),
      });
    }

    const athletesAndTimes = (rows: WorkingRow[]) =>
      rows.map((r) => [r.athleteNo, r.runTime]);

    it.each<RunStatus>(["dnf", "dns", "dq"])(
      "insertTime passes over a %s with neither a time nor a time capture",
      (status) => {
        const opened = openWith(status, null);

        const rows = insertTime(opened, 1);

        expect(athletesAndTimes(rows)).toEqual([
          [90001, "05:00.00"],
          [90002, null],
          [90003, null],
          [90004, "05:10.00"],
          [90005, "05:20.00"],
          [null, "05:30.00"],
        ]);
        expect(rows[2]).toEqual(opened[2]);
        expect(rows.map((r) => r.time?.id)).toEqual([
          "t1",
          undefined,
          undefined,
          "t2",
          "t3",
          "t4",
        ]);
      },
    );

    it.each<RunStatus>(["dnf", "dns", "dq"])(
      "removeTime passes over a %s with neither a time nor a time capture",
      (status) => {
        const opened = openWith(status, null);

        const rows = removeTime(opened, 1);

        expect(athletesAndTimes(rows)).toEqual([
          [90001, "05:00.00"],
          [90002, "05:20.00"],
          [90003, null],
          [90004, "05:30.00"],
          [90005, null],
        ]);
        expect(rows[2]).toEqual(opened[2]);
        expect(removeTime(insertTime(opened, 1), 1)).toEqual(opened);
      },
    );

    it("insertTime above that row puts the empty time in the row after it", () => {
      expect(athletesAndTimes(insertTime(openWith("dnf", null), 2))).toEqual([
        [90001, "05:00.00"],
        [90002, "05:10.00"],
        [90003, null],
        [90004, null],
        [90005, "05:20.00"],
        [null, "05:30.00"],
      ]);
    });

    it("removeTime on that row changes nothing", () => {
      const opened = openWith("dnf", null);

      expect(removeTime(opened, 2)).toEqual(opened);
    });

    it("moves times onto and off a DNF that has a time capture", () => {
      const opened = openWith("dnf", "t3");

      expect(athletesAndTimes(insertTime(opened, 1))).toEqual([
        [90001, "05:00.00"],
        [90002, null],
        [90003, "05:10.00"],
        [90004, "05:20.00"],
        [90005, "05:30.00"],
      ]);
      expect(athletesAndTimes(removeTime(opened, 1))).toEqual([
        [90001, "05:00.00"],
        [90002, "05:20.00"],
        [90003, "05:30.00"],
        [90004, null],
        [90005, null],
      ]);
    });

    it("moves times onto and off a DNF that has a typed time", () => {
      const opened = openWith("dnf", null);
      opened[2] = { ...opened[2], runTime: "05:15.00" };

      expect(athletesAndTimes(insertTime(opened, 1)).slice(1, 4)).toEqual([
        [90002, null],
        [90003, "05:10.00"],
        [90004, "05:15.00"],
      ]);
      expect(athletesAndTimes(removeTime(opened, 1)).slice(1, 4)).toEqual([
        [90002, "05:15.00"],
        [90003, "05:20.00"],
        [90004, "05:30.00"],
      ]);
    });

    it.each<RunStatus>(["dnf", "dns", "dq"])(
      "insertAthlete passes over a %s with neither a time nor a time capture",
      (status) => {
        const opened = openWith(status, null);

        const rows = insertAthlete(opened, 1);

        expect(pairs(rows)).toEqual([
          [90001, "p1", "05:00.00", "t1"],
          [null, null, "05:10.00", "t2"],
          [90003, "p3", null, null],
          [90002, "p2", "05:20.00", "t3"],
          [90004, "p4", "05:30.00", "t4"],
          [90005, "p5", null, null],
        ]);
        expect(rows[2]).toEqual(opened[2]);
        expect(rows.map((r) => r.status)).toEqual([
          "ok",
          "ok",
          status,
          "ok",
          "ok",
          "ok",
        ]);
      },
    );

    it.each<RunStatus>(["dnf", "dns", "dq"])(
      "removeAthlete passes over a %s with neither a time nor a time capture",
      (status) => {
        const opened = openWith(status, null);

        const rows = removeAthlete(opened, 1);

        expect(pairs(rows)).toEqual([
          [90001, "p1", "05:00.00", "t1"],
          [90004, "p4", "05:10.00", "t2"],
          [90003, "p3", null, null],
          [90005, "p5", "05:20.00", "t3"],
          [null, null, "05:30.00", "t4"],
        ]);
        expect(rows[2]).toEqual(opened[2]);
        expect(rows.map((r) => r.status)).toEqual([
          "ok",
          "ok",
          status,
          "ok",
          "ok",
        ]);
        expect(removeAthlete(insertAthlete(opened, 1), 1)).toEqual(opened);
      },
    );

    it("removeAthlete on that row takes out the whole row", () => {
      const opened = openWith("dnf", null);

      expect(removeAthlete(opened, 2)).toEqual(opened.toSpliced(2, 1));
    });

    it("insertAthlete above that row puts the empty athlete in the row after it", () => {
      const opened = openWith("dnf", null);

      const rows = insertAthlete(opened, 2);

      expect(athletesAndTimes(rows)).toEqual([
        [90001, "05:00.00"],
        [90002, "05:10.00"],
        [90003, null],
        [null, "05:20.00"],
        [90004, "05:30.00"],
        [90005, null],
      ]);
      expect(rows[2]).toEqual(opened[2]);
    });

    it("insertAthlete and insertTime above that row change nothing when no row below takes part", () => {
      const opened = openWith("dnf", null).slice(0, 3);
      opened.push({ ...opened[2], localId: "last", athleteNo: 90006 });

      expect(insertAthlete(opened, 2)).toEqual(opened);
      expect(insertTime(opened, 2)).toEqual(opened);
    });

    it("moves a DNF that has a time capture with the other athletes", () => {
      const opened = openWith("dnf", "t3");

      const inserted = insertAthlete(opened, 1);
      expect(pairs(inserted)).toEqual([
        [90001, "p1", "05:00.00", "t1"],
        [null, null, "05:10.00", "t2"],
        [90002, "p2", "05:20.00", "t3"],
        [90003, "p3", "05:30.00", "t4"],
        [90004, "p4", null, null],
        [90005, "p5", null, null],
      ]);
      expect(inserted[3].status).toBe("dnf");

      const removed = removeAthlete(opened, 1);
      expect(pairs(removed)).toEqual([
        [90001, "p1", "05:00.00", "t1"],
        [90003, "p3", "05:10.00", "t2"],
        [90004, "p4", "05:20.00", "t3"],
        [90005, "p5", "05:30.00", "t4"],
      ]);
      expect(removed[1].status).toBe("dnf");
    });

    it("moves a DNF that has a typed time with the other athletes", () => {
      const opened = openWith("dnf", null);
      opened[2] = { ...opened[2], runTime: "05:15.00" };

      const inserted = insertAthlete(opened, 1);
      expect(athletesAndTimes(inserted).slice(1, 4)).toEqual([
        [null, "05:10.00"],
        [90002, "05:15.00"],
        [90003, "05:20.00"],
      ]);
      expect(inserted[3].status).toBe("dnf");

      const removed = removeAthlete(opened, 1);
      expect(athletesAndTimes(removed).slice(1, 4)).toEqual([
        [90003, "05:10.00"],
        [90004, "05:15.00"],
        [90005, "05:20.00"],
      ]);
      expect(removed[1].status).toBe("dnf");
    });
  });

  it("keeps an Operator note with the Capture it was written after", () => {
    const note = (screen: OperatorNote["screen"]): OperatorNote => ({
      id: screen,
      anchor: 2,
      screen,
      body: "Two runners together",
      createdAt: "2027-01-01T08:00:00Z",
    });

    const rows = insertTime(open(), 1);
    const { byRow, heatLevel } = placeNotes(
      [note("timer"), note("position")],
      rows,
    );

    expect(heatLevel).toEqual([]);
    expect(rows.map((r) => byRow.get(r.localId)?.map((n) => n.id))).toEqual([
      undefined,
      ["position"],
      ["timer"],
      undefined,
    ]);
  });

  it("keeps the 'Saved, no capture' label on a moved Run result", () => {
    const opened = openReconciliation({
      saved: [],
      positions,
      times,
      runResults: [{ athleteNo: 90004, runTime: "05:04.00", status: "ok" }],
      names: new Map(),
    });

    const once = insertTime(opened, 0);
    expect(once.map(rowChanges)).toEqual([
      [],
      [],
      [],
      [],
      ["Saved, no capture"],
    ]);
    // Back where it was, without the label its time's neighbour had.
    expect(removeTime(once, 0)).toEqual(opened);
  });

  it("opens a saved heat again exactly as it was saved", () => {
    const opened = open();
    opened[2] = { ...opened[2], status: "dnf" };
    const rows = insertAthlete(removeTime(insertTime(opened, 1), 0), 2);

    const payload = reconciliationPayload(rows);
    const reopened = openReconciliation({
      saved: payload.map((r) => ({
        athleteNo: r.athlete_no,
        runTime: r.run_time,
        status: r.status,
        positionCaptureId: r.position_capture_id,
        timeCaptureId: r.time_capture_id,
      })),
      positions,
      times,
      runResults: [],
      names: new Map(),
    });

    expect(pairs(reopened)).toEqual([
      [90001, "p1", null, null],
      [90002, "p2", "05:02.00", "t2"],
      [null, null, "05:03.00", "t3"],
      [90003, "p3", null, null],
    ]);
    expect(reopened.map((r) => r.status)).toEqual(["ok", "ok", "ok", "dnf"]);
    expect(reconciliationPayload(reopened)).toEqual(payload);
    expect(reopened.map(rowChanges)).toEqual(rows.map(rowChanges));
  });
});
