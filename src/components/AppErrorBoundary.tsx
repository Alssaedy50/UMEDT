import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface AppErrorBoundaryProps {
  sectionName: string;
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates runtime render errors inside individual app tabs so a fault in one
 * section never blanks out the rest of UMEDT or its bottom navigation bar.
 */
export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: ''
    };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[UMEDT ErrorBoundary:${this.props.sectionName}]`, error, info?.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        dir="auto"
        className="max-w-lg mx-auto my-8 p-5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-500/35 shadow-sm space-y-3 text-center"
      >
        <div className="w-11 h-11 mx-auto rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            حدث خطأ غير متوقع في قسم {this.props.sectionName}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            تم عزل الخطأ لحماية بياناتك وبقية أقسام التطبيق. يمكنك إعادة تحميل هذا القسم الآن.
          </p>
        </div>
        {this.state.errorMessage && (
          <div
            dir="ltr"
            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300 break-words"
          >
            {this.state.errorMessage}
          </div>
        )}
        <button
          type="button"
          onClick={this.handleReset}
          className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>إعادة تحميل القسم</span>
        </button>
      </div>
    );
  }
}
