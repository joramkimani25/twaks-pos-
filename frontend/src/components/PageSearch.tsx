import { Search, X } from 'lucide-react';
import clsx from 'clsx';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
}

/** Consistent search field with icon — use on list/filter bars across pages. */
export default function PageSearch({
  value,
  onChange,
  placeholder = 'Search…',
  className,
  id,
}: Props) {
  return (
    <div className={clsx('relative flex-1 min-w-[10rem] max-w-md', className)}>
      <Search
        size={16}
        className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
        aria-hidden
      />
      <input
        id={id}
        type="search"
        className="input pl-9 pr-9 text-sm w-full"
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        autoComplete="off"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-600"
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  );
}
