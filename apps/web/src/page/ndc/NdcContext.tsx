import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/hooks/useAuth";
import LoadingSpinner from "@/components/ui/LoadingSpinner";
import type { NdcCentre } from "@shared";

interface NdcContextValue {
  /** Every centre this account operates (can be one or many). */
  centres: NdcCentre[];
  /** The centre currently selected in the switcher. */
  selectedCentre: NdcCentre | null;
  setSelectedCentre: (id: string) => void;
  isHeadquarters: boolean;
  /** For a headquarters, the centres registered under it. */
  subCentres: NdcCentre[];
  loading: boolean;
}

const NdcContext = createContext<NdcContextValue | null>(null);

export function useNdc() {
  const ctx = useContext(NdcContext);
  if (!ctx) throw new Error("useNdc must be used inside <NdcLayout>");
  return ctx;
}

const STORAGE_KEY = "ndc:selected-centre";

/**
 * Loads every centre the signed-in account operates and tracks which one is
 * active. One login, many centres — the switcher flips the whole portal.
 */
export function NdcProvider({ children }: { children: ReactNode }) {
  const { profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const userId = profile?.id;

  const [centres, setCentres] = useState<NdcCentre[]>([]);
  const [subCentres, setSubCentres] = useState<NdcCentre[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from("ndc_centres")
        .select("*")
        .eq("operator_id", userId)
        .order("created_at", { ascending: true });
      if (cancelled) return;
      const rows = (data as NdcCentre[] | null) || [];
      setCentres(rows);
      const stored = localStorage.getItem(STORAGE_KEY);
      setSelectedId(rows.find((c) => c.id === stored)?.id ?? rows[0]?.id ?? null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, authLoading]);

  const selectedCentre = useMemo(
    () => centres.find((c) => c.id === selectedId) ?? null,
    [centres, selectedId],
  );
  const isHeadquarters = selectedCentre?.is_headquarters === true;

  useEffect(() => {
    if (!isHeadquarters || !selectedCentre) {
      setSubCentres([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("ndc_centres")
        .select("*")
        .eq("headquarters_id", selectedCentre.id)
        .order("created_at", { ascending: true });
      if (cancelled) return;
      setSubCentres((data as NdcCentre[] | null) || []);
    })();
    return () => {
      cancelled = true;
    };
  }, [isHeadquarters, selectedCentre]);

  // Not an NDC operator → back to the member dashboard.
  useEffect(() => {
    if (!loading && !authLoading && userId && centres.length === 0) {
      navigate("/dashboard", { replace: true });
    }
  }, [loading, authLoading, userId, centres.length, navigate]);

  const setSelectedCentre = (id: string) => {
    setSelectedId(id);
    localStorage.setItem(STORAGE_KEY, id);
  };

  if (authLoading || loading) {
    return <LoadingSpinner message="Loading your NDC centres..." fullScreen />;
  }

  return (
    <NdcContext.Provider
      value={{ centres, selectedCentre, setSelectedCentre, isHeadquarters, subCentres, loading }}
    >
      {children}
    </NdcContext.Provider>
  );
}
