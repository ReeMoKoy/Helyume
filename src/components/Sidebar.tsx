import {
  Check,
  LayoutGrid,
  MessageSquare,
  MessageSquarePlus,
  Monitor,
  Pencil,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Conversation } from '../lib/storage';
import { RJLogo } from './HelyumeLogo';

export type AppSectionTab = 'home' | 'chat' | 'apps' | 'login' | 'pc-control';

interface SidebarProps {
  isOpen: boolean;
  isMobileOpen: boolean;
  activeTab: AppSectionTab;
  isAuthenticated: boolean;
  userLabel: string;
  userSublabel: string;
  conversations: Conversation[];
  activeId: string | null;
  onCloseMobile: () => void;
  onNavigateTab: (tab: AppSectionTab) => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat: (id: string, nextTitle: string) => void;
  onDeleteChat: (id: string) => void;
}

export function Sidebar({
  isOpen,
  isMobileOpen,
  activeTab,
  isAuthenticated,
  userLabel,
  userSublabel,
  conversations,
  activeId,
  onCloseMobile,
  onNavigateTab,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (showSearch && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [showSearch]);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingId) {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen, editingId, onCloseMobile]);

  const filtered = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return conversations;
    return conversations.filter((conv) => conv.title.toLowerCase().includes(clean));
  }, [conversations, query]);

  const commitEdit = () => {
    if (!editingId) return;
    const clean = draftTitle.trim();
    if (clean) {
      onRenameChat(editingId, clean);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const renderPanelContent = (isDrawer: boolean) => (
    <div className="flex h-full w-[264px] flex-col bg-[#15161A] text-[#EAECEF] select-none">
      {/* Header row (mobile drawer close + brand) */}
      <div className="flex items-center justify-between px-4 h-14 shrink-0 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isDrawer) onCloseMobile();
          }}
          className="inline-flex items-center gap-2.5 text-left hover:opacity-90 transition-opacity cursor-pointer"
        >
          <RJLogo className="w-5 h-5 block shrink-0" />
          <span className="font-display text-[16.5px] font-semibold tracking-tight text-white">
            RJ-Helyume
          </span>
        </button>

        {isDrawer ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Menüyü kapat"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#B8BCC4] hover:bg-[#22242A] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowSearch((prev) => !prev)}
            aria-label="Sohbetlerde ara"
            title="Sohbetlerde ara"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              showSearch
                ? 'bg-[#22242A] text-[#A8C7FA]'
                : 'text-[#B8BCC4] hover:bg-[#22242A] hover:text-white'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary New Chat + Navigation */}
      <div className="px-3 pt-3 pb-2 space-y-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isDrawer) onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#A8C7FA]/12 hover:bg-[#A8C7FA]/18 border border-[#A8C7FA]/25 text-[13.5px] font-medium text-[#E3EEFF] transition-colors cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4 text-[#A8C7FA] shrink-0" aria-hidden="true" />
          <span>Yeni sohbet</span>
        </button>

        <nav aria-label="Çalışma alanı" className="pt-1 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onNavigateTab('chat');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'chat' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#22242A] text-white font-medium'
                : 'text-[#B8BCC4] hover:bg-[#22242A]/60 hover:text-white'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Playground</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigateTab('apps');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'apps' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'apps'
                ? 'bg-[#22242A] text-[#A8C7FA] font-medium'
                : 'text-[#B8BCC4] hover:bg-[#22242A]/60 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Apps</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigateTab('pc-control');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'pc-control' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'pc-control'
                ? 'bg-[#22242A] text-[#A8C7FA] font-medium'
                : 'text-[#B8BCC4] hover:bg-[#22242A]/60 hover:text-white'
            }`}
          >
            <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Uzak PC</span>
          </button>
        </nav>

        {(showSearch || isDrawer) ? (
          <div className="pt-1">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#868A94] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={isDrawer ? undefined : searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Oturumlarda ara..."
                aria-label="Sohbet başlıklarında ara"
                className="w-full rounded-xl bg-[#111214] border border-white/10 pl-9 pr-3 py-1.5 text-xs text-[#EAECEF] placeholder:text-[#868A94] focus:outline-none focus:border-[#A8C7FA]/60"
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Recent Conversations */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <div className="flex items-center justify-between px-3 pb-2">
          <span className="text-[12px] font-medium text-[#868A94]">Son oturumlar</span>
          <span className="font-mono text-[11px] text-[#868A94] tabular-nums">
            {conversations.length}
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-[12px] leading-relaxed text-[#868A94]">
            {conversations.length === 0
              ? 'İlk mesajını gönderdiğinde başlık otomatik oluşur.'
              : 'Eşleşen sohbet bulunamadı.'}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filtered.map((conv) => {
              const isActive = conv.id === activeId && activeTab === 'chat';
              const isEditing = editingId === conv.id;

              if (isEditing) {
                return (
                  <li key={conv.id} className="py-0.5">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        commitEdit();
                      }}
                      className="flex items-center gap-1 rounded-xl bg-[#22242A] border border-[#A8C7FA]/60 px-3 py-1.5"
                    >
                      <input
                        ref={editInputRef}
                        type="text"
                        maxLength={80}
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setEditingId(null);
                            setDraftTitle('');
                          }
                        }}
                        aria-label="Sohbet başlığını düzenle"
                        className="flex-1 min-w-0 bg-transparent text-[13px] text-[#EAECEF] focus:outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Başlığı kaydet"
                        className="p-1 text-[#A8C7FA] hover:text-white cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setDraftTitle('');
                        }}
                        aria-label="Düzenlemeyi iptal et"
                        className="p-1 text-[#868A94] hover:text-[#EAECEF] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </li>
                );
              }

              return (
                <li
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-xl pr-1 transition-colors ${
                    isActive
                      ? 'bg-[#004A77]/45 text-[#D3E8FF]'
                      : 'text-[#EAECEF] hover:bg-[#22242A]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChat(conv.id);
                      if (isDrawer) onCloseMobile();
                    }}
                    className="flex-1 min-w-0 px-3 py-2 text-left cursor-pointer"
                    title={conv.title}
                  >
                    <span className="block truncate text-[13px] font-normal leading-snug">
                      {conv.title}
                    </span>
                  </button>

                  <div className="flex items-center shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(conv.id);
                        setDraftTitle(conv.title);
                      }}
                      aria-label={`Başlığı düzenle: ${conv.title}`}
                      className="p-1.5 rounded-lg text-[#868A94] hover:text-[#EAECEF] hover:bg-white/10 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteChat(conv.id)}
                      aria-label={`Sohbeti sil: ${conv.title}`}
                      className="p-1.5 rounded-lg text-[#868A94] hover:text-[#F28B82] hover:bg-white/10 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Account / Auth Card */}
      <div className="p-3 border-t border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigateTab('login');
            if (isDrawer) onCloseMobile();
          }}
          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
            activeTab === 'login' ? 'bg-[#22242A]' : 'hover:bg-[#22242A]'
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-[#2B2D34] text-[#A8C7FA] flex items-center justify-center shrink-0 text-xs font-semibold">
            {isAuthenticated ? (
              <span>{userLabel.slice(0, 1).toUpperCase()}</span>
            ) : (
              <UserRound className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-[#EAECEF] truncate">{userLabel}</p>
            <p className="text-[11px] text-[#868A94] truncate">{userSublabel}</p>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Left Rail */}
      <aside
        aria-label="RJ-Helyume kenar çubuğu"
        className={`hidden md:block shrink-0 h-full overflow-hidden border-r border-white/[0.07] bg-[#15161A] transition-[width] duration-200 ease-out ${
          isOpen ? 'w-[264px]' : 'w-0 border-r-0'
        }`}
      >
        {renderPanelContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isMobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="RJ-Helyume menü"
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={onCloseMobile}
          />
          <div className="relative z-50 h-full shadow-2xl">
            {renderPanelContent(true)}
          </div>
        </div>
      ) : null}
    </>
  );
}
