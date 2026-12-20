import {
  ArrowUpRight,
  Code2,
  Database,
  FileText,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Mic,
  Monitor,
  Presentation,
  Search,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useMemo, useState, type ComponentType } from 'react';

export type StudioAppCategory =
  | 'all'
  | 'coding'
  | 'desktop'
  | 'media'
  | 'productivity';

export interface StudioAppTemplate {
  id: string;
  title: string;
  description: string;
  category: Exclude<StudioAppCategory, 'all'>;
  categoryLabel: string;
  target: 'playground' | 'pc-control' | 'live';
  targetLabel: string;
  prompt: string;
  icon: ComponentType<{ className?: string }>;
}

const CATEGORY_TABS: Array<{ id: StudioAppCategory; label: string }> = [
  { id: 'all', label: 'Tümü' },
  { id: 'coding', label: 'Kodlama & Web' },
  { id: 'desktop', label: 'Masaüstü' },
  { id: 'media', label: 'Medya & Ses' },
  { id: 'productivity', label: 'Üretkenlik' },
];

const STUDIO_APPS: StudioAppTemplate[] = [
  {
    id: 'web-builder',
    title: 'Web Uygulaması Üretici',
    description:
      'Modern React ve Tailwind CSS ile tek seferde çalışan bileşenler ve tam arayüzler oluştur.',
    category: 'coding',
    categoryLabel: 'Kodlama & Web',
    target: 'playground',
    targetLabel: 'Playground',
    prompt:
      'React ve Tailwind CSS kullanarak temiz karanlık temalı, duyarlı bir görev ve proje panosu bileşeni tasarla ve çalışan tam kodu yaz.',
    icon: LayoutGrid,
  },
  {
    id: 'ppt-copilot',
    title: 'Sunum ve Slayt Asistanı',
    description:
      'Bilgisayarında PowerPoint’i açıp başlık ve içeriklerle 4 slaytlık sunumu otomatik hazırlar.',
    category: 'desktop',
    categoryLabel: 'Masaüstü',
    target: 'pc-control',
    targetLabel: 'Uzak PC',
    prompt: "PowerPoint'te 4 slaytlık 'Yapay Zeka Geleceği' sunumu hazırla",
    icon: Presentation,
  },
  {
    id: 'code-debugger',
    title: 'Kod İnceleme ve Hata Ayıklama',
    description:
      'Hata çıktılarını ve TypeScript/Python fonksiyonlarını satır satır analiz edip temiz çözüm üretir.',
    category: 'coding',
    categoryLabel: 'Kodlama & Web',
    target: 'playground',
    targetLabel: 'Playground',
    prompt:
      'Aşağıdaki fonksiyon için olası performans ve tip hatalarını tespit edip daha temiz bir TypeScript sürümü öner (kodu yapıştırmamı bekle):',
    icon: Code2,
  },
  {
    id: 'browser-researcher',
    title: 'Tarayıcı ve Web Ajanı',
    description:
      'Ana bilgisayarında Chrome’u açar, hedef siteye gider ve ekranda gereken adımları fareyle tamamlar.',
    category: 'desktop',
    categoryLabel: 'Masaüstü',
    target: 'pc-control',
    targetLabel: 'Uzak PC',
    prompt: 'Chrome’u aç ve youtube.com adresine git',
    icon: Globe,
  },
  {
    id: 'live-voice-studio',
    title: 'Canlı Sesli Stüdyo',
    description:
      'Mikrofonunla düşük gecikmeli çift yönlü sesli görüşme başlatarak beyin fırtınası yap.',
    category: 'media',
    categoryLabel: 'Medya & Ses',
    target: 'live',
    targetLabel: 'Canlı Ses',
    prompt: '',
    icon: Mic,
  },
  {
    id: 'media-inspector',
    title: 'Görsel ve Video Analiz Stüdyosu',
    description:
      'Ekran görüntüsü, UI tasarımı veya kısa video karelerini inceleyip ayrıntılı geri bildirim al.',
    category: 'media',
    categoryLabel: 'Medya & Ses',
    target: 'playground',
    targetLabel: 'Playground',
    prompt:
      'Bir sonraki mesajda paylaşacağım ekran görüntüsü veya videoyu arayüz düzeni, okunabilirlik ve geliştirme önerileri açısından incele.',
    icon: ImageIcon,
  },
  {
    id: 'desktop-workspace',
    title: 'Masaüstü Görev Otomasyonu',
    description:
      'Not Defteri, dosya gezgini veya BlueStacks gibi açık pencereler arasında geçiş yapıp işlem yürütür.',
    category: 'desktop',
    categoryLabel: 'Masaüstü',
    target: 'pc-control',
    targetLabel: 'Uzak PC',
    prompt: 'Not Defteri aç ve günlük yapılacaklar listesi yaz',
    icon: Monitor,
  },
  {
    id: 'schema-architect',
    title: 'Veri Modeli ve API Mimarı',
    description:
      'Veritabanı tabloları, tip tanımları ve güvenli REST uç noktaları için temiz şema taslakları çıkarır.',
    category: 'coding',
    categoryLabel: 'Kodlama & Web',
    target: 'playground',
    targetLabel: 'Playground',
    prompt:
      'Çok kullanıcılı bir SaaS not uygulaması için PostgreSQL tablo şeması, indeksler ve temel TypeScript arayüzlerini oluştur.',
    icon: Database,
  },
  {
    id: 'exec-brief',
    title: 'Doküman ve İletişim Editörü',
    description:
      'Karmaşık notları yönetici özeti, toplantı çıktısı veya net e-posta taslaklarına dönüştürür.',
    category: 'productivity',
    categoryLabel: 'Üretkenlik',
    target: 'playground',
    targetLabel: 'Playground',
    prompt:
      'Yeni ürün sürümünü ekip arkadaşlarıma net hedefler, zaman planı ve sorumluluklarla aktaran kısa ve profesyonel bir duyuru yaz.',
    icon: FileText,
  },
];

interface AppsStudioViewProps {
  onLaunchPlayground: (prompt: string) => void;
  onLaunchPcControl: (prompt: string) => void;
  onOpenLive: () => void;
}

export function AppsStudioView({
  onLaunchPlayground,
  onLaunchPcControl,
  onOpenLive,
}: AppsStudioViewProps) {
  const [buildIdea, setBuildIdea] = useState('');
  const [activeCategory, setActiveCategory] = useState<StudioAppCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredApps = useMemo(() => {
    const clean = searchQuery.trim().toLowerCase();
    return STUDIO_APPS.filter((app) => {
      if (activeCategory !== 'all' && app.category !== activeCategory) return false;
      if (!clean) return true;
      return (
        app.title.toLowerCase().includes(clean) ||
        app.description.toLowerCase().includes(clean) ||
        app.categoryLabel.toLowerCase().includes(clean)
      );
    });
  }, [activeCategory, searchQuery]);

  const handleOpenTemplate = (app: StudioAppTemplate) => {
    if (app.target === 'live') {
      onOpenLive();
      return;
    }
    if (app.target === 'pc-control') {
      onLaunchPcControl(app.prompt);
      return;
    }
    onLaunchPlayground(app.prompt);
  };

  const canSubmitIdea = buildIdea.trim().length >= 3;

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 sm:px-8 py-8 sm:py-10 space-y-8 text-[#EAECEF]">
      {/* Studio Build Header + Prompt Canvas */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A8C7FA]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>RJ-Helyume Studio · Apps</span>
            </p>
            <h1 className="font-display text-3xl sm:text-[38px] font-semibold tracking-tight text-white leading-tight">
              Fikirden çalışan uygulamaya
            </h1>
            <p className="text-sm text-[#9AA0A6] max-w-2xl leading-relaxed">
              Bir web arayüzü, kod aracı veya masaüstü görevi tarif et; doğrudan Playground’da üret ya da ana bilgisayarında çalıştır.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#18191D] border border-white/[0.1] focus-within:border-[#A8C7FA]/55 p-4 sm:p-5 shadow-[0_14px_40px_rgba(0,0,0,0.42)] transition-colors">
          <label htmlFor="apps-studio-idea" className="sr-only">
            Uygulama veya otomasyon fikrini yaz
          </label>
          <textarea
            id="apps-studio-idea"
            rows={2}
            value={buildIdea}
            onChange={(e) => setBuildIdea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && canSubmitIdea) {
                e.preventDefault();
                onLaunchPlayground(buildIdea.trim());
              }
            }}
            placeholder="Ne inşa etmek istiyorsun? Örn: React ile kişisel finans takip paneli tasarla veya PowerPoint'te sunum hazırla..."
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#EAECEF] placeholder:text-[#787C86] focus:outline-none"
          />

          <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-xs text-[#868A94]">
              <Terminal className="w-3.5 h-3.5 text-[#A8C7FA] shrink-0" aria-hidden="true" />
              <span>Tek komutta Playground kod üretimi veya Uzak PC otomasyonu</span>
            </span>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end">
              <button
                type="button"
                disabled={!canSubmitIdea}
                onClick={() => onLaunchPcControl(buildIdea.trim())}
                className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#22242A] hover:bg-[#2B2D34] disabled:opacity-45 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-medium text-[#EAECEF] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Monitor className="w-3.5 h-3.5 text-[#A8C7FA]" aria-hidden="true" />
                <span>Uzak PC&apos;de Çalıştır</span>
              </button>

              <button
                type="button"
                disabled={!canSubmitIdea}
                onClick={() => onLaunchPlayground(buildIdea.trim())}
                className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl bg-[#A8C7FA] hover:bg-[#C2D7FC] disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2 text-xs font-semibold text-[#062E6F] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Playground&apos;da Oluştur</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <section aria-label="Uygulama kataloğu" className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#18191D] border border-white/[0.08] p-1">
            {CATEGORY_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveCategory(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#22242A] text-white'
                      : 'text-[#868A94] hover:text-[#EAECEF]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              className="w-3.5 h-3.5 text-[#868A94] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Uygulama ve şablon ara..."
              aria-label="Uygulama ve şablon ara"
              className="w-full rounded-xl bg-[#18191D] border border-white/[0.08] pl-9 pr-3.5 py-2 text-xs text-[#EAECEF] placeholder:text-[#868A94] focus:outline-none focus:border-[#A8C7FA]/60"
            />
          </div>
        </div>

        {/* App Cards Grid */}
        {filteredApps.length === 0 ? (
          <div className="rounded-2xl bg-[#18191D] border border-white/[0.08] p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#EAECEF]">
              Aradığın kritere uygun uygulama şablonu bulunamadı.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveCategory('all');
                setSearchQuery('');
              }}
              className="inline-flex items-center justify-center rounded-xl bg-[#22242A] hover:bg-[#2B2D34] px-4 py-2 text-xs font-medium text-[#EAECEF] transition-colors cursor-pointer"
            >
              Filtreleri Sıfırla
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredApps.map((app) => {
              const Icon = app.icon;
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => handleOpenTemplate(app)}
                  className="group flex flex-col justify-between gap-5 rounded-2xl bg-[#18191D] hover:bg-[#1E2026] border border-white/[0.08] hover:border-[#A8C7FA]/40 p-5 text-left transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#22242A] border border-white/[0.06] text-[#A8C7FA] flex items-center justify-center shrink-0">
                        <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                      </div>
                      <span className="text-[11.5px] text-[#868A94] truncate">
                        {app.categoryLabel} · {app.targetLabel}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="font-display text-[16px] font-semibold text-[#F1F3F4] group-hover:text-[#A8C7FA] transition-colors">
                        {app.title}
                      </h2>
                      <p className="text-[13px] leading-relaxed text-[#9AA0A6] line-clamp-2">
                        {app.description}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs font-medium text-[#868A94] group-hover:text-[#A8C7FA] transition-colors">
                    <span>
                      {app.target === 'live'
                        ? 'Görüşmeyi Başlat'
                        : app.target === 'pc-control'
                          ? "Uzak PC'de Aç"
                          : "Playground'da Aç"}
                    </span>
                    <ArrowUpRight
                      className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
