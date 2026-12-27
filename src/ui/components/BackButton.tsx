import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../store';
import { Button } from './basics';

export function BackButton() {
  return (
    <Button
      variant="ghost" className="-ml-2 px-2"
      // Opened directly from a link, going back would leave the app, so fall back to Home.
      onClick={() => (useApp.getState().historyDepth > 0 ? window.history.back() : useApp.getState().go({ screen: 'home' }))}
    >
      <ArrowLeft size={18} aria-hidden /> Back
    </Button>
  );
}
