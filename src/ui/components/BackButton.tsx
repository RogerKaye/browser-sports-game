import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../store';
import { Button } from './basics';

export function BackButton() {
  return (
    <Button
      variant="ghost" className="-ml-2 px-2"
      // Opened directly from a link there is nothing to go back to, so fall back to Home.
      onClick={() => (window.history.length > 1 ? window.history.back() : useApp.getState().go({ screen: 'home' }))}
    >
      <ArrowLeft size={18} aria-hidden /> Back
    </Button>
  );
}
