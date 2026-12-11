import { useEffect, useState } from "react";
import { apiService } from "@/core/services/apiService";

export function useSyncedProviderModels(providerId: string, enabled: boolean) {
  const [models, setModels] = useState<string[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setModels([]);
    setError("");
    setIsSyncing(false);
    if (!enabled) return () => { active = false; };

    setIsSyncing(true);
    Promise.resolve()
      .then(() => apiService.getAIProviderModels(providerId))
      .then((result) => {
        const available = Array.isArray(result.models) ? result.models.filter(Boolean) : [];
        if (!result.success || !available.length) throw new Error(result.error || "O provedor não retornou modelos.");
        if (active) setModels(available);
      })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : "Não foi possível sincronizar os modelos.");
      })
      .finally(() => {
        if (active) setIsSyncing(false);
      });

    return () => { active = false; };
  }, [providerId, enabled]);

  return { models, isSyncing, error };
}
