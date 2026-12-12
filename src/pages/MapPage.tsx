import { useState, useEffect, useRef, useCallback } from "react";
import { Search, Navigation, Compass, CalendarDays, Loader2, X, MapPin } from "lucide-react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import { useFeatureUsage } from "@/hooks/useFeatureUsage";
import { trackEvent } from "@/lib/analytics";

// Fix default marker icons for Leaflet + bundlers
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

const GEOCODE_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/geocode`;
const ITINERARY_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate-itinerary`;

interface Place {
  name: string;
  lat: number;
  lon: number;
  description?: string;
  type?: string;
  day_number?: number;
}

interface SearchResult {
  name: string;
  lat: number;
  lon: number;
  city?: string;
  country?: string;
}

// Component to recenter map
const MapRecenter = ({ lat, lon }: { lat: number; lon: number }) => {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lon], 13, { duration: 1.2 });
  }, [lat, lon, map]);
  return null;
};

const MapPage = () => {
  const { user } = useAuth();
  const { count: itinUsed, limit: ITIN_LIMIT, isLimitReached: itinLimitReached, increment: incrementItin } = useFeatureUsage("itinerary");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeMode, setActiveMode] = useState<"explore" | "relocate" | "visit">("explore");
  const [mapCenter, setMapCenter] = useState<[number, number]>([48.856, 2.352]); // Paris default
  const [places, setPlaces] = useState<Place[]>([]);
  const [generating, setGenerating] = useState(false);
  const [itineraryContent, setItineraryContent] = useState<string>("");
  const [showItinerary, setShowItinerary] = useState(false);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout>>();

  // Relocation form
  const [relocCity, setRelocCity] = useState("");
  const [relocDate, setRelocDate] = useState("");

  // Visit form
  const [visitCity, setVisitCity] = useState("");
  const [visitDays, setVisitDays] = useState("");
  const [visitInterests, setVisitInterests] = useState("");

  // Debounced search
  const handleSearch = useCallback(
    (query: string) => {
      setSearchQuery(query);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      if (query.length < 3) {
        setSearchResults([]);
        return;
      }
      searchTimeoutRef.current = setTimeout(async () => {
        setSearching(true);
        try {
          const resp = await fetch(GEOCODE_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
            },
            body: JSON.stringify({ query }),
          });
          if (resp.ok) {
            const data = await resp.json();
            setSearchResults(data);
          }
        } catch {
          // silent fail
        } finally {
          setSearching(false);
        }
      }, 400);
    },
    []
  );

  const selectPlace = (result: SearchResult) => {
    setMapCenter([result.lat, result.lon]);
    setPlaces((prev) => [
      ...prev,
      { name: result.name, lat: result.lat, lon: result.lon },
    ]);
    setSearchQuery(result.name);
    setSearchResults([]);
  };

  const generateItinerary = async () => {
    if (generating) return;
    if (itinLimitReached) {
      toast.error("You've used all your free itinerary generations.");
      return;
    }
    const isRelocate = activeMode === "relocate";
    const city = isRelocate ? relocCity : visitCity;
    if (!city.trim()) {
      toast.error("Please enter a city");
      return;
    }

    setGenerating(true);
    setPlaces([]);
    setItineraryContent("");
    try {
      const resp = await fetch(ITINERARY_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({
          mode: activeMode,
          city,
          moveDate: isRelocate ? relocDate : undefined,
          numDays: !isRelocate ? parseInt(visitDays) || 3 : undefined,
          interests: !isRelocate ? visitInterests : undefined,
        }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Error" }));
        toast.error(err.error || "Failed to generate itinerary");
        return;
      }

      const data = await resp.json();

      // Extract places and build content
      const allPlaces: Place[] = [];
      let content = `# ${data.summary || "Your Itinerary"}\n\n`;

      if (isRelocate && data.weeks) {
        for (const week of data.weeks) {
          content += `## Week ${week.week}: ${week.title}\n\n`;
          if (week.tasks) {
            week.tasks.forEach((t: string) => (content += `- ${t}\n`));
            content += "\n";
          }
          if (week.places) {
            content += "**Places to visit:**\n";
            week.places.forEach((p: any) => {
              content += `- 📍 **${p.name}** — ${p.description || ""}\n`;
              allPlaces.push({ ...p, day_number: week.week });
            });
            content += "\n";
          }
        }
      } else if (data.days) {
        for (const day of data.days) {
          content += `## Day ${day.day}: ${day.title}\n\n`;
          if (day.places) {
            day.places.forEach((p: any) => {
              content += `- 📍 **${p.name}** — ${p.description || ""}\n`;
              allPlaces.push({ ...p, day_number: day.day });
            });
            content += "\n";
          }
        }
      }

      setPlaces(allPlaces);
      setItineraryContent(content);
      setShowItinerary(true);

      // Center map on first place
      if (allPlaces.length > 0) {
        setMapCenter([allPlaces[0].lat, allPlaces[0].lon]);
      }

      // Save to Supabase
      if (user) {
        const { data: itinerary, error } = await supabase
          .from("itineraries")
          .insert({
            user_id: user.id,
            mode: activeMode,
            city,
            move_date: isRelocate ? relocDate || null : null,
            num_days: !isRelocate ? parseInt(visitDays) || 3 : null,
            interests: !isRelocate ? visitInterests || null : null,
            content,
          })
          .select("id")
          .single();

        if (!error && itinerary && allPlaces.length > 0) {
          await supabase.from("itinerary_places").insert(
            allPlaces.map((p) => ({
              itinerary_id: itinerary.id,
              name: p.name,
              description: p.description || null,
              lat: p.lat,
              lon: p.lon,
              day_number: p.day_number || null,
              place_type: p.type || null,
            }))
          );
        }
      }

      await incrementItin();
      trackEvent("itinerary_generated", { mode: activeMode });
      toast.success("Itinerary generated and saved!");
    } catch (e) {
      console.error(e);
      toast.error("Failed to generate itinerary");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-var(--top-bar-height)-var(--bottom-nav-height))] max-w-7xl mx-auto">
      {/* Search bar */}
      <div className="px-4 md:px-6 lg:px-8 pt-4 pb-2 section-fade-in relative z-[1000]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search for a city or place…"
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            className="input-field pl-10 pr-8"
          />
          {searching && (
            <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground animate-spin" />
          )}
        </div>
        {searchResults.length > 0 && (
          <div className="absolute left-4 right-4 mt-1 bg-card border rounded-xl shadow-lg overflow-hidden">
            {searchResults.map((r, i) => (
              <button
                key={i}
                onClick={() => selectPlace(r)}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-accent transition-colors flex items-center gap-2"
              >
                <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">{r.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mode tabs */}
      <div className="px-4 md:px-6 lg:px-8 pb-3 section-fade-in-delay-1 relative z-[999]">
        <div className="flex gap-2">
          {[
            { key: "explore" as const, icon: Compass, label: "Explore" },
            { key: "relocate" as const, icon: Navigation, label: "Relocate" },
            { key: "visit" as const, icon: CalendarDays, label: "Visit" },
          ].map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => { setActiveMode(key); setShowItinerary(false); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-150 active:scale-[0.95] ${
                activeMode === key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Leaflet Map */}
      <div className="flex-1 relative z-0">
        <MapContainer
          center={mapCenter}
          zoom={5}
          className="h-full w-full"
          zoomControl={false}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapRecenter lat={mapCenter[0]} lon={mapCenter[1]} />
          {places.map((p, i) => (
            <Marker key={i} position={[p.lat, p.lon]}>
              <Popup>
                <strong>{p.name}</strong>
                {p.description && <p className="text-xs mt-1">{p.description}</p>}
                {p.type && <span className="text-[0.6rem] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">{p.type}</span>}
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Itinerary result overlay */}
      {showItinerary && itineraryContent && (
        <div className="absolute bottom-[var(--bottom-nav-height)] left-0 right-0 z-[500] max-h-[50%] bg-card border-t shadow-lg overflow-y-auto">
          <div className="flex items-center justify-between p-3 border-b sticky top-0 bg-card">
            <h3 className="font-semibold text-sm">Generated Itinerary</h3>
            <button onClick={() => setShowItinerary(false)} className="p-1 hover:bg-accent rounded-full">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4">
            <ReactMarkdown className="prose prose-sm max-w-none [&>h1]:text-base [&>h2]:text-sm [&>p]:text-xs [&>ul]:text-xs">
              {itineraryContent}
            </ReactMarkdown>
          </div>
        </div>
      )}

      {/* Bottom sheet for itinerary mode */}
      {activeMode !== "explore" && !showItinerary && (
        <div className="card-surface mx-4 md:mx-6 lg:mx-8 mb-4 -mt-16 relative z-10 p-4 md:p-6 section-fade-in max-w-2xl lg:max-w-3xl md:mx-auto">
          <h3 className="font-semibold text-sm mb-2">
            {activeMode === "relocate" ? "Plan Your Relocation" : "Plan Your Visit"}
          </h3>
          {activeMode === "relocate" ? (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Destination city (e.g., Berlin)"
                value={relocCity}
                onChange={(e) => setRelocCity(e.target.value.slice(0, 200))}
                className="input-field text-sm"
                maxLength={200}
              />
              <input
                type="date"
                value={relocDate}
                onChange={(e) => setRelocDate(e.target.value)}
                className="input-field text-sm"
              />
              <button
                onClick={generateItinerary}
                disabled={generating || itinLimitReached}
                className="btn-primary w-full text-sm disabled:opacity-50"
              >
                {generating ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Generating…
                  </span>
                ) : (
                  "Generate Relocation Plan"
                )}
              </button>
              <p className="text-xs text-muted-foreground text-center">
                {itinLimitReached
                  ? "You've used all your free itinerary generations. More options coming soon!"
                  : `${itinUsed} of ${ITIN_LIMIT} free itineraries used`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="City (e.g., Barcelona)"
                value={visitCity}
                onChange={(e) => setVisitCity(e.target.value.slice(0, 200))}
                className="input-field text-sm"
                maxLength={200}
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Days"
                  min={1}
                  max={30}
                  value={visitDays}
                  onChange={(e) => setVisitDays(e.target.value)}
                  className="input-field text-sm flex-1"
                />
                <input
                  type="text"
                  placeholder="Interests"
                  value={visitInterests}
                  onChange={(e) => setVisitInterests(e.target.value.slice(0, 500))}
                  className="input-field text-sm flex-[2]"
                  maxLength={500}
                />
              </div>
              <button
                onClick={generateItinerary}
                disabled={generating || itinLimitReached}
                className="btn-primary w-full text-sm disabled:opacity-50"
              >
                {generating ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" /> Generating…
                  </span>
                ) : (
                  "Generate Itinerary"
                )}
              </button>
              <p className="text-xs text-muted-foreground text-center">
                {itinLimitReached
                  ? "You've used all your free itinerary generations. More options coming soon!"
                  : `${itinUsed} of ${ITIN_LIMIT} free itineraries used`}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MapPage;
