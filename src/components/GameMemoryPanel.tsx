import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Film,
  Gamepad2,
  Pause,
  Play,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { GameMemoryAsset, GameVideoRecording } from '../lib/gameMemory';

interface GameMemoryPanelProps {
  assets: GameMemoryAsset[];
  recordings: GameVideoRecording[];
  connected: boolean;
  gameScanActive: boolean;
  gameScanPaused: boolean;
  isBusy: boolean;
  onStartGameScan: () => void;
  onTogglePauseGameScan: () => void;
  onFinishGameScan: () => void;
  onDeleteAsset: (id: string) => void;
  onClearAssets: () => void;
  onDeleteRecording: (id: string) => void;
}

function RecordedVideoPlayer({ blob, mimeType }: { blob?: Blob; mimeType: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(blob);
    setUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [blob]);

  if (!url) {
    return (
      <div className="flex h-24 items-center justify-center rounded-lg border border-white/[0.06] bg-[#111214] text-[11px] text-[#868A94]">
        Video dosyası kaydedilemedi ({mimeType})
      </div>
    );
  }

  return (
    <video
      src={url}
      controls
      playsInline
      preload="metadata"
      className="max-h-48 w-full rounded-lg border border-white/[0.08] bg-black object-contain"
    />
  );
}

export function GameMemoryPanel({
  assets,
  recordings,
  connected,
  gameScanActive,
  gameScanPaused,
  isBusy,
  onStartGameScan,
  onTogglePauseGameScan,
  onFinishGameScan,
  onDeleteAsset,
  onClearAssets,
  onDeleteRecording,
}: GameMemoryPanelProps) {
  const [tab, setTab] = useState<'assets' | 'videos'>('assets');
  const [kindFilter, setKindFilter] = useState<'all' | 'machine' | 'item'>('all');
  const [previewAsset, setPreviewAsset] = useState<GameMemoryAsset | null>(null);

  const filteredAssets = useMemo(() => {
    if (kindFilter === 'all') return assets;
    return assets.filter((a) => a.kind === kindFilter);
  }, [assets, kindFilter]);

  const machineCount = useMemo(
    () => assets.filter((a) => a.kind === 'machine').length,
    [assets]
  );
  const itemCount = useMemo(() => assets.filter((a) => a.kind === 'item').length, [assets]);

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#18191D] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
          <Gamepad2 className="h-3.5 w-3.5 shrink-0" />
          <span>Oyun Tarama Alanı</span>
        </div>

        <div className="flex items-center gap-1.5">
          {gameScanActive ? (
            <>
              <button
                type="button"
                onClick={onTogglePauseGameScan}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer whitespace-nowrap"
              >
                {gameScanPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>{gameScanPaused ? 'Devam' : 'Durdur'}</span>
              </button>
              <button
                type="button"
                onClick={onFinishGameScan}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30 cursor-pointer whitespace-nowrap"
              >
                <Square className="h-3 w-3" />
                <span>Bitir</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!connected || isBusy}
              onClick={onStartGameScan}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/22 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Camera className="h-3 w-3" />
              <span>Oyun Tara</span>
            </button>
          )}
        </div>
      </div>

      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#868A94]">
        {gameScanActive
          ? gameScanPaused
            ? 'Pasif tarama duraklatıldı. Hazır olduğunda Devam’a veya kapatmak için Bitir’e bas.'
            : 'Kontrol sende! Oyunda makine ve malzemeleri aç; Helyume fareye dokunmadan sessizce resimlerini çekip kaydeder.'
          : 'Helyume fareye dokunmaz; oyunu sen açarsın, makinelerin ve malzemelerin temiz resimlerini (konum kaydetmeden) hafızaya alır.'}
      </p>

      {/* Tabs */}
      <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[#111214] p-0.5 text-[11px]">
        <button
          type="button"
          onClick={() => setTab('assets')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
            tab === 'assets' ? 'bg-[#25272D] text-white' : 'text-[#868A94] hover:text-white'
          }`}
        >
          <Camera className="h-3 w-3" />
          <span className="truncate">Malzeme & Makine ({assets.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('videos')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
            tab === 'videos' ? 'bg-[#25272D] text-white' : 'text-[#868A94] hover:text-white'
          }`}
        >
          <Film className="h-3 w-3" />
          <span className="truncate">Videolar ({recordings.length})</span>
        </button>
      </div>

      {tab === 'assets' ? (
        <div className="mt-3 space-y-2.5">
          <p className="text-[11px] font-medium text-[#C4C7C5]">
            Kaydedilmiş Oyun Malzemeleri ve Makineleri
          </p>
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
              <button
                type="button"
                onClick={() => setKindFilter('all')}
                className={`rounded-md border px-2 py-0.5 cursor-pointer ${
                  kindFilter === 'all'
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.08] text-[#868A94] hover:text-white'
                }`}
              >
                Tümü ({assets.length})
              </button>
              <button
                type="button"
                onClick={() => setKindFilter('machine')}
                className={`rounded-md border px-2 py-0.5 cursor-pointer ${
                  kindFilter === 'machine'
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.08] text-[#868A94] hover:text-white'
                }`}
              >
                Makineler ({machineCount})
              </button>
              <button
                type="button"
                onClick={() => setKindFilter('item')}
                className={`rounded-md border px-2 py-0.5 cursor-pointer ${
                  kindFilter === 'item'
                    ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                    : 'border-white/[0.08] text-[#868A94] hover:text-white'
                }`}
              >
                Malzemeler ({itemCount})
              </button>
            </div>
            {assets.length > 0 && (
              <button
                type="button"
                onClick={onClearAssets}
                aria-label="Tüm kaydedilmiş oyun görsellerini temizle"
                title="Tüm kaydedilmiş oyun görsellerini temizle"
                className="rounded p-1 text-[#868A94] hover:bg-white/[0.08] hover:text-red-300 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {filteredAssets.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/[0.08] bg-[#111214]/70 px-3 py-4 text-center text-[11px] text-[#868A94]">
              Kaydedilmiş oyun malzemesi veya makine resmi henüz yok.
            </p>
          ) : (
            <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-0.5">
              {filteredAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="group relative overflow-hidden rounded-lg border border-white/[0.08] bg-[#111214]"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewAsset(asset)}
                    className="block w-full cursor-pointer text-left"
                  >
                    {asset.imageDataUrl ? (
                      <img
                        src={asset.imageDataUrl}
                        alt={asset.name}
                        className="h-20 w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-20 items-center justify-center bg-[#141518] text-[10px] text-[#868A94]">
                        Görsel yok
                      </div>
                    )}
                    <div className="p-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-medium text-white">
                          {asset.name}
                        </span>
                        <span
                          className={`shrink-0 text-[9.5px] font-medium ${
                            asset.kind === 'machine' ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {asset.kind === 'machine' ? 'Makine' : 'Malzeme'}
                        </span>
                      </div>
                      {asset.parentMachine && (
                        <p className="mt-0.5 truncate text-[10px] text-[#868A94]">
                          {asset.parentMachine}
                        </p>
                      )}
                      {asset.recipeNeeds && asset.recipeNeeds.length > 0 && (
                        <p className="mt-0.5 truncate text-[9.5px] text-[#9AA0A6]">
                          Gereken: {asset.recipeNeeds.join(', ')}
                        </p>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAsset(asset.id)}
                    aria-label={`${asset.name} sil`}
                    className="absolute right-1 top-1 rounded bg-black/70 p-1 text-[#EAECEF] opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 max-h-72 space-y-2.5 overflow-y-auto pr-0.5">
          {recordings.length === 0 ? (
            <p className="rounded-lg border border-dashed border-white/[0.08] bg-[#111214]/70 px-3 py-4 text-center text-[11px] text-[#868A94]">
              Oyun görevi çalıştırdığında video otomatik çekilip özetiyle buraya kaydedilir.
            </p>
          ) : (
            recordings.map((rec) => (
              <div
                key={rec.id}
                className="space-y-2 rounded-lg border border-white/[0.08] bg-[#111214] p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-medium text-white">
                      {rec.instruction}
                    </p>
                    <p className="text-[10px] text-[#868A94]">
                      {rec.gameName} · {rec.durationSec} sn · {rec.stepsTaken.length} hamle
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteRecording(rec.id)}
                    aria-label="Kaydı sil"
                    className="rounded p-1 text-[#868A94] hover:bg-white/[0.08] hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                <RecordedVideoPlayer blob={rec.videoBlob} mimeType={rec.mimeType} />

                <p className="text-[11px] leading-relaxed text-[#D2D6DC]">{rec.summary}</p>

                {rec.capturedPhotos && rec.capturedPhotos.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    {rec.capturedPhotos.slice(0, 6).map((p, idx) => (
                      <div
                        key={`${rec.id}-p-${idx}`}
                        className="w-16 shrink-0 overflow-hidden rounded border border-white/[0.08]"
                      >
                        <img src={p.imageDataUrl} alt={p.name} className="h-11 w-full object-cover" />
                        <p className="truncate bg-[#18191D] px-1 py-0.5 text-[9px] text-[#C4C7C5]">
                          {p.name}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Lightbox preview */}
      {previewAsset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewAsset.name}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPreviewAsset(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.12] bg-[#18191D]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-white">{previewAsset.name}</h3>
                <p className="text-[11px] text-[#868A94]">
                  {previewAsset.gameName} ·{' '}
                  {previewAsset.kind === 'machine' ? 'Makine' : 'Malzeme / Ürün'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAsset(null)}
                aria-label="Kapat"
                className="rounded-lg p-1.5 text-[#868A94] hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewAsset.imageDataUrl}
              alt={previewAsset.name}
              className="max-h-[55vh] w-full bg-black object-contain"
            />
            <div className="space-y-1 p-4 text-xs text-[#C4C7C5]">
              {previewAsset.parentMachine && (
                <p>
                  <span className="text-[#868A94]">Üreten Makine:</span>{' '}
                  <strong className="text-white">{previewAsset.parentMachine}</strong>
                </p>
              )}
              {previewAsset.recipeNeeds && previewAsset.recipeNeeds.length > 0 && (
                <p>
                  <span className="text-[#868A94]">Gereken Malzemeler:</span>{' '}
                  {previewAsset.recipeNeeds.join(', ')}
                </p>
              )}
              {previewAsset.note && <p className="text-[#9AA0A6]">{previewAsset.note}</p>}
              <p className="pt-1 text-[10.5px] text-[#868A94]">
                Konum (koordinat) kaydedilmedi; oyun içinde sürüklenerek görsel olarak aranır.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
