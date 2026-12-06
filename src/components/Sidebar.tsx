import React from "react";
import {
  BookOpen,
  Clock,
  FileText,
  Home,
  PenTool,
  Plus,
  ScanSearch,
  Settings,
  X,
} from "lucide-react";
import type { NavPage, UserProfile } from "../types/textology";

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onNewDocument: () => void;
  profile: UserProfile;
  documentsCount: number;
  historyCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "home", label: "Главная", icon: Home },
  { id: "editor", label: "Редактор", icon: PenTool },
  { id: "detector", label: "Анализ и ИИ", icon: ScanSearch },
  { id: "documents", label: "Мои работы", icon: BookOpen },
  { id: "history", label: "История", icon: Clock },
  { id: "settings", label: "Настройки", icon: Settings },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Т";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  onNewDocument,
  profile,
  documentsCount,
  historyCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const handleSelect = (page: NavPage) => {
    onNavigate(page);
    onCloseMobile();
  };

  const handleCreate = () => {
    onNewDocument();
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Brand header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-slate-100">
        <button
          type="button"
          onClick={() => handleSelect("home")}
          className="flex items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-md"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-900 text-white">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Textology
            </div>
            <div className="text-[11px] leading-tight text-slate-500 truncate">
              Академический редактор
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          aria-label="Закрыть меню"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary New Document CTA */}
      <div className="px-4 pt-4 pb-2">
        <button
          type="button"
          onClick={handleCreate}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 active:bg-blue-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Новый документ</span>
        </button>
      </div>

      {/* Navigation links */}
      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto" aria-label="Основная навигация">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          const count =
            item.id === "documents"
              ? documentsCount
              : item.id === "history"
                ? historyCount
                : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? "page" : undefined}
              className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? "bg-blue-50 text-blue-900"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-blue-800" : "text-slate-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {count > 0 && (
                <span
                  className={`text-xs tabular-nums ${
                    isActive ? "text-blue-800 font-semibold" : "text-slate-400"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* User Profile footer */}
      <div className="border-t border-slate-200 p-3">
        <button
          type="button"
          onClick={() => handleSelect("settings")}
          className="w-full flex items-center gap-3 rounded-lg p-2 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-50 border border-teal-200 text-xs font-semibold text-teal-800">
            {getInitials(profile.name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 truncate">
              {profile.name || "Студент"}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {profile.institution || "Учебный профиль"}
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};
