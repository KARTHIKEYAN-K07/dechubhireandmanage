import './app-loader.css';

type AppLoaderProps = {
  label?: string;
  variant?: 'page' | 'inline' | 'compact';
};

export function AppLoaderWheel({ compact = false }: { compact?: boolean }) {
  return (
    <span className={compact ? 'app-loader-wheel app-loader-wheel--compact' : 'app-loader-wheel'} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => <span key={index} />)}
    </span>
  );
}

export default function AppLoader({ label, variant = 'page' }: AppLoaderProps) {
  if (variant === 'compact') return (
    <span className="app-loader app-loader--compact" role="status">
      <AppLoaderWheel compact />{label || 'Loading'}
    </span>
  );

  return (
    <div className={'app-loader app-loader--' + variant} role="status" aria-label={label || 'Loading'}>
      <AppLoaderWheel />
      {label && <span className="app-loader-label">{label}</span>}
    </div>
  );
}
