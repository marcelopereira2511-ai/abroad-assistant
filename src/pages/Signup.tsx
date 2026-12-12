import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mail, Lock, User, Eye, EyeOff, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import logo from "@/assets/logo.png";
import { trackEvent } from "@/lib/analytics";

// SECURITY: Client-side validation constants
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 255;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Check if a password has been compromised using the HaveIBeenPwned API
 * with k-anonymity (only sends the first 5 chars of the SHA-1 hash).
 */
async function isPasswordCompromised(password: string): Promise<boolean> {
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest("SHA-1", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

    const prefix = hashHex.slice(0, 5);
    const suffix = hashHex.slice(5);

    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`);
    if (!response.ok) return false; // fail open – don't block signup if API is down

    const text = await response.text();
    return text.split("\n").some((line) => {
      const [hash, count] = line.split(":");
      return hash.trim() === suffix && parseInt(count, 10) > 0;
    });
  } catch {
    return false; // fail open
  }
}

const Signup = () => {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const validateInputs = (): boolean => {
    const trimmedName = fullName.trim();
    if (!trimmedName || trimmedName.length < 1 || trimmedName.length > MAX_NAME_LENGTH) {
      toast.error("Full name is required (max 100 characters).");
      return false;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > MAX_EMAIL_LENGTH) {
      toast.error("Please enter a valid email address.");
      return false;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return false;
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      toast.error("Password is too long.");
      return false;
    }
    return true;
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateInputs()) return;
    setIsLoading(true);

    // Check for compromised password via HaveIBeenPwned (k-anonymity)
    const compromised = await isPasswordCompromised(password);
    if (compromised) {
      setIsLoading(false);
      toast.error(
        "This password has appeared in a data breach. Please choose a different, stronger password.",
        { icon: <ShieldAlert className="w-5 h-5 text-destructive" />, duration: 6000 }
      );
      return;
    }

    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: window.location.origin,
      },
    });
    setIsLoading(false);
    if (error) {
      toast.error(error.message);
    } else {
      trackEvent("user_signed_up");
      toast.success("Check your email to confirm your account!");
      navigate("/login");
    }
  };

  const handleGoogleSignup = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin + "/chat",
      },
    });
    if (error) {
      toast.error(error.message);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[hsl(222,47%,11%)] flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm md:max-w-md section-fade-in">
        <div className="text-center mb-8">
          <img src={logo} alt="Abroad Assistant" className="w-[72px] h-[72px] rounded-2xl mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-[#1A1A2E] dark:text-white">Create account</h1>
          <p className="text-sm text-[#6B7280] mt-1">Start your journey with Abroad Assistant</p>
        </div>

        <button onClick={handleGoogleSignup} className="btn-outline w-full mb-4 gap-2">
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          Continue with Google
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 h-px bg-border" />
          <span className="text-xs text-[#6B7280]">or</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        <form onSubmit={handleSignup} className="space-y-3">
          <div className="relative">
            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B7280]" />
            <input
              type="text"
              placeholder="Full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value.slice(0, MAX_NAME_LENGTH))}
              className="input-field pl-10"
              required
              autoComplete="name"
              maxLength={MAX_NAME_LENGTH}
            />
          </div>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B7280]" />
            <input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value.slice(0, MAX_EMAIL_LENGTH))}
              className="input-field pl-10"
              required
              autoComplete="email"
              maxLength={MAX_EMAIL_LENGTH}
            />
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6B7280]" />
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password (min 8 characters)"
              value={password}
              onChange={(e) => setPassword(e.target.value.slice(0, MAX_PASSWORD_LENGTH))}
              className="input-field pl-10 pr-10"
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              required
              autoComplete="new-password"
            />
            <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7280]">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button type="submit" className="btn-primary w-full" disabled={isLoading}>
            {isLoading ? "Creating account…" : "Create account"}
          </button>
        </form>

        <p className="text-center text-sm text-[#6B7280] mt-6">
          Already have an account?{" "}
          <button onClick={() => navigate("/login")} className="text-[#2B7FE8] font-medium hover:underline">
            Sign in
          </button>
        </p>
      </div>
    </div>
  );
};

export default Signup;
