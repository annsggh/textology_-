import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { loadSettings, saveSettings } from "./storage";
import { DEFAULT_APP_SETTINGS } from "./storage";

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function installLocalStorage(): void {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
}

beforeEach(installLocalStorage);

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("round-trips editing settings including author-style preservation", () => {
  const settings = {
    ...DEFAULT_APP_SETTINGS,
    defaults: {
      ...DEFAULT_APP_SETTINGS.defaults,
      tool: "proofreading" as const,
      changeLevel: "minimal" as const,
      preserveAuthorStyle: false,
    },
  };

  saveSettings(settings);

  assert.deepEqual(loadSettings(), settings);
});

test("migrates older saved settings with author-style preservation enabled", () => {
  localStorage.setItem(
    "textology_settings_v1",
    JSON.stringify({
      defaults: {
        tool: "academic_style",
        preserveStructure: false,
      },
    })
  );

  const loaded = loadSettings();
  assert.equal(loaded.defaults.tool, "academic_style");
  assert.equal(loaded.defaults.preserveStructure, false);
  assert.equal(loaded.defaults.preserveAuthorStyle, true);
});
