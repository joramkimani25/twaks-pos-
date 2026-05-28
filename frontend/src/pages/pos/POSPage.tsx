import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search, Plus, Minus, Trash2, ShoppingCart, X, ChevronRight, SquarePen, WifiOff, RefreshCw, FileText, Palette, Pause, Play, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { productsApi } from '../../api/products';
import { salesApi } from '../../api/sales';
import type { Product, CartLine, Payment, Sale, SaleLine } from '../../types';
import PaymentModal from '../../components/PaymentModal';
import Receipt from '../../components/Receipt';
import clsx from 'clsx';
import { useAuth } from '../../context/AuthContext';
import { useOffline } from '../../context/OfflineContext';
import { offlineDb } from '../../db/offlineDb';
import CrossBranchTransferModal from '../../components/CrossBranchTransferModal';
import { apiGet } from '../../api/client';
import { createPaymentLineId } from '../../utils/paymentMethods';
import {
  createCartLineFromProduct,
  createCartLineId,
  formatLineNoteForSale,
  hasCartLineColor,
  noteWithoutColorPrefix,
  parseColorFromLineNote,
} from '../../utils/cartLines';
import {
  type HeldCart,
  addHeldCart,
  heldCartQuantity,
  heldCartTotal,
  listHeldCarts,
  removeHeldCart,
} from '../../utils/heldCarts';

const ALLOWED_BRANCH_IDS = new Set(['kabucho_gee', 't_wakas', 't_two']);

const BRANCH_BADGE_COLORS: Record<string, string> = {
  kabucho_gee: 'bg-purple-100 text-purple-700',
  t_wakas:     'bg-amber-100 text-amber-700',
  t_two:       'bg-blue-100 text-blue-700',
};

const calcLineTotal = (quantity: number, unitPrice: number, discountAmount: number) =>
  Math.max(0, quantity * unitPrice - discountAmount);

const clampDiscountAmount = (amount: number, quantity: number, unitPrice: number) => {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return Math.min(quantity * unitPrice, Math.max(0, safeAmount));
};

/** Cart-only sell price — never below cost when cost is known. */
const clampUnitPrice = (price: number, unitCost?: number) => {
  const safe = Number.isFinite(price) ? price : 0;
  const min = unitCost != null && unitCost > 0 ? unitCost : 0;
  return Math.max(min, safe);
};

function mapQuotationLinesToCart(lines: SaleLine[], products: Product[]): CartLine[] {
  return lines.map(line => {
    const product = products.find(p => p.id === line.product_id);
    const qty = Number(line.quantity);
    const unitPrice = Number(line.unit_price);
    const discountAmt = Number(
      line.line_discount_amount
      ?? line.discount_amount
      ?? (qty * unitPrice * (Number(line.discount_pct || 0) / 100))
    );
    const lineDiscount = clampDiscountAmount(discountAmt, qty, unitPrice);
    return {
      line_id: createCartLineId(),
      product_id: line.product_id,
      product_name: line.product_name,
      unit: product?.unit ?? 'pcs',
      unit_price: unitPrice,
      unit_cost: product?.cost_price != null && product.cost_price > 0 ? product.cost_price : undefined,
      quantity: qty,
      discount_pct: Number(line.discount_pct || 0),
      line_discount_amount: lineDiscount,
      line_color: parseColorFromLineNote(line.line_note),
      line_note: noteWithoutColorPrefix(line.line_note),
      line_total: calcLineTotal(qty, unitPrice, lineDiscount),
    };
  });
}

export default function POSPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { branch, canTransferStock, user } = useAuth();
  const { isOnline, refreshPendingCount }  = useOffline();

  const [products,    setProducts]    = useState<Product[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]); // cached full list for offline search
  const [fromCache,   setFromCache]   = useState(false);
  const [query,       setQuery]       = useState('');
  const [cart,        setCart]        = useState<CartLine[]>([]);
  const [discount,    setDiscount]    = useState(0);
  const [loadingProd, setLoadingProd] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [receipt,       setReceipt]       = useState<{
    id: string;
    receipt_no: string;
    total: number;
    change: number;
    document_type?: 'sale' | 'quotation';
    outstanding_balance?: number;
    credit_amount?: number;
  } | null>(null);
  const [receiptLines,  setReceiptLines]  = useState<CartLine[]>([]);
  const [receiptPaymentMethods, setReceiptPaymentMethods] = useState<string[]>([]);
  const [receiptCustomer, setReceiptCustomer] = useState<{ name?: string; phone?: string } | null>(null);
  const [processing,    setProcessing]    = useState(false);
  const [mobilePane,    setMobilePane]    = useState<'products' | 'cart'>('products');
  const [editingLineId,   setEditingLineId]   = useState<string | null>(null);
  const [colorLineId,     setColorLineId]     = useState<string | null>(null);
  const [transferProduct, setTransferProduct] = useState<Product | null>(null);
  const [sourceQuotationId, setSourceQuotationId] = useState<string | null>(null);
  const [sourceQuotationNo, setSourceQuotationNo] = useState<string | null>(null);
  const [quotationCustomer, setQuotationCustomer] = useState<{ name?: string; phone?: string } | null>(null);
  const [quotationMode, setQuotationMode] = useState(false);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [showHolds, setShowHolds] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingQuotationId = useRef<string | null>(null);
  const cartQty = cart.reduce((s, l) => s + l.quantity, 0);
  const isAllowedBranch = ALLOWED_BRANCH_IDS.has(branch?.id?.toLowerCase() ?? '');

  const filterPosProducts = useCallback((data: Product[]) => (
    canTransferStock ? data : data.filter(p => p.is_current_branch !== false)
  ), [canTransferStock]);

  /** Fetch products — multi-branch for the 3 allowed shops, own-branch otherwise. */
  const fetchProducts = useCallback(async () => {
    setLoadingProd(true);
    try {
      const data = filterPosProducts(await apiGet<Product[]>('/pos/products'));
      setAllProducts(data);
      setProducts(data);
      setFromCache(false);
      // Cache only current-branch products for offline fallback
      if (branch?.id) {
        const ownBranch = data.filter(p => p.is_current_branch !== false);
        offlineDb.cacheProducts(branch.id, ownBranch).catch(() => {});
      }
    } catch {
      // Offline fallback: load cached products (single branch)
      if (branch?.id) {
        const cached = await offlineDb.getCachedProducts(branch.id).catch(() => null);
        if (cached?.length) {
          setAllProducts(cached);
          setProducts(cached);
          setFromCache(true);
        }
      }
    } finally {
      setLoadingProd(false);
    }
  }, [branch?.id, filterPosProducts]);

  useEffect(() => { void fetchProducts(); }, [fetchProducts, location.key]);

  useEffect(() => {
    const qid = (location.state as { loadQuotationId?: string } | null)?.loadQuotationId;
    if (!qid) return;
    pendingQuotationId.current = qid;
    navigate('/pos', { replace: true, state: {} });
  }, [location.state, navigate]);

  useEffect(() => {
    const qid = pendingQuotationId.current;
    if (!qid) return;

    const loadQuotation = async () => {
      try {
        const sale: Sale = await salesApi.get(qid);
        if (sale.status !== 'quotation') {
          pendingQuotationId.current = null;
          toast.error('This quotation is no longer available');
          return;
        }
        if (!sale.lines?.length) {
          pendingQuotationId.current = null;
          toast.error('Quotation has no items');
          return;
        }
        const cartLines = mapQuotationLinesToCart(sale.lines, allProducts);
        pendingQuotationId.current = null;
        setCart(cartLines);
        setDiscount(Number(sale.discount_amount || 0));
        setSourceQuotationId(sale.id);
        setSourceQuotationNo(sale.receipt_no);
        setQuotationCustomer({
          name: sale.customer_name || undefined,
          phone: sale.customer_phone || undefined,
        });
        setQuotationMode(true);
        setMobilePane('cart');
        toast.success(`Quotation ${sale.receipt_no} loaded — complete checkout when ready`);
      } catch (err: unknown) {
        pendingQuotationId.current = null;
        toast.error((err as Error).message || 'Failed to load quotation');
      }
    };
    void loadQuotation();
  }, [allProducts]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchProducts();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchProducts]);

  // When online: search via API; when offline: filter cached list client-side
  useEffect(() => {
    if (!query) {
      setProducts(allProducts);
      return;
    }
    if (!isOnline) {
      const q = query.toLowerCase();
      setProducts(allProducts.filter(p =>
        p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q)
      ));
      return;
    }
    const t = setTimeout(async () => {
      try {
        const data = filterPosProducts(await apiGet<Product[]>(`/pos/products?q=${encodeURIComponent(query)}`));
        setProducts(data);
      } catch {
        // offline mid-search — fall back to client filter
        const q = query.toLowerCase();
        setProducts(allProducts.filter(p =>
          p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q)
        ));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query, allProducts, isOnline, filterPosProducts]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const addToCart = (product: Product) => {
    if (!quotationMode && product.on_hand <= 0) {
      toast.error(`${product.name} is out of stock`);
      return;
    }
    setCart(prev => {
      const idx = prev.findIndex(l => l.product_id === product.id && !hasCartLineColor(l));
      if (idx >= 0) {
        const updated = [...prev];
        const line    = updated[idx];
        if (!quotationMode && line.quantity >= product.on_hand) {
          toast.error(`Only ${product.on_hand} ${product.unit} in stock`);
          return prev;
        }
        const newQty = line.quantity + 1;
        updated[idx] = {
          ...line,
          quantity:   newQty,
          line_total: calcLineTotal(
            newQty,
            line.unit_price,
            clampDiscountAmount(line.line_discount_amount ?? 0, newQty, line.unit_price)
          ),
        };
        return updated;
      }
      return [...prev, createCartLineFromProduct(product)];
    });
  };

  const addProductColorVariant = (product: Product) => {
    const line = createCartLineFromProduct(product);
    setCart(prev => [...prev, line]);
    setColorLineId(line.line_id);
    setMobilePane('cart');
    toast.success('Enter color for this line');
  };

  const setLineColor = (lineId: string, color: string) => {
    const trimmed = color.trim();
    setCart(prev => prev.map(l => (
      l.line_id === lineId ? { ...l, line_color: trimmed } : l
    )));
  };

  const applyLineQuantity = (lineId: string, rawQty: number) => {
    const line = cart.find(l => l.line_id === lineId);
    const product = line ? allProducts.find(p => p.id === line.product_id) : undefined;
    let newQty = Math.floor(Math.max(0, rawQty));
    if (newQty > 0 && product && !quotationMode && newQty > product.on_hand) {
      toast.error(`Only ${product.on_hand} ${product.unit} in stock`);
      newQty = product.on_hand;
    }

    setCart(prev => prev.map(l => {
      if (l.line_id !== lineId) return l;
      if (newQty === 0) return { ...l, quantity: 0 };
      const discountAmount = clampDiscountAmount(l.line_discount_amount ?? 0, newQty, l.unit_price);
      const discountPct = (newQty * l.unit_price) > 0 ? (discountAmount / (newQty * l.unit_price)) * 100 : 0;
      return {
        ...l,
        quantity: newQty,
        line_discount_amount: discountAmount,
        discount_pct: discountPct,
        line_total: calcLineTotal(newQty, l.unit_price, discountAmount),
      };
    }).filter(l => l.quantity > 0));
  };

  const updateQty = (lineId: string, delta: number) => {
    const line = cart.find(l => l.line_id === lineId);
    if (!line) return;
    applyLineQuantity(lineId, line.quantity + delta);
  };

  const setLineQuantity = (lineId: string, rawQty: number) => {
    if (!Number.isFinite(rawQty) || rawQty < 1) {
      applyLineQuantity(lineId, 1);
      return;
    }
    applyLineQuantity(lineId, rawQty);
  };

  const removeFromCart = (lineId: string) => {
    setCart(prev => prev.filter(l => l.line_id !== lineId));
  };

  const cartLinesForSale = () =>
    cart.map(l => ({
      ...l,
      line_note: formatLineNoteForSale(l),
    }));

  const clearCart = () => {
    setCart([]);
    setDiscount(0);
    setQuotationMode(false);
    setSourceQuotationId(null);
    setSourceQuotationNo(null);
    setQuotationCustomer(null);
  };

  useEffect(() => {
    if (!branch?.id || !user?.id) return;
    setHeldCarts(listHeldCarts(branch.id, user.id));
  }, [branch?.id, user?.id]);

  const holdCart = () => {
    if (!cart.length) {
      toast.error('Cart is empty — nothing to hold');
      return;
    }
    if (!branch?.id || !user?.id) {
      toast.error('Cannot hold cart — missing session info');
      return;
    }
    const entry = addHeldCart(branch.id, user.id, {
      cart: cart.map(l => ({ ...l })),
      discount,
      quotation_mode: quotationMode,
      customer: quotationCustomer ?? undefined,
      source_quotation_id: sourceQuotationId,
      source_quotation_no: sourceQuotationNo,
      label: quotationCustomer?.name?.trim() || undefined,
    });
    setHeldCarts(listHeldCarts(branch.id, user.id));
    clearCart();
    toast.success(`Cart held (${entry.cart.length} item${entry.cart.length === 1 ? '' : 's'}) — start a new order`);
  };

  const resumeHeldCart = (hold: HeldCart) => {
    if (!branch?.id || !user?.id) return;
    if (cart.length > 0) {
      addHeldCart(branch.id, user.id, {
        cart: cart.map(l => ({ ...l })),
        discount,
        quotation_mode: quotationMode,
        customer: quotationCustomer ?? undefined,
        source_quotation_id: sourceQuotationId,
        source_quotation_no: sourceQuotationNo,
        label: quotationCustomer?.name?.trim() || undefined,
      });
      toast('Current cart was auto-held', { icon: '⏸️' });
    }
    setCart(hold.cart.map(l => ({ ...l })));
    setDiscount(Number(hold.discount) || 0);
    setQuotationMode(!!hold.quotation_mode);
    setQuotationCustomer(hold.customer ?? null);
    setSourceQuotationId(hold.source_quotation_id ?? null);
    setSourceQuotationNo(hold.source_quotation_no ?? null);
    removeHeldCart(branch.id, user.id, hold.id);
    setHeldCarts(listHeldCarts(branch.id, user.id));
    setShowHolds(false);
    setMobilePane('cart');
    toast.success('Held cart resumed');
  };

  const deleteHeldCart = (id: string) => {
    if (!branch?.id || !user?.id) return;
    removeHeldCart(branch.id, user.id, id);
    setHeldCarts(listHeldCarts(branch.id, user.id));
    toast('Held cart deleted', { icon: '🗑️' });
  };

  const subtotal = cart.reduce((s, l) => s + l.line_total, 0);
  const total    = Math.max(0, subtotal - discount);

  const openCheckout = () => {
    if (cart.length === 0) return;
    if (quotationMode) {
      void handleCheckout(
        [{ id: createPaymentLineId(), method: 'quotation', amount: 0 }],
        {
          name: quotationCustomer?.name ?? '',
          phone: quotationCustomer?.phone ?? '',
        }
      );
      return;
    }
    setShowPayment(true);
  };

  const handleCheckout = async (
    payments: Payment[],
    customer: {
      name: string;
      phone: string;
      location?: string;
      idNumber?: string;
      outstandingBalance?: number;
    }
  ) => {
    setProcessing(true);
    const isQuotation = quotationMode || payments.some(p => p.method === 'quotation');
    const saleLines = cartLinesForSale();
    const payload = {
      lines:              saleLines,
      payments,
      is_quotation:       isQuotation,
      from_quotation_id:  !isQuotation ? (sourceQuotationId ?? undefined) : undefined,
      customer_name:      customer.name  || undefined,
      customer_phone:     customer.phone || undefined,
      customer_location:  customer.location  || undefined,
      customer_id_number: customer.idNumber  || undefined,
      discount_amount:    discount,
    };

    try {
      const res = await salesApi.create(payload);
      setReceiptLines(saleLines.map(l => ({ ...l })));
      setReceiptPaymentMethods(payments.map(p => p.method));
      setReceiptCustomer({ name: customer.name || undefined, phone: customer.phone || undefined });
      const isCredit = payments.some(p => p.method === 'credit');
      setReceipt({
        ...res,
        outstanding_balance: res.outstanding_balance ?? (
          isCredit && customer.outstandingBalance != null
            ? Math.round((customer.outstandingBalance + total) * 100) / 100
            : undefined
        ),
      });
      clearCart();
      setQuotationMode(false);
      setShowPayment(false);
      pendingQuotationId.current = null;
      toast.success(isQuotation ? 'Quotation generated!' : 'Sale completed!');
    } catch (err: unknown) {
      // ── Offline fallback: queue sale locally ──────────────────────────────
      if (!isOnline && !isQuotation) {
        try {
          const subtotal  = cart.reduce((s, l) => s + l.line_total, 0);
          const total     = Math.max(0, subtotal - (discount || 0));
          const paidTotal = payments.reduce((s, p) => s + (p.amount || 0), 0);
          const change    = Math.max(0, paidTotal - total);
          const now       = Date.now();
          const tempId    = `offline-${now}`;
          const tempNo    = `OFFLINE-${new Date().toISOString().slice(2,10).replace(/-/g,'')}-${String(now).slice(-4)}`;

          await offlineDb.savePendingSale({
            id:               tempId,
            branch_id:        branch?.id ?? '',
            payload,
            temp_receipt_no:  tempNo,
            created_at:       new Date().toISOString(),
            cart:             saleLines.map(l => ({ ...l })),
            payment_methods:  payments.map(p => p.method),
            customer: { name: customer.name || undefined, phone: customer.phone || undefined },
          });
          await refreshPendingCount();

          setReceiptLines(saleLines.map(l => ({ ...l })));
          setReceiptPaymentMethods(payments.map(p => p.method));
          setReceiptCustomer({ name: customer.name || undefined, phone: customer.phone || undefined });
          const isCredit = payments.some(p => p.method === 'credit');
          const creditPortion = payments.filter(p => p.method === 'credit').reduce((s, p) => s + (Number(p.amount) || 0), 0);
          setReceipt({
            id: tempId,
            receipt_no: tempNo,
            total,
            change,
            outstanding_balance: isCredit
              ? Math.round(((customer.outstandingBalance ?? 0) + creditPortion) * 100) / 100
              : undefined,
            credit_amount: isCredit ? Math.round(creditPortion * 100) / 100 : undefined,
          });
          clearCart();
          setShowPayment(false);
          toast('Sale saved offline — will sync when connected', { icon: '📴', duration: 4000 });
        } catch {
          toast.error('Failed to save sale offline');
        }
      } else {
        toast.error((err as Error).message || 'Checkout failed');
      }
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 min-h-0 h-full pb-1">
      {sourceQuotationId && (
        <div className="w-full shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Completing quotation <span className="font-mono font-semibold">{sourceQuotationNo}</span> — review cart and checkout.
          </span>
          <button type="button" onClick={clearCart} className="text-xs text-blue-700 underline hover:text-blue-900">
            Clear
          </button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row items-stretch gap-3 lg:gap-4 min-h-0 flex-1">
      <div className="lg:hidden flex gap-2 shrink-0">
        <button type="button" onClick={() => setMobilePane('products')} className={clsx('flex-1 py-3 rounded-xl text-sm font-semibold min-h-[44px] border', mobilePane === 'products' ? 'bg-brand-copper text-white border-brand-copper' : 'bg-white text-gray-700 border-gray-200')}>Products</button>
        <button type="button" onClick={() => setMobilePane('cart')} className={clsx('flex-1 py-3 rounded-xl text-sm font-semibold min-h-[44px] border', mobilePane === 'cart' ? 'bg-brand-copper text-white border-brand-copper' : 'bg-white text-gray-700 border-gray-200')}>Cart{cartQty > 0 ? ` (${cartQty})` : ''}</button>
      </div>

      <div className={clsx('flex-1 flex flex-col min-w-0 min-h-0 card overflow-hidden', 'h-[calc(100dvh-12rem)] max-h-[calc(100dvh-12rem)] lg:h-[calc(100dvh-9.5rem)] lg:max-h-[calc(100dvh-9.5rem)]', mobilePane !== 'products' && 'hidden lg:flex')}>
        {/* Search bar */}
        <div className="px-3 py-2.5 border-b border-gray-100 bg-gray-50/80">
          <div className="flex gap-2 items-center">
            <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 z-10" />
            <input
              ref={searchRef}
              className="input pl-9 py-1.5 text-sm bg-white w-full"
              placeholder="Search products… (F2)"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X size={13} />
              </button>
            )}
            </div>
            <button
              type="button"
              onClick={() => void fetchProducts()}
              disabled={loadingProd}
              className="btn-secondary shrink-0 py-1.5 px-2.5"
              title="Refresh product list"
            >
              <RefreshCw size={15} className={loadingProd ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Offline / cache notice */}
        {(!isOnline || fromCache) && (
          <div className={clsx(
            'flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border-b',
            !isOnline
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-blue-50 text-blue-700 border-blue-100'
          )}>
            <WifiOff size={12} />
            {!isOnline
              ? 'Offline — sales will be queued and synced when connected'
              : 'Showing cached products — connect to refresh'}
          </div>
        )}

        {/* Column headers */}
        <div className="grid grid-cols-[minmax(0,1fr)_5rem_5.5rem_4.75rem_28px] gap-x-1 px-3 py-1.5 bg-gray-50 border-b border-gray-100 sticky top-0 z-10 items-center">
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">Product</span>
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide text-right">Buy</span>
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide text-right">Sell</span>
          <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide text-right pr-0.5">Stock</span>
          <span />
        </div>

        {/* Product rows */}
        {loadingProd ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-7 h-7 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            {products.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                <Search size={32} className="mb-2 opacity-30" />
                <p className="text-sm">No products found</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {products.map(p => {
                  const isCross  = p.is_current_branch === false && !!p.branch_id;
                  const inCartLines = !isCross ? cart.filter(l => l.product_id === p.id) : [];
                  const inCartQty = inCartLines.reduce((s, l) => s + l.quantity, 0);
                  const outStock = p.on_hand <= 0;
                  const lowStock = !outStock && p.on_hand <= p.min_stock_level;
                  const badgeColor = BRANCH_BADGE_COLORS[p.branch_id ?? ''] ?? 'bg-gray-100 text-gray-600';
                  const rowKey   = `${p.branch_id ?? 'own'}-${p.id}`;
                  return (
                    <div
                      key={rowKey}
                      onClick={() => {
                        if (outStock && !quotationMode) return;
                        if (isCross && isAllowedBranch && canTransferStock) { setTransferProduct(p); return; }
                        if (isCross && isAllowedBranch && !canTransferStock) {
                          toast.error('Only managers, admins, and super cashiers can transfer between branches');
                          return;
                        }
                        addToCart(p);
                      }}
                      className={clsx(
                        'grid grid-cols-[minmax(0,1fr)_5rem_5.5rem_4.75rem_28px] gap-x-1 px-3 py-2 items-center transition-colors',
                        outStock && !quotationMode
                          ? 'opacity-40 cursor-not-allowed bg-white'
                          : isCross
                            ? 'cursor-pointer hover:bg-blue-50/70'
                            : 'cursor-pointer hover:bg-amber-50/70',
                        inCartQty > 0 && (!outStock || quotationMode) && 'bg-amber-50'
                      )}
                    >
                      {/* Name + branch badge + category */}
                      <div className="min-w-0 pr-1">
                        <p className={clsx(
                          'text-sm font-medium leading-tight truncate',
                          inCartQty > 0 ? 'text-brand-copper' : 'text-gray-800'
                        )}>
                          {p.name}
                        </p>
                        {isCross && p.branch_name && (
                          <span className={clsx(
                            'inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none mt-0.5',
                            badgeColor
                          )}>
                            @ {p.branch_name}
                          </span>
                        )}
                        {!isCross && p.category && (
                          <p className="text-[11px] text-gray-400 truncate">{p.category}</p>
                        )}
                      </div>

                      {/* Buy (cost) */}
                      <div className="text-right tabular-nums leading-tight">
                        {Number(p.cost_price) > 0 ? (
                          <span className="text-[10px] sm:text-[11px] text-gray-500 font-medium block">
                            KES {Number(p.cost_price).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-[11px] text-gray-300">—</span>
                        )}
                      </div>

                      {/* Sell */}
                      <div className="text-right tabular-nums leading-tight">
                        <span className="text-[11px] sm:text-sm font-bold text-brand-copper block">
                          KES {Number(p.selling_price).toLocaleString()}
                        </span>
                      </div>

                      {/* Stock pill */}
                      <div className="text-right pr-0.5">
                        <span className={clsx(
                          'inline-block text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums',
                          outStock ? 'bg-red-100 text-red-600' :
                          lowStock ? 'bg-yellow-100 text-yellow-700' :
                                     'bg-green-100 text-green-700'
                        )}>
                          {p.on_hand} {p.unit}
                        </span>
                      </div>

                      {/* Action indicator */}
                      <div className="flex items-center justify-center">
                        {inCartQty > 0 ? (
                          <span className="w-5 h-5 rounded-full bg-brand-copper text-white text-[10px] font-bold flex items-center justify-center">
                            {inCartQty}
                          </span>
                        ) : isCross ? (
                          <span className="text-blue-400" title="Transfer from other branch">
                            ↓
                          </span>
                        ) : (
                          <Plus size={14} className={outStock ? 'text-gray-300' : 'text-gray-400'} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Footer count */}
        <div className="px-3 py-1.5 border-t border-gray-100 bg-gray-50/80">
          <p className="text-[11px] text-gray-400">
            {products.length} product{products.length !== 1 ? 's' : ''} listed
          </p>
        </div>
      </div>

      {/* ── Cart ─ */}
      <div className={clsx(
        'w-full lg:w-80 xl:w-96 shrink-0 flex flex-col card overflow-hidden',
        'max-h-[calc(100dvh-12rem)] lg:max-h-[calc(100dvh-9.5rem)]',
        mobilePane !== 'cart' && 'hidden lg:flex',
        quotationMode && 'ring-2 ring-blue-400'
      )}>
        {/* Cart header */}
        <div className={clsx('px-4 py-3 border-b border-gray-100', quotationMode ? 'bg-blue-50' : 'bg-gray-50/60')}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingCart size={16} className={quotationMode ? 'text-blue-600' : 'text-brand-copper'} />
              <span className="font-semibold text-sm text-gray-800">{quotationMode ? 'Quotation' : 'Cart'}</span>
              {cart.length > 0 && (
                <span className={clsx('text-white text-xs px-1.5 py-0.5 rounded-full leading-none', quotationMode ? 'bg-blue-600' : 'bg-brand-copper')}>
                  {cart.reduce((s, l) => s + l.quantity, 0)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (!quotationMode && cart.length === 0) {
                    toast.error('Add products to the cart first');
                    return;
                  }
                  setQuotationMode(v => !v);
                  if (!quotationMode) toast.success('Cart is now a quotation');
                }}
                className={clsx(
                  'inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors min-h-[36px]',
                  quotationMode ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-blue-700 border-blue-200 hover:bg-blue-50'
                )}
              >
                <FileText size={13} />
                Quote
              </button>
              <button
                type="button"
                onClick={holdCart}
                disabled={cart.length === 0}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white text-amber-700 hover:bg-amber-50 transition-colors min-h-[36px] disabled:opacity-40 disabled:cursor-not-allowed"
                title="Hold the current cart to serve another customer"
              >
                <Pause size={13} />
                Hold
              </button>
              {heldCarts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHolds(true)}
                  className="relative inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 transition-colors min-h-[36px]"
                  title="Resume a previously held cart"
                >
                  <Play size={13} />
                  Holds
                  <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold leading-none">
                    {heldCarts.length}
                  </span>
                </button>
              )}
              {cart.length > 0 && (
                <button type="button" onClick={clearCart} className="text-xs text-red-400 hover:text-red-600 flex items-center gap-1 px-1 min-h-[36px]">
                  <Trash2 size={12} /> Clear
                </button>
              )}
            </div>
          </div>
          {quotationMode && (
            <p className="text-[11px] text-blue-700 mt-1.5">Quotation mode — stock is not deducted until the sale is completed.</p>
          )}
        </div>

        {/* Cart lines — intrinsic height; capped so checkout stays reachable */}
        <div
          className={clsx(
            'px-3 py-2 space-y-1.5 overflow-y-auto overflow-x-hidden',
            cart.length === 0
              ? 'py-10'
              : 'max-h-[min(62vh,calc(100dvh-15rem))]'
          )}
        >
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-gray-400">
              <ShoppingCart size={32} className="mb-2 opacity-25" />
              <p className="text-sm font-medium">Cart is empty</p>
              <p className="text-xs mt-1 text-gray-400">Click a product to add it</p>
            </div>
          ) : (
            cart.map(line => (
              <div
                key={line.line_id}
                onClick={() => setEditingLineId(line.line_id)}
                className="bg-gray-50 rounded-lg p-2.5 border border-gray-100 cursor-pointer active:scale-[0.99] transition-transform"
              >
                <div className="flex justify-between items-start gap-2">
                  <p className="text-xs font-semibold text-gray-800 leading-tight flex-1 line-clamp-2">
                    {line.product_name}
                    {line.line_color?.trim() && (
                      <span className="block text-[10px] font-medium text-purple-700 mt-0.5">
                        Color: {line.line_color.trim()}
                      </span>
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); removeFromCart(line.line_id); }}
                    className="text-gray-300 hover:text-red-500 shrink-0 transition-colors"
                  >
                    <X size={12} />
                  </button>
                </div>
                <div className="flex items-center justify-between mt-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); updateQty(line.line_id, -1); }}
                      className="min-h-[36px] min-w-[36px] rounded bg-gray-200 hover:bg-red-100 hover:text-red-600 flex items-center justify-center transition-colors"
                    >
                      <Minus size={10} />
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={line.quantity}
                      onClick={e => e.stopPropagation()}
                      onFocus={e => e.stopPropagation()}
                      onChange={e => {
                        e.stopPropagation();
                        const n = parseInt(e.target.value, 10);
                        if (!Number.isNaN(n) && n >= 1) setLineQuantity(line.line_id, n);
                      }}
                      onBlur={e => {
                        e.stopPropagation();
                        const n = parseInt(e.target.value, 10);
                        if (Number.isNaN(n) || n < 1) setLineQuantity(line.line_id, 1);
                      }}
                      onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      className="w-11 min-h-[36px] px-1 text-center text-xs font-bold text-gray-800 bg-white border border-gray-200 rounded tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-copper/40 focus:border-brand-copper/60"
                      aria-label="Quantity"
                    />
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); updateQty(line.line_id, 1); }}
                      className="min-h-[36px] min-w-[36px] rounded bg-gray-200 hover:bg-green-100 hover:text-green-700 flex items-center justify-center transition-colors"
                    >
                      <Plus size={10} />
                    </button>
                  </div>
                  <div className="text-right">
                    {line.unit_cost != null && line.unit_cost > 0 && (
                      <p className="text-[10px] text-gray-400 tabular-nums">
                        Buy KES {Number(line.unit_cost).toLocaleString()}
                      </p>
                    )}
                    <p className="text-[11px] text-gray-500 tabular-nums">
                      Sell KES {Number(line.unit_price).toLocaleString()} × {line.quantity}
                    </p>
                    {(line.line_discount_amount ?? 0) > 0 && (
                      <p className="text-[10px] text-blue-600 tabular-nums">
                        Discount KES {Number(line.line_discount_amount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </p>
                    )}
                    <p className="text-sm font-bold text-brand-copper tabular-nums">
                      KES {Number(line.line_total).toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setColorLineId(line.line_id); }}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-md border border-purple-200 bg-purple-50 text-purple-800 hover:bg-purple-100"
                  >
                    <Palette size={11} />
                    Color
                  </button>
                  {(() => {
                    const product = allProducts.find(p => p.id === line.product_id);
                    if (!product) return null;
                    return (
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); addProductColorVariant(product); }}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-1 rounded-md border border-gray-200 bg-white text-gray-700 hover:bg-gray-100"
                        title="Add same product with another color"
                      >
                        <Plus size={10} />
                        Same, new color
                      </button>
                    );
                  })()}
                  <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-brand-copper font-semibold">
                    <SquarePen size={12} />
                    Edit
                  </span>
                </div>
                {line.line_note?.trim() && !line.line_color?.trim() && (
                  <p className="text-[10px] text-gray-500 mt-1 truncate">Note: {line.line_note}</p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Totals */}
        {cart.length > 0 && (
          <div className="border-t border-gray-100 px-4 py-3 space-y-2 bg-gray-50/60">
            <div className="flex justify-between text-sm text-gray-500">
              <span>Subtotal</span>
              <span className="font-medium text-gray-700">
                KES {subtotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-500 shrink-0">Discount</span>
              <div className="relative flex-1">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  value={discount || ''}
                  onChange={e => setDiscount(Math.min(subtotal, Math.max(0, Number(e.target.value))))}
                  placeholder="0"
                  className="input py-1 text-sm text-right pl-10"
                />
              </div>
            </div>
            <div className="flex justify-between text-base font-bold text-gray-900 pt-1 border-t border-gray-200">
              <span>TOTAL</span>
              <span className="text-brand-copper">
                KES {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        )}

        {/* Checkout */}
        <div className="p-3 border-t border-gray-100">
          <button
            type="button"
            onClick={openCheckout}
            disabled={cart.length === 0 || processing}
            className={clsx(
              'w-full justify-center py-3 text-base',
              quotationMode ? 'btn-primary bg-blue-700 hover:bg-blue-800 border-blue-700' : 'btn-primary'
            )}
          >
            {quotationMode ? <FileText size={18} /> : null}
            {quotationMode ? 'Generate Quotation' : 'Checkout'}
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* Cross-branch transfer modal */}
      {transferProduct && (
        <CrossBranchTransferModal
          product={transferProduct}
          onClose={() => setTransferProduct(null)}
          onTransferred={cartLine => {
            setTransferProduct(null);
            // Add (or merge) the transferred item into the cart
            setCart(prev => {
              const mergedLineId = cartLine.line_id || createCartLineId();
              const incoming = { ...cartLine, line_id: mergedLineId };
              const idx = prev.findIndex(l => l.product_id === incoming.product_id && !hasCartLineColor(l));
              if (idx >= 0) {
                const updated = [...prev];
                const l = updated[idx];
                const newQty = l.quantity + incoming.quantity;
                updated[idx] = {
                  ...l,
                  quantity:   newQty,
                  line_total: Math.max(0, newQty * l.unit_price - (l.line_discount_amount ?? 0)),
                };
                return updated;
              }
              return [...prev, incoming];
            });
            // On mobile: switch to cart pane so cashier sees the update
            setMobilePane('cart');
            // Refresh product list to update stock counts
            void fetchProducts();
          }}
        />
      )}

      {/* Modals */}

      {showPayment && (
        <PaymentModal
          total={total}
          onConfirm={handleCheckout}
          onClose={() => setShowPayment(false)}
          loading={processing}
          initialCustomer={quotationCustomer ?? undefined}
          initialMethod={quotationMode ? 'quotation' : 'cash'}
        />
      )}

      {receipt && (
        <Receipt
          receipt={receipt}
          documentType={receipt.document_type ?? 'sale'}
          cart={receiptLines}
          paymentMethods={receiptPaymentMethods}
          customer={receiptCustomer ?? undefined}
          onClose={() => {
            setReceipt(null);
            setReceiptLines([]);
            setReceiptPaymentMethods([]);
            setReceiptCustomer(null);
          }}
        />
      )}

      {colorLineId && (
        <ColorLineModal
          line={cart.find(l => l.line_id === colorLineId) ?? null}
          product={allProducts.find(p => p.id === cart.find(l => l.line_id === colorLineId)?.product_id) ?? null}
          onClose={() => setColorLineId(null)}
          onSave={(color) => {
            setLineColor(colorLineId, color);
            setColorLineId(null);
            toast.success(color ? `Color set: ${color}` : 'Color cleared');
          }}
          onAddAnotherColor={(product) => {
            setColorLineId(null);
            addProductColorVariant(product);
          }}
        />
      )}

      {showHolds && (
        <HeldCartsModal
          holds={heldCarts}
          onClose={() => setShowHolds(false)}
          onResume={resumeHeldCart}
          onDelete={deleteHeldCart}
        />
      )}

      {editingLineId && (
        <CartLineEditModal
          line={cart.find(l => l.line_id === editingLineId) ?? null}
          onClose={() => setEditingLineId(null)}
          onSave={(payload) => {
            setCart(prev => prev.map(l => {
              if (l.line_id !== editingLineId) return l;
              const unitPrice = clampUnitPrice(payload.unitPrice, l.unit_cost);
              const discountAmount = clampDiscountAmount(payload.discountAmount, l.quantity, unitPrice);
              const gross = l.quantity * unitPrice;
              const discountPct = gross > 0 ? (discountAmount / gross) * 100 : 0;
              const name = payload.productName.trim();
              return {
                ...l,
                product_name: name || l.product_name,
                unit_price: unitPrice,
                line_discount_amount: discountAmount,
                discount_pct: discountPct,
                line_note: payload.note,
                line_total: calcLineTotal(l.quantity, unitPrice, discountAmount),
              };
            }));
            setEditingLineId(null);
          }}
        />
      )}
      </div>
    </div>
  );
}

function HeldCartsModal({
  holds,
  onClose,
  onResume,
  onDelete,
}: {
  holds: HeldCart[];
  onClose: () => void;
  onResume: (h: HeldCart) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
      <div className="card w-full max-w-md shadow-2xl my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm flex items-center gap-2">
            <Pause size={16} className="text-amber-600" />
            Held carts ({holds.length})
          </h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X size={16} />
          </button>
        </div>
        <div className="p-3 max-h-[min(70vh,calc(100dvh-6rem))] overflow-y-auto space-y-2">
          {holds.length === 0 ? (
            <div className="py-10 text-center text-gray-400">
              <Clock size={28} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">No held carts</p>
              <p className="text-[11px] mt-1">Click <strong>Hold</strong> on the cart to park a sale for later.</p>
            </div>
          ) : holds.map(h => {
            const qty = heldCartQuantity(h);
            const total = heldCartTotal(h);
            const when = new Date(h.created_at);
            const timeLabel = isNaN(when.getTime())
              ? ''
              : when.toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
            return (
              <div key={h.id} className="rounded-lg border border-gray-200 bg-white p-3 hover:border-amber-300 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-gray-800 truncate">
                        {h.label || `${qty} item${qty === 1 ? '' : 's'}`}
                      </p>
                      {h.quotation_mode && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                          <FileText size={9} />
                          Quote
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-0.5 flex items-center gap-1.5">
                      <Clock size={10} />
                      {timeLabel}
                      <span>·</span>
                      <span>{qty} {qty === 1 ? 'item' : 'items'}</span>
                      {h.customer?.phone && (<><span>·</span><span>{h.customer.phone}</span></>)}
                    </p>
                    <p className="text-xs text-gray-600 mt-1 line-clamp-2">
                      {h.cart.map(l => `${l.quantity}× ${l.product_name}`).join(', ')}
                    </p>
                  </div>
                  <p className="text-sm font-bold text-brand-copper tabular-nums shrink-0">
                    KES {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="flex gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={() => onResume(h)}
                    className="btn-primary text-xs flex-1 justify-center py-1.5"
                  >
                    <Play size={12} />
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(h.id)}
                    className="btn-ghost text-xs px-3 py-1.5 text-red-500 hover:text-red-700 hover:bg-red-50"
                    title="Delete this held cart"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="px-4 py-3 border-t border-gray-100 bg-gray-50/60">
          <p className="text-[11px] text-gray-500">
            Held carts are saved on this device for your account only.
          </p>
        </div>
      </div>
    </div>
  );
}

function CartLineEditModal({
  line,
  onClose,
  onSave,
}: {
  line: CartLine | null;
  onClose: () => void;
  onSave: (payload: {
    productName: string;
    unitPrice: number;
    discountAmount: number;
    note: string;
  }) => void;
}) {
  const [productName, setProductName] = useState('');
  const [unitPrice, setUnitPrice] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [note, setNote] = useState('');
  const [priceTouched, setPriceTouched] = useState(false);

  useEffect(() => {
    if (!line) return;
    setProductName(line.product_name);
    setUnitPrice(line.unit_price);
    setDiscountAmount(line.line_discount_amount ?? 0);
    setNote(line.line_note ?? '');
    setPriceTouched(false);
  }, [line?.line_id, line?.product_name, line?.unit_price, line?.line_discount_amount, line?.line_note]);

  if (!line) return null;

  const minPrice = line.unit_cost != null && line.unit_cost > 0 ? line.unit_cost : 0;
  const safePrice = clampUnitPrice(unitPrice, line.unit_cost);
  const priceBelowMargin = minPrice > 0 && unitPrice < minPrice - 0.0001;
  const gross = line.quantity * safePrice;
  const safeDiscount = clampDiscountAmount(discountAmount, line.quantity, safePrice);
  const net = Math.max(0, gross - safeDiscount);

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
      <div className="card w-full max-w-sm shadow-2xl my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Edit Cart Item</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X size={16} />
          </button>
        </div>
        <div className="p-4 space-y-3 max-h-[min(70vh,calc(100dvh-6rem))] overflow-y-auto">
          <p className="text-xs text-gray-500">
            Qty {line.quantity} {line.unit} · changes apply to this sale only
          </p>

          <div>
            <label className="label">Product name (receipt)</label>
            <input
              type="text"
              value={productName}
              onChange={e => setProductName(e.target.value)}
              className="input"
              placeholder="Name on receipt"
            />
          </div>

          <div>
            <label className="label">Selling price (KES)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
              <input
                type="number"
                min={minPrice || 0}
                step="0.01"
                value={unitPrice}
                onChange={e => { setUnitPrice(Number(e.target.value)); setPriceTouched(true); }}
                className={clsx('input pl-10', priceBelowMargin && priceTouched && 'border-red-400 focus:ring-red-300')}
              />
            </div>
            {minPrice > 0 && (
              <p className={clsx('text-[11px] mt-1', priceBelowMargin && priceTouched ? 'text-red-600' : 'text-gray-500')}>
                Minimum KES {minPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })} (cost / margin)
              </p>
            )}
          </div>

          <div>
            <label className="label">Discount Amount (KES)</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
              <input
                type="number"
                min={0}
                max={gross}
                step="0.01"
                value={discountAmount}
                onChange={e => setDiscountAmount(Number(e.target.value))}
                className="input pl-10"
              />
            </div>
          </div>

          <div>
            <label className="label">Comment / Note</label>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="e.g. cut-to-size, special deal"
              className="input"
            />
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
            <div className="flex justify-between"><span>Gross</span><span>KES {gross.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between text-blue-700"><span>Discount</span><span>KES {safeDiscount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
            <div className="flex justify-between font-semibold text-gray-900 border-t border-gray-200 pt-1"><span>Line Total</span><span>KES {net.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
          </div>

          <div className="flex gap-2 pt-1">
            <button onClick={onClose} className="btn-secondary flex-1 justify-center">Cancel</button>
            <button
              onClick={() => onSave({
                productName,
                unitPrice: safePrice,
                discountAmount: safeDiscount,
                note,
              })}
              disabled={priceBelowMargin && priceTouched}
              className="btn-primary flex-1 justify-center disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorLineModal({
  line,
  product,
  onClose,
  onSave,
  onAddAnotherColor,
}: {
  line: CartLine | null;
  product: Product | null;
  onClose: () => void;
  onSave: (color: string) => void;
  onAddAnotherColor: (product: Product) => void;
}) {
  const [color, setColor] = useState('');

  useEffect(() => {
    setColor(line?.line_color?.trim() ?? '');
  }, [line?.line_id, line?.line_color]);

  if (!line) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-sm shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm flex items-center gap-2">
            <Palette size={16} className="text-purple-700" />
            Product color
          </h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X size={16} />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <p className="text-xs text-gray-600">
            <strong>{line.product_name}</strong> · Qty {line.quantity} {line.unit}
          </p>
          <div>
            <label className="label">Color (e.g. Red, Blue, White)</label>
            <input
              type="text"
              className="input text-sm"
              value={color}
              onChange={e => setColor(e.target.value)}
              placeholder="Type color for this line"
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSave(color);
                }
              }}
            />
          </div>
          <p className="text-[11px] text-gray-500">
            Use <strong>Same, new color</strong> on the cart line to sell this product again with a different color.
          </p>
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" onClick={() => onSave(color)} className="btn-primary justify-center text-sm">
              Save color
            </button>
            {product && (
              <button
                type="button"
                onClick={() => onAddAnotherColor(product)}
                className="btn-secondary justify-center text-sm"
              >
                <Plus size={14} />
                Add same product (another color)
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-ghost justify-center text-sm text-gray-500">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

