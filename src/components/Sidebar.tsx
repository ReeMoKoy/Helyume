import {
  Check,
  MessageSquare,
  MessageSquarePlus,
  Monitor,
  Pencil,
  Search,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Conversation } from '../lib/storage';
import { RJLogo } from './HelyumeLogo';

export type AppSectionTab = 'home' | 'chat' | 'community' | 'login' | 'pc-control';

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
    <div className="flex h-full w-[272px] flex-col bg-[#1E1F20] text-[#E3E3E3] select-none">
      {/* Header row (mobile drawer close + brand) */}
      <div className="flex items-center justify-between px-4 h-14 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isDrawer) onCloseMobile();
          }}
          className="inline-flex items-center gap-2.5 text-left hover:opacity-90 transition-opacity cursor-pointer"
        >
          <RJLogo className="w-5 h-5 block shrink-0" />
          <span className="font-display text-[17px] font-medium tracking-tight text-[#E3E3E3]">
            RJ-Helyume
          </span>
        </button>

        {isDrawer ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Menüyü kapat"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#C4C7C5] hover:bg-[#333537] hover:text-[#E3E3E3] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowSearch((prev) => !prev)}
            aria-label="Sohbetlerde ara"
            title="Sohbetlerde ara"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              showSearch
                ? 'bg-[#333537] text-[#E3E3E3]'
                : 'text-[#C4C7C5] hover:bg-[#333537] hover:text-[#E3E3E3]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary New Chat + Navigation */}
      <div className="px-3 pt-1 pb-2 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isDrawer) onCloseMobile();
          }}
          className="w-full inline-flex items-center gap-3 px-4 py-2.5 rounded-full bg-[#282A2C] hover:bg-[#333537] text-[13.5px] font-medium text-[#E3E3E3] transition-colors cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4 text-[#C4C7C5] shrink-0" aria-hidden="true" />
          <span>Yeni sohbet</span>
        </button>

        <nav aria-label="Uygulama bölümleri" className="pt-2 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onNavigateTab('chat');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'chat' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#282A2C] text-[#E3E3E3] font-medium'
                : 'text-[#C4C7C5] hover:bg-[#282A2C]/70 hover:text-[#E3E3E3]'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Sohbet</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigateTab('community');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'community' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'community'
                ? 'bg-[#282A2C] text-[#E3E3E3] font-medium'
                : 'text-[#C4C7C5] hover:bg-[#282A2C]/70 hover:text-[#E3E3E3]'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Topluluk</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigateTab('pc-control');
              if (isDrawer) onCloseMobile();
            }}
            aria-current={activeTab === 'pc-control' ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-[13.5px] transition-colors cursor-pointer ${
              activeTab === 'pc-control'
                ? 'bg-[#282A2C] text-[#A8C7FA] font-medium'
                : 'text-[#C4C7C5] hover:bg-[#282A2C]/70 hover:text-[#E3E3E3]'
            }`}
          >
            <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Uzak PC</span>
          </button>
        </nav>

        {(showSearch || isDrawer) ? (
          <div className="pt-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#8E918F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={isDrawer ? undefined : searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Sohbetlerde ara..."
                aria-label="Sohbet başlıklarında ara"
                className="w-full rounded-full bg-[#131314] border border-white/10 pl-9 pr-3 py-1.5 text-xs text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Recent Conversations */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <div className="flex items-center justify-between px-3 pb-2">
          <span className="text-[12px] font-medium text-[#C4C7C5]">Son sohbetler</span>
          <span className="text-[11px] text-[#8E918F] tabular-nums">{conversations.length}</span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-[12px] leading-relaxed text-[#8E918F]">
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
                      className="flex items-center gap-1 rounded-full bg-[#282A2C] border border-[#A8C7FA]/60 px-3 py-1.5"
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
                        className="flex-1 min-w-0 bg-transparent text-[13px] text-[#E3E3E3] focus:outline-none"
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
                        className="p-1 text-[#8E918F] hover:text-[#E3E3E3] cursor-pointer"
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
                  className={`group flex items-center gap-1 rounded-full pr-1 transition-colors ${
                    isActive
                      ? 'bg-[#004A77]/55 text-[#C2E7FF]'
                      : 'text-[#E3E3E3] hover:bg-[#282A2C]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChat(conv.id);
                      if (isDrawer) onCloseMobile();
                    }}
                    className="flex-1 min-w-0 px-3.5 py-2 text-left cursor-pointer"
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
                      className="p-1.5 rounded-full text-[#8E918F] hover:text-[#E3E3E3] hover:bg-white/10 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteChat(conv.id)}
                      aria-label={`Sohbeti sil: ${conv.title}`}
                      className="p-1.5 rounded-full text-[#8E918F] hover:text-[#F28B82] hover:bg-white/10 cursor-pointer"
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
          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors cursor-pointer ${
            activeTab === 'login' ? 'bg-[#282A2C]' : 'hover:bg-[#282A2C]'
          }`}
        >
          <div className="w-8 h-8 rounded-full bg-[#333537] text-[#A8C7FA] flex items-center justify-center shrink-0 text-xs font-semibold">
            {isAuthenticated ? (
              <span>{userLabel.slice(0, 1).toUpperCase()}</span>
            ) : (
              <UserRound className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-[#E3E3E3] truncate">{userLabel}</p>
            <p className="text-[11px] text-[#8E918F] truncate">{userSublabel}</p>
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
        className={`hidden md:block shrink-0 h-full overflow-hidden border-r border-white/[0.06] bg-[#1E1F20] transition-[width] duration-200 ease-out ${
          isOpen ? 'w-[272px]' : 'w-0 border-r-0'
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
