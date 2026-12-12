import { useState, useRef, useEffect, useCallback } from "react";
import { Send, Plus, Menu, X, Trash2, Pencil, MapPin, Paperclip, Image, FileText, Globe, Home, FileCheck, Landmark, Search, Check, ChevronsUpDown } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useFeatureUsage } from "@/hooks/useFeatureUsage";
import { trackEvent } from "@/lib/analytics";

const DESTINATION_COUNTRIES = [
  "Australia","Austria","Belgium","Brazil","Canada","Cyprus","Czech Republic",
  "Denmark","Finland","France","Germany","Greece","Hungary","Ireland","Italy",
  "Japan","Luxembourg","Mexico","Netherlands","New Zealand","Norway","Poland","Portugal",
  "Singapore","South Korea","Spain","Sweden","Switzerland","Thailand","UAE",
  "United Kingdom","United States",
];

interface Attachment {
  file: File;
  preview: string;
  url?: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestions?: string[];
  attachments?: { url: string; name: string; type: string }[];
}

interface Conversation {
  id: string;
  title: string;
  created_at: string;
}

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`;

// Parse [SUGGESTIONS]...[/SUGGESTIONS] block from content
function parseSuggestions(content: string): { text: string; suggestions: string[] } {
  const regex = /\[SUGGESTIONS\]\s*([\s\S]*?)\s*\[\/SUGGESTIONS\]/;
  const match = content.match(regex);
  if (!match) return { text: content, suggestions: [] };
  const text = content.replace(regex, "").trim();
  const suggestions = match[1]
    .split("\n")
    .map((l) => l.replace(/^\d+\.\s*/, "").trim())
    .filter((l) => l.length > 0);
  return { text, suggestions };
}

const STARTER_TOPICS = [
  { icon: Globe, label: "Moving to a new country", question: "What are the first steps I should take when moving to a new country?" },
  { icon: FileCheck, label: "Visa and documents", question: "What visa and documents do I need as an expat?" },
  { icon: Home, label: "Finding housing abroad", question: "How do I find housing in a new country as a foreigner?" },
  { icon: Landmark, label: "Banking and finances", question: "How do I open a bank account and manage finances abroad?" },
];

const ChatPage = () => {
  const { user } = useAuth();
  const { count: messagesUsed, limit: MESSAGE_LIMIT, isLimitReached, increment: incrementUsage } = useFeatureUsage("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [selectedCountry, setSelectedCountry] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [countryOpen, setCountryOpen] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Load profile destination country
  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("destination_country")
      .eq("id", user.id)
      .single()
      .then(({ data }) => {
        if (data?.destination_country) setSelectedCountry(data.destination_country);
      });
  }, [user]);

  const handleCountryChange = async (country: string) => {
    setSelectedCountry(country);
    if (!user) return;
    await supabase
      .from("profiles")
      .update({ destination_country: country || null })
      .eq("id", user.id);
  };

  const loadConversations = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("conversations")
      .select("id, title, created_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false });
    if (data) setConversations(data);
  }, [user]);

  useEffect(() => { loadConversations(); }, [loadConversations]);

  useEffect(() => {
    if (!activeConversationId) { setMessages([]); return; }
    supabase
      .from("chat_messages")
      .select("id, role, content")
      .eq("conversation_id", activeConversationId)
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        if (data) setMessages(data.map((m) => {
          const { text, suggestions } = parseSuggestions(m.content);
          return { id: m.id, role: m.role as "user" | "assistant", content: text, suggestions: suggestions.length > 0 ? suggestions : undefined };
        }));
      });
  }, [activeConversationId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const createConversation = async (firstMessage: string): Promise<string | null> => {
    if (!user) return null;
    const title = firstMessage.slice(0, 60) || "New chat";
    const { data, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title })
      .select("id")
      .single();
    if (error || !data) { toast.error("Failed to create conversation"); return null; }
    setActiveConversationId(data.id);
    loadConversations();
    return data.id;
  };

  const saveMessage = async (conversationId: string, role: "user" | "assistant", content: string) => {
    if (!user) return;
    await supabase.from("chat_messages").insert({ conversation_id: conversationId, user_id: user.id, role, content });
  };

  const handleFileSelect = (files: FileList | null, type: "image" | "document") => {
    if (!files) return;
    const maxSize = 10 * 1024 * 1024;
    const allowed = type === "image"
      ? ["image/jpeg", "image/png", "image/webp", "image/gif"]
      : ["application/pdf", "text/plain", "text/csv", "application/msword",
         "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
    Array.from(files).forEach((file) => {
      if (file.size > maxSize) { toast.error(`${file.name} exceeds 10MB limit`); return; }
      if (!allowed.includes(file.type)) { toast.error(`${file.name}: unsupported file type`); return; }
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : "";
      setAttachments((prev) => [...prev, { file, preview }]);
    });
    setShowAttachMenu(false);
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => {
      if (prev[index]?.preview) URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  };

  const uploadAttachments = async (): Promise<{ url: string; name: string; type: string }[]> => {
    if (!user || attachments.length === 0) return [];
    const uploaded: { url: string; name: string; type: string }[] = [];
    for (const att of attachments) {
      const ext = att.file.name.split(".").pop() || "bin";
      const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("chat-attachments").upload(path, att.file);
      if (error) { toast.error(`Failed to upload ${att.file.name}`); continue; }
      const { data: urlData } = supabase.storage.from("chat-attachments").getPublicUrl(path);
      uploaded.push({ url: urlData.publicUrl, name: att.file.name, type: att.file.type });
    }
    return uploaded;
  };

  const handleSendMessage = async (messageText: string) => {
    if ((!messageText.trim() && attachments.length === 0) || isTyping) return;
    if (isLimitReached) { toast.error("You've used all your free messages."); return; }

    const userContent = messageText.trim();
    setInput("");

    const uploadedFiles = await uploadAttachments();
    attachments.forEach((a) => { if (a.preview) URL.revokeObjectURL(a.preview); });
    setAttachments([]);

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: userContent || (uploadedFiles.length > 0 ? `[Sent ${uploadedFiles.length} file(s)]` : ""),
      attachments: uploadedFiles.length > 0 ? uploadedFiles : undefined,
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsTyping(true);

    let convId = activeConversationId;
    if (!convId) {
      convId = await createConversation(userContent || uploadedFiles[0]?.name || "New chat");
      if (!convId) { setIsTyping(false); return; }
    }

    await saveMessage(convId, "user", userContent || `[Sent ${uploadedFiles.length} file(s)]`);
    await incrementUsage();
    trackEvent("chat_message_sent", { message_count: messagesUsed + 1 });
    await supabase.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", convId);

    const history = [...messages, userMsg].map((m) => {
      if (m.attachments?.some((a) => a.type.startsWith("image/"))) {
        const content: any[] = [];
        if (m.content) content.push({ type: "text", text: m.content });
        m.attachments.filter((a) => a.type.startsWith("image/")).forEach((a) => {
          content.push({ type: "image_url", image_url: { url: a.url } });
        });
        return { role: m.role, content };
      }
      return { role: m.role, content: m.content };
    });

    try {
      // SECURITY: Fetch a fresh user session JWT rather than the public anon
      // key. The chat endpoint now requires a verified user token so it can
      // enforce per-user rate limits and prevent unauthenticated API abuse.
      const { data: { session: freshSession } } = await supabase.auth.getSession();
      if (!freshSession?.access_token) {
        toast.error("Session expired. Please sign in again.");
        setIsTyping(false);
        return;
      }

      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${freshSession.access_token}`,
        },
        body: JSON.stringify({ messages: history, country: selectedCountry || undefined }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "AI error" }));
        toast.error(err.error || "AI service error");
        setIsTyping(false);
        return;
      }

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";
      let assistantContent = "";
      let streamDone = false;

      while (!streamDone) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") { streamDone = true; break; }
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as string | undefined;
            if (content) {
              assistantContent += content;
              // During streaming, show raw content (suggestions parsed on finalize)
              setMessages((prev) => {
                const last = prev[prev.length - 1];
                if (last?.role === "assistant" && last.id === "streaming") {
                  return prev.map((m, i) => i === prev.length - 1 ? { ...m, content: assistantContent } : m);
                }
                return [...prev, { id: "streaming", role: "assistant", content: assistantContent }];
              });
            }
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }

      // Finalize: parse suggestions from completed content
      const { text: cleanText, suggestions } = parseSuggestions(assistantContent);
      const finalId = crypto.randomUUID();
      setMessages((prev) =>
        prev.map((m) => (m.id === "streaming" ? { ...m, id: finalId, content: cleanText, suggestions: suggestions.length > 0 ? suggestions : undefined } : m))
      );
      if (assistantContent) {
        await saveMessage(convId, "assistant", assistantContent);
      }
    } catch (e) {
      console.error(e);
      toast.error("Failed to get AI response");
    } finally {
      setIsTyping(false);
    }
  };

  const handleSend = () => handleSendMessage(input);

  const handleSuggestionClick = (suggestion: string) => {
    trackEvent("suggestion_chip_clicked");
    handleSendMessage(suggestion);
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
    setSidebarOpen(false);
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversationId(id);
    setSidebarOpen(false);
  };

  const handleDeleteConversation = async (id: string) => {
    await supabase.from("conversations").delete().eq("id", id);
    if (activeConversationId === id) handleNewChat();
    loadConversations();
  };

  const handleRenameConversation = async (id: string) => {
    if (!editTitle.trim()) return;
    await supabase.from("conversations").update({ title: editTitle.trim() }).eq("id", id);
    setEditingId(null);
    loadConversations();
  };

  const groupConversations = (convs: Conversation[]) => {
    const now = new Date();
    const today = now.toDateString();
    const yesterday = new Date(now.getTime() - 86400000).toDateString();
    const groups: Record<string, Conversation[]> = { Today: [], Yesterday: [], "Last 7 days": [], Older: [] };
    convs.forEach((c) => {
      const d = new Date(c.created_at).toDateString();
      if (d === today) groups.Today.push(c);
      else if (d === yesterday) groups.Yesterday.push(c);
      else if (now.getTime() - new Date(c.created_at).getTime() < 7 * 86400000) groups["Last 7 days"].push(c);
      else groups.Older.push(c);
    });
    return groups;
  };

  const grouped = groupConversations(conversations);
  const lastMessage = messages[messages.length - 1];
  const showSuggestionChips = !isTyping && lastMessage?.role === "assistant" && lastMessage.suggestions && lastMessage.suggestions.length > 0 && !input;

  return (
    <div className="relative flex h-[calc(100vh-var(--top-bar-height)-var(--bottom-nav-height))] w-full mx-auto overflow-hidden">
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
      )}

      <aside
        className={`fixed left-0 top-[var(--top-bar-height)] bottom-[var(--bottom-nav-height)] z-50 w-[85vw] max-w-80 bg-background border-r border-border transform transition-transform duration-300 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between p-4 border-b">
          <h2 className="font-semibold text-sm">Conversations</h2>
          <button onClick={() => setSidebarOpen(false)} className="btn-ghost p-1 rounded-full">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-3">
          <button onClick={handleNewChat} className="btn-primary w-full gap-2 text-sm">
            <Plus className="w-4 h-4" />
            New chat
          </button>
        </div>
        <div className="overflow-y-auto px-3 pb-4">
          {Object.entries(grouped).map(([group, items]) => {
            if (!items.length) return null;
            return (
              <div key={group} className="mb-3">
                <p className="text-[0.65rem] font-medium text-muted-foreground uppercase tracking-wider px-2 mb-1">
                  {group}
                </p>
                {items.map((c) => (
                  <div key={c.id} className="group flex items-center gap-1">
                    {editingId === c.id ? (
                      <input
                        autoFocus
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => handleRenameConversation(c.id)}
                        onKeyDown={(e) => e.key === "Enter" && handleRenameConversation(c.id)}
                        className="flex-1 text-sm px-3 py-2 bg-accent rounded-lg outline-none"
                      />
                    ) : (
                      <button
                        onClick={() => handleSelectConversation(c.id)}
                        className={`flex-1 text-left px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors truncate ${
                          activeConversationId === c.id ? "bg-accent font-medium" : "text-foreground"
                        }`}
                      >
                        {c.title}
                      </button>
                    )}
                    <button
                      onClick={() => { setEditingId(c.id); setEditTitle(c.title); }}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:bg-accent rounded transition-opacity"
                    >
                      <Pencil className="w-3 h-3 text-muted-foreground" />
                    </button>
                    <button
                      onClick={() => handleDeleteConversation(c.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:bg-destructive/10 rounded transition-opacity"
                    >
                      <Trash2 className="w-3 h-3 text-destructive" />
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 md:px-6 lg:px-8 py-3 space-y-3">
          {/* Top row: sidebar toggle + country selector */}
          <div className="flex items-center gap-2 mb-1">
            <button onClick={() => setSidebarOpen(true)} className="btn-ghost p-2 rounded-full shrink-0">
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
              <Popover open={countryOpen} onOpenChange={setCountryOpen}>
                <PopoverTrigger asChild>
                  <button
                    role="combobox"
                    aria-expanded={countryOpen}
                    className="flex-1 min-w-0 flex items-center justify-between text-sm bg-muted/50 border border-border rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-ring text-foreground"
                  >
                    <span className="truncate">{selectedCountry || "All countries"}</span>
                    <ChevronsUpDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-50" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-[250px] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Search country…" />
                    <CommandList>
                      <CommandEmpty>No country found.</CommandEmpty>
                      <CommandGroup>
                        <CommandItem
                          value="all-countries"
                          onSelect={() => { handleCountryChange(""); setCountryOpen(false); }}
                        >
                          <Check className={cn("mr-2 h-4 w-4", !selectedCountry ? "opacity-100" : "opacity-0")} />
                          All countries
                        </CommandItem>
                        {DESTINATION_COUNTRIES.map((c) => (
                          <CommandItem
                            key={c}
                            value={c}
                            onSelect={() => { handleCountryChange(c); setCountryOpen(false); }}
                          >
                            <Check className={cn("mr-2 h-4 w-4", selectedCountry === c ? "opacity-100" : "opacity-0")} />
                            {c}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Empty state with starter cards */}
          {messages.length === 0 && !isTyping && (
            <>
              <div className="flex justify-start">
                <div className="chat-bubble-assistant">
                  <ReactMarkdown className="prose prose-sm max-w-none [&>p]:m-0">
                    {selectedCountry
                      ? `Hello! 👋 I'm your Abroad Assistant for **${selectedCountry}**. I can help you with visas, housing, banking, healthcare, taxes, cultural tips, and anything else about living there.\n\nWhat would you like to know?`
                      : "Hello! 👋 I'm your Abroad Assistant. I can help you with visas, housing, banking, healthcare, taxes, cultural tips, and anything else about living in a new country.\n\nSelect a destination country above for tailored advice, or just ask me anything!"}
                  </ReactMarkdown>
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2">
                {STARTER_TOPICS.map(({ icon: Icon, label, question }) => (
                  <button
                    key={label}
                    onClick={() => handleSendMessage(question)}
                    disabled={isLimitReached}
                    className="card-surface p-3 text-left hover:bg-accent transition-colors active:scale-[0.97] space-y-1.5 disabled:opacity-50"
                  >
                    <Icon className="w-5 h-5 text-primary" />
                    <p className="text-xs font-medium text-foreground leading-tight">{label}</p>
                  </button>
                ))}
              </div>
            </>
          )}

          {messages.map((msg, idx) => (
            <div key={msg.id} className="min-w-0">
              <div className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={msg.role === "user" ? "chat-bubble-user" : "chat-bubble-assistant"}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {msg.attachments.map((att, i) =>
                        att.type.startsWith("image/") ? (
                          <img
                            key={i}
                            src={att.url}
                            alt={att.name}
                            className="rounded-lg max-w-[200px] max-h-[150px] object-cover border border-white/20"
                          />
                        ) : (
                          <a
                            key={i}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 bg-black/10 dark:bg-white/10 rounded-lg px-2.5 py-1.5 text-xs hover:bg-black/20 dark:hover:bg-white/20 transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[120px]">{att.name}</span>
                          </a>
                        )
                      )}
                    </div>
                  )}
                  {msg.content && !(msg.content.startsWith("[Sent") && msg.attachments?.length) && (
                    <ReactMarkdown
                      className="prose prose-sm max-w-none dark:prose-invert break-words [&>p]:mb-2 [&>p:last-child]:mb-0 [&>ul]:mt-1 [&>ul]:mb-1 [&>ul]:pl-4 [&>ul]:list-disc [&>ol]:mt-1 [&>ol]:mb-1 [&>ol]:pl-4 [&>ol]:list-decimal [&>li]:mb-0.5 [&_strong]:font-semibold [&_a]:break-all"
                    >
                      {msg.content}
                    </ReactMarkdown>
                  )}
                </div>
              </div>
              {/* Suggestion chips — wrap to show all 3 */}
              {msg.role === "assistant" && idx === messages.length - 1 && msg.suggestions && msg.suggestions.length > 0 && !isTyping && !input && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {msg.suggestions.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => handleSuggestionClick(s)}
                      disabled={isLimitReached}
                      className="text-xs font-medium px-3 py-1.5 rounded-[20px] border border-primary text-primary bg-background hover:bg-primary hover:text-primary-foreground transition-all duration-200 active:scale-95 disabled:opacity-40"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {isTyping && messages[messages.length - 1]?.role !== "assistant" && (
            <div className="flex justify-start">
              <div className="chat-bubble-assistant flex gap-1 items-center">
                <span className="w-1.5 h-1.5 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-1.5 h-1.5 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-1.5 h-1.5 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Usage counter — above input bar */}
        <div className="px-4 py-1">
          <p className="text-xs text-muted-foreground text-center" style={{ fontSize: "12px" }}>
            {messagesUsed} of {MESSAGE_LIMIT} messages used
          </p>
        </div>

        {/* Limit reached banner */}
        {isLimitReached && (
          <div className="mx-4 mb-2 p-3 rounded-xl bg-primary/5 border border-primary/20 text-center">
            <p className="text-sm font-medium text-foreground">You've used all your free messages</p>
            <p className="text-xs text-muted-foreground mt-0.5">We're working on more options soon — stay tuned!</p>
          </div>
        )}

        <div className="px-3 md:px-6 lg:px-8 pb-3">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {attachments.map((att, i) => (
                <div key={i} className="relative group">
                  {att.file.type.startsWith("image/") ? (
                    <img src={att.preview} alt={att.file.name} className="w-16 h-16 object-cover rounded-lg border" />
                  ) : (
                    <div className="w-16 h-16 rounded-lg border bg-muted flex flex-col items-center justify-center p-1">
                      <FileText className="w-5 h-5 text-muted-foreground" />
                      <span className="text-[0.5rem] text-muted-foreground truncate w-full text-center mt-0.5">{att.file.name.split(".").pop()?.toUpperCase()}</span>
                    </div>
                  )}
                  <button
                    onClick={() => removeAttachment(i)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2 rounded-[24px] border-[1.5px] border-input bg-card min-h-[48px] px-2">
            <div className="relative">
              <button
                onClick={() => setShowAttachMenu(!showAttachMenu)}
                className="btn-ghost p-2 rounded-full"
                disabled={isLimitReached}
              >
                <Plus className="w-4 h-4" />
              </button>
              {showAttachMenu && (
                <div className="absolute bottom-full left-0 mb-1 card-surface shadow-lg rounded-xl overflow-hidden min-w-[160px] z-10">
                  <button
                    onClick={() => imageInputRef.current?.click()}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm hover:bg-accent transition-colors"
                  >
                    <Image className="w-4 h-4 text-muted-foreground" />
                    Photo
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-2.5 w-full px-3 py-2.5 text-sm hover:bg-accent transition-colors"
                  >
                    <FileText className="w-4 h-4 text-muted-foreground" />
                    Document
                  </button>
                </div>
              )}
            </div>
            <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" onChange={(e) => handleFileSelect(e.target.files, "image")} />
            <input ref={fileInputRef} type="file" accept=".pdf,.txt,.csv,.doc,.docx" multiple className="hidden" onChange={(e) => handleFileSelect(e.target.files, "document")} />
            <input
              ref={inputRef}
              type="text"
              placeholder={isLimitReached ? "Message limit reached" : "Ask about visas, housing, banking…"}
              value={input}
              onChange={(e) => setInput(e.target.value.slice(0, 4000))}
              onKeyDown={(e) => e.key === "Enter" && handleSend()}
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground py-3"
              disabled={isLimitReached}
            />
            <button
              onClick={handleSend}
              disabled={(!input.trim() && attachments.length === 0) || isTyping || isLimitReached}
              className="p-2 rounded-full bg-primary text-primary-foreground disabled:opacity-30 active:scale-95 transition-all shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatPage;
