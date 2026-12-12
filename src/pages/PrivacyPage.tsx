import { ArrowLeft, Shield } from "lucide-react";
import { useNavigate } from "react-router-dom";

const PrivacyPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3 flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="p-1.5 -ml-1.5 rounded-lg hover:bg-accent transition-colors active:scale-95"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-primary" />
          <h1 className="text-base font-semibold">Privacy Policy</h1>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6 pb-24">
        <p className="text-xs text-muted-foreground">Last updated: March 2026</p>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">1. Data We Collect</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            When you use Abroad Assistant, we collect the following personal data:
          </p>
          <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1 leading-relaxed">
            <li><strong className="text-foreground">Email address</strong> — used for account authentication and communication.</li>
            <li><strong className="text-foreground">Profile information</strong> — your name, current country, destination country, and preferred currency.</li>
            <li><strong className="text-foreground">Chat history</strong> — messages you exchange with the AI assistant, including any uploaded files or images.</li>
            <li><strong className="text-foreground">Usage data</strong> — daily message counts and feature usage for service management.</li>
            <li><strong className="text-foreground">Budget & itinerary data</strong> — financial plans and travel itineraries you create.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">2. How We Use Your Data</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We use your data solely to provide and improve the Abroad Assistant service. This includes personalising AI responses based on your destination country, managing your account, and enforcing usage limits. We process your data under the legal basis of contractual necessity (Art. 6(1)(b) GDPR) and legitimate interest (Art. 6(1)(f) GDPR).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">3. Data Storage & Security</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your data is stored securely using industry-standard encryption and infrastructure. We use secure, managed database services with row-level security policies that ensure you can only access your own data. All data transfers are encrypted via TLS/SSL.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">4. Data Sharing</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            <strong className="text-foreground">We never sell your personal data.</strong> We do not share your data with third parties for marketing purposes. Your chat messages may be processed by AI model providers solely to generate responses — these providers are bound by data processing agreements and do not retain your data.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">5. Cookies</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We use essential cookies required for authentication and session management. Optional analytics cookies are only enabled with your explicit consent via the Cookie Settings in your profile. You can change your cookie preferences at any time.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">6. Your Rights (GDPR)</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Under the General Data Protection Regulation, you have the right to:
          </p>
          <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1 leading-relaxed">
            <li><strong className="text-foreground">Access</strong> your personal data.</li>
            <li><strong className="text-foreground">Rectify</strong> inaccurate data via your profile settings.</li>
            <li><strong className="text-foreground">Delete</strong> your account and all associated data at any time from your profile settings.</li>
            <li><strong className="text-foreground">Port</strong> your data — contact us to receive a copy.</li>
            <li><strong className="text-foreground">Object</strong> to processing or withdraw consent for analytics cookies.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">7. Data Retention</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We retain your data for as long as your account is active. When you delete your account, all personal data — including messages, conversations, budgets, itineraries, uploaded files, and profile information — is permanently and irreversibly deleted from our systems.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">8. Contact</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            For privacy requests, data access, or any questions about this policy, contact us at:{" "}
            <a
              href="mailto:abroad.assistant.app@gmail.com"
              className="text-primary hover:underline font-medium"
            >
              abroad.assistant.app@gmail.com
            </a>
          </p>
        </section>
      </div>
    </div>
  );
};

export default PrivacyPage;
