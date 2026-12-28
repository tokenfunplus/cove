import { expect, test } from "vitest";
import { parseMediaExport } from "./browser-app-export";

test("media filenames require a plain, matching extension before and after normalization", () => {
  const jpeg = "data:image/jpeg;base64,/9j/2Q==";
  for (const name of ["photo.JPG", "photo.JpEg", "a".repeat(176) + ".jpg"]) {
    expect(parseMediaExport(name, jpeg).file.type).toBe("image/jpeg");
  }
  for (const name of [
    undefined, 42, "jpg", ".jpg", " photo.jpg", "../print.jpg", "print.jpg.html", "photo.jpg ",
    "photo\uFF0Ejpg", "photo.\uFF4Apg", "dir\uFF0Fphoto.jpg", "photo\u202E.jpg", "a".repeat(177) + ".jpg",
  ]) {
    expect(() => parseMediaExport(name, jpeg)).toThrow(/filename/);
  }
  expect(() => parseMediaExport("photo.png", jpeg)).toThrow(/matching media format/);
});
