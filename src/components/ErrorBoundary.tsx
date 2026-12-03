import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-paper text-ink p-6 flex items-center justify-center">
          <div className="sketch bg-sheet max-w-lg w-full p-6 space-y-4">
            <h1 className="text-2xl font-extrabold text-mark">
              Ocorreu um erro inesperado
            </h1>
            <p className="text-sm text-ink-soft">
              Não foi possível concluir a operação. Recarregue a página ou tente
              novamente.
            </p>
            <button
              type="button"
              className="btn btn-pen btn-sm"
              onClick={() => window.location.reload()}
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
