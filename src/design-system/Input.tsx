import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  id: string;
  hint?: string;
  error?: string;
  trailingAction?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  function TextInput({ label, id, hint, error, trailingAction, className = '', ...rest }, ref) {
    const describedById = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#071D35]"
        >
          {label}
        </label>
        <div className="relative">
          <input
            ref={ref}
            id={id}
            aria-invalid={Boolean(error)}
            aria-describedby={describedById}
            className={`w-full min-h-[44px] rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#071D35] placeholder:text-[#617488] transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-[#00A58C]/25 ${
              error
                ? 'border-[#B91C1C] focus:border-[#B91C1C]'
                : 'border-[#CBD5E1] hover:border-[#94A3B8] focus:border-[#00A58C]'
            } ${trailingAction ? 'pr-11' : ''} ${className}`}
            {...rest}
          />
          {trailingAction && (
            <div className="absolute inset-y-0 right-1.5 flex items-center">
              {trailingAction}
            </div>
          )}
        </div>
        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className="text-xs text-[#617488]">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);
