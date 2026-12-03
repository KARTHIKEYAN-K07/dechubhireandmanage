import './app-loader.css';

type AppLoaderProps = {
  label?: string;
  variant?: 'page' | 'inline';
};

export default function AppLoader({ label, variant = 'page' }: AppLoaderProps) {
  return (
    <div className={`app-loader app-loader--${variant}`} role="status" aria-label={label || 'Loading'}>
      <span className="app-loader-wheel" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => <span key={index} />)}
      </span>
      {label && <span className="app-loader-label">{label}</span>}
    </div>
  );
}
