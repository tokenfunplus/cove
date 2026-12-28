import { expect, test } from "vitest";
import { availableMethods, hostGrant, routesTo, sdkMethods, serviceRule } from "./browser-app-contract";

const features = {
  deviceSpeech: true, managedSpeech: true, recording: true, camera: true, expand: true, panel: true,
  liveReply: true, chromeSetup: true, reviewContext: true, inlineHeight: true, panelDraft: true,
};

test("installed and inline contexts never advertise internal or Chrome-only operations", () => {
  expect(availableMethods(false, features)).toEqual(
    Object.keys(sdkMethods).filter(name => !routesTo(name, "extension") && !routesTo(name, "inline")),
  );
  expect(availableMethods(true, features)).toEqual([
    "ui.getContext", "ui.onContextChange", "ui.openPanel", "ui.setInlineHeight", "ui.openPanelWithDraft",
  ]);
  expect(availableMethods(true, { ...features, panel: false, panelDraft: false, inlineHeight: false }))
    .toEqual(["ui.getContext", "ui.onContextChange"]);
  expect(availableMethods(false, { ...features, liveReply: false })).not.toContain("chat.updateReply");
  expect(serviceRule("chat.updateReply")).toBeUndefined();
  expect(availableMethods(false, { ...features, reviewContext: false })).not.toContain("ui.reviewContext");
  expect(availableMethods(false, { ...features, chromeSetup: false })).not.toContain("ui.openChromeSetup");
  for (const method of ["ui.openChromeSetup", "ui.reviewContext", "ui.setInlineHeight", "ui.openPanelWithDraft"]) {
    expect(serviceRule(method)).toBeUndefined();
  }
  for (const method of ["speech.autoplay", "chat.attach"]) {
    expect(serviceRule(method)).toBeDefined();
    expect(availableMethods(false, features)).not.toContain(method);
  }
});

test("media export support is a local context query on export surfaces", () => {
  expect(routesTo("media.supportsExport", "context")).toBe(true);
  expect(serviceRule("media.supportsExport")).toBeUndefined();
  expect(availableMethods(false, features)).toContain("media.supportsExport");
  expect(availableMethods(true, features)).not.toContain("media.supportsExport");
});

test("camera requests require a supported live surface and a reviewed copy grant", () => {
  expect(availableMethods(false, features)).toContain("camera.capture");
  expect(availableMethods(false, { ...features, camera: false })).not.toContain("camera.capture");
  expect(availableMethods(true, features)).not.toContain("camera.capture");
  expect(routesTo("camera.capture", "tool")).toBe(true);
  expect(hostGrant("camera.capture")).toBe("camera.capture");
  expect(serviceRule("camera.capture")).toEqual({ fields: [], revision: "always" });
  expect(sdkMethods["camera.capture"]).not.toHaveProperty("preview");
});

test.each(["audio.open", "audio.save"] as const)("%s requires a reviewed grant in the installed App", method => {
  expect(availableMethods(false, features)).toContain(method);
  expect(availableMethods(true, features)).not.toContain(method);
  expect(routesTo(method, "tool")).toBe(true);
  expect(hostGrant(method)).toBe(method === "audio.open" ? "audio.open" : "files.save");
  expect(serviceRule(method)).toEqual({ fields: [], revision: "always" });
  expect(sdkMethods[method]).not.toHaveProperty("preview");
});

test("device and managed speech share controls, while recording depends on microphone support", () => {
  const methods = (deviceSpeech: boolean, managedSpeech: boolean) =>
    availableMethods(false, { ...features, deviceSpeech, managedSpeech, recording: false })
      .filter(name => name.startsWith("speech."));
  expect(methods(false, false)).toEqual(["speech.transcribe"]);
  expect(methods(true, false)).toEqual(["speech.speak", "speech.stop", "speech.setAutoplay", "speech.transcribe"]);
  expect(methods(false, true)).toEqual(["speech.read", "speech.stop", "speech.setAutoplay", "speech.transcribe"]);
});

test("host controls never become generic service calls and reviewed tools retain grant aliases", () => {
  for (const name of ["speech.stopRecording", "speech.endCall", "images.clearPixelModel"]) {
    expect(routesTo(name, "tool")).toBe(true);
    expect(serviceRule(name)).toBeUndefined();
  }
  expect(hostGrant("speech.autoplay")).toBe("speech.speak");
  expect(hostGrant("speech.read")).toBe("speech.speak");
  expect(hostGrant("images.generatePixel")).toBe("images.generate");
  expect(hostGrant("ui.confirm")).toBeNull();
});
