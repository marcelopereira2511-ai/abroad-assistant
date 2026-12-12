import { useEffect, useRef, useState } from "react";
import {
  User, Globe, CreditCard, Shield, Trash2, LogOut, ChevronRight,
  Check, X, Pencil, Mail, MapPin, Calendar, Info, Cookie, Camera, BarChart3, Moon, Sun
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAllFeatureUsage } from "@/hooks/useFeatureUsage";
import { Switch } from "@/components/ui/switch";
import { updateConsent } from "@/lib/analytics";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const COUNTRIES = [
  "Australia","Austria","Belgium","Brazil","Canada","Cyprus","Czech Republic",
  "Denmark","Finland","France","Germany","Greece","Hungary","Ireland","Italy",
  "Japan","Mexico","Netherlands","New Zealand","Norway","Poland","Portugal",
  "Singapore","South Korea","Spain","Sweden","Switzerland","Thailand","UAE",
  "United Kingdom","United States",
];

const CURRENCIES = [
  { code: "EUR", label: "Euro (€)" },
  { code: "USD", label: "US Dollar ($)" },
  { code: "GBP", label: "British Pound (£)" },
  { code: "CHF", label: "Swiss Franc (CHF)" },
  { code: "NOK", label: "Norwegian Krone (kr)" },
  { code: "SEK", label: "Swedish Krona (kr)" },
  { code: "DKK", label: "Danish Krone (kr)" },
  { code: "AUD", label: "Australian Dollar (A$)" },
  { code: "CAD", label: "Canadian Dollar (C$)" },
  { code: "SGD", label: "Singapore Dollar (S$)" },
  { code: "THB", label: "Thai Baht (฿)" },
  { code: "JPY", label: "Japanese Yen (¥)" },
  { code: "KRW", label: "South Korean Won (₩)" },
  { code: "BRL", label: "Brazilian Real (R$)" },
  { code: "MXN", label: "Mexican Peso (MX$)" },
  { code: "NZD", label: "New Zealand Dollar (NZ$)" },
  { code: "AED", label: "UAE Dirham (AED)" },
  { code: "CZK", label: "Czech Koruna (Kč)" },
  { code: "PLN", label: "Polish Złoty (zł)" },
  { code: "HUF", label: "Hungarian Forint (Ft)" },
];

interface Profile {
  full_name: string | null;
  email: string | null;
  current_country: string | null;
  destination_country: string | null;
  preferred_currency: string;
  subscription_plan: string;
  created_at: string;
  avatar_url: string | null;
}

type EditField = "full_name" | "current_country" | "destination_country" | "preferred_currency";

const ProfilePage = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { usage, limits } = useAllFeatureUsage();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [editField, setEditField] = useState<EditField | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showSignOutDialog, setShowSignOutDialog] = useState(false);
  const [showCookieSettings, setShowCookieSettings] = useState(false);
  const [analyticsCookies, setAnalyticsCookies] = useState(() => {
    return localStorage.getItem("analytics_cookies") === "true";
  });
  const [deleting, setDeleting] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single()
      .then(({ data }) => {
        if (data) setProfile(data as Profile);
      });
  }, [user]);

  const openEdit = (field: EditField) => {
    if (!profile) return;
    setEditField(field);
    setEditValue((profile[field] as string) || "");
  };

  const saveEdit = async () => {
    if (!user || !editField) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({ [editField]: editValue || null })
      .eq("id", user.id);
    setSaving(false);
    if (error) {
      toast.error("Failed to save changes");
      return;
    }
    setProfile((prev) => prev ? { ...prev, [editField]: editValue || null } : prev);
    setEditField(null);
    toast.success("Profile updated");
  };

  const handleSignOut = async () => {
    setShowSignOutDialog(false);
    await signOut();
    navigate("/login");
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5MB");
      return;
    }
    setUploadingAvatar(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${user.id}/avatar.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
      const avatarUrl = `${publicUrl}?t=${Date.now()}`;
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: avatarUrl } as any)
        .eq("id", user.id);
      if (updateError) throw updateError;
      setProfile((prev) => prev ? { ...prev, avatar_url: avatarUrl } : prev);
      toast.success("Profile photo updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to upload photo");
    } finally {
      setUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const fieldConfig: Record<EditField, { label: string; type: "text" | "select"; options?: { value: string; label: string }[] }> = {
    full_name: { label: "Full Name", type: "text" },
    current_country: {
      label: "Current Country",
      type: "select",
      options: COUNTRIES.map((c) => ({ value: c, label: c })),
    },
    destination_country: {
      label: "Destination Country",
      type: "select",
      options: COUNTRIES.map((c) => ({ value: c, label: c })),
    },
    preferred_currency: {
      label: "Preferred Currency",
      type: "select",
      options: CURRENCIES.map((c) => ({ value: c.code, label: c.label })),
    },
  };

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "";

  if (!profile) {
    return (
      <div className="page-content flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const initials = (profile.full_name || "U")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="page-content space-y-6 pb-8 max-w-lg md:max-w-xl mx-auto">
      {/* Profile header */}
      <div className="text-center section-fade-in">
        <div className="relative w-20 h-20 mx-auto mb-3">
          <div className="w-20 h-20 rounded-full flex items-center justify-center ring-2 ring-[#2B7FE8]/20 ring-offset-2 ring-offset-background overflow-hidden gradient-bg">
            {profile.avatar_url ? (
              <img src={profile.avatar_url} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              <span className="text-2xl font-bold text-white">{initials}</span>
            )}
          </div>
          <button
            onClick={() => avatarInputRef.current?.click()}
            disabled={uploadingAvatar}
            className="absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full gradient-bg text-white flex items-center justify-center shadow-md hover:brightness-110 transition-all active:scale-95 disabled:opacity-50"
          >
            {uploadingAvatar ? (
              <div className="w-3.5 h-3.5 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarUpload}
          />
        </div>
        <h2 className="text-lg font-semibold">{profile.full_name || "User"}</h2>
        <div className="flex items-center justify-center gap-1.5 mt-1 text-sm text-muted-foreground">
          <Mail className="w-3.5 h-3.5" />
          <span>{profile.email}</span>
        </div>
        <div className="flex items-center justify-center gap-3 mt-2">
          {memberSince && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              Member since {memberSince}
            </span>
          )}
        </div>
      </div>

      {/* Usage summary */}
      <div className="card-surface p-4 section-fade-in-delay-1">
        <div className="flex items-center gap-2 mb-3">
          <BarChart3 className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold">Usage</h3>
        </div>
        <div className="flex items-center justify-center gap-4 text-sm text-muted-foreground">
          <span>Chat: <strong className="text-foreground">{usage.chat}/{limits.chat}</strong></span>
          <span className="text-border">·</span>
          <span>Tax: <strong className="text-foreground">{usage.tax}/{limits.tax}</strong></span>
          <span className="text-border">·</span>
          <span>Itineraries: <strong className="text-foreground">{usage.itinerary}/{limits.itinerary}</strong></span>
        </div>
      </div>

      {/* Personal Info */}
      <div className="space-y-1.5 section-fade-in-delay-2">
        <h3 className="text-xs font-medium text-[#2B7FE8] uppercase tracking-wider px-1 mb-2">
          Personal Information
        </h3>
        <SettingsRow
          icon={User}
          label="Full name"
          value={profile.full_name || "—"}
          onEdit={() => openEdit("full_name")}
        />
        <SettingsRow
          icon={Mail}
          label="Email"
          value={profile.email || "—"}
          locked
          tooltip="Email cannot be changed here"
        />
      </div>

      {/* Location & Preferences */}
      <div className="space-y-1.5 section-fade-in-delay-2">
        <h3 className="text-xs font-medium text-[#2B7FE8] uppercase tracking-wider px-1 mb-2">
          Location & Preferences
        </h3>
        <SettingsRow
          icon={MapPin}
          label="Current country"
          value={profile.current_country || "Not set"}
          onEdit={() => openEdit("current_country")}
          placeholder={!profile.current_country}
        />
        <SettingsRow
          icon={Globe}
          label="Destination country"
          value={profile.destination_country || "Not set"}
          onEdit={() => openEdit("destination_country")}
          placeholder={!profile.destination_country}
        />
        <SettingsRow
          icon={CreditCard}
          label="Preferred currency"
          value={CURRENCIES.find((c) => c.code === profile.preferred_currency)?.label || profile.preferred_currency}
          onEdit={() => openEdit("preferred_currency")}
        />
        <div className="card-surface p-3 flex items-center gap-3 w-full">
          {isDark ? <Moon className="w-4 h-4 text-muted-foreground shrink-0" /> : <Sun className="w-4 h-4 text-muted-foreground shrink-0" />}
          <span className="text-sm font-medium flex-1">Dark mode</span>
          <Switch
            checked={isDark}
            onCheckedChange={(checked) => {
              setIsDark(checked);
              document.documentElement.classList.toggle("dark", checked);
              localStorage.setItem("theme", checked ? "dark" : "light");
            }}
          />
        </div>
      </div>

      {/* Legal */}
      <div className="space-y-1.5 section-fade-in-delay-3">
        <h3 className="text-xs font-medium text-[#2B7FE8] uppercase tracking-wider px-1 mb-2">
          Legal & Privacy
        </h3>
        <SettingsRow icon={Shield} label="Privacy Policy" onEdit={() => navigate("/privacy")} />
        <SettingsRow icon={Cookie} label="Cookie Settings" onEdit={() => setShowCookieSettings(true)} />
      </div>

      {/* Actions */}
      <div className="space-y-2 section-fade-in-delay-3">
        <button
          onClick={() => setShowSignOutDialog(true)}
          className="card-surface p-3 flex items-center gap-3 w-full text-left hover:bg-accent transition-colors active:scale-[0.98]"
        >
          <LogOut className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">Sign out</span>
        </button>
        <button
          onClick={() => setShowDeleteDialog(true)}
          className="card-surface p-3 flex items-center gap-3 w-full text-left border-destructive/20 hover:bg-destructive/5 transition-colors active:scale-[0.98]"
        >
          <Trash2 className="w-4 h-4 text-destructive" />
          <span className="text-sm font-medium text-destructive">Delete my account and data</span>
        </button>
      </div>

      {/* Edit dialog */}
      <Dialog open={!!editField} onOpenChange={(open) => !open && setEditField(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editField ? fieldConfig[editField].label : ""}</DialogTitle>
            <DialogDescription>
              Update your {editField ? fieldConfig[editField].label.toLowerCase() : ""} below.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {editField && fieldConfig[editField].type === "text" ? (
              <input
                className="input-field"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                placeholder={fieldConfig[editField].label}
                autoFocus
              />
            ) : editField && fieldConfig[editField].type === "select" ? (
              <select
                className="input-field"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
              >
                <option value="">Select...</option>
                {fieldConfig[editField].options!.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <DialogFooter className="gap-2">
            <button className="btn-secondary" onClick={() => setEditField(null)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveEdit} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cookie Settings dialog */}
      <Dialog open={showCookieSettings} onOpenChange={setShowCookieSettings}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cookie Settings</DialogTitle>
            <DialogDescription>
              Manage your cookie preferences. Essential cookies are required for the app to function.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Essential cookies</p>
                <p className="text-xs text-muted-foreground">Required for authentication and core functionality.</p>
              </div>
              <Switch checked disabled />
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Analytics cookies</p>
                <p className="text-xs text-muted-foreground">Help us understand how you use the app to improve it.</p>
              </div>
              <Switch
                checked={analyticsCookies}
                onCheckedChange={(checked) => {
                  setAnalyticsCookies(checked);
                  localStorage.setItem("analytics_cookies", String(checked));
                  localStorage.setItem("analytics_consent", String(checked));
                  updateConsent();
                  toast.success(checked ? "Analytics cookies enabled" : "Analytics cookies disabled");
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <button className="btn-primary" onClick={() => setShowCookieSettings(false)}>
              Done
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sign out confirmation */}
      <AlertDialog open={showSignOutDialog} onOpenChange={setShowSignOutDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out?</AlertDialogTitle>
            <AlertDialogDescription>
              You'll need to sign in again to access your account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSignOut}>Sign out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete account confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete your account and all your data. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  const { data: { session } } = await supabase.auth.getSession();
                  if (!session) throw new Error("Not authenticated");
                  const res = await supabase.functions.invoke("delete-account", {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                  });
                  if (res.error) throw res.error;
                  toast.success("Account deleted successfully");
                  await signOut();
                  navigate("/login");
                } catch (err: any) {
                  toast.error(err.message || "Failed to delete account");
                  setDeleting(false);
                  setShowDeleteDialog(false);
                }
              }}
            >
              {deleting ? "Deleting…" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

const SettingsRow = ({
  icon: Icon,
  label,
  value,
  onEdit,
  locked,
  tooltip,
  placeholder,
}: {
  icon: React.ElementType;
  label: string;
  value?: string;
  onEdit?: () => void;
  locked?: boolean;
  tooltip?: string;
  placeholder?: boolean;
}) => (
  <button
    onClick={onEdit}
    disabled={locked}
    className="card-surface p-3 flex items-center gap-3 w-full text-left hover:bg-accent transition-colors active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed group"
  >
    <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
    <span className="text-sm font-medium flex-1">{label}</span>
    {value && (
      <span className={`text-sm truncate max-w-[45%] text-right ${placeholder ? "text-muted-foreground/50 italic" : "text-muted-foreground"}`}>
        {value}
      </span>
    )}
    {locked ? (
      tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Info className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" />
          </TooltipTrigger>
          <TooltipContent side="left">{tooltip}</TooltipContent>
        </Tooltip>
      ) : null
    ) : onEdit ? (
      <Pencil className="w-3.5 h-3.5 text-muted-foreground/50 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
    ) : (
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    )}
  </button>
);

export default ProfilePage;
