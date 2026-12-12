import { useNavigate } from "react-router-dom";
import { MessageCircle, Wallet, Map, ArrowRight } from "lucide-react";
import logo from "@/assets/logo.png";

const Index = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm md:max-w-md text-center">
        <div className="section-fade-in">
          <img src={logo} alt="Abroad Assistant" className="w-[72px] h-[72px] md:w-[88px] md:h-[88px] rounded-2xl mx-auto mb-6" />
          <h1 className="text-2xl md:text-3xl font-bold text-foreground leading-tight">
            Your AI-powered assistant for life abroad
          </h1>
          <p className="text-sm md:text-base text-muted-foreground mt-3 max-w-xs md:max-w-sm mx-auto">
            Navigate visas, banking, housing, healthcare, and taxes in your new country — all in one place.
          </p>
        </div>

        <div className="mt-8 space-y-3 section-fade-in-delay-1">
          {[
            { icon: MessageCircle, title: "AI Chat", desc: "Get instant answers about expat life", color: "#2B7FE8" },
            { icon: Wallet, title: "Budget Tools", desc: "Track spending, convert currencies", color: "#00D4AA" },
            { icon: Map, title: "Map & Itinerary", desc: "Plan relocations and city visits", color: "#2B7FE8" },
          ].map(({ icon: Icon, title, desc, color }) => (
            <div key={title} className="card-surface-hover p-4 flex items-center gap-4 text-left" style={{ borderLeft: `4px solid ${color}` }}>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${color}14` }}>
                <Icon className="w-5 h-5" style={{ color }} />
              </div>
              <div>
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-xs text-muted-foreground">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8 space-y-3 section-fade-in-delay-2">
          <button onClick={() => navigate("/login")} className="btn-primary w-full gap-2">
            Get started <ArrowRight className="w-4 h-4" />
          </button>
          <button onClick={() => navigate("/signup")} className="btn-secondary w-full">
            Create an account
          </button>
        </div>

        <p className="text-xs text-muted-foreground mt-6 section-fade-in-delay-3">
          Free to use · No credit card required
        </p>
      </div>
    </div>
  );
};

export default Index;
