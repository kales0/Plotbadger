// Small status pieces: Spinner, EmptyState, ErrorBoundary, Kbd.

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import type { Hue } from '../../shared/types.ts';
import { cx } from '../lib/util.ts';
import { Icon } from './Icon.tsx';

/** Loading ring. size: sm | md; label is read by screen readers. */
export function Spinner({ size = 'md', label = 'Loading' }: { size?: 'sm' | 'md'; label?: string }) {
  return <span className={cx('ui-spinner', `is-${size}`)} role="status" aria-label={label} />;
}

export interface EmptyStateProps {
  icon?: string;
  hue?: Hue;
  title: ReactNode;
  /** Explanatory text. */
  children?: ReactNode;
  /** Buttons. */
  actions?: ReactNode;
  /** compact = one quiet block inside a panel; default fills the view. */
  compact?: boolean;
}

/** Friendly placeholder for an empty place: icon, title, explanation, actions. */
export function EmptyState({ icon = 'Sprout', hue = 'slate', title, children, actions, compact }: EmptyStateProps) {
  return (
    <div className={cx('ui-empty', compact && 'is-compact')} data-hue={hue}>
      <span className="ui-empty-icon"><Icon name={icon} size={compact ? 'lg' : 'xl'} /></span>
      <p className="title">{title}</p>
      {children && <div className="ui-empty-text">{children}</div>}
      {actions && <div className="row wrap ui-empty-actions">{actions}</div>}
    </div>
  );
}

/** A keyboard key: <Kbd>Ctrl K</Kbd>. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ui-kbd">{children}</kbd>;
}

interface BoundaryProps { children: ReactNode; label?: string; resetKey?: string }

/** Contains a crash to one part of the screen. Changing resetKey clears the error. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null; resetKey?: string }> {
  state: { error: Error | null; resetKey?: string } = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: { error: Error | null; resetKey?: string }) {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.label ?? 'view'}]`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="ui-error" role="alert">
        <EmptyState
          icon="TriangleAlert"
          hue="coral"
          title={`${this.props.label ?? 'This part'} ran into a problem`}
          actions={<button type="button" className="ui-btn is-soft is-md" onClick={() => this.setState({ error: null })}>Try again</button>}
        >
          <p>Your data is safe on disk. The rest of the app keeps working.</p>
          <pre className="ui-error-text">{error.message}</pre>
        </EmptyState>
      </div>
    );
  }
}
