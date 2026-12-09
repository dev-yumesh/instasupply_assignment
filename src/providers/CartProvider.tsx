import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Product } from "../lib/types";
import { deliveryFeeFor, MAX_QTY } from "../lib/pricing";

type Line = { product: Product; qty: number };

type CartState = {
  lines: Line[];
  count: number;
  subtotalCents: number;
  /** Display only; the server charges what it computes. */
  deliveryFeeCents: number;
  /** Each order comes from one supplier, so the driver has a single pickup. */
  supplier: Product["supplier"];
  /** True when adding this product would mix suppliers in one order. */
  conflictsWith: (product: Product) => boolean;
  qtyOf: (productId: string) => number;
  add: (product: Product) => void;
  remove: (productId: string) => void;
  /** Empties the cart and starts it again with this product. */
  replaceWith: (product: Product) => void;
  clear: () => void;
};

const CartContext = createContext<CartState | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [map, setMap] = useState<Record<string, Line>>({});

  const add = useCallback((product: Product) => {
    setMap((m) => {
      const qty = Math.min((m[product.id]?.qty ?? 0) + 1, MAX_QTY);
      return { ...m, [product.id]: { product, qty } };
    });
  }, []);

  const remove = useCallback((productId: string) => {
    setMap((m) => {
      const line = m[productId];
      if (!line) return m;
      if (line.qty <= 1) {
        const { [productId]: _, ...rest } = m;
        return rest;
      }
      return { ...m, [productId]: { ...line, qty: line.qty - 1 } };
    });
  }, []);

  const replaceWith = useCallback((product: Product) => setMap({ [product.id]: { product, qty: 1 } }), []);
  const clear = useCallback(() => setMap({}), []);

  const value = useMemo<CartState>(() => {
    const lines = Object.values(map);
    const subtotalCents = lines.reduce((n, l) => n + l.qty * l.product.price_cents, 0);
    const supplier = lines[0]?.product.supplier ?? null;
    const supplierId = lines[0]?.product.supplier_id ?? null;
    return {
      lines,
      count: lines.reduce((n, l) => n + l.qty, 0),
      subtotalCents,
      deliveryFeeCents: deliveryFeeFor(subtotalCents),
      supplier,
      conflictsWith: (p) => lines.length > 0 && p.supplier_id !== supplierId,
      qtyOf: (id) => map[id]?.qty ?? 0,
      add,
      remove,
      replaceWith,
      clear,
    };
  }, [map, add, remove, replaceWith, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
