import { AppLoaderWheel } from './AppLoader';
import { ReactNode } from 'react';

interface ActionButtonProps {
  children:  ReactNode;
  onClick:   () => void | Promise<void>;   // accepts both sync and async
  loading?:  boolean;
  disabled?: boolean;
  type?:     'button' | 'submit' | 'reset';
  className?: string;
}

export default function ActionButton({
  children,
  onClick,
  loading   = false,
  disabled  = false,
  type      = 'button',
  className = '',
}: ActionButtonProps) {
  const isDisabled = loading || disabled;

  const handleClick = () => {
    if (isDisabled) return;
    // Swallow the Promise — button handlers must be void
    void onClick();
  };

  return (
    <button
      type={type}
      className={`btn-primary ${className}`.trim()}
      onClick={handleClick}
      disabled={isDisabled}
      aria-busy={loading}
      aria-disabled={isDisabled}
    >
      {loading ? (
        <>
          <AppLoaderWheel compact />
          Processing…
        </>
      ) : (
        children
      )}
    </button>
  );
}