import React, { useState } from "react";
import { Check, Download, Trash2 } from "lucide-react";
import {
  CHANGE_LEVEL_LABELS,
  TONE_LABELS,
  TOOLS_META,
  type AppSettings,
  type ChangeLevel,
  type SavedDocument,
  type ToneOption,
  type ToolId,
} from "../types/textology";
import { parseProtectedFragments } from "../utils/preservation";

interface SettingsPageProps {
  settings: AppSettings;
  documents: SavedDocument[];
  onSaveSettings: (next: AppSettings) => void;
  onResetAllData: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  documents,
  onSaveSettings,
  onResetAllData,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [alwaysProtectRaw, setAlwaysProtectRaw] = useState(settings.alwaysProtect.join(", "));
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: AppSettings = {
      ...draft,
      alwaysProtect: parseProtectedFragments(alwaysProtectRaw),
    };
    onSaveSettings(updated);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      application: "Textology",
      documents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `textology-works-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-8 py-8 space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Настройки</h1>
        <p className="mt-1 text-sm text-slate-500">
          Персональный профиль, параметры редактора по умолчанию и управление локальными данными
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Profile */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Профиль автора</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="profile-name" className="block text-xs font-semibold text-slate-700">
                Имя и фамилия
              </label>
              <input
                id="profile-name"
                type="text"
                value={draft.profile.name}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, name: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="profile-inst" className="block text-xs font-semibold text-slate-700">
                Учебное заведение / курс
              </label>
              <input
                id="profile-inst"
                type="text"
                value={draft.profile.institution}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, institution: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>
        </section>

        {/* Default Editor Parameters */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Параметры редактора по умолчанию</h2>
            <p className="mt-1 text-xs text-slate-500">
              Эти настройки будут автоматически применяться при создании нового документа
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="def-tool" className="block text-xs font-semibold text-slate-700">
                Режим обработки
              </label>
              <select
                id="def-tool"
                value={draft.defaults.tool}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, tool: e.target.value as ToolId },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none"
              >
                {TOOLS_META.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="def-tone" className="block text-xs font-semibold text-slate-700">
                Тональность
              </label>
              <select
                id="def-tone"
                value={draft.defaults.tone}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, tone: e.target.value as ToneOption },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none"
              >
                {(Object.keys(TONE_LABELS) as ToneOption[]).map((key) => (
                  <option key={key} value={key}>
                    {TONE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="def-level" className="block text-xs font-semibold text-slate-700">
                Степень изменений
              </label>
              <select
                id="def-level"
                value={draft.defaults.changeLevel}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, changeLevel: e.target.value as ChangeLevel },
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none"
              >
                {(Object.keys(CHANGE_LEVEL_LABELS) as ChangeLevel[]).map((key) => (
                  <option key={key} value={key}>
                    {CHANGE_LEVEL_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-700">Сохранение структуры текста</span>
              <input
                type="checkbox"
                checked={draft.defaults.preserveStructure}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, preserveStructure: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-700">Сохранение академической терминологии</span>
              <input
                type="checkbox"
                checked={draft.defaults.preserveTerminology}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, preserveTerminology: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-700">Сохранение цитат и ссылок</span>
              <input
                type="checkbox"
                checked={draft.defaults.preserveCitations}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, preserveCitations: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm text-slate-700">
                Живой авторский ритм (снижение шаблонности ИИ)
              </span>
              <input
                type="checkbox"
                checked={draft.defaults.humanizeRhythm}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaults: { ...draft.defaults, humanizeRhythm: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-700"
              />
            </label>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <label htmlFor="always-protect" className="block text-xs font-semibold text-slate-700">
              Постоянные термины для защиты («Сохранить без изменений»)
            </label>
            <textarea
              id="always-protect"
              rows={2}
              value={alwaysProtectRaw}
              onChange={(e) => setAlwaysProtectRaw(e.target.value)}
              placeholder="Например: ФГОС ВО, ГОСТ 7.32-2017, коэффициент Спирмена"
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            {savedNotice && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800">
                <Check className="h-3.5 w-3.5" />
                <span>Настройки сохранены</span>
              </span>
            )}
            <button
              type="submit"
              className="rounded-lg bg-blue-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors cursor-pointer"
            >
              Сохранить настройки
            </button>
          </div>
        </section>
      </form>

      {/* Local Data Management */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Хранение и экспорт данных</h2>
          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
            Документы и история операций хранятся локально в браузере. Текст передаётся на сервер
            только в момент нажатия кнопки «Обработать текст».
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={documents.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-blue-800" />
            <span>Экспортировать работы (JSON)</span>
          </button>

          {confirmWipe ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetAllData();
                  setConfirmWipe(false);
                }}
                className="rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 transition-colors cursor-pointer"
              >
                Удалить все работы и историю
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Отмена
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Очистить локальные данные</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
