import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('RJ-Helyume UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full bg-[#131314] text-[#E3E3E3] flex items-center justify-center px-4">
          <div className="max-w-md w-full rounded-3xl border border-white/10 bg-[#1E1F20] p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              Geçici bir sorun oluştu
            </h2>
            <p className="text-sm text-[#C4C7C5] leading-relaxed">
              Uygulama verileri yüklenirken beklenmeyen bir hata yaşandı. Sayfayı yenileyerek devam edebilirsiniz.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-full bg-[#A8C7FA] text-[#041E49] text-sm font-medium hover:bg-[#C2D7FC] transition-colors cursor-pointer"
            >
              Sayfayı Yenile
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
