import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#f5f5f0' }}>
          <div className="text-center px-4 max-w-[400px]">
            <div className="text-[80px] mb-4">😵</div>
            <h1 className="text-[24px] font-bold text-[#1a1a1a] mb-2">
              出错了
            </h1>
            <p className="text-[16px] text-gray-500 mb-2">
              Something went wrong
            </p>
            <p className="text-[14px] text-gray-400 mb-8 break-words">
              {this.state.error?.message}
            </p>
            <button
              onClick={this.handleRetry}
              className="bg-primary-600 text-white text-[18px] font-bold px-8 py-4 rounded-2xl active:bg-primary-700"
              style={{ minHeight: 52 }}
            >
              重试 / Retry
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
