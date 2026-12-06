import React from "react";
import { Loader2, Play } from "lucide-react";
import {
  CHANGE_LEVEL_LABELS,
  TONE_LABELS,
  TOOLS_META,
  type ChangeLevel,
  type ProcessingSettingsState,
  type ToneOption,
  type ToolId,
} from "../types/textology";

interface ProcessingSettingsProps {
  settings: ProcessingSettingsState;
  onChange: (next: ProcessingSettingsState) => void;
  onProcess: () => void;
  isProcessing: boolean;
  canProcess: boolean;
}

export const ProcessingSettings: React.FC<ProcessingSettingsProps> = ({
  settings,
  onChange,
  onProcess,
  isProcessing,
  canProcess,
}) => {
  const updateField = <K extends keyof ProcessingSettingsState>(
    key: K,
    value: ProcessingSettingsState[K]
  ) => {
    onChange({ ...settings, [key]: value });
  };

  const selectedToolMeta = TOOLS_META.find((t) => t.id === settings.tool) || TOOLS_META[0];

  return (
    <section className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs h-full">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
        <h2 className="text-sm font-semibold text-slate-900">Настройки обработки</h2>
      </div>

      <div className="flex-1 p-4 space-y-5 overflow-y-auto editor-scroll">
        {/* Tool Selection */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Инструмент</label>
          <div className="grid grid-cols-1 gap-1.5" role="radiogroup" aria-label="Режим обработки">
            {TOOLS_META.map((tool) => {
              const active = settings.tool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={isProcessing}
                  onClick={() => updateField("tool", tool.id as ToolId)}
                  className={`w-full text-left rounded-lg border px-3 py-2 transition-colors cursor-pointer disabled:opacity-60 ${
                    active
                      ? "border-blue-700 bg-blue-50/80 text-blue-950"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{tool.title}</span>
                    {tool.id === "balanced_rewrite" && (
                      <span className="text-[11px] font-medium text-cyan-800 whitespace-nowrap">
                        По умолчанию
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500 pt-0.5">
            {selectedToolMeta.shortDesc}
          </p>
        </div>

        {/* Tone Selection */}
        <div className="space-y-2 pt-3 border-t border-slate-100">
          <label className="block text-xs font-semibold text-slate-700">Тональность</label>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
            {(Object.keys(TONE_LABELS) as ToneOption[]).map((toneKey) => {
              const active = settings.tone === toneKey;
              return (
                <button
                  key={toneKey}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => updateField("tone", toneKey)}
                  className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                    active
                      ? "bg-white text-blue-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {TONE_LABELS[toneKey]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Change Degree */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Степень изменений</label>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
            {(Object.keys(CHANGE_LEVEL_LABELS) as ChangeLevel[]).map((levelKey) => {
              const active = settings.changeLevel === levelKey;
              return (
                <button
                  key={levelKey}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => updateField("changeLevel", levelKey)}
                  className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                    active
                      ? "bg-white text-blue-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {CHANGE_LEVEL_LABELS[levelKey]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Preservation Toggles */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-700">Ограничения и точность</div>

          <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
            <span className="text-xs text-slate-700">Сохранение структуры</span>
            <input
              type="checkbox"
              checked={settings.preserveStructure}
              disabled={isProcessing}
              onChange={(e) => updateField("preserveStructure", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
            <span className="text-xs text-slate-700">Сохранение терминологии</span>
            <input
              type="checkbox"
              checked={settings.preserveTerminology}
              disabled={isProcessing}
              onChange={(e) => updateField("preserveTerminology", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
            <span className="text-xs text-slate-700">Сохранение цитат и ссылок</span>
            <input
              type="checkbox"
              checked={settings.preserveCitations}
              disabled={isProcessing}
              onChange={(e) => updateField("preserveCitations", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
            <span className="text-xs text-slate-700">Сохранение авторского стиля</span>
            <input
              type="checkbox"
              checked={settings.preserveAuthorStyle}
              disabled={isProcessing}
              onChange={(e) => updateField("preserveAuthorStyle", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
            />
          </label>

          <label
            className="flex items-center justify-between gap-3 cursor-pointer select-none"
            title="Разнообразие длины предложений и отказ от шаблонных нейросетевых связок"
          >
            <span className="text-xs text-slate-700">Естественный ритм и ясность</span>
            <input
              type="checkbox"
              checked={settings.humanizeRhythm}
              disabled={isProcessing}
              onChange={(e) => updateField("humanizeRhythm", e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
            />
          </label>
        </div>

        {/* Custom Instructions */}
        <div className="space-y-1.5 pt-3 border-t border-slate-100">
          <label
            htmlFor="custom-instructions-input"
            className="block text-xs font-semibold text-slate-700"
          >
            Особые пожелания
          </label>
          <textarea
            id="custom-instructions-input"
            value={settings.customInstructions}
            disabled={isProcessing}
            onChange={(e) => updateField("customInstructions", e.target.value)}
            rows={3}
            placeholder="Например: сделай переходы между абзацами мягче, избегай пассивного залога в первом абзаце..."
            className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50"
          />
        </div>
      </div>

      {/* Primary Action */}
      <div className="p-4 border-t border-slate-200 bg-slate-50/70">
        <button
          type="button"
          onClick={onProcess}
          disabled={!canProcess || isProcessing}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 active:bg-blue-950 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer whitespace-nowrap"
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>Обрабатываем текст...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current shrink-0" />
              <span>Обработать текст</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
};
