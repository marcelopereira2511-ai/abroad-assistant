import { Settings } from "lucide-react";
import { useNavigate } from "react-router-dom";
import logo from "@/assets/logo.png";

const TopBar = () => {
  const navigate = useNavigate();

  return (
    <header className="fixed top-0 left-0 right-0 z-50 h-[var(--top-bar-height)] gradient-bg backdrop-blur-lg border-b border-white/10 flex items-center justify-between px-4 md:px-6 lg:px-8">
      <div className="flex items-center gap-2">
        <img src={logo} alt="Abroad Assistant" className="w-8 h-8 rounded-lg" />
        <h1 className="text-base font-bold text-white">Abroad Assistant</h1>
      </div>
      <button
        onClick={() => navigate("/profile")}
        className="p-2 rounded-full hover:bg-white/10 transition-colors active:scale-95"
        aria-label="Settings"
      >
        <Settings className="w-5 h-5 text-white" />
      </button>
    </header>
  );
};

export default TopBar;
