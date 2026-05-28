import { Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface Props {
  /** Compact icon-only style for tight headers */
  compact?: boolean;
  className?: string;
}

export default function InstallAppButton({ compact, className = '' }: Props) {
  const { showButton, install, canNativeInstall } = usePwaInstall();

  if (!showButton) return null;

  const handleClick = async () => {
    const outcome = await install();
    if (outcome === 'accepted') {
      toast.success('App installed — open it from your home screen');
    } else if (outcome === 'dismissed') {
      toast('Install cancelled');
    } else {
      toast(
        'Tap ⋮ in Chrome → Install app (or Add to Home screen). HTTPS is required for one-tap install.',
        { duration: 6000 }
      );
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`md:hidden flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl border border-brand-copper/30 bg-brand-copper/10 text-brand-copper hover:bg-brand-copper/15 shrink-0 ${className}`}
        aria-label="Install app"
        title="Install app"
      >
        <Download size={18} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`md:hidden flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold min-h-[44px]
        text-brand-copper bg-brand-copper/10 border border-brand-copper/25 hover:bg-brand-copper/15 shrink-0 ${className}`}
    >
      <Download size={16} />
      <span>{canNativeInstall ? 'Install app' : 'Add to home'}</span>
    </button>
  );
}
