import { useState, useEffect } from "react";
import { updateConsent } from "@/lib/analytics";

const CookieConsentBanner = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const consent = localStorage.getItem("analytics_consent");
    if (consent === null) setVisible(true);
  }, []);

  const handleChoice = (accepted: boolean) => {
    localStorage.setItem("analytics_consent", accepted ? "true" : "false");
    updateConsent();
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-[60] p-4 animate-in slide-in-from-bottom-4 fade-in duration-500">
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-4 shadow-lg flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <p className="text-sm text-card-foreground flex-1" style={{ textWrap: "pretty" }}>
          We use cookies to improve your experience. Analytics cookies help us understand how the app is used.
        </p>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={() => handleChoice(false)}
            className="btn-outline text-xs px-3 py-2"
          >
            Essential only
          </button>
          <button
            onClick={() => handleChoice(true)}
            className="btn-primary text-xs px-3 py-2"
          >
            Accept all
          </button>
        </div>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
