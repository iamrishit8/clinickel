import { useI18n } from '@clinickel/i18n/react';
import type { ReactNode } from 'react';
import { Button } from './Button.tsx';
import { DangerIcon, InfoIcon } from './icons.tsx';

export interface EmptyStateProps {
  title: string;
  description?: string;
  /** The way out, usually a button that adds the first record. */
  action?: ReactNode;
}

/** For when the data was loaded and there is none. Never for data that could not be loaded. */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong p-6 text-center">
      <p className="font-medium">{title}</p>
      {description && <p className="text-muted">{description}</p>}
      {action}
    </div>
  );
}

/** A placeholder that holds the space. `label` says what is coming. */
export function LoadingState({ label }: { label?: string }) {
  const words = useI18n().t.ui;
  return (
    <div role="status" className="flex flex-col gap-3 py-2">
      <span className="text-muted">{label ?? words.loading}</span>
      {['w-full', 'w-5/6', 'w-2/3'].map((width) => (
        <span
          key={width}
          aria-hidden="true"
          className={`h-4 rounded-sm bg-raised motion-safe:animate-pulse ${width}`}
        />
      ))}
    </div>
  );
}

export interface ErrorStateProps {
  title: string;
  /** What happened to the user's work and what to do now. */
  description?: string;
  onRetry?: () => void;
}

export function ErrorState({ title, description, onRetry }: ErrorStateProps) {
  const words = useI18n().t.ui;
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-danger bg-danger-soft p-4"
    >
      <p className="flex items-center gap-2 font-medium text-danger">
        <DangerIcon />
        {title}
      </p>
      {description && <p>{description}</p>}
      {onRetry && <Button onClick={onRetry}>{words.retry}</Button>}
    </div>
  );
}

export type DataState<T> =
  | { status: 'loading' }
  | { status: 'error'; title: string; description?: string }
  | {
      status: 'ready';
      data: T;
      /** Set when this is a saved copy that may be out of date, saying from when. */
      savedCopy?: string;
    };

export interface DataViewProps<T> {
  state: DataState<T>;
  isEmpty: (data: T) => boolean;
  empty: EmptyStateProps;
  onRetry?: () => void;
  loadingLabel?: string;
  children: (data: T) => ReactNode;
}

/**
 * Shows exactly one of loading, failed, empty or the data, so "none" is never claimed for records
 * that were not read. A saved copy (offline) is shown with a line saying so.
 */
export function DataView<T>({
  state,
  isEmpty,
  empty,
  onRetry,
  loadingLabel,
  children,
}: DataViewProps<T>) {
  if (state.status === 'loading')
    return <LoadingState {...(loadingLabel !== undefined && { label: loadingLabel })} />;
  if (state.status === 'error') {
    const { title, description } = state;
    return (
      <ErrorState
        title={title}
        {...(description !== undefined && { description })}
        {...(onRetry && { onRetry })}
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {state.savedCopy && (
        <p className="flex items-center gap-2 text-info">
          <InfoIcon />
          {state.savedCopy}
        </p>
      )}
      {isEmpty(state.data) ? <EmptyState {...empty} /> : children(state.data)}
    </div>
  );
}
