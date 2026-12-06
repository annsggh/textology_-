import React from "react";
import { Menu, Plus, Save } from "lucide-react";
import type { NavPage, UserProfile } from "../types/textology";

interface HeaderProps {
  activePage: NavPage;
  documentTitle: string;
  hasUnsavedSource: boolean;
  onOpenMobileMenu: () => void;
  onNewDocument: () => void;
  onSaveDocument?: () => void;
  onNavigate: (page: NavPage) => void;
  profile: UserProfile;
}

const PAGE_TITLES: Record<NavPage, string> = {
  home: "Главная",
  editor: "Редактор",
  detector: "Детектор ИИ и SEO",
  documents: "Мои работы",
  history: "История операций",
  settings: "Настройки",
};

export const Header: React.FC<HeaderProps> = ({
  activePage,
  documentTitle,
  hasUnsavedSource,
  onOpenMobileMenu,
  onNewDocument,
  onSaveDocument,
  onNavigate,
  profile,
}) => {
  const firstInitial = (profile.name.trim()[0] || "Т").toUpperCase();

  return (
    <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
      {/* Zone 1: Mobile menu trigger + Contextual title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden inline-flex h-10 w-10 -ml-1.5 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
          aria-label="Открыть навигацию"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="font-semibold text-slate-900 whitespace-nowrap shrink-0">
            {PAGE_TITLES[activePage]}
          </span>
          {activePage === "editor" && (
            <>
              <span className="text-slate-300 shrink-0" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 truncate max-w-[180px] sm:max-w-[320px]">
                {documentTitle || "Новый фрагмент"}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Zone 2: Subtitle only on wide screens, quiet & single line */}
      <div className="hidden xl:block text-xs text-slate-500 whitespace-nowrap truncate">
        Textology · Интеллектуальное редактирование академических текстов
      </div>

      {/* Zone 3: Single primary action + Profile avatar */}
      <div className="flex items-center gap-3 shrink-0">
        {activePage === "editor" && onSaveDocument ? (
          <button
            type="button"
            onClick={onSaveDocument}
            disabled={!hasUnsavedSource}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-45 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 text-blue-800 shrink-0" />
            <span>Сохранить работу</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onNewDocument}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Новый документ</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate("settings")}
          title={`${profile.name} — Настройки профиля`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-900 transition-colors shrink-0 cursor-pointer"
        >
          {firstInitial}
        </button>
      </div>
    </header>
  );
};
