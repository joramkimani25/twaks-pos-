import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Bell, ArrowDownLeft, ArrowUpRight, History, Package, X } from 'lucide-react';
import { format } from 'date-fns';
import clsx from 'clsx';
import { inventoryApi } from '../api/inventory';
import type { TransferLog } from '../types';
import { useAuth } from '../context/AuthContext';
import { countUnread, getSeenTransferIds, markTransfersSeen } from '../utils/transferNotifications';
import { bindTransferSoundUnlock, playStockOutTransferSound } from '../utils/transferNotificationSound';

const BRANCH_LABELS: Record<string, string> = {
  kabucho_gee: 'Kabucho Gee',
  t_wakas: 'T-Wakas',
  t_two: 'T-Two',
  hardwood_junior: 'Hardwood Junior',
};

function useIsMobileNav() {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

function branchLabel(id: string, branches: { id: string; name: string }[]): string {
  const hit = branches.find(b => b.id.toLowerCase() === id.toLowerCase());
  return hit?.name ?? BRANCH_LABELS[id.toLowerCase()] ?? id;
}

function directionLabel(t: TransferLog): { text: string; className: string; Icon: typeof ArrowDownLeft } {
  if (t.direction === 'incoming') {
    return { text: 'Stock in', className: 'badge-green', Icon: ArrowDownLeft };
  }
  if (t.direction === 'outgoing') {
    return { text: 'Stock out', className: 'badge-yellow', Icon: ArrowUpRight };
  }
  return { text: 'Transfer', className: 'badge-blue', Icon: Package };
}

export default function TransferNotificationsBell() {
  const { user, branch, branches } = useAuth();
  const isMobile = useIsMobileNav();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<TransferLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [desktopPos, setDesktopPos] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const knownStockOutIdsRef = useRef<Set<string> | null>(null);

  const close = useCallback(() => setOpen(false), []);

  const updateDesktopAnchor = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || isMobile) {
      setDesktopPos(null);
      return;
    }
    const rect = btn.getBoundingClientRect();
    const panelWidth = Math.min(352, window.innerWidth - 16);
    const right = Math.max(8, window.innerWidth - rect.right);
    const top = rect.bottom + 8;
    const maxTop = window.innerHeight - 120;
    setDesktopPos({
      top: Math.min(top, maxTop),
      right: Math.min(right, window.innerWidth - panelWidth - 8),
    });
  }, [isMobile]);

  const load = useCallback(async () => {
    if (!branch?.id || !user?.id) return;
    setLoading(true);
    try {
      const res = await inventoryApi.transferRecent({ days: 14, limit: 25 });
      const list = res.transfers ?? [];
      setItems(list);
      const seen = getSeenTransferIds(branch.id, user.id);
      setUnread(countUnread(list.map(t => t.transfer_id), seen));

      const stockOut = list.filter(t => t.direction === 'outgoing');
      const currentIds = new Set(stockOut.map(t => t.transfer_id));
      if (knownStockOutIdsRef.current !== null) {
        const hasNewStockOut = stockOut.some(t => !knownStockOutIdsRef.current!.has(t.transfer_id));
        if (hasNewStockOut) {
          void playStockOutTransferSound();
        }
      }
      knownStockOutIdsRef.current = currentIds;
    } catch {
      setItems([]);
      setUnread(0);
    } finally {
      setLoading(false);
    }
  }, [branch?.id, user?.id]);

  useEffect(() => {
    bindTransferSoundUnlock();
    knownStockOutIdsRef.current = null;
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!branch?.id) return;
    knownStockOutIdsRef.current = null;
  }, [branch?.id]);

  useEffect(() => {
    if (!open) return;
    updateDesktopAnchor();
    const onResize = () => updateDesktopAnchor();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, updateDesktopAnchor]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  const toggleOpen = () => {
    const next = !open;
    if (next) {
      updateDesktopAnchor();
      if (branch?.id && user?.id && items.length) {
        markTransfersSeen(branch.id, user.id, items.map(t => t.transfer_id));
        setUnread(0);
      }
    }
    setOpen(next);
  };

  const markAllRead = () => {
    if (branch?.id && user?.id) {
      markTransfersSeen(branch.id, user.id, items.map(t => t.transfer_id));
      setUnread(0);
    }
  };

  if (!branch) return null;

  const panelHeader = (
    <div className="px-3 py-3 border-b border-gray-100 flex items-start justify-between gap-2 bg-gray-50 shrink-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-gray-800">Stock transfers</p>
        <p className="text-[10px] text-gray-500 truncate">{branch.name} · last 14 days</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {unread > 0 && (
          <button type="button" onClick={markAllRead} className="text-[10px] font-semibold text-brand-copper hover:underline">
            Mark read
          </button>
        )}
        {isMobile && (
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-200"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        )}
      </div>
    </div>
  );

  const panelList = (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
      {loading && items.length === 0 ? (
        <p className="text-center text-xs text-gray-500 py-10">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-center text-xs text-gray-500 py-10 px-4">No recent transfers for this branch</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map(t => {
            const dir = directionLabel(t);
            const Icon = dir.Icon;
            const otherBranch = t.direction === 'incoming' ? t.from_branch : t.to_branch;
            return (
              <li key={t.transfer_id} className="px-3 py-3 active:bg-gray-50">
                <div className="flex items-start gap-2">
                  <span className={clsx('shrink-0 mt-0.5 inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap', dir.className)}>
                    <Icon size={10} />
                    {dir.text}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-gray-800 break-words">
                      {t.direction === 'incoming' ? 'From' : 'To'}{' '}
                      {branchLabel(otherBranch, branches)}
                    </p>
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      {format(new Date(t.created_at), 'dd/MM HH:mm')}
                      {' · '}{t.lines} line{t.lines !== 1 ? 's' : ''}
                      {' · '}{Number(t.total_quantity).toLocaleString()} units
                    </p>
                    {t.requested_by_name && (
                      <p className="text-[10px] text-gray-500 break-words">
                        Requested by {t.requested_by_name}
                      </p>
                    )}
                    {(t.items?.length ?? 0) > 0 && (
                      <p className="text-[10px] text-gray-600 break-words mt-0.5 line-clamp-2">
                        {t.items!.map(i => i.product_name).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const panelFooter = (
    <div className="p-3 border-t border-gray-100 bg-gray-50 shrink-0">
      <Link
        to="/transfer-logs"
        onClick={close}
        className="btn-primary w-full justify-center text-sm py-2.5 gap-1.5"
      >
        <History size={16} />
        Transfer history
      </Link>
    </div>
  );

  const overlay = open
    ? createPortal(
        <>
          <button
            type="button"
            className="fixed inset-0 z-[80] bg-black/45 md:bg-black/20"
            aria-label="Close notifications"
            onClick={close}
          />
          {isMobile ? (
            <div
              className="fixed inset-x-0 z-[81] flex flex-col bg-white rounded-t-2xl shadow-2xl border border-gray-200 border-b-0
                         max-h-[min(78dvh,560px)]
                         bottom-[calc(3.75rem+env(safe-area-inset-bottom))]"
              role="dialog"
              aria-label="Stock transfer notifications"
            >
              <div className="flex justify-center pt-2 pb-0 shrink-0">
                <span className="w-10 h-1 rounded-full bg-gray-300" aria-hidden />
              </div>
              {panelHeader}
              {panelList}
              {panelFooter}
            </div>
          ) : (
            <div
              className="fixed z-[81] flex flex-col bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden
                         w-[min(22rem,calc(100vw-1rem))] max-h-[min(50dvh,22rem)]"
              style={desktopPos ? { top: desktopPos.top, right: desktopPos.right } : { top: 56, right: 8 }}
              role="dialog"
              aria-label="Stock transfer notifications"
            >
              {panelHeader}
              {panelList}
              {panelFooter}
            </div>
          )}
        </>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggleOpen}
        className="relative flex items-center justify-center p-2 rounded-lg min-h-[44px] min-w-[44px] text-gray-600 hover:bg-gray-100 border border-gray-200 shrink-0"
        aria-label="Transfer notifications"
        aria-expanded={open}
        title="Stock transfers"
      >
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-red-600 text-white text-[10px] font-bold leading-none">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {overlay}
    </>
  );
}
