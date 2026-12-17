import React, { useState, useRef, useEffect, useCallback } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  MessageCircle,
  Send,
  X,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Volume2,
  Sparkles
} from 'lucide-react';
import {
  TermChatMessage,
  askTermFollowUpQuestion,
  fetchTermStarterSuggestions
} from '../services/termExplanationService';

interface TermMiniChatPopoverProps {
  term: string;
  translationAr?: string;
  open: boolean;
  onClose: () => void;
  onTriggerTTS?: (text: string, key: string, lang?: string) => void;
  showToast?: (message: string, type?: string) => void;
}

// Isolated uncontrolled input bar so typing NEVER re-renders the chat modal (zero lag!)
const MiniChatInputBar: React.FC<{
  disabled: boolean;
  onSubmitText: (text: string) => void;
}> = React.memo(({ disabled, onSubmitText }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [hasText, setHasText] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputRef.current?.value.trim() || '';
    if (!val || disabled) return;
    onSubmitText(val);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    setHasText(false);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="px-3 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-slate-950/40"
    >
      <input
        ref={inputRef}
        type="text"
        defaultValue=""
        onInput={(e) => {
          const nextHas = e.currentTarget.value.trim().length > 0;
          if (nextHas !== hasText) setHasText(nextHas);
        }}
        placeholder="اسأل عن هذا المصطلح..."
        dir="auto"
        autoComplete="off"
        autoCorrect="off"
        className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
      />
      <button
        type="submit"
        disabled={disabled || !hasText}
        className="h-8 w-8 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white inline-flex items-center justify-center shrink-0 transition-colors"
        title="إرسال"
        aria-label="Send"
      >
        <Send className="w-3.5 h-3.5" />
      </button>
    </form>
  );
});

export const TermMiniChatPopover: React.FC<TermMiniChatPopoverProps> = ({
  term,
  translationAr,
  open,
  onClose,
  onTriggerTTS,
  showToast
}) => {
  useAndroidBackHandler(true, () => { onClose(); return true; }, BACK_PRIORITY.LIGHTBOX);

  const [messages, setMessages] = useState<TermChatMessage[]>([]);
  const [starterSuggestions, setStarterSuggestions] = useState<string[]>([]);
  const [loadingStarters, setLoadingStarters] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const startersFetchedTermRef = useRef<string>('');

  useEffect(() => {
    setMessages([]);
    setStarterSuggestions([]);
    setErrorText(null);
    setIsSending(false);
    startersFetchedTermRef.current = '';
  }, [term]);

  // Dynamically generate interactive term-specific starter suggestions via AI once per term
  useEffect(() => {
    if (!open || messages.length > 0 || starterSuggestions.length > 0) return;
    if (startersFetchedTermRef.current === term) return;
    startersFetchedTermRef.current = term;
    let cancelled = false;
    setLoadingStarters(true);
    void fetchTermStarterSuggestions(term, translationAr).then((sugg) => {
      if (!cancelled) {
        setStarterSuggestions(sugg);
        setLoadingStarters(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, term, translationAr, messages.length, starterSuggestions.length]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending, open]);

  const sendQuestion = useCallback(
    async (questionText: string) => {
      const clean = questionText.trim();
      if (!clean || isSending) return;

      const prevHistory = [...messages];
      setMessages((prev) => [...prev, { role: 'user', text: clean }]);
      setErrorText(null);
      setIsSending(true);

      try {
        const res = await askTermFollowUpQuestion(term, clean, {
          translationAr,
          history: prevHistory
        });
        if (res.ok && res.answer) {
          setMessages((prev) => [
            ...prev,
            {
              role: 'assistant',
              text: res.answer!,
              suggestions: res.suggestions || []
            }
          ]);
        } else {
          setErrorText(res.errorMessage || 'تعذر الحصول على إجابة حالياً.');
        }
      } finally {
        setIsSending(false);
      }
    },
    [isSending, messages, term, translationAr]
  );

  if (!open) return null;

  const handleCopyAnswer = (text: string, idx: number) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedIndex(idx);
        showToast?.('تم نسخ الإجابة', 'success');
        window.setTimeout(() => setCopiedIndex(null), 1500);
      })
      .catch(() => {});
  };

  const lastAssistantSuggestions =
    [...messages].reverse().find((m) => m.role === 'assistant')?.suggestions || [];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[200] bg-black/45 flex items-end sm:items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Minimal Calm Header */}
        <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div
                dir="ltr"
                className="text-xs font-extrabold text-slate-900 dark:text-white truncate"
              >
                {term}
              </div>
              {translationAr && (
                <div
                  dir="auto"
                  className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate"
                >
                  {translationAr}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorText(null);
                }}
                className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="مسح المحادثة"
                aria-label="Clear chat"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              title="إغلاق"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages & Interactive AI Suggestions */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 min-h-[160px]"
        >
          {messages.length === 0 ? (
            <div className="space-y-2.5 py-1">
              <p
                dir="auto"
                className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed"
              >
                اسأل أي سؤال حول هذا المصطلح، أو اختر من الاقتراحات التفاعلية:
              </p>

              {loadingStarters ? (
                <div className="flex items-center gap-1.5 text-[11px] text-indigo-500 dark:text-indigo-400">
                  <Sparkles className="w-3 h-3 animate-pulse" />
                  <span>جاري اقتراح أسئلة مناسبة للمصطلح...</span>
                </div>
              ) : starterSuggestions.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {starterSuggestions.map((q, i) => (
                    <button
                      key={`${q}-${i}`}
                      type="button"
                      disabled={isSending}
                      onClick={() => void sendQuestion(q)}
                      dir="auto"
                      className="px-2.5 py-1 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/70 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300 text-left leading-snug transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'user' ? (
                    <div
                      dir="auto"
                      className="max-w-[88%] px-3 py-2 rounded-2xl bg-emerald-600 text-white text-[13px] leading-relaxed"
                    >
                      {msg.text}
                    </div>
                  ) : (
                    <div className="max-w-[95%] px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                      <p
                        dir="auto"
                        className="text-[13px] text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap"
                      >
                        {msg.text}
                      </p>
                      <div className="flex items-center justify-end gap-1">
                        {onTriggerTTS && (
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerTTS(
                                msg.text,
                                `mini-chat-tts-${term}-${idx}`,
                                (msg.text.match(/[\u0600-\u06FF]/g)?.length || 0) >
                                  (msg.text.match(/[A-Za-z]/g)?.length || 0)
                                  ? 'ar-SA'
                                  : 'en-US'
                              )
                            }
                            className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
                            title="استمع للإجابة"
                            aria-label="Listen to answer"
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyAnswer(msg.text, idx)}
                          className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
                          title="نسخ الإجابة"
                          aria-label="Copy answer"
                        >
                          {copiedIndex === idx ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Interactive AI-generated follow-up suggestions (distinct color & smaller font) */}
              {!isSending && lastAssistantSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {lastAssistantSuggestions.map((q, i) => (
                    <button
                      key={`${q}-${i}`}
                      type="button"
                      onClick={() => void sendQuestion(q)}
                      dir="auto"
                      className="px-2.5 py-1 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800/70 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300 text-left leading-snug transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {isSending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-1">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-500" />
              <span>جاري تجهيز الإجابة...</span>
            </div>
          )}

          {errorText && (
            <div
              dir="auto"
              className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
            >
              {errorText}
            </div>
          )}
        </div>

        {/* Zero-lag isolated input bar */}
        <MiniChatInputBar disabled={isSending} onSubmitText={(txt) => void sendQuestion(txt)} />
      </div>
    </div>
  );
};
