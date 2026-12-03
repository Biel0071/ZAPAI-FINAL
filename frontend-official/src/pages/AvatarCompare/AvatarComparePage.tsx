import React from "react";
import { useLocation } from "react-router-dom";
import AvatarStudioPage from "@/pages/AvatarStudio/AvatarStudioPage";
import AvatarEngineCompareView from "./AvatarEngineCompareView";

export default function AvatarComparePage() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const mode = (params.get("mode") || params.get("view") || "").toLowerCase();

  if (mode === "compare" || mode === "technical") {
    return <AvatarEngineCompareView />;
  }

  return <AvatarStudioPage />;
}
