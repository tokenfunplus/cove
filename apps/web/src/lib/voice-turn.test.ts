import {expect, test} from "vitest";
import {VoiceTurn} from "./voice-turn";

function feed(turn: VoiceTurn, ms: number, amplitude = 0) {
  // The sign changes preserve the requested RMS and avoid a DC input.
  const frame = Int16Array.from({length: 320}, (_, i) => i % 16 < 8 ? amplitude : -amplitude);
  for (let time = 0; time < ms; time += 20) turn.push(frame);
}

test("waits through steady room noise and an isolated click", () => {
  const turn = new VoiceTurn();
  feed(turn, 240, 65);
  feed(turn, 40, 4000);
  feed(turn, 1500, 70);
  expect(turn.activity).toBe("waiting");
  expect(turn.finished).toBe(false);
  feed(turn, 24_000, 65);
  expect(turn.finished).toBe(true);
  expect(turn.end).toBe(0);
});

test("starts on quiet sustained speech, ignores a short pause and ends after trailing silence", () => {
  const turn = new VoiceTurn();
  feed(turn, 500, 14);
  feed(turn, 440, 70);
  expect(turn.activity).toBe("speaking");
  expect(turn.start).toBe(240);
  feed(turn, 620, 13);
  expect(turn.activity).toBe("pause");
  expect(turn.finished).toBe(false);
  feed(turn, 400, 55);
  expect(turn.activity).toBe("speaking");
  expect(turn.end).toBe(1960);
  feed(turn, 1040, 14);
  expect(turn.finished).toBe(true);
});

test("recognizes speech already underway when capture opens", () => {
  const turn = new VoiceTurn();
  feed(turn, 160, 500);
  for (const amplitude of [400, 600, 450, 550, 410, 560]) feed(turn, 40, amplitude);
  expect(turn.activity).toBe("speaking");
  expect(turn.start).toBe(0);
  feed(turn, 1260, 25);
  expect(turn.finished).toBe(true);
});

test("does not treat loud steady startup noise or a click as speech", () => {
  const turn = new VoiceTurn();
  feed(turn, 240, 500);
  feed(turn, 40, 6500);
  feed(turn, 1000, 505);
  expect(turn.activity).toBe("waiting");
});

test("ignores a short ringing click over loud startup noise", () => {
  const turn = new VoiceTurn();
  feed(turn, 240, 500);
  for (const amplitude of [800, 500, 800]) feed(turn, 20, amplitude);
  feed(turn, 23_700, 500);
  expect(turn.activity).toBe("waiting");
  expect(turn.finished).toBe(true);
  expect(turn.end).toBe(0);
});
