import React, { useState, useRef, useEffect } from 'react';
import {
  MessageCircle,
  Send,
  X,
  Copy,
  Check,
  RefreshCw,
  Trash2
} from 'lucide-react';
import { MobileSafeInput } from './MobileSafeInput';
import {
  TermChatMessage,
  askTermFollowUpQuestion
} from '../services/termExplanationService';

interface TermMiniChatPopoverProps {
  term: string;
  translationAr?: string;
  open: boolean;
  onClose: () => void;
  showToast?: (message: string, type?: string) => void;
}

const SUGGESTED_QUESTIONS: Array<{ label: string; prompt: string }> = [
  {
    label: 'الأهمية السريرية',
    prompt: 'ما الأهمية السريرية لهذا المصطلح ومتى أواجهه في المستشفى؟'
  },
  {
    label: 'الأسباب والأعراض',
    prompt: 'اذكر باختصار أهم الأسباب والأعراض المرتبطة بهذا المصطلح.'
  },
  {
    label: 'كيف أحفظه بسهولة؟',
    prompt: 'كيف أحفظ هذا المصطلح ومعناه بسهولة مع تفكيكه إن أمكن؟'
  },
  {
    label: 'مثال من الامتحانات',
    prompt: 'أعطني مثالاً أو سؤالاً سريرياً قصيراً من نمط الامتحانات الطبية حول هذا المصطلح.'
  }
];

export const TermMiniChatPopover: React.FC<TermMiniChatPopoverProps> = ({
  term,
  translationAr,
  open,
  onClose,
  showToast
}) => {
  const [messages, setMessages] = useState<TermChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setInputText('');
    setErrorText(null);
    setIsSending(false);
  }, [term]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending, open]);

  if (!open) return null;

  const sendQuestion = async (questionText: string) => {
    const clean = questionText.trim();
    if (!clean || isSending) return;

    const prevHistory = [...messages];
    setMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setInputText('');
    setErrorText(null);
    setIsSending(true);

    try {
      const res = await askTermFollowUpQuestion(term, clean, {
        translationAr,
        history: prevHistory
      });
      if (res.ok && res.answer) {
        setMessages((prev) => [...prev, { role: 'assistant', text: res.answer! }]);
      } else {
        setErrorText(res.errorMessage || 'تعذر الحصول على إجابة حالياً.');
      }
    } finally {
      setIsSending(false);
    }
  };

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

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[200] bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3 sm:p-4"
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

        {/* Messages & Suggested Questions */}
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
                اختر سؤالاً سريعاً أو اكتب سؤالك حول هذا المصطلح:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendQuestion(q.prompt)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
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
                      <div className="flex justify-end">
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

              {/* Compact follow-up suggestion chips */}
              {!isSending && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => void sendQuestion(q.prompt)}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                    >
                      {q.label}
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

        {/* Clean Bottom Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(inputText);
          }}
          className="px-3 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-slate-950/40"
        >
          <MobileSafeInput
            type="text"
            value={inputText}
            onValueChange={setInputText}
            placeholder="اسأل عن هذا المصطلح..."
            dir="auto"
            className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={isSending || !inputText.trim()}
            className="h-8 w-8 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white inline-flex items-center justify-center shrink-0 transition-colors"
            title="إرسال"
            aria-label="Send"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
};
