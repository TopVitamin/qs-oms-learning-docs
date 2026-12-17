import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  inputSize?: 'sm' | 'md';
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
  error?: boolean;
  mono?: boolean;
  clearable?: boolean;
  onClear?: () => void;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      wrapperClassName,
      inputSize = 'md',
      leftIcon,
      rightSlot,
      error = false,
      mono = false,
      clearable = false,
      onClear,
      value,
      disabled,
      ...props
    },
    ref,
  ) => {
    const hasValue = value !== undefined && value !== null && String(value).length > 0;
    const showClear = clearable && hasValue && !disabled && Boolean(onClear);
    // 只要启用了 clearable/leftIcon/rightSlot 就固定保持外层容器结构，避免首字输入或清空末字时卸载重建 <input> 导致失焦与中文输入法中断
    const needsWrapper = Boolean(leftIcon || rightSlot || (clearable && onClear));

    const inputBaseClass = cn(
      'w-full rounded-md border bg-white text-[#1D2129] placeholder:text-[#86909C]',
      'transition-all duration-150 tabular-nums',
      'focus:outline-none focus:ring-2',
      'disabled:cursor-not-allowed disabled:bg-[#F7F9FC] disabled:text-[#86909C]',
      error
        ? 'border-[#F53F3F] focus:border-[#F53F3F] focus:ring-[#F53F3F]/15'
        : 'border-[var(--oms-border-strong)] hover:border-[#B6C5DC] focus:border-[var(--oms-brand)] focus:ring-[var(--oms-ring-brand)]',
      inputSize === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-[34px] px-3 text-[13px]',
      mono && 'tabular-nums',
      leftIcon && (inputSize === 'sm' ? 'pl-8' : 'pl-8.5'),
      (showClear || rightSlot) && 'pr-8',
      showClear && rightSlot && 'pr-13',
      className,
    );

    if (!needsWrapper) {
      return (
        <input
          ref={ref}
          value={value}
          disabled={disabled}
          aria-invalid={error || undefined}
          className={inputBaseClass}
          {...props}
        />
      );
    }

    return (
      <div className={cn('relative flex items-center w-full', wrapperClassName)}>
        {leftIcon && (
          <span
            className="pointer-events-none absolute left-2.5 inline-flex items-center text-[#6B7785] [&_svg]:size-3.5"
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          value={value}
          disabled={disabled}
          aria-invalid={error || undefined}
          className={inputBaseClass}
          {...props}
        />
        {(showClear || rightSlot) && (
          <div className="absolute right-2 flex items-center gap-1">
            {showClear && (
              <button
                type="button"
                onClick={onClear}
                aria-label="清空输入"
                className="inline-flex size-4 items-center justify-center rounded-full text-[#6B7785] hover:bg-[#EEF1F6] hover:text-[#1D2129] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--oms-brand)]"
              >
                <X className="size-3" />
              </button>
            )}
            {rightSlot}
          </div>
        )}
      </div>
    );
  },
);

Input.displayName = 'Input';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
  mono?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error = false, mono = false, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        aria-invalid={error || undefined}
        className={cn(
          'flex min-h-[76px] w-full rounded-md border bg-white px-3 py-2 text-[13px] leading-5 text-[#1D2129] placeholder:text-[#A9AEB8]',
          'transition-all duration-150 tabular-nums',
          'focus:outline-none focus:ring-2',
          'disabled:cursor-not-allowed disabled:bg-[#F7F9FC] disabled:text-[#A9AEB8]',
          error
            ? 'border-[#F53F3F] focus:border-[#F53F3F] focus:ring-[#F53F3F]/15'
            : 'border-[#DCE1EA] hover:border-[#B6C5DC] focus:border-[#1664FF] focus:ring-[#1664FF]/15',
          mono && 'tabular-nums text-xs',
          className,
        )}
        {...props}
      />
    );
  },
);

Textarea.displayName = 'Textarea';

export interface SearchInputProps extends Omit<InputProps, 'leftIcon' | 'clearable'> {
  shortcutHint?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ shortcutHint, rightSlot, onClear, value, onChange, ...props }, ref) => {
    const handleClear = () => {
      if (onClear) {
        onClear();
        return;
      }
      if (onChange) {
        const syntheticEvent = {
          target: { value: '' },
          currentTarget: { value: '' },
        } as React.ChangeEvent<HTMLInputElement>;
        onChange(syntheticEvent);
      }
    };

    const hasValue = value !== undefined && value !== null && String(value).length > 0;

    return (
      <Input
        ref={ref}
        value={value}
        onChange={onChange}
        leftIcon={<Search className="size-3.5 text-[#86909C]" />}
        clearable
        onClear={handleClear}
        rightSlot={
          rightSlot ??
          (!hasValue && shortcutHint ? (
            <kbd className="pointer-events-none hidden sm:inline-flex items-center rounded bg-[#F2F4F8] px-1.5 py-0.5 text-[11px] font-medium text-[#86909C]">
              {shortcutHint}
            </kbd>
          ) : undefined)
        }
        {...props}
      />
    );
  },
);

SearchInput.displayName = 'SearchInput';
