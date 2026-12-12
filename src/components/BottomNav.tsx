import { MessageCircle, Wallet, Map, User } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";

const tabs = [
  { path: "/chat", icon: MessageCircle, label: "Chat" },
  { path: "/budget", icon: Wallet, label: "Budget" },
  { path: "/map", icon: Map, label: "Map" },
  { path: "/profile", icon: User, label: "Profile" },
];

const BottomNav = () => {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 h-[var(--bottom-nav-height)] bg-card/95 backdrop-blur-lg border-t border-border">
      <div className="flex items-center justify-around h-full max-w-lg md:max-w-2xl lg:max-w-3xl mx-auto">
        {tabs.map(({ path, icon: Icon, label }) => {
          const isActive = location.pathname.startsWith(path);
          return (
            <button
              key={path}
              onClick={() => navigate(path)}
              className={`relative flex flex-col items-center gap-0.5 py-2 px-4 md:px-6 rounded-lg transition-colors duration-150 active:scale-[0.95] ${
                isActive ? "text-[#2B7FE8]" : "text-[#6B7280]"
              }`}
            >
              {isActive && <span className="absolute top-0 left-1/4 right-1/4 h-0.5 rounded-full gradient-bg" />}
              <Icon className="w-5 h-5" strokeWidth={isActive ? 2.5 : 2} />
              <span className="text-[0.65rem] md:text-xs font-medium">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export default BottomNav;
