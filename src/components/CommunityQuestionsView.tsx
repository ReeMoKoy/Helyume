import {
  ArrowLeft,
  ArrowUpRight,
  MessageSquare,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { useEffect, useMemo, useState } from 'react';
import {
  createCommunityQuestion,
  deleteCommunityQuestion,
  fetchCommunityAnswers,
  postCommunityAnswer,
  subscribeCommunityQuestions,
  type CommunityAnswer,
  type CommunityCategory,
  type CommunityQuestion,
} from '../lib/firebase';
import { RJLogo } from './HelyumeLogo';

interface CommunityQuestionsViewProps {
  user: User | null;
  onAskAi: (questionPrompt: string) => void;
  onRequireAuth: () => void;
}

const CATEGORY_LABELS: Record<'all' | CommunityCategory, string> = {
  all: 'Tümü',
  'yapay-zeka': 'Yapay Zeka',
  kodlama: 'Kodlama',
  tasarim: 'Tasarım',
  genel: 'Genel',
};

const STARTER_QUESTIONS: CommunityQuestion[] = [
  {
    id: 'starter_1',
    authorId: 'starter',
    authorName: 'RJ-Helyume Topluluğu',
    title: 'RJ-Helyume Flash, Pro ve Ultra arasındaki fark nedir?',
    body: 'Hızlı günlük sorularda Flash mı öne çıkıyor yoksa karmaşık kodlama ve derin analizlerde Pro ve Ultra daha mı iyi sonuç veriyor?',
    category: 'yapay-zeka',
    visibility: 'public',
    answerCount: 0,
    createdAt: 1_763_700_000_000,
    updatedAt: 1_763_700_000_000,
    isStarter: true,
  },
  {
    id: 'starter_2',
    authorId: 'starter',
    authorName: 'RJ-Helyume Topluluğu',
    title: 'React ve TypeScript ile göz yormayan karanlık sohbet arayüzü nasıl kurulur?',
    body: 'Tailwind CSS v4 kullanırken hem masaüstü hem mobilde kontrastı koruyarak sade bir karanlık arayüz tasarlamanın ipuçları nelerdir?',
    category: 'tasarim',
    visibility: 'public',
    answerCount: 0,
    createdAt: 1_763_690_000_000,
    updatedAt: 1_763_690_000_000,
    isStarter: true,
  },
  {
    id: 'starter_3',
    authorId: 'starter',
    authorName: 'RJ-Helyume Topluluğu',
    title: 'Firebase Firestore güvenlik kurallarında kullanıcı verisi nasıl korunur?',
    body: 'Kullanıcıların yalnızca kendi sohbet geçmişini görmesi ve topluluk başlıklarının güvenle paylaşılması için hangi kurallara dikkat etmeliyiz?',
    category: 'kodlama',
    visibility: 'public',
    answerCount: 0,
    createdAt: 1_763_680_000_000,
    updatedAt: 1_763_680_000_000,
    isStarter: true,
  },
];

function formatDateLabel(ts: number): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'short',
    }).format(new Date(ts));
  } catch {
    return 'Bugün';
  }
}

function isAiAuthor(ans: CommunityAnswer): boolean {
  return (
    ans.isAiAnswer === true ||
    ans.authorName === 'RJ-Helyume Yapay Zeka' ||
    ans.authorName === 'Eksen Yapay Zeka' ||
    ans.authorName === 'Kora Yapay Zeka' ||
    ans.authorName === 'Helyume Yapay Zeka'
  );
}

export function CommunityQuestionsView({
  user,
  onAskAi,
  onRequireAuth,
}: CommunityQuestionsViewProps) {
  const [cloudQuestions, setCloudQuestions] = useState<CommunityQuestion[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | CommunityCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<CommunityCategory>('yapay-zeka');
  const [newBody, setNewBody] = useState('');
  const [submittingQuestion, setSubmittingQuestion] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<CommunityAnswer[]>([]);
  const [loadingAnswers, setLoadingAnswers] = useState(false);
  const [generatingAiAnswer, setGeneratingAiAnswer] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);

  useEffect(() => {
    setLoadingList(true);
    const unsubscribe = subscribeCommunityQuestions(
      (items) => {
        setCloudQuestions(items);
        setLoadingList(false);
        setListError(null);
      },
      () => {
        setLoadingList(false);
        setListError('Topluluk soruları yüklenirken geçici bir bağlantı sorunu oluştu.');
      }
    );
    return unsubscribe;
  }, []);

  const displayedPool = useMemo(
    () => (cloudQuestions.length > 0 ? cloudQuestions : STARTER_QUESTIONS),
    [cloudQuestions]
  );

  const filteredQuestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return displayedPool.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q) ||
        item.authorName.toLowerCase().includes(q)
      );
    });
  }, [displayedPool, categoryFilter, searchQuery]);

  const selectedQuestion = useMemo(
    () => displayedPool.find((q) => q.id === selectedQuestionId) ?? null,
    [displayedPool, selectedQuestionId]
  );

  useEffect(() => {
    if (!selectedQuestion || selectedQuestion.isStarter) {
      setAnswers([]);
      setLoadingAnswers(false);
      return;
    }
    let cancelled = false;
    setLoadingAnswers(true);
    setAnswerError(null);
    void fetchCommunityAnswers(selectedQuestion.id)
      .then((list) => {
        if (!cancelled) {
          setAnswers(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAnswerError('Yanıtlar yüklenemedi.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingAnswers(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedQuestion?.id, selectedQuestion?.isStarter]);

  const handleOpenComposer = () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setFormError(null);
    setIsComposerOpen((v) => !v);
  };

  const triggerAiAnswerForThread = async (params: {
    questionId: string;
    title: string;
    body: string;
    category: CommunityCategory;
    currentAnswerCount: number;
    activeUser: User;
  }) => {
    setGeneratingAiAnswer(true);
    try {
      const response = await fetch('/api/community/ai-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: params.title,
          body: params.body,
          category: params.category,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        answer?: string;
        error?: string;
      } | null;
      if (!response.ok || !payload?.answer) {
        throw new Error(payload?.error || 'RJ-Helyume yanıtı oluşturulamadı.');
      }

      await postCommunityAnswer({
        user: params.activeUser,
        questionId: params.questionId,
        currentAnswerCount: params.currentAnswerCount,
        body: payload.answer,
        authorNameOverride: 'RJ-Helyume Yapay Zeka',
        isAiAnswer: true,
      });
      const refreshed = await fetchCommunityAnswers(params.questionId);
      setAnswers(refreshed);
    } catch {
      setAnswerError(
        'RJ-Helyume otomatik yanıtı şu an eklenemedi; yukarıdan tekrar deneyebilir veya yorum yazabilirsiniz.'
      );
    } finally {
      setGeneratingAiAnswer(false);
    }
  };

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const title = newTitle.trim();
    const body = newBody.trim();
    const category = newCategory;
    if (title.length < 3 || title.length > 140) {
      setFormError('Soru başlığı 3 ile 140 karakter arasında olmalıdır.');
      return;
    }
    if (body.length < 5 || body.length > 2000) {
      setFormError('Soru açıklaması en az 5 karakter olmalıdır.');
      return;
    }

    setSubmittingQuestion(true);
    setFormError(null);
    try {
      const createdId = await createCommunityQuestion({
        user,
        title,
        body,
        category,
      });
      setNewTitle('');
      setNewBody('');
      setIsComposerOpen(false);
      setSelectedQuestionId(createdId);
      setAnswerError(null);
      void triggerAiAnswerForThread({
        questionId: createdId,
        title,
        body,
        category,
        currentAnswerCount: 0,
        activeUser: user,
      });
    } catch {
      setFormError('Soru gönderilemedi. Hesabınızın doğrulandığından emin olup tekrar deneyin.');
    } finally {
      setSubmittingQuestion(false);
    }
  };

  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuestion || selectedQuestion.isStarter) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    const clean = answerText.trim();
    if (clean.length < 2 || clean.length > 2000) {
      setAnswerError('Yanıtınız en az 2 karakter olmalıdır.');
      return;
    }

    setSubmittingAnswer(true);
    setAnswerError(null);
    try {
      await postCommunityAnswer({
        user,
        questionId: selectedQuestion.id,
        currentAnswerCount: Math.max(selectedQuestion.answerCount, answers.length),
        body: clean,
      });
      setAnswerText('');
      const refreshed = await fetchCommunityAnswers(selectedQuestion.id);
      setAnswers(refreshed);
    } catch {
      setAnswerError('Yanıt paylaşılamadı. Lütfen tekrar deneyin.');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!user) return;
    try {
      await deleteCommunityQuestion(questionId);
      if (selectedQuestionId === questionId) {
        setSelectedQuestionId(null);
      }
    } catch {
      setListError('Soru silinemedi.');
    }
  };

  if (selectedQuestion) {
    const canDelete = Boolean(
      user && !selectedQuestion.isStarter && selectedQuestion.authorId === user.uid
    );
    return (
      <div className="mx-auto w-full max-w-[820px] px-4 sm:px-6 py-8 sm:py-10 space-y-7 text-[#E3E3E3]">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <button
            type="button"
            onClick={() => setSelectedQuestionId(null)}
            className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-[#C4C7C5] hover:bg-[#282A2C] hover:text-[#E3E3E3] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Tüm Sorulara Dön</span>
          </button>

          <button
            type="button"
            onClick={() => onAskAi(`${selectedQuestion.title}\n\n${selectedQuestion.body}`)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] px-4 py-2 text-xs font-medium text-[#062E6F] transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>RJ-Helyume ile Derinleş</span>
          </button>
        </div>

        <article className="space-y-4">
          <div className="flex items-center justify-between gap-3 text-xs text-[#8E918F]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[#A8C7FA]">
                {CATEGORY_LABELS[selectedQuestion.category]}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#C4C7C5]">{selectedQuestion.authorName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatDateLabel(selectedQuestion.createdAt)}
              </span>
            </div>

            {canDelete ? (
              <button
                type="button"
                onClick={() => handleDeleteQuestion(selectedQuestion.id)}
                aria-label="Soruyu sil"
                className="p-1.5 rounded-full text-[#8E918F] hover:text-[#F28B82] hover:bg-[#282A2C] transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          <h2 className="font-display text-2xl sm:text-3xl font-medium text-[#F1F3F4] leading-tight">
            {selectedQuestion.title}
          </h2>
          <p className="text-[15px] leading-[1.72] text-[#C4C7C5] whitespace-pre-wrap">
            {selectedQuestion.body}
          </p>
        </article>

        <section className="space-y-5 pt-6 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-medium text-[#F1F3F4]">
              Yanıtlar ve Yorumlar ({selectedQuestion.isStarter ? 0 : answers.length})
            </h3>
            {user &&
            !selectedQuestion.isStarter &&
            !generatingAiAnswer &&
            !answers.some(isAiAuthor) ? (
              <button
                type="button"
                onClick={() =>
                  void triggerAiAnswerForThread({
                    questionId: selectedQuestion.id,
                    title: selectedQuestion.title,
                    body: selectedQuestion.body,
                    category: selectedQuestion.category,
                    currentAnswerCount: Math.max(selectedQuestion.answerCount, answers.length),
                    activeUser: user,
                  })
                }
                className="inline-flex items-center gap-2 rounded-full border border-[#A8C7FA]/35 bg-[#1E1F20] hover:bg-[#282A2C] px-3.5 py-1.5 text-xs font-medium text-[#A8C7FA] transition-colors cursor-pointer"
              >
                <RJLogo className="w-3.5 h-3.5" />
                <span>RJ-Helyume Yanıtlasın</span>
              </button>
            ) : null}
          </div>

          {selectedQuestion.isStarter ? (
            <div className="rounded-2xl bg-[#1E1F20] border border-white/10 p-5 text-sm leading-relaxed text-[#C4C7C5]">
              Bu örnek bir başlangıç başlığıdır. Hemen yanıt almak için sağ üstten{' '}
              <strong className="text-[#F1F3F4]">RJ-Helyume ile Derinleş</strong> butonuna basabilir
              veya kendi sorunu paylaşabilirsin — açtığın konunun altına RJ-Helyume ilk yanıtı bırakır
              ve diğer üyeler yorum yazabilir.
            </div>
          ) : (
            <>
              {generatingAiAnswer ? (
                <div className="rounded-2xl bg-[#1E1F20] border border-[#A8C7FA]/25 p-5 flex items-center gap-3">
                  <RJLogo className="w-5 h-5 rj-spin shrink-0" />
                  <p className="text-xs font-medium text-[#E3E3E3]">
                    RJ-Helyume Yapay Zeka konuyu yanıtlıyor...
                  </p>
                </div>
              ) : null}

              {loadingAnswers ? (
                <p className="text-xs text-[#8E918F]">Yanıtlar yükleniyor...</p>
              ) : answers.length === 0 && !generatingAiAnswer ? (
                <p className="text-xs text-[#8E918F]">
                  Henüz yorum yazılmamış. İlk yorumu sen paylaşabilirsin.
                </p>
              ) : (
                <div className="space-y-3">
                  {answers.map((ans) => {
                    const ai = isAiAuthor(ans);
                    return (
                      <div
                        key={ans.id}
                        className={`rounded-2xl p-5 space-y-2 border ${
                          ai
                            ? 'bg-[#1E1F20] border-[#A8C7FA]/25'
                            : 'bg-[#1E1F20]/70 border-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs text-[#8E918F]">
                          <div className="flex items-center gap-2">
                            {ai ? <RJLogo className="w-4 h-4 shrink-0" /> : null}
                            <span
                              className={`font-semibold ${
                                ai ? 'text-[#A8C7FA]' : 'text-[#E3E3E3]'
                              }`}
                            >
                              {ans.authorName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateLabel(ans.createdAt)}
                            </span>
                          </div>
                          {ai ? (
                            <span className="text-[11px] font-medium text-[#A8C7FA]">
                              Yapay Zeka Yanıtı
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm text-[#E3E3E3] leading-relaxed whitespace-pre-wrap">
                          {ans.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              <form onSubmit={handleSubmitAnswer} className="space-y-3 pt-2">
                <label
                  htmlFor="community-answer-input"
                  className="block text-xs font-medium text-[#C4C7C5]"
                >
                  Yorum veya Yanıt Yaz
                </label>
                <textarea
                  id="community-answer-input"
                  rows={3}
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  placeholder={
                    user
                      ? 'Düşünceni veya çözümünü paylaş...'
                      : 'Yanıt yazmak için RJ-Helyume hesabınla giriş yapmalısın'
                  }
                  className="w-full rounded-2xl bg-[#1E1F20] border border-white/10 px-4 py-3 text-sm text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
                />
                {answerError ? (
                  <p role="alert" className="text-xs text-[#F28B82]">
                    {answerError}
                  </p>
                ) : null}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingAnswer}
                    className="inline-flex items-center gap-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] disabled:opacity-50 px-5 py-2.5 text-xs font-medium text-[#062E6F] transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {user
                        ? submittingAnswer
                          ? 'Gönderiliyor...'
                          : 'Yanıtı Paylaş'
                        : 'Giriş Yap ve Yanıtla'}
                    </span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[960px] px-4 sm:px-6 py-8 sm:py-12 space-y-7 text-[#E3E3E3]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 pb-6 border-b border-white/10">
        <div>
          <p className="text-xs font-medium text-[#A8C7FA]">Ortak Bilgi Alanı</p>
          <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-medium tracking-tight text-[#F1F3F4]">
            Topluluk Soruları
          </h1>
          <p className="mt-2 text-sm text-[#C4C7C5] max-w-xl">
            Yapay zeka, kodlama ve tasarım başlıklarını keşfet; yeni soru açtığında RJ-Helyume ilk
            yanıtı otomatik olarak ekler.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenComposer}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] px-5 py-2.5 text-xs font-medium text-[#062E6F] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{isComposerOpen ? 'Formu Kapat' : 'Yeni Başlık Aç'}</span>
        </button>
      </div>

      {isComposerOpen ? (
        <form
          onSubmit={handleSubmitQuestion}
          className="rounded-3xl bg-[#1E1F20] border border-white/10 p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="question-title" className="block text-xs font-medium text-[#C4C7C5] mb-1.5">
                Soru Başlığı
              </label>
              <input
                id="question-title"
                type="text"
                maxLength={140}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Örn: TypeScript ile SSE akışı nasıl kurulur?"
                className="w-full rounded-xl bg-[#131314] border border-white/10 px-3.5 py-2.5 text-sm text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
              />
            </div>

            <div>
              <label htmlFor="question-category" className="block text-xs font-medium text-[#C4C7C5] mb-1.5">
                Kategori
              </label>
              <select
                id="question-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as CommunityCategory)}
                className="w-full rounded-xl bg-[#131314] border border-white/10 px-3.5 py-2.5 text-sm text-[#E3E3E3] focus:outline-none focus:border-[#A8C7FA]/60"
              >
                <option value="yapay-zeka">Yapay Zeka</option>
                <option value="kodlama">Kodlama</option>
                <option value="tasarim">Tasarım</option>
                <option value="genel">Genel</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="question-body" className="block text-xs font-medium text-[#C4C7C5] mb-1.5">
              Detaylar
            </label>
            <textarea
              id="question-body"
              rows={3}
              maxLength={2000}
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Sorunu kısaca açıkla..."
              className="w-full rounded-xl bg-[#131314] border border-white/10 px-3.5 py-2.5 text-sm text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
            />
          </div>

          {formError ? (
            <p role="alert" className="text-xs text-[#F28B82]">
              {formError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsComposerOpen(false)}
              className="rounded-full px-4 py-2 text-xs font-medium text-[#C4C7C5] hover:bg-[#282A2C] cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={submittingQuestion}
              className="rounded-full bg-[#A8C7FA] hover:bg-[#C2D7FC] px-5 py-2 text-xs font-medium text-[#062E6F] disabled:opacity-50 cursor-pointer"
            >
              {submittingQuestion ? 'Paylaşılıyor...' : 'Soruyu Paylaş'}
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(CATEGORY_LABELS) as Array<'all' | CommunityCategory>).map((key) => {
            const active = categoryFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategoryFilter(key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#004A77]/60 text-[#C2E7FF]'
                    : 'bg-[#1E1F20] text-[#C4C7C5] hover:bg-[#282A2C] hover:text-[#E3E3E3]'
                }`}
              >
                {CATEGORY_LABELS[key]}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="w-3.5 h-3.5 text-[#8E918F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Başlıklarda ara..."
            aria-label="Topluluk sorularında ara"
            className="w-full rounded-full bg-[#1E1F20] border border-white/10 pl-9 pr-3.5 py-2 text-xs text-[#E3E3E3] placeholder:text-[#8E918F] focus:outline-none focus:border-[#A8C7FA]/60"
          />
        </div>
      </div>

      {listError ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#F28B82]/30 bg-[#3B1D1D]/60 px-4 py-3 text-xs text-[#FAD2CF]"
        >
          {listError}
        </div>
      ) : null}

      {loadingList && cloudQuestions.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#8E918F]">
          Topluluk soruları yükleniyor...
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="rounded-3xl bg-[#1E1F20] border border-white/10 p-10 text-center space-y-2">
          <p className="text-sm font-medium text-[#E3E3E3]">Aramana uygun başlık bulunamadı.</p>
          <p className="text-xs text-[#8E918F]">
            Filtreyi temizleyebilir veya ilk soruyu sen paylaşabilirsin.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {cloudQuestions.length === 0 ? (
            <p className="text-xs text-[#8E918F]">
              Örnek başlangıç konuları gösteriliyor · Kendi sorunu paylaşmak için “Yeni Başlık Aç”
              butonunu kullanabilirsin.
            </p>
          ) : null}

          {filteredQuestions.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl bg-[#1E1F20] hover:bg-[#282A2C] border border-white/[0.06] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4 transition-colors"
            >
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E918F]">
                  <span className="font-medium text-[#A8C7FA]">
                    {CATEGORY_LABELS[item.category]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{item.authorName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.answerCount} yanıt</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatDateLabel(item.createdAt)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedQuestionId(item.id)}
                  className="block w-full text-left group cursor-pointer"
                >
                  <h3 className="font-display text-lg sm:text-xl font-medium text-[#F1F3F4] group-hover:text-[#A8C7FA] transition-colors">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-sm text-[#C4C7C5] line-clamp-2 leading-relaxed">
                    {item.body}
                  </p>
                </button>
              </div>

              <div className="flex sm:flex-col sm:items-end justify-start gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedQuestionId(item.id)}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 bg-[#131314] text-xs font-medium text-[#E3E3E3] hover:text-[#A8C7FA] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Konuyu Aç</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onAskAi(`${item.title}\n\n${item.body}`)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#C4C7C5] hover:text-[#A8C7FA] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sohbette Sor</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
